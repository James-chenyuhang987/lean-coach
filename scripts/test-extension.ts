import { runTests } from '@vscode/test-electron';
import { build } from 'esbuild';
import { mkdir, mkdtemp, writeFile, symlink, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { extensionRoot, projectRoot } from './config';
import { prepareCourseWorkspace } from './prepare-course.mjs';
async function main(): Promise<void> {
  const workspace = path.join(extensionRoot, '.cache/e2e-project');
  const extensionDir = await mkdtemp(path.join(extensionRoot, '.cache/e2e-extensions-'));
  await prepareCourseWorkspace(projectRoot, workspace);
  await mkdir(extensionDir, { recursive: true });
  const installed = process.env.VSCODE_EXTENSIONS_DIR ?? path.join(os.homedir(), '.vscode/extensions');
  for (const name of (await readdir(installed)).filter(f => f.startsWith('leanprover.lean4-'))) {
    try { await access(path.join(extensionDir, name)); } catch { await symlink(path.join(installed, name), path.join(extensionDir, name), 'dir'); }
  }
  await mkdir(path.join(workspace, '.vscode'), { recursive: true });
  await writeFile(path.join(workspace, '.vscode/settings.json'), JSON.stringify({ 'lean4.automaticallyBuildDependencies': false, 'lean4.infoview.autoOpen': false, 'leanCoach.logging.enabled': false }));
  await writeFile(path.join(workspace, 'CoachExample.lean'), 'import Mathlib\nexample (a : Nat) : a + 0 = a := by\n  rw [Nat.zero_add]\n');
  await build({ entryPoints: [path.join(extensionRoot, 'tests/extension/index.ts')], platform: 'node', target: 'node18', bundle: true, format: 'cjs', external: ['vscode'], outfile: path.join(extensionRoot, 'out/extension-tests.cjs') });
  // A previous test run may have restored unsaved editors/webviews. Each run
  // needs its own profile so those UI events cannot cancel the first analysis.
  const userDataDir = await mkdtemp(path.join(extensionRoot, '.cache/e2e-user-data-'));
  await runTests({
    vscodeExecutablePath: process.env.VSCODE_EXECUTABLE_PATH ?? '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
    extensionDevelopmentPath: process.env.LEAN_COACH_EXTENSION_PATH ?? extensionRoot,
    extensionTestsPath: path.join(extensionRoot, 'out/extension-tests.cjs'),
    launchArgs: [workspace, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--extensions-dir', extensionDir, '--user-data-dir', userDataDir]
  });
}
main().catch(e => { console.error(e); process.exitCode = 1; });
