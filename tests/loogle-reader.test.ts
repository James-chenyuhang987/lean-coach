import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExperimentRunner } from '../src/lean/runner';
import { testSettings } from '../scripts/config';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('../src/lean/environment',()=>({prepareHelper:async()=>({fingerprint:'test',version:'4.30.0',env:{}})}));
vi.mock('../src/lean/lsp',()=>({
  LeanServer:class {
    async start() {}
    async open() {return [];}
    rpc=rpc;
    dispose() {}
  }
}));
let runner:ExperimentRunner;
const doc=['file:///sample/Example.lean','example : True := by\n  trivial',{line:1,character:2}] as const;
const accepted={status:'accepted',closed:true,changed:true,remainingGoals:[]};
beforeEach(()=>{
  rpc.mockReset();
  runner=new ExperimentRunner('/sample','/extension','/cache',testSettings);
});
afterEach(()=>runner.dispose());

it('sends one bounded batch of distinct names at the mapped cursor and ignores foreign replies',async()=>{
  const lemma={type:'P',binders:[],conclusion:'P',local:true};
  rpc.mockResolvedValue([{...lemma,name:'h'},null,{...lemma,name:'unrequested'},{name:'bad'}]);
  const names=['h','h','bad','bad; sorry','Name.γ',...Array.from({length:25},(_,n)=>'h'+n)];
  expect(await runner.inspectReadingNames(...doc,names)).toEqual([{...lemma,name:'h'}]);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls[0][2]).toBe('LeanCoach.inspectReadingNames');
  expect(rpc.mock.calls[0][3]).toEqual({pos:{line:2,character:2},names:['h','bad','Name.γ',...names.slice(5,22)]});
});

it('passes structured actions to the reader RPC without passing any source strings',async()=>{
  rpc.mockResolvedValue(accepted);
  for(const [code,action,name,args,target] of [
    ['exact rule h₁ h₂','exact','rule',['h₁','h₂'],''],
    ['apply Nat.le_trans','apply','Nat.le_trans',[],''],
    ['rw [ab]','rewrite','ab',[],''],
    ['rw [← ab] at ac','reverse','ab',[],'ac']
  ] as const){
    expect(await runner.tryReadingStep(...doc,code)).toMatchObject({...accepted,candidate:code});
    expect(rpc.mock.calls.at(-1)?.[2]).toBe('LeanCoach.tryReadingStep');
    expect(rpc.mock.calls.at(-1)?.[3]).toEqual({pos:{line:2,character:2},action,name,args,target});
  }
});

it('refuses tactic sequences, term syntax and placeholders before starting a trial',async()=>{
  for(const code of ['by trivial','exact sorry','exact by exact h','exact h; exact p','exact h\n  trivial','apply _',
    'apply f p','exact f ?_','rw [h, k]','rw [h] at *','rw [← e] at h; skip','exact '+ 'x'.repeat(181)]) {
    const result=await runner.tryReadingStep(...doc,code);
    expect(result,code).toMatchObject({status:'rejected',closed:false,changed:false});
  }
  expect(rpc).not.toHaveBeenCalled();
});

it('does not treat a missing goal or timed-out trial as successful',async()=>{
  rpc.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('Timeout: rpc'));
  expect(await runner.tryReadingStep(...doc,'exact h')).toMatchObject({status:'error',closed:false});
  expect(await runner.tryReadingStep(...doc,'exact h')).toMatchObject({status:'timeout',closed:false});
});
