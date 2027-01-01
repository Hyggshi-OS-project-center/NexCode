/** Shared types between main and renderer processes */

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileEntry[];
}

/** Previewable media category (image, video, audio, pdf) */
export type MediaKind = 'image' | 'video' | 'audio' | 'pdf' | null;

/** Result of reading a file for the editor — detects binary/media before display */
export interface ReadFileForEditorResult {
  isBinary: boolean;
  mediaKind: MediaKind;
  size: number;
  content?: string;
  /** Local file URL for media preview (images, video, audio) */
  mediaUrl?: string;
  /** Raw binary data (for media types like PDF that need it) encoded as base64 */
  dataBase64?: string;
}

export interface FileStatResult {
  isDirectory: boolean;
  size: number;
  mtimeMs: number;
}

export interface CodeValidationResult {
  command: string;
  ok: boolean;
  code: number;
  output: string;
}

export type TerminalShell = 'cmd' | 'powershell' | 'bash' | 'zsh' | 'sh' | 'pwsh' | string;

export interface TerminalShellInfo {
  id: string;
  name: string;
  path: string;
  isDefault?: boolean;
}

export interface TerminalCreateOptions {
  cwd?: string;
  shell?: TerminalShell;
  cols?: number;
  rows?: number;
}
export type CompatibleAiProvider = 'openai' | 'deepseek' | 'groq' | 'nvidia' | 'pollinations' | 'custom';
export type AiProvider = 'gemini' | 'openrouter' | 'claude' | 'local' | CompatibleAiProvider;

