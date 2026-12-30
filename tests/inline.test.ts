import { expect, it, vi } from 'vitest';
import { languages, type Diagnostic, type ExtensionContext, type Range, type TextDocument } from 'vscode';
import { inlineErrors, registerInlineErrors } from '../src/ui/inline';

const getDiagnostics = vi.hoisted(()=>vi.fn<()=>Diagnostic[]>());
vi.mock('vscode', () => ({
  DiagnosticSeverity: { Error: 0 },
  EventEmitter: class { event=vi.fn(); fire=vi.fn(); },
  InlayHintLabelPart: class { constructor(public value: string) {} },
  InlayHint: class { constructor(public position: unknown, public label: unknown) {} },
  workspace:{onDidChangeTextDocument:vi.fn(), onDidCloseTextDocument:vi.fn()},
  languages:{onDidChangeDiagnostics:vi.fn(), registerInlayHintsProvider:vi.fn(), getDiagnostics},
}));

function document(...lines: string[]) {
  return {lineCount: lines.length, version:7, uri:{toString:()=> 'file:///Example.lean'}, lineAt(line:number) {
    const text = lines[line];
    return {text,firstNonWhitespaceCharacterIndex: text.length-text.trimStart().length,range:{end:{line,character:text.length}}};
  }} as TextDocument;
}
function error(message:string, line:number, character:number, last=line, end=character+2) {
  return {message,severity:0,range:{start:{line,character},end:{line:last,character:end}}} as Diagnostic;
}

const header = 'example : True := by';
const summary = error('unsolved goals\n⊢ True',0,header.indexOf('by'));
const unknown = error('unknown tactic',1,2);

it('keeps the larger sparkle and both margins in one clickable label at the line end', async()=>{
  const src = document(header,'  ap');
  registerInlineErrors({subscriptions:[]} as unknown as ExtensionContext);
  const provider = vi.mocked(languages.registerInlayHintsProvider).mock.calls[0][1];
  getDiagnostics.mockReturnValueOnce([summary,unknown,unknown]);
  const range = {contains:()=>true} as unknown as Range;
  const hints = await provider.provideInlayHints(src,range,{isCancellationRequested:false,onCancellationRequested:vi.fn()});
  expect(hints).toMatchObject([{
    position:src.lineAt(1).range.end,paddingLeft:true,
    label:[{value:expect.stringMatching(/^\s✨\s$/u), command:{
      command:'leanCoach.inspectError',arguments:[unknown,src.version,src.uri.toString()]
    }}]
  }]);
});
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
