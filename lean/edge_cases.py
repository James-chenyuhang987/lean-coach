"""Assert difficult state/diagnostic cases against a real Lean language server.

All fixture text is opened in memory. The supplied Lake project is never edited.
"""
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
diagnostics = {}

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
        elif msg.get("method") == "textDocument/publishDiagnostics":
            diagnostics[msg["params"]["uri"]] = msg["params"]["diagnostics"]
        elif msg.get("id") == ident:
            if "error" in msg:
                raise RuntimeError(msg["error"])
            return msg["result"]

try:
    request("initialize", {"processId": None, "rootUri": root.as_uri(), "capabilities": {}, "initializationOptions": {"hasWidgets": True}})
    notify("initialized", {})
    cases = {
        "compound_rw": "h2]", "reverse_rw": "← h", "applied_exact": "Nat.add_zero",
        "partial_apply": "Nat.le_trans", "simp_hypothesis": "simp only", "branch_simp": "simp only",
        "goal_definition": "Nat.zero_add", "local_sorry": "exact h", "simp_after": "@unsolved",
        "branch_after_simp": "@unsolved", "partial_exact": "Nat.le_trans", "custom_le": "exact w",
        "simp_reverse": "simp only", "simp_config": "simp (", "simp_erase": "simp [",
        "strict_to_nonstrict": "exact h",
        "nth_missing": "nth_rw", "nth_compound": "nth_rw", "nth_reverse": "nth_rw",
        "nth_hypothesis": "nth_rw", "rw_config": "rw (", "ring_parameters": "rw [",
        "group_parameters": "rw [", "norm_num_remaining": "norm_num", "ring_remaining": "ring\n",
        "rfl_remaining": "rfl", "sorry_api": "rw [", "namespace_api": "rw [",
        "direct_term": "sub_eq_add_neg", "direct_calc": "sub_eq_add_neg", "direct_data": "true",
        "direct_check": "Nat.zero_add", "direct_complete": "sub_eq_add_neg", "healthy_rewrite": "rw [",
        "distributive_shape": "rw [", "identity_shape": "rw [",
        "rw_non_proof": "rw [", "rw_value_term": "rw [", "rw_partial_value": "rw [",
        "rw_equality_partial": "rw [", "rw_equality_applied": "rw [", "rw_alias_equality": "rw [",
        "rw_iff_input": "rw [", "rw_definition_input": "rw [", "rw_unknown_input": "rw [",
        "rw_hole_input": "rw [", "rw_sorry_input": "rw [",
    }
    fixtures = pathlib.Path(__file__).resolve().parent.parent / "tests/lean-edge-fixtures"
    passed = 0
    for name, marker in cases.items():
        if len(sys.argv) > 2 and name not in sys.argv[2:]: continue
        source = "import LeanCoachTools\n" + (fixtures / (name + ".lean")).read_text()
        offset = source.index(marker) if marker != "@unsolved" else 0
        prefix = source[:offset]
        pos = {"line": prefix.count("\n"), "character": len(prefix.rsplit("\n", 1)[-1])}
        uri = (root / ("__LeanCoachEdge_" + name + ".lean")).as_uri()
        notify("textDocument/didOpen", {"dependencyBuildMode": "never", "textDocument": {"uri": uri, "languageId": "lean4", "version": 1, "text": source}})
        request("textDocument/waitForDiagnostics", {"uri": uri, "version": 1})
        if marker == "@unsolved":
            pos = next(d["range"]["start"] for d in diagnostics.get(uri, []) if d["message"].startswith("unsolved goals"))
        session = request("$/lean/rpc/connect", {"uri": uri})["sessionId"]
        def rpc(method, params=None, at=None):
            at = at or pos
            return request("$/lean/rpc/call", {"textDocument": {"uri": uri}, "position": at,
                "sessionId": session, "method": "LeanCoach." + method, "params": {"pos": at, **(params or {})}})
        result = rpc("snapshot")
        facts = result["facts"]
        no_goal = name in ["direct_data", "direct_check", "direct_complete"]
        assert bool(result["goals"]) is not no_goal, (name, result)
        assert "debugGoals" not in facts and "debugAfter" not in facts, (name, result)
        assert facts["diagnosticAssociated"] is (name not in ["local_sorry", "direct_data", "direct_check", "direct_complete", "healthy_rewrite"]), (name, result)
        if name in ["rw_non_proof", "rw_value_term", "rw_partial_value"]:
            assert facts.get("rwInputKind") == "non_rewrite", result
            assert "ℕ" in facts.get("rwInputType", ""), result
            assert "rwPattern" not in facts, result
        elif name in ["rw_equality_partial", "rw_equality_applied", "rw_alias_equality"]:
            assert facts.get("rwInputKind") == "equality", result
            assert facts.get("rwInputType") and facts.get("rwPattern"), result
        elif name == "rw_iff_input":
            assert facts.get("rwInputKind") == "iff", result
            assert "↔" in facts.get("rwInputType", ""), result
        elif name in ["rw_definition_input", "rw_unknown_input", "rw_hole_input", "rw_sorry_input"]:
            assert "rwInputKind" not in facts and "rwInputType" not in facts, result
        elif name == "compound_rw":
            assert result["goals"][0]["type"] == "b + c = b + c", result
            assert facts["rwTerm"] == "h2" and facts["rwRuleIndex"] == "1" and facts["rwRuleCount"] == "2", result
            assert [lemma["name"] for lemma in result["lemmas"]] == ["h2"], result
            # The extension normalizes its anchor to the whole tactic start.
            at = result["tacticRange"]["start"]
            assert rpc("snapshot", at=at)["facts"]["rwTerm"] == "h2", result
            experiment = rpc("experiment", {"code": "rfl"}, at=at)
            assert experiment["status"] == "accepted" and experiment["closed"], experiment
        elif name == "reverse_rw":
            assert facts["rwPattern"] == "b + 0" and facts["rwReplacement"] == "a", result
        elif name == "applied_exact":
            assert facts["subjectType"] == "a + 0 = a" and facts["subjectConclusion"] == "a + 0 = a", result
        elif name in ["partial_apply", "partial_exact"]:
            assert "→" in facts["subjectType"], result
            assert ("→" in facts["subjectConclusion"]) is (name == "partial_exact"), result
        elif name == "simp_hypothesis":
            assert facts["simpOnly"] and facts["simpCanReplay"], result
            assert facts["simpArguments"] == ["Nat.zero_add"], result
            assert facts["simpLocation"] == "hypothesis" and facts["simpHypothesis"] == "h", result
        elif name == "branch_simp":
            assert result["tactic"].strip() == "simp only" and result["goals"][0]["type"] == "p", result
        elif name == "goal_definition":
            assert facts["goalDefinition"] == "twice", result
        elif name == "local_sorry":
            assert facts["declarationHasSorry"] and not facts["declarationComplete"], result
        elif name in ["simp_after", "branch_after_simp"]:
            assert facts["stateSelection"] == "after-unsolved" and result["goals"][0]["type"] == "p", result
            assert result["tactic"].strip() == "simp only [and_true]", result
            # A constructor exists for the original conjunction, but not for p.
            experiment = rpc("experiment", {"code": "constructor"})
            assert experiment["status"] == "rejected", experiment
            if name == "branch_after_simp":
                later_prefix = source[:source.index("trivial")]
                later = {"line": later_prefix.count("\n"), "character": len(later_prefix.rsplit("\n", 1)[-1])}
                unrelated = rpc("snapshot", at=later)
                assert unrelated["tactic"].strip() == "trivial", unrelated
                assert unrelated["facts"]["diagnosticAssociated"] is False, unrelated
        elif name == "custom_le":
            assert facts["subjectTypeHead"] == "Wrap" and facts["hasCoercion"] is False, result
        elif name == "simp_reverse":
            assert facts["simpArguments"] == ["← h"] and facts["simpCanReplay"], result
        elif name == "simp_config":
            assert not facts["simpCanReplay"], result
        elif name == "simp_erase":
            assert facts["simpArguments"] == ["-Nat.add_zero"] and not facts["simpCanReplay"], result
        elif name == "strict_to_nonstrict":
            assert facts["goalHead"] == "LE.le" and facts["subjectTypeHead"] == "LT.lt", result
            assert facts["goalRelation"] == "LE.le" and facts["subjectRelation"] == "LT.lt", result
        elif name.startswith("nth_"):
            assert facts["tacticKind"] == "nth_rw" and facts["rwCanReplay"], result
            assert facts["rwOccurrences"] == (["3"] if name in ["nth_missing", "nth_hypothesis"] else ["2"]), result
            if name == "nth_missing":
                assert facts["rwHeadName"] == "h" and not facts["rwHasExplicitArgs"], result
                experiment = rpc("experiment", {"code": "nth_rw 2 [h]"})
                assert experiment["status"] == "accepted" and experiment["changed"], experiment
            elif name == "nth_compound":
                assert facts["rwRuleIndex"] == "1" and facts["rwTerm"] == "k", result
                assert result["goals"][0]["type"] == "(a + b) * c = a * c + b * c", result
            elif name == "nth_reverse":
                assert facts["rwReverse"] and facts["rwPattern"] == "c" and facts["rwReplacement"] == "a + b", result
            else:
                assert facts["rwLocation"] == "hypothesis" and facts["rwHypothesis"] == "k", result
                assert "mul" in facts["goalOperations"] and "add" in facts["goalOperations"], result
        elif name == "rw_config":
            assert not facts["rwCanReplay"], result
        elif name in ["ring_parameters", "group_parameters", "namespace_api"]:
            expected = {"ring_parameters": "add_comm", "group_parameters": "inv_mul_cancel", "namespace_api": "MyGroup.reverse_inverse"}[name]
            assert facts["rwHeadName"] == expected and facts["rwHasExplicitArgs"], result
            lemma = next(item for item in result["lemmas"] if item["name"] == expected)
            assert any(item["kind"] == "instance" for item in lemma["binders"]), result
            assert not lemma["hasSorry"], result
            if name != "ring_parameters": assert "inv" in facts["goalOperations"], result
        elif name in ["norm_num_remaining", "ring_remaining", "rfl_remaining"]:
            assert facts["tacticKind"] == name.removesuffix("_remaining"), result
        elif name == "sorry_api":
            lemma = rpc("inspectName", {"name": "MyRing.unfinished"})
            assert lemma["hasSorry"], lemma
            experiment = rpc("experiment", {"code": "exact MyRing.unfinished a"})
            assert experiment["status"] == "rejected" and not experiment["changed"], experiment
        elif name in ["direct_term", "direct_calc"]:
            assert facts["tacticKind"] == "exact" and facts["directTermProof"], result
            assert facts["subjectTerm"] == "sub_eq_add_neg a b", result
            assert facts.get("subjectType") == "a - b = a + -b", result
            experiment = rpc("experiment", {"code": "symm\nexact sub_eq_add_neg a b"})
            assert experiment["status"] == "accepted" and experiment["closed"], experiment
        elif name in ["direct_data", "direct_check"]:
            assert not facts.get("directTermProof", False), result
        elif name == "direct_complete":
            assert facts["declarationComplete"] and not facts["declarationHasSorry"], result
        elif name == "healthy_rewrite":
            assert facts["rwTerm"] == "(mul_comm a b)" and facts["rwHeadName"] == "mul_comm", result
            assert facts["rwPattern"] == "a * b" and facts["rwReplacement"] == "b * a", result
            assert any(lemma["name"] == "mul_comm" for lemma in result["lemmas"]), result
        elif name == "distributive_shape":
            assert facts["rwDistributiveFamily"] == "add", result
        elif name == "identity_shape":
            assert facts["rwIdentityFamily"] == "inv", result
        passed += 1
        print(f"PASS {name}", flush=True)
        notify("textDocument/didClose", {"textDocument": {"uri": uri}})
    print(f"Lean edge cases passed: {passed} fixtures.", flush=True)
finally:
    proc.terminate()
    try: proc.wait(timeout=5)
    except subprocess.TimeoutExpired: proc.kill()
