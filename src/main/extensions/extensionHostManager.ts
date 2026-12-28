/**
 * ExtensionHostManager — manages the separate Node.js Extension Host child process.
 *
 * Uses child_process.fork with ELECTRON_RUN_AS_NODE=1 (never shell: true).
 * Safely extracts VSIX archives using fflate before loading the extension's `main` entry point.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Unzip, UnzipInflate } from 'fflate';

export interface ExtHostEventPayload {
  event:
    | 'log'
    | 'showMessage'
    | 'statusBar'
    | 'registerCommand'
    | 'registerWebviewView'
    | 'webviewHtml'
    | 'webviewPostMessage'
    | 'webviewPanelOpen';
  payload: unknown;
}

export interface ExtHostActivateResult {
  ok: boolean;
  error?: string;
  commands?: string[];
  extensionPath?: string;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const REQUEST_TIMEOUT_MS = 30_000;

export class ExtensionHostManager {
  private child: ChildProcess | null = null;
  private reqSeq = 1;
  private pending = new Map<number, PendingRequest>();
  private activeExtensions = new Set<string>();
  private onEvent: ((payload: ExtHostEventPayload) => void) | null = null;

  setEventListener(listener: (payload: ExtHostEventPayload) => void): void {
    this.onEvent = listener;
  }

  getStatus(): { running: boolean; pid: number | null; activeExtensions: string[] } {
    return {
      running: Boolean(this.child && !this.child.killed && this.child.exitCode === null),
      pid: this.child?.pid ?? null,
      activeExtensions: [...this.activeExtensions],
    };
  }

  private ensureHostProcess(): ChildProcess {
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return this.child;
    }

    const scriptPath = path.join(__dirname, 'extensionHostProcess.js');
    const child = fork(scriptPath, [], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      execArgv: ['--max-old-space-size=1024'],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
      },
    });

    child.on('error', (err) => {
      this.onEvent?.({
        event: 'log',
        payload: { level: 'error', args: ['Extension Host process error:', err.message] },
      });
    });

    child.stdout?.on('data', (chunk: Buffer) => {
      this.onEvent?.({
        event: 'log',
        payload: { level: 'info', args: [chunk.toString('utf8').trimEnd()] },
      });
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      this.onEvent?.({
        event: 'log',
        payload: { level: 'error', args: [chunk.toString('utf8').trimEnd()] },
      });
    });

    child.on('message', (msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      const data = msg as Record<string, unknown>;
      if (data.type === 'event') {
        this.onEvent?.({
          event: data.event as ExtHostEventPayload['event'],
          payload: data.payload,
        });
        return;
      }
      if (data.type === 'response' && typeof data.reqId === 'number') {
        const pending = this.pending.get(data.reqId);
        if (!pending) return;
        this.pending.delete(data.reqId);
        clearTimeout(pending.timer);
        if (data.ok) {
          pending.resolve(data.result);
        } else {
          pending.reject(new Error(typeof data.error === 'string' ? data.error : 'Extension Host error'));
        }
      }
    });

    child.on('exit', (code) => {
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`Extension Host exited unexpectedly (code ${code ?? 'unknown'})`));
      }
      this.pending.clear();
      this.activeExtensions.clear();
      if (this.child === child) {
        this.child = null;
      }
    });

    this.child = child;
    return child;
  }

  private sendRequest(payload: Record<string, unknown>): Promise<unknown> {
    const child = this.ensureHostProcess();
    const reqId = this.reqSeq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`Extension Host request timed out (${String(payload.type)})`));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(reqId, { resolve, reject, timer });
      child.send({ ...payload, reqId }, (err) => {
        if (err) {
          this.pending.delete(reqId);
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  private async extractVsixSafely(vsixPath: string, extractRoot: string): Promise<string> {
    const pkgJsonPath = path.join(extractRoot, 'extension', 'package.json');
    const alreadyExtracted = await fs
      .access(pkgJsonPath)
      .then(() => true)
      .catch(() => false);
    if (alreadyExtracted) {
      return path.join(extractRoot, 'extension');
    }

    const resolvedRoot = path.resolve(extractRoot);
    await fs.mkdir(resolvedRoot, { recursive: true });

    await new Promise<void>((resolve, reject) => {
      let failed = false;
      const pendingWrites: Promise<void>[] = [];
      const fail = (err: unknown) => {
        if (failed) return;
        failed = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      const unzipper = new Unzip((file) => {
        if (failed) return;
        const entryName = file.name;
        if (!entryName || entryName.endsWith('/')) return;
        const targetPath = path.resolve(resolvedRoot, entryName);
        if (targetPath !== resolvedRoot && !targetPath.startsWith(`${resolvedRoot}${path.sep}`)) {
          fail(new Error(`Unsafe archive entry rejected: ${entryName}`));
          return;
        }

        const dir = path.dirname(targetPath);
        const writeDone = fs.mkdir(dir, { recursive: true }).then(
          () =>
            new Promise<void>((resFile, rejFile) => {
              const out = createWriteStream(targetPath);
              out.on('error', rejFile);
              out.on('finish', resFile);
              file.ondata = (err, data, final) => {
                if (err) {
                  out.destroy(err);
                  rejFile(err);
                  return;
                }
                if (data.byteLength > 0) out.write(data);
                if (final) out.end();
              };
              file.start();
            }),
        );
        writeDone.catch(fail);
        pendingWrites.push(writeDone);
      });
      unzipper.register(UnzipInflate);

      const stream = createReadStream(vsixPath);
      stream.on('data', (chunk) => {
        if (failed) return;
        try {
          unzipper.push(chunk instanceof Buffer ? new Uint8Array(chunk) : new Uint8Array(Buffer.from(chunk)), false);
        } catch (err) {
          stream.destroy();
          fail(err);
        }
      });
      stream.on('end', () => {
        if (failed) return;
        try {
          unzipper.push(new Uint8Array(0), true);
        } catch (err) {
          fail(err);
          return;
        }
        Promise.all(pendingWrites).then(() => resolve(), fail);
      });
      stream.on('error', fail);
    });

    return path.join(resolvedRoot, 'extension');
  }

  async activateExtension(
    vsixPath: string,
    extensionId: string,
    extensionsDir: string,
    workspacePath?: string | null,
  ): Promise<ExtHostActivateResult> {
    try {
      const safeFolder = extensionId.replace(/[^a-zA-Z0-9._-]/g, '_');
      const extractRoot = path.join(extensionsDir, '.extracted', safeFolder);
      const extensionPath = await this.extractVsixSafely(vsixPath, extractRoot);

      const manifestRaw = await fs.readFile(path.join(extensionPath, 'package.json'), 'utf8');
      const manifest = JSON.parse(manifestRaw) as Record<string, unknown>;
      const mainRel = typeof manifest.main === 'string' ? manifest.main : '';
      if (!mainRel) {
        return { ok: true, commands: [], extensionPath };
      }

      const mainPath = path.resolve(extensionPath, mainRel);
      if (!mainPath.startsWith(`${path.resolve(extensionPath)}${path.sep}`)) {
        throw new Error('Extension main entry point escapes extension directory');
      }

      const result = (await this.sendRequest({
        type: 'activate',
        id: extensionId,
        extensionPath,
        mainPath,
        manifest,
        workspacePath: workspacePath ?? null,
      })) as { commands?: string[] } | undefined;

      this.activeExtensions.add(extensionId);
      return {
        ok: true,
        commands: result?.commands ?? [],
        extensionPath,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async deactivateExtension(extensionId: string): Promise<void> {
    if (!this.child || !this.activeExtensions.has(extensionId)) return;
    try {
      await this.sendRequest({ type: 'deactivate', id: extensionId });
    } catch {
      /* ignore */
    } finally {
      this.activeExtensions.delete(extensionId);
    }
  }

  async executeCommand(command: string, args: unknown[] = []): Promise<unknown> {
    if (!this.child) {
      throw new Error('Extension Host is not running');
    }
    return this.sendRequest({ type: 'executeCommand', command, args });
  }

  async resolveWebviewView(viewId: string): Promise<{ viewId: string; html: string }> {
    if (!this.child) {
      throw new Error('Extension Host is not running');
    }
    return (await this.sendRequest({ type: 'resolveWebviewView', viewId })) as {
      viewId: string;
      html: string;
    };
  }

  async sendWebviewMessage(viewId: string, message: unknown): Promise<void> {
    if (!this.child) return;
    await this.sendRequest({ type: 'webviewMessage', viewId, message });
  }

  async shutdown(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;
    try {
      if (child.connected && !child.killed && child.exitCode === null) {
        child.send({ type: 'shutdown', reqId: this.reqSeq++ }, () => {
          /* ignore EPIPE if IPC pipe closed while shutting down */
        });
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (!child.killed && child.exitCode === null) {
        child.kill();
      }
    } catch {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }
    this.activeExtensions.clear();
    this.pending.clear();
  }
}

export const extensionHostManager = new ExtensionHostManager();
