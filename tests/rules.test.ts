import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { classify, diagnose, loadRules } from '../src/core/rules';
import { generateCandidates } from '../src/core/candidates';
import type { AnalysisSnapshot, ExperimentResult, Rule } from '../src/core/types';

interface Fixture {
  id: string; source: string; needle: string; family: string; ruleId: string;
  polarity: 'positive' | 'negative'; expected: { matchRule: boolean };
  facts: AnalysisSnapshot['facts'];
}
let rules: Rule[];
let fixtures: Fixture[];
const base: AnalysisSnapshot = {
  uri: 'file:///fixture.lean', projectRoot: '/fixture', documentVersion: 1,
  source: 'example : True := by\n  exact missing', position: { line: 1, character: 2 },
  diagnostic: { range: { start: { line: 1, character: 2 }, end: { line: 1, character: 15 } }, message: 'Type mismatch', severity: 1 },
  environmentFingerprint: 'lean4.30/mathlib4.30', goals: [], tactic: 'exact missing', lemmas: [],
  facts: { tacticKind: 'exact', subjectTerm: 'missing', diagnosticKind: 'type_mismatch' },
};

function snapshotFor(fixture: Fixture): AnalysisSnapshot {
  const s: AnalysisSnapshot = { ...base, facts: { ...fixture.facts } };
  if (fixture.family === 'induction_weak_hypothesis') {
    s.inductionRange = { start: { line: 2, character: 2 }, end: { line: 6, character: 8 } };
    s.inductionText = `induction ${fixture.facts.inductionVariable} with\n  | zero => rfl`;
  }
  return s;
}

function evidenceFor(rule: Rule): ExperimentResult[] {
  return rule.evidence_required.map(c => ({
    candidate: c.candidate, status: c.status ?? 'accepted', changed: c.changed ?? true,
    closed: c.closed ?? false, remainingGoals: [], durationMs: 10,
    ...(c.declarationPassed === undefined ? {} : { declarationPassed: c.declarationPassed }),
  }));
}

beforeAll(async () => {
  rules = await loadRules(resolve('rules'));
  fixtures = JSON.parse(await readFile(resolve('tests/fixtures/manifest.json'), 'utf8')) as Fixture[];
});

