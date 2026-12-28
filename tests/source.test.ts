import { describe, expect, it } from 'vitest';
import { declarationHeader, hasPlaceholder, hintCode, injectHelper, maskSource, offsetAt, positionAt } from '../src/lean/source';
import { rebaseRange, sameDeclaration } from '../src/core/session';
describe('source version mapping', () => {
  it('ignores notes without treating comment markers inside a string as comments', () => {
    const code = 'example : True := by\n  trace "-- /- hello -/"\n  skip';
    expect(hintCode(code)).toBe(hintCode(code + '\n/- 备注 /- 嵌套 -/ -/\n-- hello'));
    expect(hintCode(code)).toBe(hintCode(code.replace('  skip', '  -- 思路\n  skip   -- 备注')));
    expect(hintCode(code)).toBe(hintCode(code.replace(' : True', ' /- 题目 -/ : True')));
    expect(hintCode(code)).not.toBe(hintCode(code.replace('hello', 'world')));
    expect(hintCode(code)).not.toBe(hintCode(code.replace('  skip', '    skip')));
    expect(hintCode('trace "a  b"')).not.toBe(hintCode('trace "a b"'));
  });
  it('preserves UTF-16 positions with Chinese and astral characters', () => {
    const source = '-- 中文😀\nimport Mathlib\nexample : True := by\n  trivial';
    const p = { line: 3, character: 2 }; const mapped = injectHelper(source);
    expect(mapped.text).toContain('import Mathlib\nimport LeanCoachTools\nexample');
    expect(mapped.toOriginal(mapped.toVirtual(p))).toEqual(p);
    expect(positionAt(source, offsetAt(source, p))).toEqual(p);
  });
  it('handles nested comments and does not treat commented sorry as a proof hole', () => {
    expect(hasPlaceholder('by /- sorry /- admit -/ -/ trivial')).toBe(false);
    expect(hasPlaceholder('by exact (by sorry)')).toBe(true);
    expect(hasPlaceholder('by refine f ?_')).toBe(false); // Lean, not text, decides whether this goal is later filled.
    expect(maskSource('"-- sorry"')).not.toContain('sorry');
  });
  it('does not inject into a block comment ending beside a declaration', () => {
    const source = 'import Mathlib\n/- documentation\ncontinues -/ example : True := by trivial';
    expect(injectHelper(source).text).toBe('import Mathlib\nimport LeanCoachTools\n/- documentation\ncontinues -/ example : True := by trivial');
  });
  it('serializes VS Code style getter positions rather than spreading private fields', () => {
    class EditorPosition { constructor(private _line: number, private _character: number) {} get line() { return this._line; } get character() { return this._character; } }
    expect(injectHelper('import Mathlib\nexample : True := by trivial').toVirtual(new EditorPosition(1, 4))).toEqual({ line: 2, character: 4 });
  });
  it('detects a removed or changed declaration instead of logging success', () => {
    const before = 'example (a : Nat) : a = a := by\n  rw [bad]';
    const range = { start: { line: 0, character: 0 }, end: positionAt(before, before.length) };
    const after = before.replace('rw [bad]', 'rfl'); const next = { ...range, end: positionAt(after, after.length) };
    expect(sameDeclaration(before, range, after, next)).toBe(true);
    expect(sameDeclaration(before, range, '-- removed', { start: range.start, end: { line: 0, character: 10 } })).toBe(false);
    expect(declarationHeader('example (n : Nat := 0) : n = n := by rfl')).toBe('example (n : Nat := 0) : n = n');
  });
  it('does not credit changing the proposition inside a quoted literal as a proof', () => {
    const source = 'example : "abc" = "xyz" := by rfl';
    const range = {start: {line: 0, character: 0}, end: positionAt(source, source.length)};
    expect(sameDeclaration(source, range, source.replace('xyz', 'abc'), range)).toBe(false);
  });
  it('rebases an anchor after inserting lines before it', () => {
    const before = 'a\nb\nc', after = '-- hi\na\nb\nc';
    expect(rebaseRange(before, after, { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } }, [{ rangeOffset: 0, rangeLength: 0, text: '-- hi\n' }])).toEqual({ start: { line: 2, character: 0 }, end: { line: 2, character: 1 } });
  });
});
