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
export async function prepareHelper(root: string, extensionRoot: string, cacheRoot: string, timeout: number): Promise<{ env: NodeJS.ProcessEnv; fingerprint: string; version: string }> {
  const toolchain = (await readFile(path.join(root, 'lean-toolchain'), 'utf8')).trim();
  if (!toolchain || /^-|[\s\0]/.test(toolchain)) throw new Error('未找到有效的 Lean 工具链名称。');
  const elanEnv = leanEnvironment();
  // `elan run` without --install fails locally when the toolchain is absent.
  // Calling a proxy `lean` directly would be allowed to install it automatically.
  const { stdout: prefix } = await execFileAsync('elan', ['run', toolchain, 'lean', '--print-prefix'], { cwd: root, env: elanEnv, timeout });
  const baseEnv: NodeJS.ProcessEnv = { ...elanEnv, ELAN_TOOLCHAIN:toolchain, PATH: [path.join(prefix.trim(), 'bin'), elanEnv.PATH ?? ''].join(path.delimiter) };
  const { stdout: actual } = await execFileAsync('lean', ['--version'], { cwd: root, env: baseEnv, timeout });
  const version = actual.match(/version\s+(\d+\.\d+[^,\s)]*)/i)?.[1];
  if (!version?.startsWith('4.')) throw new Error('此工具链使用编辑器诊断模式。');
  // Never ask Lake to download or build Mathlib while analyzing a student's file.
  const manifest = JSON.parse(await readFile(path.join(root, 'lake-manifest.json'), 'utf8'));
  for (const pkg of manifest.packages ?? []) {
    const pkgDir = pkg.type === 'path' ? path.resolve(root, pkg.dir) : path.join(root, manifest.packagesDir ?? '.lake/packages', pkg.name);
    await access(pkgDir).catch(() => { throw new Error(`本地依赖 ${pkg.name} 缺失，请先完成课程环境安装。`); });
    if (pkg.name === 'mathlib') {
      await Promise.any(['.lake/build/lib/lean','.lake/build/lib','build/lib'].map(dir=>
        access(path.join(pkgDir,dir,'Mathlib.olean')))).catch(()=>{ throw new Error('Mathlib 编译缓存缺失，请先准备项目依赖。'); });
    }
  }
  const original = await readFile(path.join(extensionRoot, 'lean/LeanCoachTools.lean'), 'utf8');
  const dir = path.join(cacheRoot, `helper-${hash(`adaptive-v1:${actual}:${prefix}:${toolchain}:${process.platform}:${process.arch}:${original}`).slice(0, 20)}`);
  if (!compilations.has(dir)) {
    const compile = (async () => {
      try { await access(path.join(dir, '.complete')); return; } catch { /* build atomically */ }
      await mkdir(cacheRoot, { recursive: true });
      const staging = `${dir}.building-${randomUUID()}`;
      await mkdir(staging);
      try {
        const compileModule = async (helper: string) => {
          await writeFile(path.join(staging, 'LeanCoachTools.lean'), helper);
          await execFileAsync('lean', ['--root', staging, '-o', path.join(staging, 'LeanCoachTools.olean'), '-i', path.join(staging, 'LeanCoachTools.ilean'), path.join(staging, 'LeanCoachTools.lean')], { cwd: root, env: baseEnv, timeout, maxBuffer: 4 * 1024 * 1024 });
        };
        let helper = original;
        for (let pass=0; ;pass++) {
          try { await compileModule(helper); break; }
          catch (e) {
            if(pass>=2) throw e;
            const adapted = adaptHelper(helper, String((e as {stdout?:string}).stdout ?? ''));
            if (adapted === helper) throw e;
            helper = adapted;
          }
        }
        await writeFile(path.join(staging, '.complete'), actual);
        try { await rename(staging, dir); } catch (error) {
          // Another VS Code window may have completed the identical module first.
          try { await access(path.join(dir, '.complete')); } catch { throw error; }
        }
      } finally { await rm(staging, { recursive: true, force: true }); }
    })();
    compilations.set(dir, compile); compile.catch(() => compilations.delete(dir));
  }
  await compilations.get(dir);
  return { env: { ...baseEnv, LEAN_PATH: [dir, baseEnv.LEAN_PATH ?? ''].filter(Boolean).join(path.delimiter) }, fingerprint: hash(await fingerprint(root) + actual), version };
}

