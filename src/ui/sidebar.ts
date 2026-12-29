import * as vscode from 'vscode';
import path from 'node:path';
import { inspectTitle, registerInlineErrors } from './inline';
import type { CoachMode } from '../core/types';
import { issueLabel, recent, type Entry, type Memory } from '../core/debug';

interface SidebarActions {
  mode(): CoachMode;
  memory: Memory;
  review(entry: Entry): void;
  explain(uri: vscode.Uri, position: vscode.Position): Promise<void>;
}

function row(id: string, title: string, icon: string, command?: string, ...args: unknown[]) {
  const item = new vscode.TreeItem(title);
  item.id = id;
  item.iconPath = new vscode.ThemeIcon(icon);
  if (command) item.command = { title, command, arguments: args };
  return item;
}

function isLean(editor: vscode.TextEditor) {
  return editor.document.uri.scheme === 'file' && ['lean4','lean'].includes(editor.document.languageId);
}

export class Sidebar implements vscode.TreeDataProvider<vscode.TreeItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private editor?: vscode.TextEditor;
  private readonly view: vscode.TreeView<vscode.TreeItem>;

  constructor(context: vscode.ExtensionContext, private readonly actions: SidebarActions) {
    registerInlineErrors(context);
    this.editor = vscode.window.activeTextEditor;
    this.view = vscode.window.createTreeView('leanCoach.home', {treeDataProvider: this});
    context.subscriptions.push(this.view, this.changed,
      vscode.commands.registerCommand('leanCoach.open', (uri?: vscode.Uri) => this.open(uri)),
      vscode.commands.registerCommand('leanCoach.history', () => this.history()),
      vscode.commands.registerCommand('leanCoach.inspectCursor', () => {
        const editor = this.source();
        if (editor) return this.actions.explain(editor.document.uri, editor.selection.active);
        this.refresh();
      }),
      vscode.commands.registerCommand('leanCoach.inspectError', (item: vscode.Diagnostic, version: number, uri: string) =>
        this.inspect(item, version, uri)),
      vscode.languages.registerCodeActionsProvider(['lean4','lean'].map(language=>({language,scheme:'file'})), {
        provideCodeActions(document, range, context) {
          const first = context.diagnostics.find(d=>d.severity === vscode.DiagnosticSeverity.Error && d.range.intersection(range));
          if (!first) return [];
          const title = inspectTitle;
          const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
          action.diagnostics = [first];
          // Reuse the sidebar's version, URI and live diagnostic checks. Opening
          // the lightbulb alone must never run Lean or write to learning memory.
          action.command = {title,command:'leanCoach.inspectError',arguments:[first,document.version,document.uri.toString()]};
          return [action];
        },
      }, {providedCodeActionKinds:[vscode.CodeActionKind.QuickFix]}),
      vscode.window.onDidChangeActiveTextEditor(editor => {
        // Focusing the Coach or Lean InfoView webview leaves the source visible.
        if (editor) this.editor = editor;
        this.refresh();
      }),
      vscode.window.onDidChangeVisibleTextEditors(() => this.refresh()),
      vscode.languages.onDidChangeDiagnostics(e => {
        if (e.uris.some(u => u.toString() === this.editor?.document.uri.toString())) this.refresh();
      }),
      this.view.onDidChangeVisibility(e => { if (e.visible) this.refresh(); }),
    );
  }

  async open(uri?: vscode.Uri) {
    const target = uri && vscode.window.visibleTextEditors.find(e=>e.document.uri.toString() === uri.toString());
    this.editor = target ?? vscode.window.activeTextEditor ?? this.editor;
    await vscode.commands.executeCommand('leanCoach.home.focus');
    this.refresh();
  }

  refresh() { this.changed.fire(); }

  private source() {
    const editor = this.editor;
    return editor && isLean(editor) && vscode.window.visibleTextEditors.includes(editor) ? editor : undefined;
  }

  private diagnostics(editor: vscode.TextEditor) {
    return vscode.languages.getDiagnostics(editor.document.uri)
      .filter(d=>d.severity === vscode.DiagnosticSeverity.Error)
      .sort((a,b)=>a.range.start.compareTo(b.range.start));
  }

  getTreeItem(item: vscode.TreeItem) { return item; }

  getChildren(parent?: vscode.TreeItem): vscode.TreeItem[] {
    if (parent?.id === 'settings') return [
      row('ai','AI 解释与模型','sparkle','leanCoach.settings'),
      row('options','插件设置','sliders','workbench.action.openSettings','@ext:james-chenyuhang987.lean-coach')
    ];
    const editor = this.source();
    const diagnostics = editor ? this.diagnostics(editor) : [];
    if (parent?.id === 'file') {
      if (!editor) return [];
      const cursor = row('cursor','诊断光标所在行','target','leanCoach.inspectCursor');
      if (!diagnostics.length) return [cursor, row('empty','暂未收到 Lean 报错','info')];
      const entries = diagnostics.map((d,index)=>{
        const {line,character} = d.range.start;
        const item = row('error-'+index, '第 ' + (line+1) + ' 行', 'error', 'leanCoach.inspectError',
          d, editor.document.version, editor.document.uri.toString());
        item.description = d.message.split('\n')[0].slice(0,100);
        item.tooltip = '点击诊断 · 第 ' + (character+1) + ' 列\n' + d.message.slice(0,600);
        item.iconPath = new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground'));
        return item;
      });
      return [cursor, ...entries];
    }
    const mode = (value: 'debug'|'engineer', title: string, icon: string, tip: string) => {
      const active = this.actions.mode() === value;
      const item = row(value,title,active ? 'check' : icon,'leanCoach.switchMode',value);
      if (active) item.description = '当前';
      item.tooltip = tip;
      return item;
    };
    const history = row('history','历史诊断','history','leanCoach.history');
    const count = recent(this.actions.memory.rows).length;
    history.description = this.actions.memory.prefs.enabled ? (count ? '近 30 天 · ' + count : '') : '记录已暂停';
    const settings = row('settings','设置','settings-gear');
    settings.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    const file = editor ? row('file','当前文件','file-code') : row('choose','打开 Lean 文件','folder-opened','workbench.action.quickOpen','.lean');
    if (editor) {
      file.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
      file.description = path.basename(editor.document.fileName);
      file.tooltip = file.description + ' · ' + diagnostics.length + ' 个报错。点击报错定位并分析。';
    }
    return [
      mode('debug','Debug 模式','debug-alt','看报错和 Lean 验证过的改法'),
      mode('engineer','工程师模式','tools','查看候选实验、耗时和剩余目标'),
      row('search','查引理','search','leanCoach.search'),
      row('memory','我的学习记忆','type-hierarchy','leanCoach.mine'), history, settings, file,
    ];
  }

  private async inspect(item: vscode.Diagnostic, version: number, uri: string) {
    const editor = this.source();
    // Resolve again after every edit or diagnostics refresh. Never jump to a
    // similarly numbered line in a different file.
    const current = editor && editor.document.version === version && editor.document.uri.toString() === uri &&
      this.diagnostics(editor).find(d=>d.range.isEqual(item.range) && d.message === item.message);
    if (!editor || !current) {
      this.refresh();
      void vscode.window.showInformationMessage('报错已变化，请重新选择。');
      return;
    }
    const pos = current.range.start;
    editor.selection = new vscode.Selection(pos,pos);
    editor.revealRange(current.range,vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    await this.actions.explain(editor.document.uri,pos);
  }

  private async history() {
    const memory = this.actions.memory;
    const rows = recent(memory.rows).reverse();
    if (!rows.length) {
      const message = memory.prefs.enabled ? '近 30 天没有诊断记录。点击 Lean 文件中的报错开始诊断。' : '学习记忆已暂停，目前没有诊断记录。';
      if (await vscode.window.showInformationMessage(message,'我的学习记忆'))
        await vscode.commands.executeCommand('leanCoach.mine');
      return;
    }
    const choice = await vscode.window.showQuickPick(rows.map(entry=>({
      label: issueLabel(entry),
      description: entry.topic + ' · ' + (entry.fixed ? '已修复' : '未确认'),
      detail: new Date(entry.at).toLocaleString('zh-CN'),
      entry,
    })), {title:'历史诊断 · 当前工作区近 30 天',placeHolder:'搜索报错、指令或修复状态，回车查看记录',matchOnDescription:true,matchOnDetail:true});
    if (choice && recent(memory.rows).includes(choice.entry)) this.actions.review(choice.entry);
  }
}
