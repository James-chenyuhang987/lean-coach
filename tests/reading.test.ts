import { expect, it } from 'vitest';
import { setLanguage } from '../src/i18n';
import { readingAt, readingNeighbors } from '../src/core/reading';
import { readingLayout } from '../src/core/readingLayout';
import type { LeanSnapshot } from '../src/core/types';

const goal = (type:string, hyps:Record<string,string> = {}) => ({
  type,id:'g',hypotheses:Object.entries(hyps).map(([name,type])=>({name,type}))
});
it('moves between complete statements across blank lines, comments and continued headers',()=>{
  const source='example (P : Prop)\n    (p : P) : P := by\n  -- a comment\n\n  exact p\n\nexample : True := trivial';
  const at=(line:number)=>{
    const {previous,next}=readingNeighbors(readingLayout(source),source.split('\n'),{line,character:0});
    return {previous:previous?.line,next:next?.line};
  };
  expect(at(1)).toEqual({previous:undefined,next:4});
  expect(at(2)).toEqual({previous:0,next:4});
  expect(at(4)).toEqual({previous:0,next:6});
  expect(at(6)).toEqual({previous:4,next:undefined});
});
it('steps in both directions within sequences, including inline proofs and UTF-16 offsets',()=>{
  const lines=['example (P : Prop) (p : P) : P := by apply id; exact p',
    'constructor /- 😄 ; -/ <;> exact p','trace "a;b"; trace \';\'; skip','rw [h, k] -- ; skip',
    'exact (by skip; trivial)', 'skip; skip; skip','trivial'];
  const layout=readingLayout(lines.join('\r\n'));
  const at=(line:number,character=0)=>readingNeighbors(layout,lines,{line,character});
  const pos=(line:number,key:string)=>({line,character:lines[line].indexOf(key)});
  expect(at(0).next).toEqual(pos(0,'apply'));
  expect(at(0,lines[0].indexOf('apply')).next).toEqual(pos(0,'exact'));
  expect(at(1).previous).toEqual(pos(0,'exact'));
  expect(at(1).next).toEqual(pos(1,'exact'));
  expect(at(1,lines[1].length)).toMatchObject({previous:pos(1,'constructor'),sequence:{index:2,total:2}});
  expect(at(2).sequence?.total).toBe(3);
  expect(at(2).next?.character).toBe(lines[2].lastIndexOf('trace'));
  expect(at(3).next).toEqual(pos(4,'exact'));
  expect(at(4).next).toEqual(pos(5,'skip'));
  expect(at(5,8).previous?.character).toBe(0);
  expect(at(5,8).next?.character).toBe(12);
  expect(at(6).previous?.character).toBe(12);
});
function view(source:string, line:number, character:number, step?:Partial<LeanSnapshot>) {
  return readingAt(readingLayout(source),source.split(/\r?\n/),{line,character},
    step && {goals:[],lemmas:[],facts:{},tactic:'',...step});
}

