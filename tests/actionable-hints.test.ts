import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { classify, diagnose, loadRules } from '../src/core/rules';
import { generateCandidates } from '../src/core/candidates';
import { composeHint } from '../src/core/hints';
import type { AnalysisSnapshot, ExperimentPort, Rule } from '../src/core/types';

let rules: Rule[];
beforeAll(async () => { rules = await loadRules(resolve('rules')); });
const inputSnapshot = (): AnalysisSnapshot => ({
  uri: 'file:///course/Test.lean', projectRoot: '/course', documentVersion: 1,
  source: 'example (a : Nat) : a + 0 = a := by\n  rw [Nat.zero]',
  position: { line: 1, character: 2 }, environmentFingerprint: 'test',
  diagnostic: { message: 'rewrite failed: equality or iff proof expected', severity: 1,
    range: { start: { line: 1, character: 2 }, end: { line: 1, character: 15 } } },
  tactic: 'rw [Nat.zero]', lemmas: [],
  goals: [{ id: 'g', type: 'a + 0 = a', hypotheses: [{ name: 'a', type: 'ℕ' }] }],
  facts: { tacticKind: 'rw', diagnosticKind: 'rw_failure', rwTerm: 'Nat.zero', goalHead: 'Eq',
    rwInputKind: 'non_rewrite', rwInputType: 'ℕ' },
});
const port = (): ExperimentPort => ({
  inspectName: vi.fn(async () => undefined),
  experiment: vi.fn(async (_s, c) => ({ candidate: c.id, status: 'rejected' as const, changed: false, closed: false,
    remainingGoals: inputSnapshot().goals, durationMs: 0 })),
});

describe('actionable input feedback', () => {
  it('prioritizes the actual bad input even if an unrelated experiment closes the goal', async () => {
    const s = inputSnapshot(); const signature = classify(s)!;
    expect(generateCandidates(s, signature)).toEqual([]);
    const diagnosis = diagnose(s, signature, [{ candidate: 'rw_rfl', status: 'accepted', changed: true,
      closed: true, remainingGoals: [], durationMs: 1 }], rules);
    expect(diagnosis.inputIssue).toBe('rewrite_non_equality');
    expect(diagnosis.rule).toBeUndefined();
    const p = port();
    const views = await Promise.all([1, 2, 3].map(layer => composeHint(s, diagnosis, layer, p)));
    expect(views.map(v => v.canAdvance)).toEqual([true, true, false]);
    expect(views.every(v => v.status === 'hint' && v.question && v.nextStep && v.why)).toBe(true);
    expect(views[0].text).toContain('方括号');
    expect(views[1].text).toContain('ℕ');
    expect(views[1].text).toContain('自然数');
    expect(JSON.stringify(views)).not.toMatch(/定义相等|Nat\.add_zero|\brfl\b/);
    expect(views.every(v => !v.evidence && v.box?.usage === 'goal')).toBe(true);
    expect(p.experiment).not.toHaveBeenCalled();
    expect(p.inspectName).not.toHaveBeenCalled();
  });

  it('shows the actual local hypothesis when the invalid input rewrites at h', async () => {
    const s = inputSnapshot();
    s.tactic = 'rw [Nat.zero] at h';
    s.goals[0].hypotheses.push({ name: 'h', type: '0 + a = a' });
    s.facts.rwLocation = 'hypothesis'; s.facts.rwHypothesis = 'h';
    const diagnosis = diagnose(s, classify(s)!, [], rules);
    for (const layer of [1, 2, 3]) {
      const view = await composeHint(s, diagnosis, layer, port());
      expect(view.box?.target).toBe('0 + a = a');
      expect(view.box?.targetLabel).toBe('正在改写的局部假设');
      expect(view.text + view.nextStep).not.toContain('目标中');
    }
  });

  it.each(['equality', 'iff', undefined])('does not infer invalid input from its name or diagnostic when kind is %s', kind => {
    const s = inputSnapshot();
    if (kind) s.facts.rwInputKind = kind; else delete s.facts.rwInputKind;
    const signature = classify(s)!;
    expect(diagnose(s, signature, [], rules).inputIssue).toBeUndefined();
    expect(generateCandidates(s, signature).length).toBeGreaterThan(0);
  });

  it('names the attempted expression and lists only the goals introduced by apply', async () => {
    const s = inputSnapshot();
    s.tactic = 'exact Or.elim hRoute';
    s.facts = { tacticKind: 'exact', diagnosticKind: 'type_mismatch', subjectTerm: 'Or.elim hRoute' };
    s.goals = [
      { id: 'entry', type: 'CanEnter', hypotheses: [] },
      { id: 'sibling', type: 'OtherGoal', hypotheses: [] },
    ];
    const trial = {
      candidate: 'term_apply', status: 'accepted' as const, changed: true, closed: false, durationMs: 1,
      remainingGoals: [
        { id: 'ticket', type: 'Ticket → CanEnter', hypotheses: [{ name: 'hTicket', type: 'Ticket → CanEnter' }] },
        { id: 'list', type: 'OnList → CanEnter', hypotheses: [] },
        s.goals[1],
      ],
    };
    const d = diagnose(s, classify(s)!, [trial, { ...trial, candidate: 'term_exact', status: 'rejected', changed: false }], rules);
    const view = await composeHint(s, d, 1, port());
    expect(view.guidanceSource).toBe('lean-experiment');
    expect(view.nextStep).toContain('apply (Or.elim hRoute)');
    expect(view.nextStep).toContain('Ticket → CanEnter');
    expect(view.nextStep).toContain('OnList → CanEnter');
    expect(view.nextStep).not.toContain('OtherGoal');
    expect((await composeHint(s, d, 2, port())).nextStep).toContain('hTicket : Ticket → CanEnter');
  });

  it('keeps next-step content behind the same answer-leakage gate', async () => {
    const s = inputSnapshot(); delete s.facts.rwInputKind;
    s.goals[0].hypotheses.push({ name: 'h', type: 'a + 0 = a' });
    const p = port();
    p.experiment = vi.fn(async (_s, c) => ({ candidate: c.id, status: 'accepted' as const, changed: true,
      closed: true, remainingGoals: [], durationMs: 1 }));
    const rule = { ...rules.find(r => r.id === 'rw.definitionally_equal')!,
      next_steps: { L1: '先看目标。', L2: '先看目标。', L3: '试试 exact h。' } };
    const diagnosis = { signature: classify(s)!, rule, evidence: [], facts: s.facts };
    const view = await composeHint(s, diagnosis, 3, p);
    expect(view.nextStep).not.toContain('exact h');
    expect(view.nextStep).toContain('只修改这一处');
    rule.next_steps.L3 = '使用 Nat.add_zero。';
    expect((await composeHint(s, diagnosis, 3, p)).nextStep).not.toContain('Nat.add_zero');
  });
});