export interface CompatibleAiProviderSettings {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export const COMPATIBLE_AI_PROVIDER_DEFAULTS: Record<CompatibleAiProvider, CompatibleAiProviderSettings> = {
  openai: { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  deepseek: { apiKey: '', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  groq: { apiKey: '', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b' },
  nvidia: {
    apiKey: '',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    model: 'deepseek-ai/deepseek-v4-flash',
  },
  pollinations: {
    apiKey: '',
    baseUrl: 'https://text.pollinations.ai/openai',
    model: 'openai',
  },
  custom: { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: '' },
};

export const COMPATIBLE_AI_PROVIDER_LABELS: Record<CompatibleAiProvider, string> = {
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
  groq: 'Groq',
  nvidia: 'NVIDIA NIM',
  pollinations: 'Pollinations AI',
  custom: 'Custom OpenAI-compatible',
};

export function isCompatibleAiProvider(provider: AiProvider): provider is CompatibleAiProvider {
  return Object.hasOwn(COMPATIBLE_AI_PROVIDER_DEFAULTS, provider);
}
export type AppTheme =
  | 'dark'
  | 'light'
  | 'cute'
  | 'midnight'
  | 'forest'
  | 'rose'
  | 'high-contrast-dark'
  | 'Cyber Lime'
  | 'Electric Cobalt'
  | 'Absolute Obsidian'
  | 'Crimson Matrix'
  | 'Ultraviolet Horizon'
  | 'Toxic Amber'
  | 'Glitch Teal'
  | 'Deep Void Magenta'
  | 'Neo Gold'
  | 'Radioactive Poison'
  | 'Polar Blizzard'
  | 'Laser Orange'
  | 'Deep Ocean Cyan'
  | 'Synthwave Pink'
  | 'Industrial Steel'
  | '2017 Dark (Visual Studio - C/C++)'
  | '2017 Light (Visual Studio - C/C++)';

export interface ShellAdapter {
  SHELL: TerminalShell;
  formatPrompt(cwd: string | null): string;
  normalizeCommand(line: string, cwd: string | null, home: string): string;
  listCompletions(input: string, cwd: string | null, home: string): unknown;
  applyCompletion(input: string, dir: string, match: string, replaceStart: number): string;
  getParentPathHint(cwd: string | null): string | null;
}

export interface SearchOptions { matchCase: boolean; wholeWord: boolean; regex: boolean }
export interface SearchMatch { line: number; column: number; before: string; match: string; after: string }
export interface SearchResult {
  files: { path: string; relative: string; matches: SearchMatch[] }[];
  total: number;
  truncated: boolean;
}

export interface WallpaperSettings {
  enabled: boolean;
  type: 'gradient' | 'particles' | 'rain' | 'media' | 'youtube';
  speed: number;
  sound: boolean;
  focusMode: boolean;
  uiOpacity: number;
  /** Extension or upload wallpaper id; empty = the legacy selected file. */
  source?: string;
}

export interface AppSettings {
  wallpaper?: WallpaperSettings;
  /** Whole-window opacity (Windows/macOS). */
  windowOpacity?: number;
  theme: AppTheme;
  /** Active file icon theme id ('default' for built-in NexCode icons). */
  iconTheme?: string;
  fontFamily: string;
  /** Font used inside the Monaco code editor (separate from UI font) */
  editorFontFamily: string;
  customFontFamilies: string[];
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  autoSave: boolean;
  autoSaveDelayMs: number;
  terminalFontSize: number;
  /** Integrated terminal shell — default PowerShell on Windows */
  terminalShell: TerminalShell;
  /** Update channel — 'stable' or 'insider' */
  updateChannel: UpdateChannel;
  /** Google Gemini API key for the autonomous AI agent */
  geminiApiKey: string;
  /** Gemini API model id, e.g. gemini-2.5-flash */
  geminiModel: string;
  /** AI provider for the autonomous agent */
  aiProvider: AiProvider;
  /** OpenRouter API key for the autonomous AI agent */
  openRouterApiKey: string;
  /** OpenRouter model id, e.g. openai/gpt-4o-mini */
  openRouterModel: string;
  /** Anthropic Claude API key for the autonomous AI agent */
  claudeApiKey: string;
  /** Claude model id, e.g. claude-sonnet-4-20250514 */
  claudeModel: string;
  /**
   * Base URL of a local OpenAI-compatible server (Ollama, LM Studio, llama.cpp, ...),
   * including the /v1 suffix, e.g. http://localhost:11434/v1
   */
  localAiBaseUrl: string;
  /** Local model id as the server knows it. Empty = auto (a coder model if the server has one, else the first model). */
  localAiModel: string;
  /** Independent API key, base URL, and model settings for OpenAI-compatible providers. */
  compatibleAiProviders: Record<CompatibleAiProvider, CompatibleAiProviderSettings>;
  /** JSON configuration for local stdio MCP servers available to the Local AI agent. */
  mcpServersJson: string;
  /** Enable Chromium sandbox (requires restart) — off by default for memory savings */
  sandbox: boolean;
  /** Enable Monaco large-file optimizations (virtual scrolling, reduced tokenization) */
  largeFileOptimizations: boolean;
  /** Max line length for tokenization (lines longer than this skip syntax highlighting) */
  maxTokenizationLineLength: number;
  /** Stop rendering lines after this length (prevents DOM blowup on mega-lines) */
  stopRenderingLineAfter: number;
  /** Word-based suggestions mode */
  wordBasedSuggestions: 'off' | 'matchingDocuments' | 'currentDocument' | 'allDocuments';
  /** Cursor blink animation style */
  cursorBlinking: 'blink' | 'smooth' | 'phase' | 'expand' | 'solid';
  /** Smooth cursor movement animation */
  cursorSmoothCaretAnimation: 'off' | 'explicit' | 'on';
  /** Enable smooth scrolling animation in the editor */
  smoothScrolling: boolean;
  /** Delay (ms) before hover tooltip appears */
  hoverDelay: number;
  /** Enable bracket pair colorization */
  bracketPairColorization: boolean;
  /** Show bracket pair guide lines */
  bracketPairGuides: 'none' | 'active' | 'always';
  /** Show the idle Easter egg after the editor has been inactive. */
  easterEggEnabled: boolean;
  /** Reduce non-essential UI animation for accessibility and lower-motion use. */
  reducedMotion: boolean;
  /** Show dot-prefixed files in Explorer by default. */
  showHiddenFiles: boolean;
  /**
   * How the AI agent should handle run_command tool calls in the main IDE window.
   * - 'ask'      — always show a confirmation dialog before running (default)
   * - 'auto'     — run commands automatically without asking
   */
  commandApproval: 'ask' | 'auto';
  /** Enable AI web search and URL fetching tools for the AI agent (default true when undefined) */
  aiSearchEnabled?: boolean;
  /** Web search provider used by the ai_search tool (default 'duckduckgo') */
  aiSearchProvider?: 'duckduckgo' | 'tavily' | 'serper';
  /** Optional API key for Tavily or Serper AI search providers */
  aiSearchApiKey?: string;
  /** Thinking / reasoning effort level for supported AI models */
  thinkingLevel?: AiThinkingLevel;
  /** Image generation provider used by the generate_image tool */
  imageProvider?: 'auto' | 'gemini' | 'openai' | 'openrouter' | 'pollinations';
  /** Default aspect ratio / frame for AI image generation */
  imageAspectRatio?: AiImageAspectRatio;
  /** Expanded VS Code-style Text Editor settings */
  lineNumbers?: 'on' | 'off' | 'relative' | 'interval';
  lineHeight?: number;
  fontLigatures?: boolean;
  renderWhitespace?: 'none' | 'boundary' | 'selection' | 'trailing' | 'all';
  renderLineHighlight?: 'none' | 'gutter' | 'line' | 'all';
  cursorStyle?: 'line' | 'block' | 'underline' | 'line-thin' | 'block-outline' | 'underline-thin';
  stickyScroll?: boolean;
  scrollBeyondLastLine?: boolean;
  formatOnPaste?: boolean;
  mouseWheelZoom?: boolean;
  minimapSide?: 'right' | 'left';
}

export type AiThinkingLevel = 'off' | 'low' | 'medium' | 'high';

export type AiImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3' | '21:9';

export interface AiContextItem {
  id: string;
  kind: 'file' | 'folder' | 'active' | 'git';
  label: string;
  path?: string;
}

/** One turn in the AI chat history */
export interface AiChatMessage {
  role: 'user' | 'model';
  text: string;
  reasoning?: string;
  attachments?: AiChatAttachment[];
  contextItems?: AiContextItem[];
}

export interface AiChatAttachment {
  name: string;
  kind: 'text' | 'image';
  mimeType: string;
  content?: string;
  dataUrl?: string;
  truncated?: boolean;
  width?: number;
  height?: number;
  sizeBytes?: number;
}

export interface AiEditorContext {
  activeFilePath: string | null;
  languageId: string | null;
  cursor?: { lineNumber: number; column: number } | null;
  selection?: {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
  } | null;
  selectedText?: string;
  selectedTextTruncated?: boolean;
  content?: string;
  contentTruncated?: boolean;
}

/** A single match returned by a search_files agent action */
export interface AiAgentSearchMatch {
  path: string;
  line: number;
  text: string;
}

/** Tool action performed by the agent (for UI + editor sync) */
export interface AiAgentAction {
  type:
    | 'write_file'
    | 'read_file'
    | 'run_command'
    | 'delete_file'
    | 'list_directory'
    | 'search_files'
    | 'ai_search'
    | 'fetch_url'
    | 'generate_image';
  /** Absolute path on disk */
  path?: string;
  command?: string;
  label: string;
  /** New file content (for write_file actions — used by the diff editor) */
  content?: string;
  /** Original file content before the AI modified it (for write_file / delete_file actions) */
  originalContent?: string;
  /** Directory entries returned by a list_directory action */
  entries?: string[];
  /** Matches returned by a search_files action */
  matches?: AiAgentSearchMatch[];
  /** Marks this action as a deletion so the UI routes approval to delete instead of write */
  isDelete?: boolean;
  /** Generated image data URL (for generate_image actions) */
  imageDataUrl?: string;
  /** Generated image path on disk (for generate_image actions) */
  imagePath?: string;
  /** Prompt used for generate_image */
  imagePrompt?: string;
}

export interface AiChatResult {
  text?: string;
  reasoning?: string;
  error?: string;
  actions?: AiAgentAction[];
  /** True when the run was stopped by the user rather than finishing. */
  cancelled?: boolean;
}

/** A stored conversation, as written to userData/chats/<id>.json. */
export interface ChatConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Full turn history, in the same shape the providers consume. */
  messages: AiChatMessage[];
}

/** Lightweight row for the history list — avoids loading every message. */
export interface ChatConversationSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
}

/** One text or reasoning fragment pushed from main → renderer while a reply is generated. */
export interface AiStreamDelta {
  requestId: string;
  text: string;
  reasoning?: string;
}

/** A live agent-loop step (tool call, thinking) for the Process panel. */
export interface AiStreamStatus {
  requestId: string;
  label: string;
  kind: AiAgentAction['type'] | 'thinking';
  status: 'running' | 'done' | 'failed';
}

/** Metadata shown in the About dialog window */
/**
 * Project-level Easter Egg override: <workspace>/.nexcode/custom/easter-egg.json
 * Lets a project swap the built-in Easter Egg art for its own image(s).
 */
export interface CustomEasterEggCharacter {
  /** Resolved data: URL (already read + base64-encoded by the main process). */
  image: string;
  audio?: string;
}

export interface CustomEasterEggConfig {
  /** "replace" (default) shows only the custom characters; "extend" adds them to the built-in pool. */
  mode: 'replace' | 'extend';
  characters: CustomEasterEggCharacter[];
}

export interface AboutInfo {
  productName: string;
  version: string;
  description: string;
  author: string;
  electron: string;
  chromium?: string;
  node?: string;
  v8?: string;
  os?: string;
  installType?: string;
  HyggshiOSEngine?: string;
  iconUrl: string | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  iconTheme: 'default',
  fontFamily: '"Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
  editorFontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace',
  customFontFamilies: [],
  fontSize: 14,
  tabSize: 2,
  wordWrap: true,
  minimap: true,
  autoSave: true,
  autoSaveDelayMs: 1000,
  terminalFontSize: 16,
  terminalShell: 'powershell',
  updateChannel: 'stable' as UpdateChannel,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  aiProvider: 'gemini',
  openRouterApiKey: '',
  openRouterModel: 'openai/gpt-4o-mini',
  claudeApiKey: '',
  claudeModel: 'claude-sonnet-4-20250514',
  localAiBaseUrl: 'http://localhost:11434/v1',
  localAiModel: '',
  compatibleAiProviders: COMPATIBLE_AI_PROVIDER_DEFAULTS,
  mcpServersJson: '{\n  "mcpServers": {}\n}',
  sandbox: false,
  largeFileOptimizations: true,
  maxTokenizationLineLength: 20000,
  stopRenderingLineAfter: 50000,
  wordBasedSuggestions: 'matchingDocuments',
  cursorBlinking: 'smooth',
  cursorSmoothCaretAnimation: 'on',
  smoothScrolling: true,
  hoverDelay: 300,
  bracketPairColorization: true,
  bracketPairGuides: 'active',
  easterEggEnabled: true,
  reducedMotion: false,
  showHiddenFiles: false,
  commandApproval: 'ask',
  aiSearchEnabled: true,
  aiSearchProvider: 'duckduckgo',
  aiSearchApiKey: '',
  thinkingLevel: 'medium',
  imageProvider: 'auto',
  imageAspectRatio: '1:1',
};

export type IpcChannel =
  | 'dialog:openFolder'
  | 'dialog:openFile'
  | 'dialog:saveFile'
  | 'fs:readDir'
  | 'fs:readFile'
  | 'fs:readFileForEditor'
  | 'fs:writeFile'
  | 'fs:exists'
  | 'fs:stat'
  | 'fs:mkdir'
  | 'fs:unlink'
  | 'fs:rename'
  | 'settings:get'
  | 'settings:set'
  | 'window:minimize'
  | 'window:maximize'
  | 'window:close'
  | 'window:isMaximized'
  | 'window:showAbout'
  | 'window:showEasterEgg'
  | 'window:closeEasterEgg'
  | 'shell:openExternal'
  | 'about:getInfo'
  | 'releaseNotes:getLatest'
  | 'about:close'
  | 'terminal:create'
  | 'terminal:write'
  | 'terminal:resize'
  | 'terminal:kill'
  | 'terminal:data'
  | 'terminal:cwd'
  | 'path:home'
  | 'extensions:search'
  | 'extensions:details'
  | 'ai:chat'
  | 'chat:list'
  | 'chat:load'
  | 'chat:save'
  | 'chat:delete'
  | 'chat:clear'
  | 'ai:chat-stream'
  | 'ai:chat-cancel'
  | 'ai:chat-delta'
  | 'ai:chat-status'
  | 'ai:get-workspace-path'
  | 'ai:set-workspace-path'
  | 'shortcut:trigger'
  | 'app:open-paths'
  | 'git:status'
  | 'git:exec'
  | 'update:check'
  | 'update:start'
  | 'update:available'
  | 'update:progress'
  | 'update:setChannel'
  | 'pdf:open'
  | 'fs:readFileBuffer'
  | 'recentFiles:get'
  | 'recentFiles:clear'
  | 'recentFiles:push'
  | 'recentFiles:remove'
  | 'fs:readFileBinary'
  | 'models:list-gemini'
  | 'models:list-openrouter'
  | 'models:list-claude'
  | 'models:list-local'
  | 'ai:set-editor-context'
  | 'ai:listWorkspaceFiles'

/** Paths to open from OS file association or second-instance launch */
export interface OpenPathsPayload {
  files: string[];
  folders: string[];
}

export type GitStatusKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'changed';

export interface GitChangedFile {
  path: string;
  index: string;
  worktree: string;
  status?: GitStatusKind;
}

export interface GitStatusResult {
  isRepo: boolean;
  branch: string | null;
  ahead?: number;
  behind?: number;
  stagedFiles?: GitChangedFile[];
  unstagedFiles?: GitChangedFile[];
  files: GitChangedFile[];
  error?: string;
}

export interface GitCommitItem {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  relativeDate: string;
  branches: string[];
  isHead: boolean;
}

export interface GitExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface MarketplaceExtensionResult {
  identifier: string;
  publisher: string;
  name: string;
  displayName: string;
  description: string;
  version: string;
  downloadUrl: string;
  iconUrl: string | null;
  installs: number | null;
  rating: number | null;
  ratingCount: number | null;
}

export interface MarketplaceExtensionDetails {
  readme: string | null;
  changelog: string | null;
  categories: string[];
  tags: string[];
  license: string | null;
  repository: string | null;
  homepage: string | null;
  publishedDate: string | null;
}

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  content_type?: string;
}

export interface GitHubRelease {
  tag_name: string;
  name?: string;
  html_url?: string;
  body?: string | null;
  prerelease: boolean;
  draft?: boolean;
  assets: GitHubReleaseAsset[];
}

export interface ReleaseNotesInfo {
  version: string;
  title: string;
  body: string;
  url: string | null;
}

export type UpdateInstallMode = 'installed' | 'portable' | 'zip';

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseUrl: string | null;
  assetName: string;
  assetUrl: string;
  installMode: UpdateInstallMode;
  /** Target architecture of the update asset (e.g. "x64", "arm64", "ia32") */
  arch: string;
}

