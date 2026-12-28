import { spawnSync } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareCourseWorkspace } from './prepare-course.mjs';
import { prepareDemo } from './demo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.resolve(process.env.LEAN_COACH_PROJECT ?? path.join(root, '../AI4Maths_副本/mathematics_in_lean'));
const playground = path.join(root, 'playground');
const workspace = path.join(root, '.cache/launch/Lean Coach.code-workspace');
const toolchain = 'leanprover/lean4:v4.30.0';
const env = {
  ...process.env,
  PATH: [path.join(os.homedir(), '.elan/bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(path.delimiter)
};

function program(name, alternatives = []) {
  return [...alternatives, ...env.PATH.split(path.delimiter).map(dir => path.join(dir, name))]
    .find(file => existsSync(file));
}

function run(command, args, cwd = root, capture = false) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', timeout: 120000 });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message ?? result.stderr?.trim() ?? `${path.basename(command)} 执行失败，请查看上方输出。`);
  }
  return result.stdout?.trim() ?? '';
}

async function required(file, message) {
  await access(file).catch(() => { throw new Error(message); });
}

async function main() {
  const demo = process.argv.includes('--demo');
  const board = process.argv.includes('--board');
  if (process.argv.slice(2).some(arg => !['--prepare', '--demo', '--everyday', '--board'].includes(arg))
      || [board, demo, process.argv.includes('--everyday')].filter(Boolean).length > 1) throw new Error('可运行 npm start，或加上 -- --everyday 或 -- --board 选择一组练习。');
  const prepareOnly = process.argv.includes('--prepare');
  const everyday = process.argv.includes('--everyday');
  console.log('\nLean Coach · 启动入口\n');
  const code = program('code', [
    process.env.LEAN_COACH_VSCODE_CLI,
    '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
    path.join(os.homedir(), 'Applications/Visual Studio Code.app/Contents/Resources/app/bin/code')
  ].filter(Boolean));
  if (!code) throw new Error('未找到 VS Code。请先安装，或通过 LEAN_COACH_VSCODE_CLI 指定它的 code 启动脚本。');
  const elan = program('elan');
  if (!elan) throw new Error('未找到 elan。请先准备 Lean 4.30.0 环境。');

  console.log('1/3 检查 VS Code、Lean 和课程依赖……');
  await required(path.join(project, 'lean-toolchain'), `未找到课程项目：${project}\n可用 LEAN_COACH_PROJECT 指定 mathematics_in_lean 的位置。`);
  if ((await readFile(path.join(project, 'lean-toolchain'), 'utf8')).trim() !== toolchain) {
    throw new Error('当前课程项目不是 Lean 4.30.0；请使用与插件兼容的课程环境。');
  }
  // Explicit elan run never installs a missing toolchain while starting the app.
  run(elan, ['run', toolchain, 'lean', '--version'], project, true);
  const installed = run(code, ['--list-extensions'], root, true).toLowerCase().split(/\r?\n/);
  if (!installed.includes('leanprover.lean4')) throw new Error('请在 VS Code 扩展页安装官方 Lean 4 扩展，然后重新双击入口。');
  await required(path.join(root, 'node_modules/esbuild/package.json'), `项目尚未安装开发依赖。请在 ${root} 运行 npm ci，然后重新启动。`);

  console.log('2/3 编译当前插件，准备独立练习目录……');
  run(process.execPath, [path.join(root, 'scripts/build.mjs')]);
  await prepareCourseWorkspace(project, playground);
  run(elan, ['run', toolchain, 'lake', '--no-cache', '--log-level=error', 'build',
    '+MIL.Common:olean', '+MIL.C02_Basics.S01_Calculating:olean',
    '+MIL.C02_Basics.S02_Proving_Identities_in_Algebraic_Structures:olean'], playground);
  const { file: selected, line, copy } = await prepareDemo(playground, board ? 'board' : everyday ? true : demo ? false : 'debug');
  if (copy) console.log('原练习已保留。本次打开独立的演示副本。');
  console.log(`练习位置：${selected} 第 ${line} 行`);
  await mkdir(path.dirname(workspace), { recursive: true });
  await writeFile(workspace, JSON.stringify({
    folders: [{ name: '入门练习', path: playground }, { name: '原课程', path: project }],
    settings: { 'lean4.automaticallyBuildDependencies': false, 'editor.codeLens': true },
    extensions: { recommendations: ['leanprover.lean4'] }
  }, null, 2) + '\n');
  if (prepareOnly) {
    if (!everyday && !board) await writeFile(path.join(path.dirname(workspace), 'demo.json'), JSON.stringify({ file: path.basename(selected), line }));
    console.log(board || everyday ? `3/3 准备完成。运行 npm start -- ${board ? '--board' : '--everyday'} 打开这组练习。`
      : '3/3 准备完成。现在可按 F5，或运行 npm start。');
    return;
  }
  console.log('3/3 正在打开 Lean Coach……');
  run(code, ['--new-window', `--extensionDevelopmentPath=${root}`, workspace, '--goto', `${selected}:${line}:3`]);
  console.log('\n已发送启动请求。请在新打开的 VS Code 窗口中使用：\n');
  console.log('  • 如出现工作区信任提示，请在确认是自己的项目后选择信任。');
  console.log('  • 等待 Lean 报错出现，点击「Coach：为什么错？」。');
  console.log('  • 首次分析需要加载 Lean / Mathlib，可能需要几十秒。');
  if (board) console.log('  • 前两题练习推理方向，后两题对照环和群中的运算顺序。');
  if (everyday) console.log('  • 展开「为什么会报错？」查看本地解释。');
  console.log(`\n练习保存在：${selected}\n此终端窗口可以关闭。\n`);
}

main().catch(error => {
  console.error(`\n启动未完成：${error.message}\n`);
  process.exitCode = 1;
});
