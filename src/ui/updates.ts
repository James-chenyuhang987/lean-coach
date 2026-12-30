import { existsSync, unwatchFile, watchFile } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { coachId, marketplaceVersion, newer } from '../core/updates';
import { t } from '../i18n';

const hour = 60 * 60 * 1000;
const lastCheck = 'updates.lastCheck';
const config = () => vscode.workspace.getConfiguration('leanCoach');

async function openDetails() {
  try { await vscode.commands.executeCommand('extension.open', coachId); }
  catch { await vscode.commands.executeCommand('workbench.extensions.search', '@id:' + coachId); }
}

// The extension API can still return the running copy after a native update.
// Only consult the active profile's selected version, never cached directories.
function profileIndex(context: vscode.ExtensionContext) {
  const profile = path.dirname(path.dirname(context.globalStorageUri.fsPath));
  const namedProfile = path.basename(path.dirname(profile)) === 'profiles';
  return path.join(namedProfile ? profile : path.dirname(context.extensionPath), 'extensions.json');
}

export class CoachUpdates implements vscode.Disposable {
  readonly version: string;
  readonly local: boolean;
  private readonly index?: string;
  private timer?: NodeJS.Timeout;
  private request?: AbortController;
  private automatic = false;
  private stopped = false;
  ready?: string;
  busy?: 'checking' | 'installing';

