import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';
import { ExperimentRunner } from '../src/lean/runner';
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
    const source = 'theorem unfinished (a : Nat) : a + 0 = a := by sorry\nexample (a : Nat) : a + 0 = a := by\n  rw [Nat.zero_add]\n';
    const pos = {line:2,character:2};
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
