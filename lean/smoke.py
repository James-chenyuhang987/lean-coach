"""Exercise the compiled helper against a real, isolated Lean language server."""
import json
import os
import pathlib
import queue
import subprocess
import sys
import threading
import time

root = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent
helper = pathlib.Path(__file__).resolve().parent / ".lake/build/lib/lean"
env = dict(os.environ)
env["LEAN_PATH"] = str(helper) + os.pathsep + env.get("LEAN_PATH", "")
proc = subprocess.Popen(["lake", "serve"], cwd=root, env=env, stdin=subprocess.PIPE,
                        stdout=subprocess.PIPE, stderr=subprocess.PIPE)
messages = queue.Queue()

def reader():
    while True:
        headers = {}
        while True:
            line = proc.stdout.readline()
            if not line:
                return
            if line == b"\r\n":
                break
            key, value = line.decode().split(":", 1)
            headers[key.lower()] = value.strip()
        messages.put(json.loads(proc.stdout.read(int(headers["content-length"]))))

threading.Thread(target=reader, daemon=True).start()

def write(value):
    data = json.dumps(value).encode()
    proc.stdin.write(f"Content-Length: {len(data)}\r\n\r\n".encode() + data)
    proc.stdin.flush()

def notify(method, params):
    write({"jsonrpc": "2.0", "method": method, "params": params})

next_id = 100
def request(method, params):
    global next_id
    next_id += 1
    ident = next_id
    write({"jsonrpc": "2.0", "id": ident, "method": method, "params": params})
    deadline = time.monotonic() + 90
    while True:
        msg = messages.get(timeout=max(0.01, deadline - time.monotonic()))
        if "method" in msg and "id" in msg:
            write({"jsonrpc": "2.0", "id": msg["id"], "result": None})
        elif msg.get("id") == ident:
            if "error" in msg:
                raise RuntimeError(msg["error"])
            return msg["result"]

