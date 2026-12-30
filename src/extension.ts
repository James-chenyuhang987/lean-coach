import * as vscode from 'vscode';
import path from 'node:path';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { searchLemmas } from './ui/search';
import { ExperimentRunner, diagnosticKind } from './lean/runner';
import { findProject } from './lean/environment';
import { contains, declarationHeader, hasPlaceholder, maskSource, offsetAt, sliceRange } from './lean/source';
import { classify, diagnose, loadRules } from './core/rules';
import { debugCandidates } from './core/mil';
import { completeApply, completionId, upstreamApply } from './core/incompleteApply';
import { composeHint, clearHintValidationCache } from './core/hints';
import { lessonFor, isStarter, retryCue } from './core/lesson';
import { diagnosticHint } from './core/diagnostic-hints';
import { LocalLogger } from './core/logger';
import { goalContext, hintContextKey, rebaseRange, sameDeclaration } from './core/session';
import { Sidebar } from './ui/sidebar';
import { languages, locale, resolveLanguage, setLanguage, t, type LanguageSetting } from './i18n';
import { Profile } from './ui/profile';
import { record, debugInfo, recommended, type Entry } from './core/debug';
import { CoachPanel } from './ui/panel';
import { ReadingPanel } from './ui/reader';
import { requestEverydayStory, requestModelGuidance, requestModelSuggestion, type ModelGuidance, type SuggestionContext } from './model/client';
import { editModelSettings, readModelSettings } from './model/settings';
import type { AnalysisSnapshot, CompletedTrial, ExperimentResult, CoachMode, CoachSettings, Diagnostic, Diagnosis, ExperimentPort, HintViewModel, Range, Rule, SessionOutcome } from './core/types';

// Retain Lean results, not localized feedback, so switching languages never
// needs to re-run a trial or discard a draft.
type CheckedStep = Omit<CompletedTrial,'message'|'nextStep'> & {
  outcome: ExperimentResult['status'];
  continuation: boolean;
};
function displayStep(step: CheckedStep, snapshot?: AnalysisSnapshot, lesson?: HintViewModel['lesson']): CompletedTrial {
  const {outcome, continuation, ...trial} = step;
  const remaining = trial.comparison?.after.length ?? 0;
  let message = t('暂时无法检查这次尝试。','Could not check this step.');
  let nextStep = t('可以再检查一次，或回到报错处用编辑器里的 Lean 检查。','Try again or check the error in the editor.');
  if (trial.canCopy) {
    message = remaining ? t(`Lean 接受了这条指令，还剩 ${remaining} 个目标。`,`Step accepted. Remaining goals · ${remaining}.`)
      : t('这次尝试完成了当前目标。','This step closed the current goal.');
    const where = continuation
      ? t('点「复制这次写法」，把指令贴在上一条已通过的指令下一行','Select Copy step and paste it on the next line')
      : t('点「复制这次写法」，用它替换编辑器里的报错指令','Select Copy step and replace the failing line in the editor');
    nextStep = where + (remaining ? t('，再处理下一个目标。',', then work on the next goal.') : t('，再看 Lean 是否通过了整条证明。',', then check the whole proof with Lean.'));
  } else if (outcome === 'accepted') {
    message = remaining ? t('Lean 接受了这一步，目标和假设保持原样。','Step accepted. The goals and hypotheses are unchanged.') : t('Lean 接受了这一步。','Step accepted.');
    nextStep = remaining ? t('对照当前提示，只调整一个参数、方向或前提后再试。','Change one argument, direction or premise and try again.') : t('回到报错处查看整条证明的状态。','Check the proof in the editor.');
  } else if (outcome === 'rejected' && snapshot) {
    message = t('这一步还没通过。','Lean rejected this step.');
    nextStep = retryCue(snapshot, trial.code, lesson);
  } else if (outcome === 'timeout') {
    message = t('这次 Lean 检查超时。','The Lean check timed out.');
    nextStep = t('把尝试缩短为一个操作后再试。','Try a single operation.');
  }
  return {...trial, message, nextStep};
}

interface Session {
  id: string; uri: string; source: string; version: number; position: vscode.Position;
  originalSource?: string; originalRange?: Range; declarationRange?: Range; tacticRange?: Range;
  entry?: Entry;
  checks?: HintViewModel['checks'];
  snapshot?: AnalysisSnapshot; diagnosis?: Diagnosis; runner?: ExperimentRunner;
  layer: number; maxLayer: number; diagramViewed: boolean; started: number; abort: AbortController;
  history: NonNullable<HintViewModel['history']>; contextKey?: string; validationPort?: ExperimentPort; notice?: string;
  experiments: number; timeouts: number; experimentErrors: number; rejections: number; redactions: number;
  finished: boolean;
  modelRequest?: AbortController;
  guidanceAttempted?: boolean;
  lessonVersion?: number;
  guidance?: ModelGuidance;
  guidanceRequest?: HintViewModel['guidanceRequest'];
  diagnostic?: string;
  analysisFailure?: string;
  modelSuggestion?: HintViewModel['modelSuggestion'];
  storyRequest?: HintViewModel['storyRequest'];
  comparison?: HintViewModel['comparison'];
  trial?: CheckedStep | {status:'running';code:string};
  previousTrial?: CheckedStep;
}
let flushOnDeactivate: (() => Promise<void>) | undefined;
function settings(uri?: vscode.Uri): CoachSettings {
  const c = vscode.workspace.getConfiguration('leanCoach', uri);
  return { maxCandidates: c.get('maxCandidates', 8), candidateTimeoutMs: c.get('candidateTimeoutMs', 5000), initializationTimeoutMs: c.get('initializationTimeoutMs', 60000), editDebounceMs: c.get('editDebounceMs', 400), loggingEnabled: c.get('logging.enabled', true) };
}
function plainDiagnostic(d: vscode.Diagnostic): Diagnostic { return { range: d.range, message: d.message, severity: d.severity + 1 }; }
function hasLocalDiagnosis(s: Session): boolean {
  return !!(s.diagnosis?.rule || s.diagnosis?.inputIssue || s.diagnosis?.verifiedRepair);
}
function modelInput(s: Session, diagnostic?: string, view?: HintViewModel): SuggestionContext {
  const snapshot = s.snapshot?.documentVersion === s.version ? s.snapshot : undefined;
  const point = offsetAt(s.source, s.position);
  const range = snapshot?.declarationRange;
  const nearStart = offsetAt(s.source, { line: Math.max(0, s.position.line - 6), character: 0 });
  const nearEnd = offsetAt(s.source, { line: s.position.line + 7, character: 0 });
  const start = Math.max(nearStart, point - 3500, range ? offsetAt(s.source, range.start) : 0);
  const end = Math.min(nearEnd, point + 4000, range ? offsetAt(s.source, range.end) : s.source.length);
  const goal = snapshot?.goals[0];
  return {
    code: s.source.slice(start, end), diagnostic: diagnostic || snapshot?.diagnostic.message,
    goal: goal && [...goal.hypotheses.slice(0, 12).map(h => h.name + ' : ' + h.type), '⊢ ' + goal.type].join('\n'),
    currentQuestion: view?.question,
    currentHint: view?.text,
    currentAction: view?.nextStep,
    currentWhy: view?.why,
    currentVerification: view?.verification,
  };
}
function failureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/Timeout/i.test(message)) return 'Lean 检查超时，暂时无法确认原因。可以稍后重新分析。';
  if (/此工具链|未找到.*Lean|本地依赖|Mathlib 编译缓存|受信任|未找到 lakefile|可靠 Lean tactic 状态/.test(message)) return message;
  if (/toolchain.*not installed|no default toolchain/i.test(message)) return '本地缺少项目指定的 Lean 工具链，请先安装对应版本。';
  return '暂时未能取得可靠的 Lean 检查结果。可以重新分析；详细信息保存在本机的 Lean Coach 输出窗口。';
}

