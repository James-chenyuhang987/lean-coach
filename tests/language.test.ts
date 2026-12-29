import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {resolveLanguage, setLanguage} from '../src/i18n';
import {defaults, debugInfo, issueLabel, type Memory} from '../src/core/debug';
import {drills, type DrillKey} from '../src/core/drills';
import {diagnoses, feedback, variants} from '../src/core/english';
import {lookup} from '../src/core/search';
import type {AnalysisSnapshot, HintViewModel} from '../src/core/types';
import {renderPanelHtml} from '../src/ui/html';
import {memoryHtml} from '../src/ui/memory';
import {renderDrill} from '../src/ui/drill';
import {requestModelSuggestion} from '../src/model/client';
import {matchesProblem} from '../src/model/relevance';
import manifest from '../package.json';
import en from '../package.nls.json';
import zh from '../package.nls.zh-cn.json';

beforeEach(()=>setLanguage('en'));
afterEach(()=>{setLanguage('zh-CN');vi.unstubAllGlobals();});
const snap = {diagnostic:{message:'rewrite failed',severity:1},facts:{diagnosticKind:'rw_pattern_not_found',rwPattern:'0 + a'},
  goals:[{type:'a + 0 = a',hypotheses:[]}]} as unknown as AnalysisSnapshot;
const memory:Memory={prefs:{...defaults},rows:[{key:'one',topic:'其他',issue:'pattern',at:Date.now(),fixed:true}]};

it('follows the editor language unless explicitly overridden and ships both native catalogs',()=>{
  for (const host of ['zh','zh-CN','zh-TW','ZH_hant']) expect(resolveLanguage('auto',host)).toBe('zh-CN');
  expect(resolveLanguage('auto','en-GB')).toBe('en');
  expect(resolveLanguage('en','zh-CN')).toBe('en');
  expect(resolveLanguage('zh-CN','en')).toBe('zh-CN');
  expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
  for(const [,key] of JSON.stringify(manifest).matchAll(/%([\w.]+)%/g)) {
    expect(en).toHaveProperty([key]);
    expect(zh).toHaveProperty([key]);
  }
});
it('provides English labels and feedback for all issues and drills without changing stored keys',()=>{
  expect(Object.keys(feedback).sort()).toEqual(Object.keys(drills).sort());
  for(const key of Object.keys(drills) as DrillKey[]) {
    const item = key in variants ? {issue:'member' as const,variant:key as keyof typeof variants} : {issue:key as keyof typeof diagnoses};
    const html=renderDrill(item);
    expect(html).toContain('Try again.');
    expect(html).toContain('Correct.');
    expect(html+issueLabel(item)).not.toMatch(/\p{Script=Han}/u);
  }
  expect(JSON.stringify(diagnoses)).not.toMatch(/\p{Script=Han}/u);
  const before=JSON.stringify(memory);
  const html=memoryHtml(memory,'n','0.8.0');
  expect(html).toContain('Learning memory');
  expect(html).toContain('No matching term');
  expect(html).toContain('Other');
  expect(html.replaceAll('topic-其他','')).not.toMatch(/\p{Script=Han}/u);
  expect(debugInfo(snap,undefined,memory).recall).toContain('1 confirmed fixed');
  setLanguage('zh-CN');
  expect(memoryHtml(memory,'n')).toContain('改写找不到对应项');
  expect(JSON.stringify(memory)).toEqual(before);
});
it('translates panels and diagrams but leaves Chinese identifiers and Lean messages intact and escaped',()=>{
  const view:HintViewModel={status:'hint',sessionId:'test',layer:1,title:'',text:'',canAdvance:false,
    source:{label:'引理.lean',line:9},canRevealSource:true,canApply:true,canAskModel:true,
    currentTactic:'exact 设置',originalDiagnostic:'未知名称 <设置>',debug:debugInfo(snap,undefined,memory),
    trialVersion:2,box:{usage:'goal',inputs:[],targetLabel:'正在改写的假设 假设甲',target:'设置 = 设置',assigned:{},output:''},
    checks:[{candidate:'rw',code:'rw [Nat.add_zero]',status:'accepted',closed:true,changed:true,remainingGoals:[],durationMs:10,block:false}]};
  for (const mode of ['debug','engineer'] as const){
    const html=renderPanelHtml({...view,mode},'test','');
    for(const word of ['lang="en"','exact 设置','未知名称 &lt;设置&gt;','引理.lean','Line 9','Rewriting hypothesis 假设甲','Try a step','Original Lean error'])
      expect(html).toContain(word);
    expect(html).toContain(mode==='debug'?'Apply fix':'Lean checks');
    expect(html).not.toMatch(/为什么会报错|已修复|目标变化图|请 AI 解释|我的学习记忆|查引理/);
  }
  const status=renderPanelHtml({...view,status:'analyzing',text:'正在用 Lean 检查第 2 / 3 项对照实验。'},'test','');
  expect(status).toContain('Checking candidate 2 of 3');
});
it('searches both vocabularies in either locale while preserving local identifiers',()=>{
  expect(lookup('commutative addition')[0].name).toBe('add_comm');
  expect(lookup('square non-negative').some(x=>x.name==='sq_nonneg')).toBe(true);
  expect(lookup('加法交换律')[0].purpose).toContain('addition');
  setLanguage('zh-CN');
  expect(lookup('commutative addition')[0].purpose).toContain('加法交换律');
});
it('requests concise English AI help with the same history and visibility limits',async()=>{
  const stub=vi.fn(async (_url:unknown,_options:RequestInit)=>new Response(JSON.stringify({
    choices:[{message:{content:'The rule looks for zero on the left. Check the rewrite pattern.'}}]
  })));
  vi.stubGlobal('fetch',stub);
  await requestModelSuggestion({model:'test',endpoint:'http://localhost:8080'},{
    code:'rw [Nat.zero_add]',diagnostic:'rewrite failed',currentHint:'private hint'
  },undefined,1000,{plain:true,visual:true,recall:'2 prior diagnoses',coaching:'stuck'});
  const {messages}=JSON.parse(String(stub.mock.calls[0][1].body));
  expect(messages[0].content).toMatch(/plain English/);
  expect(messages[0].content).toMatch(/different angle/);
  expect(messages[1].content).toContain('2 prior diagnoses');
  expect(messages[1].content).not.toContain('private hint');
  expect(matchesProblem({code:'#check (x',diagnostic:"unexpected end of input; expected ')'"},['Close the parenthesis.'])).toBe(true);
});
