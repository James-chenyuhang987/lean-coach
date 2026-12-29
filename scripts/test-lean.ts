import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { ExperimentRunner } from '../src/lean/runner';
import { positionAt } from '../src/lean/source';
import { classify, diagnose, loadRules } from '../src/core/rules';
import { generateCandidates } from '../src/core/candidates';
import { composeHint } from '../src/core/hints';
import { diagnosticHint } from '../src/core/diagnostic-hints';
import type { HintViewModel, Rule } from '../src/core/types';
import { extensionRoot, projectRoot, testSettings } from './config';

interface Fixture { id: string; source: string; needle: string; family: string; ruleId: string; polarity: string; expected: { matchRule: boolean } }

async function testDiagnosticCoverage(runner: ExperimentRunner, rules: Rule[]): Promise<void> {
  const source = await readFile(path.join(extensionRoot, 'tests/lean-edge-fixtures/diagnosis-coverage.lean'), 'utf8');
  const cases = [
    ['rw [← neg_add_cancel_left b a]', 'lean-experiment', 'b = c', 'rw_swap_arguments'],
    ['rw [h] -- right-hand side', 'lean-experiment', '右边', 'rw_reverse_rhs'],
    ['rw [eq] at h', 'lean-diagnostic', '假设'],
    ['exact hp -- wrong type', 'lean-diagnostic', '类型是「P」'],
    ['apply h', 'lean-diagnostic', '结论是「Q」'],
    ['exact Nat.add_zer n', 'lean-diagnostic', '找不到'],
    ['intro hp', 'lean-diagnostic', '还有目标'],
    ['rw [Nat.zero_add]', undefined, '零', 'rw.orientation_mismatch'],
    ['decide', 'lean-diagnostic', '为假'],
  ] as const;
  for (const [needle, origin, text, repair] of cases) {
    const offset = source.indexOf(needle);
    const snapshot = await runner.snapshot('file:///DiagnosticCoverage.lean', source, 1, positionAt(source, offset));
    assert.equal(snapshot.facts.hasDiagnostic, true, needle);
    if (needle === 'intro hp') {
      // Both the editor cursor and the inline diagnostic action must reach the same continuation.
      for (const state of [snapshot, await runner.snapshot(snapshot.uri, source, 1, snapshot.diagnostic.range.start)]) {
        assert.equal(state.facts.stateSelection, 'after-unsolved');
        assert.deepEqual(state.goals.map(g => g.type), ['P']);
        assert(state.goals[0].hypotheses.some(h => h.name === 'hp' && h.type === 'P'));
        const result = await runner.experiment(state, { id: 'trial', code: 'exact hp' });
        assert.equal(result.status, 'accepted', result.message);
        assert(result.closed && result.remainingGoals.length === 0);
      }
    } else if (needle === 'exact hp -- wrong type') {
      assert.equal(snapshot.facts.stateSelection, 'before');
      assert.equal(snapshot.goals[0].type, 'Q');
    }
    const signature = classify(snapshot);
    const evidence = [];
    for (const candidate of signature ? generateCandidates(snapshot, signature, testSettings.maxCandidates) : []) {
      evidence.push(await runner.experiment(snapshot, candidate));
    }
    const diagnosis = signature && diagnose(snapshot, signature, evidence, rules);
    assert.equal(diagnosis?.rule?.id ?? diagnosis?.verifiedRepair, repair, needle);
    const seenActions = new Set<string>();
    for (const layer of [1, 2, 3]) {
      const view: HintViewModel = diagnosis ? await composeHint(snapshot, diagnosis, layer, runner)
        : diagnosticHint(snapshot, snapshot.diagnostic.message, layer);
      assert.equal(view.status, 'hint', needle);
      assert.equal(view.guidanceSource, origin, needle);
      assert(view.question && view.nextStep && view.why && view.verification, needle);
      if (layer === 1) assert(JSON.stringify(view).includes(text), `${needle}: ${view.nextStep}`);
      seenActions.add(view.nextStep);
    }
    assert.equal(seenActions.size, 3, needle);
  }
  const healthy = await runner.snapshot('file:///DiagnosticCoverage.lean', source, 1, positionAt(source, source.indexOf('skip')));
  assert.equal(healthy.facts.hasErrorsInDeclaration, false, 'An intermediate goal in a complete proof is healthy.');
  for (const [needle, goals] of [['constructor', ['P', 'Q']], ['apply h -- one remaining premise', ['P']]] as const) {
    const snapshot = await runner.snapshot(healthy.uri, source, 1, positionAt(source, source.indexOf(needle)));
    assert.equal(snapshot.facts.stateSelection, 'after-unsolved', needle);
    assert.deepEqual(snapshot.goals.map(goal => goal.type), goals);
    const attempt = await runner.experiment(snapshot, { id: 'trial', code: 'exact hp' });
    assert.equal(attempt.status, 'accepted', attempt.message);
    assert.equal(attempt.closed, true);
    assert.deepEqual(attempt.remainingGoals.map(goal => goal.type), goals.slice(1));
  }
  console.log('PASS proof continuations: intro, constructor with two goals, and apply with a remaining premise');
  console.log('PASS diagnostic coverage: nine actual Lean errors receive three layers, valid proof stays healthy');
}

