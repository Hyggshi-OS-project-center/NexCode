/**
 * Electron main process — window lifecycle, IPC routing, and native integrations.
 * Idle RAM target: <=150MB total (main + renderer + GPU), measured via
 * Private Bytes on Windows / RSS-minus-shared on Linux with an empty
 * workspace, no terminal, no extension host, devtools closed.
 */
import { app, BrowserWindow, dialog, ipcMain, nativeImage, shell, type NativeImage, session } from 'electron';
import fs from 'fs';
import path from 'path';
import { registerIpcHandlers, shutdownTerminals } from './ipc/handlers';
import { extensionHostManager } from './extensions/extensionHostManager';
import { getAboutWindow } from './about/aboutWindow';
import { getEasterEggWindow } from './easterEgg/easterEggWindow';
import {
  parseOpenPathsFromArgv,
  queueOpenPaths,
  sendPendingOpenPaths,
  setupOpenFileHandlers,
} from './openFiles';
import { shortcutFromInput } from '../shared/shortcuts';
import { UpdateService } from './update/UpdateService';
import { isTrustedIpcEvent } from './ipc/trustedIpc';

const APP_NAME = 'NexCode IDE';
const CRASH_ISSUES_URL = 'https://github.com/Hyggshi-OS-project-center/NexCode/issues';
/** Try loading crash.ogg from .nexcode/extensions first, then fall back to built-in */
function resolveCrashOggPath(): string {
  // Priority 1: in .nexcode/extensions (user can override the crash sound)
  const userDir = app.isPackaged
    ? path.join(process.resourcesPath, '.nexcode', 'extensions')
    : path.join(__dirname, '../../.nexcode/extensions');
  const userPath = path.join(userDir, 'crash.ogg');
  if (fs.existsSync(userPath)) return userPath;

  // Priority 2: .nexcode/extensions/ inside workspace (if available)
  const wsPath = path.join(process.cwd(), '.nexcode', 'extensions', 'crash.ogg');
  if (fs.existsSync(wsPath)) return wsPath;

  // Priority 3: built-in Easter egg
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'src', 'icons', 'Easter_Egg', 'crash.ogg');
  }
  return path.join(__dirname, '../../src/icons/Easter_Egg/crash.ogg');
}
const CRASH_OGG_PATH = resolveCrashOggPath();
function getCrashLogPath(): string {
  try {
    return path.join(app.getPath('userData'), 'crash.log');
  } catch {
    return path.join(process.cwd(), 'crash.log');
  }
}
/** Buffer crash log lines until app.whenReady() resolves */
const crashLogBuffer: string[] = [];
function appendCrashLog(msg: string): void {
  const line = `[${new Date().toISOString()}] ${msg}`;
  crashLogBuffer.push(line);
  // Flush to file asynchronously
  try {
    const logPath = getCrashLogPath();
    fs.appendFileSync(logPath, line + '\n');
  } catch {
    // Best-effort
  }
}

// NOTE: do NOT cap V8 with --max-old-space-size here. A 96MB cap applies to the
// renderer too; Monaco + xterm + pdfjs exceed it during startup, the renderer dies with
// an OOM, 'ready-to-show' never fires and the (show:false) window never appears.
app.commandLine.appendSwitch('disable-gpu-vsync');
app.commandLine.appendSwitch('disable-gpu-program-cache');
app.commandLine.appendSwitch('log-level', '0');

