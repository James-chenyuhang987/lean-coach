import { afterEach, expect, it } from 'vitest';
import { readStatement } from '../src/core/readStatement';
import { setLanguage } from '../src/i18n';

afterEach(() => setLanguage('zh-CN'));

// Every highlighted piece must exist in source, in order, even with repeated names.
function check(code: string, env = {}) {
  const result = readStatement(code,env);
  expect(result.summary).toBeTruthy();
  expect(result.summary).not.toMatch(/[？?]|已通过|已完成|verified/);
  expect(result.parts.length).toBeGreaterThan(0);
  let from = 0;
  for (const part of result.parts) {
    expect(part.code.trim()).toBeTruthy();
    expect(part.text.trim()).toBeTruthy();
    const at = code.indexOf(part.code,from);
    expect(at).toBeGreaterThanOrEqual(from);
    from = at + part.code.length;
  }
  return result;
}

it('reads binders and propositions across lines, including a proof on the same line', () => {
  const decl = check('private theorem demo (x y : Nat)\n (eq : x = y) :\n y = x := by');
  expect(decl.summary).toContain('y 等于 x');
  expect(decl.parts.map(p => p.code)).toEqual(['private theorem demo','(x y : Nat)','(eq : x = y)',':\n y = x',':= by']);
  const all = check('example : ∀ k : Nat, k < k.succ ∧ k ≠ k.succ := by');
  expect(all.summary).toMatch(/任意自然数 k.*小于.*后继.*并且.*不等于/);
  const inline = check('example (P Q : Prop) (f : P → Q) (x : P) : Q := by exact f x');
  expect(inline.parts.slice(-3).map(p=>p.code)).toEqual(['exact','f','x']);
  expect(inline.parts.at(-2)?.text).toContain('P 可以推出 Q');
  expect(check('example : Nat := 4').summary).toContain('值');
});

it('reads local declarations using names and expressions from the actual statement', () => {
  const have = check('have bound : w ≤ z := le_trans first second');
  expect(have.summary).toMatch(/w 小于或等于 z.*bound/);
  expect(have.parts.map(p => p.code)).toEqual(['have bound',': w ≤ z',':=','le_trans first second']);
  expect(have.parts.at(-1)?.text).toContain('first、second');
  expect(check('let width : Nat := len + 1').summary).toContain('width');
  expect(check('show v ∈ S').summary).toContain('v 属于 S');
  expect(check('variable {α : Type} [Group α]').parts).toHaveLength(3);
});

it('uses local types without claiming a successful step', () => {
  expect(check('intro m',{m:'ℕ'}).summary).toContain('任取一个自然数');
  expect(check('intro a ha').summary).toContain('a、ha');
  expect(check('· apply step',{step:'R → S'}).summary).toMatch(/分支.*step.*S.*R/);
  expect(check('exact bound',{bound:'z < a'}).summary).toContain('z 小于 a');
  expect(check('apply Demo.rule').summary).toContain('Demo.rule');
  expect(check('constructor').example).toContain('∧');
  expect(check('constructor').summary).not.toContain('两个');
});

it('separates individual rewrites and locations but respects nested punctuation', () => {
  const rw = check('rw [← E, rule (x, y), F] at target',{E:'a = b',F:'P ↔ Q'});
  expect(rw.parts.map(p=>p.code)).toEqual(['rw','← E','rule (x, y)','F','at target']);
  expect(rw.parts[1].text).toContain('把 b 换成 a');
  expect(rw.parts[3].text).toContain('把 P 换成 Q');
  expect(rw.summary).toContain('target');
  expect(check('rw[foo]').parts[1].code).toBe('foo');
  expect(check('simp only [foo, bar] at x').parts.map(p=>p.code)).toEqual(['simp only','[foo, bar]','at x']);
});

it('distinguishes sequencing, distribution and branch focus from quoted or nested punctuation', () => {
  const chain = check('· intro x; constructor <;> assumption');
  expect(chain.parts.map(p=>p.code)).toEqual(['·','intro x',';','constructor','<;>','assumption']);
  expect(chain.parts[4].text).toContain('每个子目标');
  expect(check('exact (by intro h; exact h)').parts).toHaveLength(2);
  expect(check('let x := "a; b"').parts.at(-1)?.code).toBe('"a; b"');
  expect(check('exact «x; y»').parts).toHaveLength(2);
  expect(check('| zero => rfl').parts.map(p=>p.code)).toEqual(['| zero','=>','rfl']);
  expect(check('by exact h').parts.map(p=>p.code)).toEqual(['by','exact','h']);
  expect(check('show ¬ x = y').summary).toContain('「x 等于 y」不成立');
});

it('handles common tactics and gives a cautious fallback for unfamiliar syntax', () => {
  for (const code of ['rfl','simp','cases xs','induction n with','import Mathlib','#check And.intro','sorry']) check(code);
  expect(check('project_tactic arg').summary).toContain('不能确认');
  expect(check('toString').summary).toContain('不能确认');
  expect(check('exact constructor').summary).not.toContain('Object');
  for (const code of ['','have','have h :','example :=','rw [',';','·']) expect(()=>readStatement(code)).not.toThrow();
});

it('reads structured terms, calculation steps and local declarations in a sequence', () => {
  expect(check('exact ⟨left, f (p, q)⟩').parts.map(p=>p.code)).toEqual(['exact','left','f (p, q)']);
  expect(check('refine ⟨w, ?_⟩').parts.at(-1)?.text).toContain('留空');
  const calc = check('_ ≤ z := by exact bound');
  expect(calc.summary).toContain('上一步的结果 小于或等于 z');
  expect(calc.parts.map(p=>p.code)).toEqual(['_ ≤ z',':=','by','exact','bound']);
  expect(check('have copy := p; exact copy').parts.map(p=>p.code)).toEqual(['have copy := p',';','exact copy']);
  expect(check('simpa using this').parts.map(p=>p.code)).toEqual(['simpa','using','this']);
});

it('translates the prose and keeps Lean identifiers and notation', () => {
  setLanguage('en');
  for (const code of ['example (x : Nat) : x = x := by rfl', '· exact h', 'constructor <;> assumption',
    'rw [← h] at H','have f : P → Q := step', 'show ∀ n : Nat, n < n.succ', 'intro n', 'custom_thing']) {
    expect(JSON.stringify(check(code,{h:'x = y',n:'Nat'}))).not.toMatch(/\p{Script=Han}/u);
  }
  expect(check('apply step',{step:'P → Q'}).summary).toMatch(/step.*Q.*P/);
  expect(check('exact 前提',{前提:'P'}).summary).toContain('前提');
});
