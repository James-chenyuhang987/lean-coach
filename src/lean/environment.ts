import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { hash } from './source';
const execFileAsync = promisify(execFile);
const compilations = new Map<string, Promise<void>>();

export async function findProject(file: string): Promise<string | undefined> {
  let dir = path.dirname(file);
  while (true) {
    for (const name of ['lakefile.toml', 'lakefile.lean']) {
      try { await access(path.join(dir, name)); await access(path.join(dir, 'lean-toolchain')); return dir; } catch { /* parent */ }
    }
    const parent = path.dirname(dir); if (parent === dir) return; dir = parent;
  }
}
export async function fingerprint(root: string): Promise<string> {
  const files = await Promise.all(['lean-toolchain', 'lake-manifest.json', 'lakefile.toml', 'lakefile.lean'].map(async f => {
    try { return `${f}:${await readFile(path.join(root, f), 'utf8')}`; } catch { return f; }
  }));
  return hash(`${root}\n${files.join('\n')}`);
}
export function leanEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, PATH: [path.join(process.env.HOME ?? '', '.elan', 'bin'), process.env.PATH ?? ''].join(path.delimiter) };
}
export async function prepareHelper(root: string, extensionRoot: string, cacheRoot: string, timeout: number): Promise<{ env: NodeJS.ProcessEnv; fingerprint: string }> {
  const toolchain = (await readFile(path.join(root, 'lean-toolchain'), 'utf8')).trim();
  if (toolchain !== 'leanprover/lean4:v4.30.0') throw new Error(`首版已验证 Lean 4.30.0；当前项目为 ${toolchain}。`);
  const elanEnv = leanEnvironment();
  // `elan run` without --install fails locally when the toolchain is absent.
  // Calling a proxy `lean` directly would be allowed to install it automatically.
  const { stdout: prefix } = await execFileAsync('elan', ['run', toolchain, 'lean', '--print-prefix'], { cwd: root, env: elanEnv, timeout });
  const baseEnv: NodeJS.ProcessEnv = { ...elanEnv, PATH: [path.join(prefix.trim(), 'bin'), elanEnv.PATH ?? ''].join(path.delimiter) };
  const { stdout: actual } = await execFileAsync('lean', ['--version'], { cwd: root, env: baseEnv, timeout });
  if (!actual.includes('version 4.30.0')) throw new Error('未找到项目需要的 Lean 4.30.0 工具链，请先准备本地环境。');
  // Never ask Lake to download or build Mathlib while analyzing a student's file.
  const manifest = JSON.parse(await readFile(path.join(root, 'lake-manifest.json'), 'utf8'));
  for (const pkg of manifest.packages ?? []) {
    const pkgDir = pkg.type === 'path' ? path.resolve(root, pkg.dir) : path.join(root, manifest.packagesDir ?? '.lake/packages', pkg.name);
    await access(pkgDir).catch(() => { throw new Error(`本地依赖 ${pkg.name} 缺失，请先完成课程环境安装。`); });
    if (pkg.name === 'mathlib') await access(path.join(pkgDir, '.lake/build/lib/lean/Mathlib.olean')).catch(() => { throw new Error('Mathlib 编译缓存缺失，请先准备课程依赖。'); });
  }
  const helper = await readFile(path.join(extensionRoot, 'lean/LeanCoachTools.lean'), 'utf8');
  const dir = path.join(cacheRoot, `helper-${hash(`atomic-v1:${toolchain}:${process.platform}:${process.arch}:${helper}`).slice(0, 20)}`);
  if (!compilations.has(dir)) {
    const compile = (async () => {
      try { await access(path.join(dir, '.complete')); return; } catch { /* build atomically */ }
      await mkdir(cacheRoot, { recursive: true });
      const staging = `${dir}.building-${randomUUID()}`;
      await mkdir(staging);
      try {
        await writeFile(path.join(staging, 'LeanCoachTools.lean'), helper);
        await execFileAsync('lean', ['--root', staging, '-o', path.join(staging, 'LeanCoachTools.olean'), '-i', path.join(staging, 'LeanCoachTools.ilean'), path.join(staging, 'LeanCoachTools.lean')], { cwd: root, env: baseEnv, timeout, maxBuffer: 4 * 1024 * 1024 });
        await writeFile(path.join(staging, '.complete'), toolchain);
        try { await rename(staging, dir); } catch (error) {
          // Another VS Code window may have completed the identical module first.
          try { await access(path.join(dir, '.complete')); } catch { throw error; }
        }
      } finally { await rm(staging, { recursive: true, force: true }); }
    })();
    compilations.set(dir, compile); compile.catch(() => compilations.delete(dir));
  }
  await compilations.get(dir);
  return { env: { ...baseEnv, LEAN_PATH: [dir, baseEnv.LEAN_PATH ?? ''].filter(Boolean).join(path.delimiter) }, fingerprint: await fingerprint(root) };
}