if (process.platform === 'linux') {
  // GPU process on many Linux distros (Mesa/Vulkan driver overhead) costs an
  // extra 40-80MB at idle for no real benefit in a text editor. Force
  // software rendering to remove that process's memory entirely.
  app.disableHardwareAcceleration();
} else if (process.platform === 'win32') {
  // Windows GPU drivers are typically lighter than Linux's Mesa/Vulkan path,
  // so keep hardware acceleration but drop compositing features the editor
  // doesn't need.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}

process.title = APP_NAME;
app.setName(APP_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId('com.nexcode.ide');
}

interface NativeViteDevServer {
  resolvedUrls: { local: string[] };
  listen: () => Promise<void>;
  close: () => Promise<void>;
}

let mainWindow: BrowserWindow | null = null;
const extraWindows = new Set<BrowserWindow>();
let agentWindow: BrowserWindow | null = null;
let crashMessageShown = false;
let updateService: UpdateService | null = null;
let viteDevServer: Promise<NativeViteDevServer> | null = null;

const isDev = !app.isPackaged;

function showCrashMessage(error: unknown): void {
  if (crashMessageShown) return;
  crashMessageShown = true;
  const detail = error instanceof Error ? error.stack ?? error.message : String(error);
  dialog.showErrorBox('NexCode crashed', `(???)\nI don't know what the error is either...\n\n${detail}`);
  void shell.openExternal(CRASH_ISSUES_URL).catch(() => {});
  void playCrashAudio();
  mainWindow?.webContents.openDevTools({ mode: 'detach' });
}

let appReady = false;
app.whenReady().then(() => { appReady = true; });

async function playCrashAudio(): Promise<void> {
  // Can only create BrowserWindows after app is ready
  if (!appReady) return;
  try {
    if (!fs.existsSync(CRASH_OGG_PATH)) return;

    const player = new BrowserWindow({
      show: false,
      frame: false,
      width: 1,
      height: 1,
      skipTaskbar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    const fileUrl = `file://${CRASH_OGG_PATH.replace(/\\/g, '/')}`;
    const html = `<!doctype html><html><body><audio id="a" autoplay><source src="${fileUrl}" type="audio/ogg"></audio><script>
      const a = document.getElementById('a');
      if (a) {
        a.play().catch(() => {});
        a.addEventListener('ended', () => window.close(), { once: true });
        setTimeout(() => window.close(), 10000);
      }
    </script></body></html>`;

    await player.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  } catch {
    // Best-effort only.
  }
}
process.on('uncaughtException', showCrashMessage);
process.on('unhandledRejection', showCrashMessage);

ipcMain.on('app:reportCrash', (_event, detail: { message: string; stack?: string; source?: string }) => {
  if (!isTrustedIpcEvent(_event, [mainWindow?.webContents, agentWindow?.webContents].filter(Boolean) as Electron.WebContents[])) return;
  const message = detail?.message || 'Renderer crash';
  const stack = detail?.stack ? `\n\n${detail.stack}` : '';
  showCrashMessage(new Error(`${detail?.source ? `[${detail.source}] ` : ''}${message}${stack}`));
});

/** Returns true when running as an Insider / Development build. */
function isInsiderBuild(): boolean {
  if (isDev) return true;
  return app.getVersion().toLowerCase().includes('insider');
}

function resolveAppIconPath(): string | undefined {
  const insider = isInsiderBuild();

  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, insider ? 'insider-icon.ico' : 'icon.ico'),
        path.join(path.dirname(process.execPath), 'resources', insider ? 'insider-icon.ico' : 'icon.ico'),
        path.join(process.resourcesPath, 'icon.ico'),
        path.join(path.dirname(process.execPath), 'resources', 'icon.ico'),
      ]
    : [
        path.join(__dirname, '../../src/renderer/public/insider-icon.ico'),
        path.join(__dirname, '../../build/icon.ico'),
        path.join(__dirname, '../../build/icon.png'),
      ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return path.resolve(file);
  }
  return undefined;
}

function resolveAppIcon(): NativeImage | undefined {
  const file = resolveAppIconPath();
  if (!file) return undefined;
  const image = nativeImage.createFromPath(file);
  return image.isEmpty() ? undefined : image;
}

function restrictTopLevelNavigation(window: BrowserWindow): void {
  window.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const current = new URL(window.webContents.getURL());
      const target = new URL(targetUrl);
      const sameRenderer =
        current.protocol === target.protocol &&
        (current.protocol === 'file:'
          ? current.pathname === target.pathname
          : current.origin === target.origin);
      if (!sameRenderer) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
}

function createWindow(asExtra = false): BrowserWindow {
  const icon = resolveAppIcon();
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: APP_NAME,
    frame: false,
    backgroundColor: '#0d1117',
    icon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true,
      spellcheck: false, // dictionary load costs a few MB at idle, not needed for a code editor
      v8CacheOptions: 'bypassHeatCheck',
      // webSecurity is left at its secure default (true). Binary file previews
      // (images / video / audio) work in both modes without disabling it:
      //   - Electron: fs:readFileForEditor returns base64 data URLs.
      //   - Vite browser dev: blob: URLs are created from in-memory File refs.
    },
  });

  if (!asExtra) {
    mainWindow = win;
  } else {
    extraWindows.add(win);
  }

  win.webContents.setZoomFactor(1);
  restrictTopLevelNavigation(win);

  let windowShown = false;
  const showMainWindow = (): void => {
    if (windowShown || win.isDestroyed()) return;
    windowShown = true;
    if (icon && process.platform === 'win32') {
      win.setIcon(icon);
    }
    win.show();
    // Tell the renderer the window is really visible so the splash screen's minimum
    // display time starts now (the renderer boots while the window is still hidden).
    win.webContents
      .executeJavaScript(
        "window.__nexcodeWindowShown = Date.now(); window.dispatchEvent(new Event('nexcode:window-shown'));",
      )
      .catch(() => {});
  };

  win.once('ready-to-show', showMainWindow);
  // Safety net: never leave the user without a window if 'ready-to-show' doesn't fire.
  setTimeout(showMainWindow, 5000);

  win.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = ERR_ABORTED (navigation cancelled)
    appendCrashLog(`did-fail-load ${code} ${desc} ${url}`);
    console.error('[main] did-fail-load', code, desc, url);
    showMainWindow();
  });

  win.webContents.on('render-process-gone', (_e, details) => {
    appendCrashLog(`render-process-gone reason=${details.reason} exitCode=${details.exitCode}`);
    console.error('[main] render-process-gone', details);
    showMainWindow();
    if (details.reason !== 'clean-exit' && !win.isDestroyed()) {
      dialog.showErrorBox(
        'NexCode renderer crashed',
        `Reason: ${details.reason} (exit code ${details.exitCode}).\nLog: ${getCrashLogPath()}`,
      );
    }
  });

  if (!asExtra) {
    win.webContents.once('did-finish-load', () => {
      sendPendingOpenPaths(() => win);
      void updateService?.checkForUpdates(true);
    });
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
        shell.openExternal(parsed.href).catch((err) => {
          console.warn('[main] Failed to open external URL:', url, err);
        });
      }
    } catch (err) {
      console.warn('[main] Invalid window open URL:', url, err);
    }
    return { action: 'deny' };
  });

  // External sites are only embedded in the sandboxed BrowserView iframe.
  // Do not alter response protections on the app's top-level renderer.
  win.webContents.session.webRequest.onHeadersReceived(
    { urls: ['*://*/*'] },
    (details, callback) => {
      if (details.resourceType !== 'subFrame') {
        callback({ responseHeaders: details.responseHeaders });
        return;
      }
      if (details.responseHeaders) {
        // Remove X-Frame-Options
        delete details.responseHeaders['x-frame-options'];
        delete details.responseHeaders['X-Frame-Options'];
        // Remove frame-ancestors from CSP
        if (details.responseHeaders['content-security-policy']) {
          details.responseHeaders['content-security-policy'] = details.responseHeaders['content-security-policy'].map(
            (h: string) => h.replace(/frame-ancestors[^;]*;?/gi, ''),
          );
        }
        if (details.responseHeaders['Content-Security-Policy']) {
          details.responseHeaders['Content-Security-Policy'] = details.responseHeaders['Content-Security-Policy'].map(
            (h: string) => h.replace(/frame-ancestors[^;]*;?/gi, ''),
          );
        }
      }
      callback({ responseHeaders: details.responseHeaders });
    },
  );

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const action = shortcutFromInput(input);
    if (!action) return;
    win.webContents.send('shortcut:trigger', action);
    event.preventDefault();
  });
  
  if (isDev) {
    void (async () => {
      try {
        // When VITE_DEV_SERVER=1 is set, the external dev:renderer script has already
        // started Vite on port 5173 — don't start a duplicate internal server.
        if (process.env.VITE_DEV_SERVER === '1') {
          const devUrl = 'http://localhost:5173';
          if (!win.isDestroyed()) {
            await win.loadURL(devUrl);
            console.log(`[Vite] Loaded external dev server: ${devUrl}`);
          }
          return;
        }

        viteDevServer ??= (async () => {
          const { startViteDevServer } = await import('./viteDevServer');
          return startViteDevServer();
        })();
        const server = await viteDevServer;
        const devUrl = server.resolvedUrls.local[0] ?? 'http://localhost:5173';
        if (!win.isDestroyed()) {
          await win.loadURL(devUrl);
          console.log(`[Vite] Loaded dev server: ${devUrl}`);
        }
      } catch (error) {
        console.error('[Vite] Failed to start dev server:', error);
        const rendererPath = path.join(__dirname, '../../dist/renderer/index.html');
        const hasStaticBuild = fs.existsSync(rendererPath);
        if (hasStaticBuild && !win.isDestroyed()) {
          try {
            await win.loadFile(rendererPath);
            console.log(`[Vite] Falling back to built renderer: ${rendererPath}`);
            return;
          } catch (fallbackError) {
            console.error('[Vite] Failed to load built renderer fallback:', fallbackError);
          }
        }
        if (!hasStaticBuild && !win.isDestroyed()) {
          dialog.showErrorBox(
            'NexCode failed to start',
            'Could not start the Vite dev server and no built renderer was found at:\n' +
              rendererPath +
              '\n\nRun "npm run buildfast" or "npm run dev" and try again.',
          );
          app.quit();
        }
      }
    })();
  } else {
    const rendererPath = path.join(__dirname, '../../dist/renderer/index.html');
    void win.loadFile(rendererPath);
  }

  if (isDev && process.env.NEXUS_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.on('closed', () => {
    if (!asExtra) mainWindow = null;
    else extraWindows.delete(win);
  });

  return win;
}

