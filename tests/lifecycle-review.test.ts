import { readFileSync } from 'node:fs';
import * as i18n from '../src/i18n';
import path from 'node:path';
import crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import vm from 'node:vm';
import { transformSync } from 'esbuild';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as sourceHelpers from '../src/lean/source';
import * as debug from '../src/core/debug';
import * as applyHelpers from '../src/core/incompleteApply';
import * as lessons from '../src/core/lesson';
import * as sessionHelpers from '../src/core/session';
import * as diagnosticHints from '../src/core/diagnostic-hints';
import type { AnalysisSnapshot, EverydayStory, HintViewModel, Range as CoachRange } from '../src/core/types';
import type { ModelConfig, ModelGuidance, SuggestionContext } from '../src/model/client';
import type { CoachPanelCallbacks } from '../src/ui/panel';

/** Exercise the real extension entry point, replacing only the editor and external services. */
async function host() {
  const commands = new Map<string, (...args: any[]) => any>();
  let onEdit: (event: any) => void = () => {};
  let onClose: (document: any) => void = () => {};
  let onDependency: (uri: any) => void = () => {};
  let holdLayer = false;
  let recheckFacts: AnalysisSnapshot['facts'] = {};
  let recheckErrors: AnalysisSnapshot['diagnostic'][] = [];
  let recheckRange: CoachRange | undefined;
  let diagnosisRule = 'orientation';
  let inputIssue = false;
  let throwSnapshot = false;
  let editorError=false;
  let unknownError = false;
  let closeCoachPanel: () => void = () => {};
  let storyControls: CoachPanelCallbacks;
  const story: EverydayStory = { setup:'下雨会地湿。',question:'能反过来吗？',right:'不一定',wrong:'能',
    nudge:'洒水车呢？',explanation:'洒水也会地湿。',words:['如果','下了雨','那么','地面湿了'] };
  const requestEverydayStory = vi.fn(async (_config: ModelConfig, _sample: EverydayStory, _signal: AbortSignal) => story);
  let copyTrial: CoachPanelCallbacks['copyTrial'] = async () => {};
  let openBarrier: Promise<void> | undefined;
  let throwOpen = false;
  const logs: unknown[] = [];
  const noop = () => ({ dispose() {} });
  const modelConfig: ModelConfig = { endpoint: 'https://example.invalid/v1', model: 'test-model', apiKey: 'test-key' };
  const readModelSettings = vi.fn(async (): Promise<ModelConfig | undefined> => modelConfig);
  const editModelSettings = vi.fn(async () => false);
  const writeClipboard = vi.fn(async (_value: string) => {});
  const requestModelSuggestion = vi.fn(async (_config: ModelConfig, _context: SuggestionContext, _signal: AbortSignal) => '核对目标中零的位置。');
  const layer = (title: string, nextStep: string) => ({
    title, nextStep, question: '零在加号哪边？', text: '报错指向要匹配的部分。', why: '位置影响匹配。', verification: '查看修改后的目标。',
  });
  const guidance: ModelGuidance = { layers: [layer('先圈出零', '标出目标里的零。'), layer('比较形状', '读出规则里零的位置。'),
    layer('修改一次', '保持目标，把规则换成匹配的一条。')] };
  const requestModelGuidance = vi.fn(async (_config: ModelConfig, _context: SuggestionContext, _signal: AbortSignal) => guidance);
  class Position { constructor(public line: number, public character: number) {} }
  class Range {
    start: Position; end: Position;
    constructor(start: Position, end: Position) { this.start = start; this.end = end; }
    contains(position: Position) { return sourceHelpers.contains(this, position); }
  }
  const uri = (value: string) => ({ fsPath: value.replace(/^file:\/\//, ''), scheme: 'file', toString: () => value });
  const document = { uri: uri('file:///course/Test.lean'), version: 1, languageId: 'lean4', text: 'import Mathlib\nexample (a : Nat) : a + 0 = a := by\n  rw [Nat.zero_add]', getText() { return this.text; } };
  const signature = { id: 's', family: 'rw_failure', tactic: 'rw' };
  const rule = { id: 'orientation' };
  class FakeRunner {
    async snapshot(fileUri: string, source: string, version: number, position: Position): Promise<AnalysisSnapshot> {
      if (throwSnapshot) throw new Error('Cannot parse internal request params: private candidate code');
      return {
        uri: fileUri, source, documentVersion: version, position, projectRoot: '/course', environmentFingerprint: 'e',
        tactic: 'rw [Nat.zero_add]', tacticRange: version > 1 && recheckRange ? recheckRange : { start: { line: 2, character: 2 }, end: { line: 2, character: source.split('\n')[2].length } },
        declarationRange: { start: { line: 1, character: 0 }, end: { line: 2, character: source.split('\n')[2].length } },
        goals: [{ id: 'g', type: 'a + 0 = a', hypotheses: [] }], lemmas: [], facts: version > 1 ? recheckFacts : {},
        diagnostic: { severity: 1, range: { start: position, end: position }, message: 'rewrite failed' },
      };
    }
    async diagnostics() { return recheckErrors; }
    async experiment(snapshot: AnalysisSnapshot, candidate: { id: string; code: string }) {
      const accepted = candidate.code === 'rw [Nat.add_zero]';
      return {
        candidate: candidate.id, status: accepted ? 'accepted' : 'rejected', closed: accepted, changed: accepted,
        remainingGoals: accepted ? [] : snapshot.goals, durationMs: 0,
      };
    }
    dispose() {} invalidate() {}
  }
  const vscode = {
    Position, Range, ViewColumn: { One: 1 }, DiagnosticSeverity: { Error: 0 }, Uri: { parse: uri, file: (file: string) => uri(`file://${file}`) },
    EventEmitter: class { event = noop; fire() {} dispose() {} },
    env: { clipboard: { writeText: writeClipboard } },
    window: { activeTextEditor: undefined, visibleTextEditors: [{ document, viewColumn: 1 }], createOutputChannel: () => ({ appendLine() {}, dispose() {} }), showInformationMessage: vi.fn(), showTextDocument: vi.fn() },
    commands: { registerCommand: (id: string, action: (...args: any[]) => any) => { commands.set(id, action); return noop(); } },
    languages: { getDiagnostics: () => editorError?[{message:'type mismatch',severity:0,range:new Range(new Position(2,2),new Position(2,17))}]:[], onDidChangeDiagnostics: noop },
    workspace: {
      textDocuments: [document],
      isTrusted: true, getConfiguration: () => ({ get: (name: string, fallback: any) => name === 'logging.enabled' ? true : fallback }),
      openTextDocument: async () => {
        const barrier = openBarrier; openBarrier = undefined;
        if (barrier) await barrier;
        if (throwOpen) throw new Error('File no longer exists');
        return document;
      },
      onDidChangeTextDocument: (callback: (event: any) => void) => { onEdit = callback; return noop(); },
      onDidCloseTextDocument: (callback: (event: any) => void) => { onClose = callback; return noop(); },
      onDidChangeConfiguration: noop,
      createFileSystemWatcher: () => ({ onDidChange: (callback: (uri: any) => void) => { onDependency = callback; return noop(); }, onDidCreate: noop, onDidDelete: noop, dispose() {} }),
    },
  };
  const injected: Record<string, unknown> = {
    './i18n': i18n,
    vscode, 'node:path': path, 'node:crypto': crypto, 'node:fs/promises': fs,
    './lean/runner': { ExperimentRunner: FakeRunner,diagnosticKind:()=> 'type_mismatch' }, './lean/environment': { findProject: async () => '/course' }, './lean/source': sourceHelpers,
    './core/rules': { loadRules: async () => [], classify: () => unknownError ? undefined : signature, diagnose: () => ({ signature,
      ...(inputIssue ? { inputIssue: 'rewrite_non_equality' } : { rule: { ...rule, id: diagnosisRule } }), evidence: [], facts: {} }) },
    './core/mil': { debugCandidates: () => [] }, './core/session': sessionHelpers,
    './core/incompleteApply': applyHelpers,
    './core/logger': { LocalLogger: class { file = '/unused'; async append(value: unknown) { logs.push(value); } async clear() {} } },
    './core/hints': { clearHintValidationCache() {}, composeHint: async (_s: unknown, _d: unknown, layer: number, _p: unknown, signal: AbortSignal): Promise<HintViewModel> => {
      if (holdLayer) await new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })), { once: true });
      });
      return { sessionId: '', status: 'hint', title: '提示', text: '提示', nextStep: '查看类型后修改这一处', layer, canAdvance: layer < 3,
        everyday:{version:document.version,story,scope:'练习方向',implication:{premise:'P',conclusion:'Q'},transfer:story} };
    } },
    './ui/search': {searchLemmas:vi.fn()},
    './ui/reader': {ReadingPanel:class { dispose() {} }},
    './ui/sidebar': { Sidebar: class { refresh() {} } },
    './core/debug':debug, './ui/profile': { Profile: class {
      memory = { prefs: {...debug.defaults}, rows:[] };
      open() {} save() {} dispose() {}
    }},
    './core/diagnostic-hints': diagnosticHints, './core/lesson': lessons,
    './model/client': { requestModelSuggestion, requestEverydayStory, requestModelGuidance },
    './model/settings': { readModelSettings, editModelSettings },
    './ui/panel': { CoachPanel: class {
      constructor(_context: unknown, callbacks: CoachPanelCallbacks) {
        closeCoachPanel = callbacks.disposed!;
        storyControls = callbacks;
        copyTrial = callbacks.copyTrial;
      }
      render() {} dispose() {}
    } },
  };
  const compiled = transformSync(readFileSync(path.resolve(__dirname, '../src/extension.ts'), 'utf8'), { loader: 'ts', format: 'cjs', target: 'node18' }).code;
  const module = { exports: {} as any };
  vm.runInNewContext(compiled, { module, exports: module.exports, require: (name: string) => {
    if (!(name in injected)) throw new Error(`Unexpected dependency: ${name}`);
    return injected[name];
  }, AbortController, Error, setTimeout, clearTimeout, console });
  const context = { extensionPath: '/extension', storageUri: { fsPath: '/storage' }, globalStorageUri: { fsPath: '/storage' }, secrets: {}, subscriptions: [] as Array<{ dispose(): void }> };
  const api = await module.exports.activate(context) as { analyzeAt(uri: any, pos: Position): Promise<void>; getView(): HintViewModel | undefined };
  return {
    api, commands, document, logs, context, Position,
    requestModelSuggestion, requestModelGuidance, readModelSettings, editModelSettings, modelConfig, guidance,
    requestEverydayStory, story, controls: () => storyControls,
    copyTrial: (id: string) => copyTrial(id), writeClipboard,
    unknown: () => { unknownError = true; },
    closePanel: () => closeCoachPanel(),
    sourceRevealed: vscode.window.showTextDocument,
    fileUri: uri,
    deferNextOpen: () => {
      let resume!: () => void;
      openBarrier = new Promise<void>(resolve => { resume = resolve; });
      return resume;
    },
    failOpen: () => { throwOpen = true; },
    setRule: (id: string) => { diagnosisRule = id; },
    setInputIssue: () => { inputIssue = true; },
    editorOnly:()=>{throwSnapshot=true;editorError=true;document.languageId='lean';},
    failSnapshot: (value: boolean) => { throwSnapshot = value; },
    start: () => api.analyzeAt(document.uri, new Position(2, 3)),
    hold: () => { holdLayer = true; },
    release: () => { holdLayer = false; },
    setRecheck: (facts: AnalysisSnapshot['facts'], errors: AnalysisSnapshot['diagnostic'][] = [{ severity: 1, range: { start: { line: 1, character: 36 }, end: { line: 1, character: 38 } }, message: 'unsolved goals' }]) => {
      recheckFacts = facts;
      recheckErrors = errors;
    },
    setRange: (range: CoachRange) => { recheckRange = range; },
    dependencyChanged: () => onDependency(uri('file:///course/Dependency.lean')),
    replaceFailure: (replacement: string) => {
      const offset = document.text.indexOf('rw [Nat.zero_add]');
      document.text = document.text.slice(0, offset) + replacement; document.version++;
      onEdit({ document, contentChanges: [{ rangeOffset: offset, rangeLength: 'rw [Nat.zero_add]'.length, text: replacement }] });
    },
    edit: (text = ' ') => {
      const offset = document.text.length;
      document.text += text; document.version++;
      onEdit({ document, contentChanges: [{ rangeOffset: offset, rangeLength: 0, text }] });
    },
    close: () => onClose(document),
  };
}

