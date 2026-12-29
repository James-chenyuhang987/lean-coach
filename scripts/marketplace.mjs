// Local packaging only. The publishing job uploads the verified release asset.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

const extensionId = 'james-chenyuhang987.lean-coach';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
assert.equal(pkg.publisher + '.' + pkg.name, extensionId, '扩展 ID 变了，请核对发布者和插件名称。');
assert.equal(pkg.version, lock.version, '请同步 package-lock.json 中的版本号。');
assert.equal(pkg.version, lock.packages[''].version, '请同步根包版本号。');

const name = pkg.name + '-' + pkg.version + '.vsix';
await mkdir('output', { recursive: true });
const stage = await mkdtemp(path.join('output', '.package-'));
const file = path.join(stage, name);
try {
  execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'package', '--', '--out', file], { stdio: 'inherit' });
  const zip = await JSZip.loadAsync(await readFile(file), { checkCRC32: true });
  const manifest = await zip.file('extension.vsixmanifest').async('string');
  const identity = manifest.match(/<Identity\s[^>]+>/)?.[0];
  const embedded = JSON.parse(await zip.file('extension/package.json').async('string'));
  for (const [field, attr] of [['publisher','Publisher'], ['name','Id'], ['version','Version']]) {
    assert.equal(embedded[field], pkg[field]);
    assert.ok(identity?.includes(' ' + attr + '="' + pkg[field] + '"'), '安装包标识错误 · ' + field);
  }
  assert.ok(!manifest.includes('Microsoft.VisualStudio.Code.PreRelease'), '此命令只打包正式更新通道。');
  for (const entry of [pkg.icon, 'assets/coach.svg', 'assets/coach-dark.svg', pkg.main.replace(/^\.\//, ''), 'readme.md', 'changelog.md', 'lean/LeanCoachTools.lean', 'data/course-c02.json',
    'package.nls.json', 'package.nls.zh.json', 'package.nls.zh-cn.json',
    'rules/rw_failure.yaml', 'rules/apply_exact_type_mismatch.yaml', 'rules/algebra_failure.yaml',
    'rules/simp_unsolved_goals.yaml', 'rules/induction_weak_hypothesis.yaml']) {
    assert.ok(zip.file('extension/' + entry), '安装包缺少 ' + entry);
  }
  const target = path.join('output', name);
  await rename(file, target);
  console.log(extensionId + ' v' + pkg.version + ' 已在本地打包，尚未上传。' + target);
} finally {
  await rm(stage, { recursive: true, force: true });
}
