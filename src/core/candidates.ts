import type { AnalysisSnapshot, Candidate, ErrorSignature } from './types';

function fact(snapshot: AnalysisSnapshot, name: string): string | undefined {
  const value = snapshot.facts[name];
  return typeof value === 'string' && value.trim() ? value : undefined;
}
function names(snapshot: AnalysisSnapshot, name: string): string[] {
  const value = snapshot.facts[name];
  return Array.isArray(value) ? value.filter(v => /^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(v)) : [];
}

function guardedRewrite(transform: string, rewrite: string): string {
  // A preliminary transformation that already closes the goal must not be
  // counted as evidence that the student's original rewrite became usable.
  // fail_if_success itself does not roll back the state of a failing tactic.
  // The explicit failing alternative makes first restore the original state.
  return `(fail_if_success (first | (solve | (${transform})) | fail))\n(${transform})\n${rewrite}`;
}

function associativityCandidate(operation: string, direction: 'left' | 'right', term: string): string {
  const lemma = `${direction === 'left' ? '← ' : ''}${operation}_assoc`;
  const transforms = [
    `conv => lhs; rw [${lemma}]`,
    `conv => lhs; arg 1; rw [${lemma}]`,
    `conv => lhs; arg 2; rw [${lemma}]`,
  ];
  return `first\n${transforms.map(t => `| (${guardedRewrite(t, `rw [${term}]`).replace(/\n/g, '; ')})`).join('\n')}`;
}

// The pattern is a specific Lean local variable that does not occur at the
// selected location. Probe only positional applications to known local names.
function argumentRepairs(snapshot: AnalysisSnapshot, term: string, reverse: string, location: string): Candidate[] {
  const pattern = fact(snapshot, 'rwPatternLocal');
  const targets = names(snapshot, 'rwTargetLocals');
  if (!pattern || !targets.length || targets.includes(pattern)) return [];
  const [head, ...args] = term.trim().split(/\s+/);
  const locals = names(snapshot, 'hypothesisNames');
  if (!/^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(head) || args.length > 8 || !args.every(arg => locals.includes(arg))) return [];
  const index = args.indexOf(pattern);
  if (index === -1 || index !== args.lastIndexOf(pattern)) return [];
  const rewrite = (id: string, changed: string[]): Candidate => ({
    id, code: `rw [${reverse}(${[head, ...changed].join(' ')})]${location}`,
  });
  const swaps = args.length === 2 && targets.includes(args[1 - index])
    ? [rewrite('rw_swap_arguments', [...args].reverse())] : [];
  return [...swaps, ...targets.slice(0, 2).map((target, i) => {
    const changed = [...args];
    changed[index] = target;
    return rewrite(`rw_replace_argument_${i + 1}`, changed);
  })];
}

