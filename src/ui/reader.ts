import * as vscode from 'vscode';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { readingLayout } from '../core/readingLayout';
import { readingAt, readingNeighbors, type ReadingView } from '../core/reading';
import { LoogleSession } from '../core/loogleSession';
import { t } from '../i18n';
import type { ExperimentRunner } from '../lean/runner';
import type { LeanSnapshot, Position, ProofTerm, Range } from '../core/types';
import { readingHtml } from './readingHtml';
import { searchLoogle } from '../lean/loogle';
import { looglePath } from '../lean/looglePath';

const isLean = (doc: vscode.TextDocument) => ['lean4','lean'].includes(doc.languageId) && doc.uri.scheme==='file';
const title = () => t('Lean Coach · 初学者','Lean Coach · Beginner');
function parse(doc: vscode.TextDocument) {
  const source = doc.getText();
  return {version:doc.version, source, lines:source.split(/\r?\n/), layout:readingLayout(source)};
}

/** Active only while the user has the reader open. Inlay providers never run Lean. */
export class ReadingPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel;
  private loogle:LoogleSession;
  private subscriptions: vscode.Disposable[] = [];
  private hints = new vscode.EventEmitter<void>();
  private documents = new WeakMap<vscode.TextDocument,ReturnType<typeof parse>>();
  private editor?: vscode.TextEditor;
  private marked?: vscode.TextEditor;
  private lineMark = vscode.window.createTextEditorDecorationType({
    isWholeLine:true, borderStyle:'solid', borderWidth:'0 0 0 2px',
    borderColor:new vscode.ThemeColor('editorInfo.foreground'),
    light:{backgroundColor:'#155f9e12'}, dark:{backgroundColor:'#80c2fc17'}
  });
  private partMark = vscode.window.createTextEditorDecorationType({
    borderRadius:'3px', light:{backgroundColor:'#086b6028'}, dark:{backgroundColor:'#66d9c933'}
  });
  private selection?: {doc:vscode.TextDocument;version:number;id:string;ranges:(Range|undefined)[];
    at:vscode.Position; previous?:Position; next?:Position; proofAt?:Position};
  private term?: {doc:vscode.TextDocument;version:number;at:Position;result:Promise<ProofTerm>};
  private timer?: NodeJS.Timeout;
  private revision = 0;
  private busy = false;
  private queued?: () => void;
  private closed = false;
  private ready = false;
  private nextView?: ReadingView;
  private last?: {version:number;doc:vscode.TextDocument;at:vscode.Position;step?:LeanSnapshot};

  constructor(private context:vscode.ExtensionContext, private runner:(uri:vscode.Uri)=>Promise<ExperimentRunner>, close:()=>void) {
    this.editor = this.currentEditor();
    this.panel = vscode.window.createWebviewPanel('leanCoach.reading',title(),{viewColumn:vscode.ViewColumn.Beside,preserveFocus:true},
      {enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
    this.panel.iconPath = vscode.Uri.joinPath(context.extensionUri,'assets','icon.png');
    this.loogle=new LoogleSession(board=>{void this.panel.webview.postMessage(board);},code=>vscode.env.clipboard.writeText(code));
    const hints = this.hints;
    this.subscriptions.push(hints,this.lineMark,this.partMark,
      this.panel.onDidChangeViewState(()=>{
        if(!this.panel.visible)this.clearMarks();
        else if(!this.marked)this.refresh();
      }),
      vscode.languages.registerInlayHintsProvider(['lean4','lean'].map(language=>({language,scheme:'file'})),{
        onDidChangeInlayHints:hints.event,
        provideInlayHints:(doc,range)=>this.document(doc).layout.proofs.flatMap(proof=>{
          const end=doc.lineAt(proof.line).range.end;
          if(!range.contains(end)) return [];
          const label=new vscode.InlayHintLabelPart('💡');
          const title=t('Lean Kernel · 查看整篇证明','Lean Kernel · Explore this proof');
          label.tooltip=title+'\n'+t('按住 ⌘ 或 Ctrl 点击，也可以直接点初学者面板的 💡 Lean Kernel。','Cmd/Ctrl + click, or select 💡 Lean Kernel in the Beginner panel.');
          label.command={title,command:'leanCoach.readProof',arguments:[doc.uri.toString(),doc.version,proof.line]};
          const hint=new vscode.InlayHint(end,[label]);
          hint.paddingLeft=hint.paddingRight=true;
          return [hint];
        })
      }),
      vscode.commands.registerCommand('leanCoach.readProof',(uri:string,version:number,line:number)=>{
        const editor=vscode.window.visibleTextEditors.find(e=>isLean(e.document)&&e.document.uri.toString()===uri&&e.document.version===version);
        if (!editor) return;
        const proof=this.document(editor.document).layout.proofs.find(p=>p.line===line);
        if(!proof)return;
        this.editor=editor;
        const pos=editor.selection.active;
        if(pos.line<line || pos.line>proof.endLine){
          const anchor=editor.document.lineAt(line).range.start;
          editor.selection=new vscode.Selection(anchor,anchor);
        }
        this.nextView='origin';
        this.reveal();
      }),
      this.panel.onDidDispose(()=>{
        this.closed=true; this.revision++; this.queued=undefined; clearTimeout(this.timer);this.loogle.dispose();
        this.subscriptions.splice(0).forEach(d=>d.dispose());
        close();
      }),
      this.panel.webview.onDidReceiveMessage(msg=>{
        if(!msg || this.closed)return;
        if(msg.type==='ready'){this.ready=true;this.refresh();this.loogle.open(msg.search===true);}
        if(msg.type==='language')void vscode.commands.executeCommand('leanCoach.language');
        if(msg.type==='mode')void vscode.commands.executeCommand('leanCoach.switchMode');
        if(msg.type==='search')this.loogle.open(msg.open===true);
        if(typeof msg.type==='string' && msg.type.startsWith('loogle'))void this.loogle.receive(msg);
        if(msg.type==='part'&&typeof msg.id==='string'&&Number.isInteger(msg.index))this.revealPart(msg.id,msg.index);
        if(msg.type==='navigate'&&typeof msg.id==='string')void this.navigate(msg.id,msg.to);
        if(msg.type==='kernel'&&typeof msg.id==='string')void this.inspectProof(msg.id);
      }),
      vscode.window.onDidChangeActiveTextEditor(editor=>{
        if(!editor)return;
        this.editor=isLean(editor.document)?editor:undefined;
        this.refresh();
      }),
      vscode.window.onDidChangeVisibleTextEditors(()=>{
        if(this.editor&&!vscode.window.visibleTextEditors.includes(this.editor)){
          this.editor=this.currentEditor();this.refresh();
        }
      }),
      vscode.window.onDidChangeTextEditorSelection(e=>{
        if(e.textEditor!==vscode.window.activeTextEditor||!isLean(e.textEditor.document))return;
        this.editor=e.textEditor;this.refresh();
      }),
      vscode.workspace.onDidChangeTextDocument(e=>{
        if(!e.contentChanges.length||!isLean(e.document))return;
        hints.fire();
        if(e.document===this.editor?.document)this.refresh();
      })
    );
    this.refreshLanguage();
  }
  private currentEditor(){
    const active=vscode.window.activeTextEditor;
    return active&&isLean(active.document)?active:vscode.window.visibleTextEditors.find(e=>isLean(e.document));
  }
  private document(doc:vscode.TextDocument) {
    let cached=this.documents.get(doc);
    if(cached?.version!==doc.version){cached=parse(doc);this.documents.set(doc,cached);}
    return cached;
  }
  reveal(){
    this.panel.reveal(this.panel.viewColumn,true);
    this.refresh();
  }
  search(){this.nextView='search';this.reveal();}
  refreshLanguage(){
    this.ready=false;
    this.hints.fire();
    this.loogle.open(false);
    this.panel.title=title();
    this.panel.webview.html=readingHtml(randomBytes(18).toString('base64'));
  }
  invalidate(){ this.last=undefined; this.term=undefined; this.loogle.setContext({live:()=>false});this.refresh(); }
  private async inspectProof(id:string){
    const reading=this.selection;
    if(!reading?.proofAt || reading.id!==id || !vscode.workspace.isTrusted)return;
    const {doc,version,proofAt:at}=reading;
    const live=()=>!this.closed && this.ready && this.selection===reading && this.editor?.document===doc &&
      doc.version===version && !doc.isClosed && vscode.workspace.isTrusted;
    if(!live())return;
    // The source and anchor always come from this editor, never the webview.
    // A local explanation and its subsequent Lean snapshot share one request.
    let entry=this.term;
    if(!entry || entry.doc!==doc || entry.version!==version || entry.at.line!==at.line || entry.at.character!==at.character){
      const result=this.runner(doc.uri).then(async (runner):Promise<ProofTerm>=>{
        if(this.closed || doc.version!==version || doc.isClosed || !vscode.workspace.isTrusted ||
            this.term?.result!==result)return {status:'unavailable'};
        return runner.readProofTerm(doc.uri.toString(),this.document(doc).source,at);
      }).catch(():ProofTerm=>({status:'unavailable'}));
      this.term=entry={doc,version,at,result};
    }
    const proof=await entry.result;
    if(proof.status==='unavailable' && this.term===entry)this.term=undefined;
    if(live())void this.panel.webview.postMessage({type:'kernel',id,proof});
  }
  private clearMarks() {
    if(this.marked && vscode.window.visibleTextEditors.includes(this.marked)){
      this.marked.setDecorations(this.lineMark,[]);
      this.marked.setDecorations(this.partMark,[]);
    }
    this.marked=undefined;
  }
  private mark(editor:vscode.TextEditor, at:vscode.Position, part?:Range) {
    if(this.marked!==editor)this.clearMarks();
    if(!this.panel.visible)return;
    this.marked=editor;
    editor.setDecorations(this.lineMark,[editor.document.lineAt(at.line).range]);
    editor.setDecorations(this.partMark,part ? [new vscode.Range(part.start.line,part.start.character,part.end.line,part.end.character)] : []);
  }
  private async navigate(id:string, to:unknown) {
    const current=this.selection, editor=this.editor;
    if(!current || !editor || id!==current.id || editor.document!==current.doc || current.version!==current.doc.version)return;
    const {doc,version}=current;
    const {at}=current;
    if(!editor.selection.active.isEqual(at))return;
    const {layout}=this.document(doc);
    let target:Position|undefined;
    if(to==='proofs'){
      const items=layout.proofs.map(proof=>({
        label:proof.name,
        description:t('第 ','Lines ')+(proof.line+1)+'–'+(proof.endLine+1)+t(' 行',''),
        detail:doc.lineAt(proof.line).text.trim().slice(0,140),
        proof
      }));
      const picked=await vscode.window.showQuickPick(items,{placeHolder:t('跳到本文件中的证明','Go to a proof in this file'),matchOnDetail:true});
      if(!picked || this.closed || this.editor!==editor || doc.isClosed || doc.version!==version ||
          !editor.selection.active.isEqual(at) || !vscode.window.visibleTextEditors.includes(editor))return;
      const {proof}=picked;
      if(at.line>=proof.line && at.line<=proof.endLine)return;
      const line=layout.statements.find(s=>s.line>proof.line&&s.line<=proof.endLine)?.line ?? proof.line;
      target={line,character:doc.lineAt(line).firstNonWhitespaceCharacterIndex};
    }else if(to==='previous'||to==='next'){
      target=current[to];
    }
    if(!target)return;
    const pos=new vscode.Position(target.line,target.character);
    editor.selection=new vscode.Selection(pos,pos);
    editor.revealRange(new vscode.Range(pos,pos),vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    this.refresh();
  }
  private revealPart(id:string, index:number){
    const current=this.selection;
    if(!current||id!==current.id||current.doc.version!==current.version)return;
    const span=current.ranges[index];
    const editor=vscode.window.visibleTextEditors.find(e=>e.document===current.doc);
    if(!editor||!span)return;
    const start=new vscode.Position(span.start.line,span.start.character);
    const end=new vscode.Position(span.end.line,span.end.character);
    editor.selection=new vscode.Selection(end,start);
    editor.revealRange(new vscode.Range(start,end),vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    this.editor=editor;
    this.refresh();
  }
  private refresh(){
    clearTimeout(this.timer);
    this.queued=undefined;
    this.selection=undefined;
    const revision=++this.revision;
    if(!this.ready||this.closed)return;
    const editor=this.editor;
    if(!editor||editor.document.isClosed){
      this.clearMarks();
      void this.panel.webview.postMessage({type:'read',view:this.nextView,location:'',summary:t('打开 Lean 文件，把光标放在要读的语句上。','Open a Lean file and place your cursor on a statement.'),parts:[],kernel:[],facts:[]});
      this.nextView=undefined;
      this.loogle.setContext({live:()=>!this.closed&&this.ready&&revision===this.revision});
      return;
    }
    const doc=editor.document;
    const {version,source,lines,layout}=this.document(doc);
    const at=editor.selection.active;
    const {previous,next,sequence}=readingNeighbors(layout,lines,at);
    const live=()=>!this.closed&&this.ready&&revision===this.revision&&version===doc.version&&!doc.isClosed;
    const searchContext=(step?:LeanSnapshot,waiting=false)=>{
      if(!live())return;
      const trusted=vscode.workspace.isTrusted;
      const uri=doc.uri.toString();
      const config=vscode.workspace.getConfiguration('leanCoach',doc.uri);
      this.loogle.setContext({live,document:uri,step,waiting,limit:config.get('maxCandidates',8),
        inspect:trusted?async names=>{
          const runner=await this.runner(doc.uri);
          if(!live())return [];
          return runner.inspectReadingNames(uri,source,pos,names);
        }:undefined,
        run:trusted?async code=>{
          const runner=await this.runner(doc.uri);
          if(!live())throw new Error('Stale cursor');
          return runner.tryReadingStep(uri,source,pos,code);
        }:undefined,
        find:trusted?async (query,signal,stdOnly)=>{
          const root=(await this.runner(doc.uri)).projectRoot;
          const executable=await looglePath(root,this.context.extensionPath,config.get<string>('loogle.executable'));
          return searchLoogle(root,query,{trusted:vscode.workspace.isTrusted,signal,executable,
            stdOnly,timeoutMs:360000,cacheDir:path.join(this.context.globalStorageUri.fsPath,'loogle')});
        }:undefined
      });
    };
    const show=(step?:LeanSnapshot,loading=false)=>{
      if(!live())return;
      const reading=readingAt(layout,lines,at,step);
      const {summary,parts,example,activePart,kernel,facts,transition,ranges}=reading;
      const location=path.basename(doc.fileName)+' · '+t('第 ','Line ')+(at.line+1)+t(' 行','');
      const id=String(revision)+(step?'-lean':'-local');
      this.selection={doc,version,id,ranges,at,previous,next,proofAt:reading.proofAt};
      if(reading.statement)this.mark(editor,at,activePart===undefined ? undefined : ranges[activePart]);
      else this.clearMarks();
      const navigation={previous:previous!==undefined,next:next!==undefined,proofs:!!layout.proofs.length,sequence};
      const inspectProof=!!reading.proofAt && vscode.workspace.isTrusted;
      void this.panel.webview.postMessage({type:'read',id,view:this.nextView,location,navigation,summary,parts,example,activePart,kernel,inspectProof,facts,transition});
      this.nextView=undefined;
      searchContext(step,loading&&!!reading.statement&&vscode.workspace.isTrusted);
      return reading;
    };
    const row=doc.lineAt(at.line);
    // A bullet alone just focuses a goal. When there is a tactic on the
    // same line, show that tactic's effect even if the cursor is on the dot.
    const action=row.text.match(/^\s*(?:·\s*)+(?=\S)/)?.[0].length ?? row.firstNonWhitespaceCharacterIndex;
    const pos=new vscode.Position(at.line,Math.max(action,Math.min(at.character,row.text.trimEnd().length)));
    if(this.last?.doc===doc && this.last.version===version && this.last.at.isEqual(pos)){show(this.last.step);return;}
    const reading=show(undefined,true);
    if(!reading?.statement||!vscode.workspace.isTrusted)return;
    // Merge rapid cursor movements. Cancelling an in-flight Lean request
    // would restart the shared server and interrupt an unrelated diagnosis.
    const inspect=async()=>{
      if(!live())return;
      if(this.busy){this.queued=inspect;return;}
      this.busy=true;
      try{
        const runner=await this.runner(doc.uri);
        if(!live())return;
        const step=await runner.readStep(doc.uri.toString(),source,pos);
        if(!live())return;
        this.last={doc,version,at:pos,step};
        if(step)show(step);else searchContext();
      }catch{
        // Without a Lake project or a usable Lean snapshot, keep the
        // syntax explanation and omit all claims about execution.
        searchContext();
      }finally{
        this.busy=false;
        const next=this.queued;this.queued=undefined;next?.();
      }
    };
    this.timer=setTimeout(()=>void inspect(),260);
  }
  dispose(){if(!this.closed)this.panel.dispose();}
}