async function testAnalogyBoundaries(runner: ExperimentRunner, rules: Rule[]): Promise<void> {
  const source = `import Mathlib
example (A B : Type) (f : A → B) (a : A) : B := by
  exact f
example (P Q : Prop) : P → Q := by
  simp only
example {R : Type*} [Ring R] (a : R) : a * (a + a) = a * a + a * a := by
  rw [add_mul]
example (x y z w : Nat) : x + y + z + w = x + y + w + z := by
  rw [← Nat.add_assoc]
`;
  for (const [needle, fact] of [['exact f','implicationKind'],['simp only','forallNat'],
    ['rw [add_mul]','factorSide'],['rw [← Nat.add_assoc]','addGrouping']]) {
    const snapshot = await runner.snapshot('file:///TeachingLimits.lean',source,1,positionAt(source,source.indexOf(needle)));
    assert.equal(snapshot.facts.hasDiagnostic, true, needle);
    assert.equal(snapshot.facts[fact], undefined, needle);
    const signature = classify(snapshot);
    assert(signature, needle);
    const evidence = await Promise.all(generateCandidates(snapshot,signature).map(c => runner.experiment(snapshot,c)));
    const view = await composeHint(snapshot,diagnose(snapshot,signature,evidence,rules),1,runner);
    assert.equal(view.everyday,undefined,needle);
    assert.equal(view.board,undefined,needle);
    assert(view.nextStep,needle);
  }
  console.log('PASS teaching boundaries: data function, implication, repeated factor, four addends');
}

async function main(): Promise<void> {
  const fixtures: Fixture[] = JSON.parse(await readFile(path.join(extensionRoot, 'tests/fixtures/manifest.json'), 'utf8'));
  const rules = await loadRules(path.join(extensionRoot, 'rules'));
  const runner = new ExperimentRunner(projectRoot, extensionRoot, path.join(extensionRoot, '.cache'), testSettings);
  const rows: unknown[] = []; let failures = 0;
  const filter = process.env.LEAN_COACH_TEST_FILTER;
  try {
    for (const fixture of fixtures.filter(f => !filter || f.id.includes(filter))) {
      const start = Date.now();
      try {
        const file = path.join(extensionRoot, fixture.source);
        const source = await readFile(file, 'utf8');
        const offset = source.indexOf(fixture.needle);
        assert(offset >= 0, `needle not found: ${fixture.needle}`);
        const snapshot = await runner.snapshot('file:///LeanCoachFixtures.lean', source, 1, positionAt(source, offset));
        const signature = classify(snapshot);
        const evidence = signature ? await Promise.all(generateCandidates(snapshot, signature).slice(0, testSettings.maxCandidates).map(c => runner.experiment(snapshot, c))) : [];
        const diagnosis = signature ? diagnose(snapshot, signature, evidence, rules) : undefined;
        const matched = diagnosis?.rule?.id;
        if (fixture.expected.matchRule) {
          assert.equal(signature?.family, fixture.family, JSON.stringify(snapshot.facts));
          assert.equal(matched, fixture.ruleId, JSON.stringify({ facts: snapshot.facts, evidence }, null, 2));
          const boardCases = ['rw.distributive_side','algebra.ring_identity','algebra.group_identity','induction.generalize_parameter'];
          if (boardCases.includes(fixture.ruleId) || snapshot.facts.targetIdentity === 'inv') {
            const view = await composeHint(snapshot, diagnosis!, 1, runner);
            assert.equal(view.everyday, undefined, fixture.id);
            assert(view.board, fixture.id);
            if (fixture.ruleId === 'rw.distributive_side') {
              const left = ['add_mul', 'sub_mul'].includes(String(snapshot.facts.rwTerm));
              assert.equal(view.board.check.right, left ? '都在左边' : '都在右边', fixture.id);
            }
          }
          if (fixture.family === 'rw_failure') {
            for (const layer of [1, 2, 3]) {
              const view = await composeHint(snapshot, diagnosis!, layer, runner);
              assert.equal(view.status, 'hint');
              assert(!JSON.stringify(view).includes('rw [Nat.add_zero]'));
            }
          }
        } else assert.notEqual(matched, fixture.ruleId, JSON.stringify(evidence));
        rows.push({ id: fixture.id, passed: true, matched, durationMs: Date.now() - start });
        console.log(`PASS ${fixture.id} (${Date.now() - start} ms)`);
      } catch (error) {
        failures++; rows.push({ id: fixture.id, passed: false, error: String(error), durationMs: Date.now() - start });
        console.error(`FAIL ${fixture.id}: ${String(error)}`);
      }
    }
    if (!filter) {
      const source = await readFile(path.join(extensionRoot, 'tests/fixtures/normal_simp_continuation.lean'), 'utf8');
      const snapshot = await runner.snapshot('file:///LeanCoachFixtures.lean', source, 1, positionAt(source, source.indexOf('simp only')));
      assert.equal(classify(snapshot), undefined, 'Normal simp followed by a proof must not be diagnosed as failure');
      assert.equal(snapshot.facts.declarationComplete, true);
      rows.push({ id: 'normal_simp_continuation', passed: true });
      console.log('PASS normal_simp_continuation');
      await testDiagnosticCoverage(runner, rules);
      rows.push({ id: 'diagnostic_coverage', passed: true });
      await testAnalogyBoundaries(runner, rules);
      rows.push({ id: 'teaching_limits', passed: true });
    }
  } finally { runner.dispose(); }
  await mkdir(path.join(extensionRoot, '.cache'), { recursive: true });
  await writeFile(path.join(extensionRoot, '.cache/lean-test-results.json'), JSON.stringify(rows, null, 2));
  assert.equal(failures, 0, `${failures} Lean integration fixtures failed`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
