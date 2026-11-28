import { ipcMain, WebContents } from 'electron';
import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import type { HoscOutputPayload } from '../../shared/types';
import type { IpcMainInvokeEvent } from 'electron';

let activeHoscProcess: ChildProcessWithoutNullStreams | null = null;

export function setupHoscIpcHandlers(isTrusted: (event: IpcMainInvokeEvent) => boolean): void {
  ipcMain.handle(
    'hosc:run',
    async (
      event,
      filePath: string,
      cwd?: string,
      customHoscExe?: string
    ): Promise<{ success: boolean; error?: string }> => {
      if (!isTrusted(event)) throw new Error('IPC request rejected from an untrusted frame');
      // Clean up previous process if running
      if (activeHoscProcess && !activeHoscProcess.killed) {
        activeHoscProcess.kill();
        activeHoscProcess = null;
      }

      if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
        return { success: false, error: `File not found or invalid path: ${filePath}` };
      }

      // Security check: ensure filePath is indeed a file
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) {
          return { success: false, error: `Path is not a file: ${filePath}` };
        }
      } catch {
        return { success: false, error: `Cannot access file: ${filePath}` };
      }

      const workingDir = cwd && fs.existsSync(cwd) ? cwd : path.dirname(filePath);

      // Resolve executable path safely — only allow safe characters for custom executable
      const exeName = process.platform === 'win32' ? 'hosc.exe' : 'hosc';
      let hoscExe = 'hosc';

      if (customHoscExe && typeof customHoscExe === 'string') {
        const cleanExe = customHoscExe.trim();
        // Disallow dangerous shell metacharacters in custom executable path
        if (!/[;&|`$<>]/.test(cleanExe) && fs.existsSync(cleanExe)) {
          hoscExe = cleanExe;
        }
      }

      const webContents: WebContents = event.sender;

      const emitOutput = (type: 'stdout' | 'stderr' | 'system', data: string) => {
        if (!webContents.isDestroyed()) {
          const payload: HoscOutputPayload = { type, data };
          webContents.send('hosc:output', payload);
        }
      };

      emitOutput('system', `▶ Spawning: ${hoscExe} run "${path.basename(filePath)}"\n`);

      try {
        const child = spawn(hoscExe, ['run', filePath], {
          cwd: workingDir,
          env: { ...process.env },
          shell: false,
          windowsHide: true,
        });

        activeHoscProcess = child;

        child.stdout.on('data', (data: Buffer) => {
          emitOutput('stdout', data.toString());
        });

        child.stderr.on('data', (data: Buffer) => {
          emitOutput('stderr', data.toString());
        });

        child.on('error', (err: Error) => {
          emitOutput(
            'system',
            `✖ Failed to start hosc process: ${err.message}\nEnsure 'hosc' executable is installed in system PATH or built under workspace.\n`
          );
          if (activeHoscProcess === child) {
            activeHoscProcess = null;
          }
        });

        child.on('close', (code: number | null) => {
          if (activeHoscProcess === child) {
            activeHoscProcess = null;
          }
          if (code === 0) {
            emitOutput('system', `✔ Process exited cleanly with code 0\n`);
          } else if (code !== null) {
            emitOutput('system', `✖ Process exited with exit code ${code}\n`);
          } else {
            emitOutput('system', `ℹ Process was terminated.\n`);
          }
        });

        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle('hosc:stop', async (event): Promise<void> => {
    if (!isTrusted(event)) throw new Error('IPC request rejected from an untrusted frame');
    if (activeHoscProcess && !activeHoscProcess.killed) {
      activeHoscProcess.kill('SIGINT');
      setTimeout(() => {
        if (activeHoscProcess && !activeHoscProcess.killed) {
          activeHoscProcess.kill('SIGKILL');
        }
      }, 500);
    }
  });
}