it('locates repeated fragments in source order across lines and UTF-16 columns', () => {
  const lines=['example (h : a = b) : True := by','  /- 😄 -/ rw [h,','    ← h, h] at known'];
  const result=view(lines.join('\r\n'),2,9);
  expect(result.ranges[1]?.start).toEqual({line:1,character:lines[1].indexOf('h')});
  expect(result.ranges[2]?.start).toEqual({line:2,character:4});
  expect(result.ranges[3]).toEqual({start:{line:2,character:9},end:{line:2,character:10}});
  expect(result.activePart).toBe(3);
  expect(result.statement?.line).toBe(1);
  expect(result.proof?.line).toBe(0);
});
it('explains a change to a hypothesis even if the goal does not change',()=>{
  const code='rw [eq] at known';
  const r=view(code,0,12,{tactic:code,goals:[goal('b = c',{eq:'a = b',known:'a = c'})],
    goalsAfter:[goal('b = c',{eq:'a = b',known:'b = c'})]});
  expect(r.summary).toMatch(/known.*a 换成 b/);
  expect(r.parts.map(p=>p.code)).toEqual(['rw','eq','at known']);
  expect(r.transition).toMatchObject({kind:'single',changes:[{name:'known',before:'a = c',after:'b = c'}],
    before:[{type:'b = c'}],after:[{type:'b = c'}]});
  expect(r.facts).toEqual([]);
  expect(view(code,0,12).summary).not.toContain('a 换成 b');
});
it('uses the current branch and types introduced by intro, without reusing another reading',()=>{
  const intro=view('intro k',0,1,{tactic:'intro k',goals:[goal('∀ k : Nat, k = k')],goalsAfter:[goal('k = k',{k:'Nat'})]});
  expect(intro.summary).toContain('任取一个自然数');
  expect(intro.transition).toMatchObject({kind:'single',changes:[{name:'k',after:'Nat'}]});
  for(const [type,words] of [['x < y','x 小于 y'],['u = v','u 等于 v']]){
    const r=view('  · exact h',0,10,{tactic:'exact h',goals:[goal(type,{h:type})],goalsAfter:[]});
    expect(r.summary).toContain(words);
    expect(r.summary).not.toMatch(/[?？]/);
    expect(r.parts[r.activePart!].code).toBe('h');
    expect(r.transition?.kind).toBe('closed');
    expect(r.facts.join('')).not.toContain('整篇');
  }
});
it('distinguishes the current tactic from the whole sequence and handles a single-line proof',()=>{
  const r=view('  apply f; exact p',0,14,{tactic:'exact p',goals:[goal('P',{f:'P → Q',p:'P'})],goalsAfter:[]});
  expect(r.parts.map(p=>p.code)).toEqual(['apply f',';','exact p']);
  expect(r.activePart).toBe(2);
  expect(r.facts[0]).toContain('exact p');
  const inline=view('example (h : P) : P ∧ P := by constructor <;> exact h',0,1);
  expect(inline.parts.map(p=>p.code)).toEqual(['example','(h : P)',': P ∧ P',':= by','constructor','<;>','exact h']);
});
it('uses verified transitions for context, including unfamiliar tactics',()=>{
  const step = {goals:[goal('R')],goalsAfter:[goal('S')]};
  for(const tactic of ['apply foo','custom_rule foo']){
    const r=view(tactic,0,3,{tactic,...step});
    expect(r.summary).toMatch(/R.*S/);
    expect(r.summary).not.toMatch(/不能确认|[?？]/);
  }
  const split = view('constructor',0,1,{tactic:'constructor',goals:[goal('X')],goalsAfter:['A','B','C'].map(k=>goal(k))});
  expect(split.summary).toContain('3 个小目标');
  expect(split.transition).toMatchObject({kind:'split',count:3});
  expect(split.example).toBeUndefined();
});
it('uses goal identities to distinguish closing the first branch, splitting and reordering',()=>{
  const first={...goal('P',{h:'P'}),id:'first'},other={...goal('P',{h:'R'}),id:'second'};
  const run=(goalsAfter:LeanSnapshot['goalsAfter'])=>view('tac',0,0,{tactic:'tac',goals:[first,other],goalsAfter}).transition;
  expect(run([other])?.kind).toBe('next');
  expect(run([first])?.kind).toBe('list');
  expect(run([other,first])?.kind).toBe('list');
  expect(run([goal('Q'),other])).toMatchObject({kind:'single',changes:[{name:'h',before:'P'}]});
  expect(run([goal('Q'),{...goal('R'),id:'new'},other])).toMatchObject({kind:'split',count:2});
  expect(run(undefined)).toBeUndefined();
});
it('does not present errors, placeholders or missing snapshots as completed proofs',()=>{
  for (const tactic of ['sorry','admit','exact sorryAx P true','unknown_tac']) {
    const failed = tactic === 'unknown_tac';
    const r=view(tactic,0,0,{tactic,goals:[goal('P')],goalsAfter:[],facts:{readingError:failed}});
    expect(r.summary+r.facts.join('')).not.toMatch(/已完成|通过|证明了/);
    expect(r.transition).toBeUndefined();
    if (failed) expect(r.facts.join('')).toContain('报错');
  }
  expect(view('  rfl',0,2).facts).toEqual([]);
  expect(view('example : True := by trivial\n\n#check Nat',2,0).kernel).toEqual([]);
});

