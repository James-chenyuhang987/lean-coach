import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ExtensionContext } from 'vscode';
import { coachId } from '../src/core/updates';
import { CoachUpdates } from '../src/ui/updates';

const host = vi.hoisted(() => ({
  commands: new Map<string, () => Promise<void>>(),
  config: new Map<string, unknown>(),
  execute: vi.fn(), update: vi.fn(), change: vi.fn(),
  pick: vi.fn(), info: vi.fn(), warn: vi.fn(), latest: vi.fn(),
  read: vi.fn(), watch: vi.fn(), unwatch: vi.fn(), exists: vi.fn(),
}));
vi.mock('node:fs', () => ({ watchFile: host.watch, unwatchFile: host.unwatch, existsSync: host.exists }));
vi.mock('node:fs/promises', () => ({ readFile: host.read }));
vi.mock('../src/core/updates', async importOriginal => ({
  ...await importOriginal<typeof import('../src/core/updates')>(), marketplaceVersion: host.latest,
}));
vi.mock('vscode', () => ({
  ExtensionMode: { Production: 1 }, ConfigurationTarget: { Global: 1 }, env: {},
  commands: {
    registerCommand: (id: string, run: () => Promise<void>) => host.commands.set(id, run),
    executeCommand: host.execute,
  },
  workspace: {
    getConfiguration: (scope: string) => ({
      get: (name: string) => host.config.get(scope + '.' + name),
      update: (name: string, value: string, target: number) => host.update(scope + '.' + name, value, target),
    }),
    onDidChangeConfiguration: host.change,
  },
  window: { showQuickPick: host.pick, showInformationMessage: host.info, showWarningMessage: host.warn },
}));

const hour = 3600000;
const install = ['workbench.extensions.installExtension', coachId, { installPreReleaseVersion: false }];
const check = () => host.commands.get('leanCoach.checkForUpdates')!();
const configure = () => host.commands.get('leanCoach.configureAutoUpdate')!();
const index = (version: string) => JSON.stringify([{ identifier: { id: coachId }, version }]);
const flush = () => vi.advanceTimersByTimeAsync(0);
let updates: CoachUpdates;
function start(mode = 'vscode', lastCheck = 0) {
  host.config.set('leanCoach.autoUpdate', mode);
  updates = new CoachUpdates({
    extensionMode: 1, extension: { id: coachId, packageJSON: { version: '0.9.0' } },
    extensionPath: '/extensions/lean-coach', globalStorageUri: { fsPath: '/User/globalStorage/coach' },
    globalState: { get: () => lastCheck, update: async (_: string, time: number) => { lastCheck = time; } },
    subscriptions: [],
  } as unknown as ExtensionContext, vi.fn());
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  host.commands.clear();
  host.config.clear();
  host.latest.mockResolvedValue('0.9.1');
  host.read.mockResolvedValue(index('0.9.0'));
  host.warn.mockResolvedValue(undefined);
});
afterEach(() => { updates?.dispose(); vi.useRealTimers(); });

it('leaves native updates alone by default and only writes the Lean Coach preference', async () => {
  start();
  await vi.advanceTimersByTimeAsync(2 * hour);
  expect(host.latest).not.toHaveBeenCalled();
  await configure(); // Dismiss the picker.
  expect(host.update).not.toHaveBeenCalled();
  host.pick.mockResolvedValueOnce({ value: 'hourly' });
  await configure();
  expect(host.update.mock.calls).toEqual([['leanCoach.autoUpdate', 'hourly', 1]]);
  expect(host.execute).not.toHaveBeenCalled();
});

it('checks hourly, respects a recent check and installs only stable Lean Coach without reloading', async () => {
  host.latest.mockResolvedValueOnce('0.9.0');
  start('hourly', Date.now() - hour + 60000);
  await vi.advanceTimersByTimeAsync(59999);
  expect(host.latest).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(host.latest).toHaveBeenCalledOnce();
  expect(host.execute).not.toHaveBeenCalled();
  host.execute.mockImplementationOnce(() => { host.read.mockResolvedValue(index('0.9.1')); });
  await vi.advanceTimersByTimeAsync(hour);
  expect(host.latest).toHaveBeenCalledTimes(2);
  expect(host.execute.mock.calls).toEqual([install]);
  expect(updates.ready).toBe('0.9.1');
  expect(host.info).toHaveBeenCalledTimes(1);
});

it('leaves the custom Loogle build intact even with hourly checks enabled', async () => {
  host.exists.mockReturnValue(true);
  start('hourly');
  await vi.advanceTimersByTimeAsync(hour);
  await check();
  expect(host.execute.mock.calls).toEqual([['extension.open', coachId]]);
  expect(host.latest).not.toHaveBeenCalled();
  expect(host.watch).not.toHaveBeenCalled();
});

