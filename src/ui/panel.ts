import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { HintViewModel } from '../core/types';
import { renderPanelHtml } from './html';

export interface CoachPanelCallbacks {
  next(): void;
  cancel(): void;
  retry(): void;
  revealSource(): void;
  diagramViewed(): void;
  mine(): void;
  search(): Promise<void>;
  applyRepair(version: number): Promise<void>;
  switchMode(): void;
  language(): void;
  settings(): void;
  askModel(): void;
  requestGuidance(): void;
  askStory(): void;
  useLocalStory(): void;
  cancelModel(): void;
  tryStep(code: string, version: number): Promise<void>;
  copyTrial(trialId: string): Promise<void>;
  disposed?(): void;
}
export class CoachPanel implements vscode.Disposable {
  private readonly panel: vscode.WebviewPanel;
  private view?: HintViewModel;
  private isDisposed = false;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(context: vscode.ExtensionContext, callbacks: CoachPanelCallbacks) {
    this.panel = vscode.window.createWebviewPanel('leanCoach', 'Lean Coach', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
      enableScripts: true, localResourceRoots: [], retainContextWhenHidden: false,
    });
    this.panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'assets', 'icon.png');
    this.disposables.push(this.panel.webview.onDidReceiveMessage((message: unknown) => {
      if (!message || typeof message !== 'object' || !this.view) return;
      const data = message as Record<string, unknown>;
      if (data.sessionId !== this.view.sessionId) return;
      if (data.type === 'askStory' || data.type === 'useLocalStory' || data.type === 'cancelStory') {
        if (this.view.status !== 'hint' || !this.view.everyday || this.view.everyday.version !== data.version
          || Object.keys(data).some(k => !['type','sessionId','version'].includes(k))) return;
        if (data.type === 'askStory' && this.view.canAskModel && this.view.storyRequest?.status !== 'loading'
          && this.view.modelSuggestion?.status !== 'loading') callbacks.askStory();
        if (data.type === 'useLocalStory') callbacks.useLocalStory();
        if (data.type === 'cancelStory' && this.view.storyRequest?.status === 'loading') callbacks.cancelModel();
        return;
      }
      if (data.type === 'applyRepair') {
        if (this.view.canApply && typeof data.version === 'number' && this.view.trialVersion === data.version)
          void callbacks.applyRepair(data.version);
        return;
      }
      if (data.type === 'search') {
        if (this.view.trialVersion !== undefined && data.version===this.view.trialVersion) void callbacks.search();
        return;
      }
      if (data.type === 'tryStep') {
        if (this.view.trialVersion !== undefined && data.version === this.view.trialVersion
          && typeof data.code === 'string' && this.view.trial?.status !== 'running') {
          void callbacks.tryStep(data.code, this.view.trialVersion);
        }
        return;
      }
      if (data.type === 'copyTrial') {
        if (typeof data.trialId === 'string') void callbacks.copyTrial(data.trialId);
        return;
      }
      if (Object.keys(data).some(key => key !== 'type' && key !== 'sessionId')) return;
      if (data.type === 'next' && this.view.canAdvance && this.view.status === 'hint') callbacks.next();
      else if (data.type === 'cancel' && ['analyzing', 'hint'].includes(this.view.status)) callbacks.cancel();
      else if (data.type === 'retry' && this.view.canRetry && ['unknown', 'error', 'cancelled'].includes(this.view.status)) callbacks.retry();
      else if (data.type === 'revealSource' && this.view.canRevealSource) callbacks.revealSource();
      else if (data.type === 'diagramViewed' && this.view.box) callbacks.diagramViewed();
      else if (data.type === 'mine') callbacks.mine();
      else if (data.type === 'switchMode') callbacks.switchMode();
      else if (data.type === 'language') callbacks.language();
      else if (data.type === 'settings') callbacks.settings();
      else if (data.type === 'askModel' && this.view.canAskModel && this.view.modelSuggestion?.status !== 'loading') callbacks.askModel();
      else if (data.type === 'requestGuidance' && this.view.canRequestGuidance && this.view.guidanceRequest?.status !== 'loading') callbacks.requestGuidance();
      else if (data.type === 'cancelModel' && this.view.modelSuggestion?.status === 'loading') callbacks.cancelModel();
      else if (data.type === 'cancelGuidance' && this.view.guidanceRequest?.status === 'loading') callbacks.cancelModel();
    }));
    this.disposables.push(this.panel.onDidDispose(() => {
      this.isDisposed = true;
      for (const disposable of this.disposables) disposable.dispose();
      callbacks.disposed?.();
    }));
    context.subscriptions.push(this);
  }
  render(view: HintViewModel): void {
    if (this.isDisposed) return;
    this.view = view;
    this.panel.webview.html = renderPanelHtml(view, randomBytes(18).toString('base64'), this.panel.webview.cspSource);
  }
  reveal(): void { if (!this.isDisposed) this.panel.reveal(vscode.ViewColumn.Beside, true); }
  dispose(): void { if (!this.isDisposed) this.panel.dispose(); }
}
