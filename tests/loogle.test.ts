import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { searchLoogle } from '../src/lean/loogle';

const command=vi.hoisted(()=>vi.fn());
vi.mock('node:child_process',()=>({execFile:command}));
vi.mock('../src/lean/environment',()=>({leanEnvironment:()=>({PATH:process.env.TEST_LOOGLE_PATH})}));

const exe = (s:string)=>process.platform==='win32'?s+'.exe':s;
let tmp:string, root:string, cli:string, bindir:string;
const reply=(stdout:string,err?:Error)=>command.mockImplementationOnce(
  (_file,_args,_opts,callback)=>callback(err,{stdout})
);

beforeEach(async()=>{
  command.mockReset();
  tmp=await mkdtemp(path.join(tmpdir(),'coach-loogle-'));
  root=path.join(tmp,'project');
  bindir=path.join(tmp,'bin');
  cli=path.join(bindir,exe('loogle'));
  await mkdir(root);
  await mkdir(bindir);
  vi.stubEnv('TEST_LOOGLE_PATH',bindir);
  await writeFile(path.join(root,'lean-toolchain'),'leanprover/lean4:v4.30.0\n');
  for(const file of [cli,path.join(bindir,exe('elan'))])await writeFile(file,'',{mode:0o755});
});
afterEach(async()=>{vi.unstubAllEnvs();await rm(tmp,{recursive:true,force:true});});

it('dispatches only a bounded expression subset in trusted projects',async()=>{
  expect((await searchLoogle(root,'Nat.succ',{trusted:false})).status).toBe('unavailable');
  for(const q of ['','--help','-i','by trivial','(by run_tac pure ())','run_elab','ℕ, #eval 1','a; b',
    'Nat.succ\nNat.zero','a\0','a /- b -/','"x" && exit','a'.repeat(513),'(x']) {
    expect((await searchLoogle(root,q,{trusted:true})).status,q).toBe('invalid');
  }
  expect(command).not.toHaveBeenCalled();
});

it('keeps the query in a single argument and returns trimmed Loogle signatures',async()=>{
  reply(tmp+'\n');
  reply(JSON.stringify({count:13,hits:[
    {name:'Nat.lt_succ_self',type:' (n : Nat) : n < n.succ',module:'Init.Prelude',doc:null}
  ]}));
  const result=await searchLoogle(root,'Nat.succ, "lt_succ", ⊢ ?n < ?n.succ',{trusted:true});
  expect(result).toMatchObject({status:'ok',module:'Std',total:13,hits:[
    {name:'Nat.lt_succ_self',type:'(n : Nat) : n < n.succ',module:'Init.Prelude'}
  ]});
  expect(command.mock.calls[0][1]).toEqual(['run','leanprover/lean4:v4.30.0','lean','--print-prefix']);
  const [file,args,opts]=command.mock.calls[1];
  expect(path.basename(file)).toBe(exe('loogle'));
  expect(args).toEqual(['--json','--module','Std','--max-results','50','--index-mode','none','«Nat».«succ», "lt_succ", ⊢ ?n < ?n.«succ»']);
  expect(opts.shell).toBeFalsy();
  expect(opts.env.LEAN_PATH).toBe(path.join(tmp,'lib','lean'));
});

it('only permits workspace binaries via explicit absolute configuration',async()=>{
  const local=path.join(root,exe('loogle'));
  await writeFile(local,'',{mode:0o755});
  await rm(cli);
  vi.stubEnv('TEST_LOOGLE_PATH',[root,'.',bindir].join(path.delimiter));
  expect((await searchLoogle(root,'_ + 0',{trusted:true})).status).toBe('unavailable');
  expect((await searchLoogle(root,'_ + 0',{trusted:true,executable:'./loogle'})).status).toBe('unavailable');
  expect(command).not.toHaveBeenCalled();
  reply(tmp);reply('{"count":0,"hits":[]}');
  expect((await searchLoogle(root,'_ + 0',{trusted:true,executable:local})).status).toBe('ok');
});

it('uses installed Mathlib and a separate extension cache without running Lake',async()=>{
  const dir=path.join(root,'.lake','packages','mathlib','.lake','build','lib','lean');
  const cacheDir=path.join(tmp,'cache');
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'Mathlib.olean'),'');
  await writeFile(path.join(root,'lake-manifest.json'),'{"packages":[{"name":"mathlib","type":"git"}]}');
  reply(tmp);reply('{"hits":[]}');
  const r=await searchLoogle(root,'Real.sin',{trusted:true,cacheDir});
  expect(r.module).toBe('Mathlib');
  expect(command).toHaveBeenCalledTimes(2);
  const [,args,opts]=command.mock.calls[1];
  expect(path.dirname(args[args.indexOf('--index-file')+1])).toBe(cacheDir);
  expect(opts.env.LEAN_PATH).toContain('mathlib'+path.sep);
  reply(tmp);reply('{"hits":[]}');
  const std=await searchLoogle(root,'Nat.succ',{trusted:true,cacheDir,stdOnly:true});
  expect(std.module).toBe('Std');
  expect(command.mock.calls[3][2].env.LEAN_PATH).toBe(path.join(tmp,'lib','lean'));
});

it('distinguishes malformed output, query errors, cancellation and timeouts',async()=>{
  reply(tmp);reply('{"hits":[{"type":42}]}');
  expect((await searchLoogle(root,'_ * _',{trusted:true})).status).toBe('error');
  reply(tmp);reply('{"error":"unknown identifier","suggestions":["«Real».«sin»"]}');
  expect(await searchLoogle(root,'Real.sin',{trusted:true})).toMatchObject({status:'invalid',suggestions:['Real.sin'],message:'unknown identifier'});
  reply(tmp);reply('',Object.assign(new Error('timeout'),{killed:true}));
  expect((await searchLoogle(root,'⊢ _ ≠ _',{trusted:true})).status).toBe('timeout');
  const ac=new AbortController();ac.abort();
  expect((await searchLoogle(root,'Nat.zero',{trusted:true,signal:ac.signal})).status).toBe('cancelled');
  expect(command).toHaveBeenCalledTimes(6);
});
