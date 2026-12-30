import { afterEach, expect, it, vi } from 'vitest';
import type { ExtensionContext } from 'vscode';
import { ReadingPanel } from '../src/ui/reader';

const mock=vi.hoisted(()=>{
  class Position {
    constructor(public line:number,public character:number){}
    isEqual(other:Position){return this.line===other.line && this.character===other.character;}
  }
  class Selection {constructor(public anchor:Position,public active:Position){}}
  const stub=()=>({dispose:vi.fn()});
  const subscribe=()=>vi.fn((_handler:(event:any)=>void)=>stub());
  const lines=['example (P : Prop) (p : P) : P := by','  exact p','','-- note','example : True := by','  trivial'];
  const doc={
    uri:{scheme:'file',toString:()=> 'file:///Demo.lean'},fileName:'Demo.lean',version:1,languageId:'lean4',
    getText:()=>lines.join('\n'),lineAt:(n:number)=>({text:lines[n],range:{line:n},firstNonWhitespaceCharacterIndex:lines[n].search(/\S/)})
  };
  const at=new Position(1,2);
  const editor={document:doc,selection:new Selection(at,at),setDecorations:vi.fn(),revealRange:vi.fn()};
  const panel={
    webview:{onDidReceiveMessage:subscribe(),postMessage:vi.fn()},visible:true,
    onDidChangeViewState:subscribe(),onDidDispose:subscribe()
  };
  const window={
    activeTextEditor:editor,visibleTextEditors:[editor],createWebviewPanel:()=>panel,showQuickPick:vi.fn(),
    createTextEditorDecorationType:vi.fn(stub),onDidChangeActiveTextEditor:subscribe(),
    onDidChangeVisibleTextEditors:subscribe(),onDidChangeTextEditorSelection:subscribe()
  };
  return {lines,doc,editor,panel,window,vscode:{
    Position, Selection, Range:class {constructor(...publicCoords:unknown[]){Object.assign(this,{coords:publicCoords});}},
    ThemeColor:class {},EventEmitter:class {fire(){} dispose(){}},Uri:{joinPath:vi.fn()},
    TextEditorRevealType:{InCenterIfOutsideViewport:1},ViewColumn:{Beside:2},
    window,workspace:{isTrusted:false,getConfiguration:()=>({get:vi.fn()}),onDidChangeTextDocument:stub},
    languages:{registerInlayHintsProvider:stub},commands:{registerCommand:stub}
  }};
});

vi.mock('vscode',()=>mock.vscode);
afterEach(()=>vi.clearAllMocks());

it('moves between tactics on the same line and rejects stale or invented destinations',()=>{
  const {lines,panel,doc,editor,window,vscode}=mock;
  const before=lines[1],selection=editor.selection;
  const start=new vscode.Position(1,2);
  try {
    lines[1]='  apply id; exact p';
    doc.version++;
    editor.selection=new vscode.Selection(start,start);
    new ReadingPanel({} as ExtensionContext,vi.fn(),vi.fn());
    const message=panel.webview.onDidReceiveMessage.mock.calls.at(-1)![0];
    const last=()=>panel.webview.postMessage.mock.calls.at(-1)![0];
    message({type:'ready'});
    expect(last().navigation.sequence).toEqual({index:1,total:2});
    const id=last().id;
    message({type:'navigate',to:'next',id,line:5,character:0});
    expect(editor.selection.active).toMatchObject({line:1,character:12});
    expect(last().navigation.sequence).toEqual({index:2,total:2});
    expect(editor.setDecorations.mock.calls.at(-1)![1]).toEqual([{coords:[1,12,1,19]}]);
    message({type:'navigate',to:'previous',id});
    expect(editor.selection.active.character).toBe(12);
    message({type:'navigate',to:'next',id:last().id});
    expect(editor.selection.active.line).toBe(4);
    message({type:'navigate',to:'previous',id:last().id});
    expect(editor.selection.active).toMatchObject({line:1,character:12});
    const moved=new vscode.Position(4,0);
    editor.selection=new vscode.Selection(moved,moved);
    message({type:'navigate',to:'previous',id:last().id});
    expect(editor.selection.active.line).toBe(4);
    expect(window.activeTextEditor).toBe(editor);
  } finally {
    panel.onDidDispose.mock.calls.at(-1)![0]({});
    lines[1]=before;
    editor.selection=selection;
    doc.version++;
  }
});

