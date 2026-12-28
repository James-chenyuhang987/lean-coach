import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { reasoningBoard } from '../src/core/reasoning';
import type { BoxSpec, Diagnosis, HintViewModel } from '../src/core/types';
import { renderPanelHtml } from '../src/ui/html';

const box: BoxSpec = { usage:'goal', target:'(x + y) * z = x * z + y * z', inputs:[], output:'', assigned:{} };
const base = {eqLeft:'(x + y) * z', eqRight:'x * z + y * z', distributedFactor:'z', factorSide:'right', rwPattern:'?a * (?b + ?c)'};
const clean = (value: string) => value;
const problem = (facts: Diagnosis['facts'], id = 'rw.distributive_side') => ({rule:{id}, facts} as Diagnosis);

describe('proof-specific whiteboard', () => {
  it('keeps the actual rule visible and preserves factor order in either direction', () => {
    const right = reasoningBoard(problem(base), box, clean)!;
    expect(right.pattern).toBe(base.rwPattern);
    expect(right.check.question).toContain('z');
    expect(right.check.right).toBe('都在右边');
    expect(right.check.nudge).toContain('第一个乘积');
    expect(right.check.explanation).toContain('不会交换');
    const left = { eqLeft:'z * (x - y)', eqRight:'z * x - z * y', distributedFactor:'z', factorSide:'left' };
    const other = reasoningBoard(problem(left,'algebra.ring_identity'), {...box,target:left.eqLeft+' = '+left.eqRight}, clean)!;
    expect(other.check.right).toBe('都在左边');
    expect(other.pattern).toBeUndefined();
  });
  it('stays silent on missing, ambiguous, mismatched, or redacted information', () => {
    for (const patch of [{factorSide:''},{distributedFactor:''},{eqLeft:'stale'},{rwLocation:'multiple'}]) {
      expect(reasoningBoard(problem({...base,...patch} as Diagnosis['facts']),box,clean)).toBeUndefined();
    }
    expect(reasoningBoard(problem(base),box,value => value.replace('z','该假设'))).toBeUndefined();
    expect(reasoningBoard(problem(base,'unknown'),box,clean)).toBeUndefined();
  });
  it('distinguishes inverse position from taking the inverse of a product', () => {
    const facts={eqLeft:'x⁻¹ * x',eqRight:'1',targetIdentity:'inv',inverseSide:'left',
      rwPattern:'?a * ?a⁻¹',rwIdentityFamily:'inv',rwReverse:false};
    const result = reasoningBoard(problem(facts,'rw.identity_side'), {...box,target:'x⁻¹ * x = 1'},clean)!;
    expect(result.check.right).toBe('左边');
    expect(result.check.explanation).toContain('两种顺序');
    const product = {eqLeft:'y⁻¹ * x⁻¹', eqRight:'1 * (x * y)⁻¹',inverseFirst:'x',inverseLast:'y'};
    const order = reasoningBoard(problem(product,'algebra.group_identity'),{...box,target:'y⁻¹ * x⁻¹ = 1 * (x * y)⁻¹'},clean)!;
    expect(order.check.right).toBe('y⁻¹');
    expect(order.check.wrong).toBe('x⁻¹');
  });
  const view: HintViewModel = {sessionId:'a',status:'hint',title:'看原式',text:'位置',layer:1,lessonVersion:2,
    canAdvance:true,box,board:reasoningBoard(problem(base),box,clean)};
  it('escapes expressions, never attaches a story to an abstract board and hides stale boards',()=>{
    const value='</code><img src=x>';
    const html=renderPanelHtml({...view,board:{...view.board!,pattern:value,left:{label:'式子',value}}},'nonce','vscode:');
    expect(html).toContain('&lt;/code&gt;&lt;img src=x&gt;');
    expect(html).not.toContain(value);
    expect(html).not.toContain('id="open-everyday"');
    expect(html).not.toContain('data-story="askStory"');
    expect(renderPanelHtml({...view,status:'resolved'},'nonce','vscode:')).not.toContain('id="board"');
  });
  it('supports retries, keeps only indices across layers, and clears progress for a new lesson',()=>{
    let saved: any;
    const render = (current: HintViewModel) => {
      const control = (dataset: Record<string,string>) => {
        let click = () => {};
        return {dataset, hidden:true, setAttribute:vi.fn(),click:()=>click(),
          addEventListener: (_:string, fn:()=>void) => { click=fn; }};
      };
      const modes = [control({mode:'chat'}),control({mode:'board'})];
      const answers = [control({choice:'right'}),control({choice:'wrong'})];
      const results = [control({result:'right'}),control({result:'wrong'})];
      const board = { hidden:false,querySelectorAll:(s:string)=>s.includes('data-choice')?answers:results, querySelector:()=>null };
      const chat = {hidden:true};
      const html=renderPanelHtml(current,'nonce','vscode:');
      const script=html.match(/<script nonce="nonce">([\s\S]*?)<\/script>/)![1];
      runInNewContext(script,{
        document:{ querySelectorAll:(s:string)=>s.includes('data-mode')?modes:[],querySelector:()=>null,
          getElementById:(id:string)=>id==='board'?board:id==='coach-chat'?chat:null },
        acquireVsCodeApi:()=>({getState:()=>saved,setState:(state:unknown)=>{saved=structuredClone(state);}}),
      });
      return {modes,answers,results,board};
    };
    const first=render(view);
    first.answers[1].click();
    expect(first.results.map(x=>x.hidden)).toEqual([true,false]);
    first.answers[0].click();
    expect(first.results.map(x=>x.hidden)).toEqual([false,true]);
    first.modes[0].click();
    expect(JSON.stringify(saved)).not.toContain('x + y');
    const next=render({...view,layer:2,trialVersion:3});
    expect(next.board.hidden).toBe(true);
    next.modes[1].click();
    expect(next.results[0].hidden).toBe(false);
    expect(render({...view,lessonVersion:4}).results.every(x=>x.hidden)).toBe(true);
    expect(render({...view,sessionId:'another'}).results.every(x=>x.hidden)).toBe(true);
  });
});
