import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ExperimentRunner } from '../src/lean/runner';
import { classify, diagnose, loadRules } from '../src/core/rules';
import { generateCandidates } from '../src/core/candidates';
import { composeHint } from '../src/core/hints';
import { extensionRoot, projectRoot, testSettings } from './config';
async function main(): Promise<void> {
  const cold: number[] = [], warm: number[] = [], endToEnd: number[] = [], candidateTimes: number[] = [];
  let experiments = 0, timeouts = 0;
  const rules = await loadRules(path.join(extensionRoot, 'rules'));
  for (let batch = 0; batch < 3; batch++) {
    const runner = new ExperimentRunner(projectRoot, extensionRoot, path.join(extensionRoot, '.cache'), testSettings);
    try {
      for (let i = 0; i < 10; i++) {
        const source = `import Mathlib\nexample (a${i} : Nat) : a${i} + 0 = a${i} := by\n  rw [Nat.zero_add]\n`;
        const start = Date.now();
        const snapshot = await runner.snapshot('file:///LeanCoachBenchmark.lean', source, i + 1, { line: 2, character: 3 });
        (i === 0 ? cold : warm).push(Date.now() - start);
        const sig = classify(snapshot)!; const evidence = [];
        for (const c of generateCandidates(snapshot, sig).slice(0, testSettings.maxCandidates)) {
          const e = await runner.experiment(snapshot, c); evidence.push(e); experiments++; candidateTimes.push(e.durationMs); if (e.status === 'timeout') timeouts++;
        }
        await composeHint(snapshot, diagnose(snapshot, sig, evidence, rules), 1, runner);
        endToEnd.push(Date.now() - start);
      }
    } finally { runner.dispose(); }
  }
  const stats = (xs: number[]) => { const ys = [...xs].sort((a, b) => a - b); return { n: ys.length, p50: ys[Math.ceil(ys.length * .5) - 1], p95: ys[Math.ceil(ys.length * .95) - 1], min: ys[0], max: ys.at(-1) }; };
  const result = { timestamp: new Date().toISOString(), platform: `${process.platform}/${process.arch}`, toolchain: '4.30.0', coldMs: stats(cold), warmSnapshotMs: stats(warm), candidateMs: stats(candidateTimes), endToEndMs: stats(endToEnd), experiments, timeouts, timeoutRate: experiments ? timeouts / experiments : null, note: '同一机器的简单 Mathlib 改写样例；cold指新服务启动，磁盘与辅助模块缓存已存在。不代表所有课程文件。' };
  await mkdir(path.join(extensionRoot, 'reports'), { recursive: true });
  await writeFile(path.join(extensionRoot, 'reports/benchmark.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
