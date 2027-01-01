import type { AppSettings, ElectronAPI, MediaKind } from '../../shared/types';
import { DEFAULT_SETTINGS } from '../../shared/types';
import { isWebExtensionPath, readWebExtensionPackage } from '../modules/plugin/webExtensionStorage';
import { captureDirectoryFiles, captureSingleFile, readDir as bReadDir, readFileContentAsync as bReadFile, exists as bExists, stat as bStat, writeFile as bWriteFile, mkdir as bMkdir, unlink as bUnlink, rename as bRename, createFileBlobUrl as bCreateBlobUrl, getWorkspaceRoot as bGetWorkspaceRoot } from '../browserFs';
import { importZipArchive } from '../utils/webZipExport';

declare const __NEXCODE_VERSION__: string;

const WEB_SETTINGS_STORAGE_KEY = 'nexcode.web-settings.v1';

/**
 * Web build has no BrowserWindow, so the easter egg is simulated as a
 * floating "fake window" overlay (title bar + draggable + close button)
 * hosting the real easterEgg.html in an iframe. Mirrors the size/position
 * logic of src/main/easterEgg/easterEggWindow.ts as closely as a web page
 * reasonably can.
 */
let webEasterEggWindow: HTMLDivElement | null = null;

function openWebEasterEggWindow(): void {
  if (webEasterEggWindow) {
    webEasterEggWindow.style.zIndex = '100000';
    return;
  }

  const width = 500;
  const height = 580;
  const margin = 20;

  const win = document.createElement('div');
  webEasterEggWindow = win;
  win.className = 'web-easter-egg-window';
  Object.assign(win.style, {
    position: 'fixed',
    right: `${margin}px`,
    bottom: `${margin}px`,
    width: `${Math.min(width, window.innerWidth - margin * 2)}px`,
    height: `${Math.min(height, window.innerHeight - margin * 2)}px`,
    background: '#1e1e1e',
    border: '1px solid #3c3c3c',
    borderRadius: '8px',
    boxShadow: '0 8px 28px rgba(0, 0, 0, 0.5)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    zIndex: '100000',
  } as CSSStyleDeclaration);

  const titlebar = document.createElement('div');
  Object.assign(titlebar.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '6px 10px',
    background: '#2d2d2d',
    color: '#cccccc',
    fontSize: '12px',
    fontFamily: 'system-ui, sans-serif',
    cursor: 'move',
    userSelect: 'none',
  } as CSSStyleDeclaration);
  const titleLabel = document.createElement('span');
  titleLabel.textContent = 'NexCode Easter Egg';
  const closeBtn = document.createElement('button');
  closeBtn.textContent = '\u2715';
  closeBtn.setAttribute('aria-label', 'Close');
  Object.assign(closeBtn.style, {
    background: 'transparent',
    border: 'none',
    color: '#cccccc',
    cursor: 'pointer',
    fontSize: '13px',
    lineHeight: '1',
    padding: '2px 6px',
  } as CSSStyleDeclaration);
  closeBtn.addEventListener('click', closeWebEasterEggWindow);
  titlebar.append(titleLabel, closeBtn);

  // Drag-to-move, since it's meant to feel like a real window.
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startRight = margin;
  let startBottom = margin;
  titlebar.addEventListener('mousedown', (event) => {
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    startRight = parseFloat(win.style.right || '0');
    startBottom = parseFloat(win.style.bottom || '0');
    event.preventDefault();
  });
  window.addEventListener('mousemove', (event) => {
    if (!dragging) return;
    win.style.right = `${startRight - (event.clientX - startX)}px`;
    win.style.bottom = `${startBottom - (event.clientY - startY)}px`;
  });
  window.addEventListener('mouseup', () => { dragging = false; });

  const iframe = document.createElement('iframe');
  iframe.src = 'easterEgg.html';
  iframe.title = 'NexCode Easter Egg';
  Object.assign(iframe.style, {
    flex: '1',
    border: 'none',
  } as CSSStyleDeclaration);

  win.append(titlebar, iframe);
  document.body.appendChild(win);
}

function closeWebEasterEggWindow(): void {
  webEasterEggWindow?.remove();
  webEasterEggWindow = null;
}

