import assert from 'node:assert/strict';
import { ExperimentRunner } from '../src/lean/runner';
import { positionAt, replaceRange } from '../src/lean/source';
import { classify, diagnose, loadRules } from '../src/core/rules';
import { debugCandidates, milIssue } from '../src/core/mil';
import { alternatives, rankedRepairs, recommended, debugInfo, defaults } from '../src/core/debug';
import { extensionRoot, projectRoot, testSettings } from './config';
import { exercises, prelude } from '../tests/mil-cases';

// The plugin offers one step. Supply the rest ourselves, then re-elaborate
// the complete document. No placeholders or postulated solutions.
const finish: Record<string,string> = {
  函数性质: 'simp',
  拆存在: 'exact ⟨_, Or.inl (by assumption)⟩',
  提取见证: 'exact ⟨x, hx, trivial⟩',
  引入反例: 'exact nq (f h)',
  引入误差: 'use 0; intro n hn; simpa using hε',
  集合相等: 'simp [and_comm]',
  单射: 'exact h (h h₁)',
  满射: 'obtain ⟨z,hz⟩ := h y; obtain ⟨x,hx⟩ := h z; exact ⟨x, by simp [hx,hz]⟩',
};

async function main() {
  const rules = await loadRules(extensionRoot + '/rules');
  const runner = new ExperimentRunner(projectRoot, extensionRoot, extensionRoot+'/.cache',{...testSettings,initializationTimeoutMs:180000,candidateTimeoutMs:15000});
  const uri = 'file:///MilCoach.lean';
  const source = prelude + exercises.map(e=>e[2].replace('§','')+'\n').join('');
  let offset = prelude.length;
  const failed: string[] = [];
  const rewrites: Array<{line:number; edit:(text:string)=>string}> = [];
  const alternateEdits: Array<Map<number,(text:string)=>string>> = [new Map(),new Map()];
  const sections = new Set(exercises.map(([id])=>id));
  assert.deepEqual([...sections].sort(),[2,5,6,3].flatMap((count,i)=>Array.from({length:count},(_,j)=>(i+1)+'.'+(j+1))));
  let closed = 0;
  try {
    for (const [section,label,src] of exercises) {
      const pos = positionAt(source,offset + src.indexOf('§'));
      offset += src.length;
      const s = await runner.snapshot(uri,source,1,pos);
      if(s.tacticRange) s.position = s.tacticRange.start;
      const sig = classify(s);
      const candidates = debugCandidates(s,sig,testSettings.maxCandidates);
      const checks = [];
      for(const c of candidates) checks.push({...await runner.experiment(s,c),code:c.code,block:!!c.replacement});
      const diagnosis = sig ? diagnose(s,sig,checks,rules) : undefined;
      const info = debugInfo(s,diagnosis,{prefs:defaults,rows:[]});
      const repair = recommended(checks);
      assert.notEqual(info.title,'其他报错',label);
      assert(checks.every(c=>c.status!=='timeout' && c.status!=='error'),label);
      if (repair && s.tacticRange) {
        const range = s.tacticRange;
        const following = s.facts.stateSelection === 'after-unsolved';
        const tail = finish[label];
        const pending = repair.remainingGoals.length > 0;
        assert.equal(pending,!!tail,label+' '+repair.code);
        if (!pending) closed++;
        const prefix = following ? s.tactic + '; ' : '';
        const step = repair.code.replaceAll('\n','; ');
        const text = prefix + step + (tail ? '; ' + tail : '');
        rewrites.push({line:range.start.line, edit:doc=>replaceRange(doc,range,text)});
        for (const [i,alt] of alternatives(rankedRepairs(checks)).entries()) {
          alternateEdits[i].set(range.start.line,doc=>replaceRange(doc,range,prefix+alt.code));
        }
      }
      const ok = s.facts.hasCurrentDiagnostic && (section==='1.1' || src.startsWith('#check') ? !!milIssue(s) : repair);
      console.log(ok ? 'PASS' : 'FAIL', section, label, milIssue(s), info.title, s.facts.stateSelection, repair?.code, repair?.closed, repair?.remainingGoals.map(g=>g.type));
      if(!ok) {
        failed.push(label);
        console.log(s.diagnostic.message.slice(0,180), checks.map(c=>[c.code,c.status,c.message?.slice(0,75)]));
      }
    }
    assert.deepEqual(failed,[]);
    let fixed = source;
    rewrites.reverse();
    for (const {edit} of rewrites) fixed = edit(fixed);
    const fixCommands = (doc:string) => doc.replace('#eval "Lean" ++ 3','#eval "Lean" ++ "3"').replace('#check missingCourseLemma','#check Nat.add_comm');
    fixed = fixCommands(fixed);
    assert(!/\b(sorry|admit|axiom)\b/.test(fixed));
    const errors = (await runner.diagnostics(uri,fixed)).filter(d=>d.severity===1);
    assert.deepEqual(errors.map(d=>[fixed.split('\n')[d.range.start.line],d.message]),[]);
    for (const {line} of rewrites) {
      const s = await runner.snapshot(uri,fixed,2,{line,character:2});
      assert(!s.facts.hasErrorsInDeclaration && s.facts.declarationComplete && !s.facts.declarationHasSorry,'Unverified declaration at '+line);
      assert.equal(debugCandidates(s,classify(s),8).length,0);
    }
    for (const edits of alternateEdits) {
      if (!edits.size) continue;
      let alternate = source;
      for (const {line,edit} of rewrites) alternate = (edits.get(line) ?? edit)(alternate);
      alternate = fixCommands(alternate);
      const diagnostics = (await runner.diagnostics(uri,alternate)).filter(d=>d.severity===1);
      assert.deepEqual(diagnostics.map(d=>[alternate.split('\n')[d.range.start.line],d.message]),[]);
      console.log('PASS', edits.size, 'alternate solutions recompiled');
    }
    console.log('PASS '+sections.size+' sections, '+closed+' single-step, '+(rewrites.length-closed)+' with continuation, '+(exercises.length-rewrites.length)+' command diagnostics');
  } finally { runner.dispose(); }
}
main().catch(e=>{console.error(e);process.exitCode=1});
