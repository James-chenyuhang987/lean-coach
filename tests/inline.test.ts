import { expect, it, vi } from 'vitest';
import type { Diagnostic, TextDocument } from 'vscode';
import { inlineErrors } from '../src/ui/inline';

vi.mock('vscode', () => ({ DiagnosticSeverity: { Error: 0 } }));

function document(...lines: string[]) {
  return {lineCount: lines.length, lineAt(line:number) {
    const text = lines[line];
    return {text,firstNonWhitespaceCharacterIndex: text.length-text.trimStart().length};
  }} as TextDocument;
}
function error(message:string, line:number, character:number, last=line, end=character+2) {
  return {message,severity:0,range:{start:{line,character},end:{line:last,character:end}}} as Diagnostic;
}

const header = 'example : True := by';
const summary = error('unsolved goals\n⊢ True',0,header.indexOf('by'));
const unknown = error('unknown tactic',1,2);

it('keeps an unfinished proof reachable when there is no nested error',()=>{
  expect(inlineErrors(document(header,'  skip'),[summary])).toEqual([summary]);
});
it('collapses both full and keyword-only diagnostic ranges on a partially typed tactic',()=>{
  for (const outer of [summary,error(summary.message,0,header.indexOf('by'),1,4)]) {
    expect(inlineErrors(document(header,'  ap'),[unknown,outer])).toEqual([unknown]);
  }
});
it('ignores comments and blank lines, without merging neighboring proofs',()=>{
  const src=document(header,'  -- note','','  ap',header,'  ap');
  const first=error('unknown tactic',3,2), second=error('unknown tactic',5,2);
  expect(inlineErrors(src,[summary,second,first])).toEqual([first,second]);
  expect(inlineErrors(src,[summary,second])).toEqual([summary,second]);
});
it('prefers a concrete error on the same line and ignores warnings and obsolete positions',()=>{
  const specific=error('unknown tactic',0,header.length+1);
  const src=document(header+' ap');
  expect(inlineErrors(src,[summary,specific,unknown,{...specific,severity:1},error('obsolete',0,99)])).toEqual([specific]);
  expect(inlineErrors(src,[{...specific,severity:1},unknown])).toEqual([]);
});
