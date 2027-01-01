/**
 * NexCode IDE — renderer entry point orchestrating all UI modules.
 */
import './monaco-setup';
import type {
  AiAgentAction,
  AiChatAttachment,
  AiChatMessage,
  AiChatResult,
  AiEditorContext,
  AppSettings,
  AppTheme,
  CodeValidationResult,
  ElectronAPI,
  FileStatResult,
  MarketplaceExtensionDetails,
  MarketplaceExtensionResult,
  MediaKind,
  OpenPathsPayload,
  ReadFileForEditorResult,
} from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';
import { EditorManager } from './modules/editor/EditorManager';
import { EditorIdleEasterEgg } from './modules/editor/EditorIdleEasterEgg';
import { BinaryFileView } from './modules/editor/BinaryFileView';
import { MarkdownPreview, renderMarkdown } from './modules/editor/MarkdownPreview';
import { NotebookViewer } from './modules/editor/NotebookViewer';
import { registerPackageJsonScriptCodeLens } from './modules/editor/packageJsonScripts';
import { EditorBanner } from './modules/editor/EditorBanner';
import { UntitledEditorHint } from './modules/editor/UntitledEditorHint';
import { hasManyInvisibleCharacters } from './utils/textAnalysis';
import { Explorer } from './modules/explorer/Explorer';
import { TabManager } from './modules/tabs/TabManager';
import { TabBrowser } from './modules/tabs/TabBrowser';
import { TerminalModule } from './modules/terminal/TerminalModule';
import { joinPath, basename } from './utils/pathUtils';
import { SearchReplace } from './modules/search/SearchReplace';
import { WallpaperEngine } from './modules/wallpaper/WallpaperEngine';
import { WallpaperPanel } from './modules/wallpaper/WallpaperPanel';
import { ImageDiffView } from './modules/editor/ImageDiffView';
import { SearchPanel } from './modules/search/SearchPanel';
import { SettingsPanel, type InstalledExtensionSummary } from './modules/settings/SettingsPanel';
import { WELCOME_TAB_PATH, WelcomeScreen } from './modules/welcome/WelcomeScreen';
import { StatusBar } from './modules/statusbar/StatusBar';
import { ContextMenu, type MenuItem } from './modules/contextmenu/ContextMenu';
import { RenameService } from './modules/Rename/Rename';
import { PluginHost } from './modules/plugin/PluginHost';
import { VsixExtensionStore } from './modules/plugin/VsixExtensionStore';
import {
  isWebExtensionPath,
  pickWebExtensionFile,
  readWebExtensionPackage,
} from './modules/plugin/webExtensionStorage';
import { mountExtHostWebview } from './modules/plugin/ExtHostWebviewBridge';
import { ExtensionMarketplaceView } from './modules/plugin/ExtensionMarketplaceView';
import { renderFileIconTabHtml, setActiveIconTheme } from './utils/fileIcons';
import { KeyboardShortcuts } from './modules/keyboard/KeyboardShortcuts';
import type { ShortcutAction } from '../shared/shortcuts';
import { getRunSpec, type RunSpec } from './utils/runCommand';
import {
  getRunActionsPath,
  parseRunActionsFile,
  buildDefaultRunActionsFile,
  stringifyRunActionsFile,
  substituteRunVariables,
  type RunActionConfiguration,
} from './utils/runActions';
import { parentDir, pathsEqual } from './utils/pathUtils';
import { startMemoryMonitor } from './utils/memoryMonitor';
import { GitPanel } from './modules/git/GitPanel';
import { ChatPanel } from './modules/chat/ChatPanel';
import { DiffEditor } from './modules/editor/DiffEditor';
import type { DiffEditorPendingWrite } from './modules/editor/DiffEditor';
import { BrowserView } from './modules/editor/BrowserView';
import { SplashScreen } from './modules/ui/SplashScreen';
import { WorkspaceTrustManager } from './modules/trust/WorkspaceTrustManager';
import { NexCodeMoments } from './modules/ui/NexCodeMoments';
import { UpdateController } from './modules/update/UpdateController';
import { Debugger as NexDebugger } from './modules/debug/Debugger';
import {
  RELEASE_NOTES_STORAGE_KEY,
  RELEASE_NOTES_TAB_PATH,
  ReleaseNotesView,
} from './modules/releaseNotes/ReleaseNotesView';
import splashImageRandom1Url from '@icons/loading/my-splash-Random1.webp?url';
import splashImageRandom2Url from '@icons/loading/my-splash-Random2.webp?url';
import splashImageRandom3Url from '@icons/loading/my-splash-Random3.webp?url';
import splashImageRandom4Url from '@icons/loading/my-splash-Random4.webp?url';
import splashImageRandom5Url from '@icons/loading/my-splash-Random5.webp?url';
import splashImageRandom6Url from '@icons/loading/my-splash-Random6.webp?url';
import splashImageRandom7Url from '@icons/loading/my-splash-Random7.webp?url';
import splashImageRandom8Url from '@icons/loading/my-splash-Random8.webp?url';
import { captureDirectoryFiles, captureSingleFile, readDir as bReadDir, readFileContentAsync as bReadFile, exists as bExists, stat as bStat, writeFile as bWriteFile, mkdir as bMkdir, unlink as bUnlink, rename as bRename, reset as bReset, createFileBlobUrl as bCreateBlobUrl, getWorkspaceRoot as bGetWorkspaceRoot, BrowserFileEntry } from './browserFs';
import { downloadSingleFile, downloadFolderAsZip, exportWorkspaceAsZip, importZipArchive } from './utils/webZipExport';
import { SessionManager } from './modules/session/SessionManager';

declare const __NEXCODE_VERSION__: string;

const splashImageUrls = [splashImageRandom1Url, splashImageRandom2Url, splashImageRandom3Url, splashImageRandom4Url, splashImageRandom5Url, splashImageRandom6Url, splashImageRandom7Url, splashImageRandom8Url] as const;
const WEB_SETTINGS_STORAGE_KEY = 'nexcode.web-settings.v1';

function getRandomSplashImageUrl(): string {
  return splashImageUrls[Math.floor(Math.random() * splashImageUrls.length)];
}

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

const browserElectronAPI: ElectronAPI = (() => {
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
})();

if (!(window as any).electronAPI) {
  (window as any).electronAPI = browserElectronAPI;
}

interface WatchedFileSnapshot {
  size: number;
  mtimeMs: number;
}

class NexusApp {
  private settings: AppSettings = { ...DEFAULT_SETTINGS };
  private workspacePath: string | null = null;
  private dirtyFiles = new Set<string>();
  private pluginHost = new PluginHost();
  private vsixStore = new VsixExtensionStore((themeId) => {
    if (themeId && this.settings.theme !== themeId) {
      void this.applySettings({ theme: themeId as AppTheme });
    }
  });
  private binaryMeta = new Map<string, ReadFileForEditorResult>();
  private forceTextOpen = new Set<string>();
  private fileSnapshots = new Map<string, WatchedFileSnapshot>();
  private fileWatchTimer: number | null = null;
  private gitRefreshTimer: number | null = null;
  private gitRefreshDebounce: number | null = null;
  private checkingFileChanges = false;
  private unicodeHighlightDisabled = false;
  /** Temporarily prevents auto-save while the unsaved changes dialog is showing */
  private autoSaveSuspended = false;
  /** Original file content at last save — used to restore when user clicks "Don't Save" */
  private originalContent = new Map<string, string>();
  private sessionManager = new SessionManager();
  private hasCommandLineOpenPaths = false;
  private openCommandPalette: () => void = () => {};
  private dismissedUntitledHints = new Set<string>();
  private untitledHint!: UntitledEditorHint;
  private extensionDetails = new Map<
    string,
    {
      extension: MarketplaceExtensionResult;
      installed: boolean;
      activeTab?: 'details' | 'features' | 'changelog';
      docs?: MarketplaceExtensionDetails;
      loadingDocs?: boolean;
    }
  >();

  private editor!: EditorManager;
  private binaryView!: BinaryFileView;
  private editorBanner!: EditorBanner;
  private explorer!: Explorer;
  private extensionsView!: ExtensionMarketplaceView;
  private tabs!: TabManager;
  private terminal!: TerminalModule;
  private search!: SearchReplace;
  private settingsPanel!: SettingsPanel;
  private wallpaper = new WallpaperEngine();
  private wallpaperPanel?: WallpaperPanel;
  private welcome!: WelcomeScreen;
  private statusBar!: StatusBar;
  private contextMenu!: ContextMenu;
  private shortcuts!: KeyboardShortcuts;
  private gitPanel!: GitPanel;
  private chatPanel!: ChatPanel;
  private idleEasterEgg!: EditorIdleEasterEgg;
  private moments!: NexCodeMoments;
  private updates!: UpdateController;
  private mdPreview!: MarkdownPreview;
  private notebookViewer!: NotebookViewer;
  private notebookRawFiles = new Set<string>();
  private releaseNotes!: ReleaseNotesView;
  private renameService!: RenameService;
  private diffEditor!: DiffEditor;
  private tabBrowser!: TabBrowser;
  private browserView!: BrowserView;
  private debuggerModule!: NexDebugger;
  private trustManager!: WorkspaceTrustManager;
  /** Set while the diff editor is reviewing AI changes — suppresses file watcher reloads */
  private diffEditorActive = false;
  /** Trimmed terminal output sample for moment detection — capped to reduce memory */
  private terminalOutputSample = '';
  private settingsApplyQueue: Promise<void> = Promise.resolve();

  private static readonly MAXIMIZE_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 4.5C2 3.11929 3.11929 2 4.5 2H11.5C12.8807 2 14 3.11929 14 4.5V11.5C14 12.8807 12.8807 14 11.5 14H4.5C3.11929 14 2 12.8807 2 11.5V4.5ZM4.5 3C3.67157 3 3 3.67157 3 4.5V11.5C3 12.3284 3.67157 13 4.5 13H11.5C12.3284 13 13 12.3284 13 11.5V4.5C13 3.67157 12.3284 3 11.5 3H4.5Z" fill="currentColor"/></svg>`;
  private static readonly RESTORE_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.08496 4C5.29088 3.4174 5.8465 3 6.49961 3H9.99961C11.6565 3 12.9996 4.34315 12.9996 6V9.5C12.9996 10.1531 12.5822 10.7087 11.9996 10.9146V6C11.9996 4.89543 11.1042 4 9.99961 4H5.08496ZM4.5 5H9.5C10.3284 5 11 5.67157 11 6.5V11.5C11 12.3284 10.3284 13 9.5 13H4.5C3.67157 13 3 12.3284 3 11.5V6.5C3 5.67157 3.67157 5 4.5 5ZM4.5 6C4.22386 6 4 6.22386 4 6.5V11.5C4 11.7761 4.22386 12 4.5 12H9.5C9.77614 12 10 11.7761 10 11.5V6.5C10 6.22386 9.77614 6 9.5 6H4.5Z" fill="currentColor"/></svg>`;

  private async syncWindowControlState(): Promise<void> {
    const maximizeBtn = document.getElementById('btn-maximize');
    if (!maximizeBtn) return;
    try {
      const isMaximized = await window.electronAPI.isMaximized();
      maximizeBtn.innerHTML = isMaximized ? NexusApp.RESTORE_SVG : NexusApp.MAXIMIZE_SVG;
      maximizeBtn.setAttribute('title', isMaximized ? 'Restore' : 'Maximize');
    } catch {
      maximizeBtn.innerHTML = NexusApp.MAXIMIZE_SVG;
      maximizeBtn.setAttribute('title', 'Maximize');
    }
  }

  private getSidebarWidth(): number {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return 280;
    const raw = getComputedStyle(shell).getPropertyValue('--sidebar-width').trim();
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : 280;
  }

  private setSidebarWidth(width: number): void {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return;
    const clamped = Math.max(200, Math.min(width, 520));
    shell.style.setProperty('--sidebar-width', `${clamped}px`);
    requestAnimationFrame(() => this.editor.layout());
  }

  private syncSidebarResizer(): void {
    const shell = document.querySelector('.app-shell');
    const resizer = document.getElementById('sidebar-resizer');
    const collapsed = shell?.classList.contains('sidebar-collapsed') ?? false;
    resizer?.classList.toggle('hidden', collapsed);
  }

  private bindSidebarResizer(): void {
    const resizer = document.getElementById('sidebar-resizer');
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!resizer || !shell) return;

    let dragging = false;
    let lastX = 0;

    const stopDragging = (): void => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    resizer.addEventListener('mousedown', (e: MouseEvent) => {
      if (shell.classList.contains('sidebar-collapsed')) return;
      dragging = true;
      lastX = e.clientX;
      resizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e: MouseEvent) => {
      if (!dragging) return;
      const nextWidth = this.getSidebarWidth() + (e.clientX - lastX);
      lastX = e.clientX;
      this.setSidebarWidth(nextWidth);
    });

