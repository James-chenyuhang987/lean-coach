import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter, CancellationTokenSource, type MessageConnection } from 'vscode-jsonrpc/node';
import { pathToFileURL } from 'node:url';
import type { Diagnostic, Position } from '../core/types';

export class LeanServer {
  private process?: ChildProcessWithoutNullStreams;
  private connection?: MessageConnection;
  private diagnostics = new Map<string, { version?: number; diagnostics: Diagnostic[] }>();
  private sessions = new Map<string, string>();
  private keepAlive?: NodeJS.Timeout;
  private closed = false;
  constructor(readonly root: string, private timeoutMs: number, private env: NodeJS.ProcessEnv,
    private log: (s: string) => void = () => {}, private leanVersion?: string) {}

  async start(): Promise<void> {
    const child = spawn('lake', ['serve', '--', this.root], { cwd: this.root, env: this.env, stdio: 'pipe' });
    this.process = child;
    this.connection = createMessageConnection(new StreamMessageReader(child.stdout), new StreamMessageWriter(child.stdin));
    this.connection.onNotification('textDocument/publishDiagnostics', (p: { uri: string; version?: number; diagnostics: Diagnostic[] }) => {
      this.diagnostics.set(p.uri, { version: p.version, diagnostics: p.diagnostics });
    });
    this.connection.onRequest((method: string) => {
      if (method === 'workspace/configuration') return [];
      return null;
    });
    this.connection.onError(e => this.log(`LSP transport: ${String(e[0])}`));
    child.stderr.on('data', b => this.log(String(b).trim()));
    child.on('error', e => this.log(`Lean process: ${e.message}`));
    child.on('exit', () => { this.closed = true; this.connection?.dispose(); });
    this.connection.listen();
    await this.request('initialize', {
      processId: process.pid, rootUri: pathToFileURL(this.root).href,
      capabilities: { textDocument: { publishDiagnostics: { versionSupport: true }, synchronization: { dynamicRegistration: false } }, lean: { silentDiagnosticSupport: true } },
      initializationOptions: { hasWidgets: true }
    }, this.timeoutMs);
    await this.connection.sendNotification('initialized', {});
    this.keepAlive = setInterval(() => {
      for (const [uri, sessionId] of this.sessions) void this.connection?.sendNotification('$/lean/rpc/keepAlive', { uri, sessionId });
    }, 10000);
    this.keepAlive.unref();
  }
  async request<T>(method: string, params: unknown, timeout = this.timeoutMs, signal?: AbortSignal): Promise<T> {
    if (!this.connection || this.closed) throw new Error('Lean 服务未运行。');
    if (signal?.aborted) throw new Error('Cancelled');
    const cancel = new CancellationTokenSource();
    let timer: NodeJS.Timeout | undefined;
    let abort: (() => void) | undefined;
    try {
      return await Promise.race([
        this.connection.sendRequest<T>(method, params, cancel.token),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => { cancel.cancel(); reject(new Error(`Timeout: ${method}`)); }, timeout);
          abort = () => { cancel.cancel(); reject(new Error('Cancelled')); };
          signal?.addEventListener('abort', abort, { once: true });
        })
      ]);
    } finally { clearTimeout(timer); if (abort) signal?.removeEventListener('abort', abort); cancel.dispose(); }
  }
  async open(uri: string, text: string, version: number, signal?: AbortSignal, timeout?: number): Promise<Diagnostic[]> {
    await this.connection!.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'lean4', version, text }, dependencyBuildMode: 'never' });
    return this.wait(uri, version, signal, timeout);
  }
  async change(uri: string, text: string, version: number, signal?: AbortSignal, timeout?: number): Promise<Diagnostic[]> {
    const send = () => this.connection!.sendNotification('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] });
    if (this.leanVersion === '4.8.0') {
      // Lean 4.8.0 can leave a waitForDiagnostics request pending when it
      // races a full-document edit. Let this revision finish processing first.
      // Progress alone never certifies the diagnostics or their version.
      const budget = timeout ?? this.timeoutMs;
      const deadline = Date.now() + budget;
      let finish!: () => void;
      const progress = new Promise<void>(resolve => { finish = resolve; });
      const listener = this.connection!.onNotification('$/lean/fileProgress',
        (p: { textDocument: { uri: string; version: number }; processing: unknown[] }) => {
          if (p.textDocument.uri === uri && p.textDocument.version === version && p.processing.length === 0) finish();
        });
      const fallback = setTimeout(finish, Math.min(3000, budget / 2));
      signal?.addEventListener('abort', finish, { once: true });
      try {
        await send();
        if (!signal?.aborted) await progress;
      } finally {
        clearTimeout(fallback);
        listener.dispose();
        signal?.removeEventListener('abort', finish);
      }
      timeout = Math.max(1, deadline - Date.now());
    } else await send();
    return this.wait(uri, version, signal, timeout);
  }
  async wait(uri: string, version: number, signal?: AbortSignal, timeout?: number): Promise<Diagnostic[]> {
    await this.request('textDocument/waitForDiagnostics', { uri, version }, timeout ?? this.timeoutMs, signal);
    const result = this.diagnostics.get(uri);
    if (result?.version !== undefined && result.version !== version) throw new Error('Lean 返回了过期诊断。');
    return result?.diagnostics ?? [];
  }
  async rpc<T>(uri: string, position: Position, method: string, params: unknown, timeout?: number, signal?: AbortSignal): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt++) {
      let sessionId = this.sessions.get(uri);
      if (sessionId === undefined) {
        const result = await this.request<{ sessionId: string }>('$/lean/rpc/connect', { uri }, this.timeoutMs, signal);
        sessionId = result.sessionId; this.sessions.set(uri, sessionId);
      }
      try {
        return await this.request<T>('$/lean/rpc/call', { textDocument: { uri }, position, sessionId, method, params }, timeout, signal);
      } catch (error) {
        if (attempt === 0 && (error as { code?: number }).code === -32900) { this.sessions.delete(uri); continue; }
        throw error;
      }
    }
    throw new Error('Lean RPC 会话重连失败。');
  }
  async closeDocument(uri: string): Promise<void> {
    this.sessions.delete(uri); this.diagnostics.delete(uri);
    if (!this.closed) await this.connection?.sendNotification('textDocument/didClose', { textDocument: { uri } });
  }
  dispose(): void {
    this.closed = true; clearInterval(this.keepAlive); this.sessions.clear(); this.connection?.dispose();
    this.process?.kill('SIGTERM');
    const child = this.process;
    const force = setTimeout(() => { if (child?.exitCode === null) child.kill('SIGKILL'); }, 1500); force.unref();
  }
}
