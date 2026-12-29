import { t } from '../i18n';
import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { defaults, recent, type Entry, type Memory } from '../core/debug';
import { schedule } from '../core/review';
import { memoryHtml } from './memory';

export class Profile implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  readonly memory: Memory;
  constructor(private context: vscode.ExtensionContext, private changed: () => void, private back: () => void) {
    const saved = context.workspaceState?.get<Memory>('debug.memory.v1');
    this.memory = { prefs:{ ...defaults, ...saved?.prefs }, rows:recent(saved?.rows ?? []) };
  }

  save() {
    this.memory.rows = recent(this.memory.rows);
    void this.context.workspaceState.update('debug.memory.v1', this.memory).then(undefined, () => {
      void vscode.window.showWarningMessage(t('本次学习记忆未能保存到工作区。','Could not save learning memory in this workspace.'));
    });
    this.draw();
  }
  refreshLanguage() {
    if (!this.panel) return;
    this.panel.title = t('我的 · 学习记忆','Learning memory');
    this.draw();
  }
  private draw(selected?: Entry) {
    if (this.panel) this.panel.webview.html = memoryHtml(this.memory, randomBytes(18).toString('base64'), this.context.extension.packageJSON.version, selected);
  }
  open(selected?: Entry) {
    if (this.panel) { this.panel.reveal(); this.draw(selected); return; }
    const panel = this.panel = vscode.window.createWebviewPanel('leanCoach.mine',t('我的 · 学习记忆','Learning memory'),vscode.ViewColumn.Active,
      {enableScripts:true,localResourceRoots:[]});
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'assets', 'icon.png');
    panel.onDidDispose(()=>{this.panel = undefined;});
    panel.webview.onDidReceiveMessage(async m=>{
      if (!m || this.panel!==panel) return;
      if (m.type==='schedule' && typeof m.again==='boolean') {
        if(schedule(this.memory,m.key,m.at,m.again)) this.save();
        else this.draw();
        return;
      }
      if (m.type==='back') { panel.dispose(); this.back(); return; }
      if (m.type==='pref' && Object.prototype.hasOwnProperty.call(defaults,m.key) && typeof m.value==='boolean') {
        this.memory.prefs[m.key as keyof typeof defaults] = m.value;
      } else if (m.type==='clear' || m.type==='forget') {
        const all=m.type==='clear';
        const confirm=await vscode.window.showWarningMessage(all?t('清空本工作区所有学习记忆？','Clear all learning memory for this workspace?'):t('忘记这一次诊断？','Forget this diagnosis?'),{modal:true},t('确认删除','Delete'));
        if (!confirm || this.panel!==panel) return;
        this.memory.rows = all ? [] : this.memory.rows.filter(r=>r.key!==m.key || r.at!==m.at);
      } else return;
      this.save();
      this.changed();
    });
    this.draw(selected);
  }
  dispose() { this.panel?.dispose(); }
}
