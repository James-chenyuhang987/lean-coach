import * as vscode from 'vscode';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import type { HintViewModel } from '../../src/core/types';
interface Api { analyzeAt(uri: vscode.Uri, pos: vscode.Position): Promise<void>; getView(): HintViewModel | undefined }
async function waitFor(check: () => boolean, label: string, timeout = Number(process.env.LEAN_COACH_TEST_TIMEOUT_MS) || 90000): Promise<void> {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 200)); }
  throw new Error(`Timed out: ${label}`);
}
export async function run(): Promise<void> {
  const folder = vscode.workspace.workspaceFolders![0].uri.fsPath;
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(folder, 'CoachExample.lean')));
  await vscode.window.showTextDocument(document);
  const extension = vscode.extensions.getExtension<Api>('james-chenyuhang987.lean-coach');
  assert(extension, 'Lean Coach extension is installed in development host');
  await vscode.commands.executeCommand('leanCoach.open',document.uri);
  const api = await extension.activate();
  // The test host always has its own temporary user-data directory.
  await vscode.commands.executeCommand('leanCoach.language','zh-CN');
  const commands = await vscode.commands.getCommands();
  for (const id of ['leanCoach.home.focus','leanCoach.open','leanCoach.search','leanCoach.history','leanCoach.inspectCursor','leanCoach.inspectError',
    'leanCoach.configureAutoUpdate','leanCoach.checkForUpdates'])
    assert(commands.includes(id),id);
  assert.equal(vscode.workspace.getConfiguration('leanCoach').get('autoUpdate'), 'vscode');
  assert.equal(api.getView(),undefined,'Opening navigation alone must not analyze or modify the document');
  console.log('PASS Lean Coach sidebar and editor command open without running a diagnosis');
  await waitFor(() => vscode.languages.getDiagnostics(document.uri).some(d => d.severity === vscode.DiagnosticSeverity.Error), 'official Lean diagnostics for inline actions');
  const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', document.uri);
  assert(!lenses.some(l => l.command?.command.startsWith('leanCoach.')), 'no Coach rows above the source');
  const icons = async () => {
    const range = new vscode.Range(document.positionAt(0),document.positionAt(document.getText().length));
    const hints = await vscode.commands.executeCommand<vscode.InlayHint[]>('vscode.executeInlayHintProvider', document.uri, range);
    return hints.filter(h => Array.isArray(h.label) && h.label[0].value.trim() === '✨');
  };
  const iconAt = async (line: number) => {
    for (let i=0;i<25;i++) {
      const row = (await icons()).filter(h => h.position.line === line);
      if (row.length) {
        assert.equal(row.length,1);
        assert(row[0].position.isEqual(document.lineAt(line).range.end));
        const label = row[0].label;
        assert(Array.isArray(label) && label[0].command, JSON.stringify(row[0]));
        return label[0].command;
      }
      await new Promise(r=>setTimeout(r,100));
    }
    throw new Error('Missing Coach icon on line '+line);
  };
  await iconAt(2);
  const diagnostic = vscode.languages.getDiagnostics(document.uri).find(d=>d.severity===vscode.DiagnosticSeverity.Error && d.range.start.line===2);
  assert(diagnostic,'current diagnostic');
  await vscode.commands.executeCommand('leanCoach.inspectError',diagnostic,document.version-1,document.uri.toString());
  assert.equal(api.getView(),undefined,'stale row ignored');
  const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider',
    document.uri, diagnostic.range, vscode.CodeActionKind.QuickFix.value);
  const quick = actions.find(a=>a.command?.command === 'leanCoach.inspectError');
  assert(quick?.command && !quick.edit && !quick.isPreferred, 'Non-editing Coach quick fix on the real error');
  assert.equal(api.getView(),undefined,'opening the menu alone does not diagnose');
  await vscode.commands.executeCommand(quick.command.command,...quick.command.arguments!);
  console.log('PASS Quick Fix opens the selected diagnostic on demand');
  assert.equal(vscode.window.activeTextEditor?.selection.active.line,2);
  console.log('PASS stale sidebar entry ignored, fresh entry navigates and runs Debug');
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.layer, 1);
  assert(api.getView()?.question?.includes('a + 0'));
  assert(api.getView()?.everyday?.story.setup.includes('盒子'));
  assert.equal(api.getView()?.board?.check.right, '右边');
  assert.equal(api.getView()?.box?.focus, 'a + 0');
  assert(api.getView()?.verification);
  assert.equal(api.getView()?.mode,'debug');
  assert(api.getView()?.leanVersion?.startsWith('4.'));
  assert(api.getView()?.beforeGoals?.[0].type.includes('a + 0'));
  assert(api.getView()?.canApply, JSON.stringify(api.getView()));
  await vscode.commands.executeCommand('leanCoach.switchMode', 'debug');
  assert.equal(api.getView()?.mode, 'debug');
  assert(api.getView()?.checks?.some(c => c.status === 'accepted' && c.closed));
  await vscode.commands.executeCommand('leanCoach.switchMode', 'engineer');
  assert.equal(api.getView()?.mode, 'engineer');
  assert(api.getView()?.checks?.some(c => c.code && c.durationMs >= 0));
  await vscode.commands.executeCommand('leanCoach.switchMode', 'debug');
  assert(api.getView()?.debug?.title);
  assert(api.getView()?.canAskModel);
  assert.equal(api.getView()?.modelSuggestion, undefined);
  assert((await vscode.commands.getCommands()).includes('leanCoach.settings'));
  const original=api.getView()!;
  await vscode.commands.executeCommand('leanCoach.language','en');
  await waitFor(()=>api.getView()?.debug?.compare?.[0]==='Pattern','English diagnosis');
  const translated=api.getView()!;
  assert.equal(translated.sessionId,original.sessionId);
  assert.equal(translated.trialVersion,original.trialVersion);
  assert.equal(translated.debug?.title,'Wrong side of the operation');
  assert.deepEqual(translated.checks,original.checks);
  assert.equal(translated.originalDiagnostic,original.originalDiagnostic);
  assert.equal(translated.modelSuggestion,undefined);
  assert.equal((await iconAt(2)).title,'Lean Coach: Diagnose Error');
  await vscode.commands.executeCommand('leanCoach.mine');
  await waitFor(()=>vscode.window.tabGroups.all.some(group=>group.tabs.some(tab=>tab.label==='Learning memory')),'English memory title');
  await vscode.commands.executeCommand('leanCoach.language','zh-CN');
  await waitFor(()=>api.getView()?.debug?.title===original.debug?.title,'restore Chinese');
  await waitFor(()=>vscode.window.tabGroups.all.some(group=>group.tabs.some(tab=>tab.label.includes('学习记忆'))),'Chinese memory title');
  await vscode.commands.executeCommand('leanCoach.revealSource');
  console.log('PASS live English/Chinese switch, memory, diagnostics, inline tooltip and session identity');
  if (process.env.LEAN_COACH_CORE_TEST==='1') {
    const before=document.getText();
    await vscode.commands.executeCommand('leanCoach.tryStep','rw [Nat.add_zero]',document.version);
    const checked=api.getView()?.trial;
    assert(checked?.status==='done' && checked.canCopy && checked.comparison?.after.length===0);
    await vscode.commands.executeCommand('leanCoach.language','en');
    const englishTrial=api.getView()?.trial;
    assert(englishTrial?.status==='done' && englishTrial.id===checked.id && englishTrial.message.includes('closed'));
    await vscode.commands.executeCommand('leanCoach.language','zh-CN');
    assert.deepEqual(api.getView()?.trial,checked);
    assert.equal(document.getText(),before);
    await vscode.commands.executeCommand('leanCoach.applyRepair',document.version);
    await waitFor(()=>api.getView()?.status==='resolved','verified core edit');
    assert(document.getText().includes('rw [Nat.add_zero]'));
    assert(api.getView()?.proofCompleted);
    console.log('PASS standard library: trial, goal comparison, apply and full proof verification');
    const edit = new vscode.WorkspaceEdit();
    const source = 'example (P Q : Prop) : P ∧ Q ↔ Q ∧ P := by\n  ap\n';
    edit.replace(document.uri, new vscode.Range(document.positionAt(0),document.positionAt(document.getText().length)), source);
    assert(await vscode.workspace.applyEdit(edit));
    await waitFor(() => vscode.languages.getDiagnostics(document.uri).some(d => /unknown tactic/i.test(d.message)), 'partially typed ap');
    const icon = await iconAt(1);
    assert.deepEqual((await icons()).map(h => h.position.line),[1]);
    await vscode.commands.executeCommand(icon.command,...(icon.arguments ?? []));
    assert.equal(vscode.window.visibleTextEditors.find(e => e.document === document)?.selection.active.line,1);
    assert.equal(document.getText(),source);
    assert.match(api.getView()?.originalDiagnostic ?? '', /unknown tactic/i,JSON.stringify(api.getView()));
    console.log('PASS partial tactic ap has one clickable icon, no duplicate on by');
    const proofs = [
      'theorem once (P : Prop) (p : P) : P ∧ P := by',
      '  have copy : P := by',
      '    exact p',
      '  constructor',
      '  · exact copy',
      '  · exact copy',
      'example (P : Prop) (h : P) : P := h',
      'example : Nat := 1',
      '-- theorem ignored : True := by trivial'
    ].join('\n');
    const write = new vscode.WorkspaceEdit();
    write.replace(document.uri,new vscode.Range(document.positionAt(0),document.positionAt(document.getText().length)),proofs);
    assert(await vscode.workspace.applyEdit(write));
    await vscode.window.showTextDocument(document,vscode.ViewColumn.One);
    const bulbs=async()=>{
      const hints=await vscode.commands.executeCommand<vscode.InlayHint[]>('vscode.executeInlayHintProvider',document.uri,
        new vscode.Range(document.positionAt(0),document.positionAt(document.getText().length)));
      return hints.filter(h=>Array.isArray(h.label) && h.label[0].value==='💡');
    };
    assert.equal((await bulbs()).length,0);
    await vscode.commands.executeCommand('leanCoach.switchMode','beginner');
    const lights=await bulbs();
    assert.deepEqual(lights.map(h=>h.position.line),[0,6]);
    const parts=lights[0].label;
    assert(Array.isArray(parts)&&parts[0].command);
    const editor=vscode.window.visibleTextEditors.find(e=>e.document===document)!;
    editor.selection = new vscode.Selection(5,10,5,10);
    await vscode.commands.executeCommand(parts[0].command.command,...parts[0].command.arguments!);
    assert.equal(editor.selection.active.line,5);
    await vscode.commands.executeCommand('leanCoach.search');
    assert.equal(editor.selection.active.line,5);
    assert.deepEqual((await bulbs()).map(h=>h.position.line),[0,6]);
    console.log('PASS beginner search preserves the active proof position and reader');
    assert.equal(document.getText(),proofs);
    await vscode.commands.executeCommand('leanCoach.switchMode','debug');
    assert.equal((await bulbs()).length,0);
    console.log('PASS one bulb per proof, nested tactics, direct proof, preserved cursor, cleanup');
    return;
  }
  await vscode.commands.executeCommand('leanCoach.askModel');
  assert.equal(api.getView()?.modelSuggestion?.status, 'error');
  assert(api.getView()?.modelSuggestion?.text?.includes('设置'));
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.layer, 2, JSON.stringify(api.getView()));
  assert.equal(api.getView()?.history?.length, 1);
  assert.equal(api.getView()?.history?.[0].layer, 1);
  assert(api.getView()?.canRevealSource);
  assert(api.getView()?.box?.pattern?.includes('0 +'));
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.layer, 3);
  assert.equal(api.getView()?.canAdvance, false);
  assert(!JSON.stringify(api.getView()?.history ?? []).includes('Nat.add_zero'));
  const beforeTrial = document.getText();
  const trialVersion = api.getView()?.trialVersion;
  assert.equal(trialVersion, document.version);
  await vscode.commands.executeCommand('leanCoach.tryStep', 'rw [Nat.zero_add]', trialVersion);
  const failedTrial = api.getView()?.trial;
  assert(failedTrial?.status === 'done' && failedTrial.diagnostic?.includes('pattern'));
  assert.equal(failedTrial.canCopy, false);
  assert(failedTrial.nextStep.includes('报错'));
  await vscode.commands.executeCommand('leanCoach.tryStep', 'rw [Nat.add_zero]', trialVersion);
  const passedTrial = api.getView()?.trial;
  assert(passedTrial?.status === 'done' && passedTrial.canCopy);
  assert.deepEqual(passedTrial.comparison?.before.map(goal => goal.type), ['a + 0 = a']);
  assert.deepEqual(passedTrial.comparison?.after, []);
  assert.equal(api.getView()?.previousTrial?.code, failedTrial.code);
  assert.equal(document.getText(), beforeTrial);
  await vscode.commands.executeCommand('leanCoach.applyRepair', document.version - 1);
  assert.equal(document.getText(), beforeTrial);
  await vscode.commands.executeCommand('leanCoach.applyRepair', document.version);
  assert(document.getText().includes('rw [Nat.add_zero]'),document.getText());
  await waitFor(() => ['resolved', 'error', 'cancelled'].includes(api.getView()?.status ?? ''), 'recheck after repair');
  assert.equal(api.getView()?.status, 'resolved', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.proofCompleted, true);
  assert.deepEqual(api.getView()?.comparison?.before.map(goal => goal.type), ['a + 0 = a']);
  assert.deepEqual(api.getView()?.comparison?.after, []);
  assert.equal(api.getView()?.trial, undefined);
  assert.equal(api.getView()?.everyday, undefined);
  assert.equal(api.getView()?.previousTrial, undefined);
  await vscode.commands.executeCommand('leanCoach.tryStep', 'rfl', trialVersion);
  assert.equal(api.getView()?.trial, undefined);
  assert.equal(api.getView()?.modelSuggestion, undefined);
  console.log('PASS extension end-to-end: analyze → three layers → student edit → proof complete');
  const setSource = async (source: string) => {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), source);
    assert(await vscode.workspace.applyEdit(edit));
  };
  const lattice = 'import Mathlib\nvariable {α : Type} [SemilatticeInf α] (x y : α)\nexample : x ⊓ y = y ⊓ x := by\n  ';
  await setSource(lattice+'ap\n');
  await waitFor(() => vscode.languages.getDiagnostics(document.uri).some(d => d.range.start.line === 3 && /unknown tactic/i.test(d.message)), 'ap in a lattice proof');
  await iconAt(3);
  assert.deepEqual((await icons()).map(h=>h.position.line),[3]);
  await setSource(lattice+'apply antisymm\nexample : False := by\n  exact True.intro\n');
  await waitFor(() => vscode.languages.getDiagnostics(document.uri).some(d => d.range.start.line === 5), 'an independent type mismatch');
  await iconAt(3);
  await iconAt(5);
  assert.deepEqual((await icons()).map(h=>h.position.line).sort(),[3,5]);
  console.log('PASS lattice screenshots: ap and apply antisymm, neighboring errors stay separate');
  const joined = lattice+'apply le_antisymm\n\n  apply -- keep this comment\n  apply inf_le_right\n  apply inf_le_left\n  apply le_inf\n  apply inf_le_right\n  apply inf_le_left\n';
  await setSource(joined);
  await waitFor(()=>vscode.languages.getDiagnostics(document.uri).some(d=>d.range.start.line===6 && /Unknown identifier `apply`/i.test(d.message)), 'joined apply diagnostic');
  for (const line of [6,7]) {
    const action = await iconAt(line);
    await vscode.commands.executeCommand(action.command,...(action.arguments ?? []));
    const view = api.getView()!;
    assert.equal(view.debug?.issue,'incompleteApply',JSON.stringify(view));
    assert.equal(view.source?.line,6);
    assert.equal(view.checks?.length,1);
    assert.equal(view.checks[0].code,'apply le_inf');
    assert.equal(view.checks[0].declarationPassed,true);
    assert(view.canApply);
    if (line===7) assert(view.originalDiagnostic?.includes('inf_le_left'));
    assert.equal(document.getText(),joined);
  }
  await vscode.commands.executeCommand('leanCoach.applyRepair',document.version-1);
  assert.equal(document.getText(),joined);
  await vscode.commands.executeCommand('leanCoach.applyRepair',document.version);
  assert.equal(document.getText(),joined.replace('apply --','apply le_inf --'));
  await waitFor(()=>api.getView()?.proofCompleted===true,'only the bare apply changed and the original proof passed');
  await waitFor(()=>!vscode.languages.getDiagnostics(document.uri).some(d=>d.severity===vscode.DiagnosticSeverity.Error),'both red lines cleared');
  console.log('PASS both lattice error icons trace the missing lemma, keep the following lines and verify the full proof');
  const setError = 'import Mathlib\nexample (s t : Set ℕ) (x : ℕ) (ht : x ∈ t) : x ∈ s ∪ t := by\n  exact ht\n';
  await setSource(setError);
  const sourceEditor = vscode.window.activeTextEditor!;
  sourceEditor.selection = new vscode.Selection(2,3,2,3);
  await vscode.commands.executeCommand('leanCoach.inspectCursor');
  assert.equal(api.getView()?.debug?.title,'集合的成员条件');
  assert(api.getView()?.canApply, JSON.stringify(api.getView()));
  await vscode.commands.executeCommand('leanCoach.applyRepair', document.version);
  assert(document.getText().includes('right; assumption'),document.getText());
  await waitFor(()=>api.getView()?.proofCompleted === true, 'verified union repair');
  await setSource('import Mathlib\nexample (P Q : Prop) (h : P ↔ Q) (hp : P) : Q := by\n  exact h.mpr hp\n');
  await api.analyzeAt(document.uri,new vscode.Position(2,3));
  assert.equal(api.getView()?.debug?.title,'等价有两个方向');
  assert(api.getView()?.checks?.some(c=>c.code.includes('h.mp ') && c.closed));
  await setSource('import Mathlib\nexample (s t : Set ℕ) : s ∩ t = t ∩ s := by\n  rfl\n');
  await api.analyzeAt(document.uri,new vscode.Position(2,3));
  assert.equal(api.getView()?.status,'hint');
  assert(api.getView()?.checks?.some(c=>c.code === 'ext x' && !c.closed && c.remainingGoals[0].type.includes('↔')));
  console.log('PASS MIL Debug: union repair, iff direction and set extensionality');
  const broken = 'import Mathlib\nexample (a : Nat) : a + 0 = a := by\n  rw [Nat.zero_add]\n';
  await setSource(broken);
  await api.analyzeAt(document.uri,new vscode.Position(2, 3));
  assert(api.getView()?.debug?.recall?.includes('1 次已确认修复'),JSON.stringify(api.getView()?.debug));
  await vscode.commands.executeCommand('leanCoach.mine');
  await waitFor(()=>vscode.window.tabGroups.all.some(group=>group.tabs.some(tab=>tab.label.includes('学习记忆'))),'memory panel');
  await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  await vscode.window.showTextDocument(document);
  console.log('PASS Debug applied verified edit, recalled local fix and opened mind map');
  for (const replacement of ['sorry', 'admit', 'skip']) {
    await setSource(broken); await api.analyzeAt(document.uri, new vscode.Position(2, 3));
    assert.equal(api.getView()?.status, 'hint');
    await setSource(broken.replace('rw [Nat.zero_add]', replacement));
    if (replacement === 'skip') {
      await waitFor(() => api.getView()?.trialVersion === document.version, 'current skip diagnostic');
      assert.equal(api.getView()?.status, 'hint');
      assert.match(api.getView()?.originalDiagnostic ?? '', /^unsolved goals/);
      assert.equal(api.getView()?.box?.target, 'a + 0 = a');
    } else {
      await waitFor(() => api.getView()?.status === 'cancelled', `placeholder ${replacement}`);
    }
    assert.notEqual(api.getView()?.proofCompleted, true);
  }
  const unfinished = 'import Mathlib\nexample (P : Prop) : P → P := by\n  intro hp\n';
  await setSource(unfinished);
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert.equal(api.getView()?.box?.target, 'P', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.trialAfter, 3);
  assert.equal(api.getView()?.canApply, false);
  assert(api.getView()?.checks?.some(c => c.code === 'exact hp' && c.closed));
  assert(api.getView()?.text.includes('hp : P'));
  await vscode.commands.executeCommand('leanCoach.nextHint');
  const continuation = api.getView()?.sessionId;
  const note = new vscode.WorkspaceEdit();
  note.insert(document.uri, document.positionAt(unfinished.length), '-- 我的笔记\n');
  assert(await vscode.workspace.applyEdit(note));
  await waitFor(() => api.getView()?.trialVersion === document.version, 'the unfinished goal survives a comment');
  assert.equal(api.getView()?.sessionId, continuation);
  assert.equal(api.getView()?.layer, 2);
  await vscode.commands.executeCommand('leanCoach.tryStep', 'exact hp', document.version);
  const followup = api.getView()?.trial;
  assert(followup?.status === 'done' && followup.canCopy, JSON.stringify(followup));
  assert.equal(followup.comparison?.before[0].type, 'P');
  assert(followup.comparison?.before[0].hypotheses.some(h => h.name === 'hp' && h.type === 'P'));
  assert.deepEqual(followup.comparison?.after, []);
  assert(followup.nextStep.includes('下一行'));
  assert(!document.getText().includes('exact hp'));
  const append = new vscode.WorkspaceEdit();
  append.insert(document.uri, document.lineAt(2).range.end, '\n  exact hp');
  assert(await vscode.workspace.applyEdit(append));
  await waitFor(() => api.getView()?.status === 'resolved', 'continue after intro');
  assert.equal(api.getView()?.proofCompleted, true);
  console.log('PASS continuation: intro → edit notes → exact hp on remaining goal → completed proof');
  await setSource(unfinished);
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  const badAppend = new vscode.WorkspaceEdit();
  badAppend.insert(document.uri, document.lineAt(2).range.end, '\n  exact missingProof');
  assert(await vscode.workspace.applyEdit(badAppend));
  await waitFor(() => api.getView()?.trialVersion === document.version || api.getView()?.status === 'resolved',
    'failing follow-up to a successful intro');
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  assert(api.getView()?.originalDiagnostic?.includes('missingProof'));
  assert.equal(api.getView()?.source?.line, 4);
  await setSource('import Mathlib\nexample (Rain Wet : Prop) (h : Rain → Wet) (k : Wet → Rain) : Wet → Rain := by\n  exact h\n');
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  assert.deepEqual(api.getView()?.everyday?.implication, { premise: 'Rain', conclusion: 'Wet' });
  assert(api.getView()?.everyday?.transfer.right.includes('反方向'));
  assert(api.getView()?.everyday?.story.nudge.includes('洒水车'));
  assert.equal(api.getView()?.board?.check.right, 'Wet');
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.box?.pattern, 'Rain → Wet');
  assert.equal(api.getView()?.box?.target, 'Wet → Rain');
  assert(!JSON.stringify(api.getView()).includes('exact k'));
  await setSource('import Mathlib\nexample (x y z : Nat) : (x + y) + z = (x + z) + y := by\n  rw [← Nat.add_assoc]\n');
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert(api.getView()?.everyday?.story.setup.includes('三摞书'));
  await setSource('import Mathlib.Data.Nat.Basic\nexample (x y z : Nat) : (x + y) + z = (x + z) + y := by\n  rw [← Nat.add_assoc]\n');
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert(api.getView()?.everyday?.story.setup.includes('三摞书'), JSON.stringify(api.getView()));
  await setSource('import Mathlib\nexample (P Q : Prop) (h : P → Q) : Q := by\n  exact h\n');
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.board?.check.right, '⊢ P');
  assert.equal(api.getView()?.everyday?.transfer.right, 'P');
  assert.equal(api.getView()?.everyday?.version, document.version);
  await vscode.commands.executeCommand('leanCoach.tryStep', 'apply h', document.version);
  const worked = api.getView()?.trial;
  assert(worked?.status === 'done' && worked.comparison?.after[0].type === 'P');
  assert.equal(api.getView()?.everyday?.transfer.right, worked.comparison.after[0].type);
  console.log('PASS extension everyday: implication direction, grouping and predicted premise confirmed by Lean');
  const progress = new vscode.WorkspaceEdit();
  progress.replace(document.uri, new vscode.Range(2, 2, 2, 9), 'apply h');
  assert(await vscode.workspace.applyEdit(progress));
  await waitFor(() => ['resolved', 'error', 'cancelled', 'unknown'].includes(api.getView()?.status ?? ''), 'local repair with remaining premise');
  assert.equal(api.getView()?.status, 'resolved', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.proofCompleted, false);
  assert.deepEqual(api.getView()?.comparison?.before.map(goal => goal.type), ['Q']);
  assert.deepEqual(api.getView()?.comparison?.after.map(goal => goal.type), ['P']);
  console.log('PASS extension outcomes: placeholders and skip rejected; local progress distinct from complete proof');
  await setSource('import Mathlib\nexample (P Q : Prop) (hP : P) (hQ : Q) : P ∧ Q := by\n  exact And.intro\n');
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  const refined = new vscode.WorkspaceEdit();
  refined.replace(document.uri, new vscode.Range(2, 2, 2, 17), 'refine And.intro ?_ ?_\n  · exact hP\n  · exact hQ');
  assert(await vscode.workspace.applyEdit(refined));
  await waitFor(() => ['resolved', 'error', 'cancelled', 'unknown'].includes(api.getView()?.status ?? ''), 'refine with filled subgoals');
  assert.equal(api.getView()?.status, 'resolved', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.proofCompleted, true);
  console.log('PASS extension complete refine proof with all holes filled');
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert.equal(api.getView()?.status, 'idle', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.canRetry, false);
  await setSource(broken); await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  await vscode.commands.executeCommand('leanCoach.cancel');
  assert.equal(api.getView()?.canRetry, true);
  await vscode.commands.executeCommand('leanCoach.retry');
  assert.equal(api.getView()?.status, 'hint'); assert.equal(api.getView()?.layer, 1);
  await vscode.commands.executeCommand('leanCoach.revealSource');
  assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), document.uri.toString());
  console.log('PASS extension interaction: history, healthy code, retry and return to source');
  await setSource(broken.replace('Nat.zero_add', 'Nat.zero'));
  await api.analyzeAt(document.uri, new vscode.Position(2, 3));
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  assert(api.getView()?.title.includes('放进去的是什么'));
  assert(api.getView()?.nextStep?.includes('查看'));
  assert(!JSON.stringify(api.getView()).includes('定义相等'));
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.layer, 2);
  assert(api.getView()?.text.includes('自然数'));
  assert(api.getView()?.history?.[0].nextStep);
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.layer, 3);
  assert(!api.getView()?.canAdvance);
  assert(!JSON.stringify(api.getView()?.history ?? []).includes('Nat.add_zero'));
  await vscode.commands.executeCommand('leanCoach.revealSource');
  assert.equal(vscode.window.visibleTextEditors.filter(e => e.document.uri.toString() === document.uri.toString()).length, 1,
    'Return to source must reuse its editor rather than opening another copy');
  await setSource(broken.replace('Nat.zero_add', 'Nat.add_zero'));
  await waitFor(() => ['resolved', 'error', 'unknown', 'cancelled'].includes(api.getView()?.status ?? ''), 'repair after non-proof rewrite input');
  assert.equal(api.getView()?.status, 'resolved', JSON.stringify(api.getView()));
  assert(api.getView()?.proofCompleted);
  console.log('PASS extension actionable hints: actual input type → three steps → retained actions → source reuse → repair');
  const induction = await readFile(path.resolve(__dirname, '../tests/fixtures/induction.revert_before_induction.positive.lean'), 'utf8');
  await setSource(induction);
  await waitFor(() => vscode.languages.getDiagnostics(document.uri).some(d => /Tactic `introN?` failed/.test(d.message)), 'official induction intro diagnostic');
  const inductionIcon = await iconAt(7);
  await vscode.commands.executeCommand(inductionIcon.command, ...(inductionIcon.arguments ?? []));
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.layer, 1);
  console.log('PASS extension inline icons: official rw and induction diagnostics open verified hints');
  for (const [file, marker, usage] of [
    ['rw.distributive_structure.positive.lean', 'rw [', 'rw'],
    ['rw.expanded_notation.positive.lean', 'rw [', 'rw'],
    ['rw.occurrence_selection.positive.lean', 'nth_rw 2', 'rw'],
    ['algebra.ring_identity.positive.lean', 'rfl', 'goal'],
    ['algebra.group_identity.positive.lean', 'rfl', 'goal'],
    ['algebra.numeric_normalization.positive.lean', 'rfl', 'goal'],
  ]) {
    const source = await readFile(path.resolve(__dirname, '../tests/fixtures', file), 'utf8');
    await setSource(source);
    assert(source.includes(marker), `${file} has a deterministic tactic marker`);
    await api.analyzeAt(document.uri, document.positionAt(source.indexOf(marker)));
    assert.equal(api.getView()?.status, 'hint', `${file}: ${JSON.stringify(api.getView())}`);
    await vscode.commands.executeCommand('leanCoach.nextHint');
    assert.equal(api.getView()?.box?.usage, usage, file);
    assert.equal(api.getView()?.everyday, undefined, file);
    if (file.startsWith('algebra.ring_identity')) assert.equal(api.getView()?.board?.check.right, '都在左边');
    if (file.startsWith('algebra.group_identity')) assert.equal(api.getView()?.board?.check.right, 'b⁻¹');
    if (marker === 'nth_rw 2') {
      assert(api.getView()?.box?.occurrenceNote?.includes('第 2 处'));
      await setSource(source.replace('nth_rw 2 [h]', 'rw [h]'));
      await waitFor(() => ['resolved', 'error', 'cancelled', 'unknown'].includes(api.getView()?.status ?? ''), 'repair numbered course rewrite');
      assert.equal(api.getView()?.status, 'resolved', JSON.stringify(api.getView()));
      assert.equal(api.getView()?.proofCompleted, true);
    }
  }
  console.log('PASS extension C02 course: distribution, powers, occurrence, abstract ring, group and numbers');
  const demo = await readFile(path.resolve(__dirname, '../scripts/demos/逻辑与代数.lean'), 'utf8');
  await setSource(demo);
  const steps = [...demo.matchAll(/^  (?:exact|rw) .+$/gm)];
  assert.equal(steps.length, 4);
  for (const [index, step] of steps.entries()) {
    await api.analyzeAt(document.uri, document.positionAt(step.index! + 2));
    const view = api.getView();
    assert.equal(view?.board?.check.right, ['⊢ P','Q','都在左边','右边'][index], JSON.stringify(view));
    assert.equal(!!view?.everyday, index < 2);
    await vscode.commands.executeCommand('leanCoach.tryStep',
      ['exact h hp', 'exact k', 'rw [mul_add]', 'rw [mul_inv_cancel]'][index], document.version);
    const trial = api.getView()?.trial;
    assert(trial?.status === 'done' && trial.canCopy && trial.comparison?.after.length === 0, JSON.stringify(trial));
    assert.equal(document.getText(), demo);
  }
  console.log('PASS classroom: four boards and two optional analogies with trial proofs checked by Lean');
  const village = await readFile(path.resolve(__dirname, '../scripts/demos/新手村.lean'), 'utf8');
  await setSource(village);
  const starts = [...village.matchAll(/^  .* -- 演示起点/gm)];
  assert.equal(starts.length, 4);
  for (const [i, code] of ['exact wet', 'apply rule', 'constructor', 'rw [← ab]'].entries()) {
    await api.analyzeAt(document.uri, document.positionAt(starts[i].index! + 2));
    assert.equal(api.getView()?.lesson?.stage, `${i + 1} / 4`);
    if (i === 0) {
      await vscode.commands.executeCommand('leanCoach.tryStep', 'exact rain', document.version);
      const failed = api.getView()?.trial;
      assert(failed?.status === 'done' && !failed.canCopy && failed.nextStep.includes('证明的是 Rain'));
    }
    assert(api.getView()?.lesson?.choices?.includes(code), JSON.stringify(api.getView()));
    await vscode.commands.executeCommand('leanCoach.tryStep', code, document.version);
    const check = api.getView()?.trial;
    assert(check?.status === 'done' && check.canCopy);
    assert.deepEqual(check.comparison?.after.map(g => g.type), [[], ['Rain'], ['Rain', 'Wet'], ['a = c']][i]);
  }
  const nextStep = new vscode.WorkspaceEdit();
  nextStep.replace(document.uri, document.lineAt(document.positionAt(starts[3].index!).line).range, '  rw [← ab]');
  assert(await vscode.workspace.applyEdit(nextStep));
  await waitFor(() => api.getView()?.trialVersion === document.version || api.getView()?.status === 'resolved', 'starter continuation');
  assert(api.getView()?.lesson?.choices?.includes('exact ac'), JSON.stringify(api.getView()));
  console.log('PASS starter lessons and Lean goal changes');
  const starter = await readFile(path.resolve(__dirname, '../scripts/demos/演示.lean'), 'utf8');
  await setSource(starter);
  await api.analyzeAt(document.uri, document.positionAt(starter.indexOf('rw [hRecorded]')));
  assert.equal(api.getView()?.board?.check.right, 'morning + afternoon', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.everyday, undefined);
  await vscode.commands.executeCommand('leanCoach.tryStep', 'rw [← hRecorded]', document.version);
  const firstStep = api.getView()?.trial;
  assert(firstStep?.status === 'done' && firstStep.canCopy);
  assert.equal(firstStep.comparison?.after[0]?.type, 'recorded ≤ plan ∧ recorded < cap');
  console.log('PASS default demo: selected term matches the verified rewrite of both conjuncts');
  const directTerm = await readFile(path.resolve(__dirname, '../tests/lean-edge-fixtures/direct_term.lean'), 'utf8');
  await setSource(directTerm);
  await api.analyzeAt(document.uri, document.positionAt(directTerm.indexOf('sub_eq_add_neg a b')));
  assert.equal(api.getView()?.status, 'hint', JSON.stringify(api.getView()));
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.box?.usage, 'exact');
  await setSource(directTerm.replace('sub_eq_add_neg a b', '(sub_eq_add_neg a b).symm'));
  await waitFor(() => ['resolved', 'error', 'cancelled', 'unknown'].includes(api.getView()?.status ?? ''), 'repair a direct proof term');
  assert.equal(api.getView()?.status, 'resolved', JSON.stringify(api.getView()));
  assert.equal(api.getView()?.proofCompleted, true);
  console.log('PASS extension direct proof term: real mismatch → applied type diagram → student repair');

  const diagnosisCoverage = await readFile(path.resolve(__dirname, '../tests/lean-edge-fixtures/diagnosis-coverage.lean'), 'utf8');
  await setSource(diagnosisCoverage);
  const swapped = 'rw [← neg_add_cancel_left b a]';
  await api.analyzeAt(document.uri, document.positionAt(diagnosisCoverage.indexOf(swapped)));
  assert.equal(api.getView()?.guidanceSource, 'lean-experiment', JSON.stringify(api.getView()));
  assert(api.getView()?.nextStep?.includes('「b = c」里找「a」'));
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.box?.pattern, 'a');
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert(api.getView()?.nextStep?.includes('对调'));
  await setSource(diagnosisCoverage.replace(swapped, 'rw [← neg_add_cancel_left a b]'));
  await waitFor(() => api.getView()?.status === 'resolved', 'verify the screenshot repair');
  assert.equal(api.getView()?.proofCompleted, true);

  await waitFor(() => vscode.languages.getDiagnostics(document.uri).some(d => d.message.includes('Unknown constant `Nat.add_zer`')), 'unknown name diagnostic');
  const spelling = document.positionAt(document.getText().indexOf('exact Nat.add_zer n'));
  const spellingIcon = await iconAt(spelling.line);
  await vscode.commands.executeCommand(spellingIcon.command, ...(spellingIcon.arguments ?? []));
  assert.equal(api.getView()?.guidanceSource, 'lean-diagnostic');
  assert.equal(api.getView()?.canRequestGuidance, true);
  assert(api.getView()?.nextStep?.includes('大小写'));
  assert.equal(api.getView()?.guidanceRequest, undefined);
  await vscode.commands.executeCommand('leanCoach.nextHint');
  assert.equal(api.getView()?.layer, 2);
  console.log('PASS extension diagnostic coverage: screenshot repair and unclassified error via inline icon');
}
