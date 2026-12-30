import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';
import { ExperimentRunner } from '../src/lean/runner';
import { readingAt, readingNeighbors } from '../src/core/reading';
import { readingLayout } from '../src/core/readingLayout';
import { readingTransition } from '../src/core/readingTransition';
import { testSettings, extensionRoot } from './config';
import { tmpdir } from 'node:os';

async function check(toolchain: string) {
  const root = await mkdtemp(path.join(tmpdir(),'coach-'));
  const runner = new ExperimentRunner(root,extensionRoot,path.join(root,'cache'),testSettings);
  try {
    await writeFile(path.join(root,'lean-toolchain'),toolchain+'\n');
    await writeFile(path.join(root,'lakefile.lean'),'import Lake\nopen Lake DSL\npackage quick\n');
    execFileSync('elan',['run',toolchain,'lake','update'],{cwd:root,stdio:'pipe'});
    const uri = pathToFileURL(path.join(root,'Example.lean')).href;
    const reading = 'example (P Q : Prop) (rule : P → Q) (hp : P) : Q := by\n  apply rule\n  exact hp\n';
    const step = await runner.readStep(uri, reading, {line:1,character:8});
    assert.equal(step?.tacticRange?.start.line,1);
    assert.equal(step?.goals[0]?.type,'Q');
    assert.equal(step?.goalsAfter?.[0]?.type,'P');
    assert.equal(step?.goals[0]?.hypotheses.find(h=>h.name==='hp')?.type,'P');
    const partial = await runner.readStep(uri, reading.slice(0,reading.indexOf('  exact')), {line:1,character:2});
    assert.equal(partial?.goals[0]?.type,'Q','reading a valid step must not switch to the unfinished goal');
    const nested = 'example (P : Prop) (p : P) : P := by\n  have copy : P := by\n    exact p\n  exact copy\n';
    const have = await runner.readStep(uri,nested,{line:1,character:2});
    assert.match(have?.tactic ?? '',/^have copy/);
    assert(!have?.goals[0]?.hypotheses.some(h=>h.name==='copy'));
    assert.equal(have?.goalsAfter?.[0]?.hypotheses.find(h=>h.name==='copy')?.type,'P');
    const admitted = await runner.readStep(uri,'example : False := by\n  sorry\n',{line:1,character:2});
    assert.equal(admitted?.goals[0]?.type,'False');
    assert.equal(admitted.goalsAfter,undefined);
    assert.equal(readingTransition(admitted),undefined);
    console.log('PASS cursor reading on complete, nested, unfinished and admitted proofs');
    const inline=reading.replace('rule\n  exact','rule; exact');
    const first={line:1,character:2};
    const second=readingNeighbors(readingLayout(inline),inline.split('\n'),first).next;
    assert(second && second.line===1);
    assert.equal(readingTransition(await runner.readStep(uri,inline,first))?.after[0].type,'P');
    assert.equal(readingTransition(await runner.readStep(uri,inline,second))?.kind,'closed');
    const pair='example (P Q : Prop) (p : P) (q : Q) : P ∧ Q := by\n  constructor\n  exact p\n  exact q\n';
    assert.equal(readingTransition(await runner.readStep(uri,pair,first))?.kind,'split');
    const branch=readingTransition(await runner.readStep(uri,pair,{line:2,character:2}));
    assert.equal(branch?.kind,'next');
    assert.equal(branch?.after[0].type,'Q');
    console.log('PASS cursor steps on one line and independent proof branches');
    const inspect=async (code:string,line=0)=>{
      const body=readingAt(readingLayout(code),code.split('\n'),{line,character:0}).proofAt;
      assert(body);
      return runner.readProofTerm(uri,code,body);
    };
    // Older InfoTrees can omit a term. They must never certify an error or
    // a placeholder. Require both complete forms on the current toolchains.
    const block=await inspect(inline,1);
    const direct=await inspect('example (P : Prop) (p : P) : P := p\n');
    if(/:v4\.(30|37)\./.test(toolchain)){
      assert(block.status==='matched' && block.actual==='Q' && block.expected==='Q' && block.term?.includes('rule hp'));
      assert(direct.status==='matched' && direct.term==='p' && direct.expected==='P');
      const outer=await inspect(nested,2);
      assert(outer.status==='matched' && outer.actual==='P');
    }
    assert.notEqual((await inspect('example : False := by sorry\n')).status,'matched');
    assert.notEqual((await inspect('example : False := by exact True.intro\n')).status,'matched');
    assert.notEqual((await inspect('theorem gap : True := by sorry\nexample : True := gap\n',1)).status,'matched');
    console.log('PASS proof terms, nested proofs, errors and admitted dependencies');
    const at = {line:1,character:8};
    const names = await runner.inspectReadingNames(uri,reading,at,['rule','hp','rule','Unknown.unknown','Nat.add_zero']);
    assert.deepEqual(names.map(n=>n.name),['rule','hp','Nat.add_zero']);
    assert(names[0].local && names[0].type==='P → Q' && names[0].conclusion==='Q');
    assert.equal(names[1].type,'P');
    assert(!names[2].local && names[2].lhs && names[2].rhs);
    const headerGlobal = await runner.inspectReadingNames(uri,reading,{line:0,character:1},['Nat.add_zero','hp']);
    assert.deepEqual(headerGlobal.map(n=>n.name),['Nat.add_zero']);
    const apply = await runner.tryReadingStep(uri,reading,at,'apply rule');
    assert(apply.status==='accepted' && apply.changed && !apply.closed && apply.remainingGoals[0].type==='P');
    const exact = await runner.tryReadingStep(uri,reading,at,'exact rule hp');
    assert(exact.status==='accepted' && exact.closed && !exact.remainingGoals.length);
    assert.equal((await runner.tryReadingStep(uri,reading,at,'exact hp')).status,'rejected');
    assert.equal((await runner.readStep(uri,reading,at))?.goals[0]?.type,'Q','trials must not change the source state');
    const unfinished = reading.slice(0,reading.indexOf('  exact'));
    assert.equal((await runner.tryReadingStep(uri,unfinished,at,'exact hp')).status,'rejected',
      'do not switch to the unsolved goal after the selected tactic');
    const rewrite='example (a b c : Nat) (ab : a = b) (ac : a = c) : b = c := by\n  rw [← ab]\n  exact ac\n';
    const backward = await runner.tryReadingStep(uri,rewrite,at,'rw [← ab]');
    assert(backward.status==='accepted' && backward.changed && backward.remainingGoals[0]?.type==='a = c');
    const inHyp = await runner.tryReadingStep(uri,rewrite,at,'rw [ab] at ac');
    assert(inHyp.status==='accepted' && inHyp.changed && inHyp.remainingGoals[0]?.type==='b = c');
    assert.equal(inHyp.remainingGoals[0].hypotheses.find(h=>h.name==='ac')?.type,'b = c');
    const admittedLocal = 'theorem loop (P : Prop) (hp : P) : P := by\n  have bad : P := by sorry\n  have aliasBad : P := bad\n  exact hp\n';
    const afterBad = {line:3,character:2};
    const localNames = await runner.inspectReadingNames(uri,admittedLocal,afterBad,['hp','bad','aliasBad','loop']);
    assert.deepEqual(localNames.map(n=>[n.name,n.hasSorry]),[['hp',false],['bad',true],['aliasBad',true]]);
    for(const code of ['exact bad','exact aliasBad','exact loop P hp']) {
      assert.equal((await runner.tryReadingStep(uri,admittedLocal,afterBad,code)).status,'rejected');
    }
    assert((await runner.tryReadingStep(uri,admittedLocal,afterBad,'exact hp')).closed);
    console.log('PASS reading name lookup, in-memory exact/apply/rewrite, unfinished positions and admitted local dependencies');
    const source = 'theorem unfinished (a : Nat) : a + 0 = a := by sorry\nexample (a : Nat) : a + 0 = a := by\n  rw [Nat.zero_add]\n';
    const pos = {line:2,character:2};
    assert.equal((await runner.inspectReadingNames(uri,source,pos,['unfinished']))[0]?.hasSorry,true);
    assert.equal((await runner.tryReadingStep(uri,source,pos,'exact unfinished a')).status,'rejected');
    const s = await runner.snapshot(uri,source,1,pos);
    console.log(toolchain,s.facts.leanVersion,s.diagnostic.message.slice(0,75),s.goals[0]?.type);
    assert(s.facts.hasCurrentDiagnostic && s.goals.length);
    assert((await runner.inspectName(s,'Nat.add_zero'))?.type);
    assert.equal((await runner.experiment(s,{id:'bad',code:'exact true'})).status,'rejected');
    assert.notEqual((await runner.experiment(s,{id:'hidden',code:'exact unfinished a'})).status,'accepted');
    const result = await runner.experiment(s,{id:'fix',code:'rw [Nat.add_zero]'});
    assert(result.status==='accepted' && result.closed);
    assert(!(await runner.diagnostics(uri,source.replace('Nat.zero_add','Nat.add_zero'))).some(d=>d.severity===1));
    console.log('PASS',toolchain,'snapshot, lookup, negative and positive trials, recheck');
  } finally { runner.dispose(); await rm(root,{recursive:true,force:true}); }
}
async function main() {
  const args=process.argv.slice(2);
  for(const name of args.length ? args : ['leanprover/lean4:v4.30.0']) await check(name);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
