import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareDemo } from '../scripts/demo.mjs';

describe('demo launch', () => {
  let folder: string;
  beforeEach(async () => { folder = await mkdtemp(path.join(tmpdir(), 'lean-coach-demo-')); });
  afterEach(async () => { await rm(folder, { recursive: true, force: true }); });
  it.each([false, true])('preserves solved attempts and reuses an untouched copy (everyday = %s)', async everyday => {
    const first = await prepareDemo(folder, everyday);
    const template = await readFile(first.file, 'utf8');
    expect(path.basename(first.file)).toBe(everyday ? '生活化练习.lean' : '演示.lean');
    const starter = everyday ? 'exact h' : 'rw [hRecorded] -- 演示起点';
    expect(template.split('\n')[first.line - 1].trim()).toBe(starter);
    const solved = 'import Mathlib\nexample : True := by trivial\n';
    await writeFile(first.file, solved);
    const second = await prepareDemo(folder, everyday);
    expect(second.copy).toBe(true);
    expect(path.basename(second.file)).toBe(everyday ? '生活化练习-演示.lean' : '演示-2.lean');
    expect(await readFile(second.file, 'utf8')).toBe(template);
    expect(await prepareDemo(folder, everyday)).toEqual(second);
    expect(await readdir(folder)).toHaveLength(2);
    await writeFile(second.file, solved);
    const third = await prepareDemo(folder, everyday);
    expect(third.file).not.toBe(second.file);
    expect(await readFile(first.file, 'utf8')).toBe(solved);
    expect(await readFile(second.file, 'utf8')).toBe(solved);
  });
  it('advances through all four default lessons while preserving edited proofs', async () => {
    const first = await prepareDemo(folder);
    let edited = await readFile(first.file, 'utf8');
    const tactics = ['rw [hRecorded]', 'exact Or.elim hRoute', 'rw [hBase] at hTotal', 'rw [List.map_cons]'];
    for (const tactic of tactics) {
      const next = await prepareDemo(folder);
      expect(next.file).toBe(first.file);
      const start = `  ${tactic} -- 演示起点`;
      expect(edited.split('\n')[next.line - 1]).toBe(start);
      edited = edited.replace(start, `${start}\n  skip`);
      await writeFile(first.file, edited);
    }
    expect((await prepareDemo(folder)).copy).toBe(true);
    expect(await readFile(first.file, 'utf8')).toBe(edited);
  });
  it('opens the next question in the classroom demo and preserves the completed lesson', async () => {
    const first = await prepareDemo(folder, 'board');
    expect(path.basename(first.file)).toBe('逻辑与代数.lean');
    const source = await readFile(first.file, 'utf8');
    const half = source.replace('  exact h','  exact h hp').replace('  exact h\n\n-- 3.', '  exact k\n\n-- 3.');
    await writeFile(first.file, half);
    const ring = await prepareDemo(folder, 'board');
    expect(half.split('\n')[ring.line-1].trim()).toBe('rw [add_mul]');
    const finished = half.replace('rw [add_mul]', 'rw [mul_add]').replace('rw [inv_mul_cancel]', 'rw [mul_inv_cancel]');
    await writeFile(first.file, finished);
    const copy = await prepareDemo(folder, 'board');
    expect(copy.copy).toBe(true);
    expect(await readFile(first.file, 'utf8')).toBe(finished);
    expect(await readFile(copy.file, 'utf8')).toBe(source);
    expect(await prepareDemo(folder, 'board')).toEqual(copy);
  });
  it('locates the next untouched everyday exercise even when the first has been fixed', async () => {
    const first = await prepareDemo(folder, true);
    const revised = (await readFile(first.file, 'utf8')).replace('import Mathlib.Data.Nat.Basic', 'import Mathlib')
      .replace('  exact h', '  exact h hp\n  -- exact h');
    await writeFile(first.file, revised);
    const next = await prepareDemo(folder, true);
    expect(next.file).toBe(first.file);
    expect(next.line).toBeGreaterThan(first.line);
    expect(revised.split('\n')[next.line - 1]).toBe('  exact h');
    expect(await readFile(first.file, 'utf8')).toBe(revised);
  });
  it('does not land on a matching line in a block comment or unrelated proof', async () => {
    const first = await prepareDemo(folder);
    const template = await readFile(first.file, 'utf8');
    await writeFile(first.file, `import Mathlib\n/-\n${template}\n-/\nexample : True := by\n  rw [hRecorded] -- 演示起点\n`);
    expect((await prepareDemo(folder)).copy).toBe(true);
  });
});
