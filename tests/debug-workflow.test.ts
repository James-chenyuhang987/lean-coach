import { expect, it } from 'vitest';
import { alternatives, debugInfo, defaults, errors, rankedRepairs, record, type Memory } from '../src/core/debug';
import { drills } from '../src/core/drills';
import { renderDrill } from '../src/ui/drill';
import { renderInspection } from '../src/ui/inspection';
import { memoryHtml } from '../src/ui/memory';
import type { AnalysisSnapshot, HintViewModel } from '../src/core/types';

type Check = NonNullable<HintViewModel['checks']>[number];
function result(code:string, overrides:Partial<Check>={}):Check {
  return {code,candidate:'probe',status:'accepted',durationMs:2,changed:true,closed:true,remainingGoals:[],block:false,...overrides};
}
const primary=result('rw [Nat.add_zero]',{candidate:'rw_sibling'});
const checks=[result('rfl'),primary,result('simp')];
const view:HintViewModel={mode:'debug',sessionId:'a',status:'hint',layer:1,title:'',text:'',canAdvance:false,checks,trialVersion:1,canApply:true};
it('keeps only two different single-line complete alternatives and never reorders the checks',()=>{
  const candidates=[...checks,result('rfl '),result('skip',{changed:false,closed:false}),
    result('sorry'),result('admit'),result('fail_if_success rfl'),result('a',{status:'rejected'}),
    result('b',{block:true}),result('c',{status:'timeout'}),result('d',{status:'error'}),
    result('e',{closed:false,remainingGoals:[{id:'g',type:'P',hypotheses:[]}]}),result('f\ng'), result('decide')];
  const ranked=rankedRepairs(candidates);
  expect(ranked[0]).toBe(primary);
  expect(alternatives(ranked).map(c=>c.code)).toEqual(['rfl','simp']);
  expect(candidates[0].code).toBe('rfl');
  expect(alternatives([{...primary,block:true}, ...checks])).toEqual([]);
});
it('offers alternatives only for editable trials, apart from the single guarded Apply action',()=>{
  const html=renderInspection(view);
  expect(html).toContain('Nat.add_zero 匹配右边的零');
  expect(html.match(/id="applyRepair"/g)).toHaveLength(1);
  expect(html).toContain('data-pick="rfl"');
  expect(renderInspection({...view,trialVersion:undefined})).not.toContain('data-pick');
  const pending=renderInspection({...view,trialAfter:3,canApply:false,checks:[result('intro hp',
    {closed:false,remainingGoals:[{id:'1',type:'P',hypotheses:[]}]})]});
  expect(pending).toContain('保留上一步');
  expect(pending).toContain('还剩 1 个目标');
  expect(pending).not.toMatch(/能完成当前目标|其他已验证写法|applyRepair/);
});
it('nests all choices in the hidden suggestion and escapes dynamic code',()=>{
  const html=renderInspection({...view,debug:{issue:'side',title:'',why:'',prefs:{...defaults,reveal:false}},
    checks:[primary,result('exact "<script>"')]});
  const folded=html.match(/<details class="suggestion">([\s\S]*?)<\/section><\/details>/)![1];
  expect(folded).toContain('应用修改');
  expect(folded).toContain('data-pick="exact &quot;&lt;script&gt;&quot;"');
  expect(html).not.toContain('<script>');
});
it('covers every named category and never invents an exercise for unclassified input',()=>{
  for (const issue of Object.keys(errors) as Array<keyof typeof errors>) {
    const html=renderDrill({issue});
    if(issue==='other') expect(html).toBe('');
    else {
      expect(html.match(/data-drill="yes"/g)).toHaveLength(1);
      expect(html.match(/data-drill="no"/g)).toHaveLength(1);
      expect(html).toContain('aria-live="polite"');
    }
  }
  for (const d of Object.values(drills)) expect(d.answer).not.toBe(d.distractor);
});
it('distinguishes intersection from union for recall and renders the right drill in history',()=>{
  const m:Memory={rows:[],prefs:{...defaults}};
  const s={facts:{goalForm:'Membership.mem',goalPenultimateForm:'Inter.inter',goalHead:'And',hasDiagnostic:true},
    diagnostic:{severity:1,message:'private'},goals:[{hypotheses:[],type:'private'}],tacticRange:{}} as unknown as AnalysisSnapshot;
  const entry=record(m,'first',s)!;
  entry.fixed=true;
  expect(entry.variant).toBe('intersection');
  const info=debugInfo(s,undefined,m);
  expect(info.recall).toContain('交集的两个条件');
  expect(renderInspection({...view,debug:info})).toContain('上次也遇到过');
  expect(memoryHtml(m,'nonce','0.6.3',entry)).toContain('x ∈ s ∩ t');
  expect(JSON.stringify(m)).not.toContain('private');
  m.prefs.recall=false;
  expect(debugInfo(s,undefined,m).recall).toBeUndefined();
  m.prefs.recall=true;
  s.facts.goalPenultimateForm='Union.union';
  expect(debugInfo(s,undefined,m).recall).toBeUndefined();
  expect(renderDrill(debugInfo(s,undefined,m))).toContain('x ∈ s ∪ t');
});