afterEach(() => { vi.useRealTimers(); });
describe('extension lifecycle regression review', () => {
  it('keeps live editor diagnostics usable without a compatible RPC and disables all verification',async()=>{
    const h=await host();h.editorOnly();await h.start();
    const view=h.api.getView();
    expect(view?.debug?.issue).toBe('mismatch');
    expect(view?.notice).toContain('仅使用编辑器报错');
    expect(view?.canApply).toBe(false);
    expect(view?.trialVersion).toBeUndefined();
    expect(view?.checks).toBeUndefined();
    expect(h.requestModelSuggestion).not.toHaveBeenCalled();
    h.edit();
    expect(h.api.getView()?.status).toBe('cancelled');
  });

  it('only copies a student trial that progressed on the current version', async () => {
    vi.useFakeTimers();
    const h = await host();
    await h.start();
    const tryStep = h.commands.get('leanCoach.tryStep')!;
    const version = h.api.getView()?.trialVersion;
    await tryStep('rw [Nat.add_zero]', version);
    await tryStep('rw [Nat.zero_add]', version);
    const failed = h.api.getView()?.trial;
    const passed = h.api.getView()?.previousTrial;
    expect(failed?.status).toBe('done');
    expect(passed?.canCopy).toBe(true);
    if (failed?.status === 'done') await h.copyTrial(failed.id);
    expect(h.writeClipboard).not.toHaveBeenCalled();
    await h.copyTrial(passed!.id);
    expect(h.writeClipboard).toHaveBeenCalledExactlyOnceWith('rw [Nat.add_zero]');
    h.edit();
    await h.copyTrial(passed!.id);
    expect(h.writeClipboard).toHaveBeenCalledTimes(1);
    h.close();
  });
  it('keeps the latest selected error when an older document open finishes later', async () => {
    const h = await host();
    const resumeFirst = h.deferNextOpen();
    const first = h.start();
    await h.api.analyzeAt(h.fileUri('file:///course/Other.lean'), new h.Position(2, 4));
    const latestId = h.api.getView()?.sessionId;
    expect(h.api.getView()?.source?.label).toBe('Other.lean');
    resumeFirst(); await first;
    expect(h.api.getView()?.sessionId).toBe(latestId);
    expect(h.api.getView()?.source?.label).toBe('Other.lean');
    await h.commands.get('leanCoach.cancel')!();
  });
  it.each(['cancel', 'close'] as const)('does not revive an opening analysis after %s', async action => {
    const h = await host(); await h.start();
    const resumeOpen = h.deferNextOpen();
    const pending = h.start();
    if (action === 'cancel') await h.commands.get('leanCoach.cancel')!(); else h.close();
    const stoppedId = h.api.getView()?.sessionId;
    expect(h.api.getView()?.status).toBe('cancelled');
    resumeOpen(); await pending;
    expect(h.api.getView()?.status).toBe('cancelled');
    expect(h.api.getView()?.sessionId).toBe(stoppedId);
  });
  it.each(['leanCoach.retry', 'leanCoach.revealSource'])('handles a removed source file without an unhandled rejection from %s', async command => {
    const h = await host(); await h.start();
    await h.commands.get('leanCoach.cancel')!();
    h.failOpen();
    await expect(h.commands.get(command)!()).resolves.toBeUndefined();
    expect(h.api.getView()?.canAdvance).toBe(false);
    h.close();
  });
  it('locks the next hint immediately while an edit is waiting for debounce', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.edit();
    expect(h.api.getView()?.status).toBe('analyzing');
    expect(h.api.getView()?.canAdvance).toBe(false);
    await h.commands.get('leanCoach.nextHint')!();
    expect(h.api.getView()?.layer).toBe(1);
    h.close();
  });
  it('keeps earlier released hints and starts a different diagnosis at layer one', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    await h.commands.get('leanCoach.nextHint')!(); await h.commands.get('leanCoach.nextHint')!();
    const oldId = h.api.getView()?.sessionId;
    expect(h.api.getView()?.history?.map(v => v.layer)).toEqual([1, 2]);
    h.setRule('association'); h.setRecheck({ tacticStructuralProgress: false });
    h.edit(); await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.status).toBe('hint'); expect(h.api.getView()?.layer).toBe(1);
    expect(h.api.getView()?.sessionId).not.toBe(oldId); expect(h.api.getView()?.history).toEqual([]);
    expect(h.logs).toContainEqual(expect.objectContaining({ rule_id: 'orientation', max_layer: 3, end_reason: 'replaced' }));
    h.close();
    expect(h.logs).toContainEqual(expect.objectContaining({ rule_id: 'association', max_layer: 1 }));
  });
  it('offers retry after a recoverable failure without exposing backend request contents', async () => {
    const h = await host(); h.failSnapshot(true); await h.start();
    expect(h.api.getView()?.status).toBe('error'); expect(h.api.getView()?.canRetry).toBe(true);
    expect(h.api.getView()?.text).not.toContain('private candidate code');
    h.failSnapshot(false); await h.commands.get('leanCoach.retry')!();
    expect(h.api.getView()?.status).toBe('hint'); expect(h.api.getView()?.layer).toBe(1);
    await h.commands.get('leanCoach.revealSource')!();
    expect(h.sourceRevealed).toHaveBeenCalled(); h.close();
  });
  it('does not turn an edited, cancelled layer request into an error in the new document version', async () => {
    vi.useFakeTimers();
    const h = await host(); await h.start(); h.hold();
    const advancing = h.commands.get('leanCoach.nextHint')!();
    // The pending second-layer validation belongs to the old source version.
    h.edit();
    await advancing;
    expect(h.api.getView()?.status).not.toBe('error');
    expect(h.logs).not.toContainEqual(expect.objectContaining({ end_reason: 'error' }));
    h.close();
  });
  it('ignores a cancelled old layer result after a new analysis session starts', async () => {
    vi.useFakeTimers();
    const h = await host(); await h.start(); const firstId = h.api.getView()?.sessionId;
    h.hold(); const advancing = h.commands.get('leanCoach.nextHint')!();
    h.release(); await h.start(); await advancing;
    expect(h.api.getView()?.status).toBe('hint');
    expect(h.api.getView()?.sessionId).not.toBe(firstId);
    expect(h.logs.filter((row: any) => row.end_reason === 'replaced')).toHaveLength(1);
    h.close();
  });
  it('separates a repaired local step from a complete proof', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.setRecheck({ tacticChanged: true, tacticStructuralProgress: true, tacticOriginalGoalAssigned: true, tacticSucceeded: true, tacticHasSorry: false, declarationComplete: false, declarationHasSorry: true });
    h.edit(); await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.status).toBe('resolved'); expect(h.api.getView()?.proofCompleted).toBe(false);
    expect(h.logs).toContainEqual(expect.objectContaining({ stuck_point_resolved: true, proof_completed: false }));
    h.close();
  });
  it('does not count reordering goals as resolving the original stuck goal', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.setRecheck({ tacticChanged: true, tacticStructuralProgress: false, tacticOriginalGoalAssigned: false, tacticSucceeded: true, tacticHasSorry: false, declarationComplete: false });
    h.edit(); await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.status).not.toBe('resolved');
    expect(h.logs).not.toContainEqual(expect.objectContaining({ stuck_point_resolved: true }));
    h.close();
  });
  it.each(['sorry', 'admit', 'exact (by sorry)'])('does not count a placeholder repair as success: %s', async replacement => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.replaceFailure(replacement); await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.status).toBe('cancelled');
    expect(h.logs).toContainEqual(expect.objectContaining({ stuck_point_resolved: false, proof_completed: false }));
    h.close();
  });
  it('invalidates visible hints when a dependency in the same project changes', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.dependencyChanged();
    expect(h.api.getView()?.status).toBe('cancelled');
    expect(h.api.getView()?.canAdvance).toBe(false);
    expect(h.logs).toContainEqual(expect.objectContaining({ end_reason: 'replaced', stuck_point_resolved: false }));
    h.close();
  });
  it('does not attribute a different successful tactic to a lost original anchor', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.setRecheck({ tacticStructuralProgress: true, tacticOriginalGoalAssigned: true, tacticSucceeded: true, tacticHasSorry: false, declarationComplete: false });
    h.setRange({ start: { line: 1, character: 0 }, end: { line: 1, character: 5 } });
    h.edit(); await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.status).not.toBe('resolved');
    expect(h.logs).not.toContainEqual(expect.objectContaining({ stuck_point_resolved: true }));
    h.close();
  });
  it('accepts a completed refine proof whose holes were filled by later tactics', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.setRecheck({ tacticStructuralProgress: true, tacticOriginalGoalAssigned: true, tacticSucceeded: true, tacticHasSorry: false, declarationHasSorry: false, declarationComplete: true }, []);
    h.replaceFailure('refine Eq.trans ?_ ?_\n  · exact Nat.add_zero a\n  · rfl');
    await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.status).toBe('resolved');
    expect(h.api.getView()?.proofCompleted).toBe(true);
    expect(h.logs).toContainEqual(expect.objectContaining({ stuck_point_resolved: true, proof_completed: true }));
    h.close();
  });
  it('does not count allocating an identical replacement hole as structural progress', async () => {
    vi.useFakeTimers(); const h = await host(); await h.start();
    h.setRecheck({ tacticChanged: true, tacticStructuralProgress: false, tacticOriginalGoalAssigned: true, tacticSucceeded: true, tacticHasSorry: false, declarationComplete: false });
    h.replaceFailure('refine ?_'); await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.status).not.toBe('resolved');
    expect(h.logs).not.toContainEqual(expect.objectContaining({ stuck_point_resolved: true }));
    h.close();
  });
  it('advances type-based input hints without a repair rule and retains the action in history', async () => {
    const h = await host(); h.setInputIssue(); await h.start();
    await h.commands.get('leanCoach.nextHint')!();
    expect(h.api.getView()?.layer).toBe(2);
    expect(h.api.getView()?.history?.[0].nextStep).toBe('查看类型后修改这一处');
    await h.commands.get('leanCoach.nextHint')!();
    expect(h.api.getView()?.layer).toBe(3);
    expect(h.api.getView()?.canAdvance).toBe(false);
    await h.commands.get('leanCoach.revealSource')!();
    expect(h.sourceRevealed).toHaveBeenCalledWith(h.document, expect.objectContaining({ viewColumn: 1 }));
    h.close();
  });
});

