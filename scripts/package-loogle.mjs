// Optional local build. Pass trusted Loogle source directories in which
// "lake build loogle" has already run. The normal package stays portable.
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const builds = process.argv.slice(2);
assert(builds.length, 'Pass one or more built Loogle checkout paths.');
const target = process.platform + '-' + process.arch;
const exe = process.platform === 'win32' ? 'loogle.exe' : 'loogle';
const manifest = JSON.parse(await readFile('package.json', 'utf8'));
const out = path.resolve('output', manifest.name + '-' + manifest.version + '-loogle-' + target + '.vsix');
await mkdir('output', { recursive:true });
await mkdir('.cache', { recursive:true });
const stage = await mkdtemp(path.resolve('.cache', 'loogle-vsix-'));
try {
  for (const item of ['assets', 'data', 'rules', 'dist/extension.js', 'lean/LeanCoachTools.lean', 'lean/lean-toolchain',
    'lean/lakefile.toml', 'lean/lake-manifest.json', 'CHANGELOG.md', 'LICENSE', 'package.nls.json', 'package.nls.zh-cn.json', 'package.nls.zh.json']) {
    await cp(item, path.join(stage,item), {recursive:true});
  }
  await copyFile('docs/Marketplace.md',path.join(stage,'README.md'));
  // Compilation already ran in the source tree before staging.
  delete manifest.scripts;
  await writeFile(path.join(stage,'package.json'), JSON.stringify(manifest,null,2));
  for(const build of builds) {
    const toolchain=(await readFile(path.join(build,'lean-toolchain'),'utf8')).trim();
    const version=/^leanprover\/lean4:v(\d+\.\d+\.\d+)$/.exec(toolchain)?.[1];
    assert(version,'A stable Lean 4 toolchain version is required.');
    const prefix=execFileSync('elan',['run',toolchain,'lean','--print-prefix'],{encoding:'utf8'}).trim();
    const dest=path.join(stage,'loogle-bin',target,version);
    await mkdir(path.dirname(dest),{recursive:true});
    await mkdir(dest);
    await copyFile(path.join(build,'.lake','build','bin',exe),path.join(dest,exe));
    await copyFile(path.join(build,'LICENSE'),path.join(dest,'LOOGLE-LICENSE.txt'));
    for(const name of ['LICENSE','LICENSES'])await copyFile(path.join(prefix,name),path.join(dest,'LEAN-'+name+'.txt'));
    await writeFile(path.join(dest,'ABOUT.txt'),'Loogle · https://github.com/nomeata/loogle\nLean · '+toolchain+'\n');
  }
  execFileSync(process.execPath, [path.resolve('node_modules/@vscode/vsce/vsce'), 'package', '--no-dependencies',
    '--target',target,'--out',out], {cwd:stage,stdio:'inherit'});
} finally { await rm(stage,{recursive:true,force:true}); }