function resolveAgentRendererPath(): string | null {
  const candidates = [
    path.join(__dirname, '../../dist/agents/renderer/index.html'),
    path.join(__dirname, '../../src/agents/src/renderer/index.html'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function resolveAgentPreloadPath(): string | null {
  const candidates = [
    path.join(__dirname, '../agents/renderer/modules/preload.js'),
    path.join(__dirname, '../../src/agents/src/renderer/modules/preload.js'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function createOrFocusAgentWindow(): void {
  if (agentWindow && !agentWindow.isDestroyed()) {
    if (agentWindow.isMinimized()) agentWindow.restore();
    agentWindow.focus();
    return;
  }

  const rendererPath = resolveAgentRendererPath();
  const preloadPath = resolveAgentPreloadPath();
  if (!rendererPath || !preloadPath) {
    dialog.showErrorBox(
      'AI IDE Agent unavailable',
      'Could not find AI Agent UI files. Please rebuild the app and try again.',
    );
    return;
  }

  agentWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 900,
    minHeight: 560,
    title: 'NexCode AI Agent',
    frame: false,
    backgroundColor: '#1e1e1e',
    parent: mainWindow ?? undefined,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true,
    },
  });

  restrictTopLevelNavigation(agentWindow);
  void agentWindow.loadFile(rendererPath);
  agentWindow.on('closed', () => {
    agentWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    queueOpenPaths(parseOpenPathsFromArgv(argv));
    sendPendingOpenPaths(() => mainWindow);
    const win = mainWindow;
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

setupOpenFileHandlers(() => mainWindow);

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;

  updateService = new UpdateService(() => mainWindow);
  registerIpcHandlers(() => mainWindow, updateService, () => [mainWindow, ...extraWindows, agentWindow, getAboutWindow(), getEasterEggWindow()]);

  ipcMain.handle('fs:readFileBinary', async (event, filePath: string) => {
    if (!isTrustedIpcEvent(event, [mainWindow?.webContents, agentWindow?.webContents].filter(Boolean) as Electron.WebContents[])) {
      throw new Error('IPC request rejected from an untrusted frame');
    }
    const buf = await fs.promises.readFile(filePath);
    return new Uint8Array(buf);
  });

  // Serve the crash audio as a base64 data URL so the renderer can play it
  // from the resolved path (handles both built-in and user-overridden crash.ogg)
  ipcMain.handle('app:getCrashAudio', async (event) => {
    if (!isTrustedIpcEvent(event, [mainWindow?.webContents].filter(Boolean) as Electron.WebContents[])) {
      throw new Error('IPC request rejected from an untrusted frame');
    }
    try {
      const buf = await fs.promises.readFile(CRASH_OGG_PATH);
      const base64 = buf.toString('base64');
      return `data:audio/ogg;base64,${base64}`;
    } catch {
      return null;
    }
  });

  ipcMain.handle('update:check', async (event) => {
    if (!isTrustedIpcEvent(event, [mainWindow?.webContents].filter(Boolean) as Electron.WebContents[])) {
      throw new Error('IPC request rejected from an untrusted frame');
    }
    return updateService ? await updateService.checkForUpdates(false) : { available: false };
  });
  ipcMain.handle('update:start', (event) => {
    if (!isTrustedIpcEvent(event, [mainWindow?.webContents].filter(Boolean) as Electron.WebContents[])) {
      throw new Error('IPC request rejected from an untrusted frame');
    }
    return updateService?.downloadAndInstall();
  });
  ipcMain.on('agent:open', (event) => {
    if (isTrustedIpcEvent(event, [mainWindow?.webContents].filter(Boolean) as Electron.WebContents[])) createOrFocusAgentWindow();
  });
  ipcMain.on('window:new', (event) => {
    const trusted = [mainWindow, ...extraWindows]
      .filter((w): w is BrowserWindow => Boolean(w && !w.isDestroyed()))
      .map((w) => w.webContents);
    if (isTrustedIpcEvent(event, trusted)) createWindow(true);
  });
  ipcMain.on('agent-window:minimize', (event) => {
    if (!isTrustedIpcEvent(event, [agentWindow?.webContents].filter(Boolean) as Electron.WebContents[])) return;
    agentWindow?.minimize();
  });
  ipcMain.on('agent-window:maximize', (event) => {
    if (!isTrustedIpcEvent(event, [agentWindow?.webContents].filter(Boolean) as Electron.WebContents[])) return;
    if (!agentWindow) return;
    if (agentWindow.isMaximized()) agentWindow.unmaximize();
    else agentWindow.maximize();
  });
  ipcMain.on('window:toggleDevtools', (event) => {
    if (!isTrustedIpcEvent(event, [mainWindow?.webContents].filter(Boolean) as Electron.WebContents[])) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.webContents.isDevToolsOpened()) {
        mainWindow.webContents.closeDevTools();
      } else {
        mainWindow.webContents.openDevTools({ mode: 'detach' });
      }
    }
  });
  ipcMain.on('agent-window:close', (event) => {
    if (isTrustedIpcEvent(event, [agentWindow?.webContents].filter(Boolean) as Electron.WebContents[])) agentWindow?.close();
  });
  ipcMain.handle('agent-window:is-maximized', (event) => {
    if (!isTrustedIpcEvent(event, [agentWindow?.webContents].filter(Boolean) as Electron.WebContents[])) {
      throw new Error('IPC request rejected from an untrusted frame');
    }
    return agentWindow?.isMaximized() ?? false;
  });
  queueOpenPaths(parseOpenPathsFromArgv(process.argv));
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  shutdownTerminals();
  void extensionHostManager.shutdown();
  if (viteDevServer) {
    void viteDevServer.then((server) => {
      void server.close();
    });
    viteDevServer = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// YouTube refuses embeds (error 153) when a file:// page sends no Referer
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube-nocookie.com/embed/*'] },
    (details, done) => done({ requestHeaders: { ...details.requestHeaders, Referer: 'https://github.com/Hyggshi-OS-project-center/NexCode' } }),
  );
});
