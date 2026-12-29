import { expect, it } from 'vitest';
import { lookup, trialsFor } from '../src/core/search';
import { reviewQueue, schedule } from '../src/core/review';
import { debugInfo, defaults, type Entry, type Memory } from '../src/core/debug';
import { adaptHelper } from '../src/lean/environment';
import type { AnalysisSnapshot, LemmaInfo } from '../src/core/types';
import { goalFlow } from '../src/ui/flow';
import { memoryHtml } from '../src/ui/memory';
import { renderInspection } from '../src/ui/inspection';

const s={goals:[{type:'a + 0 = a',hypotheses:[{name:'a',type:'Nat'}]}],facts:{diagnosticKind:'type_mismatch'},
  diagnostic:{message:'Type mismatch',severity:1},source:'',lemmas:[]} as unknown as AnalysisSnapshot;
const at=Date.now();
const sample:Entry={issue:'mismatch',topic:'exact',key:'sample',at,fixed:false};
const create=():Memory=>({prefs:{...defaults},rows:[{...sample}]});
it('adapts APIs independently, without forcing an unknown build or changing the original helper',()=>{
  const original='RequestM.findCmdParsedSnap doc pos (← doc.diagnosticsRef.get)';
  expect(adaptHelper(original,'other error')).toBe(original);
  expect(adaptHelper(original,'diagnosticsRef')).toContain('RequestM.findCmdParsedSnap');
  expect(adaptHelper(original,'Lean.Server.RequestM.findCmdParsedSnap diagnosticsRef')).toContain('doc.collectCurrentDiagnostics');
});
it('ranks names by goal and Chinese phrases and searches local conditions',()=>{
  expect(lookup('',s)[0].name).toBe('Nat.add_zero');
  expect(lookup('乘法交换律')[0].name).toBe('mul_comm');
  expect(lookup('怎么证明平方非负')[0].name).toBe('sq_nonneg');
  expect(lookup('Nat.add_comm')[0].name).toBe('Nat.add_comm');
  expect(lookup('当前条件',s)[0].name).toBe('a');
  expect(lookup('xyznotfound')).toEqual([]);
});
it('offers only simple names with no sorry dependencies',()=>{
  const lemma={lhs:'a',rhs:'b'} as LemmaInfo;
  expect(trialsFor('Nat.add_zero',lemma)).toContain('rw [← Nat.add_zero]');
  expect(trialsFor('h; admit',lemma)).toEqual([]);
  expect(trialsFor('h',{...lemma,hasSorry:true})).toEqual([]);
});
it('keeps the memory schedule separate from diagnostics and restarts when a new error occurs',()=>{
  const m=create(), day=86400000;
  expect(schedule(m,'wrong',at,false,at)).toBe(false);
  expect(schedule(m,'sample',at,false,at)).toBe(true);
  expect(schedule(m,'sample',at,false,at)).toBe(false);
  expect(reviewQueue(m,at)[0]).toMatchObject({due:at+day,days:3});
  expect(schedule(m,'sample',at,false,at+day)).toBe(true);
  expect(reviewQueue(m,at+day)[0]).toMatchObject({due:at+4*day,days:7});
  expect(schedule(m,'sample',at,true,at+4*day)).toBe(true);
  expect(reviewQueue(m,at+4*day)[0]).toMatchObject({due:at+5*day,days:1});
  expect(m.rows).toHaveLength(1);
  expect(m.rows[0].fixed).toBe(false);
  m.rows.push({...sample,at:at+4*day+1});
  expect(reviewQueue(m,at+4*day+1)[0].due).toBe(at+4*day+1);
  m.prefs.enabled=false;
  expect(reviewQueue(m)).toEqual([]);
  expect(memoryHtml(m,'nonce')).not.toContain('class="task today"');
  expect(schedule(m,'sample',at,true,at+5*day)).toBe(false);
});
it('changes coaching with confirmed fixes and never uses paused memory',()=>{
  const m=create();
  expect(debugInfo(s,undefined,m).coaching).toBe('repeat');
  m.rows.push({...sample,key:'two'});
  expect(debugInfo(s,undefined,m).coaching).toBe('stuck');
  m.rows[1].fixed=true;
  expect(debugInfo(s,undefined,m).coaching).toBe('revisit');
  m.prefs.recall=false;
  expect(debugInfo(s,undefined,m).coaching).toBeUndefined();
});
it('shows split goals and introduced hypotheses, escaping user data',()=>{
  const html=goalFlow({before:s.goals,after:[{id:'p',type:'<P>',hypotheses:[{name:'hp',type:'P'}]},{id:'q',type:'Q',hypotheses:[]}]},'constructor');
  expect(html).toContain('1 → 2');
  expect(html).toContain('hp : P');
  expect(html).toContain('&lt;P&gt;');
  expect(html).not.toContain('<P>');
});
it('includes timeout costs and shows the most expensive experiment first in the summary',()=>{
  const check={candidate:'a',changed:false,closed:false,remainingGoals:[],block:false};
  const html=renderInspection({mode:'engineer',sessionId:'t',status:'hint',title:'',text:'',layer:1,canAdvance:false,
    checks:[{...check,status:'rejected',durationMs:4,code:'fast'},{...check,status:'timeout',durationMs:80,code:'slow'}]});
  expect(html).toContain('累计 84 ms');
  expect(html).toContain('超时或异常 1 次');
  expect(html.indexOf('slow')).toBeLessThan(html.indexOf('fast'));
});
