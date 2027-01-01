/**
 * Central IPC handler registration — keeps main process logic modular.
 */
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'fs/promises';
import { replaceInWorkspace, searchWorkspace } from '../search/searchService';
import type { SearchOptions } from '../../shared/types';
import { execFile } from 'node:child_process';
import https from 'https';
import os from 'os';
import path from 'path';
import type { Stats } from 'node:fs';
import {
  COMPATIBLE_AI_PROVIDER_DEFAULTS,
  COMPATIBLE_AI_PROVIDER_LABELS,
  isCompatibleAiProvider,
  type AppSettings,
  type FileEntry,
  type ReadFileForEditorResult,
} from '../../shared/types';
import type { CompatibleAiProvider } from '../../shared/types';
import type { UpdateChannel } from '../../shared/types';
import { TerminalManager } from '../terminal/TerminalManager';
import {
  ensureSettingsJson,
  getSettings,
  loadWorkspaceSettings,
  saveWorkspaceSettings,
  setSettings,
} from '../settings/store';
import {
  getExtension,
  getMediaKind,
  isBinaryBuffer,
  isKnownBinaryExtension,
} from '../utils/fileKind';
import {
  getGitStatus,
  gitExec,
  gitStage,
  gitUnstage,
  gitDiscard,
  gitCommit,
  gitLog,
  gitDiff,
  gitFileAtHead,
  gitPull,
  gitPush,
  gitFetch,
} from '../git/gitService';
import {
  getMarketplaceExtensionDetails,
  searchMarketplaceExtensions,
} from '../extensions/marketplaceService';
import { downloadMarketplaceExtension } from '../extensions/downloadMarketplaceExtension';
import { extensionHostManager } from '../extensions/extensionHostManager';
import { uninstallExtensionFile } from '../extensions/uninstallExtension';
import { clearRecentFiles, getRecentFiles, pushRecentFile, removeRecentFile } from '../recentFiles';
import { closeAboutWindow, getAboutWindow, showAboutWindow } from '../about/aboutWindow';
import { closeEasterEggWindow, getEasterEggWindow, showEasterEggWindow } from '../easterEgg/easterEggWindow';
import { loadCustomEasterEggConfig } from '../easterEgg/customEasterEgg';
import { chatWithGemini, listGeminiModels } from '../ai/geminiService';
import { chatWithOpenRouter, listOpenRouterModels } from '../ai/openRouterService';
import { chatWithClaude, listClaudeModels } from '../ai/claudeService';
import {
  chatWithLocal,
  chatWithOpenAiCompatible,
  listLocalModels,
  listOpenAiCompatibleModels,
} from '../ai/localService';
import { openMcpSession } from '../ai/mcpService';
import { buildAiSearchConfig } from '../ai/agentTools';
import { runCommandCapture, validateWrittenFile } from '../ai/agentWorkflow';
import type { AiStreamCallbacks } from '../ai/streaming';
import {
  clearConversations,
  deleteConversation,
  listConversations,
  loadConversation,
  saveConversation,
} from '../chat/conversationStore';
import type {
  AboutInfo,
  AiChatMessage,
  AiChatResult,
  AiEditorContext,
  ChatConversation,
} from '../../shared/types';
import type { GitHubRelease, ReleaseNotesInfo } from '../../shared/types';
import { UpdateService } from '../update/UpdateService';
import { setupHoscIpcHandlers } from './hoscHandler';
import { createTrustedIpc, isTrustedIpcEvent } from './trustedIpc';
import { getInstallType } from '../about/installType';

const terminals = new TerminalManager();
let currentWorkspacePath: string | null = null;
const RELEASE_NOTES_URL = 'https://api.github.com/repos/Hyggshi-OS-project-center/NexCode/releases';
const GITHUB_USER_AGENT = 'NexCode-IDE';

export function shutdownTerminals(): void {
  terminals.killAll();
}

async function readDirShallow(dirPath: string, showHidden = false): Promise<FileEntry[]> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const result: FileEntry[] = [];

    const sorted = entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    for (const entry of sorted) {
      if (!showHidden && entry.name.startsWith('.') && entry.name !== '.env') continue;
      const fullPath = path.posix.join(dirPath.replace(/\\/g, '/'), entry.name);
      result.push({
        name: entry.name,
        path: fullPath,
        isDirectory: entry.isDirectory(),
      });
    }
    return result;
  } catch (error: unknown) {
    throw wrapFsError(error, dirPath, 'read folder');
  }
}