/** Fixed, bounded templates; source terms come from Lean syntax, not an LLM. */
export function generateCandidates(snapshot: AnalysisSnapshot, signature: ErrorSignature, budget = 8): Candidate[] {
  const candidates: Candidate[] = [];
  const add = (id: string, code: string): void => { candidates.push({ id, code }); };
  const rwTerm = fact(snapshot, 'rwTerm');
  const term = fact(snapshot, 'subjectTerm');
  if (signature.family === 'rw_failure' && rwTerm) {
    // Explain a verified bad input before looking for unrelated ways to close the goal.
    if (snapshot.facts.rwInputKind === 'non_rewrite') return [];
    if (snapshot.facts.rwCanReplay === false) return [];
    if (snapshot.facts.rwLocation === 'multiple') return [];
    const hypothesis = fact(snapshot, 'rwHypothesis');
    const atHypothesis = snapshot.facts.rwLocation === 'hypothesis';
    if (atHypothesis && (!hypothesis || !/^[\p{L}_][\p{L}\p{N}_']*$/u.test(hypothesis))) return [];
    const location = atHypothesis ? ` at ${hypothesis}` : '';
    const reverse = snapshot.facts.rwReverse === true ? '' : '← ';
    const originalDirection = snapshot.facts.rwReverse === true ? '← ' : '';
    const originalTerm = `${originalDirection}(${rwTerm})`;
    const occurrences = snapshot.facts.rwOccurrences;
    if (signature.tactic === 'nth_rw') {
      if (!Array.isArray(occurrences) || !occurrences.length || !occurrences.every(n => /^[1-9]\d*$/.test(n))) return [];
      const indices = occurrences.join(' ');
      add('rw_reverse', `nth_rw ${indices} [${reverse}(${rwTerm})]${location}`);
      if (occurrences.length !== 1 || occurrences[0] !== '1') add('rw_occurrence_first', `nth_rw 1 [${originalTerm}]${location}`);
      return candidates.slice(0, budget);
    }
    const equalityTarget = !atHypothesis && signature.goal_head === 'Eq';
    if (snapshot.facts.rwHasExplicitArgs === true && signature.error_kind === 'rw_pattern_not_found') {
      candidates.push(...argumentRepairs(snapshot, rwTerm, originalDirection, location));
    }
    add('rw_reverse', equalityTarget
      ? `conv => lhs; rw [${reverse}(${rwTerm})]`
      : `rw [${reverse}(${rwTerm})]${location}`);
    add('rw_simp_only', `simp only [${originalTerm}]${location}`);
    if (!atHypothesis) add('rw_rfl', 'rfl');
    const head = fact(snapshot, 'rwHeadName');
    if (head && snapshot.facts.rwHasExplicitArgs === true && /^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(head)) {
      add('rw_relax_arguments', `rw [${snapshot.facts.rwReverse === true ? '← ' : ''}${head}]${location}`);
    }
    const siblings: Record<string, string> = {
      'Nat.zero_add': 'Nat.add_zero', 'Nat.add_zero': 'Nat.zero_add',
      'Nat.zero_mul': 'Nat.mul_zero', 'Nat.mul_zero': 'Nat.zero_mul',
      'Nat.one_mul': 'Nat.mul_one', 'Nat.mul_one': 'Nat.one_mul',
      zero_add: 'add_zero', add_zero: 'zero_add', zero_mul: 'mul_zero', mul_zero: 'zero_mul',
      one_mul: 'mul_one', mul_one: 'one_mul',
      neg_add_cancel: 'add_neg_cancel', add_neg_cancel: 'neg_add_cancel',
      inv_mul_cancel: 'mul_inv_cancel', mul_inv_cancel: 'inv_mul_cancel',
      mul_add: 'add_mul', add_mul: 'mul_add', mul_sub: 'sub_mul', sub_mul: 'mul_sub',
    };
    if (siblings[rwTerm]) add('rw_sibling', `rw [${snapshot.facts.rwReverse === true ? '← ' : ''}${siblings[rwTerm]}]${location}`);
    const operations = names(snapshot, 'goalOperations');
    if (operations.includes('mul') && (operations.includes('add') || operations.includes('sub'))) {
      add('rw_distribute', guardedRewrite(
        `simp only [mul_add, add_mul, mul_sub, sub_mul, Nat.mul_add, Nat.add_mul, Nat.mul_sub, Nat.sub_mul]${location}`,
        `rw [${originalTerm}]${location}`,
      ));
    }
    if (operations.some(op => ['pow', 'sub', 'neg'].includes(op))) {
      // This fixed normal form exposes course-level squares, subtraction and
      // negation without assuming multiplication is commutative.
      add('rw_expand_notation', guardedRewrite(`simp only [pow_two, sub_eq_add_neg, neg_mul, mul_neg, neg_neg]${location}`, `rw [${originalTerm}]${location}`));
    }
    const operation = fact(snapshot, 'goalOperation');
    if (!atHypothesis && (operation === 'add' || operation === 'mul')) {
      add('rw_commute', guardedRewrite(`conv => lhs; rw [${operation}_comm]`, `rw [${originalTerm}]`));
      add('rw_associate_right', associativityCandidate(operation, 'right', originalTerm));
      add('rw_associate_left', associativityCandidate(operation, 'left', originalTerm));
    }
    const definition = fact(snapshot, 'goalDefinition');
    if (!atHypothesis && definition && /^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(definition)) {
      add('rw_unfold', guardedRewrite(`unfold ${definition}`, `rw [${originalTerm}]`));
    }
    if (equalityTarget && signature.error_kind === 'rw_pattern_not_found') {
      candidates.splice(1 + candidates.findIndex(candidate => candidate.id === 'rw_reverse'), 0,
        { id: 'rw_reverse_rhs', code: `conv => rhs; rw [${reverse}(${rwTerm})]` });
    }
  }
  if (signature.family === 'algebra_failure') {
    add('algebra_simp', 'simp');
    add('algebra_numeric', 'norm_num');
    add('algebra_ring', 'first | ring | noncomm_ring');
    add('algebra_group', 'group');
    add('algebra_context', 'first\n| (solve | simp_all)\n| (simp_all; ring)\n| (simp_all; noncomm_ring)\n| (simp_all; group)');
  }
  if (signature.family === 'apply_exact_type_mismatch' && term) {
    if (signature.tactic === 'exact' && snapshot.facts.implicationKind === 'converse') return [];
    add('term_apply', `apply (${term})`);
    add('term_exact', `exact (${term})`);
    add('term_symmetry', `symm\nexact (${term})`);
    add('term_simplify', `simpa using (${term})`);
    add('term_cast', `exact_mod_cast (${term})`);
    add('term_weaken', `exact (${term}).le`);
  }
  if (signature.family === 'simp_unsolved_goals') {
    if (snapshot.facts.simpCanReplay === false || snapshot.facts.simpLocation === 'multiple') return [];
    const hypothesis = fact(snapshot, 'simpHypothesis');
    const atHypothesis = snapshot.facts.simpLocation === 'hypothesis';
    if (atHypothesis && (!hypothesis || !/^[\p{L}_][\p{L}\p{N}_']*$/u.test(hypothesis))) return [];
    const location = atHypothesis ? ` at ${hypothesis}` : '';
    const supplied = snapshot.facts.simpArguments;
    const args = Array.isArray(supplied) ? supplied : [];
    const simplify = (extra: string[], only = false): string => {
      const all = [...args, ...extra];
      return `simp${only ? ' only' : ''}${all.length ? ` [${all.join(', ')}]` : ''}${location}`;
    };
    add('simp_default', simplify([]));
    add('simp_context', simplify(['*']));
    const definition = fact(snapshot, 'goalDefinition');
    if (!atHypothesis && definition && /^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(definition)) {
      add('simp_unfold', simplify([definition], true));
    }
    const operation = fact(snapshot, 'goalOperation');
    if (operation === 'add' || operation === 'mul') {
      add('simp_algebra', simplify([`${operation}_assoc`, `${operation}_comm`, `${operation}_left_comm`], true));
    }
    // Intro/constructor and arithmetic on the goal cannot explain a failed
    // simplification in a different hypothesis.
    if (atHypothesis) return candidates.slice(0, budget);
    add('simp_arithmetic', 'omega');
    add('simp_decide', 'decide');
    add('simp_intro', 'intro');
    add('simp_constructor', 'constructor');
  }
  if (signature.family === 'induction_weak_hypothesis' && snapshot.inductionRange && snapshot.inductionText) {
    const variable = fact(snapshot, 'inductionVariable');
    const variables = names(snapshot, 'generalizationCandidates').filter(v => v !== variable);
    const alternative = fact(snapshot, 'alternativeInductionVariable');
    const original = snapshot.inductionText;
    // Only alter the header whose syntax/range was supplied by Lean. Do not
    // reconstruct a theorem or substitute names in branch bodies.
    const header = /^(induction'?\s+)([\p{L}_][\p{L}\p{N}_']*)/u.exec(original);
    const replace = (id: string, text: string): void => {
      candidates.push({ id, code: text, replacement: { range: snapshot.inductionRange!, text } });
    };
    if (header && variable === header[2] && !/\bgeneralizing\b/.test(original.slice(0, original.indexOf('\n') < 0 ? original.length : original.indexOf('\n')))) {
      if (variables[0]) replace('induction_generalize_one', original.replace(header[0], `${header[0]} generalizing ${variables[0]}`));
      if (variables.length > 1) replace('induction_generalize_all', original.replace(header[0], `${header[0]} generalizing ${variables.join(' ')}`));
      if (variables.length) {
        const indent = ' '.repeat(snapshot.inductionRange.start.character);
        replace('induction_revert', `revert ${variables.join(' ')}\n${indent}${original}`);
      }
      if (alternative && /^[\p{L}_][\p{L}\p{N}_']*$/u.test(alternative) && alternative !== variable) {
        replace('induction_change_variable', original.replace(header[0], `${header[1]}${alternative}`));
      }
      if (['Nat', 'ℕ'].includes(String(snapshot.facts.inductionVariableType)) && !/\busing\b/.test(original.slice(0, original.indexOf('\n') < 0 ? original.length : original.indexOf('\n')))) {
        replace('induction_two_step', original.replace(header[0], `${header[0]} using Nat.twoStepInduction`));
      }
    }
  }
  return candidates.slice(0, budget);
}