// Probe actual compiler capabilities, including nightlies and backports.
// Adapt only known API moves, then require compilation by this same toolchain.
export function adaptHelper(source:string, errors:string) {
  if (errors.includes('Lean.Server.RequestM.findCmdParsedSnap'))
    source = source.replace('RequestM.findCmdParsedSnap doc pos',
      '(Language.Lean.findCmdParsedSnap doc.initSnap doc.meta.text pos).asServerTask');
  if (errors.includes('diagnosticsRef'))
    source = source.replaceAll('(← doc.diagnosticsRef.get)', '(← doc.collectCurrentDiagnostics).toArray');
  if (errors.includes('String.Pos.Raw'))
    source = source.replaceAll('String.Pos.Raw.extract', 'String.extract').replaceAll('String.Pos.Raw','String.Pos');
  if (errors.includes('Widget.InteractiveMessage'))
    source = source.replace('Widget.InteractiveMessage','(Widget.TaggedText Widget.MsgEmbed)');
  if (errors.includes('String.trimAscii'))
    source = source.replaceAll('.trimAscii.toString','.trim').replaceAll('.trimAscii','.trim').replace('!c.isWhitespace).toString','!c.isWhitespace)');
  if (errors.includes('cmdEnv?'))
    source = source.replace('ci.cmdEnv?.getD ci.env','ci.env').replace(', cmdEnv? := none','');
  if (errors.includes('infoTreeSnap'))
    source = source.replace('parsed.elabSnap.infoTreeSnap','parsed.infoTreeSnap');
  if (errors.includes('Array.flatMap')) source=source
    .replace('parts.flatMap diagnosticGoals','parts.foldl (fun a p => a ++ diagnosticGoals p) #[]')
    .replace('stx.getArgs.flatMap (simpArguments fm)','stx.getArgs.foldl (fun a p => a ++ simpArguments fm p) #[]');
  if (errors.includes('collectAxioms')) source=source.replace('(← collectAxioms n)',
    '(((Elab.Command.CollectAxioms.collect n).run (← getEnv)).run {}).2.axioms');
  if (errors.includes('resolveLocalName')) source=source.replace(
    'if let some (e, fields) ← resolveLocalName name then\n    if fields.isEmpty then return some (e, true)',
    'if let some d := (← getLCtx).findFromUserName? name then return some (d.toExpr, true)');
  if (errors.includes('Parser.Tactic.valConfigItem')) source=source.replace(
    'value.isOfKind ``Parser.Tactic.valConfigItem', 'false');
  if (errors.includes('ofPartialTermInfo')) source=source.replace(/^ +\| \.ofPartialTermInfo .*$/m,'');
  if (errors.includes('Lean.Server.RequestM.mapTaskCostly')) {
    const a=source.indexOf('private def fullCommandAt '), b=source.indexOf('private def withTactic ',a);
    if(a<0 || b<0) throw new Error('未找到 Lean 旧版快照适配入口。');
    const legacy=`private def withCommand (doc : FileWorker.EditableDocument) (pos : String.Pos)
    (f : Option (Syntax × InfoTree) → RequestM Json) : RequestM (RequestTask Json) :=
  RequestM.withWaitFindSnap doc (fun s => s.endPos > pos) (f none) fun s =>
    f (s.cmdState.infoState.trees[0]?.map fun tree => (s.stx, tree))

`;
    source=source.slice(0,a)+legacy+source.slice(b).replace(
      /RequestM\.mapTaskCostly \(fullCommandAt doc (p|pos)\)/g,'withCommand doc $1');
  }
  if (errors.includes('Parser.Tactic.simpa')) source=source.replace('k == ``Parser.Tactic.simpa','sourceHead == "simpa"');
  if (errors.includes('Option.toArray')) source=source.replace('(operationHead e).toArray','((operationHead e).map (fun v => #[v])).getD #[]');
  if (errors.includes('Option.toList')) source=source.replaceAll('Family lhs rhs).toList.map','Family lhs rhs).map (fun v => [v]) |>.getD [] |>.map');
  if (errors.includes('rawNatLit?')) source=source.replace(/(e(?:\.getAppArgs\[1\]!)?)\.rawNatLit\? == some ([01])/g,'$1 == mkRawNatLit $2');
  // Earlier InfoTrees have no parent declaration. Omit facts that would
  // otherwise certify an entire declaration without evidence.
  if(errors.includes('parentDecl?')) source=source
    .replace(/private def declarationValue[\s\S]*?(?=private def isZero)/,
      'private def finalDeclarationFacts (_ : InfoTree) (_ : Option Name) : IO (List (String × Json)) := pure []\n\n')
    .replaceAll('ci.parentDecl?', '(none : Option Name)');
  if(source.includes('private def withCommand ') && errors.includes('diagnosticsRef')) source=source
    .replace('(f : Option (Syntax × InfoTree)', '(f : Array Widget.InteractiveDiagnostic → Option (Syntax × InfoTree)')
    .replace('(f none) fun s =>','(f #[] none) fun s =>')
    .replace('f (s.cmdState.infoState.trees','f s.interactiveDiags.toArray (s.cmdState.infoState.trees')
    .replace(/withCommand doc (p|pos) fun/g,'withCommand doc $1 fun diags => fun')
    .replaceAll('(← doc.collectCurrentDiagnostics).toArray','diags');
  return source;
}
