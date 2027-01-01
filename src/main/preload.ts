/**
 * Preload script — exposes a safe, typed API to the renderer via contextBridge.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type {
  AiChatMessage,
  AiChatResult,
  AiStreamDelta,
  AiStreamStatus,
  ChatConversation,
  ChatConversationSummary,
  AppSettings,
  CompatibleAiProvider,
  CodeValidationResult,
  AboutInfo,
  ElectronAPI,
  GitCommitItem,
  GitExecResult,
  GitStatusResult,
  MarketplaceExtensionDetails,
  MarketplaceExtensionResult,
  OpenPathsPayload,
  ReleaseNotesInfo,
  UpdateInfo,
  UpdateProgress,
  UpdateChannel,
} from '../shared/types';

const api: ElectronAPI = {
  isDesktop: true,
  isWeb: false,
  openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  toggleDevtools: () => ipcRenderer.send('window:toggleDevtools'),
  getCrashAudio: () => ipcRenderer.invoke('app:getCrashAudio') as Promise<string | null>,
  openFile: () => ipcRenderer.invoke('dialog:openFile'),
  openExtensionFile: () => ipcRenderer.invoke('dialog:openExtensionFile') as Promise<string | null>,
  getExtensionsPath: () => ipcRenderer.invoke('extensions:getExtensionsPath') as Promise<string>,
  installExtensionFile: (sourcePath: string) =>
    ipcRenderer.invoke('extensions:install', sourcePath) as Promise<string>,
  downloadMarketplaceExtension: (downloadUrl: string, fileName: string) =>
    ipcRenderer.invoke('extensions:downloadAndInstall', downloadUrl, fileName) as Promise<string>,
  uninstallExtensionFile: (extensionPath: string, workspacePath?: string) =>
    ipcRenderer.invoke('extensions:uninstall', extensionPath, workspacePath) as Promise<void>,
  extHostActivate: (vsixPath: string, extensionId: string, workspacePath?: string | null) =>
    ipcRenderer.invoke('extHost:activate', vsixPath, extensionId, workspacePath) as Promise<{
      ok: boolean;
      error?: string;
      commands?: string[];
      extensionPath?: string;
    }>,
  extHostDeactivate: (extensionId: string) =>
    ipcRenderer.invoke('extHost:deactivate', extensionId) as Promise<void>,
  extHostExecuteCommand: (command: string, args?: unknown[]) =>
    ipcRenderer.invoke('extHost:executeCommand', command, args) as Promise<unknown>,
  extHostResolveWebviewView: (viewId: string) =>
    ipcRenderer.invoke('extHost:resolveWebviewView', viewId) as Promise<{
      viewId: string;
      html: string;
    }>,
  extHostWebviewMessage: (viewId: string, message: unknown) =>
    ipcRenderer.invoke('extHost:webviewMessage', viewId, message) as Promise<void>,
  extHostStatus: () =>
    ipcRenderer.invoke('extHost:status') as Promise<{
      running: boolean;
      pid: number | null;
      activeExtensions: string[];
    }>,
  onExtHostEvent: (callback: (payload: { event: string; payload: unknown }) => void) => {
    const handler = (_e: unknown, payload: { event: string; payload: unknown }) => callback(payload);
    ipcRenderer.on('extHost:event', handler);
    return () => ipcRenderer.removeListener('extHost:event', handler);
  },

  saveFile: (defaultPath?: string) => ipcRenderer.invoke('dialog:saveFile', defaultPath),
  readDir: (dirPath, options) => ipcRenderer.invoke('fs:readDir', dirPath, options),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  readFileBinary: (filePath) => ipcRenderer.invoke('fs:readFileBinary', filePath),
  readFileForEditor: (filePath) => ipcRenderer.invoke('fs:readFileForEditor', filePath),
  writeFile: (filePath, content) => {
    console.trace('[IPC WRITE FILE]', filePath);
    return ipcRenderer.invoke('fs:writeFile', filePath, content);
  },
  exists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
  stat: (filePath) => ipcRenderer.invoke('fs:stat', filePath),
  mkdir: (dirPath) => ipcRenderer.invoke('fs:mkdir', dirPath),
  unlink: (filePath) => ipcRenderer.invoke('fs:unlink', filePath),
  rename: (oldPath, newPath) => ipcRenderer.invoke('fs:rename', oldPath, newPath),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (settings) => ipcRenderer.invoke('settings:set', settings),
  ensureSettingsJson: (scope, workspacePath) =>
    ipcRenderer.invoke('settings:ensure-json', scope, workspacePath ?? null) as Promise<string>,
  getWorkspaceSettings: (workspacePath) =>
    ipcRenderer.invoke('settings:get-workspace', workspacePath ?? null) as Promise<Partial<AppSettings>>,
  setWorkspaceSettings: (partial, workspacePath) =>
    ipcRenderer.invoke('settings:set-workspace', partial, workspacePath ?? null) as Promise<Partial<AppSettings>>,
  setWindowOpacity: (value: number) => ipcRenderer.send('window:opacity', value),
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  maximizeWindow: () => ipcRenderer.send('window:maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  newWindow: () => ipcRenderer.send('window:new'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  showAboutWindow: () => ipcRenderer.send('window:showAbout'),
  showEasterEggWindow: () => ipcRenderer.send('window:showEasterEgg'),
  closeEasterEggWindow: () => ipcRenderer.send('window:closeEasterEgg'),
  reportCrash: (detail) => ipcRenderer.send('app:reportCrash', detail),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url) as Promise<void>,
  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath) as Promise<void>,
  getAboutInfo: () => ipcRenderer.invoke('about:getInfo') as Promise<AboutInfo>,
  getLatestReleaseNotes: () => ipcRenderer.invoke('releaseNotes:getLatest') as Promise<ReleaseNotesInfo>,
  createTerminal: (options) => ipcRenderer.invoke('terminal:create', options),
  writeTerminal: (id, data) => ipcRenderer.send('terminal:write', id, data),
  resizeTerminal: (id, cols, rows) => ipcRenderer.send('terminal:resize', id, cols, rows),
  killTerminal: (id) => ipcRenderer.send('terminal:kill', id),
  listTerminalShells: () => ipcRenderer.invoke('terminal:listShells'),
  onTerminalData: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: { id: number; data: string }) =>
      callback(payload);
    ipcRenderer.on('terminal:data', handler);
    return () => ipcRenderer.removeListener('terminal:data', handler);
  },
  onTerminalExit: (callback) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      payload: { id: number; exitCode: number; signal?: number },
    ) => callback(payload);
    ipcRenderer.on('terminal:exit', handler);
    return () => ipcRenderer.removeListener('terminal:exit', handler);
  },
  onTerminalCwd: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: { id: number; cwd: string }) =>
      callback(payload);
    ipcRenderer.on('terminal:cwd', handler);
    return () => ipcRenderer.removeListener('terminal:cwd', handler);
  },
  onTerminalTitle: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: { id: number; title: string }) =>
      callback(payload);
    ipcRenderer.on('terminal:title', handler);
    return () => ipcRenderer.removeListener('terminal:title', handler);
  },
  onShortcut: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, action: string) =>
      callback(action as import('../shared/shortcuts').ShortcutAction);
    ipcRenderer.on('shortcut:trigger', handler);
    return () => ipcRenderer.removeListener('shortcut:trigger', handler);
  },
  onOpenPaths: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: OpenPathsPayload) => callback(payload);
    ipcRenderer.on('app:open-paths', handler);
    return () => ipcRenderer.removeListener('app:open-paths', handler);
  },
  gitStatus: (cwd) => ipcRenderer.invoke('git:status', cwd) as Promise<GitStatusResult>,
  gitExec: (cwd, args) => ipcRenderer.invoke('git:exec', cwd, args) as Promise<GitExecResult>,
  gitStage: (cwd, filePaths) => ipcRenderer.invoke('git:stage', cwd, filePaths) as Promise<GitExecResult>,
  gitUnstage: (cwd, filePaths) => ipcRenderer.invoke('git:unstage', cwd, filePaths) as Promise<GitExecResult>,
  gitDiscard: (cwd, filePaths) => ipcRenderer.invoke('git:discard', cwd, filePaths) as Promise<GitExecResult>,
  gitCommit: (cwd, message, options) =>
    ipcRenderer.invoke('git:commit', cwd, message, options) as Promise<GitExecResult>,
  gitLog: (cwd, maxCount) => ipcRenderer.invoke('git:log', cwd, maxCount) as Promise<GitCommitItem[]>,
  gitDiff: (cwd, filePath, staged) => ipcRenderer.invoke('git:diff', cwd, filePath, staged) as Promise<string>,
  gitFileAtHead: (cwd, filePath) => ipcRenderer.invoke('git:fileAtHead', cwd, filePath) as Promise<string | null>,
  searchWorkspace: (root, query, options) => ipcRenderer.invoke('search:workspace', root, query, options),
  replaceInWorkspace: (root, query, replacement, options) => ipcRenderer.invoke('search:replace', root, query, replacement, options),
  gitImage: (cwd, filePath, version) => ipcRenderer.invoke('git:image', cwd, filePath, version) as Promise<string | null>,
  gitPull: (cwd) => ipcRenderer.invoke('git:pull', cwd) as Promise<GitExecResult>,
  gitPush: (cwd) => ipcRenderer.invoke('git:push', cwd) as Promise<GitExecResult>,
  gitFetch: (cwd) => ipcRenderer.invoke('git:fetch', cwd) as Promise<GitExecResult>,
  getHomePath: () => ipcRenderer.invoke('path:home') as Promise<string>,
  searchMarketplaceExtensions: (query, limit) =>
    ipcRenderer.invoke('extensions:search', query, limit) as Promise<MarketplaceExtensionResult[]>,
  getMarketplaceExtensionDetails: (publisher, name, version) =>
    ipcRenderer.invoke('extensions:details', publisher, name, version) as Promise<MarketplaceExtensionDetails>,
  getWorkspacePath: () => ipcRenderer.invoke('ai:get-workspace-path') as Promise<string | null>,
  setWorkspacePath: (workspacePath) =>
    ipcRenderer.invoke('ai:set-workspace-path', workspacePath ?? null) as Promise<void>,
  aiChat: (messages, workspacePath, editorContext) =>
    ipcRenderer.invoke('ai:chat', messages, workspacePath ?? null, editorContext ?? null) as Promise<AiChatResult>,
  aiValidate: (filePath, workspacePath) =>
    ipcRenderer.invoke('ai:validate', filePath, workspacePath ?? null) as Promise<CodeValidationResult | null>,
  aiChatStream: (requestId, messages, workspacePath, editorContext) =>
    ipcRenderer.invoke(
      'ai:chat-stream',
      requestId,
      messages,
      workspacePath ?? null,
      editorContext ?? null,
    ) as Promise<AiChatResult>,
  aiChatCancel: (requestId) => ipcRenderer.send('ai:chat-cancel', requestId),
  chatList: () => ipcRenderer.invoke('chat:list') as Promise<ChatConversationSummary[]>,
  chatLoad: (id) => ipcRenderer.invoke('chat:load', id) as Promise<ChatConversation | null>,
  chatSave: (conversation) =>
    ipcRenderer.invoke('chat:save', conversation) as Promise<ChatConversation | null>,
  chatDelete: (id) => ipcRenderer.invoke('chat:delete', id) as Promise<boolean>,
  chatClear: () => ipcRenderer.invoke('chat:clear') as Promise<number>,
  onAiChatDelta: (callback) => {
    const handler = (_e: IpcRendererEvent, delta: AiStreamDelta) => callback(delta);
    ipcRenderer.on('ai:chat-delta', handler);
    return () => ipcRenderer.removeListener('ai:chat-delta', handler);
  },
  onAiChatStatus: (callback) => {
    const handler = (_e: IpcRendererEvent, status: AiStreamStatus) => callback(status);
    ipcRenderer.on('ai:chat-status', handler);
    return () => ipcRenderer.removeListener('ai:chat-status', handler);
  },
  listGeminiModels: () => ipcRenderer.invoke('models:list-gemini') as Promise<{ value: string; label: string; supportsImages: boolean }[]>,
  listOpenRouterModels: () => ipcRenderer.invoke('models:list-openrouter') as Promise<{ value: string; label: string; supportsImages: boolean }[]>,
  listClaudeModels: () => ipcRenderer.invoke('models:list-claude') as Promise<{ value: string; label: string; supportsImages: boolean }[]>,
  listLocalModels: () => ipcRenderer.invoke('models:list-local') as Promise<{ value: string; label: string; supportsImages: boolean }[]>,
  listCompatibleModels: (provider) => ipcRenderer.invoke('models:list-compatible', provider) as Promise<{ value: string; label: string; supportsImages: boolean }[]>,
  setEditorContext: (ctx) => ipcRenderer.send('ai:set-editor-context', ctx),
  listWorkspaceFiles: (workspacePath) =>
    ipcRenderer.invoke('ai:listWorkspaceFiles', workspacePath) as Promise<{ files: string[]; folders: string[] }>,
  openAgent: () => ipcRenderer.send('agent:open'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  startUpdate: () => ipcRenderer.invoke('update:start'),
  onUpdateAvailable: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, info: UpdateInfo) => callback(info);
    ipcRenderer.on('update:available', handler);
    return () => ipcRenderer.removeListener('update:available', handler);
  },
  onUpdateProgress: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, progress: UpdateProgress) => callback(progress);
    ipcRenderer.on('update:progress', handler);
    return () => ipcRenderer.removeListener('update:progress', handler);
  },
  setUpdateChannel: (channel: UpdateChannel) =>
    ipcRenderer.invoke('update:setChannel', channel),
  openPdf: () => ipcRenderer.invoke('pdf:open') as Promise<boolean>,
  getRecentFiles: () => ipcRenderer.invoke('recentFiles:get') as Promise<string[]>,
  pushRecentFile: (filePath) => ipcRenderer.invoke('recentFiles:push', filePath) as Promise<string[]>,
  removeRecentFile: (filePath) => ipcRenderer.invoke('recentFiles:remove', filePath) as Promise<string[]>,
  clearRecentFiles: () => ipcRenderer.invoke('recentFiles:clear') as Promise<string[]>,
  runHosc: (filePath, cwd, hoscExecutable) =>
    ipcRenderer.invoke('hosc:run', filePath, cwd, hoscExecutable) as Promise<{ success: boolean; error?: string }>,
  stopHosc: () => ipcRenderer.invoke('hosc:stop') as Promise<void>,
  onHoscOutput: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: import('../shared/types').HoscOutputPayload) =>
      callback(payload);
    ipcRenderer.on('hosc:output', handler);
    return () => ipcRenderer.removeListener('hosc:output', handler);
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