  constructor(private context: vscode.ExtensionContext, private changed: () => void) {
    this.version = context.extension.packageJSON.version;
    this.local = context.extensionMode === vscode.ExtensionMode.Production && !vscode.env.remoteName &&
      context.extension.id.toLowerCase() === coachId && !existsSync(path.join(context.extensionPath, 'loogle-bin'));
    context.subscriptions.push(this,
      vscode.commands.registerCommand('leanCoach.configureAutoUpdate', () => this.configure()),
      vscode.commands.registerCommand('leanCoach.checkForUpdates', () => this.check(true)),
    );
    if (!this.local) return;
    this.index = profileIndex(context);
    watchFile(this.index, { persistent: false, interval: 15000 }, this.onInstall);
    void this.installed();
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
      if (['leanCoach.autoUpdate', 'extensions.autoCheckUpdates', 'extensions.autoUpdate'].some(key => event.affectsConfiguration(key))) {
        this.schedule();
        this.changed();
      }
    }));
    this.schedule();
  }

  get hourly() { return config().get('autoUpdate') === 'hourly'; }
  get paused() {
    const extensions = vscode.workspace.getConfiguration('extensions');
    const mode = extensions.get<string | boolean>('autoUpdate');
    return extensions.get('autoCheckUpdates') === false || mode === false || mode === 'off' || mode === 'onlySelectedExtensions';
  }

  private async configure() {
    if (!this.local) return openDetails();
    const current = t('当前','Current');
    const selection = await vscode.window.showQuickPick([
      { label: t('跟随 VS Code','Use VS Code'), value: 'vscode', description: this.hourly ? '' : current,
        detail: t('使用扩展详情页的「自动更新」开关。','Use the Auto Update checkbox on the extension page.') },
      { label: t('每小时自动检查并安装','Check and install hourly'), value: 'hourly', description: this.hourly ? current : '',
        detail: t('仅更新 Lean Coach。手动安装的 VSIX 也会换成商店正式版。','Update only Lean Coach. This also replaces a manually installed VSIX with the stable Marketplace build.') },
      { label: t('管理 VS Code 自动更新…','Manage Auto Update in VS Code…'), value: 'details',
        detail: t('查看或切换此扩展的自动更新。','View or change the native setting for this extension.') },
    ], {title: t('Lean Coach · 自动更新','Lean Coach · Auto Update')});
    if (!selection) return;
    if (selection.value === 'details') return openDetails();
    await config().update('autoUpdate', selection.value, vscode.ConfigurationTarget.Global);
    if (selection.value === 'hourly' && this.paused) {
      void vscode.window.showInformationMessage(t('VS Code 已关闭自动检查或自动更新。仍可手动检查 Lean Coach 更新。',
        'VS Code has disabled automatic checks or updates. You can still check for Lean Coach updates manually.'));
    }
  }

  private schedule() {
    clearTimeout(this.timer);
    if (!this.hourly || this.paused) {
      if (this.automatic) this.request?.abort();
      return;
    }
    const tick = () => {
      const previous = this.context.globalState.get<number>(lastCheck, 0);
      const age = Date.now() - previous;
      const due = age < 0 || age >= hour;
      this.timer = setTimeout(tick, due ? hour : hour - age);
      if (due) void this.check(false);
    };
    tick();
  }

  private readonly onInstall = () => { void this.installed(); };

  private async installed(manual = false) {
    if (!this.index) return false;
    let version: unknown;
    try {
      const entries = JSON.parse(await readFile(this.index, 'utf8'));
      version = entries.find((entry: {identifier?: {id?: string}}) =>
        entry.identifier?.id?.toLowerCase() === coachId)?.version;
    } catch { return false; } // A missing or partially written index is not an update.
    if (this.stopped) return false;
    const next = newer(version, this.version) ? version : undefined;
    const changed = next !== this.ready;
    this.ready = next;
    if (changed) this.changed();
    if (next && (changed || manual)) void this.offerReload(next);
    return version === this.version;
  }

  private async offerReload(version: string) {
    const reload = t('重载窗口','Reload Window');
    const choice = await vscode.window.showInformationMessage(
      t(`Lean Coach v${version} 已安装。当前窗口仍在运行 v${this.version}，重载后生效。`,
        `Lean Coach v${version} is installed. Reload this window to switch from v${this.version}.`), reload);
    if (choice === reload && !this.stopped && this.ready === version) await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }

  private async check(manual: boolean) {
    if (!this.local) return openDetails();
    if (this.busy || this.stopped) return;
    const started = Date.now();
    this.automatic = !manual;
    this.busy = 'checking';
    const controller = this.request = new AbortController();
    this.changed();
    try {
      const selected = await this.installed(manual);
      if (this.ready || controller.signal.aborted || (!manual && !selected)) return;
      const timeout = setTimeout(() => controller.abort(new Error('timeout')), 12000);
      let latest: string;
      try { latest = await marketplaceVersion(controller.signal); }
      finally { clearTimeout(timeout); }
      if (controller.signal.aborted || this.ready) return;
      if (!manual) await this.context.globalState.update(lastCheck, started);
      if (!newer(latest, this.version)) {
        if (manual) void vscode.window.showInformationMessage(
          t(`Lean Coach v${this.version} 暂无可用更新。`, `Lean Coach v${this.version} is up to date.`));
        return;
      }
      if (manual) {
        const install = t('安装更新','Install Update');
        const choice = await vscode.window.showInformationMessage(
          t(`Lean Coach v${latest} 可用，当前运行 v${this.version}。`, `Lean Coach v${latest} is available. Running v${this.version}.`), install);
        if (choice !== install) return;
      }
      // Respect a concurrent update, uninstall or rollback in another window.
      const stillSelected = await this.installed();
      if (this.ready || controller.signal.aborted || (!manual && (!stillSelected || !this.hourly || this.paused))) return;
      this.busy = 'installing';
      this.changed();
      await vscode.commands.executeCommand('workbench.extensions.installExtension', coachId, { installPreReleaseVersion: false });
      await this.installed();
      if (!this.ready && manual && !this.stopped) await openDetails();
    } catch {
      if (!manual || this.stopped || (controller.signal.aborted && controller.signal.reason?.message !== 'timeout')) return;
      const details = t('打开扩展页','Open Extension');
      const message = this.busy === 'installing'
        ? t('Lean Coach 更新未完成。请在扩展页查看详情。','Lean Coach did not finish updating. Check the extension page.')
        : t('暂时无法检查 Lean Coach 更新。请检查网络或稍后重试。','Could not check for Lean Coach updates. Check your connection or try later.');
      void vscode.window.showWarningMessage(message, details).then(action => { if (action === details) void openDetails(); });
    } finally {
      this.request = undefined;
      this.busy = undefined;
      if (!this.stopped) this.changed();
    }
  }

  dispose() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.request?.abort();
    if (this.index) unwatchFile(this.index, this.onInstall);
  }
}
