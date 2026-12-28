import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import { clearHintValidationCache, composeHint } from '../src/core/hints';
import { escapeHtml, renderDiagram, renderPanelHtml } from '../src/ui/html';
import type { AnalysisSnapshot, Diagnosis, ExperimentPort, ExperimentResult, HintViewModel, LemmaInfo, Rule } from '../src/core/types';

const lemma: LemmaInfo = { name: 'Nat.zero_add', type: '∀ (n : Nat), 0 + n = n', binders: [{ name: 'n', kind: 'explicit', type: 'Nat' }], conclusion: '0 + n = n', lhs: '0 + n', rhs: 'n', local: false };
function snapshot(): AnalysisSnapshot {
  return { uri: 'file:///course/Test.lean', projectRoot: '/course', documentVersion: 3, source: 'example (a : Nat) : a + 0 = a := by\n  rw [Nat.zero_add]',
    position: { line: 1, character: 2 }, diagnostic: { range: { start: { line: 1, character: 2 }, end: { line: 1, character: 19 } }, message: 'rewrite failed' }, environmentFingerprint: 'env1',
    goals: [{ id: 'goal1', type: 'a + 0 = a', hypotheses: [{ name: 'a', type: 'Nat' }] }], tactic: 'rw [Nat.zero_add]', lemmas: [lemma], facts: {},
  };
}
function diagnosis(hints: Partial<Rule['hints']> = {}): Diagnosis {
  const rule: Rule = { id: 'rw.orientation', family: 'rw_failure', diagnosis: 'shape_mismatch', trigger: {}, evidence_required: [{ candidate: 'sibling', status: 'accepted', closed: true }],
    hints: { L1: '目标中 {literal} 位于 {position}。', L2: 'rw 需要目标与左边模式对应。', L3: '寻找左边形如 {needed_shape} 的结构。', ...hints }, tests: { positive: 'pos.lean', negative: 'neg.lean' } };
  return { signature: { id: 'sig1', family: 'rw_failure', error_kind: 'pattern', tactic: 'rw', goal_head: 'Eq', lemma_pattern_head: 'HAdd', flags: { implicit: false, instance: false, coercion: false } },
    rule, evidence: [{ candidate: 'sibling', status: 'accepted', changed: true, closed: true, remainingGoals: [], durationMs: 1 }],
    facts: { literal: '0', position: '右边', needed_shape: 'n + 0', goal_subterm: 'a + 0' } };
}
function result(overrides: Partial<ExperimentResult> = {}): ExperimentResult { return { candidate: 'test', status: 'rejected', changed: false, closed: false, remainingGoals: snapshot().goals, durationMs: 1, ...overrides }; }
function port(): ExperimentPort {
  return { inspectName: vi.fn(async (_snapshot, name) => name === lemma.name ? lemma : undefined), experiment: vi.fn(async () => result()) };
}
beforeEach(clearHintValidationCache);