function createBrowserElectronAPI(): ElectronAPI {
  if ((window as any).electronAPI) return (window as any).electronAPI as ElectronAPI;

  const noop = () => undefined;
  const noopPromise = async () => undefined;
  const promiseUndefined = async () => undefined;
  const noOpUnsubscribe = () => undefined;

  const api = new Proxy(
    {},
    {
      get(_target, prop: string) {
        switch (prop) {
          case 'isDesktop':
            return false;
          case 'isWeb':
            return true;
          case 'onOpenPaths':
          case 'onShortcut':
          case 'onTerminalData':
          case 'onTerminalCwd':
          case 'onUpdateAvailable':
          case 'onUpdateProgress':
          // Streamed-chat subscriptions. Browser mode has no main process to
          // push deltas, so these return a no-op unsubscribe and the chat
          // panel falls back to a single buffered reply.
          case 'onAiChatDelta':
          case 'onAiChatStatus':
            return (_callback: any) => noOpUnsubscribe;
          case 'aiChatCancel':
            return noop;
          case 'minimizeWindow':
          case 'maximizeWindow':
          case 'closeWindow':
          case 'showAboutWindow':
          case 'openAgent':
            return noop;
          case 'showEasterEggWindow':
            return openWebEasterEggWindow;
          case 'closeEasterEggWindow':
            return closeWebEasterEggWindow;
          case 'toggleDevtools':
            return () => {
              // In browser mode, just use the browser's built-in DevTools (F12)
            };
          case 'getCrashAudio':
            return async () => null;
          case 'openExternal':
          case 'setUpdateChannel':
          case 'writeTerminal':
          case 'resizeTerminal':
          case 'killTerminal':
          case 'isMaximized':
            return promiseUndefined;
          case 'getHomePath':
          case 'createTerminal':
            return async () => null;
          case 'getWorkspacePath':
            return async () => bGetWorkspaceRoot();
          case 'saveFile':
            return async () => null;
          case 'openFolder':
            return async () => {
              const input = document.createElement('input');
              input.type = 'file';
              input.webkitdirectory = true;
              return new Promise<string | null>((resolve) => {
                input.onchange = () => {
                  if (input.files && input.files.length > 0) {
                    const rootPath = captureDirectoryFiles(input.files);
                    resolve(rootPath);
                  } else {
                    resolve(null);
                  }
                  input.remove();
                };
                input.oncancel = () => { resolve(null); input.remove(); };
                input.click();
              });
            };
          case 'openFile':
            return async () => {
              const input = document.createElement('input');
              input.type = 'file';
              return new Promise<string | null>((resolve) => {
                input.onchange = async () => {
                  if (input.files && input.files.length > 0) {
                    const file = input.files[0];
                    if (file.name.toLowerCase().endsWith('.zip')) {
                      const root = file.name.replace(/\.zip$/i, '');
                      await importZipArchive(file, root);
                      resolve(root);
                      input.remove();
                      return;
                    }
                    resolve(captureSingleFile(file));
                  } else {
                    resolve(null);
                  }
                  input.remove();
                };
                input.oncancel = () => { resolve(null); input.remove(); };
                input.click();
              });
            };
          case 'openPdf':
            return async () => false;
          case 'readDir':
            return async (dirPath: string, options?: { showHidden?: boolean }) => {
              const entries = bReadDir(dirPath, options);
              return entries.map(e => ({
                name: e.name,
                path: e.path,
                isDirectory: e.isDirectory,
                size: e.size,
                mtimeMs: e.mtimeMs,
              }));
            };
          case 'exists':
            return async (path: string) => bExists(path);
          case 'stat':
            return async (path: string) => {
              const entry = bStat(path);
              if (!entry) return null;
              return {
                isDirectory: entry.isDirectory,
                size: entry.size,
                mtimeMs: entry.mtimeMs,
              };
            };
          case 'writeFile':
            return async (path: string, content: string) => {
              bWriteFile(path, content);
            };
          case 'unlink':
            return async (path: string) => {
              bUnlink(path);
            };
          case 'mkdir':
            return async (path: string) => {
              bMkdir(path);
            };
          case 'rename':
            return async (oldPath: string, newPath: string) => {
              bRename(oldPath, newPath);
            };
          case 'setWorkspacePath':
            return async (_path: string) => undefined;
          case 'getSettings':
            return async () => {
              try {
                const saved = localStorage.getItem(WEB_SETTINGS_STORAGE_KEY);
                return { ...DEFAULT_SETTINGS, ...(saved ? JSON.parse(saved) : {}) };
              } catch {
                return { ...DEFAULT_SETTINGS };
              }
            };
          case 'setSettings':
            return async (settings: Partial<AppSettings>) => {
              let current: AppSettings = { ...DEFAULT_SETTINGS };
              try {
                const saved = localStorage.getItem(WEB_SETTINGS_STORAGE_KEY);
                if (saved) current = { ...current, ...JSON.parse(saved) };
              } catch {
                // Keep the editor usable when storage is blocked by the browser.
              }
              const updated = { ...current, ...settings };
              try {
                localStorage.setItem(WEB_SETTINGS_STORAGE_KEY, JSON.stringify(updated));
              } catch (error) {
                console.warn('[Web] Could not persist settings:', error);
              }
              return updated;
            };
          case 'getAboutInfo':
            return async () => ({
              productName: 'NexCode IDE',
              version: __NEXCODE_VERSION__,
              description: 'A world-class code editor at its core, built for speed and modern workflows.',
              author: 'Hyggshi OS project center',
              electron: 'Not applicable (Web)',
              iconUrl: null,
            } as any);
          case 'getLatestReleaseNotes':
            return async () => ({
              title: 'Web Preview',
              body: 'Running renderer-web preview',
              url: '',
            } as any);
          case 'getRecentFiles':
            return async () => [];
          case 'pushRecentFile':
          case 'removeRecentFile':
          case 'clearRecentFiles':
            return async () => [];
          case 'searchMarketplaceExtensions':
            return async (query: string, limit = 20) => {
              const normalizedLimit = Math.max(1, Math.min(50, Math.floor(limit) || 20));
              const url = new URL('https://open-vsx.org/api/-/search');
              url.searchParams.set('query', query ?? '');
              url.searchParams.set('size', String(normalizedLimit));
              url.searchParams.set('sortBy', 'downloadCount');
              url.searchParams.set('sortOrder', 'desc');
              try {
                const res = await fetch(url.toString());
                if (!res.ok) return [];
                const data = (await res.json()) as {
                  extensions?: Array<{
                    namespace?: string;
                    name?: string;
                    version?: string;
                    displayName?: string;
                    description?: string;
                    files?: { download?: string; icon?: string };
                    downloadCount?: number;
                    averageRating?: number;
                    reviewCount?: number;
                  }>;
                };
                return (data.extensions ?? [])
                  .filter((ext) => Boolean(ext.files?.download))
                  .map((ext) => {
                    const publisher = ext.namespace ?? '';
                    const name = ext.name ?? '';
                    return {
                      identifier: `${publisher}.${name}`,
                      publisher,
                      name,
                      displayName: ext.displayName || name,
                      description: ext.description || '',
                      version: ext.version || '0.0.0',
                      downloadUrl: ext.files!.download!,
                      iconUrl: ext.files?.icon ?? null,
                      installs: typeof ext.downloadCount === 'number' ? ext.downloadCount : null,
                      rating: typeof ext.averageRating === 'number' ? ext.averageRating : null,
                      ratingCount: typeof ext.reviewCount === 'number' ? ext.reviewCount : null,
                    };
                  });
              } catch {
                return [];
              }
            };
          case 'readFileBinary':
            return async (filePath: string) => {
              if (isWebExtensionPath(filePath)) {
                return (await readWebExtensionPackage(filePath)) ?? new Uint8Array(0);
              }
              return undefined;
            };
          case 'gitExec':
          case 'aiChat':
          case 'aiValidate':
            return promiseUndefined;
          case 'gitStatus':
            return async () => ({ branch: null, isRepo: false });
          case 'readFile':
            return async (path: string) => {
              try {
                return await bReadFile(path);
              } catch {
                return '';
              }
            };
          case 'readFileForEditor':
            return async (path: string) => {
              const entry = bStat(path);
              if (!entry) {
                return { isBinary: false, content: '' };
              }
              // Detect binary/media by extension
              const ext = path.split('.').pop()?.toLowerCase() ?? '';
              const imageExts = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif'];
              const videoExts = ['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv'];
              const audioExts = ['mp3', 'wav', 'ogg', 'flac', 'aac', 'wma', 'm4a'];
              const pdfExt = ['pdf'];

              if (imageExts.includes(ext) || videoExts.includes(ext) || audioExts.includes(ext) || pdfExt.includes(ext)) {
                const kind: MediaKind = imageExts.includes(ext) ? 'image' : videoExts.includes(ext) ? 'video' : audioExts.includes(ext) ? 'audio' : 'pdf';
                const mediaUrl = bCreateBlobUrl(path) ?? '';
                return { isBinary: true, content: '', size: entry.size, mediaKind: kind, mediaUrl, dataBase64: '' };
              }

              try {
                const content = await bReadFile(path);
                return { isBinary: false, content, size: entry.size, mediaKind: null };
              } catch {
                return { isBinary: true, content: '', size: entry.size, mediaKind: null, mediaUrl: '', dataBase64: '' };
              }
            };
          default:
            return promiseUndefined;
        }
      },
    },
  ) as ElectronAPI;

  (window as any).electronAPI = api;
  return api;
}

/** Installs the web fallback when no Electron preload has provided the API. */
export function installBrowserElectronAPI(): void {
  const api = createBrowserElectronAPI();
  if (!(window as any).electronAPI) {
    (window as any).electronAPI = api;
  }
}