it.each(['apply inf_le_right','exact h'])('explains both lines of an incomplete apply followed by %s only when Lean joined them', next=>{
  const first='apply -- apply inf_le_left';
  const source=['example : x ⊓ y = y ⊓ x := by','  apply le_antisymm','  '+first,'  '+next].join('\r\n');
  const range={start:{line:2,character:2},end:{line:3,character:next.length+2}};
  const step={tactic:first+'\n  '+next,tacticRange:range,goals:[goal('x ⊓ y ≤ y ⊓ x')],facts:{readingError:true}};
  for (const line of [2,3]) {
    const result=view(source,line,3,step);
    expect(result.summary).toContain('第 3 行的 apply');
    expect(result.summary).toContain('下一行的 '+next.split(' ')[0]);
    expect(result.parts.map(p=>p.code)).toEqual(['apply',next]);
    expect(result.activePart).toBe(line-2);
    expect(result.ranges).toEqual([
      {start:range.start,end:{line:2,character:7}},
      {start:{line:3,character:2},end:range.end}
    ]);
    expect(result.facts).toEqual(['这一步之前　⊢ x ⊓ y ≤ y ⊓ x']);
    expect(result.kernel[0]).toContain('1–4');
  }
  for (const other of [undefined,{...step,facts:{}},{...step,tacticRange:undefined},{...step,tactic:'apply\n  inf_le_right'}]) {
    expect(view(source,3,3,other).summary).not.toContain('读成了一步');
  }
  setLanguage('en');
  try {
    const english=view(source,3,3,step);
    expect(english.summary).toContain('apply on line 3');
    expect(english.parts[1].text).toContain('previous line');
  } finally { setLanguage('zh-CN'); }
});

it('does not lend the first context to a later tactic, or offer shadowed names for lookup',()=>{
  const code='rw [eq] at known; exact known';
  const first=view(code,0,2,{tactic:'rw [eq] at known',goals:[goal('b = c',{known:'a = c',eq:'a = b'})],
    goalsAfter:[goal('b = c',{known:'b = c',eq:'a = b'})]});
  expect(first.parts.at(-1)?.text).not.toContain('a 等于 c');
  const before={type:'P',id:'a',hypotheses:[{name:'x',type:'Nat',value:'5'},{name:'h',type:'P'},{name:'h',type:'Q'}]};
  const after={type:'P',id:'b',hypotheses:[{name:'x',type:'Nat',value:'6'},{name:'h',type:'R'}]};
  const r=view('simp',0,1,{tactic:'simp',goals:[before],goalsAfter:[after]});
  expect(r.transition).toMatchObject({lookup:['x'],changes:[{name:'x',before:'Nat := 5',after:'Nat := 6'}]});
});

it('anchors the outer proof after := across binders, nested blocks, comments and CRLF',()=>{
  const lines=['example (n : Nat := 3) (s : String := ":=")','    : n = n := /- 😄 -/ by','  have a : n = n := by','    rfl','  exact a'];
  for(let i=0;i<lines.length;i++){
    expect(view(lines.join('\r\n'),i,1).proofAt).toEqual({line:1,character:lines[1].indexOf('by')});
  }
  expect(view('example (P : Prop) (p : P) : P :=\n  -- ok\n  p',2,2).proofAt).toEqual({line:2,character:2});
  expect(view('example : True :=\n\nexample : True := trivial',0,2).proofAt).toBeUndefined();
  expect(view('#check True',0,0).proofAt).toBeUndefined();
});
