import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { AnalysisSnapshot, Diagnosis, ErrorFamily, ErrorSignature, ExperimentResult, Rule, VerifiedRepair } from './types';

const families: ErrorFamily[] = ['rw_failure', 'apply_exact_type_mismatch', 'simp_unsolved_goals', 'induction_weak_hypothesis', 'algebra_failure'];

/** A family selects bounded experiments. It is not itself a diagnosis. */
export function classify(snapshot: AnalysisSnapshot): ErrorSignature | undefined {
  const f = snapshot.facts;
  if (f.hasDiagnostic === false) return;
  const kind = typeof f.tacticKind === 'string' ? f.tacticKind : '';
  const diagnostic = typeof f.diagnosticKind === 'string' ? f.diagnosticKind : '';
  if (snapshot.diagnostic.severity !== undefined && snapshot.diagnostic.severity !== 1) return;
  let family: ErrorFamily | undefined;
  const structuralBranchFailure = ['intro', 'rfl'].includes(kind)
    && f.hasDiagnostic === true && f.diagnosticAssociated === true && f.tacticSucceeded === false;
  if (snapshot.inductionRange && (kind === 'induction' || f.usesInductionHypothesis === true
    || f.inductionFailure === true || structuralBranchFailure)) {
    family = 'induction_weak_hypothesis';
  } else if (['rw', 'erw', 'nth_rw'].includes(kind) && ['rw_failure', 'rw_pattern_not_found', 'rewrite_failure'].includes(diagnostic)) {
    family = 'rw_failure';
  } else if (['apply', 'exact'].includes(kind) && ['type_mismatch', 'application_type_mismatch', 'apply_failure'].includes(diagnostic)) {
    family = 'apply_exact_type_mismatch';
  } else if (['simp', 'simp_all', 'simpa'].includes(kind) && ['unsolved_goals', 'simp_no_progress'].includes(diagnostic)) {
    // The caller must associate a genuine Lean error with this tactic. A retained
    // goal in an otherwise valid proof is not an error and must not call us.
    family = 'simp_unsolved_goals';
  } else if (['ring', 'norm_num', 'rfl'].includes(kind) && f.hasDiagnostic === true && f.diagnosticAssociated === true
    && (kind !== 'rfl' || f.tacticSucceeded === false)
    && Array.isArray(f.goalOperations) && f.goalOperations.some(op => ['add', 'mul', 'sub', 'pow', 'neg', 'inv'].includes(op))) {
    family = 'algebra_failure';
  }
  if (!family) return;
  const value = {
    family, error_kind: diagnostic, tactic: kind,
    goal_head: typeof f.goalHead === 'string' ? f.goalHead : '',
    lemma_pattern_head: typeof f.lemmaPatternHead === 'string' ? f.lemmaPatternHead : '',
    flags: {
      implicit: snapshot.lemmas.some(l => l.binders.some(b => b.kind === 'implicit')),
      instance: snapshot.lemmas.some(l => l.binders.some(b => b.kind === 'instance')),
      coercion: f.hasCoercion === true,
    },
  };
  return { id: `sig_${createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 20)}`, ...value };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateRule(value: unknown, file: string): Rule {
  if (!isRecord(value) || typeof value.id !== 'string' || !families.includes(value.family as ErrorFamily)
    || typeof value.diagnosis !== 'string' || !isRecord(value.trigger) || !isRecord(value.hints)
    || !['L1', 'L2', 'L3'].every(k => typeof (value.hints as Record<string, unknown>)[k] === 'string')
    || !isRecord(value.tests) || typeof value.tests.positive !== 'string' || typeof value.tests.negative !== 'string'
    || !Array.isArray(value.evidence_required) || value.evidence_required.length === 0) {
    throw new Error(`Invalid rule schema: ${file}`);
  }
  if (value.next_steps !== undefined && (!isRecord(value.next_steps)
    || !['L1', 'L2', 'L3'].every(k => typeof (value.next_steps as Record<string, unknown>)[k] === 'string'
      && String((value.next_steps as Record<string, unknown>)[k]).trim().length > 0))) {
    throw new Error(`Invalid next steps: ${file}`);
  }
  for (const condition of value.evidence_required) {
    if (!isRecord(condition) || typeof condition.candidate !== 'string'
      || !Object.keys(condition).some(k => k !== 'candidate')
      || Object.keys(condition).some(k => !['candidate', 'status', 'changed', 'closed', 'declarationPassed'].includes(k))
      || (condition.status !== undefined && !['accepted', 'rejected', 'timeout', 'error'].includes(String(condition.status)))
      || ['changed', 'closed', 'declarationPassed'].some(k => condition[k] !== undefined && typeof condition[k] !== 'boolean')) {
      throw new Error(`Invalid evidence condition: ${file}`);
    }
  }
  if (!value.evidence_required.some(condition => isRecord(condition) && condition.status === 'accepted'
    && (condition.changed === true || condition.closed === true || condition.declarationPassed === true))) {
    throw new Error(`Rule lacks affirmative Lean evidence: ${file}`);
  }
  for (const val of Object.values(value.trigger)) {
    if (typeof val !== 'string' && typeof val !== 'boolean') throw new Error(`Invalid trigger: ${file}`);
  }
  return value as unknown as Rule;
}

export async function loadRules(directory: string): Promise<Rule[]> {
  const files = (await readdir(directory)).filter(f => /\.ya?ml$/.test(f)).sort();
  const rules: Rule[] = [];
  const ids = new Set<string>();
  for (const file of files) {
    const contents: unknown = parse(await readFile(join(directory, file), 'utf8'));
    for (const raw of Array.isArray(contents) ? contents : [contents]) {
      const rule = validateRule(raw, file);
      if (ids.has(rule.id)) throw new Error(`Duplicate rule id: ${rule.id}`);
      ids.add(rule.id);
      rules.push(rule);
    }
  }
  return rules;
}

export function diagnose(snapshot: AnalysisSnapshot, signature: ErrorSignature, evidence: ExperimentResult[], rules: Rule[]): Diagnosis {
  if (signature.family === 'apply_exact_type_mismatch' && signature.tactic === 'exact'
    && snapshot.facts.implicationKind === 'converse' && snapshot.facts.matchStatus === 'mismatch') {
    return { signature, facts: { ...snapshot.facts }, evidence: [], inputIssue: 'implication_converse' };
  }
  if (signature.family === 'rw_failure' && snapshot.facts.rwInputKind === 'non_rewrite'
    && typeof snapshot.facts.rwInputType === 'string' && snapshot.facts.rwInputType.trim()) {
    // This is a fact about Lean's actual input type, not an experimentally verified repair.
    return { signature, evidence: [], facts: { ...snapshot.facts }, inputIssue: 'rewrite_non_equality' };
  }
  // Normalize verified expression heads, never the pretty-printed text. Lean's
  // whnf may expose Nat.le where elaboration originally produced LE.le.
  const relation = (head: unknown): string | undefined => {
    if (typeof head !== 'string') return;
    if (['LT.lt', 'Nat.lt', 'Int.lt'].includes(head)) return 'strict_order';
    if (['LE.le', 'Nat.le', 'Int.le'].includes(head)) return 'nonstrict_order';
  };
  const facts: Diagnosis['facts'] = { ...snapshot.facts };
  facts.rwIdentityVerified = ['zero', 'one', 'neg', 'inv'].includes(String(facts.rwIdentityFamily));
  facts.rwDistributiveVerified = ['add', 'sub'].includes(String(facts.rwDistributiveFamily));
  const sourceRelation = relation(facts.subjectTypeHead);
  const goalRelation = relation(signature.goal_head);
  delete facts.subjectRelation;
  delete facts.goalRelation;
  if (sourceRelation) facts.subjectRelation = sourceRelation;
  if (goalRelation) facts.goalRelation = goalRelation;
  const matches = rules.filter(rule => rule.family === signature.family
    && Object.entries(rule.trigger).every(([key, expected]) => {
      const actual = key.startsWith('facts.') ? facts[key.slice(6)] : (signature as unknown as Record<string, unknown>)[key];
      return actual === expected;
    })
    && rule.evidence_required.every(required => {
      const experiments = evidence.filter(e => e.candidate === required.candidate);
      // Duplicate outcomes or timeouts are never affirmative evidence.
      if (experiments.length !== 1) return false;
      if (experiments[0].status === 'timeout' || experiments[0].status === 'error') return false;
      const actual = experiments[0] as unknown as Record<string, unknown>;
      return Object.entries(required).every(([key, expected]) => key === 'candidate' || actual[key] === expected);
    }));
  // Rule order is explicit priority in the bundled YAML. Each matching rule is
  // a verified repair direction, not a claim that all alternatives are false.
  const matched = matches[0];
  let verifiedRepair: VerifiedRepair | undefined;
  if (!matched && signature.family === 'rw_failure' && signature.error_kind === 'rw_pattern_not_found') {
    const progressed = (id: string) => {
      const runs = evidence.filter(e => e.candidate === id);
      return runs.length === 1 && runs[0].status === 'accepted' && runs[0].changed
        && (runs[0].closed || runs[0].remainingGoals.length > 0);
    };
    if (progressed('rw_swap_arguments')) verifiedRepair = 'rw_swap_arguments';
    else if (progressed('rw_replace_argument_1') || progressed('rw_replace_argument_2')) verifiedRepair = 'rw_replace_argument';
    else if (progressed('rw_reverse_rhs')) verifiedRepair = 'rw_reverse_rhs';
  }
  const coarseId = signature.coarse_id ?? signature.id;
  const repair = matched?.id ?? verifiedRepair;
  const refinedSignature: ErrorSignature = repair ? {
    ...signature, coarse_id: coarseId,
    id: `sig_${createHash('sha256').update(JSON.stringify({ coarse: coarseId, rule: repair })).digest('hex').slice(0, 20)}`,
  } : signature;
  return {
    signature: refinedSignature, evidence, facts, rule: matched, verifiedRepair,
    reason: repair ? undefined : '尚无满足全部证据条件的规则。',
  };
}
