import { execFileSync } from 'node:child_process';
import { drills } from '../src/core/drills';
import { projectRoot } from './config';

// If a distractor ever solves the exercise, fail the build too.
const examples = Object.entries(drills).map(([key,d])=>`-- ${key}
example ${d.given} : ${d.goal} := by
  fail_if_success (solve | (${d.distractor}))
  ${d.answer}`);
const input = ['import Mathlib', 'set_option autoImplicit false', ...examples].join('\n');
execFileSync('lake',['env','lean','--stdin'],{cwd:projectRoot,input,stdio:['pipe','inherit','inherit']});
console.log('PASS',examples.length,'practice answers and distractors');