    document.addEventListener('mouseup', stopDragging);
    window.addEventListener('blur', stopDragging);
  }

  private getSecondarySidebarWidth(): number {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return 340;
    const raw = getComputedStyle(shell).getPropertyValue('--sidebar-secondary-width').trim();
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 340;
  }

  private setSecondarySidebarWidth(width: number): void {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return;
    const maxWidth = Math.max(400, Math.floor(window.innerWidth * 0.7));
    const clamped = Math.max(260, Math.min(maxWidth, Math.round(width)));
    shell.style.setProperty('--sidebar-secondary-width', `${clamped}px`);
    requestAnimationFrame(() => this.editor.layout());
  }

  private bindSecondarySidebarResizer(): void {
    const resizer = document.getElementById('sidebar-secondary-resizer');
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!resizer || !shell) return;

    let dragging = false;
    let lastX = 0;

    const stopDragging = (): void => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      shell.classList.remove('is-resizing-secondary');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    resizer.addEventListener('mousedown', (e: MouseEvent) => {
      if (!shell.classList.contains('sidebar-secondary-open')) return;
      dragging = true;
      lastX = e.clientX;
      resizer.classList.add('dragging');
      shell.classList.add('is-resizing-secondary');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e: MouseEvent) => {
      if (!dragging) return;
      // Moving mouse left increases the right sidebar width.
      const nextWidth = this.getSecondarySidebarWidth() + (lastX - e.clientX);
      lastX = e.clientX;
      this.setSecondarySidebarWidth(nextWidth);
    });

    document.addEventListener('mouseup', stopDragging);
    window.addEventListener('blur', stopDragging);
  }

  private isLegacySplash2025Enabled(): boolean {
    try {
      return localStorage.getItem('nexcode.legacySplash2025') === '1';
    } catch {
      return false;
    }
  }

  async init(): Promise<void> {
    // Web runs inside a browser tab, where minimize/maximize/close belong to
    // the browser chrome rather than the application titlebar.
    document.body.classList.toggle('web-edition', (window.electronAPI as any)?.isWeb === true);
    const legacySplash2025 = this.isLegacySplash2025Enabled();
    const isDesktop = Boolean((window.electronAPI as any)?.isDesktop && !(window.electronAPI as any)?.isWeb);
    const splash = new SplashScreen({
      minDisplayMs: isDesktop ? 4000 : 1999,
      imageSrc: getRandomSplashImageUrl(),
      imageWidth: 480,
      imageHeight: 270,
    });
    document.getElementById('app-splash')?.classList.toggle('app-splash--legacy-2025', legacySplash2025);
    splash.setStatus(legacySplash2025 ? 'Starting NexCode 2025…' : 'Starting…');

    // Always remove the splash, even if startup throws: its full-screen overlay (z-index 100000)
    // would otherwise block every click and make the whole UI look frozen / un-clickable.
    try {
      window.electronAPI.onOpenPaths((payload) => void this.handleOpenPaths(payload));

      splash.setStatus('Loading settings…');
      this.settings = await window.electronAPI.getSettings();
      document.body.dataset.theme = this.settings.theme;
      document.body.classList.toggle('reduce-motion', this.settings.reducedMotion ?? false);
      this.applyGlobalFont();
      // Sync the saved update channel to main process on startup
      void window.electronAPI.setUpdateChannel(this.settings.updateChannel ?? 'stable');

      splash.setStatus('Loading recent files…');
      // Pre-warm the recent-files cache so the File menu opens instantly.
      this.recentFilesCache = await this.refreshRecentFiles();
      this.recentFilesCacheAt = Date.now();

      splash.setStatus('Registering code snippets…');
      EditorManager.registerSnippets();

      splash.setStatus('Initializing status bar…');
      this.statusBar = new StatusBar();
      this.trustManager = new WorkspaceTrustManager('status-trust', (trusted) => {
        console.log(`[WorkspaceTrust] Trust status changed: ${trusted}`);
      });
      this.moments = new NexCodeMoments();
      this.updates = new UpdateController();
      this.statusBar.applySettings(this.settings);

      splash.setStatus('Loading Monaco editor…');
      this.editor = new EditorManager('monaco-host', this.settings);
      this.idleEasterEgg = new EditorIdleEasterEgg('editor-container');
      this.idleEasterEgg.setEnabled(this.settings.easterEggEnabled ?? true);
      this.binaryView = new BinaryFileView('editor-container');
      this.editorBanner = new EditorBanner('editor-container');
      this.untitledHint = new UntitledEditorHint('editor-container', {
        onSelectLanguage: () => this.openLanguagePicker(),
        onOpenMarkdownEditor: () => this.openUntitledAsMarkdown(),
        onOpenWithAnotherEditor: () => this.openEditorPicker(),
        onDismiss: () => {
          const active = this.tabs.getActivePath();
          if (active) this.dismissedUntitledHints.add(active);
          this.editor.focus();
        },
      });

      splash.setStatus('Loading diff editor…');
      this.diffEditor = new DiffEditor('editor-container');

      splash.setStatus('Loading Markdown preview…');
      this.mdPreview = new MarkdownPreview('editor-container');
      this.notebookViewer = new NotebookViewer('editor-container');
      this.notebookViewer.onViewRaw(() => {
        const active = this.tabs.getActivePath();
        if (active && /\.ipynb$/i.test(active)) {
          this.notebookRawFiles.add(active);
          this.editor.show();
        }
      });
      this.releaseNotes = new ReleaseNotesView('editor-container');
      this.mdPreview.onHide(() => {
        // Restore editor layout after closing preview
        this.editor.show();
        requestAnimationFrame(() => this.editor.layout());
      });

      splash.setStatus('Loading context menus…');
      this.contextMenu = new ContextMenu('context-menu');
      this.renameService = new RenameService({
        isSpecialTab: (path) =>
          this.releaseNotes.isReleaseNotesPath(path) ||
          path === WELCOME_TAB_PATH ||
          path.startsWith('__nexcode_extension__/') ||
          this.isVirtualUntitledPath(path),
        getParentPath: (path) => {
          const lastSlash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
          return lastSlash >= 0 ? path.substring(0, lastSlash) : '';
        },
        pathExists: (path) => window.electronAPI.exists(path),
        renamePath: (oldPath, newPath) => window.electronAPI.rename(oldPath, newPath),
        showAlert: (message) => window.alert(message),
        refreshExplorer: () => this.explorer.refresh(),
        getWorkspacePath: () => this.workspacePath,
        closeTab: (path) => this.tabs.closeTab(path),
      });
      // Wire up the rename service to call the tab manager's inline rename
      this.renameService.setStartInlineRenameCallback((path) => this.tabs.startInlineRename(path));

      splash.setStatus('Loading file explorer…');
      this.explorer = new Explorer(
        'panel-explorer',
        (path, preview) => void this.openFile(path, false, Boolean(preview)),
        this.contextMenu,
        () => void this.openFolder(),
        (line) => this.editor.revealLine(line),
        (oldPath, newPath, isDirectory) => this.handleRenamedPath(oldPath, newPath, isDirectory),
      );
      this.extensionsView = new ExtensionMarketplaceView(document.getElementById('panel-extensions')!);
      this.extensionsView.setInstallFileHandler(() => void this.installExtensionFromDialog());
      this.extensionsView.setMarketplaceInstallHandler((extension) => this.installMarketplaceExtension(extension));
      this.extensionsView.setSelectExtensionHandler((extension, installed) => this.openExtensionDetails(extension, installed));
      void this.explorer.setShowHidden(this.settings.showHiddenFiles ?? false);

      splash.setStatus('Loading extensions…');
      // Defer loading global VSIX extensions until after the first frame settles
      // so unzipping/activating large packages doesn't freeze startup.

      splash.setStatus('Configuring plugin host…');
      this.pluginHost.configure({
        getWorkspacePath: () => this.workspacePath,
        getSettings: () => this.settings,
        getActiveFilePath: () => this.tabs.getActivePath(),
        getActiveText: () => {
          const path = this.tabs.getActivePath();
          return path ? this.editor.getContent(path) : '';
        },
        getActiveLanguageId: () => this.editor.getActiveModel()?.getLanguageId() ?? 'plaintext',
        replaceActiveText: (text) => {
          const path = this.tabs.getActivePath();
          if (!path) return;
          if (this.editor.replaceActiveText(text)) {
            this.onEditorChange(path);
          }
        },
        insertIntoActiveEditor: (text) => this.editor.insertTextAtCursor(text),
        openTextDocument: async (path) => {
          const result = await window.electronAPI.readFileForEditor(path);
          return {
            uri: path,
            fileName: path,
            languageId: result.isBinary ? 'plaintext' : (this.editor.getActiveModel()?.getLanguageId() ?? 'plaintext'),
            getText: () => result.content ?? '',
          };
        },
        showMessage: (message, severity) => {
          const prefix = severity === 'error' ? 'Error' : severity === 'warning' ? 'Warning' : 'Info';
          document.getElementById('status-file')!.textContent = `${prefix}: ${message}`;
          const level: 'info' | 'warn' | 'error' =
            severity === 'error' ? 'error' : severity === 'warning' ? 'warn' : 'info';
          this.pushNotification(message, level);
        },
        setStatus: (message) => {
          document.getElementById('status-file')!.textContent = message;
        },
        readFile: (path) => window.electronAPI.readFile(path),
        writeFile: (path, content) => window.electronAPI.writeFile(path, content),
      });

      splash.setStatus('Loading tab manager…');
      this.tabs = new TabManager(
        'tab-bar',
        (path, x, y) => this.onTabContextMenu(path, x, y),
        (path, newName) => void this.onTabRename(path, newName),
        (path) => this.onBeforeTabClose(path),
      );
      this.tabs.setDoubleClickEmptyHandler(() => void this.newUntitledFile());
      this.tabBrowser = new TabBrowser();

      splash.setStatus('Binding keyboard shortcuts…');
      this.shortcuts = new KeyboardShortcuts(this.createShortcutActions());
      this.shortcuts.bind();
      window.electronAPI.onShortcut((action) => this.executeShortcut(action));

      splash.setStatus('Loading terminal…');
      this.terminal = new TerminalModule(
        'terminal-panel',
        'terminal-container',
        this.settings,
        (e) => this.shortcuts.handleEvent(e),
        (cwd) => void this.syncWorkspaceFromTerminal(cwd),
        (cwd) => this.statusBar.setTerminalCwd(cwd),
        (data) => this.handleTerminalOutput(data),
        (moment) => {
          if (moment === 'legacySplash2025') this.moments.showLegacySplashEnabled();
        },
        (uri) => {
          this.openUrlInBrowser(uri);
        },
      );
      registerPackageJsonScriptCodeLens((scriptName) => {
        void this.terminal.show();
        void this.terminal.sendCommand(`npm run ${scriptName}`, true);
      });

      splash.setStatus('Loading search & replace…');
      this.search = new SearchReplace(this.editor);

      void this.wallpaper.apply(this.settings.wallpaper, this.settings.reducedMotion);
      window.electronAPI.setWindowOpacity?.(this.settings.windowOpacity ?? 1);
      window.addEventListener('nx-wallpaper-file', () =>
        void this.wallpaper.apply(this.settings.wallpaper, this.settings.reducedMotion, true));
      splash.setStatus('Loading settings panel…');
      // Settings panel renders inside the full-page #settings-view tab
      this.settingsPanel = new SettingsPanel('settings-view', this.settings, (partial) =>
        void this.applySettings(partial),
      );
      this.settingsPanel.setUninstallExtensionHandler((extension) => this.uninstallExtensionFromSettings(extension));
      this.settingsPanel.setOpenJsonHandler((scope) => {
        void (async () => {
          try {
            if (window.electronAPI.ensureSettingsJson) {
              const target = await window.electronAPI.ensureSettingsJson(scope, this.workspacePath);
              await this.openFile(target);
            }
          } catch (err) {
            console.warn('[Settings] Failed to open settings.json:', err);
          }
        })();
      });

      splash.setStatus('Loading source control…');
      this.gitPanel = new GitPanel(
        'panel-git',
        (command) => {
          void this.terminal.show();
          void this.terminal.sendCommand(command, true);
        },
        (filePath) => {
          void this.openFile(filePath);
        },
        (filePath, staged) => {
          void this.openGitDiff(filePath, staged);
        },
      );
      this.statusBar.onGitSync(() => {
        void this.gitPanel.refresh().then((s) => this.statusBar.setBranch(s?.branch ?? null, s?.isRepo));
      });

      splash.setStatus('Loading AI chat…');
      this.chatPanel = new ChatPanel(
        'panel-chat',
        () => void this.openSettingsTab(),
        (actions) => this.handleAgentActions(actions),
        () => this.workspacePath,
        () => this.editor.getAiContext(),
        () => this.settings,
        (partial) => void this.applySettings(partial),
      );

      splash.setStatus('Loading welcome screen…');
      this.welcome = new WelcomeScreen('welcome-screen', {
        onShowCommands: () => this.openCommandPalette(),
        onToggleTerminal: () => this.terminal.toggle(),
        onStartDebugging: () => this.debuggerModule.start(),
        onNewFile: () => void this.newUntitledFile(),
      });

      this.editor.setHandlers(
        (path) => this.onEditorChange(path),
        (path, value) => void this.onAutoSave(path, value),
        (line, col, lang) => {
          this.statusBar.setPosition(line, col);
          this.statusBar.setLanguage(lang);
        },
      );

      splash.setStatus('Loading browser view…');
      // Initialize BrowserView for HTML file preview
      this.browserView = new BrowserView('editor-container');

      splash.setStatus('Loading debugger…');
      // Initialize integrated debugger
      this.debuggerModule = new NexDebugger('panel-debug', this.editor, this.terminal);

      const SETTINGS_PATH = '__nexcode_settings__';

      this.tabs.on('select', (path) => {
        this.hideInactiveGitDiff();
        if (path.startsWith('__nexcode_diff__:')) {
          document.getElementById('settings-view')?.classList.add('hidden');
          document.getElementById('extension-detail-view')?.classList.add('hidden');
          document.getElementById('editor-split-root')!.style.display = '';
          void this.showGitDiff(path);
        } else if (path.startsWith('__nexcode_extension__/')) {
          this.showExtensionDetailsTab(path);
        } else if (path === SETTINGS_PATH) {
          // Show settings view, hide Monaco
          this.untitledHint.hide();
          document.getElementById('settings-view')?.classList.remove('hidden');
          document.getElementById('extension-detail-view')?.classList.add('hidden');
          document.getElementById('editor-split-root')!.style.display = 'none';
          document.getElementById('welcome-screen')?.classList.add('hidden');
          this.settingsPanel.update(this.settings);
        } else {
          // Hide settings view, restore Monaco
          document.getElementById('settings-view')?.classList.add('hidden');
          document.getElementById('editor-split-root')!.style.display = '';
          void this.switchToFile(path);
        }
        this.syncSessionState();
      });
      this.tabs.on('close', (path) => {
        if (path === SETTINGS_PATH) {
          this.closeSettingsTab();
        }
        if (path.startsWith('__nexcode_extension__/')) {
          this.extensionDetails.delete(path);
        }
        this.onTabClose(path);
      });

      // Binding Manage (gear) button at bottom of Activity Bar
      this.bindManageAndNotifications();
      splash.setStatus('Binding UI components…');
      this.startFileChangeWatcher();
      this.bindCrashMoments();
      this.bindUI();
      this.bindTitlebarMenus();
      this.bindSidebarResizer();
      this.bindSecondarySidebarResizer();
      this.syncSidebarResizer();
      this.bindContextMenus();
      this.bindCommandPalette();
      this.bindTerminalPanelTabs();

      splash.setStatus('Checking for updates…');
      void this.showSidebarPanel('explorer');
      this.updateViewState();

      // Hot Exit / Session Restore: Restore previous workspace, open tabs, and unsaved drafts
      if (!this.hasCommandLineOpenPaths) {
        splash.setStatus('Restoring previous session…');
        await this.restoreSavedSession();
      }

      window.addEventListener('beforeunload', () => {
        this.syncSessionState();
        this.sessionManager.flush();
      });
    } catch (error) {
      console.error('[init] Startup failed:', error);
    } finally {
      splash.hide();
    }
    // Load heavy background work only after the initial UI is painted and smooth.
    const scheduleAfterPaint = (fn: () => void, delayMs = 250) => {
      window.setTimeout(() => {
        if (typeof requestIdleCallback === 'function') {
          requestIdleCallback(fn, { timeout: 1500 });
        } else {
          fn();
        }
      }, delayMs);
    };
    scheduleAfterPaint(() => {
      void this.vsixStore.loadGlobalExtensions(this.pluginHost).then(() => {
        this.refreshExtensionLists();
      });
    }, 300);
    scheduleAfterPaint(() => {
      this.updates.init();
      void this.openReleaseNotesAfterUpdate();
    }, 1500);
  }

  private notifications: Array<{ id: number; level: 'info' | 'warn' | 'error'; message: string; time: string }> = [];
  private notificationSeq = 1;

  private pushNotification(message: string, level: 'info' | 'warn' | 'error' = 'info'): void {
    const clean = message.trim();
    if (!clean) return;
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.notifications.unshift({ id: this.notificationSeq++, level, message: clean, time });
    if (this.notifications.length > 50) this.notifications.length = 50;
    this.renderNotifications();
  }

  private renderNotifications(): void {
    const badge = document.getElementById('status-notifications-badge');
    const btn = document.getElementById('status-notifications');
    const title = document.getElementById('notifications-title');
    const list = document.getElementById('notifications-list');
    const count = this.notifications.length;

    if (badge) {
      if (count > 0) {
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.classList.remove('hidden');
      } else {
        badge.textContent = '';
        badge.classList.add('hidden');
      }
    }
    if (btn) {
      btn.title = count > 0 ? `${count} ${count === 1 ? 'Notification' : 'Notifications'}` : 'No Notifications';
    }
    if (title) {
      title.textContent = count > 0 ? `NOTIFICATIONS (${count})` : 'NO NEW NOTIFICATIONS';
    }
    if (!list) return;

    if (count === 0) {
      list.innerHTML = `<div class="notifications-empty">No new notifications.</div>`;
      return;
    }

    list.innerHTML = '';
    for (const item of this.notifications) {
      const row = document.createElement('div');
      row.className = `notification-item ${item.level}`;
      const dot = document.createElement('span');
      dot.className = 'notification-dot';
      const body = document.createElement('div');
      body.className = 'notification-body';
      const text = document.createElement('div');
      text.textContent = item.message;
      const meta = document.createElement('div');
      meta.className = 'notification-time';
      meta.textContent = item.time;
      body.appendChild(text);
      body.appendChild(meta);
      row.appendChild(dot);
      row.appendChild(body);
      list.appendChild(row);
    }
  }

  private bindManageAndNotifications(): void {
    const manageBtn = document.getElementById('btn-activity-manage');
    manageBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const rect = manageBtn.getBoundingClientRect();
      const items: MenuItem[] = [
        { label: 'Command Palette…', shortcut: 'Ctrl+Shift+P', action: () => this.openCommandPalette() },
        { separator: true },
        { label: 'Settings', shortcut: 'Ctrl+,', action: () => void this.openSettingsTab() },
        { label: 'Extensions', shortcut: 'Ctrl+Shift+X', action: () => void this.showSidebarPanel('extensions') },
        { label: 'Color Theme…', action: () => this.openColorThemePicker() },
        { separator: true },
        {
          label: 'Check for Updates…',
          action: () => {
            this.pushNotification('Checking for updates…', 'info');
            void window.electronAPI.checkForUpdates().then((res) => {
              if (res?.available) {
                this.pushNotification(`Update available: v${res.info?.latestVersion ?? ''}`, 'info');
              } else if (res?.error) {
                this.pushNotification(`Update check failed: ${res.error}`, 'error');
              } else {
                this.pushNotification('NexCode IDE is up to date.', 'info');
              }
            });
          },
        },
      ];
      this.contextMenu.show(rect.right + 4, Math.max(8, rect.bottom - 220), items);
    });

    const bellBtn = document.getElementById('status-notifications');
    const panel = document.getElementById('notifications-panel');
    const clearBtn = document.getElementById('notifications-clear');
    const closeBtn = document.getElementById('notifications-close');

    this.renderNotifications();

    bellBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      panel?.classList.toggle('hidden');
    });
    clearBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.notifications = [];
      this.renderNotifications();
    });
    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      panel?.classList.add('hidden');
    });
    document.addEventListener('mousedown', (e) => {
      if (!panel || panel.classList.contains('hidden')) return;
      const target = e.target as Node;
      if (panel.contains(target) || bellBtn?.contains(target)) return;
      panel.classList.add('hidden');
    });
  }

  private bindUI(): void {
    document.getElementById('btn-minimize')?.addEventListener('click', () => window.electronAPI.minimizeWindow());
    document.getElementById('btn-maximize')?.addEventListener('click', () => {
      window.electronAPI.maximizeWindow();
      window.setTimeout(() => void this.syncWindowControlState(), 60);
    });
    document.getElementById('btn-close')?.addEventListener('click', () => window.electronAPI.closeWindow());
    window.addEventListener('resize', () => void this.syncWindowControlState());
    void this.syncWindowControlState();

    // Sync terminal prompt label with selected shell
    this.syncTerminalPromptLabel();

    document.getElementById('btn-open-folder')?.addEventListener('click', () => void this.openFolder());
    document.getElementById('btn-run')?.addEventListener('click', () => void this.runActiveFile());
    document.getElementById('status-terminal')?.addEventListener('click', () => this.terminal.toggle());
    document.getElementById('btn-split-down')?.addEventListener('click', () => this.editor.splitDown());
    document.getElementById('status-branch')?.addEventListener('click', () => void this.showSidebarPanel('git'));
    document.getElementById('btn-md-preview')?.addEventListener('click', () => {
      const path = this.tabs.getActivePath();
      const content = path ? (this.editor.getContent(path) ?? '') : '';
      const filename = path ? (path.split(/[\/\\]/).pop() ?? '') : '';
      this.mdPreview.toggle(content, filename, path);
      requestAnimationFrame(() => this.editor.layout());
    });
    document.getElementById('titlebar-path')?.addEventListener('click', () => void this.openQuickAccess());
    document.getElementById('titlebar-btn-agent')?.addEventListener('click', () => window.electronAPI.openAgent());

    document.querySelectorAll('.activity-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const panel = (btn as HTMLElement).dataset.panel;
        if (!panel) return;
        void this.showSidebarPanel(panel);
      });
    });

    document.getElementById('titlebar-btn-sidebar')?.addEventListener('click', (event) => {
      const shell = document.querySelector('.app-shell');
      const collapsed = shell?.classList.toggle('sidebar-collapsed') ?? false;
      (event.currentTarget as HTMLElement).setAttribute('aria-pressed', String(!collapsed));
      this.syncSidebarResizer();
      // No layout() needed — editor-area width is fixed (grid col 2);
      // sidebar slides as an overlay via CSS transform, Monaco never resizes.
    });

    // Toggle Panel — same bottom panel (terminal/problems/output/debug console)
    // that used to be reachable only from the editor toolbar's terminal-quick button.
    // TerminalModule.toggle() syncs this button's active/aria-pressed state itself.
    document.getElementById('titlebar-btn-panel')?.addEventListener('click', () => this.terminal.toggle());

    // Toggle Secondary Sidebar (hosts Chat AI).
    document.getElementById('titlebar-btn-sidebar-right')?.addEventListener('click', () => {
      void this.showSidebarPanel('chat');
    });

    // Back/Forward navigation buttons — open Tab Browser to navigate tabs
    document.getElementById('titlebar-nav-back')?.addEventListener('click', () => {
      // Try to navigate back in history first
      const path = this.tabBrowser.navigateBack();
      if (path) {
        this.tabs.setActive(path);
      } else {
        // No history — open Tab Browser overlay to let user pick a tab
        this.tabBrowser.updateTabs(this.tabs.getTabs(), this.tabs.getActivePath());
        this.tabBrowser.show();
      }
    });
    document.getElementById('titlebar-nav-forward')?.addEventListener('click', () => {
      // Try to navigate forward in history first
      const path = this.tabBrowser.navigateForward();
      if (path) {
        this.tabs.setActive(path);
      } else {
        // No history — open Tab Browser overlay to let user pick a tab
        this.tabBrowser.updateTabs(this.tabs.getTabs(), this.tabs.getActivePath());
        this.tabBrowser.show();
      }
    });

    // F12 — toggle Developer Tools
    document.addEventListener('keydown', (e) => {
      if (e.key === 'F12' && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        e.preventDefault();
        window.electronAPI.toggleDevtools();
      }
    });

    // Ctrl+Tab — open Tab Browser overlay (quick tab switcher)
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        // Update Tab Browser with current tab data before showing
        this.tabBrowser.updateTabs(this.tabs.getTabs(), this.tabs.getActivePath());
        this.tabBrowser.toggle();
      }
    });

    window.addEventListener('beforeunload', () => {
      if (this.fileWatchTimer !== null) window.clearInterval(this.fileWatchTimer);
      this.idleEasterEgg.dispose();
      this.updates.dispose();
      this.terminal.dispose();
    });
  }

  /** Pre-load crash audio so it plays instantly on error */
  private crashAudio: HTMLAudioElement | null = null;

  private async initCrashAudio(): Promise<void> {
    try {
      // Load the crash.ogg as a base64 data URL from the main process
      // The main process resolves the actual path (user override or built-in)
      const audioUrl = await window.electronAPI.getCrashAudio();
      if (!audioUrl) return;
      const audio = new Audio(audioUrl);
      audio.preload = 'auto';
      audio.volume = 0.7;
      audio.load();
      this.crashAudio = audio;
    } catch {
      // Best-effort
    }
  }

  private playCrashAudio(): void {
    if (!this.crashAudio) return;
    try {
      this.crashAudio.currentTime = 0;
      void this.crashAudio.play().catch(() => { });
    } catch {
      // Best-effort
    }
  }

  private bindCrashMoments(): void {
    this.initCrashAudio();
    this.setupGlobalErrorHandling();
  }

  private isIgnoredError(message: string, stack?: string): boolean {
    const text = `${message} ${stack ?? ''}`.toLowerCase();
    return (
      text.includes('canceled') ||
      text.includes('instantiationservice has been disposed') ||
      text.includes('object is disposed') ||
      text.includes('editor has been disposed') ||
      text.includes('aborterror') ||
      text.includes('net::err_') ||
      text.includes('failed to fetch') ||
      text.includes('load failed') ||
      text.includes('resizeobserver loop')
    );
  }

  private setupGlobalErrorHandling(): void {
    window.addEventListener('error', (event) => {
      const target = event.error instanceof Error ? event.error : new Error(event.message || 'Renderer error');
      if (this.isIgnoredError(target.message, target.stack)) {
        event.preventDefault();
        return;
      }
      console.error('[renderer.error]', target);
    });

    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      const err =
        reason instanceof Error
          ? reason
          : new Error(
            typeof reason === 'string'
              ? reason
              : typeof reason?.message === 'string'
                ? reason.message
                : 'Unhandled rejection',
          );
      if (this.isIgnoredError(err.message, err.stack)) {
        event.preventDefault();
        return;
      }
      console.warn('[renderer.unhandledrejection]', reason);
      event.preventDefault();
    });
  }

  private handleTerminalOutput(data: string): void {
    const clean = data.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
    this.terminalOutputSample = (this.terminalOutputSample + clean).slice(-8000);
    const lower = this.terminalOutputSample.toLowerCase();

    const explicitErrorCount = [...lower.matchAll(/(?:found\s+)?(\d+)\s+(?:errors?|diagnostics?)/g)]
      .map((match) => Number(match[1]))
      .filter(Number.isFinite);
    const errorMentions = (lower.match(/\berror\b/g) ?? []).length;
    if (explicitErrorCount.some((count) => count >= 50) || errorMentions >= 50) {
      this.moments.showTooManyErrors();
      this.terminalOutputSample = '';
    }

    if (
      /(?:compiled successfully|build success|build succeeded|built in|✓ built|0 errors)/i.test(clean) &&
      !/(?:failed|error)/i.test(clean)
    ) {
      this.moments.showBuildSuccess();
    }

    if ((new Date().getHours() === 3 || new Date().getHours() === 15) && /\b(?:bug|fix|error|failed)\b/i.test(clean)) {
      this.moments.showBugHunter();
    }
  }

  private openNexCatMode(): void {
    this.moments.showNexCatMode();
    window.electronAPI.showEasterEggWindow();
  }

  private syncActivityPanel(panel: string): void {
    const known = new Set(['explorer', 'search', 'extensions', 'git', 'chat', 'debug', 'settings', 'wallpaper']);
    if (!known.has(panel) && !panel.startsWith('ext:')) return;
    document.querySelectorAll('.activity-item').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.panel === panel);
    });
  }

  private bindTitlebarMenus(): void {
    const titlebar = document.getElementById('titlebar');
    const menuNav = titlebar?.querySelector<HTMLElement>('.titlebar-menu');
    const menuButtons = [...document.querySelectorAll<HTMLElement>('[data-titlebar-menu]')];
    const moreBtn = document.getElementById('titlebar-menu-more') as HTMLButtonElement | null;
    const overflowItems: HTMLElement[] = [];

    menuButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const menu = btn.dataset.titlebarMenu;
        if (!menu) return;
        const rect = btn.getBoundingClientRect();
        this.contextMenu.show(rect.left, rect.bottom + 2, this.buildTitlebarMenu(menu));
      });
    });

    if (moreBtn) {
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!overflowItems.length) return;
        const rect = moreBtn.getBoundingClientRect();
        const items: MenuItem[] = overflowItems.map((btn) => {
          const menuId = btn.dataset.titlebarMenu ?? '';
          const label = btn.textContent?.trim() || menuId;
          return {
            label: `${label}  ›`,
            action: () => {
              this.contextMenu.show(rect.left, rect.bottom + 2, this.buildTitlebarMenu(menuId));
            },
          };
        });
        this.contextMenu.show(rect.left, rect.bottom + 2, items);
      });
    }

    const updateOverflow = () => {
      if (!titlebar || !menuNav || !moreBtn) return;
      // Show all buttons temporarily so we can measure their true widths.
      overflowItems.length = 0;
      for (const btn of menuButtons) btn.classList.remove('overflow-hidden');
      moreBtn.classList.add('hidden');

      const dragEl = titlebar.querySelector<HTMLElement>('.titlebar-drag');
      const navEl = titlebar.querySelector<HTMLElement>('.titlebar-nav');
      const controlsEl = titlebar.querySelector<HTMLElement>('.titlebar-controls');

      const reservedWidth =
        (dragEl?.getBoundingClientRect().width ?? 0) +
        (navEl?.getBoundingClientRect().width ?? 0) +
        (controlsEl?.getBoundingClientRect().width ?? 0) +
        380; // reserve comfortable space for the titlebar path/search pill like VS Code
      const maxMenuWidth = Math.max(80, titlebar.clientWidth - reservedWidth);

      if (menuNav.scrollWidth <= maxMenuWidth) return;

      moreBtn.classList.remove('hidden');
      const moreWidth = moreBtn.getBoundingClientRect().width || 30;
      const limit = Math.max(moreWidth, maxMenuWidth - moreWidth - 4);

      for (let i = menuButtons.length - 1; i >= 0; i -= 1) {
        if (menuNav.scrollWidth <= maxMenuWidth) break;
        const btn = menuButtons[i];
        btn.classList.add('overflow-hidden');
        overflowItems.unshift(btn);
        if (menuNav.scrollWidth <= limit) break;
      }

      if (overflowItems.length === 0) {
        moreBtn.classList.add('hidden');
      }
    };

    updateOverflow();
    if (titlebar && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => requestAnimationFrame(updateOverflow));
      ro.observe(titlebar);
    } else {
      window.addEventListener('resize', updateOverflow);
    }
  }

  private buildTitlebarMenu(menu: string): MenuItem[] {
    const ed = (id: string) => (): void => {
      void this.editor.runEditorAction(id);
    };
    switch (menu) {
      case 'file':
        return this.buildFileMenuItems();
      case 'edit':
        return [
          { label: 'Undo', shortcut: 'Ctrl+Z', action: () => ed('editor.action.undo')() },
          { label: 'Redo', shortcut: 'Ctrl+Y', action: () => ed('editor.action.redo')() },
          { separator: true },
          { label: 'Cut', shortcut: 'Ctrl+X', action: () => ed('editor.action.clipboardCutAction')() },
          { label: 'Copy', shortcut: 'Ctrl+C', action: () => ed('editor.action.clipboardCopyAction')() },
          { label: 'Paste', shortcut: 'Ctrl+V', action: () => ed('editor.action.clipboardPasteAction')() },
          { separator: true },
          { label: 'Insert Font', action: () => this.insertConfiguredFont() },
          { separator: true },
          { label: 'Find', shortcut: 'Ctrl+F', action: () => this.search.show(false) },
          { label: 'Replace', shortcut: 'Ctrl+H', action: () => this.search.show(true) },
        ];
      case 'selection':
        return [
          { label: 'Select All', shortcut: 'Ctrl+A', action: () => ed('editor.action.selectAll')() },
          { label: 'Expand Selection', shortcut: 'Shift+Alt+→', action: () => ed('editor.action.smartSelect.expand')() },
          { label: 'Shrink Selection', shortcut: 'Shift+Alt+←', action: () => ed('editor.action.smartSelect.shrink')() },
          { separator: true },
          { label: 'Toggle Line Comment', shortcut: 'Ctrl+/', action: () => ed('editor.action.commentLine')() },
        ];
      case 'view':
        return [
          { label: 'Explorer', action: () => void this.showSidebarPanel('explorer') },
          { label: 'Search', action: () => void this.showSidebarPanel('search') },
          { label: 'Extensions', action: () => void this.showSidebarPanel('extensions') },
          { label: 'Source Control', action: () => void this.showSidebarPanel('git') },
          { label: 'Chat AI', action: () => void this.showSidebarPanel('chat') },
          { label: 'Settings', shortcut: 'Ctrl+,', action: () => void this.openSettingsTab() },
          { separator: true },
          { label: 'Terminal', shortcut: 'Ctrl+`', action: () => this.terminal.toggle() },
          {
            label: 'Toggle Primary Side Bar', action: () => {
              document.querySelector('.app-shell')?.classList.toggle('sidebar-collapsed');
              requestAnimationFrame(() => this.editor.layout());
            }
          },
          { separator: true },
          { label: 'Zoom In', action: () => ed('editor.action.fontZoomIn')() },
          { label: 'Zoom Out', action: () => ed('editor.action.fontZoomOut')() },
          { label: 'Reset Zoom', action: () => ed('editor.action.fontZoomReset')() },
        ];
      case 'go':
        return [
          { label: 'Go to Line…', shortcut: 'Ctrl+G', action: () => ed('editor.action.gotoLine')() },
          { label: 'Go to Symbol…', shortcut: 'Ctrl+Shift+O', action: () => ed('editor.action.quickOutline')() },
          { separator: true },
          { label: 'Go to Bracket', action: () => ed('editor.action.jumpToBracket')() },
        ];
      case 'run':
        return [
          { label: 'Run Active File', shortcut: 'F5', action: () => void this.runActiveFile() },
          { separator: true },
          {
            label: 'Open Run Configurations (actions.json)',
            action: () => void this.openRunActionsFile(),
          },
        ];
      case 'terminal':
        return [
          { label: 'New Terminal', action: () => void this.terminal.createTerminal() },
          { label: 'Toggle Terminal', action: () => this.terminal.toggle() },
          { label: 'Focus Terminal', action: () => void this.terminal.show() },
        ];
      case 'help':
        return [
          {
            label: 'Welcome',
            action: () => this.openWelcome(),
          },
          { separator: true },
          {
            label: 'Extension Marketplace',
            action: () => void this.openExtensionMarketplace(),
          },
          {
            label: "What's New",
            action: () => void this.openReleaseNotes(),
          },
          { separator: true },
          {
            label: 'Open AI IDE Agent',
            action: () => window.electronAPI.openAgent(),
          },
          { separator: true },
          {
            label: 'Toggle Developer Tools',
            shortcut: 'F12',
            action: () => window.electronAPI.toggleDevtools(),
          },
          { separator: true },
          {
            label: 'Report Issue',
            action: () => void this.openReportIssue(),
          },
          {
            label: 'View License',
            action: () => void this.showLicense(),
          },
          {
            label: 'About NexCode IDE',
            action: () => void this.showAbout(),
          },
        ];
      default:
        return [];
    }
  }

  private async showSidebarPanel(panel: string): Promise<void> {
    const shell = document.querySelector('.app-shell');

    // Settings opens as a full-page tab in the editor area — keep the current sidebar intact.
    if (panel === 'settings') {
      void this.openSettingsTab();
      return;
    }

    // Chat AI lives in the Secondary Side Bar — toggle it independently.
    if (panel === 'chat') {
      const isOpen = shell?.classList.toggle('sidebar-secondary-open') ?? false;
      document.getElementById('titlebar-btn-sidebar-right')?.setAttribute('aria-pressed', String(isOpen));
      this.syncActivityPanel(panel);
      if (isOpen) this.chatPanel.show();
      requestAnimationFrame(() => this.editor.layout());
      return;
    }

    shell?.classList.remove('sidebar-collapsed');
    shell?.classList.toggle('settings-expanded', panel === 'settings');
    this.syncActivityPanel(panel);
    this.syncSidebarResizer();

    const title = document.getElementById('sidebar-title')!;
    const isExtPanel = panel.startsWith('ext:');
    (['explorer', 'search', 'extensions', 'git', 'debug', 'settings', 'wallpaper'] as const).forEach((id) => {
      document.getElementById(`panel-${id}`)?.classList.toggle('hidden', id !== panel);
    });
    const extViewPanel = document.getElementById('panel-ext-view');
    extViewPanel?.classList.toggle('hidden', !isExtPanel);

    // Switching sidebar panels can cause browser to reset SVG gradient rendering
    // context, blanking any inline SVG icons in the tab bar. Double RAF ensures
    // layout is fully committed before re-injecting SVG content.
    requestAnimationFrame(() => requestAnimationFrame(() => this.tabs.refreshIcons()));

    const openFolderBtn = document.getElementById('btn-open-folder');
    openFolderBtn?.classList.toggle('hidden', panel === 'git' || panel === 'debug' || panel === 'extensions' || panel === 'wallpaper' || isExtPanel);

    if (isExtPanel && extViewPanel) {
      this.explorer.hide();
      const containerId = panel.slice('ext:'.length);
      const item = this.vsixStore.getActivityBarItems().find((entry) => entry.id === containerId);
      if (!item) {
        title.textContent = 'EXTENSION';
        extViewPanel.innerHTML = `<div class="ext-view-empty">Extension view container not found.</div>`;
        return;
      }
      title.textContent = item.title.toUpperCase();
      extViewPanel.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'ext-view-panel';
      extViewPanel.appendChild(wrap);
      const firstView = item.views[0];
      if (!firstView) {
        wrap.innerHTML = `<div class="ext-view-empty"><strong>${item.title}</strong> is installed, but does not declare any sidebar views.</div>`;
        return;
      }
      try {
        await mountExtHostWebview(firstView.id, wrap);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        wrap.innerHTML = `<div class="ext-view-empty"><strong>${item.title}</strong><br/><br/>Could not render view <code>${firstView.id}</code> in NexCode yet.<br/><span style="opacity:0.75">${msg}</span></div>`;
      }
      return;
    }

    if (panel === 'explorer') {
      title.textContent = 'EXPLORER';
      this.explorer.show();
      if (this.workspacePath) await this.explorer.loadFolder(this.workspacePath);
      else await this.explorer.refresh();
    } else if (panel === 'search') {
      title.textContent = 'SEARCH';
      this.explorer.hide();
      this.searchPanel ??= new SearchPanel(document.getElementById('panel-search')!, {
        root: () => this.workspacePath,
        hasUnsaved: () => this.dirtyFiles.size > 0,
        open: (path, line, column) => void this.openFile(path).then(() => this.editor.revealLine(line, column)),
      });
      requestAnimationFrame(() => this.searchPanel?.focus());
    } else if (panel === 'git') {
      title.textContent = 'SOURCE CONTROL';
      this.explorer.hide();
      this.gitPanel.setWorkspace(this.workspacePath);
      this.settingsPanel.setWorkspacePath(this.workspacePath);
      this.editor.setWorkspacePath(this.workspacePath);
      void this.gitPanel.refresh().then((s) => this.statusBar.setBranch(s?.branch ?? null, s?.isRepo));
    } else if (panel === 'wallpaper') {
      title.textContent = 'WALLPAPER';
      this.explorer.hide();
      this.wallpaperPanel ??= new WallpaperPanel(
        document.getElementById('panel-wallpaper')!,
        () => this.settings.wallpaper,
        (wallpaper) => this.applySettings({ wallpaper }),
      );
      void this.wallpaperPanel.render();
    } else if (panel === 'debug') {
      title.textContent = 'RUN AND DEBUG';
      this.explorer.hide();
      this.debuggerModule.syncBreakpointsUI();
    } else if (panel === 'extensions') {
      title.textContent = 'EXTENSIONS';
      this.explorer.hide();
      this.extensionsView.setInstalledExtensions(this.vsixStore.getExtensions());
    } else if (panel === 'settings') {
      // Settings opens as a full-page tab in the editor area, not in the sidebar.
      void this.openSettingsTab();
      return;
    }
  }

  /** Open Settings as a full-page tab in the editor area (like VS Code's Settings tab). */
  private openSettingsTab(): void {
    const SETTINGS_PATH = '__nexcode_settings__';
    // openTab() adds the tab and marks it active but does NOT emit 'select',
    // so we must manually show the settings view here.
    this.tabs.openTab(SETTINGS_PATH);

    document.getElementById('settings-view')?.classList.remove('hidden');
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    const splitRoot = document.getElementById('editor-split-root');
    if (splitRoot) splitRoot.style.display = 'none';
    document.getElementById('welcome-screen')?.classList.add('hidden');

    this.settingsPanel.update(this.settings);
  }

  /** Hide the Settings tab and restore the editor view. */
  private closeSettingsTab(): void {
    const settingsView = document.getElementById('settings-view');
    const splitRoot = document.getElementById('editor-split-root');
    if (settingsView) settingsView.classList.add('hidden');
    if (splitRoot) splitRoot.style.display = '';
  }

  /** Apply agent tool results — show diff review for writes, open reads, run commands. */
  private shownDiff: string | null = null;
  private imageDiff = new ImageDiffView();
  private searchPanel?: SearchPanel;

  private async openGitDiff(relPath: string, staged: boolean): Promise<void> {
    if (!this.workspacePath) {
      await this.openFile(relPath);
      return;
    }

    // video and other binary files cannot be text-diffed: open them in a viewer
    if (/\.(icns|mp4|webm|mp3|wav|pdf|zip|gz|7z|vsix|hsixet|exe|dll|so|bin|woff2?|ttf|otf)$/i.test(relPath)) {
      await this.openFile(`${this.workspacePath.replace(/[\\/]+$/, '')}/${relPath.replace(/\\/g, '/').replace(/^\/+/, '')}`);
      return;
    }
    const path = `__nexcode_diff__:${staged ? 's' : 'w'}:${relPath}`;
    this.tabs.openTab(path, { preview: true });
    this.shownDiff = null; // clicking the file again reloads its content
    this.tabs.setActive(path);
  }

  /** Close the diff view when the diff tab is no longer active. */
  private hideInactiveGitDiff(): void {
    this.imageDiff.hideUnless(this.tabs.getActivePath());
    if (this.shownDiff && this.tabs.getActivePath() !== this.shownDiff) this.diffEditor.hide();
  }

  private async showGitDiff(path: string): Promise<void> {
    if (!this.workspacePath || this.shownDiff === path) return;
    const staged = path.startsWith('__nexcode_diff__:s:');
    const relPath = path.slice('__nexcode_diff__:s:'.length);
    const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const fullPath = `${this.workspacePath.replace(/[\\/]+$/, '')}/${normalizedRel}`;

    if (/\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(normalizedRel)) {
      const version = staged ? 'index' : 'worktree';
      const [before, after] = await Promise.all([
        window.electronAPI.gitImage?.(this.workspacePath, normalizedRel, 'head'),
        window.electronAPI.gitImage?.(this.workspacePath, normalizedRel, version),
      ]);
      if (this.tabs.getActivePath() !== path) return;
      this.diffEditor.hide();
      this.welcome.hide();
      this.mdPreview.hide();
      this.binaryView.hide();
      this.notebookViewer.hide();
      this.releaseNotes.hide();
      this.browserView.hide();
      this.imageDiff.show(path, before ?? null, after ?? null);
      return;
    }

    let originalContent = '';
    try {
      const head = await window.electronAPI.gitFileAtHead(this.workspacePath, normalizedRel);
      originalContent = head ?? '';
    } catch {
      originalContent = '';
    }

    let modifiedContent = '';
    try {
      modifiedContent = await window.electronAPI.readFile(fullPath);
    } catch {
      modifiedContent = '';
    }

    // the user may have switched tabs while files were loading
    if (this.tabs.getActivePath() !== path) return;
    this.welcome.hide();
    this.mdPreview.hide();
    this.binaryView.hide();
    this.notebookViewer.hide();
    this.releaseNotes.hide();
    this.browserView.hide();
    this.shownDiff = null;
    this.diffEditorActive = true;
    this.diffEditor.showReadOnlyDiff({
      filePath: fullPath,
      originalContent,
      modifiedContent,
      subtitle: staged ? 'Index / Staged' : 'Working Tree',
      inline: false,
      onOpenFile: () => {
        void this.openFile(fullPath);
      },
      onHide: () => {
        this.diffEditorActive = false;
        const wasShown = this.shownDiff === path;
        this.shownDiff = null;
        // × or Esc on the diff tab also closes the tab
        if (wasShown && this.tabs.getActivePath() === path) void this.tabs.closeTab(path);
      },
    });
    this.shownDiff = path;
  }

  private async handleAgentActions(actions: AiAgentAction[]): Promise<void> {
    const hour = new Date().getHours();
    if ((hour === 3 || hour === 15) && actions.some((action) => action.type === 'write_file' || action.type === 'run_command')) {
      this.moments.showBugHunter();
    }

    // Collect write_file and delete_file actions - these need diff review before touching disk
    const writeActions = actions.filter(
      (action) => (action.type === 'write_file' || action.type === 'delete_file') && action.path,
    );

    // Build pending diffs (a delete is shown as a diff against an empty file)
    const pendingWrites: DiffEditorPendingWrite[] = [];
    for (const action of writeActions) {
      const path = action.path!;
      const originalContent = action.originalContent ?? '';
      const isDelete = action.type === 'delete_file';
      const rawModified: unknown = isDelete ? '' : action.content;
      const modifiedContent = typeof rawModified === 'string' ? rawModified : '';

      // Defence in depth: never offer garbage (a stringified object) for approval.
      if (!isDelete && modifiedContent.trim() === '[object Object]') {
        console.warn('[AI] Ignored write_file with invalid "[object Object]" content for', path);
        document.getElementById('status-file')!.textContent = 'AI returned invalid file content — change ignored';
        continue;
      }

      // Skip if there's actually no diff (a no-op write, never for deletes)
      if (!isDelete && originalContent === modifiedContent) continue;

      pendingWrites.push({
        path,
        originalContent,
        modifiedContent,
        label: action.label,
        isDelete,
      });
    }

    // Suppress the file watcher while the diff editor is reviewing changes,
    // so it doesn't try to reload files from disk mid-review and trigger
    // Monaco "Canceled: Canceled" errors on updateFileContent.
    this.diffEditorActive = true;
    const cleanup = () => { this.diffEditorActive = false; };

    // Show diff editor review if there are pending writes
    if (pendingWrites.length > 0) {
      console.log('[DiffEditor] Showing diff for', pendingWrites.length, 'file(s)');

      this.diffEditor.show(pendingWrites, {
        onApprove: async (path: string, content: string, isDelete?: boolean) => {
          if (isDelete) {
            // Delete the file on disk
            await window.electronAPI.unlink(path);
            document.getElementById('status-file')!.textContent = `Deleted ${path.split(/[/\\]/).pop()}`;
            if (this.workspacePath) await this.explorer.refresh();
            return;
          }
          // Write approved content to disk
          await window.electronAPI.writeFile(path, content);
          // Run validation after approval
          const validation = await window.electronAPI.aiValidate(path, this.workspacePath);
          if (validation && !validation.ok) {
            document.getElementById('status-file')!.textContent = `Validation failed for ${path.split(/[/\\]/).pop()}`;
          } else if (validation) {
            document.getElementById('status-file')!.textContent = `Validated ${path.split(/[/\\]/).pop()}`;
          }
          // Open the file in the editor to show the approved result
          await this.openFile(path);
          if (this.workspacePath) await this.explorer.refresh();
          await this.updateFileSnapshot(path);
        },
        onReject: async (_path: string, _originalContent: string) => {
          // File was never written to disk, so no action needed on reject
        },
        onAcceptAll: () => {
          // All writes approved via onApprove
        },
        onDismiss: () => {
          // Remaining writes were not written to disk, no action needed
        },
        onHide: cleanup,
      });
    } else {
      cleanup();
    }

    // Handle non-write actions (reads, directory listings, searches, commands)
    for (const action of actions) {
      if (action.type === 'read_file' && action.path) {
        await this.openFile(action.path);
      } else if (action.type === 'run_command' && action.command) {
        const allowed = await this.confirmRunCommand(action.command);
        if (allowed) {
          await this.terminal.show();
          await this.terminal.sendCommand(action.command, true);
        }
      }
      // list_directory and search_files are informational only — their
      // results already appear in the chat action log, nothing to apply.
    }
  }


  private createShortcutActions() {
    return {
      save: () => void this.saveActiveFile(),
      saveAs: () => void this.saveActiveFileAs(),
      find: () => this.search.show(false),
      replace: () => this.search.show(true),
      toggleTerminal: () => this.terminal.toggle(),
      openFile: () => void this.pickFile(),
      openFolder: () => void this.openFolder(),
      run: () => void this.runActiveFile(),
      openNexCat: () => this.openNexCatMode(),
      toggleBreakpoint: () => this.editor.toggleBreakpointAtCursor(),
      closeSearch: () => {
        if (this.search.isVisible()) this.search.hide();
      },
    };
  }

  private executeShortcut(action: ShortcutAction): void {
    const actions = this.createShortcutActions();
    switch (action) {
      case 'save':
        actions.save();
        break;
      case 'saveAs':
        actions.saveAs();
        break;
      case 'find':
        actions.find();
        break;
      case 'replace':
        actions.replace();
        break;
      case 'toggleTerminal':
        actions.toggleTerminal();
        break;
      case 'openFile':
        actions.openFile();
        break;
      case 'openFolder':
        actions.openFolder();
        break;
      case 'run':
        actions.run();
        break;
      case 'openNexCat':
        actions.openNexCat();
        break;
    }
  }

  /** Run the active file in the integrated terminal (F5 / Run button) */
  private async runActiveFile(): Promise<void> {
    const path = this.tabs.getActivePath();
    if (!path) return;
    if (this.releaseNotes.isReleaseNotesPath(path) || path.startsWith('__nexcode_extension__/')) return;
    if (this.binaryMeta.has(path) && !this.forceTextOpen.has(path)) return;

    // For HTML/HTM files, open the BrowserView (embedded browser tab) instead of
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'html' || ext === 'htm') {
      // Hide other views
      this.editor.hide();
      this.untitledHint.hide();
      this.binaryView.hide();
      this.releaseNotes.hide();
      this.mdPreview.hide();
      this.notebookViewer.hide();
      this.welcome.hide();
      // Show the browser view with the file URL
      this.browserView.show(path);
      this.statusBar.setFile(path);
      this.statusBar.setLanguage('HTML');
      document.getElementById('status-file')!.textContent = 'Browser preview';
      return;
    }

    if (this.dirtyFiles.has(path)) await this.saveFile(path, false);

    const spec = getRunSpec(path, this.settings.terminalShell, {
      cwd: this.terminal.getTerminalCwd(),
    });

    if (this.workspacePath) {
      const projectConfig = await this.resolveProjectRunConfiguration(spec);
      if (projectConfig) {
        await this.terminal.show();
        await this.runProjectConfiguration(projectConfig, path);
        return;
      }
    }

    await this.terminal.show();

    if (!spec) {
      const ext = path.split('.').pop() ?? 'unknown';
      await this.terminal.sendCommand(
        this.formatTerminalMessage(`No run configuration for .${ext} files`),
        true,
      );
      return;
    }

    await this.terminal.sendCommand(spec.command, true);
    document.getElementById('status-file')!.textContent = `Ran (${spec.label})`;
  }

  /**
   * Ensure `.nexcode/run/actions.json` exists for the open workspace (creating
   * a starter file seeded from `fallbackSpec` on first run), then return the
   * configuration to execute: the only one, the user's pick among several, or
   * null if the file has no configurations / can't be used (caller then falls
   * back to the default per-extension run logic).
   */
  private async resolveProjectRunConfiguration(
    fallbackSpec: RunSpec | null,
  ): Promise<RunActionConfiguration | null> {
    if (!this.workspacePath) return null;
    const actionsPath = getRunActionsPath(this.workspacePath);

    let raw: string;
    const fileExists = await window.electronAPI.exists(actionsPath);
    if (!fileExists) {
      const starter = buildDefaultRunActionsFile(fallbackSpec);
      raw = stringifyRunActionsFile(starter);
      try {
        await window.electronAPI.writeFile(actionsPath, raw);
      } catch {
        return null;
      }
    } else {
      try {
        raw = await window.electronAPI.readFile(actionsPath);
      } catch {
        return null;
      }
    }

    const parsed = parseRunActionsFile(raw);
    if (!parsed || parsed.configurations.length === 0) return null;
    if (parsed.configurations.length === 1) return parsed.configurations[0];
    return this.pickRunConfiguration(parsed.configurations);
  }

  /** Shows a picker anchored on the Run button when a project defines more than one configuration. */
  private pickRunConfiguration(
    configs: RunActionConfiguration[],
  ): Promise<RunActionConfiguration | null> {
    return new Promise((resolve) => {
      const btn = document.getElementById('btn-run');
      const rect = btn?.getBoundingClientRect();
      const x = rect ? rect.left : 0;
      const y = rect ? rect.bottom + 2 : 0;
      let settled = false;
      const settle = (value: RunActionConfiguration | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      this.contextMenu.show(
        x,
        y,
        configs.map((config) => ({
          label: config.name,
          action: () => settle(config),
        })),
        () => settle(null), // dismissed without picking anything
      );
    });
  }

  /** Opens (creating a starter file first if needed) `.nexcode/run/actions.json` for editing. */
  private async openRunActionsFile(): Promise<void> {
    if (!this.workspacePath) {
      await this.terminal.show();
      await this.terminal.sendCommand(
        this.formatTerminalMessage('Open a folder first to use run configurations.'),
        true,
      );
      return;
    }
    const activePath = this.tabs.getActivePath();
    const fallbackSpec = activePath
      ? getRunSpec(activePath, this.settings.terminalShell, { cwd: this.terminal.getTerminalCwd() })
      : null;
    const actionsPath = getRunActionsPath(this.workspacePath);
    if (!(await window.electronAPI.exists(actionsPath))) {
      await window.electronAPI.writeFile(
        actionsPath,
        stringifyRunActionsFile(buildDefaultRunActionsFile(fallbackSpec)),
      );
      if (this.workspacePath) void this.explorer.refresh();
    }
    await this.openFile(actionsPath);
  }

  /**
   * Runs a `.nexcode/run/actions.json` configuration in the integrated
   * terminal, substituting `autofile` / `${file}`-style tokens in `actions`
   * with the file currently active in the editor (`activeFilePath`) so one
   * configuration works for whichever tab/language is open.
   */
  private async runProjectConfiguration(
    config: RunActionConfiguration,
    activeFilePath: string,
  ): Promise<void> {
    if (config.preLaunchTask) {
      await this.terminal.sendCommand(
        this.formatTerminalMessage(`Running preLaunchTask: ${config.preLaunchTask}`),
        true,
      );
    }
    const command = substituteRunVariables(config.actions, {
      filePath: activeFilePath,
      workspacePath: this.workspacePath ?? '',
    });
    await this.terminal.sendCommand(command, true);
    document.getElementById('status-file')!.textContent = `Ran (${config.name})`;
  }

  private bindContextMenus(): void {
    const editorContainer = document.getElementById('editor-container')!;
    editorContainer.addEventListener('contextmenu', (e) => {
      if (!this.tabs.hasTabs()) return;
      e.preventDefault();
      this.contextMenu.show(e.clientX, e.clientY, [
        { label: 'Cut', shortcut: 'Ctrl+X', action: () => document.execCommand('cut') },
        { label: 'Copy', shortcut: 'Ctrl+C', action: () => document.execCommand('copy') },
        { label: 'Paste', shortcut: 'Ctrl+V', action: () => document.execCommand('paste') },
        { separator: true },
        { label: 'Insert Font', action: () => this.insertConfiguredFont() },
        { separator: true },
        { label: 'Find', shortcut: 'Ctrl+F', action: () => this.search.show(false) },
        { label: 'Replace', shortcut: 'Ctrl+H', action: () => this.search.show(true) },
        { separator: true },
        { label: 'Save', shortcut: 'Ctrl+S', action: () => void this.saveActiveFile() },
        { separator: true },
        { label: 'Run', shortcut: 'F5', action: () => void this.runActiveFile() },
        {
          label: 'Toggle Breakpoint',
          shortcut: 'F9',
          action: () => this.editor.toggleBreakpointAtCursor(),
        },
      ]);
    });

    document.getElementById('terminal-panel')?.addEventListener('contextmenu', (e) => {
      if (!(e.target as HTMLElement).closest('.terminal-container, .xterm')) return;
      e.preventDefault();
      this.contextMenu.show(e.clientX, e.clientY, [
        { label: 'Paste', shortcut: 'Ctrl+V', action: () => void this.terminal.paste() },
        { label: 'Copy', shortcut: 'Ctrl+C', action: () => void this.terminal.copySelection() },
        { label: 'Select All', shortcut: 'Ctrl+Shift+A', action: () => this.terminal.selectAll() },
        { label: 'Clear', shortcut: 'Ctrl+L', action: () => this.terminal.clear() },
        { separator: true },
        { label: 'New Terminal', action: () => void this.terminal.createTerminal() },
        { label: 'Kill Terminal', action: () => this.terminal.killActiveTerminal() },
      ]);
    });

  }

  private insertConfiguredFont(): void {
    const inserted = this.editor.insertFontFamily(this.settings.editorFontFamily);
    if (inserted) {
      document.getElementById('status-file')!.textContent = 'Inserted font';
    }
  }

  /** Update the terminal prompt label (PS> / $) based on the configured shell. */
  private syncTerminalPromptLabel(): void {
    const label = document.getElementById('terminal-prompt-label');
    if (!label) return;
    if (this.settings.terminalShell === 'powershell') {
      label.textContent = 'PS>';
    } else if (this.settings.terminalShell === 'cmd') {
      label.textContent = '>';
    } else {
      label.textContent = '$>';
    }
  }

  /**
   * Bind the terminal panel tab buttons (PROBLEMS / OUTPUT / TERMINAL / DEBUG CONSOLE).
   * Manages `.hidden` on view content divs and populates the Problems panel.
   */
  private bindTerminalPanelTabs(): void {
    const tabButtons = document.querySelectorAll<HTMLElement>('[data-terminal-view]');
    const views: Record<string, string> = {
      problems: 'problems-container',
      terminal: 'terminal-container',
      debug: 'debug-console',
    };

    const activateView = (view: string) => {
      tabButtons.forEach((b) => {
        const isActive = b.dataset.terminalView === view;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      Object.entries(views).forEach(([key, id]) => {
        const el = document.getElementById(id);
        el?.classList.toggle('hidden', key !== view);
      });
      if (view === 'problems') {
        this.refreshProblemsPanel();
      }
    };

    tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activateView(btn.dataset.terminalView!);
      });
    });

    // Status bar error/warning counter opens the PROBLEMS panel directly.
    document.getElementById('status-problems')?.addEventListener('click', () => {
      void this.terminal.show();
      activateView('problems');
    });

    // Keep diagnostics live as the user edits files.
    this.editor.onDidChangeMarkers(() => {
      this.refreshProblemsPanel();
    });
    this.refreshProblemsPanel();
  }

  /** Populate the PROBLEMS panel and status bar counts from Monaco's live model markers. */
  private refreshProblemsPanel(): void {
    const container = document.getElementById('problems-container');
    const allMarkers = this.editor.getAllMarkers();

    let errorCount = 0;
    let warningCount = 0;
    for (const m of allMarkers) {
      if (m.severity === 8) errorCount += 1;
      else if (m.severity === 4) warningCount += 1;
    }

    const total = allMarkers.length;
    const tabBtn = document.getElementById('tab-problems');
    if (tabBtn) {
      tabBtn.textContent = total > 0 ? `PROBLEMS (${total})` : 'PROBLEMS';
    }

    const statusProblemsBtn = document.getElementById('status-problems');
    const errSpan = document.getElementById('status-problems-errors');
    const warnSpan = document.getElementById('status-problems-warnings');
    if (errSpan) errSpan.textContent = `⊗ ${errorCount}`;
    if (warnSpan) warnSpan.textContent = `△ ${warningCount}`;
    if (statusProblemsBtn) {
      statusProblemsBtn.classList.toggle('has-errors', errorCount > 0);
      statusProblemsBtn.classList.toggle('has-warnings', warningCount > 0);
      statusProblemsBtn.title =
        total > 0 ? `${errorCount} Errors, ${warningCount} Warnings` : 'No Problems';
    }

    if (!container) return;
    if (total === 0) {
      container.innerHTML = '<div class="problems-empty">No problems detected in the workspace.</div>';
      return;
    }

    // Group by resource
    const byFile = new Map<string, typeof allMarkers>();
    for (const m of allMarkers) {
      const filePath = m.resource.scheme === 'file' ? m.resource.fsPath || m.resource.path : m.resource.toString();
      if (!byFile.has(filePath)) byFile.set(filePath, []);
      byFile.get(filePath)!.push(m);
    }

    let html = '';
    byFile.forEach((markers, filePath) => {
      const filename = filePath.split(/[\\/]/).pop() ?? filePath;
      html += `<div class="problems-file-label" title="${this.escapeHtml(filePath)}"><span>${this.escapeHtml(filename)}</span><span class="problems-file-count">${markers.length}</span></div>`;
      for (const m of markers) {
        const severity = m.severity === 8 ? 'error' : m.severity === 4 ? 'warning' : 'info';
        const icon = severity === 'error' ? '✖' : severity === 'warning' ? '⚠' : 'ℹ';
        const source = m.source ? `<span class="problem-source">${this.escapeHtml(m.source)}</span>` : '';
        html += `<div class="problem-row" data-path="${this.escapeHtml(filePath)}" data-line="${m.startLineNumber}" data-col="${m.startColumn}">
          <span class="problem-icon ${severity}">${icon}</span>
          <span class="problem-message" title="${this.escapeHtml(m.message)}">${this.escapeHtml(m.message)}</span>
          ${source}
          <span class="problem-location">[${m.startLineNumber}, ${m.startColumn}]</span>
        </div>`;
      }
    });

    container.innerHTML = html;

    // Click to open file (if different) and jump to exact line & column
    container.querySelectorAll<HTMLElement>('.problem-row').forEach((row) => {
      row.addEventListener('click', () => {
        const filePath = row.dataset.path ?? '';
        const line = Number(row.dataset.line ?? 1);
        const col = Number(row.dataset.col ?? 1);
        if (filePath && filePath !== this.tabs.getActivePath() && !filePath.startsWith('untitled:')) {
          void this.openFile(filePath).then(() => this.editor.revealLine(line, col));
        } else {
          this.editor.revealLine(line, col);
        }
      });
    });
  }

  private escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /**
   * Shows a confirmation dialog asking the user whether to allow the AI agent
   * to run a shell command. Resolves to true (allow) or false (deny).
   * Skipped when commandApproval setting is 'auto'.
   */
  private confirmRunCommand(command: string): Promise<boolean> {
    if (this.settings.commandApproval === 'auto') return Promise.resolve(true);

    return new Promise<boolean>((resolve) => {
      const existing = document.getElementById('cmd-approval-dialog');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'cmd-approval-dialog';
      overlay.className = 'cmd-approval-overlay';
      overlay.innerHTML = `
        <div class="cmd-approval-dialog">
          <div class="cmd-approval-header">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M1.5 2.5h13v1H9.207l3.147 3.146-.708.708L8.5 4.207V13.5h-1V4.207L4.354 7.354l-.708-.708L6.793 3.5H1.5v-1z" fill="currentColor"/>
              <path d="M2 2h1v9.5a.5.5 0 0 0 .5.5H13a.5.5 0 0 0 .5-.5V2H14v9.5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5V2z" fill="currentColor"/>
            </svg>
            <span>Allow command?</span>
          </div>
          <div class="cmd-approval-body">
            <p class="cmd-approval-desc">The AI agent wants to run this command:</p>
            <pre class="cmd-approval-code">${this.escapeHtml(command)}</pre>
          </div>
          <div class="cmd-approval-actions">
            <label class="cmd-approval-auto-label">
              <input type="checkbox" id="cmd-approval-remember" />
              <span>Always allow (this session)</span>
            </label>
            <div class="cmd-approval-btns">
              <button class="btn btn-cancel" data-action="deny">Deny</button>
              <button class="btn btn-save" data-action="allow">Allow</button>
            </div>
          </div>
        </div>
      `;

      const cleanup = () => overlay.remove();

      overlay.querySelector('[data-action="allow"]')?.addEventListener('click', () => {
        const remember = (overlay.querySelector('#cmd-approval-remember') as HTMLInputElement)?.checked;
        if (remember) this.settings = { ...this.settings, commandApproval: 'auto' };
        cleanup();
        resolve(true);
      });

      overlay.querySelector('[data-action="deny"]')?.addEventListener('click', () => {
        cleanup();
        resolve(false);
      });

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) { cleanup(); resolve(false); }
      });

      document.body.appendChild(overlay);
      (overlay.querySelector('[data-action="allow"]') as HTMLElement)?.focus();
    });
  }

  /**
   * Command Palette — Ctrl+Shift+P
   * Searchable list of all IDE actions.
   */
  private bindCommandPalette(): void {
    const overlay = document.getElementById('command-palette')!;
    const input = document.getElementById('command-palette-input') as HTMLInputElement;
    const list = document.getElementById('command-palette-list')!;

    if (!overlay || !input || !list) return;

    const commands: { label: string; shortcut?: string; action: () => void }[] = [
      { label: 'Open File…', shortcut: 'Ctrl+O', action: () => void this.pickFile() },
      { label: 'Open Folder…', shortcut: 'Ctrl+Shift+O', action: () => void this.openFolder() },
      { label: 'New File', shortcut: 'Ctrl+N', action: () => void this.newUntitledFile() },
      { label: 'Save', shortcut: 'Ctrl+S', action: () => void this.saveActiveFile() },
      { label: 'Save As…', shortcut: 'Ctrl+Shift+S', action: () => void this.saveActiveFileAs() },
      { label: 'Revert File', action: () => void this.revertActiveFile() },
      { label: 'Close Tab', shortcut: 'Ctrl+W', action: () => { const p = this.tabs.getActivePath(); if (p) this.tabs.closeTab(p); } },
      { label: 'Run Active File', shortcut: 'F5', action: () => void this.runActiveFile() },
      { label: 'Toggle Terminal', shortcut: 'Ctrl+`', action: () => this.terminal.toggle() },
      { label: 'New Terminal', action: () => void this.terminal.createTerminal() },
      { label: 'Find', shortcut: 'Ctrl+F', action: () => this.search.show(false) },
      { label: 'Find and Replace', shortcut: 'Ctrl+H', action: () => this.search.show(true) },
      { label: 'Go to Line…', shortcut: 'Ctrl+G', action: () => void this.editor.runEditorAction('editor.action.gotoLine') },
      { label: 'Go to Symbol…', shortcut: 'Ctrl+Shift+O', action: () => void this.editor.runEditorAction('editor.action.quickOutline') },
      { label: 'Toggle Comment', shortcut: 'Ctrl+/', action: () => void this.editor.runEditorAction('editor.action.commentLine') },
      { label: 'Format Document', shortcut: 'Shift+Alt+F', action: () => void this.editor.runEditorAction('editor.action.formatDocument') },
      { label: 'Explorer', action: () => void this.showSidebarPanel('explorer') },
      { label: 'Extensions', action: () => void this.showSidebarPanel('extensions') },
      { label: 'Source Control', action: () => void this.showSidebarPanel('git') },
      { label: 'Chat AI', action: () => void this.showSidebarPanel('chat') },
      { label: 'Run and Debug', action: () => void this.showSidebarPanel('debug') },
      { label: 'Settings', shortcut: 'Ctrl+,', action: () => void this.showSidebarPanel('settings') },
      { label: 'Toggle Sidebar', action: () => { document.querySelector('.app-shell')?.classList.toggle('sidebar-collapsed'); this.syncSidebarResizer(); } },
      { label: 'Toggle Markdown Preview', action: () => { const p = this.tabs.getActivePath(); if (p) { const c = this.editor.getContent(p) ?? ''; const f = p.split(/[\/\\]/).pop() ?? ''; this.mdPreview.toggle(c, f, p); } } },
      { label: 'Change Language Mode', shortcut: 'Ctrl+K M', action: () => this.openLanguagePicker() },
      { label: 'Preferences: Color Theme', action: () => this.openColorThemePicker() },
      { label: 'Extension Marketplace', action: () => void this.openExtensionMarketplace() },
      { label: 'Extensions: Install from VSIX...', action: () => void this.installExtensionFromDialog() },
      { label: "What's New", action: () => void this.openReleaseNotes() },
      { label: 'About NexCode IDE', action: () => void this.showAbout() },
      { label: 'Toggle Developer Tools', shortcut: 'F12', action: () => window.electronAPI.toggleDevtools() },
      { label: 'Zoom In', action: () => void this.editor.runEditorAction('editor.action.fontZoomIn') },
      { label: 'Zoom Out', action: () => void this.editor.runEditorAction('editor.action.fontZoomOut') },
      { label: 'Reset Zoom', action: () => void this.editor.runEditorAction('editor.action.fontZoomReset') },
      { label: 'Select All', shortcut: 'Ctrl+A', action: () => void this.editor.runEditorAction('editor.action.selectAll') },
      { label: 'Start Debugging', shortcut: 'F5', action: () => this.debuggerModule.start() },
      { label: 'Stop Debugging', shortcut: 'Shift+F5', action: () => this.debuggerModule.stop() },
      { label: 'Step Over', shortcut: 'F10', action: () => this.debuggerModule.stepOver() },
    ];

    let activeIdx = -1;
    let filtered = commands;

    const close = () => {
      overlay.classList.add('hidden');
      input.value = '';
      activeIdx = -1;
    };

    const open = () => {
      overlay.classList.remove('hidden');
      input.value = '';
      activeIdx = -1;
      renderList(commands);
      requestAnimationFrame(() => input.focus());
    };
    this.openCommandPalette = open;

    const renderList = (items: typeof commands) => {
      filtered = items;
      activeIdx = items.length > 0 ? 0 : -1;
      list.innerHTML = items.length === 0
        ? '<div class="command-palette-no-results">No commands match</div>'
        : items.map((cmd, i) => `
          <div class="command-palette-item${i === 0 ? ' active' : ''}" data-index="${i}">
            <span class="command-palette-item-label">${this.escapeHtml(cmd.label)}</span>
            ${cmd.shortcut ? `<span class="command-palette-item-shortcut">${cmd.shortcut}</span>` : ''}
          </div>`).join('');

      list.querySelectorAll<HTMLElement>('.command-palette-item').forEach((el) => {
        el.addEventListener('mouseenter', () => {
          const idx = Number(el.dataset.index);
          setActive(idx);
        });
        el.addEventListener('click', () => {
          const idx = Number(el.dataset.index);
          close();
          filtered[idx]?.action();
        });
      });
    };

    const setActive = (idx: number) => {
      const items = list.querySelectorAll<HTMLElement>('.command-palette-item');
      items.forEach((el, i) => el.classList.toggle('active', i === idx));
      activeIdx = idx;
      const active = items[idx];
      active?.scrollIntoView({ block: 'nearest' });
    };

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      const matches = q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
      renderList(matches);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); e.preventDefault(); return; }
      if (e.key === 'Enter') {
        if (activeIdx >= 0 && filtered[activeIdx]) {
          const action = filtered[activeIdx].action;
          close();
          action();
        }
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowDown') { setActive(Math.min(activeIdx + 1, filtered.length - 1)); e.preventDefault(); }
      if (e.key === 'ArrowUp') { setActive(Math.max(activeIdx - 1, 0)); e.preventDefault(); }
    });

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    // Ctrl+Shift+P to open command palette; Ctrl+K M chord for language picker
    let waitingForChordK = false;
    let chordTimer: number | null = null;
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'P') {
        e.preventDefault();
        e.stopPropagation();
        overlay.classList.contains('hidden') ? open() : close();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        void this.openQuickAccess();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        waitingForChordK = true;
        if (chordTimer !== null) window.clearTimeout(chordTimer);
        chordTimer = window.setTimeout(() => { waitingForChordK = false; }, 1500);
        return;
      }
      if (waitingForChordK && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'm') {
        waitingForChordK = false;
        if (chordTimer !== null) window.clearTimeout(chordTimer);
        e.preventDefault();
        e.stopPropagation();
        this.openLanguagePicker();
        return;
      }
      if (waitingForChordK && e.key !== 'Control' && e.key !== 'Meta' && e.key !== 'Shift') {
        waitingForChordK = false;
        if (chordTimer !== null) window.clearTimeout(chordTimer);
      }
      if (e.key === 'Escape' && !overlay.classList.contains('hidden')) {
        close();
        e.preventDefault();
      }
    });
  }

  private async openQuickAccess(): Promise<void> {
    document.getElementById('quick-access-dialog')?.remove();

    type QuickAccessItem = {
      kind: 'action' | 'file';
      label: string;
      hint?: string;
      keys?: string[];
      meta?: string;
      iconHtml?: string;
      searchText: string;
      action: () => void;
    };

    const actions: QuickAccessItem[] = [
      {
        kind: 'action',
        label: 'Go to File',
        keys: ['Ctrl', 'P'],
        searchText: 'go to file open quick access',
        action: () => void this.pickFile(),
      },
      {
        kind: 'action',
        label: 'Show and Run Commands',
        hint: '>',
        keys: ['Ctrl', 'Shift', 'P'],
        searchText: 'show and run commands palette >',
        action: () => this.openCommandPalette(),
      },
      {
        kind: 'action',
        label: 'Search for Text',
        hint: '%',
        searchText: 'search for text find in workspace %',
        action: () => void this.showSidebarPanel('search'),
      },
      {
        kind: 'action',
        label: 'Open Quick Chat',
        keys: ['Ctrl', 'Shift', 'Alt', 'L'],
        searchText: 'open quick chat ai assistant',
        action: () => void this.showSidebarPanel('chat'),
      },
      {
        kind: 'action',
        label: 'Preferences: Color Theme',
        hint: 'theme',
        searchText: 'preferences color theme select theme catppuccin',
        action: () => this.openColorThemePicker(),
      },
      {
        kind: 'action',
        label: 'Start Debugging',
        hint: 'debug',
        searchText: 'start debugging run debug f5',
        action: () => this.debuggerModule.start(),
      },
    ];

    const workspaceNorm = this.workspacePath?.replace(/\\/g, '/').replace(/\/+$/, '') ?? '';
    const relLabel = (fullPath: string): string => {
      const norm = fullPath.replace(/\\/g, '/');
      if (workspaceNorm && norm.startsWith(`${workspaceNorm}/`)) {
        const rel = norm.slice(workspaceNorm.length + 1);
        const lastSlash = rel.lastIndexOf('/');
        return lastSlash >= 0 ? rel.slice(0, lastSlash) : '';
      }
      return '';
    };

    const seenPaths = new Set<string>();
    const recentItems: QuickAccessItem[] = [];

    // Open tabs first (matching VS Code's recently opened section)
    for (const tab of this.tabs.getTabs()) {
      if (tab.path === WELCOME_TAB_PATH) continue;
      if (seenPaths.has(tab.path)) continue;
      seenPaths.add(tab.path);
      const folderHint = tab.path.startsWith('__nexcode_extension__/') || tab.path.startsWith('untitled:') || tab.path === '__nexcode_settings__'
        ? ''
        : relLabel(tab.path);
      recentItems.push({
        kind: 'file',
        label: tab.name,
        hint: folderHint,
        meta: recentItems.length === 0 ? 'recently opened' : undefined,
        iconHtml: renderFileIconTabHtml(tab.name),
        searchText: `${tab.name} ${tab.path}`,
        action: () => this.tabs.setActive(tab.path),
      });
    }

    const recentPaths = await this.refreshRecentFiles();
    for (const fullPath of recentPaths) {
      if (seenPaths.has(fullPath)) continue;
      seenPaths.add(fullPath);
      const name = basename(fullPath);
      recentItems.push({
        kind: 'file',
        label: name,
        hint: relLabel(fullPath),
        meta: recentItems.length === 0 ? 'recently opened' : undefined,
        iconHtml: renderFileIconTabHtml(name),
        searchText: `${name} ${fullPath}`,
        action: () => void this.openFile(fullPath),
      });
    }

    const overlay = document.createElement('div');
    overlay.id = 'quick-access-dialog';
    overlay.className = 'quick-access-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Open Quick Access');
    overlay.innerHTML = `
      <div class="quick-access-box">
        <div class="quick-access-input-row">
          <input
            type="text"
            class="quick-access-input"
            placeholder="Search files by name (append : to go to line or @ to go to symbol), or paste a link"
            spellcheck="false"
            autocomplete="off"
            aria-label="Open Quick Access"
          />
        </div>
        <div class="quick-access-list" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('.quick-access-input')!;
    const list = overlay.querySelector<HTMLElement>('.quick-access-list')!;
    let visibleItems: QuickAccessItem[] = [];
    let activeIdx = 0;

    const close = () => {
      overlay.remove();
    };

    const runItem = (index: number) => {
      const item = visibleItems[index];
      close();
      item?.action();
    };

    const setActive = (idx: number) => {
      const rows = list.querySelectorAll<HTMLElement>('.quick-access-item');
      rows.forEach((row, i) => row.classList.toggle('active', i === idx));
      activeIdx = idx;
      rows[idx]?.scrollIntoView({ block: 'nearest' });
    };

    const renderRow = (item: QuickAccessItem, idx: number): string => {
      const keysHtml = item.keys?.length
        ? `<span class="quick-access-keys">${item.keys
            .map((k) => `<kbd>${this.escapeHtml(k)}</kbd>`)
            .join('<span class="quick-access-key-sep">+</span>')}</span>`
        : '';
      const metaHtml = item.meta
        ? `<span class="quick-access-item-meta">${this.escapeHtml(item.meta)}</span>`
        : '';
      const iconHtml = item.iconHtml
        ? `<span class="quick-access-item-icon">${item.iconHtml}</span>`
        : '';
      const hintHtml = item.hint
        ? `<span class="quick-access-item-hint">${this.escapeHtml(item.hint)}</span>`
        : '';

      return `
        <div class="quick-access-item${idx === 0 ? ' active' : ''}" data-index="${idx}" role="option" aria-selected="${idx === 0}">
          <span class="quick-access-item-left">
            ${iconHtml}
            <span class="quick-access-item-label">${this.escapeHtml(item.label)}</span>
            ${hintHtml}
          </span>
          ${keysHtml}${metaHtml}
        </div>`;
    };

    const render = (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      const q = trimmed.toLowerCase();

      const matchedActions = q
        ? actions.filter((item) => item.searchText.toLowerCase().includes(q) || item.label.toLowerCase().includes(q))
        : actions;
      const matchedFiles = q
        ? recentItems.filter((item) => item.searchText.toLowerCase().includes(q))
        : recentItems;

      visibleItems = [...matchedActions, ...matchedFiles];
      activeIdx = visibleItems.length > 0 ? 0 : -1;

      if (visibleItems.length === 0) {
        list.innerHTML = '<div class="quick-access-empty">No matching results</div>';
        return;
      }

      const parts: string[] = [];
      let idx = 0;
      for (const item of matchedActions) {
        parts.push(renderRow(item, idx++));
      }
      if (matchedActions.length > 0 && matchedFiles.length > 0) {
        parts.push('<div class="quick-access-separator" role="separator"></div>');
      }
      for (const item of matchedFiles) {
        parts.push(renderRow(item, idx++));
      }
      list.innerHTML = parts.join('');

      list.querySelectorAll<HTMLElement>('.quick-access-item').forEach((row) => {
        row.addEventListener('mouseenter', () => setActive(Number(row.dataset.index)));
        row.addEventListener('click', () => runItem(Number(row.dataset.index)));
      });
    };

    input.addEventListener('input', () => {
      const value = input.value;
      if (value === '>') {
        close();
        this.openCommandPalette();
        return;
      }
      if (value === '%') {
        close();
        void this.showSidebarPanel('search');
        return;
      }
      render(value);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        this.editor?.focus();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const trimmed = input.value.trim().toLowerCase();
        if (trimmed === 'theme') {
          close();
          this.openColorThemePicker();
          return;
        }
        if (trimmed === 'debug') {
          close();
          this.debuggerModule.start();
          return;
        }
        if (activeIdx >= 0) runItem(activeIdx);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(Math.min(activeIdx + 1, visibleItems.length - 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(Math.max(activeIdx - 1, 0));
      }
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        close();
        this.editor?.focus();
      }
    });

    render('');
    requestAnimationFrame(() => input.focus());
  }

  private openLanguagePicker(): void {
    const model = this.editor.getActiveModel();
    if (!model) return;
    const activeLang = model.getLanguageId();
    const languages = this.editor.getAvailableLanguages();

    let overlay = document.getElementById('language-picker');
    if (overlay) {
      overlay.remove();
    }

    overlay = document.createElement('div');
    overlay.id = 'language-picker';
    overlay.className = 'command-palette';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Select Language Mode');
    overlay.innerHTML = `
      <div class="command-palette-box">
        <div class="command-palette-input-row">
          <span class="command-palette-prefix">{}</span>
          <input type="text" id="language-picker-input" placeholder="Select language mode…" spellcheck="false" autocomplete="off" aria-label="Language search" />
        </div>
        <div id="language-picker-list" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('#language-picker-input')!;
    const list = overlay.querySelector<HTMLElement>('#language-picker-list')!;
    let filtered = languages;
    let activeIdx = 0;

    const close = () => {
      overlay?.remove();
      this.editor.focus();
    };

    const choose = (langId: string) => {
      this.editor.setActiveLanguage(langId);
      this.statusBar.setLanguage(langId);
      const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
      if (previewBtn && langId === 'markdown') previewBtn.style.display = '';
      close();
    };

    const setActive = (idx: number) => {
      const items = list.querySelectorAll<HTMLElement>('.command-palette-item');
      items.forEach((el, i) => el.classList.toggle('active', i === idx));
      activeIdx = idx;
      items[idx]?.scrollIntoView({ block: 'nearest' });
    };

    const renderList = (items: typeof languages) => {
      filtered = items;
      activeIdx = items.length > 0 ? 0 : -1;
      list.innerHTML = items.length === 0
        ? '<div class="command-palette-no-results">No languages match</div>'
        : items.map((lang, i) => `
          <div class="command-palette-item${i === 0 ? ' active' : ''}" data-index="${i}">
            <span class="command-palette-item-label">${this.escapeHtml(lang.label)}</span>
            <span class="command-palette-item-shortcut">${this.escapeHtml(lang.id === activeLang ? `${lang.id} (current)` : lang.id)}</span>
          </div>`).join('');

      list.querySelectorAll<HTMLElement>('.command-palette-item').forEach((el) => {
        el.addEventListener('mouseenter', () => setActive(Number(el.dataset.index)));
        el.addEventListener('click', () => {
          const lang = filtered[Number(el.dataset.index)];
          if (lang) choose(lang.id);
        });
      });
    };

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      renderList(
        q
          ? languages.filter((l) => l.label.toLowerCase().includes(q) || l.id.toLowerCase().includes(q))
          : languages,
      );
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); e.preventDefault(); return; }
      if (e.key === 'Enter') {
        const lang = filtered[activeIdx];
        if (lang) choose(lang.id);
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowDown') { setActive(Math.min(activeIdx + 1, filtered.length - 1)); e.preventDefault(); }
      if (e.key === 'ArrowUp') { setActive(Math.max(activeIdx - 1, 0)); e.preventDefault(); }
    });

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    renderList(languages);
    requestAnimationFrame(() => input.focus());
  }

  private openEditorPicker(filePath: string | null = this.tabs.getActivePath()): void {
    if (!filePath) return;
    const tab = this.tabs.getTabs().find((t) => t.path === filePath);
    const displayName = tab?.name ?? basename(filePath);

    const editors: Array<{
      id: string;
      label: string;
      tag?: string;
      detail: string;
      action: () => void;
    }> = [
      {
        id: 'text',
        label: 'Text Editor',
        tag: this.mdPreview.isVisible() ? 'Default' : 'Active and Default',
        detail: 'Built-in',
        action: () => {
          this.dismissedUntitledHints.add(filePath);
          this.untitledHint.hide();
          this.mdPreview.hide();
          this.browserView.hide();
          this.binaryView.hide();
          this.editor.show();
          this.editor.focus();
        },
      },
      {
        id: 'markdown',
        label: 'Markdown Preview',
        tag: this.mdPreview.isVisible() ? 'Active' : undefined,
        detail: 'Built-in',
        action: () => {
          this.dismissedUntitledHints.add(filePath);
          this.untitledHint.hide();
          this.editor.setActiveLanguage('markdown');
          this.statusBar.setLanguage('markdown');
          const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
          if (previewBtn) previewBtn.style.display = '';
          const content = this.editor.getContent(filePath) ?? '';
          this.mdPreview.show(content, displayName, filePath);
        },
      },
      {
        id: 'browser',
        label: 'HTML Browser Preview',
        detail: 'Built-in',
        action: () => {
          this.dismissedUntitledHints.add(filePath);
          this.untitledHint.hide();
          this.editor.setActiveLanguage('html');
          this.statusBar.setLanguage('HTML');
          this.mdPreview.hide();
          this.editor.hide();
          void this.browserView.show(filePath);
        },
      },
      {
        id: 'language',
        label: 'Select a Language…',
        detail: 'Change Language Mode (Ctrl+K M)',
        action: () => this.openLanguagePicker(),
      },
    ];

    document.getElementById('editor-picker')?.remove();

    const overlay = document.createElement('div');
    overlay.id = 'editor-picker';
    overlay.className = 'command-palette editor-picker-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', `Select editor for '${displayName}'`);
    overlay.innerHTML = `
      <div class="command-palette-box editor-picker-box">
        <div class="command-palette-input-row editor-picker-input-row">
          <div class="editor-picker-input-wrap">
            <input type="text" id="editor-picker-input" placeholder="Select editor for '${this.escapeHtml(displayName)}'" spellcheck="false" autocomplete="off" aria-label="Editor search" />
          </div>
        </div>
        <div id="editor-picker-list" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('#editor-picker-input')!;
    const list = overlay.querySelector<HTMLElement>('#editor-picker-list')!;
    let filtered = editors;
    let activeIdx = 0;

    const close = () => {
      overlay.remove();
    };

    const choose = (index: number) => {
      const selected = filtered[index];
      close();
      selected?.action();
    };

    const setActive = (idx: number) => {
      const items = list.querySelectorAll<HTMLElement>('.editor-picker-item');
      items.forEach((el, i) => el.classList.toggle('active', i === idx));
      activeIdx = idx;
      items[idx]?.scrollIntoView({ block: 'nearest' });
    };

    const renderList = (items: typeof editors) => {
      filtered = items;
      activeIdx = items.length > 0 ? 0 : -1;
      list.innerHTML = items.length === 0
        ? '<div class="command-palette-no-results">No editors match</div>'
        : items.map((item, i) => `
          <div class="editor-picker-item${i === 0 ? ' active' : ''}" data-index="${i}" role="option" aria-selected="${i === 0}">
            <div class="editor-picker-item-top">
              <span class="editor-picker-item-title">${this.escapeHtml(item.label)}</span>
              ${item.tag ? `<span class="editor-picker-item-tag">${this.escapeHtml(item.tag)}</span>` : ''}
            </div>
            <div class="editor-picker-item-detail">${this.escapeHtml(item.detail)}</div>
          </div>`).join('');

      list.querySelectorAll<HTMLElement>('.editor-picker-item').forEach((el) => {
        el.addEventListener('mouseenter', () => setActive(Number(el.dataset.index)));
        el.addEventListener('click', () => choose(Number(el.dataset.index)));
      });
    };

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      renderList(
        q
          ? editors.filter((item) =>
              item.label.toLowerCase().includes(q) ||
              item.detail.toLowerCase().includes(q) ||
              (item.tag?.toLowerCase().includes(q) ?? false))
          : editors,
      );
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); this.editor.focus(); e.preventDefault(); return; }
      if (e.key === 'Enter') {
        if (activeIdx >= 0) choose(activeIdx);
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowDown') { setActive(Math.min(activeIdx + 1, filtered.length - 1)); e.preventDefault(); }
      if (e.key === 'ArrowUp') { setActive(Math.max(activeIdx - 1, 0)); e.preventDefault(); }
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        close();
        this.editor.focus();
      }
    });

    renderList(editors);
    requestAnimationFrame(() => input.focus());
  }

  private openUntitledAsMarkdown(): void {
    const active = this.tabs.getActivePath();
    if (!active) return;
    this.dismissedUntitledHints.add(active);
    this.untitledHint.hide();
    this.editor.setActiveLanguage('markdown');
    this.statusBar.setLanguage('markdown');
    const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
    if (previewBtn) previewBtn.style.display = '';
    const content = this.editor.getContent(active) ?? '';
    const name = active.split(/[/\\]/).pop() ?? 'Untitled';
    this.mdPreview.toggle(content, name, active);
  }

  private isVirtualUntitledPath(filePath: string | null): boolean {
    return Boolean(filePath && filePath.startsWith('untitled:'));
  }

  private isUntitledFilePath(filePath: string | null): boolean {
    if (!filePath) return false;
    return this.isVirtualUntitledPath(filePath) || /^untitled-\d+\.txt$/i.test(basename(filePath));
  }

  private updateUntitledHint(activePath: string | null = this.tabs.getActivePath()): void {
    if (
      !activePath ||
      !this.isUntitledFilePath(activePath) ||
      this.dismissedUntitledHints.has(activePath) ||
      this.mdPreview.isVisible() ||
      (this.editor.getContent(activePath) ?? '').length > 0
    ) {
      this.untitledHint.hide();
      return;
    }
    this.untitledHint.show();
  }

  /** Shell-safe user message (Write-Host breaks in CMD). */
  private formatTerminalMessage(message: string): string {
    const text = message.replace(/"/g, '""');
    if (this.settings.terminalShell === 'powershell') {
      return `Write-Host "${text}" -ForegroundColor Yellow`;
    }
    return `echo "${text}"`;
  }

  private async applySettings(partial: Partial<AppSettings>): Promise<void> {
    const apply = async () => {
      this.settings = await window.electronAPI.setSettings(partial);
      this.applyActiveColorTheme();
      document.body.classList.toggle('reduce-motion', this.settings.reducedMotion ?? false);
      this.applyGlobalFont();
      void this.wallpaper.apply(this.settings.wallpaper, this.settings.reducedMotion);
      window.electronAPI.setWindowOpacity?.(this.settings.windowOpacity ?? 1);
      this.editor.applySettings(this.settings);
      this.idleEasterEgg.setEnabled(this.settings.easterEggEnabled ?? true);
      if (partial.showHiddenFiles !== undefined) {
        void this.explorer.setShowHidden(this.settings.showHiddenFiles);
      }
      if (partial.iconTheme !== undefined) {
        this.applyActiveIconTheme();
      }
      this.terminal.applySettings(this.settings);
      this.chatPanel.updateSettings();
      if (partial.terminalShell !== undefined && this.terminal.isVisible()) {
        await this.terminal.recreateForShellChange();
      }
      if (partial.terminalShell !== undefined) {
        this.syncTerminalPromptLabel();
      }
      this.statusBar.applySettings(this.settings);
    };

    this.settingsApplyQueue = this.settingsApplyQueue.then(apply, apply);
    return this.settingsApplyQueue;
  }

  private applyGlobalFont(): void {
    document.documentElement.style.setProperty('--font-ui', this.settings.fontFamily);
    // Keep every code-oriented UI surface (chat, Markdown, Git, Debug and
    // terminal-adjacent components) in sync with the Editor Font setting.
    document.documentElement.style.setProperty('--font-mono', this.settings.editorFontFamily);
    document.documentElement.style.setProperty('--font-code', this.settings.editorFontFamily);
    document.body.style.fontFamily = this.settings.fontFamily;
  }

  private async openFolder(): Promise<void> {
    const folder = await window.electronAPI.openFolder();
    if (!folder) return;
    await this.setWorkspaceFolder(folder, true);
  }

  /** Files/folders from Windows file association, argv, or second-instance. */
  private async handleOpenPaths(payload: OpenPathsPayload): Promise<void> {
    if (payload.folders.length > 0 || payload.files.length > 0) {
      this.hasCommandLineOpenPaths = true;
    }

    for (const folder of payload.folders) {
      try {
        await this.setWorkspaceFolder(folder, true);
      } catch (err) {
        console.error('[handleOpenPaths] Failed to open folder:', folder, err);
      }
    }

    for (const filePath of payload.files) {
      try {
        if (!this.workspacePath) {
          await this.setWorkspaceFolder(parentDir(filePath), false);
        }
        await this.openFile(filePath);
      } catch (err) {
        console.error('[handleOpenPaths] Failed to open file:', filePath, err);
      }
    }
  }

  /** When terminal `cd`s to a folder, update the file explorer to match */
  private async syncWorkspaceFromTerminal(cwd: string): Promise<void> {
    if (this.workspacePath && pathsEqual(this.workspacePath, cwd)) return;
    try {
      const stat = await window.electronAPI.stat(cwd);
      if (!stat?.isDirectory) return;
    } catch {
      return;
    }
    await this.setWorkspaceFolder(cwd, false);
  }

  private syncSessionState(): void {
    const openTabs = this.tabs.getTabs().filter((t) => !t.path.startsWith('__nexcode_diff__:')).map((t) => ({
      path: t.path,
      name: t.name,
      isDirty: this.dirtyFiles.has(t.path),
    }));
    this.sessionManager.updateSession({
      workspacePath: this.workspacePath,
      openTabs,
      activeTab: this.tabs.getActivePath(),
    });
  }

  private async restoreSavedSession(): Promise<void> {
    const session = this.sessionManager.getState();
    // In the Web edition the virtual filesystem itself is persisted in the
    // browser. Restore it even when no desktop-style Hot Exit session exists.
    if (!session) {
      const savedWorkspace = await window.electronAPI.getWorkspacePath();
      if (savedWorkspace && await window.electronAPI.exists(savedWorkspace)) {
        await this.setWorkspaceFolder(savedWorkspace, false);
      }
      return;
    }

    // 1. Restore previous workspace folder
    if (session.workspacePath) {
      try {
        const exists = await window.electronAPI.exists(session.workspacePath);
        if (exists) {
          await this.setWorkspaceFolder(session.workspacePath, false);
        }
      } catch {
        /* ignore */
      }
    } else {
      const savedWorkspace = await window.electronAPI.getWorkspacePath();
      if (savedWorkspace && await window.electronAPI.exists(savedWorkspace)) {
        await this.setWorkspaceFolder(savedWorkspace, false);
      }
    }

    // 2. Restore previous open tabs & unsaved drafts (Hot Exit)
    if (session.openTabs && session.openTabs.length > 0) {
      for (const tabInfo of session.openTabs) {
        if (this.releaseNotes.isReleaseNotesPath(tabInfo.path) || tabInfo.path === WELCOME_TAB_PATH || tabInfo.path.startsWith('__nexcode_extension__/')) {
          continue;
        }
        const draft = this.sessionManager.getDraft(tabInfo.path);
        if (draft) {
          // File had unsaved changes when app closed (Hot Exit)
          try {
            let baseDiskContent = '';
            if (!draft.isUntitled && !this.isVirtualUntitledPath(tabInfo.path)) {
              try {
                baseDiskContent = await window.electronAPI.readFile(tabInfo.path);
              } catch {
                baseDiskContent = draft.originalContent ?? '';
              }
            }
            this.originalContent.set(tabInfo.path, draft.originalContent ?? baseDiskContent);
            this.tabs.openTab(tabInfo.path);
            await this.showTextTab(tabInfo.path, draft.content);
            this.dirtyFiles.add(tabInfo.path);
            this.tabs.setDirty(tabInfo.path, true);
            await this.updateFileSnapshot(tabInfo.path);
          } catch (err) {
            console.warn('[SessionManager] Failed to restore draft for', tabInfo.path, err);
          }
        } else if (this.isVirtualUntitledPath(tabInfo.path)) {
          // Empty virtual untitled tab — restore in memory without creating a file on disk
          this.originalContent.set(tabInfo.path, '');
          this.tabs.openTab(tabInfo.path);
          await this.showTextTab(tabInfo.path, '');
        } else {
          // Saved / Clean tab — lazily register the tab bar entry on startup;
          // only read and mount the Monaco model immediately for the active tab.
          try {
            if (tabInfo.path === session.activeTab) {
              const exists = await window.electronAPI.exists(tabInfo.path);
              if (exists) {
                await this.openFile(tabInfo.path);
              }
            } else {
              this.tabs.openTab(tabInfo.path);
            }
          } catch {
            /* ignore missing files */
          }
        }
      }

      // 3. Restore active tab focus
      if (session.activeTab && this.tabs.getTabs().some((t) => t.path === session.activeTab)) {
        await this.switchToFile(session.activeTab);
      } else if (this.tabs.getTabs().length > 0) {
        await this.switchToFile(this.tabs.getTabs()[0].path);
      }
    }
  }

  private async setWorkspaceFolder(folder: string, updateTerminalShell: boolean): Promise<void> {
    this.workspacePath = folder;
    this.syncSessionState();
    try {
      await window.electronAPI.setWorkspacePath(folder);
    } catch {
      /* Older running main processes may not have this handler until restart. */
    }
    this.terminal.setCwd(folder);
    this.statusBar.setTerminalCwd(folder);
    document.getElementById('titlebar-path')!.textContent = folder;
    this.trustManager.updateWorkspace(folder);
    void this.trustManager.checkTrustOnOpen(folder);
    await this.explorer.loadFolder(folder);
    if (updateTerminalShell) await this.terminal.changeDirectory(folder, false);
    // Extensions are global (per-user), like VSCode — not re-scanned per
    // workspace. Opportunistically pick up legacy `.nexcode/extensions` in the
    // background so folder opening stays snappy.
    window.setTimeout(() => {
      void this.vsixStore.scanWorkspace(folder, this.pluginHost).then(() => {
        this.refreshExtensionLists();
      });
    }, 450);
    this.explorer.getTimeline().clear();
    this.pluginHost.emit('folderOpened', folder);
    this.gitPanel.setWorkspace(folder);
    this.settingsPanel.setWorkspacePath(folder);
    this.editor.setWorkspacePath(folder);
    this.updateViewState();
    // Auto-add .nexcode to .gitignore so NexCode's own data (custom assets,
    // run configs, easter eggs) don't pollute the user's Source Control panel.
    window.setTimeout(() => void this.ensureNexcodeGitignored(folder), 1200);
  }

  /** Ensures `.nexcode` is listed in the workspace's `.gitignore`. */
  private async ensureNexcodeGitignored(folder: string): Promise<void> {
    try {
      const gitignorePath = `${folder}/.gitignore`;
      let content = '';
      try {
        content = await window.electronAPI.readFile(gitignorePath);
      } catch {
        // No .gitignore yet — we'll create one.
      }
      // Check if .nexcode is already ignored (exact line or pattern covering it).
      const lines = content.split('\n').map((l) => l.trim());
      const alreadyIgnored = lines.some(
        (l) => l === '.nexcode' || l === '.nexcode/' || l === '/.nexcode' || l === '/.nexcode/',
      );
      if (alreadyIgnored) return;
      const addition = content.length > 0 && !content.endsWith('\n')
        ? '\n\n# NexCode IDE data\n.nexcode\n'
        : '\n# NexCode IDE data\n.nexcode\n';
      await window.electronAPI.writeFile(gitignorePath, content + addition);
      console.log('[NexCode] Added .nexcode to', gitignorePath);
      // Refresh git panel so the newly-ignored files disappear from Source Control.
      setTimeout(() => {
        void this.gitPanel.refresh().then((s) => this.statusBar.setBranch(s?.branch ?? null, s?.isRepo));
      }, 800);
    } catch (err) {
      console.warn('[NexCode] Could not update .gitignore:', err);
    }
  }

  private async installExtensionFromDialog(): Promise<void> {
    if (window.electronAPI.isWeb) {
      const file = await pickWebExtensionFile();
      if (!file) return;
      if (!window.confirm(`Install ${file.name}?\n\nOn NexCode Web, themes, icon themes, and pure JS extensions are stored in your browser (IndexedDB). Extensions requiring Node.js APIs are not supported in the browser.`)) return;
      try {
        const installed = await this.vsixStore.installWebExtension(file.name, file.bytes);
        this.refreshExtensionLists();
        this.pushNotification(`Installed extension "${installed.manifest.name}"`, 'info');
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        window.alert(`Failed to install extension:\n\n${message}`);
      }
      return;
    }

    const sourcePath = await window.electronAPI.openExtensionFile();
    if (!sourcePath) return;
    const extensionName = sourcePath.split(/[\\/]/).pop() ?? 'extension package';
    if (!window.confirm(`Install ${extensionName}?\n\nExtensions run code inside NexCode and can read or change files through the extension APIs. Only install packages from publishers you trust.`)) return;
    try {
      await this.vsixStore.installExtension(sourcePath);
      this.refreshExtensionLists();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      window.alert(`Failed to install extension:\n\n${message}`);
    }
  }

  private refreshExtensionLists(): void {
    const installed = this.vsixStore.getExtensions();
    this.extensionsView.setInstalledExtensions(installed);
    const iconThemes = this.vsixStore.getIconThemes().map((theme) => ({
      id: theme.id,
      label: theme.label,
    }));
    const colorThemes = this.vsixStore.getColorThemes();
    for (const theme of colorThemes) {
      this.editor?.registerCustomTheme(theme);
    }
    this.settingsPanel?.setIconThemes(iconThemes);
    this.settingsPanel?.setColorThemes(
      colorThemes.map((theme) => ({ id: theme.id, label: theme.label })),
    );
    this.statusBar?.setCustomThemeLabels(
      colorThemes.map((theme) => ({ id: theme.id, label: theme.label })),
    );
    this.settingsPanel?.setInstalledExtensions(
      installed.map((entry) => ({
        id: entry.manifest.id,
        name: entry.manifest.name,
        version: entry.manifest.version,
        description: entry.manifest.description,
        author: entry.manifest.author,
        iconUrl: entry.iconUrl,
        path: entry.path,
        paths: entry.paths,
        scope: entry.scope,
        iconThemeCount: entry.iconThemes.length,
        colorThemeCount: entry.colorThemes.length,
      })),
    );
    this.applyActiveIconTheme();
    this.applyActiveColorTheme();
    this.renderExtensionActivityBarItems();
  }

  private renderExtensionActivityBarItems(): void {
    const container = document.getElementById('ext-activity-bar-items');
    if (!container) return;
    const items = this.vsixStore.getActivityBarItems();
    container.innerHTML = '';
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'activity-item activity-ext-item';
      btn.dataset.panel = `ext:${item.id}`;
      btn.title = item.title;
      btn.setAttribute('aria-label', item.title);
      if (item.iconUrl) {
        const img = document.createElement('img');
        img.src = item.iconUrl;
        img.alt = item.title;
        img.className = 'activity-ext-icon';
        btn.appendChild(img);
      } else {
        btn.textContent = item.title.slice(0, 1).toUpperCase();
      }
      btn.addEventListener('click', () => {
        void this.showSidebarPanel(`ext:${item.id}`);
      });
      container.appendChild(btn);
    }
  }

  private async uninstallExtensionFromSettings(extension: InstalledExtensionSummary): Promise<void> {
    const result = await this.vsixStore.uninstallExtension(extension.id, this.pluginHost);
    const settingsPatch: Partial<AppSettings> = {};
    if (this.settings.iconTheme && result.removedIconThemeIds.includes(this.settings.iconTheme)) {
      settingsPatch.iconTheme = 'default';
    }
    if (
      (result.removedThemeId && this.settings.theme === result.removedThemeId) ||
      result.removedColorThemeIds.includes(this.settings.theme)
    ) {
      settingsPatch.theme = 'dark';
    }
    if (Object.keys(settingsPatch).length > 0) {
      await this.applySettings(settingsPatch);
    }

    const detailPath = `__nexcode_extension__/${encodeURIComponent(extension.id)}`;
    const existingDetail = this.extensionDetails.get(detailPath);
    if (existingDetail) {
      this.extensionDetails.set(detailPath, { ...existingDetail, installed: false });
    }
    this.refreshExtensionLists();
  }

  private applyActiveIconTheme(): void {
    const selected = this.settings.iconTheme ?? 'default';
    setActiveIconTheme(this.vsixStore.getIconTheme(selected));
    this.explorer?.refreshIcons();
    this.tabs?.refreshIcons();
    this.gitPanel?.refreshIcons();
  }

  private applyActiveColorTheme(themeId: string = this.settings.theme): void {
    const custom = this.vsixStore.getColorTheme(themeId);
    this.vsixStore.applyColorThemeCss(custom);
    document.body.dataset.theme = themeId;
    this.editor?.applyThemeId(themeId);
    this.statusBar?.applySettings({ ...this.settings, theme: themeId as AppTheme });
  }

  private openColorThemePicker(options?: { filterExtensionId?: string }): void {
    const builtIn: Array<{ id: string; label: string }> = [
      { id: 'dark', label: 'Dark' },
      { id: 'light', label: 'Light' },
      { id: 'cute', label: 'Cute Sakura' },
      { id: 'midnight', label: 'Midnight Neon' },
      { id: 'forest', label: 'Forest Mint' },
      { id: 'rose', label: 'Rose Latte' },
      { id: 'high-contrast-dark', label: 'High Contrast Dark' },
    ];
    const custom = this.vsixStore.getColorThemes().map((t) => ({
      id: t.id,
      label: t.label,
      extensionId: t.extensionId,
    }));

    const prioritized = options?.filterExtensionId
      ? [
          ...custom.filter((t) => t.extensionId === options.filterExtensionId),
          ...custom.filter((t) => t.extensionId !== options.filterExtensionId),
        ]
      : custom;
    const allThemes: Array<{ id: string; label: string }> = [...prioritized, ...builtIn];

    document.getElementById('color-theme-quick-access')?.remove();

    const previousTheme = this.settings.theme;
    const overlay = document.createElement('div');
    overlay.id = 'color-theme-quick-access';
    overlay.className = 'quick-access-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Select Color Theme');
    overlay.innerHTML = `
      <div class="quick-access-box">
        <div class="quick-access-input-row">
          <input type="text" class="quick-access-input" placeholder="Select Color Theme" spellcheck="false" autocomplete="off" aria-label="Search color themes" />
        </div>
        <div class="quick-access-list" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('.quick-access-input')!;
    const list = overlay.querySelector<HTMLElement>('.quick-access-list')!;
    let filtered = allThemes;
    let activeIdx = 0;
    let committed = false;

    const preview = (themeId: string | undefined) => {
      if (!themeId) return;
      this.applyActiveColorTheme(themeId);
    };

    const close = (revert: boolean) => {
      overlay.remove();
      if (revert && !committed) {
        this.applyActiveColorTheme(previousTheme);
      }
      this.editor?.focus();
    };

    const commit = (idx: number) => {
      const selected = filtered[idx];
      if (!selected) return;
      committed = true;
      close(false);
      void this.applySettings({ theme: selected.id as AppTheme });
    };

    const setActive = (idx: number) => {
      const items = list.querySelectorAll<HTMLElement>('.quick-access-item');
      items.forEach((el, i) => el.classList.toggle('active', i === idx));
      activeIdx = idx;
      items[idx]?.scrollIntoView({ block: 'nearest' });
      preview(filtered[idx]?.id);
    };

    const renderList = (items: typeof allThemes) => {
      filtered = items;
      activeIdx = items.length > 0 ? 0 : -1;
      list.innerHTML = items.length === 0
        ? '<div class="quick-access-empty">No matching color themes</div>'
        : items
            .map((theme, i) => {
              const isCurrent = theme.id === previousTheme;
              return `
                <div class="quick-access-item${i === 0 ? ' active' : ''}" data-index="${i}" role="option" aria-selected="${i === 0}">
                  <span class="quick-access-item-label">${this.escapeHtml(theme.label)}</span>
                  ${isCurrent ? '<span class="quick-access-item-meta">current</span>' : ''}
                </div>`;
            })
            .join('');

      list.querySelectorAll<HTMLElement>('.quick-access-item').forEach((el) => {
        el.addEventListener('mouseenter', () => setActive(Number(el.dataset.index)));
        el.addEventListener('click', () => commit(Number(el.dataset.index)));
      });
    };

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      renderList(q ? allThemes.filter((t) => t.label.toLowerCase().includes(q) || t.id.toLowerCase().includes(q)) : allThemes);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        commit(activeIdx);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(Math.min(activeIdx + 1, filtered.length - 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(Math.max(activeIdx - 1, 0));
      }
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(true);
    });

    renderList(allThemes);
    if (filtered.length > 0 && options?.filterExtensionId) {
      preview(filtered[0].id);
    }
    requestAnimationFrame(() => input.focus());
  }

  private async installMarketplaceExtension(extension: MarketplaceExtensionResult): Promise<void> {
    const fileName = `${extension.identifier}-${extension.version}.vsix`;
    const vsixPath = await window.electronAPI.downloadMarketplaceExtension(extension.downloadUrl, fileName);
    try {
      await this.vsixStore.installFromPath(vsixPath, this.pluginHost);
    } catch (err) {
      // Remove the downloaded VSIX package so failed installs don't leave junk files on disk.
      await window.electronAPI.uninstallExtensionFile(vsixPath).catch(() => undefined);
      throw err;
    }
    this.refreshExtensionLists();

    const installedExt = this.vsixStore.getExtensions().find((e) => e.manifest.id === extension.identifier);
    if (installedExt && installedExt.colorThemes.length > 0) {
      this.openColorThemePicker({ filterExtensionId: installedExt.manifest.id });
    }
  }

  private openExtensionDetails(extension: MarketplaceExtensionResult, installed: boolean): void {
    const path = `__nexcode_extension__/${encodeURIComponent(extension.identifier)}`;
    this.extensionDetails.set(path, { extension, installed });
    this.tabs.openTab(path, { preview: true });
    this.showExtensionDetailsTab(path);
  }

  private showExtensionDetailsTab(path: string): void {
    const detail = this.extensionDetails.get(path);
    const view = document.getElementById('extension-detail-view');
    if (!detail || !view) return;

    this.welcome.hide();
    this.editor.hide();
    this.untitledHint.hide();
    this.binaryView.hide();
    this.editorBanner.hide();
    this.mdPreview.hide();
    this.notebookViewer.hide();
    this.releaseNotes.hide();
    this.browserView.hide();
    document.getElementById('settings-view')?.classList.add('hidden');
    document.getElementById('editor-split-root')!.style.display = 'none';
    view.classList.remove('hidden');

    const { extension, installed } = detail;
    const activeTab = detail.activeTab ?? 'details';
    const localExt = this.vsixStore.getExtensions().find((e) => e.manifest.id === extension.identifier);
    const iconThemes = localExt?.iconThemes ?? [];
    const colorThemes = localExt?.colorThemes ?? [];

    const icon = extension.iconUrl
      ? `<img class="extension-detail-icon" src="${this.escapeHtml(extension.iconUrl)}" alt="">`
      : '<div class="extension-detail-icon extension-icon-fallback">◇</div>';
    const publisher = this.escapeHtml(extension.publisher || 'Unknown publisher');
    const version = this.escapeHtml(extension.version || 'Unknown');
    const downloads = extension.installs == null ? '—' : extension.installs.toLocaleString();
    const rating = extension.rating == null ? 'No ratings' : `★ ${extension.rating.toFixed(1)} (${extension.ratingCount ?? 0})`;
    const marketplaceUrl = `https://open-vsx.org/extension/${encodeURIComponent(extension.publisher)}/${encodeURIComponent(extension.name)}`;

    const renderBodyHtml = (): string => {
      if (activeTab === 'features') {
        const commands = localExt?.manifest.commands ?? [];
        const themeItems = iconThemes
          .map(
            (t) =>
              `<li><strong>${this.escapeHtml(t.label)}</strong> <code>${this.escapeHtml(t.id)}</code></li>`,
          )
          .join('');
        const cmdItems = commands
          .map(
            (c) =>
              `<li><strong>${this.escapeHtml(c.title)}</strong> <code>${this.escapeHtml(c.id)}</code></li>`,
          )
          .join('');
        if (!themeItems && !cmdItems) {
          return `<p class="extension-doc-muted">${installed ? 'No contributed commands or icon themes detected.' : 'Install this extension to inspect its contributed features.'}</p>`;
        }
        return [
          themeItems ? `<h2>File Icon Themes</h2><ul>${themeItems}</ul>` : '',
          cmdItems ? `<h2>Commands</h2><ul>${cmdItems}</ul>` : '',
        ].join('');
      }

      if (activeTab === 'changelog') {
        if (detail.loadingDocs && !detail.docs?.changelog) {
          return '<p class="extension-doc-muted">Loading changelog…</p>';
        }
        if (detail.docs?.changelog) {
          return renderMarkdown(detail.docs.changelog);
        }
        return '<p class="extension-doc-muted">No changelog is available for this extension.</p>';
      }

      // details tab
      if (detail.loadingDocs && !detail.docs?.readme) {
        return '<p class="extension-doc-muted">Loading README…</p>';
      }
      if (detail.docs?.readme) {
        return renderMarkdown(detail.docs.readme);
      }
      return `<h2>${this.escapeHtml(extension.displayName)}</h2><p>${this.escapeHtml(extension.description || 'No additional details are available for this extension.')}</p><p>Extension ID: <code>${this.escapeHtml(extension.identifier)}</code></p>`;
    };

    const categoriesHtml =
      detail.docs?.categories?.length
        ? `<h2>Categories</h2><div class="extension-categories">${detail.docs.categories
            .map((cat) => `<span class="extension-category-chip">${this.escapeHtml(cat)}</span>`)
            .join('')}</div>`
        : '';

    const setIconThemeBtn =
      installed && iconThemes.length > 0
        ? `<button type="button" class="extension-primary-action" data-action="set-icon-theme">Set File Icon Theme</button>`
        : '';

    const setColorThemeBtn =
      installed && colorThemes.length > 0
        ? `<button type="button" class="extension-primary-action" data-action="set-color-theme">Set Color Theme</button>`
        : '';

    const primaryInstallBtn = installed
      ? `<button type="button" disabled>Installed</button>`
      : `<button type="button" class="extension-primary-action" data-action="install">Install</button>`;

    const lastUpdated = detail.docs?.publishedDate
      ? new Date(detail.docs.publishedDate).toLocaleDateString()
      : null;

    view.innerHTML = `
      <div class="extension-detail-scroll">
        <header class="extension-detail-header">
          ${icon}
          <div class="extension-detail-heading">
            <h1>${this.escapeHtml(extension.displayName)}</h1>
            <div class="extension-detail-publisher">${publisher}</div>
            <div class="extension-detail-stats"><span>⇩ ${downloads}</span><span>${this.escapeHtml(rating)}</span></div>
          </div>
          <p class="extension-detail-description">${this.escapeHtml(extension.description || 'No description provided.')}</p>
          <div class="extension-detail-actions">
            ${setColorThemeBtn}
            ${setIconThemeBtn}
            ${primaryInstallBtn}
            <button type="button" data-action="open-marketplace">Open in Open VSX</button>
          </div>
        </header>
        <nav class="extension-detail-tabs" role="tablist">
          <button type="button" role="tab" data-tab="details" class="${activeTab === 'details' ? 'active' : ''}">DETAILS</button>
          <button type="button" role="tab" data-tab="features" class="${activeTab === 'features' ? 'active' : ''}">FEATURES</button>
          <button type="button" role="tab" data-tab="changelog" class="${activeTab === 'changelog' ? 'active' : ''}">CHANGELOG</button>
        </nav>
        <div class="extension-detail-content">
          <section class="extension-readme md-preview-body">${renderBodyHtml()}</section>
          <aside class="extension-installation-info">
            <h2>Installation</h2>
            <dl>
              <dt>Identifier</dt><dd>${this.escapeHtml(extension.identifier)}</dd>
              <dt>Version</dt><dd>${version}</dd>
              <dt>Downloads</dt><dd>${downloads}</dd>
              <dt>Rating</dt><dd>${this.escapeHtml(rating)}</dd>
              ${detail.docs?.license ? `<dt>License</dt><dd>${this.escapeHtml(detail.docs.license)}</dd>` : ''}
              ${lastUpdated ? `<dt>Updated</dt><dd>${this.escapeHtml(lastUpdated)}</dd>` : ''}
            </dl>
            <h2>Marketplace</h2>
            <a href="${this.escapeHtml(marketplaceUrl)}" data-action="open-marketplace-link">Open VSX</a>
            ${categoriesHtml}
          </aside>
        </div>
      </div>
    `;

    view.querySelector<HTMLImageElement>('.extension-detail-icon')?.addEventListener('error', (event) => {
      const img = event.currentTarget as HTMLImageElement;
      const fallback = document.createElement('div');
      fallback.className = 'extension-detail-icon extension-icon-fallback';
      fallback.textContent = '◇';
      img.replaceWith(fallback);
    }, { once: true });

    view.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const nextTab = tabBtn.dataset.tab as 'details' | 'features' | 'changelog';
        detail.activeTab = nextTab;
        this.extensionDetails.set(path, detail);
        this.showExtensionDetailsTab(path);
      });
    });

    view.querySelector('[data-action="set-icon-theme"]')?.addEventListener('click', () => {
      const theme = iconThemes[0];
      if (!theme) return;
      void this.applySettings({ iconTheme: theme.id });
    });

    view.querySelector('[data-action="set-color-theme"]')?.addEventListener('click', () => {
      this.openColorThemePicker({ filterExtensionId: extension.identifier });
    });

    view.querySelector('[data-action="open-marketplace"]')?.addEventListener('click', () => {
      void window.electronAPI.openExternal(marketplaceUrl);
    });
    view.querySelector('[data-action="open-marketplace-link"]')?.addEventListener('click', (event) => {
      event.preventDefault();
      void window.electronAPI.openExternal(marketplaceUrl);
    });

    view.querySelectorAll<HTMLAnchorElement>('.extension-readme a[href]').forEach((anchor) => {
      anchor.addEventListener('click', (event) => {
        const href = anchor.getAttribute('href') ?? '';
        if (/^https?:\/\//i.test(href)) {
          event.preventDefault();
          void window.electronAPI.openExternal(href);
        }
      });
    });

    view.querySelector<HTMLButtonElement>('[data-action="install"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      button.disabled = true;
      button.textContent = 'Installing…';
      try {
        await this.installMarketplaceExtension(extension);
        this.extensionDetails.set(path, { ...detail, extension, installed: true });
        this.showExtensionDetailsTab(path);
      } catch (error) {
        button.disabled = false;
        button.textContent = 'Retry';
        window.alert(`Failed to install extension:\n\n${error instanceof Error ? error.message : String(error)}`);
      }
    });

    this.statusBar.setFile(`Extension: ${extension.displayName}`);
    this.statusBar.setInternalPage('Extension');
    this.updateRunButtonForActiveTab();

    // Load README.md / CHANGELOG.md asynchronously once per opened extension.
    if (!detail.docs && !detail.loadingDocs) {
      detail.loadingDocs = true;
      this.extensionDetails.set(path, detail);
      void this.loadExtensionDocsForTab(path, extension, installed);
    }
  }

  private async loadExtensionDocsForTab(
    path: string,
    extension: MarketplaceExtensionResult,
    installed: boolean,
  ): Promise<void> {
    let localDocs: { readme: string | null; changelog: string | null } = { readme: null, changelog: null };
    if (installed) {
      localDocs = await this.vsixStore.getExtensionDocs(extension.identifier);
    }

    let remoteDocs: MarketplaceExtensionDetails = {
      readme: null,
      changelog: null,
      categories: [],
      tags: [],
      license: null,
      repository: null,
      homepage: null,
      publishedDate: null,
    };

    if ((!localDocs.readme || !localDocs.changelog) && extension.publisher && extension.name) {
      try {
        remoteDocs = await window.electronAPI.getMarketplaceExtensionDetails(
          extension.publisher,
          extension.name,
          extension.version,
        );
      } catch {
        /* ignore network errors; fall back to local docs or description */
      }
    }

    const current = this.extensionDetails.get(path);
    if (!current) return;
    current.loadingDocs = false;
    current.docs = {
      readme: localDocs.readme ?? remoteDocs.readme,
      changelog: localDocs.changelog ?? remoteDocs.changelog,
      categories: remoteDocs.categories,
      tags: remoteDocs.tags,
      license: remoteDocs.license,
      repository: remoteDocs.repository,
      homepage: remoteDocs.homepage,
      publishedDate: remoteDocs.publishedDate,
    };
    this.extensionDetails.set(path, current);

    if (this.tabs.getActivePath() === path) {
      this.showExtensionDetailsTab(path);
    }
  }

  private async refreshGitBranch(): Promise<void> {
    if (!this.workspacePath) {
      this.statusBar.setBranch(null, false);
      return;
    }
    const status = await window.electronAPI.gitStatus(this.workspacePath);
    this.statusBar.setBranch(status.branch, status.isRepo);
  }

  private async pickFile(): Promise<void> {
    const file = await window.electronAPI.openFile();
    if (file) await this.openFile(file);
  }

  private async newUntitledFile(): Promise<void> {
    const existingPaths = new Set(this.tabs.getTabs().map((t) => t.path));
    let i = 1;
    let virtualPath = `untitled:Untitled-${i}`;
    while (existingPaths.has(virtualPath)) {
      i++;
      virtualPath = `untitled:Untitled-${i}`;
    }

    // Purely in-memory tab — never create a file on disk until the user explicitly saves.
    this.originalContent.set(virtualPath, '');
    this.tabs.openTab(virtualPath);
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    document.getElementById('settings-view')?.classList.add('hidden');
    const splitRoot = document.getElementById('editor-split-root');
    if (splitRoot) splitRoot.style.display = '';
    this.welcome.hide();
    await this.showTextTab(virtualPath, '');
    this.syncSessionState();
  }

  private async openFile(path: string, forceText = false, preview = false): Promise<void> {
    if (path.startsWith('__nexcode_browser__:')) {
      this.openUrlInBrowser(path.slice('__nexcode_browser__:'.length));
      return;
    }

    if (this.releaseNotes.isReleaseNotesPath(path)) {
      await this.openReleaseNotes();
      return;
    }

    if (path.startsWith('__nexcode_diff__:')) {
      this.tabs.setActive(path);
      return;
    }
    this.tabs.openTab(path, { preview });
    this.hideInactiveGitDiff();
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    this.statusBar.setFile(path);
    this.welcome.hide();
    // If settings tab was visible, hide it and restore the editor area
    document.getElementById('settings-view')?.classList.add('hidden');
    const splitRoot = document.getElementById('editor-split-root');
    if (splitRoot) splitRoot.style.display = '';
    this.updateViewState();

    // Track the file in the recent-files list (MRU). The list is consulted by
    // the File menu's "Open Recent" section and persists across sessions.
    void this.pushRecent(path);

    if (!forceText && !this.forceTextOpen.has(path)) {
      const result = await window.electronAPI.readFileForEditor(path);
      if (result.isBinary) {
        this.binaryMeta.set(path, result);
        this.showBinaryTab(path);
        this.pluginHost.emit('fileOpened', path);
        return;
      }
      this.binaryMeta.delete(path);
      await this.showTextTab(path, result.content ?? '');
    } else {
      const content = await window.electronAPI.readFile(path);
      this.binaryMeta.delete(path);
      await this.showTextTab(path, content, true);
    }

    await this.updateFileSnapshot(path);
    // Store original content so we can restore it if user clicks "Don't Save"
    if (!this.originalContent.has(path)) {
      this.originalContent.set(path, this.editor.getContent(path));
    }
    this.explorer.getTimeline().push(path, 'Opened');
    void this.refreshOutline();
    this.pluginHost.emit('fileOpened', path);
    // Persist tab list to session so it can be restored on next launch
    this.syncSessionState();
    // Send updated editor context to main so AI has current file/cursor
    this.pushEditorContext();
  }

  /** Push current editor context (file, cursor, selection) to main process for AI. */
  private pushEditorContext(): void {
    if (!window.electronAPI.setEditorContext) return;
    try {
      const ctx = this.editor.getAiContext();
      window.electronAPI.setEditorContext(ctx);
    } catch {
      // Non-fatal — editor may not be initialised yet
    }
  }

  private async refreshOutline(): Promise<void> {
    await this.explorer.updateOutline(this.editor.getActiveModel());
  }

  private showBinaryTab(path: string): void {
    const meta = this.binaryMeta.get(path);
    if (!meta) return;

    this.releaseNotes.hide();
    this.editor.hide();
    this.editorBanner.hide();
    this.binaryView.show({
      path,
      size: meta.size,
      mediaKind: meta.mediaKind,
      mediaUrl: meta.mediaUrl,
      dataBase64: meta.dataBase64,
      onOpenAnyway: () => {
        this.forceTextOpen.add(path);
        void this.openFile(path, true);
      },
    });
    this.statusBar.setBinaryPreview(this.binaryStatusLabel(path, meta.mediaKind));
    this.updateRunButtonForActiveTab();
  }

  private binaryStatusLabel(path: string, mediaKind: MediaKind): string {
    if (mediaKind === 'image') return 'Image';
    if (mediaKind === 'video') return 'Video';
    if (mediaKind === 'audio') return 'Audio';
    if (mediaKind === 'pdf') return 'PDF';
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    if (ext) return ext.toUpperCase();
    return 'Binary';
  }

  private updateRunButtonForActiveTab(): void {
    const path = this.tabs.getActivePath();
    const btn = document.getElementById('btn-run') as HTMLButtonElement | null;
    if (!btn) return;
    const isExtensionPage = Boolean(path?.startsWith('__nexcode_extension__/'));
    const isVirtual = this.isVirtualUntitledPath(path);
    const isInternal = this.releaseNotes.isReleaseNotesPath(path) || isExtensionPage || isVirtual;
    const isBinary = Boolean(path && this.binaryMeta.has(path) && !this.forceTextOpen.has(path));
    btn.disabled = isInternal || isBinary;
    btn.classList.toggle('is-disabled', isInternal || isBinary);
    btn.title = isExtensionPage
      ? 'Cannot run extension details'
      : isVirtual
        ? 'Save this file before running'
        : isInternal
          ? 'Cannot run internal pages'
          : isBinary
            ? 'Cannot run binary files'
            : 'Run file (F5)';
  }

  private async showTextTab(path: string, content: string, checkUnicode = false): Promise<void> {
    if (this.tabs.getActivePath() !== path) return;
    this.welcome.hide();
    this.releaseNotes.hide();
    this.binaryView.hide();
    this.browserView.hide();
    this.statusBar.restoreTextEditor(this.settings);
    this.statusBar.setEncoding('UTF-8');
    this.statusBar.setEol(content.includes('\r\n') ? 'CRLF' : 'LF');
    this.updateRunButtonForActiveTab();
    this.editor.show();
    await this.editor.openFile(path, content);
    this.statusBar.setFile(path);
    this.updateBreadcrumbs(path);
    void this.refreshOutline();

    // Auto-update Markdown preview if it is open
    const isMarkdown = /\.md$/i.test(path);
    const isNotebook = /\.ipynb$/i.test(path);
    const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
    if (previewBtn) previewBtn.style.display = isMarkdown ? '' : 'none';
    if (isMarkdown && this.mdPreview.isVisible()) {
      const filename = path.split(/[\/\\]/).pop() ?? '';
      // editor.show() above revealed Monaco again; hide it so the minimap stays off the preview
      this.mdPreview.show(content, filename, path);
    } else if (!isMarkdown) {
      this.mdPreview.hide();
    }

    if (isNotebook && !this.notebookRawFiles.has(path)) {
      const filename = path.split(/[\/\\]/).pop() ?? path;
      this.notebookViewer.show(content, filename);
    } else {
      this.notebookViewer.hide();
    }

    if (checkUnicode && hasManyInvisibleCharacters(content) && !this.unicodeHighlightDisabled) {
      this.editor.setUnicodeHighlight(true);
      this.editorBanner.showInvisibleUnicodeWarning(() => {
        this.unicodeHighlightDisabled = true;
        this.editor.setUnicodeHighlight(false);
      });
    } else if (!checkUnicode || this.unicodeHighlightDisabled) {
      this.editorBanner.hide();
    }
    this.updateUntitledHint(path);
  }

  /** Show the built-in Open VSX extension marketplace. */
  private async openExtensionMarketplace(): Promise<void> {
    await this.showSidebarPanel('extensions');
  }

  private openUrlInBrowser(url: string): void {
    const tabPath = `__nexcode_browser__:${url}`;
    this.tabs.openTab(tabPath);
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    const splitRoot = document.getElementById('editor-split-root');
    if (splitRoot) splitRoot.style.display = '';
    this.editor.hide();
    this.untitledHint.hide();
    this.binaryView.hide();
    this.releaseNotes.hide();
    this.mdPreview.hide();
    this.notebookViewer.hide();
    this.welcome.hide();
    this.browserView.show(url);
    this.statusBar.setFile(url);
    this.statusBar.setLanguage('Browser');
    this.updateBreadcrumbs(null);
  }

  private updateBreadcrumbs(filePath: string | null): void {
    const nav = document.getElementById('editor-breadcrumbs');
    if (!nav) return;

    if (
      !filePath ||
      filePath === WELCOME_TAB_PATH ||
      filePath.startsWith('untitled:') ||
      filePath.startsWith('__nexcode_') ||
      this.releaseNotes.isReleaseNotesPath(filePath)
    ) {
      nav.innerHTML = '';
      nav.classList.add('hidden');
      return;
    }

    const normalized = filePath.replace(/\\/g, '/');
    let display = normalized.replace(/^\/+/, '');
    if (this.workspacePath) {
      const ws = this.workspacePath.replace(/\\/g, '/').replace(/\/+$/, '');
      if (normalized.startsWith(`${ws}/`)) {
        display = normalized.slice(ws.length + 1);
      }
    }

    const segments = display.split('/').filter(Boolean);
    if (segments.length === 0) {
      nav.innerHTML = '';
      nav.classList.add('hidden');
      return;
    }

    nav.innerHTML = segments
      .map((seg, i) => {
        const sep = i > 0 ? '<span class="breadcrumb-sep" aria-hidden="true">›</span>' : '';
        const escaped = seg
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        return `${sep}<span class="breadcrumb-segment">${escaped}</span>`;
      })
      .join('');
    nav.title = filePath;
    nav.classList.remove('hidden');
  }

  private async openReleaseNotes(markShown = false): Promise<void> {
    this.tabs.openTab(RELEASE_NOTES_TAB_PATH);
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    document.getElementById('editor-split-root')!.style.display = '';
    this.welcome.hide();
    this.editor.hide();
    this.untitledHint.hide();
    this.binaryView.hide();
    this.editorBanner.hide();
    this.mdPreview.hide();
    this.notebookViewer.hide();
    await this.releaseNotes.show();
    this.statusBar.setFile("What's New");
    this.statusBar.setInternalPage('Release Notes');
    const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
    if (previewBtn) previewBtn.style.display = 'none';
    this.updateRunButtonForActiveTab();
    if (markShown) {
      try {
        localStorage.setItem(RELEASE_NOTES_STORAGE_KEY, await this.releaseNotes.getCurrentVersion());
      } catch {
        /* ignore localStorage failures */
      }
    }
  }

  private openWelcome(): void {
    this.tabs.openTab(WELCOME_TAB_PATH);
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    document.getElementById('editor-split-root')!.style.display = '';
    this.welcome.show();
    this.editor.hide();
    this.binaryView.hide();
    this.editorBanner.hide();
    this.mdPreview.hide();
    this.notebookViewer.hide();
    this.releaseNotes.hide();
    this.statusBar.setFile('Welcome');
    this.statusBar.setInternalPage('Welcome');
    this.updateRunButtonForActiveTab();
  }

  /**
   * Called before a tab is closed. If the file has unsaved changes, shows a
   * confirmation dialog with Save / Discard / Cancel options.
   * @returns true if the tab should close, false to cancel.
   */
  private async onBeforeTabClose(path: string): Promise<boolean> {
    // Special tabs (release notes, welcome) and non-dirty files can close immediately
    if (this.releaseNotes.isReleaseNotesPath(path) || path === WELCOME_TAB_PATH || path.startsWith('__nexcode_extension__/')) return true;
    if (!this.dirtyFiles.has(path)) return true;
    if (this.isVirtualUntitledPath(path) && (this.editor.getContent(path) ?? '').length === 0) return true;

    // Cancel any pending auto-save and suspend further auto-saves while dialog is open
    this.editor.cancelAutoSave();
    this.autoSaveSuspended = true;

    // Show a custom modal dialog asking what to do
    return new Promise<boolean>((resolve) => {
      const filename = this.isVirtualUntitledPath(path)
        ? path.slice('untitled:'.length)
        : path.split(/[/\\]/).pop() ?? path;
      const existing = document.getElementById('unsaved-changes-dialog');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'unsaved-changes-dialog';
      overlay.className = 'unsaved-changes-overlay';
      overlay.innerHTML = `
        <div class="unsaved-changes-dialog">
          <div class="unsaved-changes-header">
            <span>Unsaved Changes</span>
          </div>
          <div class="unsaved-changes-body">
            <p>Do you want to save the changes you made to <strong>${this.escapeHtml(filename)}</strong>?</p>
            <p class="unsaved-changes-hint">Your changes will be lost if you don't save them.</p>
          </div>
          <div class="unsaved-changes-actions">
            <button class="btn btn-save" data-action="save">Save</button>
            <button class="btn btn-discard" data-action="discard">Don't Save</button>
            <button class="btn btn-cancel" data-action="cancel">Cancel</button>
          </div>
        </div>
      `;

      // FIX: reset autoSaveSuspended in cleanup so all dismiss paths unblock
      // auto-save and manual saves. Previously resetAutoSave() was defined
      // but never called, leaving autoSaveSuspended = true permanently and
      // causing saveFile() to silently no-op for the rest of the session.
      const cleanup = () => {
        overlay.remove();
        this.autoSaveSuspended = false;
      };

      overlay.querySelector('[data-action="save"]')?.addEventListener('click', async () => {
        cleanup();
        if (this.isVirtualUntitledPath(path)) {
          const saved = await this.saveActiveFileAs(path);
          resolve(saved);
          return;
        }
        await this.saveFile(path, false);
        resolve(true);
      });

      overlay.querySelector('[data-action="discard"]')?.addEventListener('click', () => {
        console.log('[DISCARD]', path);

        if (!this.isVirtualUntitledPath(path)) {
          // Restore file to its last-saved content (undo auto-save)
          const saved = this.originalContent.get(path);
          if (saved !== undefined) {
            // Write back original content to disk
            void window.electronAPI.writeFile(path, saved).then(() => {
              console.log('[RESTORE FILE]', path);
            });
            // Restore editor model content so the tab shows original
            this.editor.updateFileContent(path, saved);
            // Update snapshot to match restored content
            void this.updateFileSnapshot(path);
          }
        }

        this.dirtyFiles.delete(path);
        this.tabs.setDirty(path, false);
        this.originalContent.delete(path);

        cleanup();
        resolve(true);
      });

      overlay.querySelector('[data-action="cancel"]')?.addEventListener('click', () => {
        cleanup();
        resolve(false);
      });

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          cleanup();
          resolve(false);
        }
      });

      document.body.appendChild(overlay);
    });
  }

  private onTabContextMenu(path: string, x: number, y: number): void {
    const allTabs = this.tabs.getTabs();
    const tabIdx = allTabs.findIndex((t) => t.path === path);
    const isSpecial =
      this.releaseNotes.isReleaseNotesPath(path) ||
      path === WELCOME_TAB_PATH ||
      path === '__nexcode_settings__' ||
      path.startsWith('__nexcode_extension__/');
    const isVirtual = this.isVirtualUntitledPath(path);
    const isRealFile = !isSpecial && !isVirtual;
    const isPinned = this.tabs.isPinned(path);

    const hasOthersToClose = allTabs.some((t) => t.path !== path && !t.pinned);
    const hasRightToClose = tabIdx >= 0 && allTabs.slice(tabIdx + 1).some((t) => !t.pinned);
    const hasSavedToClose = allTabs.some((t) => !t.dirty && !t.pinned);

    const workspaceNorm = this.workspacePath?.replace(/\\/g, '/').replace(/\/+$/, '') ?? '';
    const pathNorm = path.replace(/\\/g, '/');
    const isInWorkspace = Boolean(workspaceNorm && pathNorm.startsWith(`${workspaceNorm}/`));
    const relativePath = isInWorkspace ? pathNorm.slice(workspaceNorm.length + 1) : path;

    const getParentDir = (filePath: string): string => {
      const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
      return idx >= 0 ? filePath.slice(0, idx) : '';
    };

    const menuItems: MenuItem[] = [
      { label: 'Close', shortcut: 'Ctrl+W', action: () => void this.tabs.closeTab(path) },
      { label: 'Close Others', disabled: !hasOthersToClose, action: () => void this.tabs.closeOthers(path) },
      { label: 'Close to the Right', disabled: !hasRightToClose, action: () => void this.tabs.closeRight(path) },
      { label: 'Close Saved', disabled: !hasSavedToClose, action: () => void this.tabs.closeSaved() },
      { label: 'Close All', action: () => void this.tabs.closeAll() },
      { separator: true },
      {
        label: isPinned ? 'Unpin Tab' : 'Pin Tab',
        action: () => {
          this.tabs.togglePin(path);
          this.syncSessionState();
        },
      },
      {
        label: 'Split Editor Down',
        disabled: isSpecial,
        action: () => {
          if (this.tabs.getActivePath() !== path) this.tabs.setActive(path);
          this.editor.splitDown();
        },
      },
      { separator: true },
      {
        label: 'Open With...',
        disabled: isSpecial,
        action: () => {
          if (this.tabs.getActivePath() !== path) this.tabs.setActive(path);
          this.openEditorPicker(path);
        },
      },
      {
        label: 'Rename',
        disabled: !isRealFile,
        action: () => this.tabs.startInlineRename(path),
      },
      { separator: true },
      {
        label: 'Copy Path',
        disabled: !isRealFile,
        action: () => {
          void navigator.clipboard.writeText(path).catch(() => {});
        },
      },
      {
        label: 'Copy Relative Path',
        disabled: !isRealFile || !isInWorkspace,
        action: () => {
          void navigator.clipboard.writeText(relativePath).catch(() => {});
        },
      },
      {
        label: 'Reveal in Explorer',
        disabled: !isRealFile || !isInWorkspace,
        action: () => {
          void this.showSidebarPanel('explorer');
          void this.explorer.revealPath(path);
        },
      },
      {
        label: 'Open Containing Folder',
        disabled: !isRealFile,
        action: () => {
          const parent = getParentDir(path);
          if (parent) void window.electronAPI.openPath(parent);
        },
      },
    ];

    this.contextMenu.show(x, y, menuItems);
  }

  /** Called by TabManager when inline rename is confirmed with a new name */
  private async onTabRename(path: string, newName: string): Promise<void> {
    if (this.dirtyFiles.has(path)) {
      window.alert('Please save the file before renaming.');
      return;
    }
    const result = await this.renameService.handleTabRenameConfirmed(path, newName);
    if (result) {
      this.handleRenamedPath(result.oldPath, result.newPath, false);
    }
  }

  private handleRenamedPath(oldPath: string, newPath: string, isDirectory: boolean): void {
    const normalize = (p: string) => p.replace(/\\/g, '/');
    const oldNormalized = normalize(oldPath);
    const newNormalized = normalize(newPath);
    const isUnderOld = (path: string) =>
      path === oldPath ||
      path === oldNormalized ||
      path.startsWith(`${oldPath}/`) ||
      path.startsWith(`${oldNormalized}/`) ||
      path.startsWith(`${oldPath}\\`) ||
      path.startsWith(`${oldNormalized}\\`);
    const getRenamed = (path: string): string => {
      if (path === oldPath || path === oldNormalized) return newPath;
      if (path.startsWith(oldPath) || path.startsWith(oldNormalized)) return newPath + path.slice(oldPath.length);
      return path;
    };

    const renameMap = <T>(map: Map<string, T>): void => {
      for (const key of [...map.keys()]) {
        if (isUnderOld(key)) {
          const value = map.get(key)!;
          map.delete(key);
          map.set(getRenamed(key), value);
        }
      }
    };

    const renameSet = (set: Set<string>): void => {
      for (const key of [...set]) {
        if (isUnderOld(key)) {
          set.delete(key);
          set.add(getRenamed(key));
        }
      }
    };

    const renameStringArray = (items: string[]): void => {
      for (const item of items) {
        if (isUnderOld(item)) {
          this.tabs.renameTab(item, getRenamed(item));
        }
      }
    };

    if (isDirectory) {
      renameStringArray(this.tabs.getTabs().map((tab) => tab.path));
      this.tabs.getTabs().forEach((tab) => {
        if (isUnderOld(tab.path)) {
          this.editor.renamePath(tab.path, getRenamed(tab.path));
        }
      });
      renameMap(this.fileSnapshots);
      renameMap(this.binaryMeta);
      renameSet(this.forceTextOpen);
      renameSet(this.dirtyFiles);
    } else {
      this.tabs.renameTab(oldPath, newPath);
      this.editor.renamePath(oldPath, newPath);
      if (this.fileSnapshots.has(oldPath)) {
        const snapshot = this.fileSnapshots.get(oldPath)!;
        this.fileSnapshots.delete(oldPath);
        this.fileSnapshots.set(newPath, snapshot);
      }
      if (this.binaryMeta.has(oldPath)) {
        const meta = this.binaryMeta.get(oldPath)!;
        this.binaryMeta.delete(oldPath);
        this.binaryMeta.set(newPath, meta);
      }
      if (this.forceTextOpen.has(oldPath)) {
        this.forceTextOpen.delete(oldPath);
        this.forceTextOpen.add(newPath);
      }
      if (this.dirtyFiles.has(oldPath)) {
        this.dirtyFiles.delete(oldPath);
        this.dirtyFiles.add(newPath);
      }
    }

    const active = this.tabs.getActivePath();
    if (active && (active === oldPath || isUnderOld(active))) {
      this.statusBar.setFile(getRenamed(active));
    }
  }

  private async openReleaseNotesAfterUpdate(): Promise<void> {
    try {
      const version = await this.releaseNotes.getCurrentVersion();
      const lastShownVersion = localStorage.getItem(RELEASE_NOTES_STORAGE_KEY);
      if (!lastShownVersion || lastShownVersion !== version) {
        await this.openReleaseNotes(true);
      }
    } catch {
      /* Release notes are optional; startup should continue if version lookup fails. */
    }
  }

  /** Show the NexCode license in a terminal message. */
  private async showLicense(): Promise<void> {
    const licenseText = [
      '─'.repeat(60),
      'NexCode IDE — License',
      '─'.repeat(60),
      'MIT License',
      '',
      'Copyright (c) 2026 Hyggshi OS major project center',
      '',
      'Permission is hereby granted, free of charge, to any person',
      'obtaining a copy of this software and associated documentation',
      'files (the "Software"), to deal in the Software without',
      'restriction, including without limitation the rights to use,',
      'copy, modify, merge, publish, distribute, sublicense, and/or',
      'sell copies of the Software, and to permit persons to whom the',
      'Software is furnished to do so, subject to the following',
      'conditions:',
      '',
      'The above copyright notice and this permission notice shall be',
      'included in all copies or substantial portions of the Software.',
      '',
      'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,',
      'EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES',
      'OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND',
      'NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT',
      'HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,',
      'WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING',
      'FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR',
      'OTHER DEALINGS IN THE SOFTWARE.',
      '─'.repeat(60),
    ].join('\n');

    // Show in a modal overlay
    const existing = document.getElementById('license-modal');
    if (existing) { existing.remove(); return; }
    const modal = document.createElement('div');
    modal.id = 'license-modal';
    modal.className = 'license-modal';
    modal.innerHTML = `
      <div class="license-modal-box">
        <div class="license-modal-header">
          <span>NexCode IDE — License</span>
          <button id="btn-license-close" class="icon-btn" title="Close">×</button>
        </div>
        <pre class="license-modal-body">${this.escapeHtml(licenseText)}</pre>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('btn-license-close')?.addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
  }

  private async openReportIssue(): Promise<void> {
    try {
      await window.electronAPI.openExternal('https://github.com/Hyggshi-OS-project-center/NexCode/issues/new');
    } catch {
      window.alert('Please report issues at: https://github.com/Hyggshi-OS-project-center/NexCode/issues/new');
    }
  }

  /** Show About dialog — opens native BrowserWindow on desktop, or sleek modal on web. */
  private async showAbout(): Promise<void> {
    const isDesktop = Boolean((window.electronAPI as any)?.isDesktop && !(window.electronAPI as any)?.isWeb);
    if (isDesktop && typeof window.electronAPI?.showAboutWindow === 'function') {
      try {
        window.electronAPI.showAboutWindow();
        return;
      } catch {
        /* fallback to in-app modal */
      }
    }

    // Web / In-app About Modal
    const existing = document.getElementById('about-modal');
    if (existing) {
      existing.remove();
      return;
    }

    const version = __NEXCODE_VERSION__;
    const edition = isDesktop ? 'Desktop' : 'Web Edition';
    const userAgent = navigator.userAgent;
    const metaText = [
      '© 2026 Hyggshi OS major project center',
      `Platform: ${edition}`,
      `Browser: ${navigator.appName || 'Web'}`,
      `User Agent: ${userAgent}`,
      'Hyggshi OS Engine 2.4.0',
    ].join('\n');

    const modal = document.createElement('div');
    modal.id = 'about-modal';
    modal.className = 'about-modal';
    modal.innerHTML = `
      <div class="about-modal-box">
        <div class="about-modal-logo" aria-hidden="true">
          <svg viewBox="0 0 48 48" width="56" height="56"><path fill="currentColor" d="M24 4l18 10.5v19L24 44 6 33.5v-19L24 4z"/></svg>
        </div>
        <h2 class="about-modal-title">NexCode IDE</h2>
        <p class="about-modal-tagline">A world-class code editor at its core, enhanced with integrated tools and AI-ready workflows.</p>
        <p class="about-modal-version">Version <code>${version} (${edition})</code></p>
        <pre class="about-modal-meta">${this.escapeHtml(metaText)}</pre>
        <div class="about-modal-actions">
          <button type="button" class="about-modal-btn" id="btn-about-copy">Copy</button>
          <button type="button" class="about-modal-btn primary" id="btn-about-ok">OK</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    document.getElementById('btn-about-ok')?.addEventListener('click', closeModal);
    document.getElementById('btn-about-copy')?.addEventListener('click', () => {
      const fullInfo = `NexCode IDE\nVersion: ${version} (${edition})\n${metaText}`;
      void navigator.clipboard.writeText(fullInfo).then(() => {
        const btn = document.getElementById('btn-about-copy');
        if (btn) {
          btn.textContent = 'Copied!';
          setTimeout(() => {
            if (btn) btn.textContent = 'Copy';
          }, 1500);
        }
      });
    });

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeModal();
        window.removeEventListener('keydown', onKeyDown);
      }
    };
    window.addEventListener('keydown', onKeyDown);
  }

  private async switchToFile(path: string): Promise<void> {
    if (path.startsWith('__nexcode_extension__/')) {
      this.showExtensionDetailsTab(path);
      return;
    }
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    const splitRoot = document.getElementById('editor-split-root');
    if (splitRoot) splitRoot.style.display = '';
    if (path.startsWith('__nexcode_browser__:')) {
      this.openUrlInBrowser(path.slice('__nexcode_browser__:'.length));
      return;
    }

    if (this.releaseNotes.isReleaseNotesPath(path)) {
      await this.openReleaseNotes();
      return;
    }

    if (path === WELCOME_TAB_PATH) {
      this.welcome.show();
      this.editor.hide();
      this.untitledHint.hide();
      this.binaryView.hide();
      this.editorBanner.hide();
      this.mdPreview.hide();
      this.notebookViewer.hide();
      this.releaseNotes.hide();
      this.browserView.hide();
      this.statusBar.setFile('Welcome');
      this.statusBar.setInternalPage('Welcome');
      this.updateBreadcrumbs(null);
      this.updateRunButtonForActiveTab();
      return;
    }

    if (this.binaryMeta.has(path) && !this.forceTextOpen.has(path)) {
      this.showBinaryTab(path);
      this.statusBar.setFile(path);
      this.browserView.hide();
      return;
    }

    let content = this.editor.getContent(path);
    if (!content && !this.isVirtualUntitledPath(path)) {
      if (this.forceTextOpen.has(path)) {
        content = await window.electronAPI.readFile(path);
      } else {
        const result = await window.electronAPI.readFileForEditor(path);
        if (result.isBinary) {
          this.binaryMeta.set(path, result);
          this.showBinaryTab(path);
          this.statusBar.setFile(path);
          return;
        }
        content = result.content ?? '';
      }
    }
    await this.showTextTab(path, content);
    await this.updateFileSnapshot(path);
  }

  private onEditorChange(path: string): void {
    const content = this.editor.getContent(path);
    const isVirtualEmpty = this.isVirtualUntitledPath(path) && content.length === 0;
    if (isVirtualEmpty) {
      this.dirtyFiles.delete(path);
      this.tabs.setDirty(path, false);
      this.sessionManager.removeDraft(path);
      this.syncSessionState();
      if (path === this.tabs.getActivePath()) this.updateUntitledHint(path);
      return;
    }

    this.dirtyFiles.add(path);
    this.tabs.setDirty(path, true);
    if (content.length > 0 && path === this.tabs.getActivePath()) {
      this.untitledHint.hide();
    }
    const original = this.originalContent.get(path);
    const tab = this.tabs.getTabs().find((t) => t.path === path);
    const name = tab?.name || path.split(/[/\\]/).pop() || 'untitled';
    const isUntitled = this.isUntitledFilePath(path);
    this.sessionManager.saveDraft(path, name, content, original, isUntitled);
    this.syncSessionState();
    void this.refreshOutline();
  }

  private onAutoSave(path: string, _value: string): void {
    if (this.isVirtualUntitledPath(path)) return;
    if (this.binaryMeta.has(path) && !this.forceTextOpen.has(path)) return;
    if (this.settings.autoSave && !this.autoSaveSuspended) void this.saveFile(path, false);
  }

  private async saveActiveFile(): Promise<void> {
    const path = this.tabs.getActivePath();
    if (!path || this.releaseNotes.isReleaseNotesPath(path) || path === WELCOME_TAB_PATH) return;
    if (this.binaryMeta.has(path) && !this.forceTextOpen.has(path)) return;
    if (this.isVirtualUntitledPath(path)) {
      await this.saveActiveFileAs(path);
      return;
    }
    await this.saveFile(path, true);
  }

  /**
   * Save the active file under a new path (Save As… / Ctrl+Shift+S).
   * - Always prompts for a destination via the native save dialog.
   * - Writes content to the chosen path, then re-binds the active tab/model
   *   to the new path (the old path's tab and dirty state is dropped).
   * - If the old tab was a legacy untitled stub on disk, it is cleaned up.
   */
  private async saveActiveFileAs(explicitPath?: string): Promise<boolean> {
    const oldPath = explicitPath ?? this.tabs.getActivePath();
    if (!oldPath || this.releaseNotes.isReleaseNotesPath(oldPath) || oldPath === WELCOME_TAB_PATH) return false;
    if (this.binaryMeta.has(oldPath) && !this.forceTextOpen.has(oldPath)) return false;

    // Suggest a sensible default file name based on the current path.
    const defaultName = this.isVirtualUntitledPath(oldPath)
      ? `${oldPath.slice('untitled:'.length)}.txt`
      : oldPath.split(/[/\\]/).pop() ?? 'untitled.txt';
    const newPath = await window.electronAPI.saveFile(defaultName);
    if (!newPath || newPath === oldPath) return false;

    const content = this.editor.getContent(oldPath);
    console.trace('[WRITE FILE - saveActiveFileAs]', newPath);
    await window.electronAPI.writeFile(newPath, content);
    await window.electronAPI.pushRecentFile(newPath);

    // Rebind the existing Monaco model to the new path (preserves undo history
    // and the user's cursor position) by closing the old tab and re-opening at
    // the new path with the just-written content. This is simpler and more
    // robust than mutating model URIs in place.
    const wasActiveTab = this.tabs.getActivePath() === oldPath;
    this.dirtyFiles.delete(oldPath);
    this.originalContent.delete(oldPath);
    this.fileSnapshots.delete(oldPath);
    this.sessionManager.removeDraft(oldPath);
    this.sessionManager.removeDraft(newPath);
    await this.tabs.closeTab(oldPath);
    this.editor.disposeFile(oldPath);
    this.syncSessionState();

    await this.openFile(newPath);
    if (wasActiveTab) this.tabs.setActive(newPath);

    // Clean up any legacy stub file left behind on disk by older versions.
    if (!this.isVirtualUntitledPath(oldPath) && oldPath !== newPath && /untitled-\d+\.txt$/.test(basename(oldPath))) {
      try { await window.electronAPI.unlink(oldPath); } catch { /* ignore */ }
    }

    this.dirtyFiles.delete(newPath);
    this.tabs.setDirty(newPath, false);
    this.originalContent.set(newPath, content);
    await this.updateFileSnapshot(newPath);

    document.getElementById('status-file')!.textContent = `Saved ${newPath.split(/[/\\]/).pop()}`;
    this.explorer.getTimeline().push(newPath, 'Saved');
    void this.explorer.refreshGitDecorations();
    if (this.workspacePath) void this.explorer.refresh();
    this.pluginHost.emit('fileSaved', newPath);
    return true;
  }

  /** Load recent-files list from main process (newest first). */
  private async refreshRecentFiles(): Promise<string[]> {
    try { return await window.electronAPI.getRecentFiles(); } catch { return []; }
  }

  /**
   * Push a path to the recent-files list and update the in-memory cache.
   * Skips the special welcome / release-notes / untitled-stub paths so the
   * menu doesn't fill up with junk entries.
   */
  private async pushRecent(path: string): Promise<void> {
    if (!path) return;
    if (this.releaseNotes.isReleaseNotesPath(path) || path === WELCOME_TAB_PATH) return;
    if (this.isVirtualUntitledPath(path) || /untitled-\d+\.txt$/.test(basename(path))) return;
    try {
      this.recentFilesCache = await window.electronAPI.pushRecentFile(path);
      this.recentFilesCacheAt = Date.now();
    } catch {
      /* non-fatal */
    }
  }

  /** Cache the most recent recent-files snapshot so the menu doesn't refetch every open. */
  private recentFilesCache: string[] = [];
  private recentFilesCacheAt = 0;

  /** Recent files (max 10) with a fallback cache so the File menu can open instantly. */
  private async getRecentFilesCached(force = false): Promise<string[]> {
    const stale = Date.now() - this.recentFilesCacheAt > 5_000;
    if (force || stale || this.recentFilesCacheAt === 0) {
      this.recentFilesCache = await this.refreshRecentFiles();
      this.recentFilesCacheAt = Date.now();
    }
    return this.recentFilesCache;
  }

  /**
   * Build the File menu items. Mirrors VS Code's menu layout so the three
   * high-frequency features — Save / Save As / Auto Save / Open Recent —
   * sit exactly where users expect them.
   */
  private buildFileMenuItems(): MenuItem[] {
    const recent = this.recentFilesCache;
    const recentSubmenu: MenuItem[] = recent.length === 0
      ? [{ label: '(No recent files)', disabled: true }]
      : [
        ...recent.map((filePath) => ({
          label: this.shortenRecentLabel(filePath),
          action: () => void this.openRecentFile(filePath),
        })),
        { separator: true },
        { label: 'Clear Recent', action: () => void this.clearRecentFiles() },
      ];

    const items: MenuItem[] = [
      { label: 'New Text File', shortcut: 'Ctrl+N', action: () => void this.newUntitledFile() },
      { label: 'New File…', shortcut: 'Ctrl+Alt+N', action: () => void this.newUntitledFile() },
      {
        label: 'New Window',
        shortcut: 'Ctrl+Shift+N',
        action: () => {
          if (window.electronAPI.newWindow) {
            window.electronAPI.newWindow();
          } else {
            window.open(window.location.href, '_blank');
          }
        },
      },
      { separator: true },
      { label: 'Open File…', shortcut: 'Ctrl+O', action: () => void this.pickFile() },
      { label: 'Open Folder…', shortcut: 'Ctrl+Shift+O', action: () => void this.openFolder() },
      { label: 'Open Recent', submenu: recentSubmenu },
      { separator: true },
      { label: 'Save', shortcut: 'Ctrl+S', action: () => void this.saveActiveFile() },
      { label: 'Save As…', shortcut: 'Ctrl+Shift+S', action: () => void this.saveActiveFileAs() },
      {
        label: 'Save All',
        disabled: this.dirtyFiles.size === 0,
        action: () => {
          void (async () => {
            for (const filePath of [...this.dirtyFiles]) {
              await this.saveFile(filePath, false);
            }
          })();
        },
      },
      { separator: true },
      {
        label: 'Auto Save',
        checked: this.settings.autoSave,
        action: () => void this.toggleAutoSave(),
      },
      {
        label: 'Preferences',
        submenu: [
          {
            label: 'Settings',
            shortcut: 'Ctrl+,',
            action: () => void this.openSettingsTab(),
          },
          {
            label: 'Open User Settings (JSON)',
            action: () => {
              void (async () => {
                if (window.electronAPI.ensureSettingsJson) {
                  const target = await window.electronAPI.ensureSettingsJson('user', this.workspacePath);
                  await this.openFile(target);
                }
              })();
            },
          },
          {
            label: 'Open Workspace Settings (JSON)',
            disabled: !this.workspacePath,
            action: () => {
              void (async () => {
                if (this.workspacePath && window.electronAPI.ensureSettingsJson) {
                  const target = await window.electronAPI.ensureSettingsJson('workspace', this.workspacePath);
                  await this.openFile(target);
                }
              })();
            },
          },
        ],
      },
    ];

    const isWeb = Boolean((window.electronAPI as any)?.isWeb);
    if (isWeb) {
      items.push(
        { separator: true },
        {
          label: 'Download Active File',
          action: () => {
            const active = this.tabs.getActivePath();
            if (active) void downloadSingleFile(active);
          },
        },
        {
          label: 'Export Workspace as ZIP (.zip)',
          action: () => void exportWorkspaceAsZip(this.workspacePath),
        },
        {
          label: 'Import Workspace from ZIP…',
          action: () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.zip,application/zip';
            input.onchange = async () => {
              if (input.files && input.files[0]) {
                await importZipArchive(input.files[0], this.workspacePath || '/');
                await this.explorer.refresh();
              }
              input.remove();
            };
            input.click();
          },
        },
      );
    }

    items.push(
      { separator: true },
      { label: 'Revert File', disabled: !this.tabs.getActivePath(), action: () => void this.revertActiveFile() },
      {
        label: 'Close Editor',
        shortcut: 'Ctrl+W',
        disabled: !this.tabs.getActivePath(),
        action: () => {
          const active = this.tabs.getActivePath();
          if (active) this.tabs.closeTab(active);
        },
      },
      {
        label: 'Close Folder',
        shortcut: 'Ctrl+K F',
        disabled: !this.workspacePath,
        action: () => {
          this.workspacePath = null;
          this.gitPanel.setWorkspace(null);
          this.settingsPanel.setWorkspacePath(null);
          this.explorer.clearFolder();
          this.statusBar.setBranch(null, false);
          this.updateBreadcrumbs(null);
        },
      },
      {
        label: 'Close Window',
        shortcut: 'Alt+F4',
        action: () => window.electronAPI.closeWindow(),
      },
      { separator: true },
      {
        label: 'Exit',
        shortcut: 'Ctrl+Q',
        action: () => window.electronAPI.closeWindow(),
      },
    );

    return items;
  }

  /** Flip the Auto Save setting and refresh any open File menu. */
  private async toggleAutoSave(): Promise<void> {
    await this.applySettings({ autoSave: !this.settings.autoSave });
    this.contextMenu.refresh();
  }

  /** Restore the on-disk content of the active file and clear dirty state. */
  private async revertActiveFile(): Promise<void> {
    const path = this.tabs.getActivePath();
    if (!path) return;
    if (this.releaseNotes.isReleaseNotesPath(path) || path === WELCOME_TAB_PATH) return;
    if (this.binaryMeta.has(path) && !this.forceTextOpen.has(path)) return;
    try {
      const content = await window.electronAPI.readFile(path);
      this.editor.updateFileContent(path, content);
      this.dirtyFiles.delete(path);
      this.tabs.setDirty(path, false);
      this.originalContent.set(path, content);
      await this.updateFileSnapshot(path);
      document.getElementById('status-file')!.textContent = `Reverted ${path.split(/[/\\]/).pop()}`;
    } catch (err) {
      console.warn('[REVERT] failed', err);
    }
  }

  /** Format a recent-files entry: "filename.ext  —  /path/to/dir" */
  private shortenRecentLabel(filePath: string): string {
    const filename = filePath.split(/[/\\]/).pop() ?? filePath;
    const dir = filePath.substring(0, filePath.length - filename.length).replace(/[/\\]+$/, '');
    const shortDir = dir.length > 40 ? `…${dir.slice(-37)}` : dir;
    return shortDir ? `${filename}  \u2014  ${shortDir}` : filename;
  }

  private async openRecentFile(filePath: string): Promise<void> {
    // Best-effort existence check so we can remove stale entries from the list.
    const exists = await window.electronAPI.exists(filePath);
    if (!exists) {
      const updated = await window.electronAPI.removeRecentFile(filePath);
      this.recentFilesCache = updated;
      this.recentFilesCacheAt = Date.now();
      document.getElementById('status-file')!.textContent = `Removed missing file: ${filePath.split(/[/\\]/).pop()}`;
      return;
    }
    await this.openFile(filePath);
    this.recentFilesCache = await this.refreshRecentFiles();
    this.recentFilesCacheAt = Date.now();
  }

  private async clearRecentFiles(): Promise<void> {
    this.recentFilesCache = await window.electronAPI.clearRecentFiles();
    this.recentFilesCacheAt = Date.now();
  }

  private async saveFile(path: string, showFeedback: boolean): Promise<void> {
    // Respect autoSave suspension — don't save if user has been asked about unsaved changes
    if (this.autoSaveSuspended) return;
    if (this.isVirtualUntitledPath(path)) {
      if (showFeedback) await this.saveActiveFileAs(path);
      return;
    }
    if (!this.dirtyFiles.has(path)) return;
    const content = this.editor.getContent(path);
    console.trace('[WRITE FILE - saveFile]', path);
    await window.electronAPI.writeFile(path, content);
    // Bump MRU so the file moves to the top of Open Recent after a manual save
    // (auto-saves still count — if you're editing it, it's recent).
    void this.pushRecent(path);
    await this.updateFileSnapshot(path);
    // Update original content baseline ONLY on manual saves (showFeedback=true)
    // so "Don't Save" after auto-save restores to the pre-edit state.
    if (showFeedback) {
      this.originalContent.set(path, content);
    }
    this.dirtyFiles.delete(path);
    this.tabs.setDirty(path, false);
    this.sessionManager.removeDraft(path);
    this.syncSessionState();
    if (showFeedback) {
      document.getElementById('status-file')!.textContent = `Saved ${path.split(/[/\\]/).pop()}`;
    }
    this.explorer.getTimeline().push(path, 'Saved');
    void this.explorer.refreshGitDecorations();
    this.pluginHost.emit('fileSaved', path);
    // Debounced git status refresh so Source Control updates after every save.
    if (this.gitRefreshDebounce !== null) window.clearTimeout(this.gitRefreshDebounce);
    this.gitRefreshDebounce = window.setTimeout(() => {
      void this.gitPanel.refresh().then((s) => this.statusBar.setBranch(s?.branch ?? null, s?.isRepo));
    }, 500);
    console.log('[SAVE FILE]', path);

    if (this.autoSaveSuspended) {
      console.log('[BLOCKED] autoSaveSuspended');
      return;
    }
  }

  private onTabClose(path: string): void {
    this.binaryMeta.delete(path);
    this.forceTextOpen.delete(path);
    this.fileSnapshots.delete(path);
    this.dirtyFiles.delete(path);
    this.dismissedUntitledHints.delete(path);
    if (this.isVirtualUntitledPath(path)) {
      this.originalContent.delete(path);
      this.editor.disposeFile(path);
    }
    this.sessionManager.removeDraft(path);
    this.syncSessionState();
    if (!this.tabs.hasTabs()) {
      this.editor.hide();
      this.untitledHint.hide();
      this.binaryView.hide();
      this.editorBanner.hide();
      this.diffEditor.hide();
      this.diffEditorActive = false;
      this.welcome.show();
    }
    this.updateViewState();
  }

  private startFileChangeWatcher(): void {
    if (this.fileWatchTimer !== null) return;
    this.fileWatchTimer = window.setInterval(() => {
      void this.pollOpenFileChanges();
    }, 1200);
    // Also periodically refresh git status so Source Control stays up to date
    // even when files change outside the editor (e.g. git operations in terminal).
    if (this.gitRefreshTimer === null) {
      this.gitRefreshTimer = window.setInterval(() => {
        void this.gitPanel.refresh().then((s) => this.statusBar.setBranch(s?.branch ?? null, s?.isRepo));
      }, 10000);
    }
  }

  private async pollOpenFileChanges(): Promise<void> {
    if (this.checkingFileChanges) return;
    this.checkingFileChanges = true;
    try {
      for (const tab of this.tabs.getTabs()) {
        await this.checkOpenFileChange(tab.path);
      }
    } finally {
      this.checkingFileChanges = false;
    }
  }

  private async checkOpenFileChange(path: string): Promise<void> {
    if (this.releaseNotes.isReleaseNotesPath(path)) return;
    // Don't reload files while the diff editor is actively reviewing AI changes
    if (this.diffEditorActive) return;
    const previous = this.fileSnapshots.get(path);
    if (!previous) {
      await this.updateFileSnapshot(path);
      return;
    }

    const stat = await this.safeStat(path);
    if (!stat || stat.isDirectory) return;
    if (stat.size === previous.size && stat.mtimeMs === previous.mtimeMs) return;

    if (this.dirtyFiles.has(path)) {
      document.getElementById('status-file')!.textContent = `${path.split(/[/\\]/).pop()} changed on disk`;
      this.fileSnapshots.set(path, { size: stat.size, mtimeMs: stat.mtimeMs });
      return;
    }

    await this.reloadOpenFileFromDisk(path, stat);
  }

  private async reloadOpenFileFromDisk(path: string, stat?: FileStatResult): Promise<void> {
    try {
      if (this.forceTextOpen.has(path)) {
        const content = await window.electronAPI.readFile(path);
        this.editor.updateFileContent(path, content);
        this.tabs.setDirty(path, false);
      } else {
        const result = await window.electronAPI.readFileForEditor(path);
        if (result.isBinary) {
          this.binaryMeta.set(path, result);
          if (this.tabs.getActivePath() === path) this.showBinaryTab(path);
        } else {
          this.binaryMeta.delete(path);
          this.editor.updateFileContent(path, result.content ?? '');
          this.tabs.setDirty(path, false);
          if (this.tabs.getActivePath() === path) {
            this.editor.show();
            this.binaryView.hide();
            void this.refreshOutline();
          }
        }
      }

      this.dirtyFiles.delete(path);
      const latest = stat ?? (await this.safeStat(path));
      if (latest && !latest.isDirectory) {
        this.fileSnapshots.set(path, { size: latest.size, mtimeMs: latest.mtimeMs });
      }
      document.getElementById('status-file')!.textContent = `Updated ${path.split(/[/\\]/).pop()} from disk`;
      this.explorer.getTimeline().push(path, 'Updated');
    } catch {
      // Monaco can throw "Canceled: Canceled" if updateFileContent conflicts
      // with an in-progress view state restore or suggestion widget operation.
      // This is non-fatal — the editor will pick up the file content on the
      // next poll cycle or when the user focuses the tab.
    }
  }

  private async updateFileSnapshot(path: string): Promise<void> {
    if (this.releaseNotes.isReleaseNotesPath(path) || this.isVirtualUntitledPath(path)) return;
    const stat = await this.safeStat(path);
    if (!stat || stat.isDirectory) return;
    this.fileSnapshots.set(path, { size: stat.size, mtimeMs: stat.mtimeMs });
  }

  private async safeStat(path: string): Promise<FileStatResult | null> {
    try {
      return await window.electronAPI.stat(path);
    } catch {
      return null;
    }
  }

  /**
   * Update the back/forward navigation buttons based on history state.
   */
  private updateNavButtons(): void {
    const backBtn = document.getElementById('titlebar-nav-back') as HTMLButtonElement | null;
    const forwardBtn = document.getElementById('titlebar-nav-forward') as HTMLButtonElement | null;
    if (backBtn) {
      backBtn.classList.toggle('disabled', !this.tabBrowser.canGoBack);
      backBtn.title = this.tabBrowser.canGoBack ? 'Back' : 'No history';
    }
    if (forwardBtn) {
      forwardBtn.classList.toggle('disabled', !this.tabBrowser.canGoForward);
      forwardBtn.title = this.tabBrowser.canGoForward ? 'Forward' : 'No history';
    }
  }

  private updateViewState(): void {
    this.hideInactiveGitDiff();
    if (this.tabs.hasTabs()) {
      const active = this.tabs.getActivePath();
      const isMarkdown = active ? /\.md$/i.test(active) : false;
      const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
      if (previewBtn) previewBtn.style.display = isMarkdown ? '' : 'none';

      if (active === WELCOME_TAB_PATH) {
        this.welcome.show();
        this.editor.hide();
        this.untitledHint.hide();
        this.binaryView.hide();
        this.editorBanner.hide();
        this.mdPreview.hide();
        this.notebookViewer.hide();
        this.releaseNotes.hide();
        this.browserView.hide();
        this.statusBar.setFile('Welcome');
        this.statusBar.setInternalPage('Welcome');
        this.updateRunButtonForActiveTab();
      } else if (active?.startsWith('__nexcode_extension__/')) {
        this.untitledHint.hide();
        this.showExtensionDetailsTab(active);
      } else if (active?.startsWith('__nexcode_browser__:')) {
        this.openUrlInBrowser(active.slice('__nexcode_browser__:'.length));
      } else {
        this.welcome.hide();

        if (active && this.binaryMeta.has(active) && !this.forceTextOpen.has(active)) {
          this.untitledHint.hide();
          this.showBinaryTab(active);
          this.mdPreview.hide();
          this.notebookViewer.hide();
          this.browserView.hide();
        } else if (this.releaseNotes.isReleaseNotesPath(active)) {
          this.untitledHint.hide();
          this.editor.hide();
          this.binaryView.hide();
          this.editorBanner.hide();
          this.mdPreview.hide();
          this.notebookViewer.hide();
          this.browserView.hide();
          void this.releaseNotes.show();
        } else {
          this.releaseNotes.hide();
          this.binaryView.hide();
          this.browserView.hide();
          this.editor.show();
          this.updateRunButtonForActiveTab();
          if (!isMarkdown) {
            this.mdPreview.hide();
          }
          const isNotebook = active ? /\.ipynb$/i.test(active) : false;
          if (!isNotebook || this.notebookRawFiles.has(active!)) {
            this.notebookViewer.hide();
          } else {
            const nbContent = this.editor.getContent(active!) ?? '';
            const nbName = active!.split(/[\/\\]/).pop() ?? active!;
            this.notebookViewer.show(nbContent, nbName);
          }
          this.updateUntitledHint(active ?? null);
          this.updateBreadcrumbs(active ?? null);
        }
      }
    } else {
      document.getElementById('extension-detail-view')?.classList.add('hidden');
      const splitRoot = document.getElementById('editor-split-root');
      if (splitRoot) splitRoot.style.display = '';
      this.welcome.show();
      this.editor.hide();
      this.untitledHint.hide();
      this.binaryView.hide();
      this.releaseNotes.hide();
      this.mdPreview.hide();
      this.notebookViewer.hide();
      this.browserView.hide();
      this.statusBar.setNoActiveFile();
      this.updateBreadcrumbs(null);
      const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
      if (previewBtn) previewBtn.style.display = 'none';
      this.updateRunButtonForActiveTab();
    }
    requestAnimationFrame(() => {
      this.editor.layout();
      void this.refreshOutline();
    });
  }
}

void new NexusApp().init();

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const message =
    typeof reason === 'string'
      ? reason
      : reason instanceof Error
        ? reason.message
        : typeof reason?.message === 'string'
          ? reason.message
          : '';

  // Monaco and related disposables can reject with known internal errors during
  // normal editor churn (tab switches, splits, IntelliSense cancellation).
  // These are expected and must not surface as fatal crashes.
  if (
    message === 'Canceled' ||
    message === 'Canceled: Canceled' ||
    message.includes('InstantiationService has been disposed') ||
    message.includes('Object is disposed') ||
    message.includes('editor has been disposed')
  ) {
    event.preventDefault();
  }
});

// Suppress synchronous Monaco-internal errors thrown when a context menu or
// hover widget fires on an editor that was just torn down (e.g. split view closed).
window.addEventListener('error', (event) => {
  const msg = event.message ?? '';
  if (
    msg.includes('InstantiationService has been disposed') ||
    msg.includes('Object is disposed') ||
    msg.includes('editor has been disposed')
  ) {
    event.preventDefault();
  }
});