describe('bundled rules and fixture contracts', () => {
  it('has at least five distinct rules per supported family and a real positive/negative source for each', async () => {
    for (const family of ['rw_failure', 'apply_exact_type_mismatch', 'simp_unsolved_goals', 'induction_weak_hypothesis', 'algebra_failure']) {
      expect(rules.filter(r => r.family === family).length).toBeGreaterThanOrEqual(5);
    }
    expect(new Set(rules.map(r => r.id)).size).toBe(rules.length);
    for (const rule of rules) {
      const pair = fixtures.filter(f => f.ruleId === rule.id);
      expect(pair.some(f => f.polarity === 'positive')).toBe(true);
      expect(pair.some(f => f.polarity === 'negative')).toBe(true);
      expect(pair.some(f => f.source === rule.tests.positive)).toBe(true);
      expect(pair.some(f => f.source === rule.tests.negative)).toBe(true);
      for (const f of pair) {
        const source = await readFile(resolve(f.source), 'utf8');
        expect(source).toContain(f.needle);
        expect(source).not.toMatch(/\b(sorry|admit|axiom)\b/);
        expect(f.expected.matchRule).toBe(f.polarity === 'positive');
      }
    }
  });

  it('never diagnoses from a signature alone, incomplete evidence, a timeout, or conflicting duplicate outcomes', () => {
    for (const rule of rules) {
      const fixture = fixtures.find(f => f.ruleId === rule.id && f.polarity === 'positive')!;
      const snapshot = snapshotFor(fixture);
      const signature = classify(snapshot)!;
      expect(signature?.family, fixture.id).toBe(rule.family);
      const evidence = evidenceFor(rule);
      expect(diagnose(snapshot, signature, evidence, [rule]).rule?.id).toBe(rule.id);
      expect(diagnose(snapshot, signature, [], [rule]).rule).toBeUndefined();
      for (let i = 0; i < evidence.length; i++) {
        expect(diagnose(snapshot, signature, evidence.filter((_, n) => n !== i), [rule]).rule).toBeUndefined();
        const timed = evidence.map((e, n) => n === i ? { ...e, status: 'timeout' as const } : e);
        expect(diagnose(snapshot, signature, timed, [rule]).rule).toBeUndefined();
      }
      expect(diagnose(snapshot, signature, [...evidence, evidence[0]], [rule]).rule).toBeUndefined();
    }
  });

  it('requires complete declaration verification for every induction rule', () => {
    for (const rule of rules.filter(r => r.family === 'induction_weak_hypothesis')) {
      const snapshot = snapshotFor(fixtures.find(f => f.ruleId === rule.id && f.polarity === 'positive')!);
      const evidence = evidenceFor(rule).map(e => ({ ...e, declarationPassed: false }));
      expect(diagnose(snapshot, classify(snapshot)!, evidence, [rule]).rule).toBeUndefined();
    }
  });

  it('requires verified structural mismatch as well as all three experiments for the product example', () => {
    const rule = rules.find(r => r.id === 'rw.orientation_mismatch')!;
    const snapshot = snapshotFor(fixtures.find(f => f.ruleId === rule.id && f.polarity === 'positive')!);
    const evidence = evidenceFor(rule);
    const signature = classify(snapshot)!;
    expect(diagnose(snapshot, signature, evidence, rules).rule?.id).toBe(rule.id);
    delete snapshot.facts.matchStatus;
    expect(diagnose(snapshot, signature, evidence, [rule]).rule).toBeUndefined();
  });

  it('separates verified repair categories without using student variable names in the signature', () => {
    const first = rules.find(r => r.id === 'rw.orientation_mismatch')!;
    const second = rules.find(r => r.id === 'rw.associate_right')!;
    const a = snapshotFor(fixtures.find(f => f.ruleId === first.id && f.polarity === 'positive')!);
    const b = snapshotFor(fixtures.find(f => f.ruleId === second.id && f.polarity === 'positive')!);
    const coarse = classify(a)!;
    expect(classify(b)?.id).toBe(coarse.id);
    const da = diagnose(a, coarse, evidenceFor(first), [first]);
    const db = diagnose(b, classify(b)!, evidenceFor(second), [second]);
    expect(da.signature.coarse_id).toBe(coarse.id);
    expect(db.signature.coarse_id).toBe(coarse.id);
    expect(da.signature.id).not.toBe(db.signature.id);
    const renamed = { ...a, source: 'example (studentChosenName : Nat) : studentChosenName + 0 = studentChosenName := by',
      facts: { ...a.facts, goalShape: 'studentChosenName + 0 = studentChosenName' } };
    expect(diagnose(renamed, classify(renamed)!, evidenceFor(first), [first]).signature.id).toBe(da.signature.id);
    expect(diagnose(a, coarse, [], rules).signature.id).toBe(coarse.id);
  });

  it('requires relation and coercion facts rather than treating a successful field projection as its own explanation', () => {
    const strict = rules.find(r => r.id === 'term.strict_to_nonstrict')!;
    const s = snapshotFor(fixtures.find(f => f.id === 'term.unrelated_le_field.negative')!);
    expect(diagnose(s, classify(s)!, evidenceFor(strict), [strict]).rule).toBeUndefined();
    const casts = rules.find(r => r.id === 'term.cast_alignment')!;
    const c = snapshotFor(fixtures.find(f => f.ruleId === casts.id && f.polarity === 'positive')!);
    delete c.facts.hasCoercion;
    expect(diagnose(c, classify(c)!, evidenceFor(casts), [casts]).rule).toBeUndefined();
    const identity = rules.find(r => r.id === 'rw.identity_side')!;
    const i = snapshotFor(fixtures.find(f => f.ruleId === identity.id && f.polarity === 'positive')!);
    delete i.facts.rwIdentityFamily;
    expect(diagnose(i, classify(i)!, evidenceFor(identity), [identity]).rule).toBeUndefined();
    const distribution = rules.find(r => r.id === 'rw.distributive_side')!;
    const d = snapshotFor(fixtures.find(f => f.ruleId === distribution.id && f.polarity === 'positive')!);
    delete d.facts.rwDistributiveFamily;
    expect(diagnose(d, classify(d)!, evidenceFor(distribution), [distribution]).rule).toBeUndefined();
  });
});

