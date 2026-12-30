import { t, locale } from '../i18n';
import * as vscode from 'vscode';
import path from 'node:path';
import { inspectTitle, registerInlineErrors } from './inline';
import { CoachUpdates } from './updates';
import { coachId } from '../core/updates';
import type { CoachMode } from '../core/types';
import { issueLabel, topicLabel, recent, type Entry, type Memory } from '../core/debug';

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
  private readonly refreshIcons: () => void;
  private readonly updates: CoachUpdates;

  constructor(context: vscode.ExtensionContext, private readonly actions: SidebarActions) {
    this.refreshIcons = registerInlineErrors(context);
    this.editor = vscode.window.activeTextEditor;
    this.view = vscode.window.createTreeView('leanCoach.home', {treeDataProvider: this});
    this.updates = new CoachUpdates(context, () => this.refresh());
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
          const title = inspectTitle();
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
  refreshLanguage() { this.refreshIcons(); this.refresh(); }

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
    const updates = this.updates;
    if (parent?.id === 'settings') {
      const auto = row('autoUpdate',t('自动更新','Auto Update'),'sync','leanCoach.configureAutoUpdate');
      auto.description = updates.local && updates.hourly
        ? (updates.paused ? t('已暂停','Paused') : t('每小时','Hourly')) : t('跟随 VS Code','VS Code');
      auto.tooltip = t('选择更新方式，或在扩展页管理 VS Code 自动更新。','Choose an update schedule or open the native Auto Update setting.');
      const title = updates.ready ? t(`重载以启用 v${updates.ready}`,`Reload for v${updates.ready}`)
        : updates.busy === 'installing' ? t('正在安装更新…','Installing update…')
        : updates.busy ? t('正在检查更新…','Checking for updates…') : t('检查更新','Check for Updates');
      const check = row('updates',title,updates.ready ? 'refresh' : 'cloud-download','leanCoach.checkForUpdates');
      check.description = 'v' + updates.version;
      check.tooltip = t(`当前窗口正在运行 Lean Coach v${updates.version}`,`Running Lean Coach v${updates.version} in this window`);
      return [
        row('ai',t('AI 解释与模型','AI explanations and model'),'sparkle','leanCoach.settings'),
        row('language',t('切换语言 · English','Language · 简体中文'),'globe','leanCoach.language'),
        auto, check,
        row('options',t('插件设置','Extension settings'),'settings','workbench.action.openSettings','@ext:' + coachId)
      ];
    }
    const editor = this.source();
    const diagnostics = editor ? this.diagnostics(editor) : [];
    if (parent?.id === 'file') {
      if (!editor) return [];
      const cursor = row('cursor',t('诊断光标所在行','Diagnose at cursor'),'target','leanCoach.inspectCursor');
      if (!diagnostics.length) return [cursor, row('empty',t('暂未收到 Lean 报错','No Lean errors reported'),'info')];
      const entries = diagnostics.map((d,index)=>{
        const {line,character} = d.range.start;
        const item = row('error-'+index, t(`第 ${line+1} 行`, `Line ${line+1}`), 'error', 'leanCoach.inspectError',
          d, editor.document.version, editor.document.uri.toString());
        item.description = d.message.split('\n')[0].slice(0,100);
        item.tooltip = t(`点击诊断 · 第 ${character+1} 列`, `Click to diagnose · Column ${character+1}`) + '\n' + d.message.slice(0,600);
        item.iconPath = new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground'));
        return item;
      });
      return [cursor, ...entries];
    }
    const mode = (value: CoachMode, title: string, icon: string, tip: string) => {
      const active = this.actions.mode() === value;
      const item = row(value,title,active ? 'check' : icon,'leanCoach.switchMode',value);
      if (active) item.description = t('当前','Active');
      item.tooltip = tip;
      return item;
    };
    const history = row('history',t('历史诊断','Diagnostic history'),'history','leanCoach.history');
    const count = recent(this.actions.memory.rows).length;
    history.description = this.actions.memory.prefs.enabled ? (count ? t('近 30 天 · ','Past 30 days · ') + count : '') : t('记录已暂停','Recording paused');
    const settings = row('settings',t('设置','Settings'),'settings-gear');
    if (updates.ready) settings.description = t(`v${updates.ready} 待重载`,`v${updates.ready} ready to reload`);
    settings.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    const file = editor ? row('file',t('当前文件','Current file'),'file-code') : row('choose',t('打开 Lean 文件','Open a Lean file'),'folder-opened','workbench.action.quickOpen','.lean');
    if (editor) {
      file.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
      file.description = path.basename(editor.document.fileName);
      const n = diagnostics.length;
      file.tooltip = file.description + ' · ' + t(`${n} 个报错。点击报错定位并分析。`,
        n === 0 ? 'No errors reported.' : `${n} ${n===1?'error':'errors'}. Select an error to diagnose it.`);
    }
    return [
      mode('debug',t('Debug 模式','Debug mode'),'debug-alt',t('看报错和 Lean 验证过的改法','See errors and fixes checked by Lean')),
      mode('engineer',t('工程师模式','Engineer mode'),'tools',t('查看候选实验、耗时和剩余目标','Inspect candidates, timings and remaining goals')),
      mode('beginner',t('初学者模式（预览）','Beginner mode (preview)'),'book',t('跟着光标逐句读证明，点灯泡查看整篇证明','Read each statement at the cursor. Use the bulb for the whole proof.')),
      row('search',t('查引理','Find a lemma'),'search','leanCoach.search'),
      row('memory',t('我的学习记忆','Learning memory'),'type-hierarchy','leanCoach.mine'), history, settings, file,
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
      void vscode.window.showInformationMessage(t('报错已变化，请重新选择。','The error changed. Select it again.'));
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
      const message = memory.prefs.enabled ? t('近 30 天没有诊断记录。点击 Lean 文件中的报错开始诊断。','No diagnoses in the last 30 days. Select an error in a Lean file to begin.') : t('学习记忆已暂停，目前没有诊断记录。','Learning memory is paused. There are no diagnoses yet.');
      if (await vscode.window.showInformationMessage(message,t('我的学习记忆','Learning memory')))
        await vscode.commands.executeCommand('leanCoach.mine');
      return;
    }
    const choice = await vscode.window.showQuickPick(rows.map(entry=>({
      label: issueLabel(entry),
      description: topicLabel(entry.topic) + ' · ' + (entry.fixed ? t('已修复','Fixed') : t('未确认','Unconfirmed')),
      detail: new Date(entry.at).toLocaleString(locale()),
      entry,
    })), {title:t('历史诊断 · 当前工作区近 30 天','Diagnostic history · Past 30 days in this workspace'),placeHolder:t('搜索报错、指令或修复状态，回车查看记录','Search errors, tactics or status, then press Enter to review'),matchOnDescription:true,matchOnDetail:true});
    if (choice && recent(memory.rows).includes(choice.entry)) this.actions.review(choice.entry);
  }
}
