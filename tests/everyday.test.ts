import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { everydayExercise } from '../src/core/everyday';
import { classify, diagnose, loadRules } from '../src/core/rules';
import { composeHint } from '../src/core/hints';
import { generateCandidates } from '../src/core/candidates';
import { renderPanelHtml } from '../src/ui/html';
import type { AnalysisSnapshot, BoxSpec, Diagnosis, Rule, ExperimentPort } from '../src/core/types';

let rules: Rule[];
beforeAll(async () => { rules = await loadRules(resolve('rules')); });
const box: BoxSpec = { usage:'goal', target:'Wet', output:'', inputs:[], assigned:{} };
function scenario(kind: 'premise' | 'converse'): AnalysisSnapshot {
  const position = { line:2, character:2 };
  return {
    uri:'file:///course/Test.lean', position, documentVersion:12, source:'secret', projectRoot:'/course', environmentFingerprint:'env',
    tactic:'exact rainRule', diagnostic:{range:{start:position,end:position},severity:1,message:'Type mismatch'},
    goals:[{ id:'one', type:kind === 'converse' ? 'Wet → Rain' : 'Wet', hypotheses:[
      { name:'Rain',type:'Prop' }, { name:'Wet',type:'Prop' }, { name:'rainRule',type:'Rain → Wet' }
    ] }], lemmas:[], facts:{tacticKind:'exact',diagnosticKind:'type_mismatch',subjectTerm:'rainRule',
      matchStatus:'mismatch',subjectType:'Rain → Wet',implicationInput:'Rain',implicationOutput:'Wet',implicationKind:kind},
  };
}
function diagnosis(s: AnalysisSnapshot, id: string): Diagnosis {
  return { signature:classify(s)!, facts:s.facts, rule:rules.find(r=>r.id===id), evidence:[] };
}
const port: ExperimentPort = {experiment:vi.fn(),inspectName:vi.fn()};
describe('everyday lessons',()=>{
  it('requires Lean evidence beyond a rule id for every built-in lesson',()=>{
    const s = scenario('premise');
    delete s.facts.implicationKind;
    expect(rules.length).toBeGreaterThanOrEqual(37);
    for (const rule of rules) expect(everydayExercise(s,diagnosis(s,rule.id),box), rule.id).toBeUndefined();
  });

  it.each([
    ['simp.remaining_conjunction', {andLeft:'P',andRight:'Q'}, '两边'],
    ['simp.remaining_forall', {forallNat:true}, '任意'],
  ] as const)('only teaches the selected logical connective for %s',(id,facts,answer)=>{
    const s = scenario('premise');
    s.facts={...facts};
    const lesson=everydayExercise(s,diagnosis(s,id),box)!;
    expect(lesson.transfer.right).toContain(answer);
    expect(lesson.scope).toContain(id.endsWith('forall') ? '无限' : '分别');
    expect(new Set(lesson.story.words).size).toBe(4);
    for(const q of [lesson.story,lesson.transfer]) {
      expect(q.right).not.toEqual(q.wrong);
      expect(q.question).toMatch(/？/);
      expect(q.nudge.length).toBeGreaterThan(5);
    }
    expect(JSON.stringify(lesson)).not.toMatch(/rainRule|secret|\b(?:apply|exact|rw|simp|sorry|rfl)\b/);
    expect(lesson.allowSwap === true).toBe(id.endsWith('conjunction'));
  });

  it('maps the student’s own letters to the weather example and keeps the premise as next goal',async()=>{
    const s=scenario('premise');
    const d=diagnosis(s,'term.missing_arguments');
    for(const n of [1,2,3]){
      const view=await composeHint(s,d,n,port);
      expect(view.everyday?.implication).toEqual({premise:'Rain',conclusion:'Wet'});
      expect(view.everyday?.transfer.right).toBe('Rain');
      expect(view.everyday?.story.right).toBe('现在地面是湿的');
      expect(view.why).not.toMatch(/下过雨|地面/);
      expect(view.board?.check.right).toBe('⊢ Rain');
      expect(view.everyday?.version).toBe(12);
      const html=renderPanelHtml(view,'test','vscode:');
      expect(html).toContain('id="open-everyday"');
      expect(html).toContain('同桌对话');
      expect(html.includes('id="first-reply"')).toBe(n===1);
      expect(html).not.toContain('apply rainRule');
      expect(html).not.toContain('exact rainRule');
      expect(html).not.toContain('secret');
      expect(html).not.toContain('unsafe-inline');
    }
  });

  it('compares the two directions from Lean facts, independently of a possible proof of the converse',async()=>{
    const s=scenario('converse'), sig=classify(s)!;
    expect(generateCandidates(s,sig)).toEqual([]);
    const d=diagnose(s,sig,[],rules);
    expect(d.inputIssue).toBe('implication_converse');
    const v=await composeHint(s,d,2,port);
    expect(v.box).toMatchObject({pattern:'Rain → Wet',target:'Wet → Rain'});
    expect(v.everyday?.transfer.right).toContain('反方向');
    expect(v.everyday?.opening?.right).toBe('Wet');
    expect(v.everyday?.story.words).toEqual(['如果','刚才下过雨','那么','现在地面是湿的']);
    expect(v.everyday?.story.nudge).toContain('洒水车');
    expect(v.board?.check.right).toBe('Wet');
    expect(v.canAdvance).toBe(true);
    expect((await composeHint(s,d,3,port)).canAdvance).toBe(false);
  });

  it('points to a matching assumption only when the student actually has one',()=>{
    const s=scenario('premise');
    const d=diagnosis(s,'term.missing_arguments');
    const noProof=everydayExercise(s,d,box)!;
    expect(noProof.transfer.explanation).toContain('⊢ Rain');
    s.goals[0].hypotheses.push({name:'proofOfRain',type:'Rain'});
    const withProof=everydayExercise(s,d,box)!;
    expect(withProof.transfer.explanation).toContain('冒号后面正好是 Rain');
    expect(JSON.stringify(withProof)).not.toContain('proofOfRain');
  });

  it.each([true,false])('keeps the grouping story and the Lean direction in sync, moving right = %s', right=>{
    const s=scenario('premise');
    const d=diagnosis(s,'rw.reverse_direction');
    const focus=right?'x + y + z':'x + (y + z)';
    const actual={...box,target:focus+' = a',focus};
    Object.assign(d.facts,{rwTerm:'Nat.add_assoc',rwReverse:right,eqNat:true,goalOperation:'add',
      rwLocation:'goal',eqLeft:focus,addGrouping:right?'left':'right'});
    const e=everydayExercise(s,d,actual)!;
    expect(e.story.words[3]).toBe(right ? '先数后两摞' : '先数前两摞');
    expect(e.transfer.right).toBe(right ? '后两项' : '前两项');
    const variations: Diagnosis['facts'][] = [{eqNat:false},{rwTerm:'Nat.mul_assoc'},{rwLocation:'hypothesis'},{rwReverse:!right}];
    for (const changed of variations) {
      expect(everydayExercise(s,{...d,facts:{...d.facts,...changed}},actual)).toBeUndefined();
    }
  });

  it.each(['rw.orientation_mismatch','rw.identity_side'])('teaches adding zero with a matching Nat target for %s', id=>{
    const s=scenario('premise');
    const d=diagnosis(s,id);
    Object.assign(d.facts,{literal:'0',position:'加号右边',eqNat:true,eqLeft:'a + 0',targetIdentity:'zero',goalOperation:'add',rwLocation:'goal'});
    const actual={...box,target:'a + 0 = a',focus:'a + 0'};
    const e=everydayExercise(s,d,actual)!;
    expect(e.transfer.setup).toContain('a + 0');
    expect(e.transfer.right).toBe('右边');
    expect(e.transfer.wrong).toBe('左边');
    expect(everydayExercise(s,d,box)).toBeUndefined();
    d.facts.eqNat=false;
    expect(everydayExercise(s,d,actual)).toBeUndefined();
  });

  it('does not infer causation from a pretty printed type, a function or a failed inspection',()=>{
    const s=scenario('converse');
    delete s.facts.implicationKind;
    expect(diagnose(s,classify(s)!,[],rules).inputIssue).toBeUndefined();
    expect(everydayExercise(s,diagnosis(s,'term.missing_arguments'),box)).toBeUndefined();
    s.facts.implicationKind='converse';
    delete s.facts.matchStatus;
    expect(diagnose(s,classify(s)!,[],rules).inputIssue).toBeUndefined();
    expect(everydayExercise(s,diagnosis(s,'term.reversed_relation'),box)).toBeUndefined();
  });

  it('does not reuse a stale exercise or execute returned markup',async()=>{
    const s=scenario('premise');
    const view=await composeHint(s,diagnosis(s,'term.missing_arguments'),1,port);
    const story={...view.everyday!.story, question:'</script><img src=x>'};
    view.storyRequest={status:'ready',story,id:'<test>'};
    const html=renderPanelHtml(view,'test','vscode:');
    expect(html).toContain('&lt;/script&gt;&lt;img src=x&gt;');
    expect(html).not.toContain('<img src=x>');
    for(const status of ['analyzing','cancelled','error','resolved','unknown','idle'] as const){
      expect(renderPanelHtml({...view,status},'test','vscode:')).not.toContain('id="everyday"');
    }
  });
});
