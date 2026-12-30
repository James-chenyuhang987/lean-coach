import { afterEach, expect, it, vi } from 'vitest';
import { LeanServer } from '../src/lean/lsp';
import { ExperimentRunner } from '../src/lean/runner';
import { testSettings } from '../scripts/config';

const uri = 'file:///Example.lean';

function host(version = '4.8.0') {
  const server = new LeanServer('/project', 10_000, {}, undefined, version);
  const dispose = vi.fn();
  const connection = {
    onNotification: vi.fn(() => ({ dispose })),
    sendNotification: vi.fn(async () => {}),
    sendRequest: vi.fn(async () => ({}))
  };
  let emit: (event: unknown) => void;
  Object.assign(server, { connection: { ...connection, onNotification(method: string, callback: typeof emit) {
    expect(method).toBe('$/lean/fileProgress');
    emit = callback;
    return connection.onNotification();
  } } });
  const progress = (file: string, revision: number, processing: unknown[] = []) =>
    emit({ textDocument: { uri: file, version: revision }, processing });
  return { server, connection, progress, dispose };
}

afterEach(() => { vi.useRealTimers(); });

it('waits for the edited Lean 4.8 document, then still requests versioned diagnostics', async () => {
  const { server, connection, progress, dispose } = host();
  const result = server.change(uri, 'example : True := by trivial', 4);
  progress(uri, 3);
  progress('file:///Elsewhere.lean', 4);
  progress(uri, 4, [{ kind: 1 }]);
  await new Promise(resolve => setImmediate(resolve));
  expect(connection.sendRequest).not.toHaveBeenCalled();
  progress(uri, 4);
  await expect(result).resolves.toEqual([]);
  expect(connection.sendRequest).toHaveBeenCalledWith('textDocument/waitForDiagnostics', { uri, version: 4 }, expect.anything());
  expect(dispose).toHaveBeenCalledOnce();
});

it('falls back to diagnostics within the original timeout if progress never arrives', async () => {
  vi.useFakeTimers();
  const { server, connection, dispose } = host();
  const result = server.change(uri, '', 2, undefined, 800);
  await vi.advanceTimersByTimeAsync(400);
  await expect(result).resolves.toEqual([]);
  expect(connection.sendRequest).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('stops waiting for progress on cancellation without requesting diagnostics', async () => {
  const { server, connection, dispose } = host();
  const controller = new AbortController();
  const result = server.change(uri, '', 2, controller.signal);
  await Promise.resolve();
  controller.abort();
  await expect(result).rejects.toThrow('Cancelled');
  expect(dispose).toHaveBeenCalledOnce();
  expect(connection.sendRequest).not.toHaveBeenCalled();
});

it('requests diagnostics immediately on other toolchains', async () => {
  const { server, connection } = host('4.30.0');
  await server.change(uri, '', 2);
  expect(connection.onNotification).not.toHaveBeenCalled();
  expect(connection.sendRequest).toHaveBeenCalledOnce();
});

it.each(['4.8.0', '4.30.0'])('reopens the virtual document only for affected header edits on %s', async version => {
  const runner = new ExperimentRunner('/project', '/extension', '/cache', testSettings);
  const server = { open: vi.fn().mockResolvedValue([]), change: vi.fn().mockResolvedValue([]), closeDocument: vi.fn() };
  Object.assign(runner, { server, version });
  const first = 'import Init\n/- 注释 -/ example : True := by trivial';
  const second = first.replace('trivial', 'exact True.intro');
  const third = second.replace('example', 'theorem demo');
  for (const source of [first, second, third, third.replace('import Init', 'import Lean')]) {
    await runner.diagnostics(uri, source);
  }
  const legacy = version === '4.8.0';
  expect(server.open.mock.calls.map(args => args[2])).toEqual(legacy ? [1, 3, 4] : [1]);
  expect(server.change.mock.calls.map(args => args[2])).toEqual(legacy ? [2] : [2, 3, 4]);
  expect(server.closeDocument).toHaveBeenCalledTimes(legacy ? 2 : 0);
});