try:
    request("initialize", {"processId": None, "rootUri": root.as_uri(), "capabilities": {},
                           "initializationOptions": {"hasWidgets": True}})
    notify("initialized", {})
    uri = (root / "__LeanCoachSmoke__.lean").as_uri()
    source = "import LeanCoachTools\nexample (a : Nat) : a + 0 = a := by\n  rw [Nat.zero_add]\n"
    notify("textDocument/didOpen", {"dependencyBuildMode": "never", "textDocument": {
        "uri": uri, "languageId": "lean4", "version": 1, "text": source}})
    request("textDocument/waitForDiagnostics", {"uri": uri, "version": 1})
    session = request("$/lean/rpc/connect", {"uri": uri})["sessionId"]
    pos = {"line": 2, "character": 7}
    def rpc(method, params):
        return request("$/lean/rpc/call", {"textDocument": {"uri": uri}, "position": pos,
            "sessionId": session, "method": "LeanCoach." + method, "params": {"pos": pos, **params}})
    snap = rpc("snapshot", {})
    print("snapshot", json.dumps(snap, ensure_ascii=False), flush=True)
    assert snap["tactic"].strip() == "rw [Nat.zero_add]", snap
    assert snap["goals"][0]["hypotheses"][0]["name"] == "a", snap
    assert snap["lemmas"][0]["binders"][0]["kind"] == "explicit", snap
    assert snap["facts"]["tacticSucceeded"] is False, snap
    for code, accepted, closed in [
        ("rw [Nat.add_zero]", True, True),
        ("simp only [Nat.zero_add]", False, False),
        ("skip", True, False),
        ("sorry", False, False),
    ]:
        result = rpc("experiment", {"code": code})
        print("experiment", code, json.dumps(result, ensure_ascii=False), flush=True)
        assert (result["status"] == "accepted") == accepted, result
        assert result["closed"] == closed, result
    for code in ["skip", "apply id", "refine ?_"]:
        result = rpc("experiment", {"code": code})
        assert not result["changed"] and not result["closed"], result
    assert rpc("inspectName", {"name": "Nat.add_zero"})["name"] == "Nat.add_zero"
    assert rpc("inspectName", {"name": "NoSuchLeanCoachLemma"}) is None
    version = 1
    def load_source(text, position):
        global version, pos
        version += 1
        pos = position
        notify("textDocument/didChange", {"textDocument": {"uri": uri, "version": version},
            "contentChanges": [{"text": "import LeanCoachTools\n" + text}]})
        request("textDocument/waitForDiagnostics", {"uri": uri, "version": version})
        return rpc("snapshot", {})
    fixed = load_source("example (a : Nat) : a + 0 = a := by\n  rw [Nat.add_zero]\n",
                        {"line": 2, "character": 7})
    assert fixed["facts"]["declarationComplete"] is True, fixed
    assert fixed["facts"]["declarationHasSorry"] is False, fixed
    assert fixed["facts"]["tacticClosed"] is True, fixed
    assert fixed["facts"]["tacticSucceeded"] is True, fixed
    print("complete proof verified", flush=True)
    local = load_source("example (a b : Nat) (h : a = b) : b = a := by\n  exact h\n",
                        {"line": 2, "character": 8})
    assert local["lemmas"][0]["local"] is True, local
    assert local["facts"]["subjectTerm"] == "h", local
    assert rpc("experiment", {"code": "exact h.symm"})["closed"] is True
    assert rpc("experiment", {"code": "symm\nexact h"})["closed"] is True
    assert rpc("experiment", {"code": "exact h"})["status"] == "rejected"
    hypothesis = load_source("example (a : Nat) (h : a + 0 = a) : True := by\n  rw [Nat.zero_add] at h\n  trivial\n",
                        {"line": 2, "character": 7})
    assert hypothesis["facts"]["rwLocation"] == "hypothesis", hypothesis
    assert hypothesis["facts"]["rwHypothesis"] == "h", hypothesis
    assert hypothesis["facts"]["goal_subterm"] == "a + 0", hypothesis
    multi = load_source("example : True ∧ True := by\n  constructor\n  skip\n  skip\n",
                        {"line": 3, "character": 3})
    result = rpc("experiment", {"code": "exact True.intro"})
    assert result["closed"] is True and len(result["remainingGoals"]) == 1, result
    induction = load_source("example (n m : Nat) : n + m = m + n := by\n  induction n with\n  | zero => simp\n  | succ n ih => exact ih\n",
                            {"line": 4, "character": 22})
    print("induction", json.dumps(induction, ensure_ascii=False), flush=True)
    assert induction["facts"]["usesInductionHypothesis"] is True, induction
    assert induction["facts"]["inductionVariable"] == "n", induction
    assert "m" in induction["facts"]["generalizationCandidates"], induction
    assert induction["inductionRange"]["start"]["line"] == 2, induction
    unrelated = load_source("example (n m : Nat) : n + m = m + n := by\n  induction n with\n  | zero => simp\n  | succ n ih => rw [Nat.zero_add]\n",
                            {"line": 4, "character": 24})
    assert unrelated["facts"]["usesInductionHypothesis"] is False, unrelated
    indirect = load_source("theorem unfinished : True := by sorry\nexample : True := by\n  exact unfinished\n",
                           {"line": 3, "character": 8})
    assert indirect["facts"]["declarationComplete"] is False, indirect
    assert indirect["facts"]["declarationHasSorry"] is True, indirect
    assert rpc("experiment", {"code": "exact unfinished"})["closed"] is False
    application = load_source("example (a b c : Nat) : a ≤ c := by\n  apply Nat.le_trans\n",
                              {"line": 2, "character": 9})
    print("application facts", json.dumps(application["facts"], ensure_ascii=False), flush=True)
    assert application["facts"]["matchStatus"] == "matched", application
    assert "a" in json.loads(application["facts"]["matchAssignments"]).values(), application
    # The current goal after apply is the first premise. The original right
    # endpoint belongs to the second premise, not the first matching map.
    assert application["facts"]["stateSelection"] == "after-unsolved", application
    assert [g["type"] for g in application["goals"]] == ["a ≤ ?m", "?m ≤ c", "Nat"], application
    complete_apply = load_source("example (a b c : Nat) (h₁ : a ≤ b) (h₂ : b ≤ c) : a ≤ c := by\n  apply Nat.le_trans\n  · exact h₁\n  · exact h₂\n",
                                 {"line": 2, "character": 9})
    assert complete_apply["facts"]["declarationComplete"] is True, complete_apply
    assert "c" in json.loads(complete_apply["facts"]["matchAssignments"]).values(), complete_apply
    assert application["facts"]["tacticSucceeded"] is True, application
    assert application["facts"]["declarationComplete"] is False, application
    exact = load_source("example (a : Nat) : a + 0 = a := by\n  exact Nat.add_zero a\n",
                        {"line": 2, "character": 9})
    assert exact["facts"]["matchStatus"] == "matched", exact
    assert "a" in json.loads(exact["facts"]["matchAssignments"]).values(), exact
    empty_refine = load_source("example : True := by\n  refine ?_\n",
                               {"line": 2, "character": 5})
    assert empty_refine["facts"]["tacticStructuralProgress"] is False, empty_refine
    assert empty_refine["facts"]["declarationComplete"] is False, empty_refine
    identity = load_source("example : True := by\n  apply id\n",
                           {"line": 2, "character": 5})
    assert identity["facts"]["tacticStructuralProgress"] is False, identity
    completed_refine = load_source("example : True ∧ True := by\n  refine And.intro ?_ ?_\n  · exact True.intro\n  · exact True.intro\n",
                                   {"line": 2, "character": 5})
    assert completed_refine["facts"]["tacticStructuralProgress"] is True, completed_refine
    assert completed_refine["facts"]["declarationComplete"] is True, completed_refine
    renamed = load_source("example : ∀ n : Nat, n = n := by\n  intro\n  rename_i a\n  rfl\n",
                          {"line": 3, "character": 6})
    assert renamed["facts"]["tacticStructuralProgress"] is False, renamed
    declaration = load_source("example (n : Nat) : n = n := by rfl\n",
                              {"line": 1, "character": 0})
    assert declaration["facts"]["declarationComplete"] is True, declaration
    assert declaration["facts"]["declarationHasSorry"] is False, declaration
    assert declaration["declarationRange"]["start"] == {"line": 1, "character": 0}, declaration
    declaration_sorry = load_source("theorem unfinished : True := by sorry\nexample : True := by exact unfinished\n",
                                   {"line": 2, "character": 0})
    assert declaration_sorry["facts"]["declarationComplete"] is False, declaration_sorry
    assert declaration_sorry["facts"]["declarationHasSorry"] is True, declaration_sorry
    pipeline = load_source("def two : Nat → Nat\n  | 0 => 0\n  | 1 => 1\n  | n+2 => two n + 2\n"
                           "example (n : Nat) : two n = n := by\n  induction n <;> simp_all [two]\n",
                           {"line": 6, "character": 3})
    assert pipeline["facts"]["diagnosticAssociated"] is True, pipeline
    assert pipeline["facts"]["inductionFailure"] is True, pipeline
    assert pipeline["facts"]["tacticKind"] == "induction", pipeline
    unrelated_pipeline = load_source("example (n : Nat) : n = n := by\n  induction n <;> rfl\n  exact True.intro\n",
                                     {"line": 2, "character": 3})
    assert unrelated_pipeline["facts"]["diagnosticAssociated"] is False, unrelated_pipeline
    print("Lean helper smoke passed.", flush=True)
finally:
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
