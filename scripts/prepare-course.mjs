import { randomUUID } from 'node:crypto';
import { access, lstat, mkdir, readFile, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

async function writeGeneratedFile(file, contents) {
  const previous = await readFile(file, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (previous === contents) return;
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function prepareCourseWorkspace(projectRoot, workspace) {
  const course = await realpath(projectRoot);
  await mkdir(workspace, { recursive: true });
  if (course === await realpath(workspace)) throw new Error('练习目录与原课程目录必须不同。');
  const [toolchain, rawManifest] = await Promise.all([
    readFile(path.join(course, 'lean-toolchain'), 'utf8'),
    readFile(path.join(course, 'lake-manifest.json'), 'utf8'),
    access(path.join(course, 'MIL/Common.lean'))
  ]);
  const manifest = JSON.parse(rawManifest);
  const packages = manifest.packages.map(entry => {
    const dir = entry.type === 'path' ? path.resolve(course, entry.dir)
      : path.resolve(course, manifest.packagesDir ?? '.lake/packages', entry.name, entry.subDir ?? '.');
    return { name: entry.name, scope: entry.scope, configFile: entry.configFile, manifestFile: entry.manifestFile,
      inherited: entry.inherited, type: 'path', dir };
  });
  for (const pkg of packages) {
    await access(path.join(pkg.dir, pkg.configFile ?? 'lakefile.lean')).catch(() => {
      throw new Error(`本地依赖 ${pkg.name} 缺失，请先准备课程环境。`);
    });
  }
  const mathlib = packages.find(pkg => pkg.name === 'mathlib');
  if (!mathlib) throw new Error('所选课程缺少 Mathlib 依赖。');
  await access(path.join(mathlib.dir, '.lake/build/lib/lean/Mathlib.olean')).catch(() => {
    throw new Error('Mathlib 编译缓存缺失，请先准备课程环境。');
  });
  // In older workspaces, letting Lake materialize a Git checkout through this
  // link could replace the course's cached dependencies. Unlink the alias only.
  const legacy = path.join(workspace, '.lake/packages');
  const existing = await lstat(legacy).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing?.isSymbolicLink()) await unlink(legacy).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  const requirements = packages.filter(pkg => !pkg.inherited).map(pkg =>
    `[[require]]\nname = ${JSON.stringify(pkg.name)}\npath = ${JSON.stringify(pkg.dir)}\n`);
  // The student's own files stay rooted in the playground; only the MIL library
  // reads its Lean sources from the course. Lake writes its outputs locally.
  const config = [
    `name = ${JSON.stringify(manifest.name)}\ndefaultTargets = ["MIL"]\n`,
    '[leanOptions]\npp.unicode.fun = true\nautoImplicit = false\nrelaxedAutoImplicit = false\n',
    ...requirements,
    `[[lean_lib]]\nname = "MIL"\nsrcDir = ${JSON.stringify(course)}\n`
  ].join('\n');
  await writeGeneratedFile(path.join(workspace, 'lake-manifest.json'),
    JSON.stringify({ ...manifest, packagesDir: '.lake/packages', packages }, null, 2) + '\n');
  await writeGeneratedFile(path.join(workspace, 'lean-toolchain'), toolchain);
  await writeGeneratedFile(path.join(workspace, 'lakefile.toml'), config);
}
