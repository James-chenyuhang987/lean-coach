import { expect, it } from 'vitest';
import { debugCandidates, milIssue } from '../src/core/mil';
import { debugInfo, defaults, recommended, record } from '../src/core/debug';
import { renderInspection } from '../src/ui/inspection';
import type { AnalysisSnapshot, HintViewModel } from '../src/core/types';

const panel: HintViewModel={sessionId:'',layer:1,title:'',text:'',canAdvance:false,status:'hint',mode:'debug',trialAfter:2};
function example(extra: AnalysisSnapshot['facts'] = {}): AnalysisSnapshot {
  const point = {line:1,character:2};
  const range = {start:point,end:point};
  return {
    source:'example\n  exact h', position:point, uri:'file:///Example.lean', documentVersion:1,
    projectRoot:'', environmentFingerprint:'', tactic:'exact h', tacticRange:range,
    diagnostic:{severity:1,range,message:'Type mismatch'}, lemmas:[],
    goals:[{id:'g',type:'x ∈ s ∪ t',hypotheses:[{name:'h',type:'x ∈ t',form:'Membership.mem'}]}],
    facts:{hasDiagnostic:true,goalForm:'Membership.mem',goalPenultimateForm:'Union.union',goalHead:'Or',...extra},
  };
}
it('keeps the original set notation even when Lean reduces membership to Or',()=>{
  const s=example();
  expect(milIssue(s)).toBe('member');
  expect(debugInfo(s,undefined,{rows:[],prefs:defaults}).why).toContain('并集');
  expect(debugCandidates(s,undefined,2).map(c=>c.code)).toEqual(['left; assumption','right; assumption']);
  expect(milIssue(example({goalPenultimateForm:'List.cons'}))).toBeUndefined();
});
it('never runs course tactics on unrelated, unsupported or healthy input',()=>{
  const unsupported: AnalysisSnapshot['facts'][] = [{hasDiagnostic:false},{directTermProof:true},{rwTerm:'h'},{simpLocation:'hypothesis'},
    {simpCanReplay:false},{implicationKind:'converse'}];
  for(const facts of unsupported) expect(debugCandidates(example(facts),undefined,8)).toEqual([]);
  const s=example();
  s.diagnostic.severity=2;
  expect(debugCandidates(s,undefined,8)).toEqual([]);
  s.diagnostic.severity=1;
  s.tacticRange=undefined;
  expect(debugCandidates(s,undefined,8)).toEqual([]);
});
it('does not infer an error from an unrelated equivalence or replay arbitrary names',()=>{
  const s=example({goalForm:'Eq',goalHead:'Eq',goalPenultimateForm:'',subjectTerm:'h'});
  s.goals[0].hypotheses.push({name:'bad; sorry',form:'Iff',type:'A ↔ B'});
  expect(milIssue(s)).toBeUndefined();
  s.facts.goalHead='Iff';
  expect(debugCandidates(s,undefined,8).some(c=>c.code.includes('bad'))).toBe(false);
});
it('preserves budgets, avoids shadowing locals and only ranks successful candidates',()=>{
  const s=example({goalForm:'Function.Injective',goalHead:'forall'});
  expect(debugCandidates(s,undefined,1).map(c=>c.code)).toEqual(['intro x y h₁']);
  const checks: HintViewModel['checks']=[{code:'intro x y h₁',candidate:'mil.injective.0',
    status:'timeout',durationMs:5000,closed:true,changed:true,remainingGoals:[],block:false}];
  expect(recommended(checks)).toBeUndefined();
  const html=renderInspection({...panel,checks});
  expect(html).not.toContain('intro x y h₁');
});
it('records distinct course issues without storing Lean source and honors hidden suggestions',()=>{
  const memory={prefs:{...defaults,reveal:false},rows:[]};
  const s=example();
  const first=record(memory,'one',s);
  expect(first?.issue).toBe('member');
  const view=debugInfo(s,undefined,memory);
  expect(view.recall).toContain('集合的成员条件');
  expect(JSON.stringify(memory)).not.toContain('x ∈ t');
  const html=renderInspection({...panel,debug:view,
    checks:[{candidate:'mil.member.1',code:'right; assumption',status:'accepted',closed:true,
      changed:true,remainingGoals:[],durationMs:1,block:false}]});
  expect(html).toContain('查看推荐改法');
  expect(html).toContain('保留上一步');
  expect(html).not.toContain('id="applyRepair"');
});
