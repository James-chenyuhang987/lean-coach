import { expect,it,vi } from 'vitest';
import { searchLemmas } from '../src/ui/search';
import type { AnalysisSnapshot } from '../src/core/types';
const mock=vi.hoisted(()=>({pick:vi.fn(),notice:vi.fn(),input:'加法交换律'}));
vi.mock('vscode',()=>({window:{
  showQuickPick:mock.pick,showInformationMessage:mock.notice,
  createQuickPick(){
    let type:(s:string)=>void,choose:()=>void,close:()=>void;
    return {items:[] as unknown[],get activeItems(){return this.items;},
      onDidChangeValue(f:typeof type){type=f;},onDidAccept(f:typeof choose){choose=f;},onDidHide(f:typeof close){close=f;},
      show(){type(mock.input);choose();},hide(){close();},dispose(){}};
  }
}}));
it('checks the name before trial and discards stale results after the user switches goals',async()=>{
  const snapshot={goals:[{type:'x + y = y + x',hypotheses:[]}]} as unknown as AnalysisSnapshot;
  const inspect=vi.fn(async(name:string)=>({name,lhs:'x + y',rhs:'y + x',type:'∀ x y, x + y = y + x',binders:[],conclusion:'',local:false}));
  let live=true;
  const ctx={snapshot,inspect,live:()=>live,check:vi.fn(async()=>{})};
  mock.pick.mockImplementationOnce(async items=>items[0]);
  await searchLemmas(ctx);
  expect(inspect).toHaveBeenCalledWith('add_comm');
  expect(ctx.check).toHaveBeenCalledWith('rw [add_comm]');
  mock.pick.mockImplementationOnce(async items=>{live=false;return items[0];});
  await searchLemmas(ctx);
  expect(ctx.check).toHaveBeenCalledTimes(1);
  expect(mock.notice).toHaveBeenCalledWith(expect.stringContaining('目标已变化'));
});
