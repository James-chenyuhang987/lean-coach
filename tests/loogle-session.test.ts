import { afterEach, expect, it, vi } from 'vitest';
import { LoogleSession, describeTrial, goalPattern, type SearchBoard, type SearchContext } from '../src/core/loogleSession';
import { rankLoogle } from '../src/core/loogle';
import type { ExperimentResult, LeanSnapshot } from '../src/core/types';
import type { LoogleResult } from '../src/lean/loogle';
import { setLanguage } from '../src/i18n';

function goal(type:string, locals:Record<string,string>={}) {
  return {id:'m1',type,hypotheses:Object.entries(locals).map(([name,type])=>({name,type}))};
}
const step:LeanSnapshot={tactic:'apply rule',goals:[goal('Q',{P:'Prop',Q:'Prop',rule:'P → Q',p:'P'})],facts:{},lemmas:[]};
const success:ExperimentResult={candidate:'',status:'accepted',remainingGoals:[],changed:true,closed:true,durationMs:8};
function start(extra:Partial<SearchContext>={}) {
  let board:SearchBoard;
  const run=vi.fn(async()=>success);
  const copy=vi.fn(async()=>{});
  const session=new LoogleSession(s=>{board=s;},copy);
  session.setContext({step,document:'a',live:()=>true,run,...extra});
  session.open(true);
  return {session,run,copy,get board(){return board;}};
}
afterEach(()=>{vi.useRealTimers();setLanguage('zh-CN');});