describe('classification and candidate safety', () => {
  it('does not call an ordinary retained simp goal an error', () => {
    const s = { ...base, facts: { tacticKind: 'simp', diagnosticKind: 'normal_goal' } };
    expect(classify(s)).toBeUndefined();
    expect(classify({ ...s, diagnostic: { ...s.diagnostic, severity: 2 }, facts: { tacticKind: 'simp', diagnosticKind: 'unsolved_goals' } })).toBeUndefined();
    expect(classify({ ...s, facts: { tacticKind: 'simp', diagnosticKind: 'unsolved_goals', hasDiagnostic: false } })).toBeUndefined();
  });

  it('does not classify every failure nested in induction as a weak hypothesis', () => {
    const s: AnalysisSnapshot = {
      ...base, inductionRange: base.diagnostic.range,
      facts: { tacticKind: 'rw', rwTerm: 'h', diagnosticKind: 'rw_pattern_not_found', usesInductionHypothesis: false },
    };
    expect(classify(s)?.family).toBe('rw_failure');
    s.facts.usesInductionHypothesis = true;
    expect(classify(s)?.family).toBe('induction_weak_hypothesis');
  });

  it('tries induction repairs for an associated failing branch introduction or reflexivity step', () => {
    for (const tacticKind of ['intro', 'rfl']) {
      const s: AnalysisSnapshot = { ...base, inductionRange: base.diagnostic.range, facts: {
        tacticKind, diagnosticKind: 'unknown', hasDiagnostic: true, diagnosticAssociated: true, tacticSucceeded: false,
      } };
      expect(classify(s)?.family).toBe('induction_weak_hypothesis');
      s.facts.diagnosticAssociated = false;
      expect(classify(s)).toBeUndefined();
      s.facts.diagnosticAssociated = true; s.facts.tacticSucceeded = true;
      expect(classify(s)).toBeUndefined();
    }
  });

  it('preserves a hypothesis rewrite location and rejects multiple locations', () => {
    const s: AnalysisSnapshot = { ...base, facts: {
      tacticKind: 'rw', rwTerm: 'h', diagnosticKind: 'rw_pattern_not_found',
      rwLocation: 'hypothesis', rwHypothesis: 'hx', goalHead: 'Eq', goalOperation: 'add',
    } };
    const signature = classify(s)!;
    expect(generateCandidates(s, signature).every(c => c.code.endsWith(' at hx'))).toBe(true);
    s.facts.rwLocation = 'multiple';
    expect(generateCandidates(s, signature)).toEqual([]);
  });

  it('changes only Lean supplied induction syntax and generates no guessed terms', () => {
    const s: AnalysisSnapshot = { ...base, facts: {
      tacticKind: 'induction', diagnosticKind: 'unsolved_goals', inductionVariable: 'n',
      generalizationCandidates: ['m'], inductionVariableType: 'Nat',
    }, inductionRange: base.diagnostic.range, inductionText: 'induction n with\n  | zero => rfl' };
    const candidates = generateCandidates(s, classify(s)!);
    expect(candidates.find(c => c.id === 'induction_generalize_one')?.replacement?.text).toBe('induction n generalizing m with\n  | zero => rfl');
    s.facts.inductionVariable = 'unrelated';
    expect(generateCandidates(s, classify(s)!)).toEqual([]);
    const unstructured = { ...base, facts: { tacticKind: 'exact', diagnosticKind: 'type_mismatch' } };
    expect(generateCandidates(unstructured, classify(unstructured)!)).toEqual([]);
  });

  it('retains supplied simplification arguments and hypothesis locations within the experiment budget', () => {
    const s: AnalysisSnapshot = { ...base, facts: { tacticKind: 'simp', diagnosticKind: 'simp_no_progress',
      simpArguments: ['originalLemma'], simpOnly: true, simpCanReplay: true, simpLocation: 'goal',
      goalOperation: 'mul', goalDefinition: 'Wrapped' } };
    const all = generateCandidates(s, classify(s)!);
    expect(all.length).toBeLessThanOrEqual(8);
    expect(all.find(c => c.id === 'simp_default')?.code).toBe('simp [originalLemma]');
    expect(all.find(c => c.id === 'simp_context')?.code).toBe('simp [originalLemma, *]');
    s.facts.simpLocation = 'hypothesis'; s.facts.simpHypothesis = 'hx';
    const located = generateCandidates(s, classify(s)!);
    expect(located.every(c => c.code.endsWith(' at hx'))).toBe(true);
    expect(located.some(c => ['simp_intro', 'simp_constructor', 'simp_arithmetic'].includes(c.id))).toBe(false);
    s.facts.simpCanReplay = false;
    expect(generateCandidates(s, classify(s)!)).toEqual([]);
  });

  it('preserves direction and selected occurrences and never replays unsupported rewrite syntax', () => {
    const s: AnalysisSnapshot = { ...base, facts: { tacticKind: 'nth_rw', diagnosticKind: 'rw_failure',
      rwTerm: 'h', rwReverse: true, rwOccurrences: ['2'], rwCanReplay: true,
      rwLocation: 'hypothesis', rwHypothesis: 'hx' } };
    const candidates = generateCandidates(s, classify(s)!);
    expect(candidates.find(c => c.id === 'rw_reverse')?.code).toBe('nth_rw 2 [(h)] at hx');
    expect(candidates.find(c => c.id === 'rw_occurrence_first')?.code).toBe('nth_rw 1 [← (h)] at hx');
    s.facts.rwCanReplay = false;
    expect(generateCandidates(s, classify(s)!)).toEqual([]);
  });

  it('uses verified heads for parameter relaxation and schedules structural transforms within the budget', () => {
    const s: AnalysisSnapshot = { ...base, facts: { tacticKind: 'rw', diagnosticKind: 'rw_failure',
      rwTerm: 'mul_comm a b', rwHeadName: 'mul_comm', rwHasExplicitArgs: true, rwReverse: true,
      rwLocation: 'goal', goalHead: 'Eq', goalOperation: 'mul', goalOperations: ['add', 'mul', 'sub', 'pow'], goalDefinition: 'Wrapper' } };
    const candidates = generateCandidates(s, classify(s)!);
    expect(candidates.length).toBeLessThanOrEqual(8);
    expect(candidates.find(c => c.id === 'rw_relax_arguments')?.code).toBe('rw [← mul_comm]');
    expect(candidates.find(c => c.id === 'rw_distribute')?.code).toContain('rw [← (mul_comm a b)]');
    expect(candidates.find(c => c.id === 'rw_expand_notation')?.code).toContain('fail_if_success');
    delete s.facts.rwHeadName;
    expect(generateCandidates(s, classify(s)!).some(c => c.id === 'rw_relax_arguments')).toBe(false);
  });

  it('does not infer an algebraic failure or a missing commutativity assumption without Lean evidence', () => {
    for (const tacticKind of ['rfl', 'ring', 'norm_num']) {
      const s: AnalysisSnapshot = { ...base, facts: { tacticKind, hasDiagnostic: true, diagnosticAssociated: true, tacticSucceeded: false, goalOperations: ['mul'] } };
      expect(classify(s)?.family).toBe('algebra_failure');
      expect(generateCandidates(s, classify(s)!).length).toBeLessThanOrEqual(8);
      expect(diagnose(s, classify(s)!, [], rules).rule).toBeUndefined();
      s.facts.diagnosticAssociated = false;
      expect(classify(s)).toBeUndefined();
      s.facts.diagnosticAssociated = true; s.facts.goalOperations = [];
      expect(classify(s)).toBeUndefined();
    }
  });
});
