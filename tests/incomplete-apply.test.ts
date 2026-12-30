import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../src/i18n';
import { debugInfo, defaults, recommended } from '../src/core/debug';
import { diagnosticHint } from '../src/core/diagnostic-hints';
import { completeApply, followingApply, incompleteApply, upstreamApply } from '../src/core/incompleteApply';
import { debugCandidates } from '../src/core/mil';
import type { AnalysisSnapshot, ExperimentResult, Range } from '../src/core/types';
import { replaceRange } from '../src/lean/source';
import { renderInspection } from '../src/ui/inspection';

const range = (line: number, end: number, last = line):Range => ({
  start:{line,character:2}, end:{line:last,character:end}
});
const tactic = 'apply -- keep\n  apply inf_le_right';
const source = 'example : x ⊓ y = y ⊓ x := by\r\n  apply le_antisymm\r\n  ' +
  tactic.replace('\n','\r\n')+'\r\n  apply inf_le_left\r\n  apply le_inf\r\n  apply inf_le_right\r\n  apply inf_le_left\r\n';
const s:AnalysisSnapshot = {
  uri:'file:///proof.lean', projectRoot:'/', environmentFingerprint:'env', documentVersion:5,
  position:{line:3,character:2}, source, tactic, tacticRange:range(2,20,3),
  declarationRange:{start:{line:0,character:0},end:{line:7,character:19}},
  diagnostic:{message:'Unknown identifier `apply`',range:range(3,7),severity:1},
  goals:[{id:'one',type:'x ⊓ y ≤ y ⊓ x',hypotheses:[]}],lemmas:[],
  facts:{hasDiagnostic:true,diagnosticKind:'unknown',tacticKind:'apply',goalForm:'LE.le'}
};
const later:AnalysisSnapshot = {...s,position:{line:4,character:2}, tactic:'apply inf_le_left',tacticRange:range(4,19),
  diagnostic:{message:'Tactic `apply` failed: could not unify',range:range(4,19),severity:1},
  facts:{...s.facts,diagnosticKind:'type_mismatch'}};
const result:ExperimentResult = {candidate:'complete_apply',status:'accepted',closed:true,changed:true,
  remainingGoals:[],durationMs:20,declarationPassed:true};
afterEach(()=>setLanguage('zh-CN'));
it('replays only the standalone apply and preserves comments, CRLF and the following tactics',()=>{
  expect(followingApply(tactic)).toBe('apply inf_le_right');
  const [candidate] = debugCandidates(s,undefined,1);
  expect(candidate.code).toBe('apply le_inf');
  const edit = candidate.replacement!;
  expect(replaceRange(source,edit.range,edit.text)).toBe(source.replace('apply --','apply le_inf --'));
  expect(debugCandidates(s,undefined,0)).toEqual([]);
  expect(completeApply({...s,goals:[{...s.goals[0],type:'u ⊔ v ≤ v ⊔ u'}]})?.code).toBe('apply sup_le');
  expect(completeApply({...s,facts:{...s.facts,goalForm:'And'}})?.code).toBe('apply And.intro');
});
it('does not rewrite valid multiline terms, unassociated errors, stale documents or other names',()=>{
  for(const code of ['apply\n  le_inf','apply h\n  apply f','apply\n  applyLater h','-- apply\n  apply h']) {
    expect(followingApply(code)).toBeUndefined();
  }
  for(const changed of [
    {...s,source:source.replace('apply --','apply h --')},
    {...s,facts:{...s.facts,hasDiagnostic:false}},
    {...s,diagnostic:{...s.diagnostic,range:range(2,7)}},
    {...s,diagnostic:{...s.diagnostic,message:'Unknown identifier `inf_le_right`'}}
  ]) expect(incompleteApply(changed)).toBeUndefined();
  expect(completeApply({...s,declarationRange:undefined})).toBeUndefined();
  expect(completeApply({...s,goals:[]})).toBeUndefined();
});
it('redirects the later error only if the exact same declaration passes',async()=>{
  const signal = new AbortController().signal;
  const read = vi.fn(async()=>s);
  const experiment = vi.fn(async()=>result);
  const port = {experiment,inspectName:vi.fn()};
  const upstream = await upstreamApply(later,read,port,signal);
  expect(read).toHaveBeenCalledWith({line:2,character:2});
  expect(upstream?.snapshot.relatedDiagnostic).toEqual(later.diagnostic);
  expect(upstream?.candidate.code).toEqual('apply le_inf');
  for(const bad of [{...result,declarationPassed:false},{...result,status:'timeout' as const}]) {
    experiment.mockResolvedValueOnce(bad);
    expect(await upstreamApply(later,read,port,signal)).toBeUndefined();
  }
  read.mockResolvedValueOnce({...s,documentVersion:4});
  expect(await upstreamApply(later,read,port,signal)).toBeUndefined();
  read.mockResolvedValueOnce({...s,declarationRange:range(2,20,3)});
  expect(await upstreamApply(later,read,port,signal)).toBeUndefined();
  read.mockResolvedValueOnce({...s,environmentFingerprint:'changed'});
  expect(await upstreamApply(later,read,port,signal)).toBeUndefined();
  const cancelled = new AbortController();
  cancelled.abort();
  expect(await upstreamApply(later,read,port,cancelled.signal)).toBeUndefined();
  expect(experiment).toHaveBeenCalledTimes(3);
});
it('explains the shifted red line in both languages and distinguishes replay from a standalone step',()=>{
  const snap = {...s,relatedDiagnostic:later.diagnostic};
  for(const en of [true,false]) {
    setLanguage(en?'en':'zh-CN');
    const debug = debugInfo(snap,undefined,{rows:[],prefs:defaults});
    const hint = diagnosticHint(snap,s.diagnostic.message,1);
    const checks = [{...result,code:'apply le_inf',block:false}];
    const html = renderInspection({...hint,mode:'debug',beforeGoals:s.goals,debug,currentTactic:s.tactic,checks,trialVersion:5,canApply:true});
    expect(debug.issue).toBe('incompleteApply');
    expect(debug.title).toContain('3');
    expect(debug.why).toMatch(/4.*5/);
    expect(html).toContain(en?'Entire proof verified':'Lean 已验证整条证明');
    expect(html).toContain('<code>apply</code>');
    expect(html).not.toContain('apply inf_le_right');
    expect(html).not.toContain('proof-flow');
    expect(recommended([{...checks[0],status:'rejected'}])).toBeUndefined();
    expect(recommended([{...checks[0],declarationPassed:false}])).toBeUndefined();
  }
});