describe('model suggestion lifecycle', () => {
  it('never contacts a model for automatic or explicit requests in local mode', async () => {
    const h = await host();
    h.readModelSettings.mockResolvedValue(undefined);
    await h.start();
    h.controls().askStory();
    await vi.waitFor(() => expect(h.api.getView()?.storyRequest?.status).toBe('error'));
    await h.commands.get('leanCoach.askModel')!();
    expect(h.requestEverydayStory).not.toHaveBeenCalled();
    expect(h.requestModelSuggestion).not.toHaveBeenCalled();
    h.unknown();
    await h.start();
    h.controls().requestGuidance();
    await vi.waitFor(() => expect(h.api.getView()?.guidanceRequest?.status).toBe('error'));
    expect(h.requestModelGuidance).not.toHaveBeenCalled();
    h.close();
  });
  it('keeps verified layers across notes and uses the new document version for trials', async () => {
    vi.useFakeTimers();
    const h = await host();
    h.unknown();
    await h.start();
    h.controls().requestGuidance();
    await vi.advanceTimersByTimeAsync(0);
    await h.commands.get('leanCoach.nextHint')!();
    const lesson = h.api.getView()!;
    h.setRecheck({});
    h.edit('\n-- 我的笔记\n');
    h.edit('-- 第二条\n');
    expect(h.api.getView()?.trialVersion).toBeUndefined();
    await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()).toMatchObject({
      sessionId: lesson.sessionId, lessonVersion: lesson.lessonVersion, layer: 2, guidanceSource: 'model',
      history: [{layer: 1, guidanceSource: 'model'}], trialVersion: h.document.version,
    });
    expect(h.api.getView()?.everyday).toBeUndefined();
    expect(h.requestModelGuidance).toHaveBeenCalledOnce();
    await h.commands.get('leanCoach.tryStep')!('rw [Nat.add_zero]', lesson.trialVersion);
    expect(h.api.getView()?.trial).toBeUndefined();
    await h.commands.get('leanCoach.tryStep')!('rw [Nat.add_zero]', h.document.version);
    expect(h.api.getView()?.trial).toMatchObject({status:'done',canCopy:true});
    h.close();
  });
  it('discards a lesson on a code change with the same goal and diagnostic', async () => {
    vi.useFakeTimers();
    const h = await host();
    h.unknown();
    await h.start();
    h.controls().requestGuidance();
    await vi.advanceTimersByTimeAsync(0);
    await h.commands.get('leanCoach.nextHint')!();
    const previous = h.api.getView()!.sessionId;
    h.setRecheck({});
    h.replaceFailure('rw [another_rule]');
    await vi.advanceTimersByTimeAsync(400);
    expect(h.api.getView()?.sessionId).not.toBe(previous);
    expect(h.requestModelGuidance).toHaveBeenCalledOnce();
    h.controls().requestGuidance();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.api.getView()).toMatchObject({layer: 1, history: [], guidanceSource: 'model'});
    expect(h.requestModelGuidance).toHaveBeenCalledTimes(2);
    expect(h.requestModelGuidance.mock.calls[1][1].code).toContain('another_rule');
    h.close();
  });
  it('reloads after a settings change, even with the same goal and code', async () => {
    const h = await host();
    h.unknown();
    await h.start();
    h.controls().requestGuidance();
    await vi.waitFor(()=>expect(h.api.getView()?.guidanceSource).toBe('model'));
    await h.commands.get('leanCoach.nextHint')!();
    h.editModelSettings.mockResolvedValueOnce(true);
    h.requestModelGuidance.mockRejectedValueOnce(new Error('新服务暂不可用'));
    await h.commands.get('leanCoach.settings')!();
    expect(h.requestModelGuidance).toHaveBeenCalledOnce();
    h.controls().requestGuidance();
    await vi.waitFor(()=>expect(h.api.getView()?.guidanceRequest?.status).toBe('error'));
    expect(h.requestModelGuidance).toHaveBeenCalledTimes(2);
    expect(h.api.getView()?.guidanceSource).not.toBe('model');
    expect(h.api.getView()?.guidanceRequest).toMatchObject({status:'error', text:'新服务暂不可用'});
    expect(h.api.getView()?.history).toBeUndefined();
    h.close();
  });
  it('retains a completed analogy for the same problem and returns to offline practice',async()=>{
    const h = await host();
    await h.start();
    expect(h.requestEverydayStory).not.toHaveBeenCalled();
    h.controls().askStory();
    await vi.waitFor(()=>expect(h.api.getView()?.storyRequest?.status).toBe('ready'));
    const reply=h.api.getView()?.storyRequest;
    expect(h.requestEverydayStory.mock.calls[0][1]).toEqual(h.story);
    expect(h.requestModelSuggestion).not.toHaveBeenCalled();
    await h.commands.get('leanCoach.nextHint')!();
    expect(h.api.getView()?.storyRequest).toEqual(reply);
    h.controls().useLocalStory();
    expect(h.api.getView()?.storyRequest).toBeUndefined();
    h.close();
  });
  it.each(['cancel','edit','next','close'])('ignores a delayed example after %s',async action=>{
    const h=await host();
    await h.start();
    let release!: (story:EverydayStory)=>void;
    h.requestEverydayStory.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
    h.controls().askStory();
    h.controls().askStory();
    await vi.waitFor(()=>expect(h.requestEverydayStory).toHaveBeenCalledOnce());
    const signal=h.requestEverydayStory.mock.calls[0][2];
    if(action==='cancel') h.controls().cancelModel();
    if(action==='edit') h.edit();
    if(action==='next') await h.commands.get('leanCoach.nextHint')!();
    if(action==='close') h.closePanel();
    expect(signal.aborted).toBe(true);
    release(h.story);
    await Promise.resolve();
    expect(h.api.getView()?.storyRequest?.status).not.toBe('ready');
    h.close();
  });
  it('opens settings without submitting code and sends only the current error on request', async () => {
    const h = await host();
    h.document.text += '\n'.repeat(50) + '-- UNRELATED_END_OF_FILE';
    await h.start();
    await h.commands.get('leanCoach.settings')!();
    await h.commands.get('leanCoach.nextHint')!();
    expect(h.editModelSettings).toHaveBeenCalledOnce();
    expect(h.requestModelSuggestion).not.toHaveBeenCalled();
    expect(h.api.getView()?.canAskModel).toBe(true);
    await h.commands.get('leanCoach.askModel')!();
    expect(h.requestModelSuggestion).toHaveBeenCalledOnce();
    const [config, submitted] = h.requestModelSuggestion.mock.calls[0];
    expect(config).toEqual(h.modelConfig);
    expect(submitted.diagnostic).toContain('rewrite failed');
    expect(submitted.goal).toContain('a + 0 = a');
    expect(submitted.code).toContain('rw [Nat.zero_add]');
    expect(JSON.stringify(submitted)).not.toContain('UNRELATED_END_OF_FILE');
    expect(JSON.stringify(submitted)).not.toContain(h.modelConfig.apiKey!);
    expect(h.api.getView()?.modelSuggestion).toEqual({ status: 'ready', text: '核对目标中零的位置。' });
    h.close();
  });

  it.each(['cancel', 'edit', 'close source', 'close panel'] as const)('abandons an in-flight reply on %s', async action => {
    const h = await host();
    await h.start();
    let resolveReply!: (value: string) => void;
    h.requestModelSuggestion.mockImplementationOnce(() => new Promise(resolve => { resolveReply = resolve; }));
    const pending = h.commands.get('leanCoach.askModel')!();
    await vi.waitFor(() => expect(h.requestModelSuggestion).toHaveBeenCalledOnce());
    expect(h.api.getView()?.modelSuggestion?.status).toBe('loading');
    const signal = h.requestModelSuggestion.mock.calls[0][2];
    if (action === 'cancel') await h.commands.get('leanCoach.cancelModel')!();
    if (action === 'edit') h.edit();
    if (action === 'close source') h.close();
    if (action === 'close panel') h.closePanel();
    expect(signal.aborted).toBe(true);
    resolveReply('STALE_MODEL_REPLY');
    await pending;
    expect(h.api.getView()?.modelSuggestion?.text).not.toBe('STALE_MODEL_REPLY');
    expect(h.requestModelSuggestion).toHaveBeenCalledOnce();
    h.close();
  });

  it('allows model advice on an unclassified error and removes it when the source changes', async () => {
    const h = await host();
    h.unknown();
    h.requestModelGuidance.mockRejectedValueOnce(new Error('服务暂不可用'));
    await h.start();
    expect(h.api.getView()).toMatchObject({ status: 'unknown', canAskModel: true });
    await h.commands.get('leanCoach.askModel')!();
    expect(h.api.getView()?.modelSuggestion?.status).toBe('ready');
    h.edit();
    expect(h.api.getView()?.modelSuggestion).toBeUndefined();
    expect(h.api.getView()?.originalDiagnostic).not.toBe('rewrite failed');
    expect(h.requestModelSuggestion).toHaveBeenCalledOnce();
    h.close();
  });

  it('keeps unclassified diagnostics local until a manual request', async () => {
    const h = await host();
    h.unknown();
    await h.start();
    expect(h.requestModelGuidance).not.toHaveBeenCalled();
    h.controls().requestGuidance();
    await vi.waitFor(()=>expect(h.api.getView()?.guidanceSource).toBe('model'));
    expect(h.requestModelGuidance).toHaveBeenCalledOnce();
    expect(h.requestModelGuidance.mock.calls[0][1]).toMatchObject({diagnostic:'rewrite failed', goal:'⊢ a + 0 = a'});
    expect(h.api.getView()).toMatchObject({status:'hint', layer:1, guidanceSource:'model', title:'先圈出零'});
    expect(h.api.getView()?.everyday).toBeUndefined();
    await h.commands.get('leanCoach.nextHint')!();
    expect(h.api.getView()).toMatchObject({layer:2, title:'比较形状', history:[{layer:1, guidanceSource:'model'}]});
    await h.commands.get('leanCoach.tryStep')!('rw [Nat.add_zero]', 1);
    expect(h.api.getView()?.trial).toMatchObject({status:'done', canCopy:true});
    await h.commands.get('leanCoach.nextHint')!();
    expect(h.api.getView()).toMatchObject({layer:3, title:'修改一次', canAdvance:false});
    expect(h.requestModelGuidance).toHaveBeenCalledOnce();
    expect(h.requestModelSuggestion).not.toHaveBeenCalled();
    h.close();
  });

  it('leaves the current diagnostic available when no model is configured', async () => {
    const h = await host();
    h.unknown();
    h.readModelSettings.mockResolvedValue(undefined);
    await h.start();
    expect(h.api.getView()).toMatchObject({status:'unknown', originalDiagnostic:'rewrite failed', canRequestGuidance:true});
    h.controls().requestGuidance();
    await vi.waitFor(() => expect(h.api.getView()?.guidanceRequest).toMatchObject({status:'error', text:expect.stringContaining('设置')}));
    expect(h.requestModelGuidance).not.toHaveBeenCalled();
    h.close();
  });

  it.each(['edit', 'cancel'] as const)('drops a delayed requested reply after %s', async action => {
    const h = await host();
    h.unknown();
    let finish!: (value: ModelGuidance) => void;
    h.requestModelGuidance.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const started = h.start();
    await started;
    h.controls().requestGuidance();
    await vi.waitFor(() => expect(h.api.getView()?.guidanceRequest?.status).toBe('loading'));
    const signal = h.requestModelGuidance.mock.calls[0][2];
    if (action === 'edit') h.edit();
    else h.controls().cancelModel();
    expect(signal.aborted).toBe(true);
    finish(h.guidance);
    await started;
    expect(h.api.getView()?.guidanceSource).not.toBe('model');
    expect(h.api.getView()?.guidanceRequest).toBeUndefined();
    h.close();
  });
});