export type UpdateProgressStage =
  | 'checking'
  | 'downloading'
  | 'verifying'
  | 'preparing'
  | 'restarting'
  | 'installing'
  | 'completed'
  | 'error';

export interface UpdateProgress {
  stage: UpdateProgressStage;
  message: string;
  percent?: number;
}

export interface UpdateCheckResult {
  available: boolean;
  info?: UpdateInfo;
  error?: string;
}

export type UpdateChannel = 'stable' | 'insider';

export interface ElectronAPI {
  isDesktop?: boolean;
  isWeb?: boolean;
  openFolder: () => Promise<string | null>;
  toggleDevtools: () => void;
  getCrashAudio: () => Promise<string | null>;
  openFile: () => Promise<string | null>;
  /** Open a file picker filtered to .vsix/.hsixet/.hsiext manifests. */
  openExtensionFile: () => Promise<string | null>;
  /** Path to the per-user global extensions directory (created on demand). */
  getExtensionsPath: () => Promise<string>;
  /** Copy a chosen extension file into the global extensions directory. Returns the new path. */
  installExtensionFile: (sourcePath: string) => Promise<string>;
  /** Download an Open VSX package into the global extensions directory. */
  downloadMarketplaceExtension: (downloadUrl: string, fileName: string) => Promise<string>;
  /** Uninstall a local or global extension package safely. */
  uninstallExtensionFile: (extensionPath: string, workspacePath?: string) => Promise<void>;
  /** Activate a Node.js VSIX extension in the dedicated Extension Host process. */
  extHostActivate?: (
    vsixPath: string,
    extensionId: string,
    workspacePath?: string | null,
  ) => Promise<{ ok: boolean; error?: string; commands?: string[]; extensionPath?: string }>;
  /** Deactivate an extension running in the Node.js Extension Host process. */
  extHostDeactivate?: (extensionId: string) => Promise<void>;
  /** Execute a command registered in the Node.js Extension Host process. */
  extHostExecuteCommand?: (command: string, args?: unknown[]) => Promise<unknown>;
  /** Resolve a WebviewViewProvider registered in the Node.js Extension Host. */
  extHostResolveWebviewView?: (viewId: string) => Promise<{ viewId: string; html: string }>;
  /** Forward a message from a renderer webview iframe back to the Node.js Extension Host. */
  extHostWebviewMessage?: (viewId: string, message: unknown) => Promise<void>;
  /** Inspect Node.js Extension Host status. */
  extHostStatus?: () => Promise<{ running: boolean; pid: number | null; activeExtensions: string[] }>;
  /** Subscribe to events emitted by the Node.js Extension Host process. */
  onExtHostEvent?: (callback: (payload: { event: string; payload: unknown }) => void) => () => void;

