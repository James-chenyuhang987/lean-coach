import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { extensionRoot, projectRoot } from './config';
import type { ErrorFamily } from '../src/core/types';

interface Seed {
  id: string; family: ErrorFamily; ruleId: string; correct: string;
  before: string; after: string; needle: string; mutation: string;
}

const seeds: Seed[] = [
  {
    id: 'rewrite_operand', family: 'rw_failure', ruleId: 'rw.orientation_mismatch',
    correct: 'example (a : Nat) : a + 0 = a := by\n  rw [Nat.add_zero]\n',
    before: 'rw [Nat.add_zero]', after: 'rw [Nat.zero_add]', needle: 'rw [Nat.zero_add]',
    mutation: '将零元在右侧的等式替换成零元在左侧的等式。',
  },
  {
    id: 'strict_relation', family: 'apply_exact_type_mismatch', ruleId: 'term.strict_to_nonstrict',
    correct: 'example (a b : Nat) (h : a < b) : a ≤ b := by\n  exact h.le\n',
    before: 'exact h.le', after: 'exact h', needle: 'exact h',
    mutation: '删除从严格不等式到非严格不等式的转换。',
  },
  {
    id: 'arithmetic_after_simplification', family: 'simp_unsolved_goals', ruleId: 'simp.linear_arithmetic',
    correct: 'example (n m : Nat) (h : n + 3 ≤ m) : n + 1 ≤ m := by\n  omega\n',
    before: 'omega', after: 'simp only', needle: 'simp only',
    mutation: '将完成线性算术的步骤替换成不含算术推理的简化。',
  },
  {
    id: 'fixed_accumulator', family: 'induction_weak_hypothesis', ruleId: 'induction.generalize_parameter',
    correct: 'def acc : Nat → Nat → Nat\n  | 0, m => m\n  | n+1, m => acc n (m+1)\n\n'
      + 'example (n m : Nat) : acc n m = n + m := by\n  induction n generalizing m with\n'
      + '  | zero => simp [acc]\n  | succ n ih =>\n    rw [acc, ih]\n    omega\n',
    before: 'induction n generalizing m with', after: 'induction n with', needle: 'rw [acc, ih]',
    mutation: '删除归纳前对累加参数的泛化，保留原分支证明。',
  },
];

async function compile(source: string): Promise<{ code: number; output: string; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const child = spawn('lake', ['env', 'lean', '--stdin'], { cwd: projectRoot, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); }, 60_000);
    const append = (data: Buffer): void => { output = (output + data.toString()).slice(-100_000); };
    child.stdout.on('data', append); child.stderr.on('data', append);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      if (timedOut) reject(new Error('Lean validation timed out after 60 seconds.'));
      else resolve({ code: code ?? -1, output, durationMs: Date.now() - start });
    });
    child.stdin.on('error', () => { /* Process errors are reported by close/error. */ });
    child.stdin.end(source);
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let requested: string | undefined;
  if (args.length) {
    assert(args.length === 2 && args[0] === '--out', 'Usage: tsx scripts/generate-samples.ts [--out DIRECTORY]');
    requested = path.resolve(args[1]);
  }
  const verified: Array<{ seed: Seed; correct: string; broken: string; correctMs: number; brokenMs: number }> = [];
  for (const seed of seeds) {
    const correct = `import Mathlib\n\n${seed.correct}`;
    assert.equal(correct.split(seed.before).length, 2, `Mutation must identify exactly one location: ${seed.id}`);
    assert(!/\b(sorry|admit|axiom)\b/.test(correct), `Seed contains an unchecked proof: ${seed.id}`);
    const broken = correct.replace(seed.before, seed.after);
    const baseline = await compile(correct);
    assert.equal(baseline.code, 0, `Correct seed failed: ${seed.id}\n${baseline.output}`);
    const mutated = await compile(broken);
    assert.notEqual(mutated.code, 0, `Mutation unexpectedly compiled: ${seed.id}`);
    const offset = broken.indexOf(seed.needle);
    assert(offset >= 0, `Missing failure anchor: ${seed.id}`);
    const line = broken.slice(0, offset).split('\n').length;
    assert(mutated.output.includes(`<stdin>:${line}:`), `Mutation failed away from its expected anchor: ${seed.id}\n${mutated.output}`);
    verified.push({ seed, correct, broken, correctMs: baseline.durationMs, brokenMs: mutated.durationMs });
    console.log(`VERIFIED ${seed.id}: correct proof accepted; mutation rejected at line ${line}`);
  }
  await mkdir(path.join(extensionRoot, '.cache'), { recursive: true });
  const output = requested ?? await mkdtemp(path.join(extensionRoot, '.cache/synthetic-'));
  await mkdir(output, { recursive: true });
  const manifest = [];
  for (const { seed, correct, broken, correctMs, brokenMs } of verified) {
    const original = path.join(output, `${seed.id}.correct.lean`);
    const source = path.join(output, `${seed.id}.positive.lean`);
    // Explicit output directories must not silently overwrite prior artifacts.
    await writeFile(original, correct, { flag: 'wx' });
    await writeFile(source, broken, { flag: 'wx' });
    manifest.push({
      id: `generated.${seed.id}`, source: path.relative(extensionRoot, source),
      original: path.relative(extensionRoot, original), needle: seed.needle,
      family: seed.family, ruleId: seed.ruleId, polarity: 'positive', expected: { matchRule: true },
      provenance: 'synthetic', mutation: seed.mutation,
      sourceSha256: createHash('sha256').update(broken).digest('hex'),
      validation: { correctPassed: true, mutationRejected: true, correctMs, brokenMs },
    });
  }
  await writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  console.log(`Generated ${manifest.length} verified synthetic failures: ${output}`);
  console.log('These samples validate engineering behavior; they do not measure real student error frequency or diagnostic accuracy.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