describe('single teaching boundary', () => {
  it('keeps first-layer prose and figure free of tactic names and lemma names', async () => {
    const p = port();
    const view = await composeHint(snapshot(), diagnosis({ L1: 'rw 使用 Nat.zero_add；目标是 {goal}。' }), 1, p);
    expect(JSON.stringify(view)).not.toMatch(/Nat\.zero_add|\brw\b/);
    expect(view.box?.usage).toBe('goal');
    expect(view.box?.pattern).toBe('a + 0');
    expect(view.box?.highlight?.target).toBe('0');
    expect(p.inspectName).not.toHaveBeenCalled();
    expect(p.experiment).not.toHaveBeenCalled();
  });
  it('shows a verified existing name at layer two and caches all three closure checks', async () => {
    const p = port(); const s = snapshot(); const d = diagnosis();
    const view = await composeHint(s, d, 2, p);
    expect(view.box?.name).toBe('Nat.zero_add');
    expect(view.box?.realSignature).toContain('∀ (n : Nat)');
    expect(view.box?.inputs[0].kind).toBe('explicit');
    expect(p.experiment).toHaveBeenCalledTimes(3);
    await composeHint(s, d, 3, p);
    expect(p.experiment).toHaveBeenCalledTimes(3);
    expect(p.inspectName).toHaveBeenCalledTimes(1);
  });
  it('uses concrete, verified first-layer structure instead of generic prose', async () => {
    const d = diagnosis(); d.facts.position = '加号右边';
    const view = await composeHint(snapshot(), d, 1, port());
    expect(view.text).toBe('目标中的「a + 0」里，0 在加号右边。');
    d.facts.goal_subterm = 'b + 0';
    expect((await composeHint(snapshot(), d, 1, port())).text).not.toContain('b + 0');
  });
  it('allows a written namespace alias only when Lean resolves it to the same declaration', async () => {
    const s = snapshot(); s.tactic = 'rw [zero_add]';
    const p = port(); p.inspectName = vi.fn(async () => lemma);
    const view = await composeHint(s, diagnosis(), 2, p);
    expect(view.box?.name).toBe('zero_add');
    expect(p.inspectName).toHaveBeenCalledWith(s, 'zero_add', undefined);
    expect(p.experiment).toHaveBeenCalledWith(s, { id: 'hint-name-check', code: 'rw [zero_add]' }, undefined);
    const other = port(); other.inspectName = vi.fn(async () => ({ ...lemma, name: 'Other.zero_add' }));
    expect((await composeHint(s, diagnosis(), 2, other)).box?.name).toBeUndefined();
    expect(other.experiment).not.toHaveBeenCalled();
  });
  it('counts cached conservative redactions on each display without recording source', async () => {
    const p = port(); p.recordHintRedaction = vi.fn();
    p.experiment = vi.fn(async () => result({ status: 'timeout' }));
    await composeHint(snapshot(), diagnosis(), 2, p);
    await composeHint(snapshot(), diagnosis(), 3, p);
    expect(p.experiment).toHaveBeenCalledTimes(1);
    expect(p.recordHintRedaction).toHaveBeenCalledTimes(2);
    expect(p.recordHintRedaction).toHaveBeenNthCalledWith(1, 'name-check-inconclusive');
    expect(p.recordHintRedaction).toHaveBeenNthCalledWith(2, 'name-check-inconclusive');
  });
  it('does not reveal a name that closes the goal with another usage', async () => {
    const p = port();
    p.experiment = vi.fn(async (_s, c) => c.code.startsWith('exact') ? result({ status: 'accepted', closed: true, remainingGoals: [] }) : result());
    const view = await composeHint(snapshot(), diagnosis({ L2: '比较 Nat.zero_add 与目标。' }), 2, p);
    expect(JSON.stringify(view)).not.toContain('Nat.zero_add');
    expect(view.box?.pattern).toBe('0 + n');
    expect(view.box?.realSignature).toBeUndefined();
  });
  it.each(['timeout', 'error'] as const)('anonymizes on an inconclusive %s closure check', async status => {
    const p = port(); p.experiment = vi.fn(async () => result({ status }));
    expect((await composeHint(snapshot(), diagnosis(), 2, p)).box?.name).toBeUndefined();
  });
  it('anonymizes a missing name and never experiments with it', async () => {
    const p = port(); p.inspectName = vi.fn(async () => undefined);
    const view = await composeHint(snapshot(), diagnosis(), 2, p);
    expect(view.box?.name).toBeUndefined(); expect(p.experiment).not.toHaveBeenCalled();
  });
  it('does not endorse a course theorem whose proof still depends on sorry', async () => {
    const p = port(); p.inspectName = vi.fn(async () => ({ ...lemma, hasSorry: true }));
    p.recordHintRedaction = vi.fn();
    const view = await composeHint(snapshot(), diagnosis(), 2, p);
    expect(view.box?.name).toBeUndefined(); expect(view.box?.realSignature).toBeUndefined();
    expect(p.experiment).not.toHaveBeenCalled();
    expect(p.recordHintRedaction).toHaveBeenCalledWith('name-depends-on-unfinished-proof');
  });
  it('links the verified canonical course API without resolving a lookalike by suffix', async () => {
    const courseLemma = { ...lemma, name: 'MyGroup.mul_inv_rev' };
    const s = snapshot(); s.tactic = 'rw [MyGroup.mul_inv_rev]'; s.lemmas = [courseLemma];
    const p = port(); p.inspectName = vi.fn(async () => courseLemma);
    const view = await composeHint(s, diagnosis(), 2, p);
    expect(view.box?.courseSections).toEqual(['C02S02']);
    expect(renderDiagram(view.box!)).toContain('课程关联：C02S02');
    expect((await composeHint(s, diagnosis(), 1, p)).box?.courseSections).toBeUndefined();
    s.lemmas = [{ ...courseLemma, name: 'OtherGroup.mul_inv_rev' }]; s.tactic = 'rw [OtherGroup.mul_inv_rev]';
    p.inspectName = vi.fn(async () => s.lemmas[0]);
    expect((await composeHint(s, diagnosis(), 2, p)).box?.courseSections).toBeUndefined();
  });
  it('rejects an internally supplied lemma name absent from the failed tactic', async () => {
    const s = snapshot(); s.lemmas = [{ ...lemma, name: 'Nat.add_zero' }];
    const p = port(); const view = await composeHint(s, diagnosis({ L3: '可以使用 Nat.add_zero。' }), 3, p);
    expect(JSON.stringify(view)).not.toContain('Nat.add_zero'); expect(p.inspectName).not.toHaveBeenCalled();
  });
  it('does not expose a new unqualified lemma from a bad template', async () => {
    const view = await composeHint(snapshot(), diagnosis({ L3: '试一试 veryUsefulLemma。' }), 3, port());
    expect(view.text).not.toContain('veryUsefulLemma');
  });
  it('does not trust an unknown identifier merely because it appeared in the failed tactic', async () => {
    const s = snapshot(); s.tactic = 'rw [veryUsefulLemma]'; s.lemmas = [];
    const p = port(); p.recordHintRedaction = vi.fn();
    const view = await composeHint(s, diagnosis({ L3: '试一试 veryUsefulLemma。' }), 3, p);
    expect(view.text).not.toContain('veryUsefulLemma');
    expect(p.recordHintRedaction).toHaveBeenCalledWith('unverified-identifier');
  });
  it('guards executable snippets even when their identifiers are all already in context', async () => {
    const s = snapshot(); s.goals[0].hypotheses.push({ name: 'h', type: 'a + 0 = a' });
    const p = port(); p.experiment = vi.fn(async (_s, c) => c.code === 'exact h' ? result({ status: 'accepted', closed: true, remainingGoals: [] }) : result());
    const view = await composeHint(s, diagnosis({ L3: '尝试 `exact h`。' }), 3, p);
    expect(view.text).not.toContain('exact h');
  });
  it('guards bare executable suggestions without Markdown fences', async () => {
    const s = snapshot(); s.goals[0].hypotheses.push({ name: 'h', type: 'a + 0 = a' });
    const p = port(); p.experiment = vi.fn(async (_s, c) => c.code === 'exact h' ? result({ status: 'accepted', closed: true, remainingGoals: [] }) : result());
    const view = await composeHint(s, diagnosis({ L3: '尝试 exact h。' }), 3, p);
    expect(view.text).not.toContain('exact h');
  });
  it('checks zero-argument tactics even when written as plain prose', async () => {
    const p = port(); p.experiment = vi.fn(async (_s, c) => c.code === 'rfl' ? result({ status: 'accepted', closed: true, remainingGoals: [] }) : result());
    const view = await composeHint(snapshot(), diagnosis({ L3: '试试 rfl。' }), 3, p);
    expect(view.text).not.toContain('rfl');
  });
  it.each(['group', 'noncomm_ring', 'nth_rw 2 [h]'])('guards the added course tactic %s against answer leakage', async code => {
    const s = snapshot(); s.goals[0].hypotheses.push({ name: 'h', type: 'a + 0 = a' });
    const p = port(); p.experiment = vi.fn(async (_s, c) => c.code === code ? result({ status: 'accepted', closed: true, remainingGoals: [] }) : result());
    const view = await composeHint(s, diagnosis({ L3: `尝试 ${code}。` }), 3, p);
    expect(view.text).not.toContain(code);
  });
  it('counts apply producing premises as progress, not as a closed proof', async () => {
    const p = port(); p.experiment = vi.fn(async () => result({ status: 'accepted', changed: true, remainingGoals: [{ id: 'premise', type: 'P', hypotheses: [] }] }));
    expect((await composeHint(snapshot(), diagnosis(), 2, p)).box?.name).toBe(lemma.name);
  });
  it('invalidates cached name validation when environment or document changes', async () => {
    const p = port(); const s = snapshot();
    await composeHint(s, diagnosis(), 2, p);
    await composeHint({ ...s, environmentFingerprint: 'env2' }, diagnosis(), 2, p);
    await composeHint({ ...s, documentVersion: 4 }, diagnosis(), 2, p);
    expect(p.inspectName).toHaveBeenCalledTimes(3);
  });
  it('falls back instead of expanding unknown or absent template fields', async () => {
    const view = await composeHint(snapshot(), diagnosis({ L3: '使用 {candidate_code}，补齐 {missing_premise}。' }), 3, port());
    expect(view.text).not.toContain('{'); expect(view.text).not.toContain('使用');
  });
  it('shows an honest unknown result and preserves the original Lean report', async () => {
    const d = diagnosis(); delete d.rule;
    const view = await composeHint(snapshot(), d, 1, port());
    expect(view.status).toBe('unknown'); expect(view.canAdvance).toBe(false); expect(view.originalDiagnostic).toBe('rewrite failed');
  });
  it('never emits private candidate code or raw experiment messages', async () => {
    const d = diagnosis(); d.evidence[0].message = 'Try this: rw [Nat.add_zero]';
    const view = await composeHint(snapshot(), d, 3, port());
    expect(JSON.stringify(view)).not.toContain('Nat.add_zero');
    expect(JSON.stringify(view)).not.toContain('sibling');
  });
  it('rejects cancelled requests rather than publishing stale hints', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(composeHint(snapshot(), diagnosis(), 2, port(), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('compares a single rewrite location against the actual local hypothesis type', async () => {
    const s = snapshot(); s.tactic = 'rw [Nat.zero_add] at h';
    s.goals[0].hypotheses.push({ name: 'h', type: 'a + 0 = 7' });
    const d = diagnosis(); d.facts.rwLocation = 'hypothesis'; d.facts.rwHypothesis = 'h';
    const view = await composeHint(s, d, 2, port());
    expect(view.box?.target).toBe('a + 0 = 7');
    expect(view.box?.targetLabel).toBe('正在改写的局部假设');
    expect(view.box?.pattern).toBe('0 + n');
  });
  it('does not pretend one goal represents all rewrite locations', async () => {
    const d = diagnosis(); d.facts.rwLocation = 'multiple';
    const view = await composeHint(snapshot(), d, 2, port());
    expect(view.box?.usage).toBe('goal');
    expect(view.box?.modelLimitNote).toContain('多个位置');
  });
  it('compares the actual applied exact term type rather than the bare theorem signature', async () => {
    const s = snapshot(); s.tactic = 'exact Nat.zero_add a';
    const d = diagnosis(); d.signature.tactic = 'exact'; d.signature.family = 'apply_exact_type_mismatch';
    d.facts.subjectType = '0 + a = a';
    const view = await composeHint(s, d, 2, port());
    expect(view.box?.usage).toBe('exact');
    expect(view.box?.pattern).toBe('0 + a = a');
    expect(view.box?.inputs).toEqual([]);
    delete d.facts.subjectType;
    const p = port(); p.recordHintRedaction = vi.fn();
    const unknown = await composeHint(s, d, 2, p);
    expect(unknown.box?.usage).toBe('goal');
    expect(unknown.box?.modelLimitNote).toContain('未取得所给项的完整类型');
    expect(p.recordHintRedaction).toHaveBeenCalledWith('missing-subject-type');
  });
  it('prefers Lean instantiated apply conclusions to bare declaration conclusions', async () => {
    const d = diagnosis(); d.signature.tactic = 'apply'; d.signature.family = 'apply_exact_type_mismatch';
    d.facts.subjectConclusion = '0 + a = a';
    const view = await composeHint(snapshot(), d, 2, port());
    expect(view.box?.usage).toBe('apply'); expect(view.box?.pattern).toBe('0 + a = a');
  });
  it('honors the selected reverse rewrite direction and actual instantiated shapes', async () => {
    const s = snapshot(); s.tactic = 'rw [← Nat.zero_add a]';
    const d = diagnosis(); d.facts.rwReverse = true;
    const fallback = await composeHint(s, d, 2, port());
    expect(fallback.box?.pattern).toBe('n'); expect(fallback.box?.output).toBe('0 + n');
    d.facts.rwPattern = 'a'; d.facts.rwReplacement = '0 + a';
    const instantiated = await composeHint(s, d, 2, port());
    expect(instantiated.box?.pattern).toBe('a'); expect(instantiated.box?.output).toBe('0 + a');
  });
  it('shows the actual nth rewrite selection without inventing a visual occurrence match', async () => {
    const s = snapshot(); s.tactic = 'nth_rw 2 [Nat.zero_add]';
    const d = diagnosis(); d.signature.tactic = 'nth_rw'; d.facts.rwOccurrences = ['2'];
    const view = await composeHint(s, d, 2, port());
    expect(view.box?.usage).toBe('rw'); expect(view.box?.occurrenceNote).toContain('第 2 处');
    expect(renderDiagram(view.box!)).toContain('Lean 的出现次数');
    expect((await composeHint(s, d, 1, port())).box?.occurrenceNote).toBeUndefined();
    d.facts.rwOccurrences = ['<script>'];
    expect((await composeHint(s, d, 2, port())).box?.occurrenceNote).toBeUndefined();
  });
  it('does not draw normalization tactics as theorem APIs', async () => {
    const s = snapshot(); s.tactic = 'norm_num [Nat.zero_add]';
    const d = diagnosis(); d.signature.family = 'algebra_failure'; d.signature.tactic = 'norm_num';
    const view = await composeHint(s, d, 2, port());
    expect(view.box?.usage).toBe('goal'); expect(view.box?.inputs).toEqual([]);
    expect(view.box?.name).toBeUndefined(); expect(view.box?.realSignature).toBeUndefined();
  });
  it('uses the actual applied source type in hint text as well as the figure', async () => {
    const s = snapshot(); s.tactic = 'exact Nat.zero_add a';
    const d = diagnosis({ L2: '所给项的类型是 {source_type}。' });
    d.signature.family = 'apply_exact_type_mismatch'; d.signature.tactic = 'exact'; d.facts.subjectType = '0 + a = a';
    const view = await composeHint(s, d, 2, port());
    expect(view.text).toContain('0 + a = a'); expect(view.text).not.toContain('∀');
  });
  it('shows only Lean-confirmed assignments for actual binders', async () => {
    const d = diagnosis(); d.facts.matchStatus = 'matched'; d.facts.matchAssignments = JSON.stringify({ n: 'a' });
    const view = await composeHint(snapshot(), d, 2, port());
    expect(view.box?.assigned).toEqual({ n: 'a' });
    const html = renderDiagram(view.box!);
    expect(html).toContain('Lean 已确认的参数取值'); expect(html).toContain('n ↦ a');
    const firstLayer = await composeHint(snapshot(), d, 1, port());
    expect(firstLayer.box?.assigned).toEqual({});
  });
  it.each(['mismatch', undefined])('does not invent assignments without successful matching (%s)', async status => {
    const d = diagnosis(); if (status) d.facts.matchStatus = status;
    d.facts.matchAssignments = '{"n":"a"}';
    expect((await composeHint(snapshot(), d, 2, port())).box?.assigned).toEqual({});
  });
  it.each(['not json', '[]', '{"n":7}', '{"unknown":"a"}'])('rejects malformed or unrelated assignment metadata: %s', async assignments => {
    const d = diagnosis(); d.facts.matchStatus = 'matched'; d.facts.matchAssignments = assignments;
    expect((await composeHint(snapshot(), d, 2, port())).box?.assigned).toEqual({});
  });
});

describe('HTML and SVG rendering', () => {
  it('escapes all raw text and does not interpolate session identifiers as executable code', () => {
    const attack = '</script><script>alert(1)</script>';
    const html = renderPanelHtml({ sessionId: attack, status: 'unknown', layer: 0, title: attack, text: attack, canAdvance: false, originalDiagnostic: attack, box: { usage: 'goal', target: attack, inputs: [], output: '', assigned: {} } }, 'nonce123', 'vscode-resource:');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('\\u003c/script>');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('unsafe-inline');
  });
  it('uses solid and dashed inputs according to actual binder kinds', () => {
    const html = renderDiagram({ usage: 'apply', target: 'P', pattern: 'P', output: 'P', assigned: {}, inputs: [{ name: 'h', type: 'P', kind: 'explicit' }, { name: 'α', type: 'Type', kind: 'implicit' }, { name: 'inst', type: 'Group α', kind: 'instance' }] });
    expect(html).toContain('card input'); expect(html.match(/card input implicit/g)).toHaveLength(2);
    expect(html).toContain('引理的结论'); expect(html).toContain('aria-label');
  });
  it('highlights only a supplied fragment that actually occurs in the expression', () => {
    const html = renderDiagram({ usage: 'rw', target: 'a + 0 = a', pattern: '0 + n', output: 'n', inputs: [], assigned: {}, highlight: { target: '0', pattern: '0' } });
    expect(html.match(/class="emphasis">0<\/span>/g)).toHaveLength(2);
    const missing = renderDiagram({ usage: 'goal', target: 'a = a', output: '', inputs: [], assigned: {}, highlight: { target: '0' } });
    expect(missing).not.toContain('emphasis');
    const numeric = renderDiagram({ usage: 'goal', target: 'a + 0 = 10 + zero0', output: '', inputs: [], assigned: {}, highlight: { target: '0' } });
    expect(numeric.match(/class="emphasis">0<\/span>/g)).toHaveLength(1);
  });
  it('labels anonymous proof binders without exposing Lean hygiene internals', () => {
    const html = renderDiagram({ usage: 'apply', target: 'n ≤ k', output: 'n ≤ k', inputs: [{ name: 'a._@._internal._hyg.0', kind: 'explicit', type: 'n ≤ m' }, { name: 'a._@._internal._hyg.0', kind: 'explicit', type: 'm ≤ k' }], assigned: {} });
    expect(html).toContain('显式前提 1'); expect(html).toContain('显式前提 2');
    expect(html).not.toContain('_internal');
  });
  it('renders third-layer help without an answer or a next-layer button', async () => {
    const view = await composeHint(snapshot(), diagnosis(), 3, port());
    const html = renderPanelHtml(view, 'nonce', 'vscode-resource:');
    expect(html).toContain('老师或同学'); expect(html).not.toContain('id="next"');
    expect(html).not.toContain('Nat.add_zero');
  });
  it('keeps released layers available without showing future layer content', () => {
    const view: HintViewModel = { sessionId: 'history', status: 'hint', layer: 2, title: '当前层', text: '当前提示', canAdvance: true,
      history: [{ layer: 1, title: '第一层', text: '已经获得' }, { layer: 2, title: '第二层', text: '不要重复' }, { layer: 3, title: '第三层', text: '尚未获得' }] };
    const html = renderPanelHtml(view, 'nonce', 'vscode-resource:');
    expect(html).toContain('已经获得'); expect(html).not.toContain('不要重复'); expect(html).not.toContain('尚未获得');
    const analyzing = renderPanelHtml({ ...view, status: 'analyzing', layer: 1 }, 'nonce', 'vscode-resource:');
    expect(analyzing).toContain('data-persist="hint-history" open');
    expect(analyzing).toContain('已经获得'); expect(analyzing).not.toContain('尚未获得');
  });
  it.each(['unknown', 'error', 'cancelled'] as const)('offers retry and source navigation after %s', status => {
    const html = renderPanelHtml({ sessionId: 'retry', status, layer: 0, title: '状态', text: '', canAdvance: false, canRetry: true, canRevealSource: true }, 'nonce', 'vscode-resource:');
    expect(html).toContain('id="retry"'); expect(html).toContain('id="revealSource"'); expect(html).not.toContain('id="next"'); expect(html).not.toContain('id="cancel"');
  });
  it('treats healthy code as a neutral terminal state with source navigation', () => {
    const html = renderPanelHtml({ sessionId: 'idle', status: 'idle', layer: 0, title: '此处没有待诊断的错误', text: '可以继续证明。', canAdvance: false, canRetry: true, canRevealSource: true }, 'nonce', 'vscode-resource:');
    expect(html).toContain('没有待诊断的错误'); expect(html).not.toContain('证据不足'); expect(html).not.toContain('id="retry"'); expect(html).toContain('id="revealSource"');
  });
  it('restores disclosure state within one session and discards it for a new session', () => {
    const view: HintViewModel = { sessionId: 'same', status: 'hint', layer: 2, title: '', text: '', canAdvance: true };
    const html = renderPanelHtml(view, 'nonce', 'vscode-resource:');
    const script = html.match(/<script nonce="nonce">([\s\S]*?)<\/script>/)![1];
    const toggle = vi.fn(); const setState = vi.fn();
    const detail = { dataset: { persist: 'signature' }, open: false, addEventListener: toggle };
    const doc = { querySelectorAll: () => [detail], getElementById: () => null, querySelector: () => null };
    const execute = (sessionId: string) => runInNewContext(script, { document: doc, acquireVsCodeApi: () => ({ getState: () => ({ sessionId, expanded: { signature: true } }), setState }) });
    execute('same'); expect(detail.open).toBe(true);
    detail.open = false; toggle.mock.calls[0][1]();
    expect(setState).toHaveBeenCalledWith({ sessionId: 'same', expanded: { signature: false }, shownLayer: 2 });
    execute('different'); expect(detail.open).toBe(false);
  });
  it('disables repeated next clicks immediately and sends only the action and session', () => {
    const html = renderPanelHtml({ sessionId: 'actions', status: 'hint', layer: 1, title: '', text: '', canAdvance: true }, 'nonce', 'vscode-resource:');
    const script = html.match(/<script nonce="nonce">([\s\S]*?)<\/script>/)![1];
    const click = vi.fn(); const postMessage = vi.fn(); const button = { disabled: false, addEventListener: click };
    runInNewContext(script, { document: { querySelectorAll: () => [], getElementById: (id: string) => id === 'next' ? button : null, querySelector: () => null }, acquireVsCodeApi: () => ({ getState: () => undefined, postMessage, setState: vi.fn() }) });
    click.mock.calls[0][1]({ currentTarget: button });
    expect(button.disabled).toBe(true); expect(postMessage).toHaveBeenCalledWith({ type: 'next', sessionId: 'actions' });
  });
  it('escapes quotes, apostrophes, and ampersands', () => { expect(escapeHtml('"\'&<>')).toBe('&quot;&#39;&amp;&lt;&gt;'); });
});
