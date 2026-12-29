import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LeanServer } from './lsp';
import { prepareHelper } from './environment';
import { contains, hash, hasPlaceholder, injectHelper, offsetAt, positionAt, replaceRange, sliceRange } from './source';
import type { AnalysisSnapshot, Candidate, CoachSettings, Diagnostic, ExperimentPort, ExperimentResult, LeanSnapshot, LemmaInfo, Position, Range } from '../core/types';

interface DocumentState { uri: string; text: string; version: number; diagnostics: Diagnostic[]; mapping: ReturnType<typeof injectHelper> }
export class ExperimentRunner implements ExperimentPort {
  private server?: LeanServer;
  private version = '';
  private document?: DocumentState;
  private tail: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private environmentFingerprint = '';
  private results = new Map<string, ExperimentResult>();
  private names = new Map<string, LemmaInfo | undefined>();
  private disposed = false;
  constructor(readonly projectRoot: string, private extensionRoot: string, private cacheRoot: string, private settings: CoachSettings, private log: (s: string) => void = () => {}) {}
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.catch(() => {}).then(() => { if (this.disposed) throw new Error('分析已关闭。'); return work(); });
    this.tail = next; return next;
  }
  private async initialize(): Promise<void> {
    if (this.server) return;
    const prepared = await prepareHelper(this.projectRoot, this.extensionRoot, this.cacheRoot, this.settings.initializationTimeoutMs);
    this.version = prepared.version;
    this.environmentFingerprint = `${prepared.fingerprint}:${this.generation}`;
    const server = new LeanServer(this.projectRoot, this.settings.initializationTimeoutMs, prepared.env, this.log);
    try { await server.start(); this.server = server; } catch (e) { server.dispose(); throw e; }
  }
  private async ensure(source: string, originalUri: string, signal?: AbortSignal, timeout?: number): Promise<DocumentState> {
    if (signal?.aborted) throw new Error('Cancelled');
    await this.initialize();
    const mapping = injectHelper(source);
    let parent = this.projectRoot;
    try {
      const originalPath = fileURLToPath(originalUri);
      if (originalPath.startsWith(this.projectRoot + path.sep)) parent = path.dirname(originalPath);
    } catch { /* Test or untitled URIs use the project root. */ }
    // Preserve the source library's directory so Lake applies its module options.
    const uri = pathToFileURL(path.join(parent, `__LeanCoach_${hash(originalUri).slice(0, 16)}.lean`)).href;
    if (this.document?.uri === uri && this.document.text === mapping.text) return this.document;
    let diagnostics: Diagnostic[]; let version = 1;
    try {
      if (this.document?.uri === uri) {
        version = this.document.version + 1;
        diagnostics = await this.server!.change(uri, mapping.text, version, signal, timeout);
      } else {
        if (this.document) await this.server!.closeDocument(this.document.uri);
        diagnostics = await this.server!.open(uri, mapping.text, version, signal, timeout);
      }
    } catch (error) { this.restart(); throw error; }
    this.document = { uri, text: mapping.text, version, diagnostics, mapping };
    return this.document;
  }
  private mapSnapshot(value: LeanSnapshot, doc: DocumentState): LeanSnapshot {
    const mapRange = (r?: Range): Range | undefined => r && ({ start: doc.mapping.toOriginal(r.start), end: doc.mapping.toOriginal(r.end) });
    return { ...value, tacticRange: mapRange(value.tacticRange), declarationRange: mapRange(value.declarationRange), inductionRange: mapRange(value.inductionRange) };
  }
  async snapshot(uri: string, source: string, version: number, position: Position, diagnostic?: Diagnostic, signal?: AbortSignal): Promise<AnalysisSnapshot> {
    return this.serial(async () => {
      const doc = await this.ensure(source, uri, signal);
      const pos = doc.mapping.toVirtual(position);
      const value = await this.server!.rpc<LeanSnapshot>(doc.uri, pos, 'LeanCoach.snapshot', { pos }, this.settings.candidateTimeoutMs, signal);
      if (!value || !Array.isArray(value.goals) || !value.facts) throw new Error('无法取得此处的可靠 Lean tactic 状态。');
      const snapshot = this.mapSnapshot(value, doc);
      const actualDiagnostics = doc.diagnostics.map(d => ({ ...d, range: { start: doc.mapping.toOriginal(d.range.start), end: doc.mapping.toOriginal(d.range.end) } }));
      let associatedRange: Range | undefined;
      if (snapshot.facts.diagnosticAssociated === true && typeof snapshot.facts.diagnosticRangeJson === 'string') {
        try {
          const range = JSON.parse(snapshot.facts.diagnosticRangeJson) as Range;
          if ([range.start, range.end].every(p => Number.isInteger(p.line) && Number.isInteger(p.character) && p.line >= 0 && p.character >= 0))
            associatedRange = { start: doc.mapping.toOriginal(range.start), end: doc.mapping.toOriginal(range.end) };
        } catch { /* Uncertain association must not drive a diagnosis. */ }
      }
      const currentDiagnostic = associatedRange && actualDiagnostics.find(d => d.severity === 1
        && d.range.start.line === associatedRange!.start.line && d.range.start.character === associatedRange!.start.character
        && d.range.end.line === associatedRange!.end.line && d.range.end.character === associatedRange!.end.character);
      const pointedDiagnostics = actualDiagnostics.filter(d => d.severity === 1 && contains(d.range, position));
      const pointedDiagnostic = pointedDiagnostics.length === 1 ? pointedDiagnostics[0] : undefined;
      const rawDiagnostic = pointedDiagnostic ?? diagnostic;
      const error = currentDiagnostic ?? rawDiagnostic ?? { range: { start: position, end: position }, message: '', severity: 1 };
      const hasErrorsInDeclaration = !!pointedDiagnostic || actualDiagnostics.some(d =>
        d.severity === 1 && (snapshot.declarationRange ? contains(snapshot.declarationRange, d.range.start) : contains(d.range, position)));
      return {
        ...snapshot, uri, source, documentVersion: version, position, diagnostic: error,
        projectRoot: this.projectRoot, environmentFingerprint: this.environmentFingerprint,
        facts: { ...snapshot.facts, leanVersion:this.version, diagnosticKind: diagnosticKind(error.message), hasDiagnostic: !!currentDiagnostic,
          hasCurrentDiagnostic: !!(currentDiagnostic ?? pointedDiagnostic), hasErrorsInDeclaration }
      };
    });
  }
  async diagnostics(uri: string, source: string, signal?: AbortSignal): Promise<Diagnostic[]> {
    return this.serial(async () => {
      const doc = await this.ensure(source, uri, signal);
      return doc.diagnostics.map(d => ({ ...d, range: { start: doc.mapping.toOriginal(d.range.start), end: doc.mapping.toOriginal(d.range.end) } }));
    });
  }
  async experiment(snapshot: AnalysisSnapshot, candidate: Candidate, signal?: AbortSignal): Promise<ExperimentResult> {
    return this.serial(async () => {
      const started = Date.now();
      const cacheKey = hash(JSON.stringify([snapshot.source, snapshot.position, snapshot.environmentFingerprint, this.generation, candidate]));
      if (signal?.aborted) throw new Error('Cancelled');
      const cached = this.results.get(cacheKey); if (cached) return { ...cached, candidate: candidate.id };
      try {
        let result: ExperimentResult;
        if (candidate.replacement) result = await this.replay(snapshot, candidate, signal);
        else {
          const doc = await this.ensure(snapshot.source, snapshot.uri, signal);
          const pos = doc.mapping.toVirtual(snapshot.position);
          result = await this.server!.rpc<ExperimentResult>(doc.uri, pos, 'LeanCoach.experiment', { pos, code: candidate.code }, this.settings.candidateTimeoutMs, signal);
        }
        result = { ...result, candidate: candidate.id, durationMs: Date.now() - started };
        if (!['accepted', 'rejected'].includes(result.status) || !Array.isArray(result.remainingGoals)) throw new Error('Lean 实验返回的数据格式不正确。');
        this.results.set(cacheKey, result);
        if (this.results.size > 256) this.results.delete(this.results.keys().next().value!);
        return result;
      } catch (error) {
        if (signal?.aborted || String(error).includes('Cancelled')) { this.restart(); throw error; }
        const timeout = String(error).includes('Timeout');
        if (timeout) this.restart();
        return { candidate: candidate.id, status: timeout ? 'timeout' : 'error', changed: false, closed: false, remainingGoals: snapshot.goals, durationMs: Date.now() - started, message: String(error) };
      }
    });
  }
  private async replay(snapshot: AnalysisSnapshot, candidate: Candidate, signal?: AbortSignal): Promise<ExperimentResult> {
    const replacement = candidate.replacement!;
    if (!snapshot.declarationRange) throw new Error('无法定位归纳所属声明，不能验证此候选。');
    const source = replaceRange(snapshot.source, replacement.range, replacement.text);
    const doc = await this.ensure(source, snapshot.uri, signal, this.settings.candidateTimeoutMs);
    const delta = replacement.text.length - sliceRange(snapshot.source, replacement.range).length;
    const declStart = offsetAt(snapshot.source, snapshot.declarationRange.start);
    const declEnd = offsetAt(snapshot.source, snapshot.declarationRange.end) + delta;
    const range: Range = { start: positionAt(source, declStart), end: positionAt(source, declEnd) };
    const errors = doc.diagnostics.filter(d => d.severity === 1 && contains(range, doc.mapping.toOriginal(d.range.start)));
    const body = source.slice(declStart, declEnd);
    let proofChecked = false;
    if (errors.length === 0 && !hasPlaceholder(body)) {
      const pos = doc.mapping.toVirtual(range.start);
      const checked = await this.server!.rpc<LeanSnapshot>(doc.uri, pos, 'LeanCoach.snapshot', { pos }, this.settings.candidateTimeoutMs, signal);
      proofChecked = checked?.facts?.declarationComplete === true && checked.facts.declarationHasSorry === false;
    }
    const passed = proofChecked;
    return { candidate: candidate.id, status: passed ? 'accepted' : 'rejected', changed: passed, closed: passed, declarationPassed: passed, remainingGoals: passed ? [] : snapshot.goals, durationMs: 0, message: errors.map(d => d.message).join('\n') };
  }
  async inspectName(snapshot: AnalysisSnapshot, name: string, signal?: AbortSignal): Promise<LemmaInfo | undefined> {
    return this.serial(async () => {
      const key = hash(JSON.stringify([snapshot.source, snapshot.position, this.generation, name]));
      if (this.names.has(key)) return this.names.get(key);
      const doc = await this.ensure(snapshot.source, snapshot.uri, signal); const pos = doc.mapping.toVirtual(snapshot.position);
      const result = await this.server!.rpc<LemmaInfo | null>(doc.uri, pos, 'LeanCoach.inspectName', { pos, name }, this.settings.candidateTimeoutMs, signal);
      if (result && (typeof result.type !== 'string' || !Array.isArray(result.binders))) throw new Error('引理信息格式不正确。');
      this.names.set(key, result ?? undefined); return result ?? undefined;
    });
  }
  invalidate(): void { this.generation++; this.results.clear(); this.names.clear(); this.restart(); }
  private restart(): void { this.server?.dispose(); this.server = undefined; this.document = undefined; }
  dispose(): void { this.disposed = true; this.restart(); }
}
export function diagnosticKind(message: string): string {
  if (/unsolved goals/i.test(message)) return 'unsolved_goals';
  if (/did not find (?:an occurrence|instance) of the pattern/i.test(message)) return 'rw_pattern_not_found';
  if (/rewrite/i.test(message)) return 'rw_failure';
  if (/simp`? made no progress/i.test(message)) return 'simp_no_progress';
  if (/type mismatch|failed to unify|could not unify|function expected|don't know how to synthesize implicit|failed to synthesize/i.test(message)) return 'type_mismatch';
  if (/(?:rfl|ring|norm_num).*?(?:failed|made no progress)/i.test(message)) return 'algebra_failure';
  return 'unknown';
}
