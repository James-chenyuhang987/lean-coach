// Optional integration against the local Mathematics in Lean checkout. Inspect
// one real example per section, then introduce a mistake in memory only.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ExperimentRunner } from '../src/lean/runner';
import { positionAt } from '../src/lean/source';
import { classify } from '../src/core/rules';
import { debugCandidates, milIssue } from '../src/core/mil';
import { recommended } from '../src/core/debug';
import { extensionRoot, projectRoot, testSettings } from './config';

const probes: [string, RegExp, string][] = [
  ['1.1',/^#eval .*$/m, '#eval "Lean" ++ §3'],
  ['1.2',/^#check f$/m, '#check §missingCourseLemma'],
  ['2.1',/^  rw \[mul_comm c b\]$/m,'  §rfl'],
  ['2.2',/^  rw \[add_assoc, .+$/m,'  §rfl'],
  ['2.3',/^  apply lt_of_le_of_lt .+$/m,'  §exact h₀'],
  ['2.4',/^  apply le_antisymm$/m,'  §rfl'],
  ['2.5',/^  apply le_antisymm$/m,'  §rfl'],
  ['3.1',/^  intro x y ε .+$/m,'  §constructor'],
  ['3.2',/^  use a \+ b$/m,'  §exact lbfa'],
  ['3.3',/^  rintro ⟨a, ha⟩$/m,'  §constructor'],
  ['3.4',/^  constructor$/m,'  §exact h0'],
  ['3.5',/^  rcases le_or_gt 0 x .+$/m,'  §rfl'],
  ['3.6',/^  intro ε εpos$/m,'  §constructor'],
  ['4.1',/^  rintro x .+$/m,'  §constructor'],
  ['4.2',/^  constructor$/m,'  §intro x'],
  ['4.3',/^  exact invFun_eq this$/m,'  §exact this'],
];

async function main() {
  const root = path.join(projectRoot,'MIL');
  const runner = new ExperimentRunner(projectRoot,extensionRoot,extensionRoot+'/.cache',testSettings);
  const failed: string[] = [];
  try {
    for (const [section,pattern,mutation] of probes) {
      const [chapter,n] = section.split('.');
      const dir = (await readdir(root)).find(name=>name.startsWith('C0'+chapter+'_'))!;
      const folder = path.join(root,dir,chapter==='1' ? '' : 'solutions');
      const filename = (await readdir(folder)).find(name=>name.startsWith((chapter==='1' ? '' : 'Solutions_')+'S0'+n+'_'))!;
      const file = path.join(folder,filename);
      const uri = pathToFileURL(file).href;
      const original = await readFile(file,'utf8');
      const match = pattern.exec(original);
      assert(match, 'Refresh the probe for '+filename);
      const clean = await runner.diagnostics(uri,original);
      assert(!clean.some(d=>d.severity===1), filename+' '+clean.find(d=>d.severity===1)?.message);
      const source = original.replace(pattern,mutation.replace('§',''));
      const snap = await runner.snapshot(uri,source,2,positionAt(source,match.index+mutation.indexOf('§')));
      const candidates = debugCandidates(snap,classify(snap),testSettings.maxCandidates);
      const checks = [];
      for (const c of candidates) checks.push({...await runner.experiment(snap,c),code:c.code,block:!!c.replacement});
      const repair = recommended(checks);
      const ok = snap.facts.hasCurrentDiagnostic && (chapter==='1' ? !!milIssue(snap) : !!repair);
      console.log(ok?'PASS':'FAIL',section,filename,milIssue(snap),repair?.code,snap.diagnostic.message.split('\n')[0]);
      if (!ok) failed.push(section);
    }
    assert.deepEqual(failed,[]);
  } finally {runner.dispose();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