it('ties navigation and source decorations to the live editor, document version and visible panel',async()=>{
  const {panel,editor,doc,window}=mock;
  const runner=vi.fn();
  new ReadingPanel({} as ExtensionContext,runner,vi.fn());
  const message=panel.webview.onDidReceiveMessage.mock.calls[0][0];
  const visibility=panel.onDidChangeViewState.mock.calls[0][0];
  const last=()=>panel.webview.postMessage.mock.calls.at(-1)![0];
  const marks=()=>editor.setDecorations.mock.calls.slice(-2).map(call=>call[1]);
  message({type:'ready'});
  expect(marks()).toEqual([[{line:1}],[{coords:[1,2,1,7]}]]);
  const id=last().id;
  message({type:'navigate',to:'next',id});
  expect(editor.selection.active.line).toBe(4);
  message({type:'navigate',to:'next',id});
  expect(editor.selection.active.line).toBe(4);
  window.showQuickPick.mockImplementationOnce(async items=>items[0]);
  message({type:'navigate',to:'proofs',id:last().id});
  await Promise.resolve();
  expect(editor.selection.active.line).toBe(1);
  window.showQuickPick.mockImplementationOnce(async items=>items[1]);
  message({type:'navigate',to:'proofs',id:last().id});
  doc.version++;
  await Promise.resolve();
  expect(editor.selection.active.line).toBe(1);
  panel.visible=false; visibility({});
  expect(marks()).toEqual([[],[]]);
  panel.visible=true; visibility({});
  expect(marks()[0]).toEqual([{line:1}]);
  window.onDidChangeActiveTextEditor.mock.calls[0][0]({document:{languageId:'markdown'}});
  expect(marks()).toEqual([[],[]]);
  expect(last().location).toBe('');
  expect(runner).not.toHaveBeenCalled();
  panel.onDidDispose.mock.calls[0][0]({});
  for(const result of window.createTextEditorDecorationType.mock.results)expect(result.value.dispose).toHaveBeenCalledOnce();
});

it('anchors the kernel request in the host, shares in-flight reads and drops stale proof terms',async()=>{
  const {panel,doc,vscode,lines}=mock;
  vi.useFakeTimers();
  try{
    vscode.workspace.isTrusted=true;
    let release!:(proof:object)=>void;
    const readProofTerm=vi.fn(()=>new Promise<object>(resolve=>{release=resolve;}));
    const runner=vi.fn(async()=>({readProofTerm}));
    new ReadingPanel({} as ExtensionContext,runner as never,vi.fn());
    const message=panel.webview.onDidReceiveMessage.mock.calls.at(-1)![0];
    const last=()=>panel.webview.postMessage.mock.calls.at(-1)![0];
    message({type:'ready'});
    const id=last().id;
    message({type:'kernel',id:'stale'});
    expect(runner).not.toHaveBeenCalled();
    message({type:'kernel',id,line:5});
    message({type:'navigate',id,to:'previous'});
    message({type:'kernel',id:last().id});
    await vi.advanceTimersByTimeAsync(1);
    expect(readProofTerm).toHaveBeenCalledTimes(1);
    expect(readProofTerm).toHaveBeenCalledWith(doc.uri.toString(),doc.getText(),{line:0,character:lines[0].lastIndexOf('by')});
    const current=last();
    doc.version++;
    release({status:'matched',term:'p'});
    await vi.advanceTimersByTimeAsync(1);
    expect(last()).toEqual(current);
  }finally{
    vscode.workspace.isTrusted=false;
    panel.onDidDispose.mock.calls.at(-1)![0]({});
    vi.useRealTimers();
  }
});