it('turns a goal into an editable pattern while retaining repeated operands',()=>{
  expect(goalPattern(goal('value + 0 = value',{value:'Nat'}))).toBe('⊢ ?x1 + 0 = ?x1');
  expect(goalPattern(goal('n ≠ n.succ',{n:'ℕ'}))).toBe('⊢ ?x1 ≠ (Nat.succ ?x1)');
  expect(goalPattern(goal('P',{P:'Prop'}))).toBeUndefined();
  expect(goalPattern(goal('∀ n, n = n'))).toBeUndefined();
});
it('keeps similarly shaped rules from other domains below a matching rule',()=>{
  const hits=['Bool','Nat'].map(domain=>({name:domain+'.ne_of_lt',type:'{a b : '+domain+'} (h : a < b) : a ≠ b'}));
  const ctx={goals:[goal('x ≠ y',{x:'ℕ',y:'ℕ',lt:'x < y'})],lemmas:[]};
  const [first,second]=rankLoogle('"ne_of_lt"',ctx,hits,2);
  expect(first.trials[0]).toBe('exact Nat.ne_of_lt lt');
  expect(second.reason).toMatch(/Bool.*Nat/);
  expect(second.trials).not.toContain('exact Bool.ne_of_lt lt');
});
it('compares two ways of using one rule and keeps the original step intact',async()=>{
  const run=vi.fn(async(code:string)=>code.startsWith('exact')?success:
    {...success,closed:false,remainingGoals:[goal('P',{p:'P'})]});
  const s=start({run});
  expect(s.board.compare).toBe(2);
  const old=s.board.id;
  await s.session.receive({type:'loogleCompare',id:old});
  expect(run.mock.calls.flat()).toEqual(['exact rule p','apply rule']);
  const row=s.board.rows[0];
  expect(row.checks.map(c=>c?.status)).toEqual(['closed','progress']);
  expect(row.checks[1]?.lines.join(' ')).toContain('exact p');
  expect(s.board.target).toBe('Q');
  await s.session.receive({type:'loogleCopy',id:old,row:0,action:0});
  await s.session.receive({type:'loogleCopy',id:s.board.id,row:0,action:33});
  expect(s.copy).not.toHaveBeenCalled();
  await s.session.receive({type:'loogleCopy',id:s.board.id,row:0,action:1});
  expect(s.copy).toHaveBeenCalledWith('apply rule');
});
it('limits batches to the configured budget and promotes verified completions without losing failures',async()=>{
  const run=vi.fn(async(code:string)=>code==='exact p'?success:{...success,status:'rejected' as const,closed:false});
  const s=start({step:{...step,goals:[goal('P',{p:'P',q:'P'})]},run,limit:2});
  await s.session.receive({type:'loogleCompare',id:s.board.id});
  expect(run).toHaveBeenCalledTimes(2);
  expect(s.board.rows.map(r=>r.checks[0]?.status)).toEqual(['closed','rejected']);
  const single=start({limit:1});
  await single.session.receive({type:'loogleCompare',id:single.board.id});
  expect(single.run).toHaveBeenCalledTimes(1);
});
it('drops old comparisons on cursor changes, even when the new target has the same name',async()=>{
  let finish!:(value:ExperimentResult)=>void;
  const run=vi.fn(()=>new Promise<ExperimentResult>(resolve=>finish=resolve));
  const s=start({run});
  const pending=s.session.receive({type:'loogleCompare',id:s.board.id});
  s.session.setContext({live:()=>true,document:'a',step:{...step,goals:[goal('Q',{fresh:'Q'})]},run});
  finish(success);await pending;
  expect(s.board.rows[0].name).toBe('fresh');
  expect(s.board.rows[0].checks[0]).toBeUndefined();
  expect(run).toHaveBeenCalledTimes(1);
});
it('queries the index only on explicit submission and cancels stale requests',async()=>{
  let signal:AbortSignal|undefined;
  let finish!:(value:LoogleResult)=>void;
  const find=vi.fn((_query:string,s:AbortSignal,_std:boolean)=>new Promise<LoogleResult>(resolve=>{signal=s;finish=resolve;}));
  const s=start({find});
  await s.session.receive({type:'loogleQuery',query:'Nat.succ'});
  expect(find).not.toHaveBeenCalled();
  const pending=s.session.receive({type:'loogleFind',query:'Nat.succ'});
  expect(s.board.finding).toBe(true);
  expect(find.mock.calls[0][2]).toBe(true);
  await s.session.receive({type:'loogleQuery',query:'rule'});
  expect(signal?.aborted).toBe(true);
  finish({status:'ok',hits:[{name:'Unrelated',type:'Q'}]});await pending;
  expect(s.board.rows[0].name).toBe('rule');
  expect(s.board.finding).toBe(false);
  const again=s.session.receive({type:'loogleFind',query:'rule',stdOnly:false});
  expect(find.mock.calls[1][2]).toBe(false);
  await s.session.receive({type:'loogleCancel',id:s.board.id});
  expect(signal?.aborted).toBe(true);finish({status:'cancelled',hits:[]});await again;
  s.session.dispose();
});
it('batches current names, checks noncatalog identifiers and distinguishes missing imports',async()=>{
  vi.useFakeTimers();
  const inspect=vi.fn(async(names:string[])=>names.includes('Project.outside')?
    [{name:'Project.outside',binders:[],type:'Q',conclusion:'Q',local:false}]:[]);
  const s=start({inspect,find:async()=>({status:'ok',module:'Std',hits:[{name:'Not.loaded',type:'Q',doc:'<b>unsafe</b>'}]})});
  await s.session.receive({type:'loogleQuery',query:'Project.outside'});
  await vi.advanceTimersByTimeAsync(200);
  expect(s.board.rows[0].trials[0]).toBe('exact Project.outside');
  expect(inspect).toHaveBeenCalledTimes(1);
  await s.session.receive({type:'loogleFind',query:'"loaded"'});
  await vi.advanceTimersByTimeAsync(200);
  expect(s.board.notice).toContain('Std');
  expect(s.board.rows[0]).toMatchObject({name:'Not.loaded',trials:[],doc:'<b>unsafe</b>'});
  expect(s.board.rows[0].unavailable).toBeTruthy();
  s.session.dispose();
});
it('reports a fallback and keeps local results when the CLI is unavailable',async()=>{
  const s=start({find:async()=>({status:'unavailable',hits:[],message:'missing'})});
  await s.session.receive({type:'loogleFind',query:'rule'});
  expect(s.board.notice).toContain('missing');
  expect(s.board.rows[0].trials[0]).toBe('exact rule p');
});
it('separates changing evidence, solving a branch, rejection and timeouts',()=>{
  const before=[goal('b = c',{known:'a = c'})];
  const change=describeTrial({...success,closed:false,remainingGoals:[goal('b = c',{known:'b = c'})]},before);
  expect(change.lines.join(' ')).toMatch(/known : b = c.*exact known/);
  const branch=describeTrial({...success,remainingGoals:[goal('other')]},before);
  expect(branch.lines.join(' ')).toMatch(/其他目标.*other/);
  setLanguage('en');
  for(const status of ['rejected','timeout','error'] as const){
    const trial=describeTrial({...success,status},before);
    expect(trial.status).toBe(status);
    expect(trial.lines.join(' ')).not.toMatch(/verified|\p{Script=Han}/u);
  }
});

it('restores local results when the selected hypothesis has the same name as a library query',async()=>{
  const find=vi.fn(async()=>({status:'ok' as const,module:'Std',hits:[{name:'Library.rule',type:'Q'}]}));
  const s=start({find});
  await s.session.receive({type:'loogleFind',query:'rule'});
  expect(s.board.rows[0].name).toBe('Library.rule');
  await s.session.receive({type:'loogleQuery',query:'rule'});
  expect(s.board.rows[0]).toMatchObject({name:'rule',source:'local'});
  expect(s.board.notice).toBeFalsy();
  expect(find).toHaveBeenCalledOnce();
  expect(s.run).not.toHaveBeenCalled();
});