  saveFile: (defaultPath?: string) => Promise<string | null>;
  readDir: (dirPath: string, options?: { showHidden?: boolean }) => Promise<FileEntry[]>;
  readFile: (filePath: string) => Promise<string>;
  readFileBinary: (filePath: string) => Promise<Uint8Array>;
  readFileForEditor: (filePath: string) => Promise<ReadFileForEditorResult>;
  writeFile: (filePath: string, content: string) => Promise<void>;
  exists: (filePath: string) => Promise<boolean>;
  stat: (filePath: string) => Promise<FileStatResult | null>;
  mkdir: (dirPath: string) => Promise<void>;
  unlink: (filePath: string) => Promise<void>;
  rename: (oldPath: string, newPath: string) => Promise<void>;
  getSettings: () => Promise<AppSettings>;
  setSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>;
  ensureSettingsJson?: (scope: 'user' | 'workspace', workspacePath?: string | null) => Promise<string>;
  getWorkspaceSettings?: (workspacePath?: string | null) => Promise<Partial<AppSettings>>;
  setWorkspaceSettings?: (partial: Partial<AppSettings>, workspacePath?: string | null) => Promise<Partial<AppSettings>>;
  setWindowOpacity?: (value: number) => void;
  minimizeWindow: () => void;
  maximizeWindow: () => void;
  closeWindow: () => void;
  newWindow?: () => void;
  isMaximized: () => Promise<boolean>;
  showAboutWindow: () => void;
  showEasterEggWindow: () => void;
  closeEasterEggWindow: () => void;
  reportCrash: (detail: { message: string; stack?: string; source?: string }) => void;
  openExternal: (url: string) => Promise<void>;
  openPath: (filePath: string) => Promise<void>;
  getAboutInfo: () => Promise<AboutInfo>;
  getLatestReleaseNotes: () => Promise<ReleaseNotesInfo>;
  createTerminal: (options?: string | TerminalCreateOptions) => Promise<number>;
  writeTerminal: (id: number, data: string) => void;
  resizeTerminal: (id: number, cols: number, rows: number) => void;
  killTerminal: (id: number) => void;
  listTerminalShells: () => Promise<TerminalShellInfo[]>;
  onTerminalData: (callback: (payload: { id: number; data: string }) => void) => () => void;
  onTerminalExit: (callback: (payload: { id: number; exitCode: number; signal?: number }) => void) => () => void;
  onTerminalCwd: (callback: (payload: { id: number; cwd: string }) => void) => () => void;
  onTerminalTitle: (callback: (payload: { id: number; title: string }) => void) => () => void;
  onShortcut: (callback: (action: import('./shortcuts').ShortcutAction) => void) => () => void;
  onOpenPaths: (callback: (payload: OpenPathsPayload) => void) => () => void;
  gitStatus: (cwd: string) => Promise<GitStatusResult>;
  gitExec: (cwd: string, args: string[]) => Promise<GitExecResult>;
  gitStage: (cwd: string, filePaths?: string[]) => Promise<GitExecResult>;
  gitUnstage: (cwd: string, filePaths?: string[]) => Promise<GitExecResult>;
  gitDiscard: (cwd: string, filePaths: string[]) => Promise<GitExecResult>;
  gitCommit: (cwd: string, message: string, options?: { amend?: boolean; stageAll?: boolean }) => Promise<GitExecResult>;
  gitLog: (cwd: string, maxCount?: number) => Promise<GitCommitItem[]>;
  gitDiff: (cwd: string, filePath?: string, staged?: boolean) => Promise<string>;
  gitFileAtHead: (cwd: string, filePath: string) => Promise<string | null>;
  searchWorkspace?: (root: string, query: string, options: SearchOptions) => Promise<SearchResult>;
  replaceInWorkspace?: (root: string, query: string, replacement: string, options: SearchOptions) => Promise<number>;
  gitImage?: (cwd: string, filePath: string, version: 'head' | 'index' | 'worktree') => Promise<string | null>;
  gitPull: (cwd: string) => Promise<GitExecResult>;
  gitPush: (cwd: string) => Promise<GitExecResult>;
  gitFetch: (cwd: string) => Promise<GitExecResult>;
  getHomePath: () => Promise<string>;
  /** Search Open VSX Marketplace extensions. */
  searchMarketplaceExtensions: (query: string, limit?: number) => Promise<MarketplaceExtensionResult[]>;
  /** Fetch README, CHANGELOG, and metadata for an Open VSX extension. */
  getMarketplaceExtensionDetails: (
    publisher: string,
    name: string,
    version?: string,
  ) => Promise<MarketplaceExtensionDetails>;
  getWorkspacePath: () => Promise<string | null>;
  setWorkspacePath: (workspacePath: string | null) => Promise<void>;
  aiChat: (
    messages: AiChatMessage[],
    workspacePath?: string | null,
    editorContext?: AiEditorContext | null,
  ) => Promise<AiChatResult>;
  aiValidate: (filePath: string, workspacePath: string | null) => Promise<CodeValidationResult | null>;
  /**
   * Streaming counterpart of `aiChat`. Text arrives through `onAiChatDelta`
   * as the model produces it; the promise resolves with the finished result.
   */
  aiChatStream: (
    requestId: string,
    messages: AiChatMessage[],
    workspacePath?: string | null,
    editorContext?: AiEditorContext | null,
  ) => Promise<AiChatResult>;
  /** Persisted conversation history. */
  chatList: () => Promise<ChatConversationSummary[]>;
  chatLoad: (id: string) => Promise<ChatConversation | null>;
  chatSave: (conversation: ChatConversation) => Promise<ChatConversation | null>;
  chatDelete: (id: string) => Promise<boolean>;
  chatClear: () => Promise<number>;
  /** Aborts an in-flight `aiChatStream` run. */
  aiChatCancel: (requestId: string) => void;
  /** Subscribe to streamed text fragments. Returns an unsubscribe function. */
  onAiChatDelta: (callback: (delta: AiStreamDelta) => void) => () => void;
  /** Subscribe to live agent-loop progress. Returns an unsubscribe function. */
  onAiChatStatus: (callback: (status: AiStreamStatus) => void) => () => void;
  openAgent: () => void;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  startUpdate: () => Promise<void>;
  onUpdateAvailable: (callback: (info: UpdateInfo) => void) => () => void;
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void;
  setUpdateChannel: (channel: UpdateChannel) => Promise<void>;
  openPdf: () => Promise<boolean>;
  /** List recently opened/saved file paths (most recent first). */
  getRecentFiles: () => Promise<string[]>;
  /** Append a path to the recent-files list. Returns the updated list. */
  pushRecentFile: (filePath: string) => Promise<string[]>;
  /** Remove a path from the recent-files list (e.g. after a delete). */
  removeRecentFile: (filePath: string) => Promise<string[]>;
  /** Wipe the entire recent-files list. */
  clearRecentFiles: () => Promise<string[]>;
  /** Fetch available Gemini models from the API dynamically. */
  listGeminiModels: () => Promise<{ value: string; label: string; supportsImages: boolean }[]>;
  /** Fetch available OpenRouter models from the API dynamically. */
  listOpenRouterModels: () => Promise<{ value: string; label: string; supportsImages: boolean }[]>;
  /** Fetch available Claude models from the API dynamically. */
  listClaudeModels: () => Promise<{ value: string; label: string; supportsImages: boolean }[]>;
  /** Fetch models from the configured local AI server (Ollama / LM Studio / llama.cpp). Empty if unreachable. */
  listLocalModels: () => Promise<{ value: string; label: string; supportsImages: boolean }[]>;
  listCompatibleModels: (provider: CompatibleAiProvider) => Promise<{ value: string; label: string; supportsImages: boolean }[]>;
  /** Send the current editor context to main so AI can access it. */
  setEditorContext: (ctx: AiEditorContext | null) => void;
  /** List relative file & folder paths in the workspace for @ context autocomplete. */
  listWorkspaceFiles?: (workspacePath: string) => Promise<{ files: string[]; folders: string[] }>;
  /** Run a .hosc file using child_process (hosc run) */
  runHosc: (filePath: string, cwd?: string, hoscExecutable?: string) => Promise<{ success: boolean; error?: string }>;
  /** Terminate the currently running hosc process */
  stopHosc: () => Promise<void>;
  /** Subscribe to live output events from running hosc process */
  onHoscOutput: (callback: (payload: HoscOutputPayload) => void) => () => void;
}

export interface HoscOutputPayload {
  type: 'stdout' | 'stderr' | 'system';
  data: string;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