function wrapFsError(error: unknown, filePath: string, operation: string): Error {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EACCES' || code === 'EPERM') {
    return new Error(`Permission denied: cannot ${operation} "${filePath}". Try running NexCode IDE as administrator or choose a location with proper access rights.`);
  }
  if (code === 'ENOENT') {
    return new Error(`File or folder not found: "${filePath}". It may have been moved or deleted.`);
  }
  if (code === 'EISDIR') {
    return new Error(`Expected a file but found a directory: "${filePath}".`);
  }
  if (code === 'EISDIR' || code === 'ENOTDIR') {
    return new Error(`Path component is not a directory: "${filePath}".`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * In-flight streaming runs, keyed by the renderer-supplied request id, so a
 * "Stop" click can abort the HTTP request instead of leaving it running and
 * throwing the answer away.
 */
const activeAiRuns = new Map<string, AbortController>();

/** Routes a chat request to the provider configured in settings. */
async function dispatchAiChat(
  messages: AiChatMessage[],
  workspacePath: string | null,
  editorContext: AiEditorContext | null,
  callbacks: AiStreamCallbacks = {},
): Promise<AiChatResult> {
  const settings = getSettings();
  const aiSearchConfig = buildAiSearchConfig(settings);
  const runtimeOptions = { settings, thinkingLevel: settings.thinkingLevel ?? ('medium' as const) };
  const mcpSession = await openMcpSession(settings.mcpServersJson);

  try {

  if (settings.aiProvider === 'openrouter') {
    return await chatWithOpenRouter(
      settings.openRouterApiKey,
      settings.openRouterModel,
      messages,
      workspacePath,
      editorContext,
      undefined,
      callbacks,
      mcpSession,
      aiSearchConfig,
      runtimeOptions,
    );
  }
  if (settings.aiProvider === 'local') {
      return await chatWithLocal(
        settings.localAiBaseUrl,
        settings.localAiModel,
        messages,
        workspacePath,
        editorContext,
        callbacks,
        mcpSession,
        { aiSearchConfig, ...runtimeOptions },
      );
  }
  if (settings.aiProvider === 'claude') {
    return await chatWithClaude(
      settings.claudeApiKey,
      settings.claudeModel,
      messages,
      workspacePath,
      editorContext,
      callbacks,
      mcpSession,
      aiSearchConfig,
      runtimeOptions,
    );
  }
  if (isCompatibleAiProvider(settings.aiProvider)) {
    const provider = settings.aiProvider;
    const config = {
      ...COMPATIBLE_AI_PROVIDER_DEFAULTS[provider],
      ...settings.compatibleAiProviders?.[provider],
    };
    return await chatWithOpenAiCompatible(
      COMPATIBLE_AI_PROVIDER_LABELS[provider],
      config.apiKey,
      config.baseUrl,
      config.model,
      messages,
      workspacePath,
      editorContext,
      callbacks,
      mcpSession,
      aiSearchConfig,
      runtimeOptions,
    );
  }
  return await chatWithGemini(
    settings.geminiApiKey,
    settings.geminiModel,
    messages,
    workspacePath,
    editorContext,
    callbacks,
    mcpSession,
    aiSearchConfig,
    runtimeOptions,
  );
  } finally {
    mcpSession?.close();
  }
}

export function registerIpcHandlers(
  getWindow: () => BrowserWindow | null,
  updateService: UpdateService,
  getTrustedWindows: () => Array<BrowserWindow | null> = () => [getWindow(), getAboutWindow(), getEasterEggWindow()],
): void {
  const trustedSenders = (): import('electron').WebContents[] =>
    getTrustedWindows()
      .filter((window): window is BrowserWindow => Boolean(window && !window.isDestroyed()))
      .map((window) => window.webContents);

  const safeIpc = createTrustedIpc(ipcMain, trustedSenders);

  safeIpc.handle('dialog:openFolder', async () => {
    const win = getWindow();
    const result = await dialog.showOpenDialog(win!, {
      properties: ['openDirectory'],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  safeIpc.handle('dialog:openFile', async () => {
    const win = getWindow();
    const result = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  safeIpc.handle('dialog:saveFile', async (_e, defaultPath?: string) => {
    const win = getWindow();
    const result = await dialog.showSaveDialog(win!, { defaultPath });
    return result.canceled ? null : result.filePath ?? null;
  });

  // ── Extensions (global, per-user — same model as VSCode's ~/.vscode/extensions) ──
  safeIpc.handle('dialog:openExtensionFile', async () => {
    const win = getWindow();
    const result = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      filters: [
        { name: 'NexCode Extensions', extensions: ['vsix', 'hsixet', 'hsiext'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  safeIpc.handle('extensions:getExtensionsPath', async () => {
    const dir = path.join(app.getPath('userData'), 'extensions');
    await fs.mkdir(dir, { recursive: true });
    return dir;
  });

  safeIpc.handle('extensions:downloadAndInstall', async (_e, downloadUrl: string, fileName: string) => {
    const dir = path.join(app.getPath('userData'), 'extensions');
    return downloadMarketplaceExtension(downloadUrl, fileName, dir);
  });

  extensionHostManager.setEventListener((eventPayload) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('extHost:event', eventPayload);
    }
  });

  safeIpc.handle(
    'extHost:activate',
    async (_e, vsixPath: string, extensionId: string, workspacePath?: string | null) => {
      const dir = path.join(app.getPath('userData'), 'extensions');
      return extensionHostManager.activateExtension(vsixPath, extensionId, dir, workspacePath);
    },
  );

  safeIpc.handle('extHost:deactivate', async (_e, extensionId: string) => {
    await extensionHostManager.deactivateExtension(extensionId);
  });

  safeIpc.handle('extHost:executeCommand', async (_e, command: string, args?: unknown[]) => {
    return extensionHostManager.executeCommand(command, args ?? []);
  });

  safeIpc.handle('extHost:resolveWebviewView', async (_e, viewId: string) => {
    return extensionHostManager.resolveWebviewView(viewId);
  });

  safeIpc.handle('extHost:webviewMessage', async (_e, viewId: string, message: unknown) => {
    await extensionHostManager.sendWebviewMessage(viewId, message);
  });

  safeIpc.handle('extHost:status', async () => {
    return extensionHostManager.getStatus();
  });

  safeIpc.handle('extensions:install', async (_e, sourcePath: string) => {
    const dir = path.join(app.getPath('userData'), 'extensions');
    await fs.mkdir(dir, { recursive: true });

    const base = path.basename(sourcePath);
    const ext = path.extname(base);
    const stem = base.slice(0, base.length - ext.length);

    let destPath = path.join(dir, base);
    let suffix = 1;
    // Avoid clobbering an existing extension file with the same name.
    while (
      await fs
        .access(destPath)
        .then(() => true)
        .catch(() => false)
    ) {
      destPath = path.join(dir, `${stem}-${suffix}${ext}`);
      suffix += 1;
    }

    await fs.copyFile(sourcePath, destPath);
    return destPath;
  });

  safeIpc.handle('extensions:uninstall', async (_e, extensionPath: string, workspacePath?: string) => {
    const dir = path.join(app.getPath('userData'), 'extensions');
    try {
      await uninstallExtensionFile(extensionPath, dir, workspacePath);
    } catch (error: unknown) {
      throw wrapFsError(error, extensionPath, 'delete');
    }
  });

  safeIpc.handle(
    'fs:readDir',
    async (_e, dirPath: string, options?: { showHidden?: boolean }) =>
      readDirShallow(dirPath, options?.showHidden ?? false),
  );
  safeIpc.handle('fs:readFile', async (_e, filePath: string) => {
    try {
      return await fs.readFile(path.resolve(filePath), 'utf-8');
    } catch (error: unknown) {
      throw wrapFsError(error, filePath, 'read');
    }
  });
  safeIpc.handle('fs:readFileForEditor', async (_e, filePath: string): Promise<ReadFileForEditorResult> => {
    const resolvedPath = path.resolve(filePath);
    let stat;
    try {
      stat = await fs.stat(resolvedPath);
    } catch (error: unknown) {
      throw wrapFsError(error, filePath, 'access');
    }
    const ext = getExtension(resolvedPath);
    const mediaKind = getMediaKind(ext);

    if (mediaKind) {
      const buf = await fs.readFile(resolvedPath);
      // Use data URLs so images/videos/audio load from http:// dev server
      // (file:// URLs are blocked by Chromium when page origin is http://)
      const ext = resolvedPath.split('.').pop()?.toLowerCase() ?? '';
      const mimeMap: Record<string, string> = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
        svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
        mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska',
        mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', m4a: 'audio/mp4',
        pdf: 'application/pdf',
      };
      const mime = mimeMap[ext] ?? 'application/octet-stream';
      const base64 = buf.toString('base64');
      return {
        isBinary: true,
        mediaKind,
        size: stat.size,
        mediaUrl: `data:${mime};base64,${base64}`,
        dataBase64: mediaKind === 'pdf' ? base64 : undefined,
      };
    }

    const buf = await fs.readFile(resolvedPath);
    const isBinary = isKnownBinaryExtension(ext) || isBinaryBuffer(buf);

    if (isBinary) {
      return { isBinary: true, mediaKind: null, size: stat.size };
    }

    return {
      isBinary: false,
      mediaKind: null,
      size: stat.size,
      content: buf.toString('utf-8'),
    };
  });
  safeIpc.handle('fs:writeFile', async (_e, filePath: string, content: string) => {
    try {
      const resolvedPath = path.resolve(filePath);
      await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
      await fs.writeFile(resolvedPath, content, 'utf-8');
    } catch (error: unknown) {
      throw wrapFsError(error, filePath, 'write');
    }
  });
  safeIpc.handle('fs:exists', async (_e, filePath: string) => {
    try {
      await fs.access(path.resolve(filePath));
      return true;
    } catch {
      return false;
    }
  });
  safeIpc.handle('fs:stat', async (_e, filePath: string) => {
    try {
      const resolvedPath = path.resolve(filePath);
      const stat = await fs.stat(resolvedPath);
      return { isDirectory: stat.isDirectory(), size: stat.size, mtimeMs: stat.mtimeMs };
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw wrapFsError(error, filePath, 'stat');
    }
  });
  safeIpc.handle('fs:mkdir', async (_e, dirPath: string) => {
    try {
      const resolvedPath = dirPath.startsWith('/') ? path.resolve(dirPath) : path.resolve(`/${dirPath}`);
      await fs.mkdir(resolvedPath, { recursive: true });
    } catch (error: unknown) {
      throw wrapFsError(error, dirPath, 'create directory');
    }
  });
  safeIpc.handle('fs:unlink', async (_e, targetPath: string) => {
    try {
      const resolvedPath = path.resolve(targetPath);
      const stat = await fs.stat(resolvedPath);
      if (stat.isDirectory()) {
        await fs.rm(resolvedPath, { recursive: true, force: true });
      } else {
        await fs.unlink(resolvedPath);
      }
    } catch (error: unknown) {
      throw wrapFsError(error, targetPath, 'delete');
    }
  });
  safeIpc.handle('fs:rename', async (_e, oldPath: string, newPath: string) => {
    try {
      await fs.rename(path.resolve(oldPath), path.resolve(newPath));
    } catch (error: unknown) {
      throw wrapFsError(error, oldPath, 'rename');
    }
  });

  safeIpc.handle('settings:get', () => getSettings());
  safeIpc.handle('settings:set', (_e, partial: Partial<AppSettings>) => setSettings(partial));
  safeIpc.handle('settings:ensure-json', (_e, scope: 'user' | 'workspace', workspacePath?: string | null) =>
    ensureSettingsJson(scope, workspacePath ?? currentWorkspacePath),
  );
  safeIpc.handle('settings:get-workspace', (_e, workspacePath?: string | null) => {
    const target = workspacePath ?? currentWorkspacePath;
    return target ? loadWorkspaceSettings(target) : {};
  });
  safeIpc.handle('settings:set-workspace', (_e, partial: Partial<AppSettings>, workspacePath?: string | null) => {
    const target = workspacePath ?? currentWorkspacePath;
    if (!target) throw new Error('No workspace folder is open.');
    return saveWorkspaceSettings(target, partial);
  });

  safeIpc.on('window:opacity', (e, value: number) => {
    BrowserWindow.fromWebContents(e.sender)?.setOpacity(Math.min(1, Math.max(0.6, Number(value) || 1)));
  });
  safeIpc.on('window:minimize', (e) => {
    (BrowserWindow.fromWebContents(e.sender) ?? getWindow())?.minimize();
  });
  safeIpc.on('window:maximize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? getWindow();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  safeIpc.on('window:close', (e) => {
    (BrowserWindow.fromWebContents(e.sender) ?? getWindow())?.close();
  });
  safeIpc.handle('window:isMaximized', (e) => {
    return (BrowserWindow.fromWebContents(e.sender) ?? getWindow())?.isMaximized() ?? false;
  });
  let currentEditorContext: import('../../shared/types').AiEditorContext | null = null;
  safeIpc.handle('ai:get-editor-context', async () => currentEditorContext);
  safeIpc.on('ai:set-editor-context', (_e, ctx: import('../../shared/types').AiEditorContext | null) => {
    currentEditorContext = ctx;
  });
  safeIpc.handle('ai:get-workspace-path', async () => currentWorkspacePath);
  safeIpc.handle('ai:set-workspace-path', async (_e, workspacePath?: string | null) => {
    currentWorkspacePath = workspacePath ? path.resolve(workspacePath) : null;
  });
  safeIpc.on('window:showAbout', () => showAboutWindow(getWindow()));
  safeIpc.on('window:showEasterEgg', () => showEasterEggWindow(getWindow()));
  safeIpc.on('window:closeEasterEgg', () => closeEasterEggWindow());
  safeIpc.handle('easterEgg:getCustomConfig', async () => loadCustomEasterEggConfig(currentWorkspacePath));
  safeIpc.handle('shell:openExternal', async (_e, url: string) => {
    try {
      if (!url || typeof url !== 'string') return;
      const parsed = new URL(url);
      if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
        console.warn(`[shell:openExternal] Blocked unsupported protocol: ${parsed.protocol} for URL: ${url}`);
        return;
      }
      await shell.openExternal(parsed.href);
    } catch (err) {
      console.warn(`[shell:openExternal] Failed to open URL: ${url}`, err);
    }
  });
  safeIpc.handle('shell:openPath', async (_e, filePath: string) => {
    await shell.openPath(filePath);
  });
  safeIpc.handle('releaseNotes:getLatest', async (): Promise<ReleaseNotesInfo> => {
    const currentVersion = app.getVersion();
    const isInsider = currentVersion.toLowerCase().includes('insider');
    const isDev = !app.isPackaged || currentVersion.toLowerCase().includes('dev');

    try {
      const releases = await fetchJson<GitHubRelease[]>(RELEASE_NOTES_URL);
      if (Array.isArray(releases) && releases.length > 0) {
        const cleanCurrent = currentVersion.trim().replace(/^v/i, '').toLowerCase();

        // 1. Try matching the exact version
        let release = releases.find((r) => r.tag_name?.trim().replace(/^v/i, '').toLowerCase() === cleanCurrent);

        // 2. If no exact match and running Insider/Dev, find the latest release (including pre-releases)
        if (!release && (isInsider || isDev)) {
          release = releases.find((r) => !r.draft);
        }

        // 3. Fallback to latest non-draft release
        if (!release) {
          release = releases.find((r) => !r.draft && !r.prerelease) ?? releases[0];
        }

        if (release) {
          const isPrerelease = Boolean(release.prerelease || isInsider || isDev);
          const channelTag = isDev ? 'Dev Channel' : isInsider ? 'Insider Channel' : 'Pre-release';
          const badgePrefix = isPrerelease ? `> [!NOTE]\n> **${channelTag} — Pre-release Build (v${release.tag_name.replace(/^v/i, '')})**\n\n` : '';

          return {
            version: release.tag_name.trim().replace(/^v/i, ''),
            title: release.name || `NexCode IDE ${release.tag_name}`,
            body: `${badgePrefix}${release.body?.trim() || 'No release notes were published for this version.'}`,
            url: release.html_url ?? null,
          };
        }
      }
      throw new Error('No valid release found from GitHub API.');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.warn('Failed to fetch release notes from GitHub:', errorMessage);

      // Return rich local release notes for Insider/Dev/Current build
      const channelLabel = isDev ? 'Dev Channel' : isInsider ? 'Insider' : 'Release';
      return {
        version: currentVersion,
        title: `NexCode IDE v${currentVersion} (${channelLabel})`,
        body: [
          `# NexCode IDE v${currentVersion}`,
          '',
          `> [!NOTE]`,
          `> **${channelLabel} Build** — Pre-release build for testing and evaluation.`,
          '',
          '## 🛡️ Highlights & Key Improvements',
          '',
          '- **🛡️ Workspace Trust**: Added standard security prompt when opening project folders (VS Code Standard).',
          '- **🌿 Source Control (Git Panel)**: Rebuilt complete Git Panel with Staged/Unstaged changes, inline diff review, AI commit message generator, and visual commit graph.',
          '- **🎨 Official System Icons**: Standardized Activity Bar, Window controls, and Explorer toolbar with authentic Codicon and Seti SVG icons.',
          '- **💻 Modern Terminal**: Draggable resizer, multi-session tabs, default shell selector dropdown (Bash / CMD / PowerShell).',
          '- **⚡ Performance & Fixes**: Optimized bundle size, improved text input reliability, and refined dark UI theme.',
          '',
          '## 🔗 Full Changelog',
          '',
          '[View GitHub Releases & Changelog](https://github.com/Hyggshi-OS-project-center/NexCode/releases)',
        ].join('\n'),
        url: 'https://github.com/Hyggshi-OS-project-center/NexCode/releases',
      };
    }
  });
  safeIpc.on('about:close', () => closeAboutWindow());
  safeIpc.handle('about:getInfo', async (): Promise<AboutInfo> => {
    let productName = 'NexCode IDE';
    let version = app.getVersion();
    let description = 'A world-class code editor at its core, built for speed and modern workflows.';
    let author = '';
    try {
      const pkgPath = path.join(app.getAppPath(), 'package.json');
      const raw = await fs.readFile(pkgPath, 'utf8');
      const pkg = JSON.parse(raw) as {
        productName?: string;
        name?: string;
        version?: string;
        description?: string;
        author?: string;
      };
      productName = pkg.productName ?? pkg.name ?? productName;
      version = pkg.version ?? version;
      if (pkg.description) description = pkg.description;
      if (typeof pkg.author === 'string') author = pkg.author;
    } catch {
      /* use defaults */
    }

    const insider = !app.isPackaged || app.getVersion().toLowerCase().includes('insider');
    let iconUrl: string | null = null;
    const iconCandidates = app.isPackaged
      ? [
        path.join(process.resourcesPath, insider ? 'insider-icon.ico' : 'icon.ico'),
        path.join(path.dirname(process.execPath), 'resources', insider ? 'insider-icon.ico' : 'icon.ico'),
        // Fallback to regular icon
        path.join(process.resourcesPath, 'icon.ico'),
        path.join(path.dirname(process.execPath), 'resources', 'icon.ico'),
        path.join(process.resourcesPath, 'icon.png'),
      ]
      : [
        // In development, the insider icon lives in src/renderer/public/
        path.join(__dirname, '../../../src/renderer/public/insider-icon.ico'),
        path.join(__dirname, '../../../build/icon.ico'),
        path.join(__dirname, '../../../build/icon.png'),
      ];
    for (const file of iconCandidates) {
      try {
        // data: URL works whether About is served from file:// or the Vite dev server
        // (http:// pages are not allowed to load file:// images).
        const buf = await fs.readFile(file);
        const mime = file.toLowerCase().endsWith('.png') ? 'image/png' : 'image/x-icon';
        iconUrl = `data:${mime};base64,${buf.toString('base64')}`;
        break;
      } catch {
        /* try next */
      }
    }

    return {
      productName,
      version,
      description,
      author,
      electron: process.versions.electron,
      chromium: process.versions.chrome ?? process.versions.chromium,
      node: process.versions.node,
      v8: process.versions.v8,
      os: `${os.type()} ${os.arch()} ${os.release()}`,
      installType: getInstallType(app.isPackaged),
      iconUrl,
    };
  });

  // Update channel handler
  safeIpc.handle('update:setChannel', (_e, channel: UpdateChannel) => {
    updateService.setChannel(channel);
  });

  safeIpc.handle('pdf:open', async () => {
    const win = getWindow();
    const result = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      filters: [{ name: 'PDF Files', extensions: ['pdf'] }],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return false;
    }
    const filePath = result.filePaths[0];
    const pdfWindow = new BrowserWindow({
      width: 1000,
      height: 800,
      title: 'PDF Viewer',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        sandbox: true,
      },
    });
    const viewerPath = path.join(__dirname, '../../node_modules/pdfjs-dist/web/viewer.html');
    const encodedFilePath = encodeURIComponent(filePath);
    pdfWindow.loadFile(viewerPath, { query: { file: encodedFilePath } });
    return true;
  });

  safeIpc.handle('terminal:create', async (_e, options?: import('../../shared/types').TerminalCreateOptions | string) => {
    const win = getWindow();
    if (!win) return -1;
    return terminals.create(win, options);
  });
  safeIpc.on('terminal:write', (_e, id: number, data: string) => terminals.write(id, data));
  safeIpc.on('terminal:resize', (_e, id: number, cols: number, rows: number) => {
    terminals.resize(id, cols, rows);
  });
  safeIpc.on('terminal:kill', (_e, id: number) => terminals.kill(id));
  safeIpc.handle('terminal:listShells', async () => terminals.listAvailableShells());

  safeIpc.handle('git:status', async (_e, cwd: string) => getGitStatus(cwd));
  safeIpc.handle('git:exec', async (_e, cwd: string, args: string[]) => gitExec(cwd, args));
  safeIpc.handle('git:stage', async (_e, cwd: string, filePaths?: string[]) => gitStage(cwd, filePaths));
  safeIpc.handle('git:unstage', async (_e, cwd: string, filePaths?: string[]) => gitUnstage(cwd, filePaths));
  safeIpc.handle('git:discard', async (_e, cwd: string, filePaths: string[]) => gitDiscard(cwd, filePaths));
  safeIpc.handle(
    'git:commit',
    async (_e, cwd: string, message: string, options?: { amend?: boolean; stageAll?: boolean }) =>
      gitCommit(cwd, message, options),
  );
  safeIpc.handle('git:log', async (_e, cwd: string, maxCount?: number) => gitLog(cwd, maxCount));
  safeIpc.handle('git:diff', async (_e, cwd: string, filePath?: string, staged?: boolean) =>
    gitDiff(cwd, filePath, staged),
  );
  safeIpc.handle('git:fileAtHead', async (_e, cwd: string, filePath: string) => gitFileAtHead(cwd, filePath));
  safeIpc.handle('search:workspace', (_e, root: string, query: string, o: SearchOptions) => searchWorkspace(root, query, o));
  safeIpc.handle('search:replace', (_e, root: string, query: string, replacement: string, o: SearchOptions) =>
    replaceInWorkspace(root, query, replacement, o));
  // image as a data URL from HEAD, the index or the working tree
  safeIpc.handle('git:image', async (_e, cwd: string, filePath: string, version: 'head' | 'index' | 'worktree') => {
    const rel = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (rel.split('/').includes('..')) return null;
    const ext = path.extname(rel).slice(1).toLowerCase();
    const type = ext === 'jpg' ? 'jpeg' : ext === 'ico' ? 'x-icon' : ext;
    try {
      const data = version === 'worktree'
        ? await fs.readFile(path.join(cwd, rel))
        : await new Promise<Buffer>((resolve, reject) => {
          execFile('git', ['show', `${version === 'head' ? 'HEAD' : ''}:./${rel}`],
            { cwd, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 },
            (error, stdout) => (error ? reject(error) : resolve(stdout)));
        });
      return `data:image/${type};base64,${data.toString('base64')}`;
    } catch {
      return null; // new or deleted file
    }
  });
  safeIpc.handle('git:pull', async (_e, cwd: string) => gitPull(cwd));
  safeIpc.handle('git:push', async (_e, cwd: string) => gitPush(cwd));
  safeIpc.handle('git:fetch', async (_e, cwd: string) => gitFetch(cwd));

  safeIpc.handle('path:home', () => os.homedir());
  safeIpc.handle('extensions:search', async (_e, query: string, limit?: number) =>
    searchMarketplaceExtensions(query, limit),
  );
  safeIpc.handle(
    'extensions:details',
    async (_e, publisher: string, name: string, version?: string) =>
      getMarketplaceExtensionDetails(publisher, name, version),
  );

  safeIpc.handle(
    'ai:chat',
    async (
      _e,
      messages: AiChatMessage[],
      workspacePath?: string | null,
      editorContext?: AiEditorContext | null,
    ) => dispatchAiChat(messages, workspacePath ?? null, editorContext ?? null),
  );

  /**
   * Streaming chat. Text is pushed to the renderer through `ai:chat-delta`
   * as the model produces it, so the reply renders token by token instead of
   * appearing all at once when the request finishes.
   */
  safeIpc.handle(
    'ai:chat-stream',
    async (
      event,
      requestId: string,
      messages: AiChatMessage[],
      workspacePath?: string | null,
      editorContext?: AiEditorContext | null,
    ): Promise<AiChatResult> => {
      // A repeated id would orphan the previous controller — stop it first.
      activeAiRuns.get(requestId)?.abort();

      const controller = new AbortController();
      activeAiRuns.set(requestId, controller);

      const sender = event.sender;
      const send = (channel: string, payload: unknown) => {
        if (sender.isDestroyed()) return;
        sender.send(channel, payload);
      };

      try {
        const result = await dispatchAiChat(
          messages,
          workspacePath ?? null,
          editorContext ?? null,
          {
            signal: controller.signal,
            onDelta: (text) => send('ai:chat-delta', { requestId, text }),
            onReasoningDelta: (reasoning) => send('ai:chat-delta', { requestId, text: '', reasoning }),
            onStatus: (status) => send('ai:chat-status', { requestId, ...status }),
          },
        );
        return controller.signal.aborted ? { ...result, cancelled: true } : result;
      } catch (err) {
        return {
          error: `AI request failed: ${err instanceof Error ? err.message : String(err)}`,
          cancelled: controller.signal.aborted,
        };
      } finally {
        activeAiRuns.delete(requestId);
      }
    },
  );

  safeIpc.on('ai:chat-cancel', (_e, requestId: string) => {
    activeAiRuns.get(requestId)?.abort();
  });

  safeIpc.handle('ai:listWorkspaceFiles', async (_e, workspacePath: string) => {
    if (!workspacePath) return { files: [], folders: [] };
    const ignored = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.vite', 'coverage']);
    const files: string[] = [];
    const folders: string[] = [];
    const MAX_ENTRIES = 1500;

    async function walk(dir: string, relBase: string, depth: number): Promise<void> {
      if (depth > 6 || files.length + folders.length >= MAX_ENTRIES) return;
      let entries: import('fs').Dirent[];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (files.length + folders.length >= MAX_ENTRIES) break;
        if (ignored.has(entry.name)) continue;
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          folders.push(rel);
          await walk(full, rel, depth + 1);
        } else if (entry.isFile()) {
          files.push(rel);
        }
      }
    }

    await walk(workspacePath, '', 0);
    return { files, folders };
  });

  // ── Chat history ──
  safeIpc.handle('chat:list', async () => listConversations());
  safeIpc.handle('chat:load', async (_e, id: string) => loadConversation(id));
  safeIpc.handle('chat:save', async (_e, conversation: ChatConversation) => {
    try {
      return await saveConversation(conversation);
    } catch {
      return null; // A failed save must never break the conversation itself.
    }
  });
  safeIpc.handle('chat:delete', async (_e, id: string) => deleteConversation(id));
  safeIpc.handle('chat:clear', async () => clearConversations());

  // Validate a file after user approves AI changes
  safeIpc.handle('ai:validate', async (_e, filePath: string, workspacePath: string | null) => {
    const cwd = workspacePath ?? process.cwd();
    return validateWrittenFile(filePath, workspacePath ?? null, cwd, []);
  });

  // Execute a command safely without spawning a shell (used by the Agent window terminal drawer)
  safeIpc.handle('agent:run-command', async (_e, command: string, workspacePath?: string | null) => {
    const cwd = workspacePath || currentWorkspacePath || process.cwd();
    return runCommandCapture(command, cwd);
  });

  // Dynamic AI model listing
  safeIpc.handle('models:list-gemini', async () => {
    try {
      const settings = getSettings();
      if (!settings.geminiApiKey) return [];
      return await listGeminiModels(settings.geminiApiKey);
    } catch {
      return [];
    }
  });

  safeIpc.handle('models:list-openrouter', async () => {
    try {
      const settings = getSettings();
      if (!settings.openRouterApiKey) return [];
      return await listOpenRouterModels(settings.openRouterApiKey);
    } catch {
      return [];
    }
  });

  safeIpc.handle('models:list-claude', async () => {
    try {
      return await listClaudeModels(getSettings().claudeApiKey);
    } catch {
      return [];
    }
  });

  safeIpc.handle('models:list-local', async () => {
    try {
      return await listLocalModels(getSettings().localAiBaseUrl);
    } catch {
      return []; // server not running / unreachable → renderer keeps its fallback
    }
  });

  safeIpc.handle('models:list-compatible', async (_event, provider: CompatibleAiProvider) => {
    try {
      const settings = getSettings();
      if (!isCompatibleAiProvider(provider)) return [];
      const config = {
        ...COMPATIBLE_AI_PROVIDER_DEFAULTS[provider],
        ...settings.compatibleAiProviders?.[provider],
      };
      return await listOpenAiCompatibleModels(config.baseUrl, config.apiKey);
    } catch {
      return [];
    }
  });

  // Recent files (Open Recent menu)
  safeIpc.handle('recentFiles:get', () => getRecentFiles());
  safeIpc.handle('recentFiles:clear', () => {
    clearRecentFiles();
    return getRecentFiles();
  });
  safeIpc.handle('recentFiles:push', (_e, filePath: string) => {
    pushRecentFile(filePath);
    return getRecentFiles();
  });
  safeIpc.handle('recentFiles:remove', (_e, filePath: string) => {
    removeRecentFile(filePath);
    return getRecentFiles();
  });

  // HOSC execution bridge handlers
  setupHoscIpcHandlers((event) => isTrustedIpcEvent(event, trustedSenders()));
}

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': GITHUB_USER_AGENT,
        'Accept': 'application/vnd.github+json',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`GitHub request failed with HTTP ${response.status}: ${response.statusText}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}