it.each([
  ['uninstall', '[]'],
  ['downgrade', index('0.8.0')],
])('does not undo a user %s while this window still runs the previous version', async (_, entries) => {
  host.read.mockResolvedValue(entries);
  start('hourly');
  await vi.advanceTimersByTimeAsync(hour);
  expect(updates.ready).toBeUndefined();
  expect(host.latest).not.toHaveBeenCalled();
  expect(host.execute).not.toHaveBeenCalled();
  expect(host.info).not.toHaveBeenCalled();
});

it('checks again for an uninstall while the Marketplace request was in flight', async () => {
  host.latest.mockImplementationOnce(async () => {
    host.read.mockResolvedValue('[]');
    return '0.9.1';
  });
  start('hourly');
  await flush();
  expect(host.latest).toHaveBeenCalledOnce();
  expect(host.execute).not.toHaveBeenCalled();
});

it('recognizes a pending upgrade on startup and ignores a stale reload choice after rollback', async () => {
  let answer!: () => void;
  host.info.mockImplementationOnce((_, reload) => new Promise(done => { answer = () => done(reload); }));
  host.read.mockResolvedValue(index('0.9.1'));
  start('hourly');
  await flush();
  expect(updates.ready).toBe('0.9.1');
  expect(host.latest).not.toHaveBeenCalled();
  expect(host.info).toHaveBeenCalledOnce();
  host.read.mockResolvedValue(index('0.9.0'));
  host.watch.mock.calls[0][2]();
  await flush();
  expect(updates.ready).toBeUndefined();
  answer();
  await flush();
  expect(host.execute).not.toHaveBeenCalled();
});

it('pauses scheduled checks when VS Code disables updates and still honors manual cancellation', async () => {
  host.config.set('extensions.autoUpdate', 'off');
  start('hourly');
  await vi.advanceTimersByTimeAsync(hour);
  expect(host.latest).not.toHaveBeenCalled();
  await check();
  expect(host.latest).toHaveBeenCalledOnce();
  expect(host.info).toHaveBeenCalledOnce();
  expect(host.execute).not.toHaveBeenCalled();
  expect(host.update).not.toHaveBeenCalled();
});

it('does not claim installation until the profile selects a newer version', async () => {
  start();
  host.info.mockImplementationOnce(async (_, install) => install);
  await check();
  expect(host.execute.mock.calls).toEqual([install, ['extension.open', coachId]]);
  expect(updates.ready).toBeUndefined();
  host.read.mockResolvedValue(index('0.9.2'));
  const [file, , onInstall] = host.watch.mock.calls[0];
  expect(file).toBe(path.join('/extensions', 'extensions.json'));
  onInstall();
  await flush();
  expect(updates.ready).toBe('0.9.2');
  expect(host.execute).toHaveBeenCalledTimes(2);
  host.info.mockImplementationOnce(async (_, reload) => reload);
  await check();
  expect(host.execute).toHaveBeenLastCalledWith('workbench.action.reloadWindow');
  expect(host.latest).toHaveBeenCalledTimes(1);
});

it('never double-installs when another window updates during a manual confirmation', async () => {
  start();
  host.info.mockImplementationOnce(async (_, install) => {
    host.read.mockResolvedValue(index('0.9.1'));
    return install;
  });
  await check();
  expect(updates.ready).toBe('0.9.1');
  expect(host.execute).not.toHaveBeenCalled();
});

it.each(['disable', 'dispose'])('coalesces checks and ignores a late response after %s', async action => {
  let resolve!: (version: string) => void;
  host.latest.mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
  start('hourly');
  await flush();
  expect(updates.busy).toBe('checking');
  await check();
  expect(host.latest).toHaveBeenCalledOnce();
  if (action === 'disable') {
    host.config.set('leanCoach.autoUpdate', 'vscode');
    host.change.mock.calls[0][0]({ affectsConfiguration: (key: string) => key === 'leanCoach.autoUpdate' });
  } else {
    updates.dispose();
    expect(host.unwatch).toHaveBeenCalledWith(host.watch.mock.calls[0][0], host.watch.mock.calls[0][2]);
  }
  expect(host.latest.mock.calls[0][0].aborted).toBe(true);
  resolve('0.9.1');
  await vi.advanceTimersByTimeAsync(hour);
  expect(host.latest).toHaveBeenCalledOnce();
  expect(host.execute).not.toHaveBeenCalled();
  expect(host.info).not.toHaveBeenCalled();
});

it('keeps background failures quiet and explains a failed manual retry', async () => {
  host.latest.mockRejectedValue(new Error('offline'));
  start('hourly');
  await flush();
  expect(host.warn).not.toHaveBeenCalled();
  await check();
  expect(host.warn).toHaveBeenCalledOnce();
  expect(updates.busy).toBeUndefined();
  expect(host.execute).not.toHaveBeenCalled();
});