export async function activate(context: vscode.ExtensionContext): Promise<{ analyzeAt(uri: vscode.Uri, position: vscode.Position): Promise<void>; getView(): HintViewModel | undefined }> {
  const output = vscode.window.createOutputChannel('Lean Coach');
  const languageSetting = () => vscode.workspace.getConfiguration('leanCoach').get<LanguageSetting>('language', 'auto');
  const resolvedLanguage = () => resolveLanguage(languageSetting(), vscode.env.language);
  setLanguage(resolvedLanguage());
  const runners = new Map<string, ExperimentRunner>();
  const logger = new LocalLogger((context.storageUri ?? context.globalStorageUri).fsPath);
  const rules: Rule[] = await loadRules(path.join(context.extensionPath, 'rules'));
  let session: Session | undefined, panel: CoachPanel | undefined, lastView: HintViewModel | undefined;
  let debounce: NodeJS.Timeout | undefined;
  let editingSettings: Promise<void> | undefined;

  const mine = new Profile(context, () => {
    sidebar.refresh();
    if (session) {
      clearModel(session);
      refreshView(session);
    }
  }, () => { if (panel) panel.reveal(); else void sidebar.open(); });
  context.subscriptions.push(mine);
  let mode: CoachMode = context.globalState?.get<CoachMode>('coachMode') === 'engineer' ? 'engineer' : 'debug';
  // A reading session is opt-in and does not replace the saved diagnosis mode.
  let reader: ReadingPanel | undefined;
  const sidebar = new Sidebar(context, { mode:()=>reader ? 'beginner' : mode, memory:mine.memory, review:entry=>mine.open(entry), explain });
  function refreshLanguage() {
    const next = resolvedLanguage();
    if (next === locale()) return;
    setLanguage(next);
    sidebar.refreshLanguage();
    reader?.refreshLanguage();
    mine.refreshLanguage();
    if (session) {
      // Never resubmit a prompt or restart Lean when switching display language.
      clearModel(session);
      refreshView(session);
    }
  }
  async function switchLanguage(choice?: LanguageSetting) {
    if (choice === undefined) {
      const labels = { auto: t('跟随 VS Code', 'Match VS Code'), 'zh-CN': '简体中文', en: 'English' };
      const picked = await vscode.window.showQuickPick(languages.map(value => ({
        label: labels[value], value, description: value === languageSetting() ? t('当前','Current') : ''
      })), { title: t('Lean Coach · 切换语言', 'Lean Coach · Switch Language') });
      choice = picked?.value;
    }
    if (!choice || !languages.includes(choice)) return;
    await vscode.workspace.getConfiguration('leanCoach').update('language', choice, vscode.ConfigurationTarget.Global);
    refreshLanguage();
  }
  async function switchMode(choice?: CoachMode): Promise<void> {
    if (!choice) {
      const picked = await vscode.window.showQuickPick([
        { label: t('Debug 模式','Debug mode'), description: t('看报错和可行的改法','See the error and suggested fixes'), value: 'debug' },
        { label: t('工程师模式','Engineer mode'), description: t('对照候选实验和剩余目标','Compare checks, timings and remaining goals'), value: 'engineer' },
        { label: t('初学者模式（预览）','Beginner mode (preview)'), description: t('跟着光标逐句读证明','Read Lean statements at the cursor'), value: 'beginner' }
      ] as const, { placeHolder: t('选择 Lean Coach 模式','Choose a Lean Coach mode') });
      choice = picked?.value;
    }
    if (choice === 'beginner') {
      if (reader) reader.reveal();
      else reader = new ReadingPanel(context, getRunner, () => {reader = undefined; sidebar.refresh();});
      sidebar.refresh();
      return;
    }
    if (!choice || !['debug','engineer'].includes(choice)) return;
    reader?.dispose();
    mode = choice;
    sidebar.refresh();
    if (session) refreshView(session);
    await context.globalState.update('coachMode', mode);
  }
  function clearModel(s: Session, keepLesson = false): void {
    s.modelRequest?.abort();
    s.modelRequest = undefined;
    s.modelSuggestion = undefined;
    if (!keepLesson) {
      s.guidance = undefined;
      s.guidanceRequest = undefined;
      s.guidanceAttempted = false;
    } else if (s.guidanceRequest?.status === 'loading') {
      s.guidanceRequest = undefined;
    }
    if (!keepLesson || s.storyRequest?.status !== 'ready') s.storyRequest = undefined;
  }
  function refreshView(s: Session): void {
    if (session === s && panel && lastView?.sessionId === s.id) render(lastView);
  }
  function configureModel(): Promise<void> {
    if (editingSettings) return editingSettings;
    editingSettings = (async () => {
      if (!await editModelSettings(context.secrets, vscode.window)) return;
      const s = session;
      if (s) {
        clearModel(s);
        if (!s.finished && !hasLocalDiagnosis(s)) {
          s.layer = 1;
          s.history = [];
          s.lessonVersion = s.version;
          if (s.diagnostic && lastView?.status !== 'analyzing') await showLayer(s, s.abort.signal);
          else refreshView(s);
        } else refreshView(s);
      }
      void vscode.window.showInformationMessage(await readModelSettings(context.secrets)
        ? t('已启用 AI 辅助。在 Debug 中点击「请 AI 解释」时发送。','AI assistance is on. Select Ask AI to explain in Debug to send a request.')
        : t('已切换到本地教学。模型设置已保留，Coach 不再发起模型请求。','Local mode is on. Model settings are saved and requests are disabled.'));
    })().catch(() => {
      void vscode.window.showErrorMessage(t('无法保存模型设置，请检查 VS Code 的密钥存储后重试。','Could not save model settings. Check VS Code Secret Storage and try again.'));
    }).finally(() => { editingSettings = undefined; });
    return editingSettings;
  }
  function cancelModel(): void {
    if (!session?.modelRequest) return;
    session.modelRequest.abort();
    session.modelRequest = undefined;
    if (session.storyRequest?.status === 'loading') session.storyRequest = undefined;
    if (session.modelSuggestion?.status === 'loading') session.modelSuggestion = undefined;
    if (session.guidanceRequest?.status === 'loading') session.guidanceRequest = undefined;
    refreshView(session);
  }
  async function askModel(kind: 'suggestion' | 'story' = 'suggestion'): Promise<void> {
    const s = session;
    if (!s || !lastView?.canAskModel || !panel || !vscode.workspace.isTrusted || s.modelRequest) return;
    const exercise = lastView.everyday;
    if (kind === 'story' && (!exercise?.implication || s.finished || exercise.version !== s.version || lastView.status !== 'hint'
      || lastView.guidanceSource === 'model')) return;
    const view = lastView;
    const request = new AbortController();
    s.modelRequest = request;
    if (kind === 'story') s.storyRequest = { status: 'loading' };
    else s.modelSuggestion = { status: 'loading' };
    refreshView(s);
    try {
      const profile = await readModelSettings(context.secrets);
      if (request.signal.aborted) return;
      if (!profile) throw new Error(t('请在「设置」里启用 AI 辅助。首次使用时需要填写 API 端点和模型名称。','Enable AI assistance in Settings. Enter your API endpoint and model name first.'));
      if (kind === 'story' && exercise) {
        const story = await requestEverydayStory(profile, exercise.story, request.signal, s.diagnosis?.inputIssue === 'implication_converse');
        if (!request.signal.aborted) s.storyRequest = { status: 'ready', story, id: randomUUID() };
      } else {
        const input = modelInput(s, view.originalDiagnostic, view);
        const text = await requestModelSuggestion(profile, input, request.signal, 60000, {
          plain: mine.memory.prefs.plain, visual: mine.memory.prefs.visual, recall: view.debug?.recall, coaching:view.debug?.coaching,
          repair: mine.memory.prefs.reveal ? recommended(s.checks)?.code : undefined
        });
        if (!request.signal.aborted) s.modelSuggestion = { status: 'ready', text };
      }
    } catch (error) {
      if (!request.signal.aborted) {
        const text = error instanceof Error ? error.message : t('获取模型建议失败，请检查设置后重试。','Could not get an AI suggestion. Check your settings and try again.');
        if (kind === 'story') s.storyRequest = { status: 'error', text };
        else s.modelSuggestion = { status: 'error', text };
      }
    } finally {
      if (s.modelRequest === request) {
        s.modelRequest = undefined;
        refreshView(s);
      }
    }
  }

  async function requestGuidance(s: Session, base: HintViewModel, manual = false): Promise<void> {
    if (s.modelRequest || !s.diagnostic || !s.source || !vscode.workspace.isTrusted) return;
    const signal = s.abort.signal;
    if (!current(s, signal)) return;
    const request = new AbortController();
    const version = s.version;
    s.guidanceAttempted = true;
    s.modelRequest = request;
    s.guidanceRequest = { status: 'loading' };
    const isCurrent = () => s.modelRequest === request && current(s, signal) && !request.signal.aborted && s.version === version;
    try {
      const profile = await readModelSettings(context.secrets);
      if (!isCurrent()) return;
      if (!profile) {
        s.guidanceRequest = manual ? { status: 'error', text: t('请在「设置」里启用 AI 辅助。首次使用时需要填写 API 端点和模型名称。','Enable AI assistance in Settings. Enter your API endpoint and model name first.') } : undefined;
        return;
      }
      render(base);
      const guidance = await requestModelGuidance(profile, modelInput(s, s.diagnostic, base), request.signal);
      if (!isCurrent()) return;
      s.guidance = guidance;
      s.guidanceRequest = undefined;
    } catch (error) {
      if (isCurrent()) s.guidanceRequest = { status: 'error',
        text: error instanceof Error ? error.message : t('模型讲解暂时不可用。可以先按下面的步骤检查。','AI explanations are unavailable. Try the local steps below.') };
    } finally {
      if (s.modelRequest === request) {
        s.modelRequest = undefined;
        if (current(s, signal) && s.version === version) publishHint(s, guidedView(s, base));
      }
    }
  }

  async function search() {
    if (reader) return reader.search();
    const s=session, snapshot=s?.snapshot, runner=s?.runner;
    const editor=vscode.window.activeTextEditor;
    if(!s || !snapshot || !runner || s.finished || lastView?.trialVersion!==s.version ||
       lastView.trial?.status==='running' || (editor && editor.document.uri.toString()!==s.uri))
      return searchLemmas();
    const version=s.version, signal=s.abort.signal;
    return searchLemmas({snapshot,
      live:()=> current(s,signal) && s.snapshot===snapshot && s.version===version && lastView?.trialVersion===version &&
        lastView.trial?.status!=='running' && vscode.workspace.isTrusted,
      inspect:name=>runner.inspectName(snapshot,name,signal),
      check:code=>tryStep(code,version)
    });
  }

  async function tryStep(code: string, version: number): Promise<void> {
    const s = session;
    const view = lastView;
    const snapshot = s?.snapshot;
    if (!s?.runner || !snapshot || !view || !panel || s.finished || !vscode.workspace.isTrusted
      || s.version !== version || view.trialVersion !== version || s.trial?.status === 'running'
      || typeof code !== 'string' || code.length > 2000 || !code.trim()) return;
    const signal = s.abort.signal;
    if (s.trial?.status === 'done' && s.trial.code !== code) s.previousTrial = s.trial;
    s.trial = { code, status: 'running' };
    render(view);
    try {
      const result = await s.runner.experiment(snapshot, { id: 'student-trial', code }, signal);
      if (!current(s, signal)) return;
      const hasGoals = result.remainingGoals.length > 0;
      const accepted = result.status === 'accepted';
      const canCopy = accepted && (result.closed || (hasGoals && result.changed));
      s.trial = {
        id: randomUUID(), code, status: 'done', outcome: result.status, canCopy,
        continuation: snapshot.facts.stateSelection === 'after-unsolved',
        diagnostic: result.status === 'rejected' ? result.message?.slice(0, 3000) : undefined,
        comparison: accepted && (result.closed || hasGoals) ? { before: snapshot.goals, after: result.remainingGoals } : undefined,
      };
    } catch {
      if (!current(s, signal)) return;
      s.trial = { id: randomUUID(), code, status: 'done', outcome:'error', continuation:false, canCopy:false };
    }
    refreshView(s);
  }

  async function copyTrial(trialId: string): Promise<void> {
    const s = session;
    if (!s || s.finished || lastView?.sessionId !== s.id || lastView.trialVersion !== s.version) return;
    const trial = [s.trial, s.previousTrial].find(trial => trial?.status === 'done' && trial.id === trialId);
    if (trial?.status !== 'done' || !trial.canCopy) return;
    try {
      await vscode.env.clipboard.writeText(trial.code);
      void vscode.window.showInformationMessage(t('已复制你的写法。','Step copied.'));
    } catch {
      void vscode.window.showInformationMessage(t('无法访问剪贴板。你可以选中面板中的写法手动复制。','Clipboard unavailable. Select the step and copy it manually.'));
    }
  }

  function applicable(s: Session) {
    const snap = s.snapshot, range = s.tacticRange, repair = recommended(s.checks);
    if (!snap || !range || !repair || repair.block || s.finished || snap.documentVersion !== s.version ||
        snap.facts.stateSelection === 'after-unsolved' || snap.facts.directTermProof || Number(snap.facts.rwRuleCount) > 1 ||
        /[\r\n]/.test(repair.code)) return;
    if (repair.candidate === completionId) {
      const edit = completeApply(snap)?.replacement;
      if (edit && repair.declarationPassed === true && edit.text === repair.code && sliceRange(s.source,edit.range) === 'apply')
        return {range:edit.range,code:edit.text};
      return;
    }
    if (range.start.line !== range.end.line || sliceRange(s.source, range).trim() !== snap.tactic.trim()) return;
    return { range, code: repair.code };
  }
  async function applyRepair(version: number) {
    const s = session;
    if (!s || lastView?.sessionId !== s.id || !lastView.canApply || mode !== 'debug' ||
        !vscode.workspace.isTrusted || s.version !== version || s.trial?.status === 'running') return;
    const fix = applicable(s);
    const doc = vscode.workspace.textDocuments.find(d=>d.uri.toString()===s.uri);
    if (!fix || !doc || doc.version !== version || doc.getText() !== s.source) {
      void vscode.window.showWarningMessage(t('代码已变化，请重新分析。','The code changed. Run the diagnosis again.')); return;
    }
    const {start,end} = fix.range;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(doc.uri, new vscode.Range(start.line,start.character,end.line,end.character),fix.code);
    const done = await vscode.workspace.applyEdit(edit).then(ok=>ok,()=>false);
    if (!done) {
      void vscode.window.showWarningMessage(t('未能写入编辑器，请检查文件是否可编辑。','Could not apply the edit. Check that the file is writable.'));
      refreshView(s);
    }
  }
  function render(view: HintViewModel): void {
    const s = session;
    if (s?.id === view.sessionId) view = {
      ...view,
      mode,
      debug: s.snapshot && ['hint','unknown'].includes(view.status) ? debugInfo(s.snapshot,s.diagnosis,mine.memory,s.entry) : undefined,
      canApply: mode === 'debug' && view.status === 'hint' && !!applicable(s) && s.trial?.status !== 'running',
      checks: view.status === 'hint' ? s.checks : undefined,
      leanVersion: typeof s.snapshot?.facts.leanVersion==='string' ? s.snapshot.facts.leanVersion : undefined,
      beforeGoals:view.status==='hint' && s.snapshot?.documentVersion===s.version ? s.snapshot?.goals : undefined,
      currentTactic: view.status === 'hint' ? s.snapshot?.tactic : undefined,
      source: { label: path.basename(vscode.Uri.parse(s.uri).fsPath), line: s.position.line + 1 },
      canRevealSource: true,
      canAskModel: !!s.source && vscode.workspace.isTrusted && ['hint', 'unknown', 'error'].includes(view.status),
      canRequestGuidance: !s.finished && !!s.diagnostic && !!s.source && !hasLocalDiagnosis(s) && !s.guidance && vscode.workspace.isTrusted
        && ['hint', 'unknown', 'error'].includes(view.status),
      guidanceRequest: view.status === 'analyzing' ? undefined : s.guidanceRequest,
      lesson: view.status === 'hint' ? lessonFor(view, s.snapshot, s.diagnosis) : undefined,
      lessonVersion: view.status === 'hint' ? s.lessonVersion : undefined,
      modelSuggestion: s.modelSuggestion,
      storyRequest: view.status === 'hint' && view.everyday && view.guidanceSource !== 'model' ? s.storyRequest : undefined,
      comparison: ['hint', 'unknown', 'resolved'].includes(view.status) ? s.comparison : undefined,
      trialVersion: view.status === 'hint' && s.snapshot?.documentVersion === s.version && s.snapshot.goals.length && s.tacticRange
        && s.snapshot.facts.directTermProof !== true ? s.version : undefined,
      trialAfter: view.status === 'hint' && s.snapshot?.facts.stateSelection === 'after-unsolved'
        && s.tacticRange ? s.tacticRange.end.line + 1 : undefined,
      trial: view.status !== 'hint' ? undefined : s.trial?.status === 'done' ? displayStep(s.trial, s.snapshot, view.lesson) : s.trial,
      previousTrial: view.status === 'hint' && s.previousTrial ? displayStep(s.previousTrial, s.snapshot, view.lesson) : undefined,
      canRetry: ['error', 'unknown', 'cancelled'].includes(view.status),
      history: view.status === 'hint' ? s.history.filter(h => h.layer !== view.layer) : view.status === 'analyzing' ? s.history : undefined,
      notice: view.notice ?? (view.status === 'analyzing' && s.history.length ? '正在复查当前代码。' : s.notice)
    };
    lastView = view;
    if (!panel) panel = new CoachPanel(context, {
      mine: () => mine.open(), applyRepair, search,
      switchMode: () => { void switchMode(); },
      language: () => { void switchLanguage(); },
      settings: () => { void configureModel(); }, askModel: () => { void askModel(); }, cancelModel,
      requestGuidance: () => { if (session && lastView?.canRequestGuidance && lastView.guidanceRequest?.status !== 'loading') {
        void requestGuidance(session, lastView, true);
      } },
      askStory: () => { void askModel('story'); },
      useLocalStory: () => {
        if (session && session.storyRequest?.status !== 'loading') {
          session.storyRequest = undefined;
          refreshView(session);
        }
      },
      tryStep: (code, version) => tryStep(code, version),
      copyTrial,
      next: () => { void advance(); },
      cancel: () => { finish('cancelled'); },
      retry: () => { void retry(); },
      revealSource: () => { void revealSource(); },
      diagramViewed: () => { if (session) session.diagramViewed = true; },
      disposed: () => { panel = undefined; if (session) clearModel(session); finish('closed', false); }
    });
    panel.render(view);
  }
  function simple(s: Session, status: HintViewModel['status'], text: string): void {
    render({ sessionId: s.id, status, title: 'Lean Coach', layer: s.layer, text, canAdvance: false });
  }
  function finish(reason: SessionOutcome['end_reason'], updateView = true, resolved = false, proof = false): void {
    const s = session; if (!s) return;
    const keepResult = reason === 'unknown' || reason === 'error';
    if (!keepResult) clearModel(s);
    if (s.finished) {
      if (updateView && !keepResult && panel && (lastView?.canAskModel || lastView?.status === 'resolved')) {
        s.comparison = undefined;
        simple(s, 'cancelled', '代码或环境已经变化。请在当前报错处重新打开 Coach。');
      }
      return;
    }
    s.finished = true; s.abort.abort(); clearTimeout(debounce);
    if (resolved && s.entry && mine.memory.prefs.enabled && mine.memory.rows.includes(s.entry)) {
      s.entry.fixed = true;
      mine.save();
      sidebar.refresh();
    }
    if (settings(vscode.Uri.parse(s.uri)).loggingEnabled) void logger.append({
      timestamp: new Date().toISOString(), family: s.diagnosis?.signature.family,
      signature_id: s.diagnosis?.signature.id, rule_id: s.diagnosis?.rule?.id ?? s.diagnosis?.verifiedRepair,
      signature_coarse_id: s.diagnosis?.signature.coarse_id ?? s.diagnosis?.signature.id,
      max_layer: s.maxLayer, stuck_point_resolved: resolved, proof_completed: proof,
      duration_ms: Date.now() - s.started, diagram_viewed: s.diagramViewed, end_reason: reason,
      experiments: s.experiments, experiment_timeouts: s.timeouts, experiment_errors: s.experimentErrors, experiment_rejections: s.rejections, hint_redactions: s.redactions
    }).catch(e => output.appendLine(`本地日志写入失败：${String(e)}`));
    if (updateView) render({ sessionId: s.id, status: resolved ? 'resolved' : 'cancelled', title: resolved ? '这一步已通过 Lean 检查' : '分析已停止', layer: s.layer,
      text: resolved ? (proof ? '当前卡点已解决，这条证明也已完成。' : '当前卡点已消除。证明还有其他目标，请继续尝试。') : '可以在新的报错处再次打开 Lean Coach。', canAdvance: false, proofCompleted: proof });
  }
  async function getRunner(uri: vscode.Uri): Promise<ExperimentRunner> {
    if (!vscode.workspace.isTrusted) throw new Error('请在受信任的课程工作区中使用 Lean Coach。');
    const root = await findProject(uri.fsPath); if (!root) throw new Error('未找到 lakefile 和 lean-toolchain，请在完整 Lean 项目中打开此文件。');
    let runner = runners.get(root);
    if (!runner) {
      runner = new ExperimentRunner(root, context.extensionPath, path.join(context.globalStorageUri.fsPath, 'cache'), settings(uri), text => output.appendLine(text));
      runners.set(root, runner);
    }
    return runner;
  }
  function current(s: Session, signal: AbortSignal): boolean { return session === s && !s.finished && !signal.aborted; }
  function guidedView(s: Session, local: HintViewModel): HintViewModel {
    if (!s.guidance) return local;
    return { ...local, ...s.guidance.layers[s.layer - 1], status: 'hint', layer: s.layer, canAdvance: s.layer < 3,
      leanObservation: local.guidanceSource === 'lean-diagnostic' ? local.text : local.originalDiagnostic?.split('\n')[0],
      guidanceSource: 'model', everyday: undefined, board: undefined };
  }
  function publishHint(s: Session, view: HintViewModel): void {
    if (view.status === 'hint') {
      const {layer, title, text, question, nextStep, why, verification, guidanceSource} = view;
      s.history = s.history.filter(h => h.layer !== layer);
      s.history.push({layer, title, text, question, nextStep, why, verification, guidanceSource});
      s.history.sort((a, b) => a.layer - b.layer);
    }
    s.maxLayer = Math.max(s.maxLayer, view.layer);
    render({ ...view, sessionId: s.id });
  }
  async function showLayer(s: Session, signal: AbortSignal): Promise<void> {
    if (s.runner) s.validationPort ??= {
      experiment: (snapshot, candidate, abort) => s.runner!.experiment(snapshot, candidate, abort),
      inspectName: (snapshot, name, abort) => s.runner!.inspectName(snapshot, name, abort),
      recordHintRedaction: () => { s.redactions++; }
    };
    let view = s.snapshot && s.diagnosis && s.validationPort
      ? await composeHint(s.snapshot, s.diagnosis, s.layer, s.validationPort, signal)
      : diagnosticHint(s.snapshot, s.diagnostic ?? '', s.layer);
    if (s.analysisFailure) view = { ...view, status: 'error', title: 'Lean 检查未完成', text: s.analysisFailure };
    if (!current(s, signal)) return;
    const base = { ...view, sessionId: s.id };
    publishHint(s, guidedView(s, base));

  }
  async function analyze(s: Session, selected?: Diagnostic): Promise<void> {
    const signal = s.abort.signal;
    try {
      s.runner = await getRunner(vscode.Uri.parse(s.uri));
      const runner = s.runner;
      const pointed = await runner.snapshot(s.uri, s.source, s.version, s.position, selected, signal);
      if (!current(s, signal)) return;
      let budget = settings(vscode.Uri.parse(s.uri)).maxCandidates;
      const earlier = await upstreamApply(pointed,
        at => runner.snapshot(s.uri,s.source,s.version,at,undefined,signal),
        { experiment: (snapshot,candidate,abort) => {
          // A failed replay also counts against the candidate limit.
          budget--;
          return runner.experiment(snapshot,candidate,abort);
        } }, signal
      ).catch(error => {
        if (!signal.aborted) output.appendLine('Checking the preceding apply failed: '+String(error));
        return undefined;
      });
      if (!current(s, signal)) return;
      const snapshot = earlier?.snapshot ?? pointed;
      s.snapshot = snapshot; s.tacticRange = snapshot.tacticRange; s.declarationRange = snapshot.declarationRange;
      if (snapshot.tacticRange) {
        s.position = new vscode.Position(snapshot.tacticRange.start.line, snapshot.tacticRange.start.character);
        snapshot.position = { line: s.position.line, character: s.position.character };
      }
      if (!s.originalRange && snapshot.declarationRange) { s.originalRange = snapshot.declarationRange; s.originalSource = s.source; }
      if (snapshot.facts.hasErrorsInDeclaration === false) {
        render({ sessionId: s.id, status: 'idle', layer: 0, title: '此处没有待诊断的错误', text: 'Lean 已经检查了当前版本。可以继续证明，或在其他报错处打开 Coach。', canAdvance: false });
        s.finished = true; s.abort.abort(); return;
      }
      const signature = classify(snapshot);
      const candidates = earlier ? [earlier.candidate] : debugCandidates(snapshot, signature, budget);
      const evidence = [];
      for (const [index, candidate] of candidates.entries()) {
        if (!current(s, signal)) return;
        simple(s, 'analyzing', `正在用 Lean 检查第 ${index + 1} / ${candidates.length} 项对照实验。`);
        evidence.push(earlier?.result ?? await runner.experiment(snapshot, candidate, signal));
      }
      if (!current(s, signal)) return;
      const diagnosis = signature ? diagnose(snapshot, signature, evidence, rules) : undefined;
      const key = hintContextKey(snapshot, diagnosis);
      let target = s;
      if (s.contextKey && s.contextKey !== key) {
        target = restartAtSnapshot(s, snapshot);
      }
      target.checks = evidence.map((result, i) => ({ ...result, code: candidates[i].code,
        block: !!candidates[i].replacement && candidates[i].id !== completionId }));
      target.entry = record(mine.memory, key, snapshot, diagnosis);
      if (target.entry) { mine.save(); sidebar.refresh(); }
      target.contextKey = key; target.diagnosis = diagnosis;
      target.diagnostic = snapshot.diagnostic.message + (snapshot.relatedDiagnostic ? '\n\n' + snapshot.relatedDiagnostic.message : '');
      target.lessonVersion ??= target.version;
      target.experiments += evidence.length;
      target.timeouts += evidence.filter(e => e.status === 'timeout').length;
      target.experimentErrors += evidence.filter(e => e.status === 'error').length;
      target.rejections += evidence.filter(e => e.status === 'rejected').length;
      const targetSignal = target.abort.signal;
      try { await showLayer(target, targetSignal); }
      catch (error) {
        if (target === s) throw error;
        if (current(target, targetSignal)) { output.appendLine(String(error)); simple(target, 'error', failureMessage(error)); finish('error', false); }
      }
    } catch (error) {
      if (!current(s, signal)) return;
      output.appendLine(`分析失败：${String(error)}`);
      clearModel(s);
      s.layer = 1; s.history = []; s.lessonVersion = s.version;
      if (s.snapshot?.documentVersion !== s.version) s.snapshot = undefined;
      s.diagnosis = undefined;
      s.diagnostic = selected?.message ?? s.snapshot?.diagnostic.message;
      // The editor may have a usable diagnostic even if the project's RPC
      // protocol is unavailable. Never use the previous proof state here.
      if (selected?.severity === 1 && vscode.workspace.isTrusted &&
          vscode.languages.getDiagnostics(vscode.Uri.parse(s.uri)).some(d=>
            d.severity===vscode.DiagnosticSeverity.Error && d.message===selected.message &&
            d.range.start.line===selected.range.start.line && d.range.start.character===selected.range.start.character &&
            d.range.end.line===selected.range.end.line && d.range.end.character===selected.range.end.character)) {
        const snapshot: AnalysisSnapshot = {
          uri:s.uri, source:s.source, position:s.position, documentVersion:s.version,
          projectRoot:'',environmentFingerprint:'editor',diagnostic:selected,goals:[],lemmas:[],tactic:'',
          facts:{editorOnly:true,hasCurrentDiagnostic:true,diagnosticKind:diagnosticKind(selected.message)}
        };
        s.snapshot=snapshot;
        s.runner=undefined; s.checks=undefined; s.tacticRange=undefined; s.declarationRange=undefined;
        s.entry=record(mine.memory,hintContextKey(snapshot,undefined),snapshot);
        if(s.entry){mine.save();sidebar.refresh();}
        render({sessionId:s.id,status:'unknown',title:'编辑器诊断',layer:1,canAdvance:false,
          text:failureMessage(error),originalDiagnostic:selected.message,
          notice:'仅使用编辑器报错，未运行证明验证。'+failureMessage(error)});
        return;
      }
      s.analysisFailure = failureMessage(error);
      await showLayer(s, signal);
    }
  }
  function newSession(uri: string, source: string, version: number, position: vscode.Position): Session {
    return { id: randomUUID(), uri, source, version, position, layer: 1, maxLayer: 0, diagramViewed: false, started: Date.now(), abort: new AbortController(), finished: false,
      history: [], experiments: 0, timeouts: 0, experimentErrors: 0, rejections: 0, redactions: 0 };
  }
  function restartAtSnapshot(previous: Session, snapshot: AnalysisSnapshot): Session {
    finish('replaced', false);
    const next = newSession(previous.uri, previous.source, previous.version, previous.position);
    next.runner = previous.runner; next.snapshot = snapshot; next.tacticRange = snapshot.tacticRange;
    next.declarationRange = snapshot.declarationRange; next.originalRange = snapshot.declarationRange; next.originalSource = previous.source;
    next.comparison = previous.comparison;
    next.notice = '目标已变化，已重新检查。';
    session = next; return next;
  }
  async function explain(uri?: vscode.Uri, position?: vscode.Position): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    uri ??= editor?.document.uri; position ??= editor?.selection.active;
    if (!uri || !position) { void vscode.window.showInformationMessage(t('请先打开一个有报错的 Lean 文件。','Open a Lean file with an error first.')); return; }
    if (uri.scheme !== 'file') { void vscode.window.showInformationMessage(t('Lean Coach 需要本地 Lean 项目中的 .lean 文件。','Open a .lean file in a local Lean project.')); return; }
    reader?.dispose();
    finish('replaced', false);
    // Establish ownership before opening the document: a slow earlier open must
    // not replace a newer request or resurrect an analysis the student cancelled.
    const s = newSession(uri.toString(), '', 0, position);
    session = s; simple(s, 'analyzing', '正在读取目标并用 Lean 验证候选。首次加载课程环境可能需要一些时间。');
    const signal = s.abort.signal;
    let document: vscode.TextDocument;
    try { document = await vscode.workspace.openTextDocument(uri); }
    catch (error) {
      if (current(s, signal)) {
        output.appendLine(`打开源文件失败：${String(error)}`);
        simple(s, 'error', '无法打开这个 Lean 文件。请确认文件仍在原位置，或从新的文件中重新打开 Coach。');
        finish('error', false);
      }
      return;
    }
    if (!current(s, signal)) return;
    if (!['lean4', 'lean'].includes(document.languageId)) {
      simple(s, 'error', 'Lean Coach 需要本地 Lean 项目中的 .lean 文件。'); finish('error', false); return;
    }
    s.source = document.getText(); s.version = document.version;
    const diagnostics = vscode.languages.getDiagnostics(uri).filter(d => d.severity === vscode.DiagnosticSeverity.Error);
    const selected = diagnostics.find(d => d.range.start.line === position!.line && d.range.start.character === position!.character)
      ?? diagnostics.find(d => d.range.start.line === position!.line && d.range.contains(position!))
      ?? diagnostics.find(d => d.range.start.line === position!.line)
      ?? diagnostics.find(d => d.range.contains(position!));
    await analyze(s, selected && plainDiagnostic(selected));
    if (session === s) panel?.reveal?.();
  }
  async function retry(): Promise<void> {
    const s = session; if (!s || !lastView?.canRetry) return;
    await explain(vscode.Uri.parse(s.uri), s.position);
  }
  async function revealSource(): Promise<void> {
    const s = session; if (!s) return;
    try {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(s.uri));
      if (session !== s) return;
      const pos = document.validatePosition ? document.validatePosition(s.position) : s.position;
      const existing = vscode.window.visibleTextEditors?.find(editor => editor.document.uri.toString() === s.uri);
      await vscode.window.showTextDocument(document, { viewColumn: existing?.viewColumn ?? vscode.ViewColumn.One,
        selection: new vscode.Range(pos, pos), preserveFocus: false, preview: false });
    } catch (error) {
      output.appendLine(`定位源文件失败：${String(error)}`);
      if (session === s) void vscode.window.showInformationMessage(t('无法打开原来的 Lean 文件，请在文件移动后从新的位置重新打开 Coach。','Cannot open the original file. Open Coach at its new location.'));
    }
  }
  async function advance(): Promise<void> {
    const s = session;
    if (!s || s.finished || s.guidanceRequest?.status === 'loading' || s.layer >= 3 || lastView?.status !== 'hint' || !lastView.canAdvance) return;
    const signal = s.abort.signal;
    clearModel(s, true);
    s.layer++; simple(s, 'analyzing', '正在检查下一层提示。');
    try { await showLayer(s, signal); } catch (e) { if (current(s, signal)) { output.appendLine(String(e)); simple(s, 'error', failureMessage(e)); finish('error', false); } }
  }
  async function recheck(s: Session): Promise<void> {
    const signal = s.abort.signal;
    if (!s.runner || !s.declarationRange || !s.originalRange || !s.originalSource) { await analyze(s); return; }
    // Commands such as #check do not have a := proof header. Re-read their
    // diagnostic instead of treating them as a deleted proof.
    if (!declarationHeader(sliceRange(s.originalSource, s.originalRange))) { await analyze(s); return; }
    if (!sameDeclaration(s.originalSource, s.originalRange, s.source, s.declarationRange)) { finish('replaced'); return; }
    simple(s, 'analyzing', '正在检查你的修改。');
    try {
      const diagnostics = await s.runner.diagnostics(s.uri, s.source, signal);
      if (!current(s, signal)) return;
      const errors = diagnostics.filter(d => d.severity === 1 && contains(s.declarationRange!, d.range.start));
      const snapshot = await s.runner.snapshot(s.uri, s.source, s.version, s.position, undefined, signal);
      if (!current(s, signal)) return;
      const clean = !hasPlaceholder(sliceRange(s.source, s.declarationRange));
      const proof = clean && errors.length === 0 && snapshot.facts.declarationHasSorry !== true && snapshot.facts.declarationComplete === true;
      const anchorPresent = !!s.tacticRange && maskSource(sliceRange(s.source, s.tacticRange)).trim().length > 0
        && !!snapshot.tacticRange && contains(snapshot.tacticRange, s.position);
      const localProgress = anchorPresent && snapshot.facts.tacticOriginalGoalAssigned === true && snapshot.facts.tacticStructuralProgress === true
        && snapshot.facts.tacticHasSorry === false && snapshot.facts.tacticSucceeded === true;
      const before = s.snapshot?.goals;
      // For a continuation this anchor already succeeded before the edit.
      // Inspect any remaining error instead of crediting the old intro/apply.
      const localResolved = clean && localProgress && s.snapshot?.facts.stateSelection !== 'after-unsolved'
        && !errors.some(d => snapshot.tacticRange && contains(snapshot.tacticRange, d.range.start));
      const continueLesson = isStarter(s.source) && errors.some(d => /unsolved goals/i.test(d.message));
      if (proof || (localResolved && !continueLesson)) {
        const after = proof ? [] : snapshot.goalsAfter;
        if (before?.length && after) s.comparison = { before, after };
        finish('resolved', true, true, proof); return;
      }
      if (errors.length === 0) { finish('replaced'); return; }
      const target = snapshot.facts.hasCurrentDiagnostic === true ? snapshot.diagnostic
        : errors.find(d => s.tacticRange && contains(s.tacticRange, d.range.start)) ?? errors[0];
      if (before?.length && snapshot.goals.length && goalContext(before) !== goalContext(snapshot.goals) && anchorPresent && snapshot.tacticRange
        && contains(snapshot.tacticRange, target.range.start)) s.comparison = { before, after: snapshot.goals };
      s.position = new vscode.Position(target.range.start.line, target.range.start.character);
      await analyze(s, target);
    } catch (error) {
      if (current(s, signal)) { output.appendLine(String(error)); simple(s, 'error', failureMessage(error)); finish('error', false); }
    }
  }

  context.subscriptions.push(output,
    vscode.commands.registerCommand('leanCoach.search',search),
    vscode.commands.registerCommand('leanCoach.mine', () => mine.open()),
    vscode.commands.registerCommand('leanCoach.applyRepair', applyRepair),
    vscode.commands.registerCommand('leanCoach.switchMode', switchMode),
    vscode.commands.registerCommand('leanCoach.language', switchLanguage),
    vscode.commands.registerCommand('leanCoach.explain', explain),
    vscode.commands.registerCommand('leanCoach.settings', configureModel),
    vscode.commands.registerCommand('leanCoach.askModel', () => askModel()),
    vscode.commands.registerCommand('leanCoach.cancelModel', cancelModel),
    vscode.commands.registerCommand('leanCoach.tryStep', tryStep),
    vscode.commands.registerCommand('leanCoach.nextHint', advance),
    vscode.commands.registerCommand('leanCoach.cancel', () => finish('cancelled')),
    vscode.commands.registerCommand('leanCoach.retry', retry),
    vscode.commands.registerCommand('leanCoach.revealSource', revealSource),
    vscode.commands.registerCommand('leanCoach.showLogs', async () => {
      await mkdir(path.dirname(logger.file), { recursive: true });
      try { await access(logger.file); } catch { await writeFile(logger.file, ''); }
      await vscode.window.showTextDocument(vscode.Uri.file(logger.file), { preview: false });
    }),
    vscode.commands.registerCommand('leanCoach.clearLogs', async () => { await logger.clear(); void vscode.window.showInformationMessage(t('Lean Coach 的本地日志已清理。','Lean Coach local logs cleared.')); }),
    vscode.workspace.onDidChangeTextDocument(event => {
      const s = session; if (!s || event.document.uri.toString() !== s.uri || event.contentChanges.length === 0) return;
      if (s.finished || s.snapshot?.facts.editorOnly) { finish('replaced'); return; }
      // Lock trials immediately. Keep a completed lesson private until Lean
      // confirms the same declaration, goal, context and diagnostic.
      clearModel(s, true);
      s.diagnostic = undefined;
      s.analysisFailure = undefined;
      s.trial = undefined;
      s.previousTrial = undefined;
      s.comparison = undefined;
      s.abort.abort(); s.abort = new AbortController(); clearTimeout(debounce);
      const next = event.document.getText();
      const point = rebaseRange(s.source, next, { start: s.position, end: s.position }, event.contentChanges).start;
      if (s.declarationRange) s.declarationRange = rebaseRange(s.source, next, s.declarationRange, event.contentChanges);
      if (s.tacticRange) s.tacticRange = rebaseRange(s.source, next, s.tacticRange, event.contentChanges);
      s.source = next; s.version = event.document.version; s.position = new vscode.Position(point.line, point.character);
      simple(s, 'analyzing', '代码已修改，正在等待 Lean 重新检查。');
      clearHintValidationCache(); debounce = setTimeout(() => { void recheck(s); }, settings(event.document.uri).editDebounceMs);
    }),
    vscode.workspace.onDidCloseTextDocument(doc => { if (session?.uri === doc.uri.toString()) finish('closed'); }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('leanCoach.language')) refreshLanguage();
      if (event.affectsConfiguration('leanCoach.loogle.executable')) reader?.invalidate();
      if (event.affectsConfiguration('lean4') || ['maxCandidates','candidateTimeoutMs','initializationTimeoutMs','editDebounceMs','logging'].some(k=>event.affectsConfiguration('leanCoach.'+k))) {
        finish('replaced'); for (const r of runners.values()) r.dispose(); runners.clear(); clearHintValidationCache();
        reader?.invalidate();
      }
    }),
    { dispose() { reader?.dispose(); finish('closed', false); clearTimeout(debounce); panel?.dispose(); for (const r of runners.values()) r.dispose(); } }
  );
  const watcher = vscode.workspace.createFileSystemWatcher('**/{*.lean,*.olean,lean-toolchain,lake-manifest.json,lakefile.toml}');
  const invalidate = (uri: vscode.Uri) => {
    if (session?.uri === uri.toString()) return; // Open document changes are already versioned by snapshots.
    for (const [root, runner] of runners) if (uri.fsPath.startsWith(root + path.sep)) {
      if (session?.runner === runner) finish('replaced');
      runner.invalidate();
      reader?.invalidate();
    }
    clearHintValidationCache();
  };
  context.subscriptions.push(watcher, watcher.onDidChange(invalidate), watcher.onDidCreate(invalidate), watcher.onDidDelete(invalidate));
  flushOnDeactivate = async () => { finish('closed', false); await logger.flush().catch(() => {}); };
  // The F5 debug configuration cannot interpolate the file picked by its
  // pre-launch task. Only the dedicated development workspace reads this file.
  const launch = path.join(context.extensionPath, '.cache', 'launch');
  if (vscode.workspace.workspaceFile?.fsPath === path.join(launch, 'Lean Coach.code-workspace')
    && context.extensionMode !== vscode.ExtensionMode.Production && process.env.LEAN_COACH_OPEN_PREPARED_DEMO === '1') {
    try {
      const { file, line } = JSON.parse(await readFile(path.join(launch, 'demo.json'), 'utf8'));
      if (!/^(?:(?:Debug|新手村|演示)(?:-\d+)?|开始体验(?:-演示(?:-\d+)?)?)\.lean$/.test(file) || !Number.isInteger(line) || line < 1) {
        throw new Error('无效的练习位置');
      }
      const pos = new vscode.Position(line - 1, 2);
      await vscode.window.showTextDocument(vscode.Uri.file(path.join(context.extensionPath, 'playground', file)), {
        selection: new vscode.Range(pos, pos), preview: false,
      });
    } catch (error) {
      output.appendLine(`打开入门练习失败：${String(error)}`);
      void vscode.window.showWarningMessage(t('无法打开入门练习。可重新运行 npm start。','Could not open the exercise. Run npm start again.'));
    }
  }
  return { analyzeAt: explain, getView: () => lastView };
}

export async function deactivate(): Promise<void> { await flushOnDeactivate?.(); flushOnDeactivate = undefined; }
