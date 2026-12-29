import { describe, expect, it } from 'vitest';
import { readingLayout } from '../src/core/readingLayout';

describe('readingLayout', () => {
  it('keeps one proof across a multiline header, nested by, and bullet branches', () => {
    const source = [
      'theorem succFacts :',
      '    ∀ n : Nat, n < n.succ ∧ n ≠ n.succ := by',
      '  intro n',
      '  have h : n < n.succ := by',
      '    exact Nat.lt_succ_self n',
      '  constructor',
      '  · exact h',
      '  · apply Nat.ne_of_lt',
      '    exact h -- this line belongs to the right branch',
      '',
      '#check succFacts'
    ];
    const { proofs, statements } = readingLayout(source.join('\n'));
    expect(readingLayout(source.join('\r\n'))).toEqual({ proofs, statements });
    expect(proofs).toEqual([{ line: 0, endLine: 8, name: 'succFacts' }]);
    expect(statements[0]).toEqual({ line: 0, endLine: 1, code: source.slice(0, 2).join('\n') });
    expect(statements.slice(1).map(s => s.code)).toEqual([
      'intro n', 'have h : n < n.succ := by', 'exact Nat.lt_succ_self n',
      'constructor', '· exact h', '· apply Nat.ne_of_lt', 'exact h', '#check succFacts'
    ]);
  });

  it('separates adjacent anonymous proofs and direct terms, ignoring commands that construct data', () => {
    const source = [
      'namespace Examples',
      '  @[simp] private theorem yes : True := trivial',
      '  lemma 同一 (x : Nat) : x = x :=',
      '    rfl',
      '  example (P : Prop) (h : P) : (P ∧ P) := ⟨h, h⟩',
      '  example : True := by trivial',
      '  example : Nat := by exact 0',
      '  example : Nat → Nat := fun x => x',
      '  example : List Nat := []',
      '  example {α : Type} (x : α) : α := x',
      '  def myNumber : Nat := by exact 5',
      'end Examples'
    ];
    const { proofs, statements } = readingLayout(source.join('\r\n'));
    expect(proofs).toEqual([
      { line: 1, endLine: 1, name: 'yes' },
      { line: 2, endLine: 3, name: '同一' },
      { line: 4, endLine: 4, name: 'example' },
      { line: 5, endLine: 5, name: 'example' }
    ]);
    expect(statements[3]).toEqual({ line: 3, endLine: 3, code: 'rfl' });
  });

  it('preserves composite tactics and indented expressions without also merging the next tactic', () => {
    const source = [
      'example (n : Nat := 0)',
      '    : n = n ∧ n = n :=',
      '  by',
      '    constructor <;> first | rfl | simp',
      'example : True ∧ True := by',
      '  constructor',
      '  case left =>',
      '    exact',
      '      True.intro',
      '  case right =>',
      '    simp only [',
      '      and_self, true_and]',
      '    skip; trivial'
    ];
    const { statements, proofs } = readingLayout(source.join('\n'));
    expect(statements.map(s => [s.line, s.endLine])).toEqual([
      [0, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 8], [9, 9], [10, 11], [12, 12]
    ]);
    expect(statements[1].code).toBe('constructor <;> first | rfl | simp');
    expect(statements[7].code).toBe('simp only [\n      and_self, true_and]');
    expect(statements[8].code).toBe('skip; trivial');
    expect(proofs.map(p => [p.line, p.endLine])).toEqual([[0, 3], [4, 12]]);
  });

  it('masks nested comments, keeps string literal whitespace and ignores fake declarations', () => {
    const source = [
      '-- theorem falseName : True := by',
      '/- nested /- example : True := by -/',
      '   lemma notThere : False := sorry -/',
      '#eval "theorem no : True := by  --  /- 😄"',
      'example : "--" = "--" := by',
      '  trace "a  b \\"quoted\\" ]" -- invisible',
      '  rfl',
      '/- comment -/'
    ];
    const { proofs, statements } = readingLayout(source.join('\n'));
    expect(proofs).toEqual([{ line: 4, endLine: 6, name: 'example' }]);
    expect(statements.map(s => s.code)).toEqual([source[3], source[4], 'trace "a  b \\"quoted\\" ]"', 'rfl']);
    expect(readingLayout('/- no code -/\n\n')).toEqual({ proofs: [], statements: [] });
  });

  it('keeps line numbers through string continuations and options local to a proof', () => {
    const source = [
      '#eval "text  \\',
      '  example : True := by trivial"',
      'theorem t : True := by',
      '  set_option pp.all true in',
      '    trivial',
      '#check t'
    ];
    const { proofs, statements } = readingLayout(source.join('\n'));
    expect(proofs).toEqual([{ line: 2, endLine: 4, name: 't' }]);
    expect(statements[0].code).toBe(source.slice(0, 2).join('\n'));
  });
});
