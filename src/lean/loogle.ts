import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, readFile, realpath, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { t } from '../i18n';
import { leanEnvironment } from './environment';
import { hash } from './source';

const run = promisify(execFile);
const limit = 50;

export interface LoogleHit { name: string; type: string; module?: string; doc?: string }
export interface LoogleResult {
  status: 'ok' | 'unavailable' | 'invalid' | 'error' | 'timeout' | 'cancelled';
  hits: LoogleHit[];
  total?: number;
  module?: string;
  message?: string;
  suggestions?: string[];
}
export interface LoogleOptions {
  trusted: boolean;
  /** Absolute path from a machine-scoped setting. Never take this from the webview. */
  executable?: string;
  stdOnly?: boolean;
  cacheDir?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

// Loogle elaborates Lean terms. Do not forward arbitrary Lean source, even
// as a single argv entry. Quote identifier components so words cannot invoke
// custom term parsers. The few unquoted words below are types and notation.
function pattern(input: string): string | undefined {
  if (input.length > 512 || /[\x00-\x1f\x7f]|--|\/-|-\//u.test(input)) return;
  const query = input.trim();
  if (!query || query.startsWith('-')) return;
  const tokens = / +|"[\p{L}\p{N}_'.]+"|\?[\p{L}_][\p{L}\p{N}_']*|[\p{L}_][\p{L}\p{N}_']*|\d+|\|-|->|[⊢→↔¬∧∨=≠<>≤≥∈∉⊆⊂∪∩∣+*^%:(),.∀∃×∘∅\/-]/uy;
  let out = '', depth = 0;
  while (tokens.lastIndex < query.length) {
    const token = tokens.exec(query)?.[0];
    if (!token || /^(?:by|run_tac|run_elab|run_cmd|do|unsafe|macro|elab|let|fun|match|sorry|admit|set_option)$/.test(token)) return;
    if (token === '(' && ++depth > 24) return;
    if (token === ')' && --depth < 0) return;
    if (/^[\p{L}_]/u.test(token) && !/^(?:_|Type|Sort|Prop|ℕ|ℤ|ℚ|ℝ|ℂ)$/.test(token)) {
      out += '«' + token + '»';
    } else out += token;
  }
  if (!depth) return out;
}

async function executable(root: string, name: string, paths: string[], configured?: string) {
  const win = process.platform === 'win32';
  const candidates = configured ? [configured] : paths.filter(dir=>path.isAbsolute(dir))
    .map(dir => path.join(dir, win ? name + '.exe' : name));
  for (const file of candidates) {
    if (!path.isAbsolute(file) || (win && !/\.exe$/i.test(file))) continue;
    try {
      const resolved = await realpath(file);
      if (!configured && resolved.startsWith(root + path.sep)) continue;
      if (!(await stat(resolved)).isFile()) continue;
      await access(resolved, constants.X_OK);
      return resolved;
    } catch { /* absent or not executable */ }
  }
}

// Build LEAN_PATH from the installed toolchain and local Lake manifest only.
// Do not run a lakefile, install a toolchain or fetch missing dependencies.
async function libraries(root: string, prefix: string, stdOnly?: boolean) {
  const core = path.join(prefix, 'lib', 'lean');
  if (stdOnly) return { module:'Std', searchPath:core };
  const dirs = [root];
  try {
    const manifest = JSON.parse(await readFile(path.join(root, 'lake-manifest.json'), 'utf8'));
    for (const pkg of manifest.packages) {
      dirs.push(pkg.type === 'path' ? path.resolve(root, pkg.dir)
        : path.resolve(root, manifest.packagesDir ?? '.lake/packages', pkg.name));
    }
  } catch { /* A stdlib project can be used without a manifest. */ }
  const libs = dirs.map(dir=>path.join(dir,'.lake','build','lib','lean'));
  for (const dir of libs) {
    try {
      await access(path.join(dir,'Mathlib.olean'));
      return { module:'Mathlib', searchPath:[core,...libs].join(path.delimiter) };
    } catch { /* not the Mathlib package */ }
  }
  return { module:'Std', searchPath:core };
}

function parseOutput(output: string): LoogleResult {
  const data = JSON.parse(output);
  const suggestions = Array.isArray(data?.suggestions) ? data.suggestions.slice(0,4)
    .filter((s:unknown)=>typeof s==='string' && s.length<=512).map((s:string)=>s.replace(/[«»]/gu,'')) : undefined;
  if (typeof data?.error === 'string') return { status:'invalid', hits:[], message:data.error.slice(0,300), suggestions };
  if (!Array.isArray(data?.hits)) throw new Error('Missing Loogle hits');
  const hits = data.hits.slice(0,limit).map((h:LoogleHit)=>{
    if (typeof h?.name !== 'string' || !h.name || typeof h.type !== 'string') throw new Error('Invalid Loogle hit');
    return {name:h.name, type:h.type.trim(), module:typeof h.module==='string'?h.module:undefined,
      doc:typeof h.doc==='string'?h.doc.trim().slice(0,1000):undefined};
  });
  return { status:'ok', hits, total:Number.isSafeInteger(data.count) && data.count>=hits.length ? data.count : hits.length, suggestions };
}

/** Called on explicit submission. Keep the caller's local results usable on failure. */
export async function searchLoogle(root: string, query: string, options: LoogleOptions): Promise<LoogleResult> {
  const { signal, cacheDir } = options;
  const fail = (status:LoogleResult['status'], message?:string):LoogleResult=>({status,hits:[],message});
  if (!options.trusted || !path.isAbsolute(root)) return fail('unavailable');
  if (signal?.aborted) return fail('cancelled');
  const term = pattern(query);
  if (!term) return fail('invalid',t('请使用名称、常量或表达式模式，查询中不能运行 Lean 代码。',
    'Use a name, constant or expression pattern. Executable Lean code is not supported.'));
  const deadline = Date.now() + (options.timeoutMs ?? 360_000);
  const timeout = () => Math.max(1, deadline-Date.now());
  try {
    root = await realpath(root);
    const env = leanEnvironment();
    const paths = (env.PATH ?? '').split(path.delimiter);
    const binary = await executable(root,'loogle',paths,options.executable?.trim());
    if (!binary) return fail('unavailable',t('未找到本机 Loogle。可在设置中填写 leanCoach.loogle.executable。','No local Loogle found. Set leanCoach.loogle.executable in Settings.'));
    const elan = await executable(root,'elan',paths);
    const toolchain = (await readFile(path.join(root,'lean-toolchain'),'utf8')).trim();
    if (!elan || !toolchain || /^-|[\s\0]/.test(toolchain)) return fail('unavailable',
      t('未找到 elan 或项目工具链名称无效。','Elan is missing or the project toolchain name is invalid.'));
    const settings = {cwd:root,env,windowsHide:true,signal,killSignal:'SIGKILL' as const,maxBuffer:2*1024*1024};
    const prefix = (await run(elan,['run',toolchain,'lean','--print-prefix'],{...settings,timeout:timeout()})).stdout.trim();
    if (!path.isAbsolute(prefix)) return fail('unavailable');
    const {module,searchPath} = await libraries(root,prefix,options.stdOnly);
    env.LEAN_PATH = searchPath;
    const args = ['--json','--module',module,'--max-results',String(limit)];
    let index: string | undefined;
    if (cacheDir && module==='Mathlib') {
      await mkdir(cacheDir,{recursive:true});
      const key = hash(JSON.stringify([root,toolchain,binary,module])).slice(0,24);
      index = path.join(cacheDir,key+'.loogle-index');
      args.push('--index-file',index);
    } else args.push('--index-mode','none');
    const started = Date.now();
    const request = run(binary,[...args,term],{...settings,timeout:timeout()});
    try {
      const {stdout} = await request;
      if (signal?.aborted) return fail('cancelled');
      return {...parseOutput(stdout),module};
    } finally {
      // Lean writes to .tmp.<pid>, then atomically renames the completed
      // index. Only remove this process's own abandoned staging file.
      if (index && request.child?.pid) {
        const staged = index+'.tmp.'+request.child.pid;
        try { if ((await stat(staged)).birthtimeMs >= started) await unlink(staged); } catch { /* normally absent */ }
      }
    }
  } catch (error) {
    if (signal?.aborted) return fail('cancelled');
    if ((error as {killed?:boolean}).killed || Date.now()>=deadline) return fail('timeout',
      t('本机 Loogle 搜索超时。首次建立索引可能需要几分钟。',
        'Local Loogle search timed out. The initial index build can take several minutes.'));
    return fail('error',t('请检查本机 Loogle 和当前项目的 Lean 工具链及依赖是否匹配。',
      'Check that your local Loogle, Lean toolchain and project dependencies are compatible.'));
  }
}
