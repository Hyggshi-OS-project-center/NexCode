/**
 * NexCode Node.js Extension Host Process
 *
 * Runs in a separate Node.js child process (via child_process.fork with ELECTRON_RUN_AS_NODE=1).
 * Provides real Node.js built-ins (node:fs, node:child_process, node:http, node:crypto, etc.)
 * and injects a VS Code API shim when extensions call `require('vscode')`.
 */
import Module from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

interface HostRequest {
  type: 'activate' | 'deactivate' | 'executeCommand' | 'resolveWebviewView' | 'webviewMessage' | 'shutdown';
  reqId: number;
  id?: string;
  extensionPath?: string;
  mainPath?: string;
  manifest?: Record<string, unknown>;
  workspacePath?: string | null;
  command?: string;
  args?: unknown[];
  viewId?: string;
  message?: unknown;
}

interface HostResponse {
  type: 'response';
  reqId: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface HostEvent {
  type: 'event';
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

function sendToParent(msg: HostResponse | HostEvent): void {
  if (typeof process.send === 'function') {
    process.send(msg);
  }
}

class Disposable {
  private readonly callOnDispose: (() => void) | undefined;
  constructor(callOnDispose?: () => void) {
    this.callOnDispose = callOnDispose;
  }
  dispose(): void {
    try {
      this.callOnDispose?.();
    } catch {
      /* ignore dispose error */
    }
  }
  static from(...disposables: Array<{ dispose(): unknown }>): Disposable {
    return new Disposable(() => {
      for (const d of disposables) {
        try {
          d?.dispose?.();
        } catch {
          /* ignore */
        }
      }
    });
  }
}

class EventEmitter<T = unknown> {
  private listeners = new Set<(e: T) => unknown>();
  readonly event = (listener: (e: T) => unknown, thisArgs?: unknown, disposables?: Disposable[]): Disposable => {
    const bound = thisArgs ? listener.bind(thisArgs) : listener;
    this.listeners.add(bound);
    const d = new Disposable(() => this.listeners.delete(bound));
    disposables?.push(d);
    return d;
  };
  fire(data: T): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(data);
      } catch (err) {
        console.error('[ExtHost] Event listener error:', err);
      }
    }
  }
  dispose(): void {
    this.listeners.clear();
  }
}

class Uri {
  readonly scheme: string;
  readonly authority: string;
  readonly path: string;
  readonly query: string;
  readonly fragment: string;

  constructor(scheme: string, authority: string, uriPath: string, query = '', fragment = '') {
    this.scheme = scheme;
    this.authority = authority;
    this.path = uriPath;
    this.query = query;
    this.fragment = fragment;
  }

  get fsPath(): string {
    return this.scheme === 'file' ? path.normalize(this.path) : this.path;
  }

  toString(): string {
    if (this.scheme === 'file') return `file://${this.path}`;
    const q = this.query ? `?${this.query}` : '';
    const f = this.fragment ? `#${this.fragment}` : '';
    return `${this.scheme}://${this.authority}${this.path}${q}${f}`;
  }

  toJSON(): Record<string, string> {
    return {
      scheme: this.scheme,
      authority: this.authority,
      path: this.path,
      query: this.query,
      fragment: this.fragment,
    };
  }

  with(change: { scheme?: string; authority?: string; path?: string; query?: string; fragment?: string }): Uri {
    return new Uri(
      change.scheme ?? this.scheme,
      change.authority ?? this.authority,
      change.path ?? this.path,
      change.query ?? this.query,
      change.fragment ?? this.fragment,
    );
  }

  static file(filePath: string): Uri {
    return new Uri('file', '', path.resolve(filePath).replace(/\\/g, '/'));
  }

  static parse(value: string): Uri {
    try {
      const u = new URL(value);
      return new Uri(u.protocol.replace(/:$/, ''), u.host, decodeURIComponent(u.pathname), u.search.replace(/^\?/, ''), u.hash.replace(/^#/, ''));
    } catch {
      return Uri.file(value);
    }
  }

  static joinPath(base: Uri, ...pathSegments: string[]): Uri {
    return new Uri(base.scheme, base.authority, path.posix.join(base.path, ...pathSegments), base.query, base.fragment);
  }
}

class Position {
  constructor(public readonly line: number, public readonly character: number) {}
  isEqual(other: Position): boolean {
    return this.line === other.line && this.character === other.character;
  }
  translate(lineDelta = 0, characterDelta = 0): Position {
    return new Position(this.line + lineDelta, this.character + characterDelta);
  }
  with(line?: number, character?: number): Position {
    return new Position(line ?? this.line, character ?? this.character);
  }
}

class Range {
  readonly start: Position;
  readonly end: Position;
  constructor(a: Position | number, b: Position | number, c?: number, d?: number) {
    if (typeof a === 'number' && typeof b === 'number') {
      this.start = new Position(a, b);
      this.end = new Position(c ?? a, d ?? b);
    } else {
      this.start = a as Position;
      this.end = b as Position;
    }
  }
  get isEmpty(): boolean {
    return this.start.isEqual(this.end);
  }
  get isSingleLine(): boolean {
    return this.start.line === this.end.line;
  }
}

class Selection extends Range {
  constructor(public readonly anchor: Position, public readonly active: Position) {
    super(anchor, active);
  }
  get isReversed(): boolean {
    return this.active.line < this.anchor.line || (this.active.line === this.anchor.line && this.active.character < this.anchor.character);
  }
}

class Location {
  constructor(public readonly uri: Uri, public readonly range: Range) {}
}

class MarkdownString {
  value: string;
  isTrusted?: boolean;
  supportHtml?: boolean;
  constructor(value = '', supportThemeIcons = false) {
    this.value = value;
    void supportThemeIcons;
  }
  appendText(value: string): this {
    this.value += value;
    return this;
  }
  appendMarkdown(value: string): this {
    this.value += value;
    return this;
  }
}

class ThemeColor {
  constructor(public readonly id: string) {}
}

class ThemeIcon {
  static readonly File = new ThemeIcon('file');
  static readonly Folder = new ThemeIcon('folder');
  constructor(public readonly id: string, public readonly color?: ThemeColor) {}
}

class TreeItem {
  label?: string;
  collapsibleState?: number;
  command?: unknown;
  tooltip?: string;
  description?: string;
  iconPath?: unknown;
  contextValue?: string;
  constructor(label: string | Uri, collapsibleState = 0) {
    if (typeof label === 'string') this.label = label;
    else this.label = path.basename(label.path);
    this.collapsibleState = collapsibleState;
  }
}

class CodeActionKind {
  static readonly Empty = new CodeActionKind('');
  static readonly QuickFix = new CodeActionKind('quickfix');
  static readonly Refactor = new CodeActionKind('refactor');
  static readonly Source = new CodeActionKind('source');
  static readonly SourceOrganizeImports = new CodeActionKind('source.organizeImports');
  constructor(public readonly value: string) {}
  append(parts: string): CodeActionKind {
    return new CodeActionKind(this.value ? `${this.value}.${parts}` : parts);
  }
}

class CancellationTokenSource {
  readonly token = {
    isCancellationRequested: false,
    onCancellationRequested: new EventEmitter<void>().event,
  };
  cancel(): void {
    this.token.isCancellationRequested = true;
  }
  dispose(): void {
    /* noop */
  }
}

class Memento {
  private data = new Map<string, unknown>();
  keys(): readonly string[] {
    return [...this.data.keys()];
  }
  get<T>(key: string, defaultValue?: T): T | undefined {
    return this.data.has(key) ? (this.data.get(key) as T) : defaultValue;
  }
  async update(key: string, value: unknown): Promise<void> {
    if (value === undefined) this.data.delete(key);
    else this.data.set(key, value);
  }
  setKeysForSync(_keys: readonly string[]): void {
    /* noop */
  }
}

interface ActiveExtensionRecord {
  id: string;
  extensionPath: string;
  manifest: Record<string, unknown>;
  exports: unknown;
  deactivate?: () => unknown;
  context: {
    subscriptions: Array<{ dispose(): unknown }>;
  };
}

const commandRegistry = new Map<string, (...args: unknown[]) => unknown>();
const activeExtensions = new Map<string, ActiveExtensionRecord>();
const webviewViewProviders = new Map<
  string,
  {
    provider: { resolveWebviewView(view: unknown, ctx: unknown, token: unknown): unknown };
    extensionPath?: string;
  }
>();
const webviewMessageEmitters = new Map<string, EventEmitter<unknown>>();
let currentWorkspacePath: string | null = null;

/** VS Code extension ids are case-insensitive. */
function findExtension(id: string): ActiveExtensionRecord | undefined {
  const wanted = id.toLowerCase();
  return [...activeExtensions.values()].find((rec) => rec.id.toLowerCase() === wanted);
}

/** Default value declared in some loaded extension's `contributes.configuration`. */
function configDefault(key: string): unknown {
  for (const rec of activeExtensions.values()) {
    const contributes = rec.manifest.contributes as { configuration?: unknown } | undefined;
    for (const block of [contributes?.configuration ?? []].flat()) {
      const props = (block as { properties?: Record<string, { default?: unknown }> }).properties;
      if (props && Object.hasOwn(props, key)) return structuredClone(props[key].default);
    }
  }
  return undefined;
}
let currentActivatingExtensionPath: string | undefined;
let panelSeq = 1;

function inlineLocalWebviewAssets(html: string, allowedRoot?: string): string {
  const safeRoot = allowedRoot ? path.resolve(allowedRoot) : null;
  const resolveLocalFile = (rawUrl: string): string | null => {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== 'file:') return null;
      const decoded = decodeURIComponent(url.pathname);
      const resolved = path.resolve(decoded);
      if (safeRoot && resolved !== safeRoot && !resolved.startsWith(`${safeRoot}${path.sep}`)) {
        return null;
      }
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
      return resolved;
    } catch {
      return null;
    }
  };

  // Inline <script ... src="file://..."></script>
  let out = html.replace(
    /<script\b([^>]*?)\bsrc=(["'])(file:\/\/[^"']+)\2([^>]*)>\s*<\/script>/gi,
    (match, before: string, _quote: string, fileUrl: string, after: string) => {
      const filePath = resolveLocalFile(fileUrl);
      if (!filePath) return match;
      try {
        const content = fs.readFileSync(filePath, 'utf8').replace(/<\/script/gi, '<\\/script');
        const cleanedAttrs = `${before} ${after}`.replace(/\s+/g, ' ').trim();
        return `<script${cleanedAttrs ? ` ${cleanedAttrs}` : ''}>\n${content}\n</script>`;
      } catch {
        return match;
      }
    },
  );

  // Inline <link ... rel="stylesheet" ... href="file://...">
  out = out.replace(
    /<link\b([^>]*?)\bhref=(["'])(file:\/\/[^"']+)\2([^>]*)>/gi,
    (match, before: string, _quote: string, fileUrl: string, after: string) => {
      if (!/rel=["']stylesheet["']/i.test(`${before} ${after}`)) return match;
      const filePath = resolveLocalFile(fileUrl);
      if (!filePath) return match;
      try {
        const css = fs.readFileSync(filePath, 'utf8').replace(/<\/style/gi, '<\\/style');
        return `<style>\n${css}\n</style>`;
      } catch {
        return match;
      }
    },
  );

  return out;
}

function createWebviewHandle(viewId: string, extensionPath?: string) {
  const receiveEmitter = new EventEmitter<unknown>();
  webviewMessageEmitters.set(viewId, receiveEmitter);
  let htmlContent = '';
  let options: Record<string, unknown> = {};

  return {
    get html() {
      return htmlContent;
    },
    set html(value: string) {
      const rawHtml = String(value ?? '');
      htmlContent = inlineLocalWebviewAssets(rawHtml, extensionPath);
      sendToParent({
        type: 'event',
        event: 'webviewHtml',
        payload: { viewId, html: htmlContent, extensionPath },
      });
    },
    get options() {
      return options;
    },
    set options(value: Record<string, unknown>) {
      options = value ?? {};
    },
    cspSource: "'self' data: blob: https: http: 'unsafe-inline' 'unsafe-eval'",
    asWebviewUri: (uri: Uri) => {
      if (uri.scheme === 'file') {
        return Uri.parse(`file://${uri.path}`);
      }
      return uri;
    },
    postMessage: async (message: unknown) => {
      sendToParent({
        type: 'event',
        event: 'webviewPostMessage',
        payload: { viewId, message },
      });
      return true;
    },
    onDidReceiveMessage: receiveEmitter.event,
  };
}

function createOutputChannel(name: string) {
  const logLevelChange = new EventEmitter<number>();
  return {
    name,
    logLevel: 2,
    onDidChangeLogLevel: logLevelChange.event,
    append: (value: string) => sendToParent({ type: 'event', event: 'log', payload: { level: 'info', args: [`[${name}]`, value] } }),
    appendLine: (value: string) => sendToParent({ type: 'event', event: 'log', payload: { level: 'info', args: [`[${name}]`, value] } }),
    trace: (message: string, ...args: unknown[]) => sendToParent({ type: 'event', event: 'log', payload: { level: 'info', args: [`[${name}:trace]`, message, ...args] } }),
    debug: (message: string, ...args: unknown[]) => sendToParent({ type: 'event', event: 'log', payload: { level: 'info', args: [`[${name}:debug]`, message, ...args] } }),
    info: (message: string, ...args: unknown[]) => sendToParent({ type: 'event', event: 'log', payload: { level: 'info', args: [`[${name}:info]`, message, ...args] } }),
    warn: (message: string, ...args: unknown[]) => sendToParent({ type: 'event', event: 'log', payload: { level: 'info', args: [`[${name}:warn]`, message, ...args] } }),
    error: (message: string | Error, ...args: unknown[]) => sendToParent({ type: 'event', event: 'log', payload: { level: 'error', args: [`[${name}:error]`, message instanceof Error ? message.message : message, ...args] } }),
    replace: () => undefined,
    clear: () => undefined,
    show: () => undefined,
    hide: () => undefined,
    dispose: () => logLevelChange.dispose(),
  };
}

function createWorkspaceFolders() {
  if (!currentWorkspacePath) return undefined;
  return [
    {
      uri: Uri.file(currentWorkspacePath),
      name: path.basename(currentWorkspacePath),
      index: 0,
    },
  ];
}

function createVsCodeShim() {
  const onDidChangeConfiguration = new EventEmitter<{ affectsConfiguration(s: string): boolean }>();
  const onDidChangeWorkspaceFolders = new EventEmitter<{ added: unknown[]; removed: unknown[] }>();
  const onDidOpenTextDocument = new EventEmitter<unknown>();
  const onDidCloseTextDocument = new EventEmitter<unknown>();
  const onDidChangeTextDocument = new EventEmitter<unknown>();
  const onDidSaveTextDocument = new EventEmitter<unknown>();
  const onDidChangeActiveTextEditor = new EventEmitter<unknown>();
  const onDidChangeVisibleTextEditors = new EventEmitter<unknown[]>();

  const configStore = new Map<string, unknown>();

  const workspace = {
    get workspaceFolders() {
      return createWorkspaceFolders();
    },
    get rootPath() {
      return currentWorkspacePath ?? undefined;
    },
    get name() {
      return currentWorkspacePath ? path.basename(currentWorkspacePath) : undefined;
    },
    textDocuments: [] as unknown[],
    isTrusted: true,
    onDidGrantWorkspaceTrust: new EventEmitter<void>().event,
    onDidChangeConfiguration: onDidChangeConfiguration.event,
    onDidChangeWorkspaceFolders: onDidChangeWorkspaceFolders.event,
    onDidOpenTextDocument: onDidOpenTextDocument.event,
    onDidCloseTextDocument: onDidCloseTextDocument.event,
    onDidChangeTextDocument: onDidChangeTextDocument.event,
    onDidSaveTextDocument: onDidSaveTextDocument.event,
    onWillSaveTextDocument: new EventEmitter<unknown>().event,
    onDidCreateFiles: new EventEmitter<unknown>().event,
    onDidDeleteFiles: new EventEmitter<unknown>().event,
    onDidRenameFiles: new EventEmitter<unknown>().event,
    onWillCreateFiles: new EventEmitter<unknown>().event,
    onWillDeleteFiles: new EventEmitter<unknown>().event,
    onWillRenameFiles: new EventEmitter<unknown>().event,
    onDidOpenNotebookDocument: new EventEmitter<unknown>().event,
    onDidCloseNotebookDocument: new EventEmitter<unknown>().event,
    onDidChangeNotebookDocument: new EventEmitter<unknown>().event,
    onDidSaveNotebookDocument: new EventEmitter<unknown>().event,
    getConfiguration: (section?: string) => ({
      get: <T>(key: string, defaultValue?: T): T | undefined => {
        const fullKey = section ? `${section}.${key}` : key;
        if (configStore.has(fullKey)) return configStore.get(fullKey) as T;
        return (configDefault(fullKey) as T | undefined) ?? defaultValue;
      },
      has: (key: string) => configStore.has(section ? `${section}.${key}` : key),
      inspect: (key: string) => {
        const fullKey = section ? `${section}.${key}` : key;
        return { key: fullKey, defaultValue: configDefault(fullKey), globalValue: configStore.get(fullKey) };
      },
      update: async (key: string, value: unknown) => {
        const fullKey = section ? `${section}.${key}` : key;
        configStore.set(fullKey, value);
        onDidChangeConfiguration.fire({ affectsConfiguration: (s: string) => s === section || s === fullKey });
      },
    }),
    getWorkspaceFolder: (uri: Uri) => {
      if (!currentWorkspacePath) return undefined;
      if (uri.fsPath.startsWith(currentWorkspacePath)) {
        return { uri: Uri.file(currentWorkspacePath), name: path.basename(currentWorkspacePath), index: 0 };
      }
      return undefined;
    },
    asRelativePath: (pathOrUri: string | Uri) => {
      const p = typeof pathOrUri === 'string' ? pathOrUri : pathOrUri.fsPath;
      if (currentWorkspacePath && p.startsWith(currentWorkspacePath)) {
        return path.relative(currentWorkspacePath, p).replace(/\\/g, '/');
      }
      return p;
    },
    createFileSystemWatcher: () => ({
      onDidCreate: new EventEmitter<Uri>().event,
      onDidChange: new EventEmitter<Uri>().event,
      onDidDelete: new EventEmitter<Uri>().event,
      dispose: () => undefined,
    }),
    registerTextDocumentContentProvider: () => new Disposable(),
    registerFileSystemProvider: () => new Disposable(),
    openTextDocument: async (target: string | Uri) => {
      const filePath = typeof target === 'string' ? target : target.fsPath;
      let text = '';
      try {
        text = await fs.promises.readFile(filePath, 'utf8');
      } catch {
        text = '';
      }
      return {
        uri: Uri.file(filePath),
        fileName: filePath,
        languageId: path.extname(filePath).replace(/^\./, '') || 'plaintext',
        getText: () => text,
        lineCount: text.split('\n').length,
        isDirty: false,
        isUntitled: false,
        save: async () => true,
      };
    },
    fs: {
      readFile: async (uri: Uri) => new Uint8Array(await fs.promises.readFile(uri.fsPath)),
      writeFile: async (uri: Uri, content: Uint8Array) => {
        await fs.promises.mkdir(path.dirname(uri.fsPath), { recursive: true });
        await fs.promises.writeFile(uri.fsPath, content);
      },
      stat: async (uri: Uri) => {
        const s = await fs.promises.stat(uri.fsPath);
        return {
          type: s.isDirectory() ? 2 : s.isFile() ? 1 : 0,
          ctime: Math.floor(s.ctimeMs),
          mtime: Math.floor(s.mtimeMs),
          size: s.size,
        };
      },
      readDirectory: async (uri: Uri) => {
        const entries = await fs.promises.readdir(uri.fsPath, { withFileTypes: true });
        return entries.map((e) => [e.name, e.isDirectory() ? 2 : e.isFile() ? 1 : 0]);
      },
      createDirectory: async (uri: Uri) => {
        await fs.promises.mkdir(uri.fsPath, { recursive: true });
      },
      delete: async (uri: Uri, opts?: { recursive?: boolean }) => {
        await fs.promises.rm(uri.fsPath, { recursive: opts?.recursive ?? false, force: true });
      },
      rename: async (src: Uri, dst: Uri) => {
        await fs.promises.rename(src.fsPath, dst.fsPath);
      },
      copy: async (src: Uri, dst: Uri) => {
        await fs.promises.copyFile(src.fsPath, dst.fsPath);
      },
    },
    applyEdit: async () => false,
    findFiles: async () => [],
  };

  const window = {
    activeTextEditor: undefined as unknown,
    visibleTextEditors: [] as unknown[],
    terminals: [] as unknown[],
    activeTerminal: undefined as unknown,
    activeColorTheme: { kind: 2 },
    state: { focused: true },
    onDidChangeActiveTextEditor: onDidChangeActiveTextEditor.event,
    onDidChangeVisibleTextEditors: onDidChangeVisibleTextEditors.event,
    onDidChangeTextEditorSelection: new EventEmitter<unknown>().event,
    onDidChangeTextEditorVisibleRanges: new EventEmitter<unknown>().event,
    onDidChangeTextEditorOptions: new EventEmitter<unknown>().event,
    onDidChangeTextEditorViewColumn: new EventEmitter<unknown>().event,
    onDidChangeActiveColorTheme: new EventEmitter<{ kind: number }>().event,
    onDidChangeWindowState: new EventEmitter<{ focused: boolean }>().event,
    onDidOpenTerminal: new EventEmitter<unknown>().event,
    onDidCloseTerminal: new EventEmitter<unknown>().event,
    onDidChangeActiveTerminal: new EventEmitter<unknown>().event,
    onDidChangeTerminalState: new EventEmitter<unknown>().event,
    onDidWriteTerminalData: new EventEmitter<unknown>().event,
    onDidStartTerminalShellExecution: new EventEmitter<unknown>().event,
    onDidEndTerminalShellExecution: new EventEmitter<unknown>().event,
    activeNotebookEditor: undefined as unknown,
    visibleNotebookEditors: [] as unknown[],
    onDidChangeActiveNotebookEditor: new EventEmitter<unknown>().event,
    onDidChangeVisibleNotebookEditors: new EventEmitter<unknown[]>().event,
    onDidChangeNotebookEditorSelection: new EventEmitter<unknown>().event,
    onDidChangeNotebookEditorVisibleRanges: new EventEmitter<unknown>().event,
    showInformationMessage: async (message: string, ...items: unknown[]) => {
      sendToParent({ type: 'event', event: 'showMessage', payload: { level: 'info', message, items } });
      return undefined;
    },
    showWarningMessage: async (message: string, ...items: unknown[]) => {
      sendToParent({ type: 'event', event: 'showMessage', payload: { level: 'warn', message, items } });
      return undefined;
    },
    showErrorMessage: async (message: string, ...items: unknown[]) => {
      sendToParent({ type: 'event', event: 'showMessage', payload: { level: 'error', message, items } });
      return undefined;
    },
    showQuickPick: async () => undefined,
    showInputBox: async () => undefined,
    showOpenDialog: async () => undefined,
    showSaveDialog: async () => undefined,
    showTextDocument: async () => undefined,
    setStatusBarMessage: (text: string, hideAfterTimeout?: number) => {
      sendToParent({ type: 'event', event: 'statusBar', payload: { text, timeoutMs: hideAfterTimeout ?? 3000 } });
      return new Disposable();
    },
    createStatusBarItem: () => ({
      text: '',
      tooltip: '',
      command: undefined,
      color: undefined,
      backgroundColor: undefined,
      show: () => undefined,
      hide: () => undefined,
      dispose: () => undefined,
    }),
    createOutputChannel: (name: string) => createOutputChannel(name),
    createTerminal: () => ({
      name: 'NexCode',
      sendText: () => undefined,
      show: () => undefined,
      hide: () => undefined,
      dispose: () => undefined,
    }),
    createTreeView: () => ({
      visible: false,
      selection: [],
      onDidChangeSelection: new EventEmitter<unknown>().event,
      onDidChangeVisibility: new EventEmitter<unknown>().event,
      onDidExpandElement: new EventEmitter<unknown>().event,
      onDidCollapseElement: new EventEmitter<unknown>().event,
      reveal: async () => undefined,
      dispose: () => undefined,
    }),
    createWebviewPanel: (viewType: string, title: string, _showOptions?: unknown, panelOptions?: Record<string, unknown>) => {
      const viewId = `panel:${panelSeq++}:${viewType}`;
      const webview = createWebviewHandle(viewId);
      if (panelOptions) webview.options = panelOptions;
      const disposeEmitter = new EventEmitter<void>();
      const viewStateEmitter = new EventEmitter<unknown>();
      sendToParent({
        type: 'event',
        event: 'webviewPanelOpen',
        payload: { viewId, viewType, title },
      });
      return {
        viewType,
        title,
        webview,
        visible: true,
        active: true,
        onDidDispose: disposeEmitter.event,
        onDidChangeViewState: viewStateEmitter.event,
        reveal: () => {
          sendToParent({
            type: 'event',
            event: 'webviewPanelOpen',
            payload: { viewId, viewType, title },
          });
        },
        dispose: () => {
          webviewMessageEmitters.delete(viewId);
          disposeEmitter.fire();
        },
      };
    },
    createTextEditorDecorationType: () => ({ key: 'deco', dispose: () => undefined }),
    registerWebviewViewProvider: (
      viewId: string,
      provider: { resolveWebviewView(view: unknown, ctx: unknown, token: unknown): unknown },
    ) => {
      webviewViewProviders.set(viewId, { provider, extensionPath: currentActivatingExtensionPath });
      sendToParent({
        type: 'event',
        event: 'registerWebviewView',
        payload: { viewId },
      });
      return new Disposable(() => {
        webviewViewProviders.delete(viewId);
        webviewMessageEmitters.delete(viewId);
      });
    },
    registerWebviewPanelSerializer: () => new Disposable(),
    registerTreeDataProvider: () => new Disposable(),
    registerUriHandler: () => new Disposable(),
    registerFileDecorationProvider: () => new Disposable(),
    registerCustomEditorProvider: () => new Disposable(),
    registerTerminalLinkProvider: () => new Disposable(),
    registerTerminalProfileProvider: () => new Disposable(),
    registerQuickDiffProvider: () => new Disposable(),
    registerNotebookCellStatusBarItemProvider: () => new Disposable(),
    registerTerminalCompletionProvider: () => new Disposable(),
    createLanguageStatusItem: (id: string, selector: unknown) => ({
      id,
      selector,
      text: '',
      detail: '',
      busy: false,
      severity: 0,
      command: undefined,
      dispose: () => undefined,
    }),
    createQuickPick: () => ({
      items: [] as unknown[],
      selectedItems: [] as unknown[],
      activeItems: [] as unknown[],
      value: '',
      placeholder: '',
      title: '',
      show: () => undefined,
      hide: () => undefined,
      dispose: () => undefined,
      onDidChangeValue: new EventEmitter<string>().event,
      onDidChangeSelection: new EventEmitter<unknown[]>().event,
      onDidChangeActive: new EventEmitter<unknown[]>().event,
      onDidAccept: new EventEmitter<void>().event,
      onDidHide: new EventEmitter<void>().event,
      onDidTriggerButton: new EventEmitter<unknown>().event,
    }),
    createInputBox: () => ({
      value: '',
      placeholder: '',
      prompt: '',
      title: '',
      password: false,
      show: () => undefined,
      hide: () => undefined,
      dispose: () => undefined,
      onDidChangeValue: new EventEmitter<string>().event,
      onDidAccept: new EventEmitter<void>().event,
      onDidHide: new EventEmitter<void>().event,
      onDidTriggerButton: new EventEmitter<unknown>().event,
    }),
    withProgress: async <T>(_options: unknown, task: (progress: { report: (v: unknown) => void }, token: unknown) => Promise<T>) => {
      const cts = new CancellationTokenSource();
      return task({ report: () => undefined }, cts.token);
    },
    tabGroups: {
      all: [] as unknown[],
      activeTabGroup: { tabs: [] as unknown[], viewColumn: 1, isActive: true, activeTab: undefined },
      onDidChangeTabs: new EventEmitter<unknown>().event,
      onDidChangeTabGroups: new EventEmitter<unknown>().event,
      close: async () => true,
    },
  };

  const commands = {
    registerCommand: (command: string, callback: (...args: unknown[]) => unknown, thisArg?: unknown) => {
      const bound = thisArg ? callback.bind(thisArg) : callback;
      commandRegistry.set(command, bound);
      sendToParent({ type: 'event', event: 'registerCommand', payload: { command } });
      return new Disposable(() => commandRegistry.delete(command));
    },
    registerTextEditorCommand: (command: string, callback: (...args: unknown[]) => unknown) => {
      commandRegistry.set(command, callback);
      sendToParent({ type: 'event', event: 'registerCommand', payload: { command } });
      return new Disposable(() => commandRegistry.delete(command));
    },
    executeCommand: async (command: string, ...args: unknown[]) => {
      const handler = commandRegistry.get(command);
      if (handler) return await handler(...args);
      return undefined;
    },
    getCommands: async () => [...commandRegistry.keys()],
  };

  const env = {
    appName: 'NexCode',
    appRoot: process.cwd(),
    language: 'en',
    machineId: 'nexcode-local',
    sessionId: `session-${process.pid}`,
    uriScheme: 'nexcode',
    shell: process.env.SHELL || '/bin/bash',
    remoteName: undefined,
    uiKind: 1,
    isTelemetryEnabled: false,
    isNewAppInstall: false,
    logLevel: 2,
    onDidChangeTelemetryEnabled: new EventEmitter<boolean>().event,
    onDidChangeShell: new EventEmitter<string>().event,
    onDidChangeLogLevel: new EventEmitter<number>().event,
    createTelemetryLogger: () => ({
      isUsageEnabled: false,
      isErrorsEnabled: false,
      onDidChangeEnableStates: new EventEmitter<unknown>().event,
      logUsage: () => undefined,
      logError: () => undefined,
      dispose: () => undefined,
    }),
    clipboard: {
      readText: async () => '',
      writeText: async () => undefined,
    },
    openExternal: async () => true,
    asExternalUri: async (uri: Uri) => uri,
  };

  const extensions = {
    get all() {
      return [...activeExtensions.values()].map((rec) => ({
        id: rec.id,
        extensionUri: Uri.file(rec.extensionPath),
        extensionPath: rec.extensionPath,
        isActive: true,
        packageJSON: rec.manifest,
        exports: rec.exports,
        extensionKind: 1,
        activate: async () => rec.exports,
      }));
    },
    getExtension: (id: string) => {
      const rec = findExtension(id);
      if (!rec) return undefined;
      return {
        id: rec.id,
        extensionUri: Uri.file(rec.extensionPath),
        extensionPath: rec.extensionPath,
        isActive: true,
        packageJSON: rec.manifest,
        exports: rec.exports,
        extensionKind: 1,
        activate: async () => rec.exports,
      };
    },
    onDidChange: new EventEmitter<void>().event,
  };

  const languages = {
    getLanguages: async () => ['plaintext', 'javascript', 'typescript', 'python', 'json', 'html', 'css', 'markdown'],
    createDiagnosticCollection: (name?: string) => ({
      name: name ?? 'default',
      set: () => undefined,
      delete: () => undefined,
      clear: () => undefined,
      forEach: () => undefined,
      get: () => undefined,
      has: () => false,
      dispose: () => undefined,
    }),
    registerCodeActionsProvider: () => new Disposable(),
    registerCompletionItemProvider: () => new Disposable(),
    registerHoverProvider: () => new Disposable(),
    registerDefinitionProvider: () => new Disposable(),
    registerReferenceProvider: () => new Disposable(),
    registerDocumentSymbolProvider: () => new Disposable(),
    registerWorkspaceSymbolProvider: () => new Disposable(),
    registerCodeLensProvider: () => new Disposable(),
    registerDocumentFormattingEditProvider: () => new Disposable(),
    registerDocumentRangeFormattingEditProvider: () => new Disposable(),
    registerRenameProvider: () => new Disposable(),
    registerSignatureHelpProvider: () => new Disposable(),
    registerInlayHintsProvider: () => new Disposable(),
    registerInlineCompletionItemProvider: () => new Disposable(),
    registerFoldingRangeProvider: () => new Disposable(),
    registerColorProvider: () => new Disposable(),
    registerDocumentLinkProvider: () => new Disposable(),
    registerDocumentHighlightProvider: () => new Disposable(),
    registerSelectionRangeProvider: () => new Disposable(),
    registerSemanticTokensProvider: () => new Disposable(),
    registerDocumentSemanticTokensProvider: () => new Disposable(),
    registerDocumentRangeSemanticTokensProvider: () => new Disposable(),
    registerEvaluatableExpressionProvider: () => new Disposable(),
    registerInlineValuesProvider: () => new Disposable(),
    registerCallHierarchyProvider: () => new Disposable(),
    registerTypeHierarchyProvider: () => new Disposable(),
    registerLinkedEditingRangeProvider: () => new Disposable(),
    registerDocumentDropEditProvider: () => new Disposable(),
    registerDocumentPasteEditProvider: () => new Disposable(),
    registerMappedEditsProvider: () => new Disposable(),
    registerNewSymbolNamesProvider: () => new Disposable(),
    createLanguageStatusItem: (id: string, selector: unknown) => ({
      id,
      selector,
      text: '',
      detail: '',
      busy: false,
      severity: 0,
      command: undefined,
      dispose: () => undefined,
    }),
    setLanguageConfiguration: () => new Disposable(),
    setTextDocumentLanguage: async (doc: unknown) => doc,
    match: () => 0,
    getDiagnostics: () => [],
    onDidChangeDiagnostics: new EventEmitter<unknown>().event,
  };

  class Diagnostic {
    constructor(
      public range: Range,
      public message: string,
      public severity: number = 0,
    ) {}
    source?: string;
    code?: string | number | { value: string | number; target: Uri };
    relatedInformation?: unknown[];
    tags?: number[];
  }

  class DiagnosticRelatedInformation {
    constructor(public location: Location, public message: string) {}
  }

  class TextEdit {
    constructor(public range: Range, public newText: string) {}
    static replace(range: Range, newText: string): TextEdit {
      return new TextEdit(range, newText);
    }
    static insert(position: Position, newText: string): TextEdit {
      return new TextEdit(new Range(position, position), newText);
    }
    static delete(range: Range): TextEdit {
      return new TextEdit(range, '');
    }
    static setEndOfLine(_eol: number): TextEdit {
      return new TextEdit(new Range(0, 0, 0, 0), '');
    }
  }

  class WorkspaceEdit {
    private ops: Array<{ type: string; uri: Uri; payload?: unknown }> = [];
    get size(): number {
      return this.ops.length;
    }
    replace(uri: Uri, range: Range, newText: string): void {
      this.ops.push({ type: 'replace', uri, payload: { range, newText } });
    }
    insert(uri: Uri, position: Position, newText: string): void {
      this.ops.push({ type: 'insert', uri, payload: { position, newText } });
    }
    delete(uri: Uri, range: Range): void {
      this.ops.push({ type: 'delete', uri, payload: { range } });
    }
    set(uri: Uri, edits: TextEdit[]): void {
      this.ops.push({ type: 'set', uri, payload: edits });
    }
    createFile(uri: Uri, options?: unknown): void {
      this.ops.push({ type: 'createFile', uri, payload: options });
    }
    deleteFile(uri: Uri, options?: unknown): void {
      this.ops.push({ type: 'deleteFile', uri, payload: options });
    }
    renameFile(oldUri: Uri, newUri: Uri, options?: unknown): void {
      this.ops.push({ type: 'renameFile', uri: oldUri, payload: { newUri, options } });
    }
    has(uri: Uri): boolean {
      return this.ops.some((o) => o.uri.toString() === uri.toString());
    }
    get(_uri: Uri): TextEdit[] {
      return [];
    }
    entries(): Array<[Uri, TextEdit[]]> {
      return [];
    }
  }

  class SnippetString {
    constructor(public value = '') {}
    appendText(s: string): this {
      this.value += s;
      return this;
    }
    appendTabstop(_n?: number): this {
      return this;
    }
    appendPlaceholder(v: string | ((s: SnippetString) => unknown), _n?: number): this {
      if (typeof v === 'string') this.value += v;
      return this;
    }
  }

  class CompletionItem {
    constructor(public label: string | { label: string }, public kind?: number) {}
    insertText?: string | SnippetString;
    detail?: string;
    documentation?: string | MarkdownString;
    sortText?: string;
    filterText?: string;
    range?: Range;
    command?: unknown;
  }

  class CompletionList {
    constructor(public items: CompletionItem[] = [], public isIncomplete = false) {}
  }

  class Hover {
    constructor(public contents: unknown, public range?: Range) {}
  }

  class CodeAction {
    constructor(public title: string, public kind?: CodeActionKind) {}
    edit?: WorkspaceEdit;
    command?: unknown;
    diagnostics?: Diagnostic[];
    isPreferred?: boolean;
  }

  class CodeLens {
    constructor(public range: Range, public command?: unknown) {}
    get isResolved(): boolean {
      return Boolean(this.command);
    }
  }

  class DocumentSymbol {
    children: DocumentSymbol[] = [];
    constructor(
      public name: string,
      public detail: string,
      public kind: number,
      public range: Range,
      public selectionRange: Range,
    ) {}
  }

  class SymbolInformation {
    constructor(
      public name: string,
      public kind: number,
      public containerName: string,
      public location: Location,
    ) {}
  }

  class DocumentLink {
    constructor(public range: Range, public target?: Uri) {}
    tooltip?: string;
  }

  class FoldingRange {
    constructor(public start: number, public end: number, public kind?: number) {}
  }

  class Color {
    constructor(public readonly red: number, public readonly green: number, public readonly blue: number, public readonly alpha: number) {}
  }

  class ColorInformation {
    constructor(public range: Range, public color: Color) {}
  }

  class ColorPresentation {
    constructor(public label: string) {}
  }

  class InlayHint {
    constructor(public position: Position, public label: string | unknown[], public kind?: number) {}
  }

  class RelativePattern {
    constructor(public base: string | Uri | { uri: Uri }, public pattern: string) {}
  }

  class SemanticTokensLegend {
    constructor(public readonly tokenTypes: string[], public readonly tokenModifiers: string[] = []) {}
  }

  class SemanticTokensBuilder {
    push(..._args: unknown[]): void {
      /* noop */
    }
    build(): { data: Uint32Array } {
      return { data: new Uint32Array(0) };
    }
  }

  class FileSystemError extends Error {
    constructor(messageOrUri?: string | Uri, public readonly code = 'Unknown') {
      super(typeof messageOrUri === 'string' ? messageOrUri : messageOrUri?.fsPath ?? code);
      this.name = 'FileSystemError';
    }
    static FileNotFound(msg?: string | Uri) { return new FileSystemError(msg, 'FileNotFound'); }
    static FileExists(msg?: string | Uri) { return new FileSystemError(msg, 'FileExists'); }
    static FileNotADirectory(msg?: string | Uri) { return new FileSystemError(msg, 'FileNotADirectory'); }
    static FileIsADirectory(msg?: string | Uri) { return new FileSystemError(msg, 'FileIsADirectory'); }
    static NoPermissions(msg?: string | Uri) { return new FileSystemError(msg, 'NoPermissions'); }
    static Unavailable(msg?: string | Uri) { return new FileSystemError(msg, 'Unavailable'); }
  }

  class CancellationError extends Error {
    constructor() {
      super('Canceled');
      this.name = 'Canceled';
    }
  }

  class TabInputText { constructor(public readonly uri: Uri) {} }
  class TabInputTextDiff { constructor(public readonly original: Uri, public readonly modified: Uri) {} }
  class TabInputCustom { constructor(public readonly uri: Uri, public readonly viewType: string) {} }
  class TabInputWebview { constructor(public readonly viewType: string) {} }
  class TabInputNotebook { constructor(public readonly uri: Uri, public readonly notebookType: string) {} }
  class ShellExecution { constructor(public commandLine: string, public options?: unknown) {} }
  class ProcessExecution { constructor(public process: string, public args?: string[], public options?: unknown) {} }
  class CustomExecution { constructor(public callback: unknown) {} }
  class Task {
    constructor(
      public definition: unknown,
      public scope: unknown,
      public name: string,
      public source: string,
      public execution?: unknown,
      public problemMatchers?: string | string[],
    ) {}
  }
  class DataTransferItem {
    constructor(public readonly value: unknown) {}
    async asString(): Promise<string> { return String(this.value ?? ''); }
    asFile(): undefined { return undefined; }
  }
  class DataTransfer {
    private map = new Map<string, DataTransferItem>();
    get(mimeType: string) { return this.map.get(mimeType); }
    set(mimeType: string, item: DataTransferItem) { this.map.set(mimeType, item); }
  }
  class NotebookRange { constructor(public readonly start: number, public readonly end: number) {} }
  class NotebookCellData {
    constructor(public kind: number, public value: string, public languageId: string) {}
  }
  class NotebookData { constructor(public cells: NotebookCellData[]) {} }
  class TestMessage { constructor(public message: string | MarkdownString) {} }
  class LanguageModelTextPart { constructor(public value: string) {} }
  class LanguageModelToolCallPart {
    constructor(public callId: string, public name: string, public input: object) {}
  }
  class LanguageModelToolResultPart {
    constructor(public callId: string, public content: unknown[]) {}
  }
  class LanguageModelToolResult { constructor(public content: unknown[]) {} }
  class LanguageModelChatMessage {
    constructor(public role: number, public content: unknown, public name?: string) {}
    static User(content: unknown, name?: string) { return new LanguageModelChatMessage(1, content, name); }
    static Assistant(content: unknown, name?: string) { return new LanguageModelChatMessage(2, content, name); }
  }
  class LanguageModelError extends Error {
    constructor(message?: string, public readonly code?: string) {
      super(message);
      this.name = 'LanguageModelError';
    }
    static NotFound(msg?: string) { return new LanguageModelError(msg, 'NotFound'); }
    static NoPermissions(msg?: string) { return new LanguageModelError(msg, 'NoPermissions'); }
    static Blocked(msg?: string) { return new LanguageModelError(msg, 'Blocked'); }
  }

  const warnedFallbackApis = new Set<string>();
  const warnFallbackApi = (namespace: string, prop: string, kind: 'event' | 'register'): void => {
    const key = `${namespace}.${prop}`;
    if (warnedFallbackApis.has(key)) return;
    warnedFallbackApis.add(key);
    const detail = kind === 'event' ? 'returning no-op Event' : 'returning no-op Disposable';
    const message = `[ExtHost] Unsupported VS Code API fallback: vscode.${key} (${detail})`;
    console.warn(message);
    sendToParent({ type: 'event', event: 'log', payload: { level: 'warn', args: [message] } });
  };

  const withEventFallback = <T extends Record<string, unknown>>(namespace: string, obj: T): T =>
    new Proxy(obj, {
      get(target, prop, receiver) {
        if (prop in target) {
          return Reflect.get(target, prop, receiver);
        }
        if (typeof prop === 'string' && (prop.startsWith('onDid') || prop.startsWith('onWill'))) {
          warnFallbackApi(namespace, prop, 'event');
          const emitter = new EventEmitter<unknown>();
          (target as Record<string, unknown>)[prop] = emitter.event;
          return emitter.event;
        }
        if (typeof prop === 'string' && prop.startsWith('register')) {
          warnFallbackApi(namespace, prop, 'register');
          const stub = () => new Disposable();
          (target as Record<string, unknown>)[prop] = stub;
          return stub;
        }
        return undefined;
      },
    });

  return {
    version: '1.96.0',
    Uri,
    Position,
    Range,
    Selection,
    Location,
    Disposable,
    EventEmitter,
    MarkdownString,
    ThemeColor,
    ThemeIcon,
    TreeItem,
    CodeActionKind,
    CancellationTokenSource,
    CancellationError,
    Diagnostic,
    DiagnosticRelatedInformation,
    TextEdit,
    WorkspaceEdit,
    SnippetString,
    CompletionItem,
    CompletionList,
    Hover,
    CodeAction,
    CodeLens,
    DocumentSymbol,
    SymbolInformation,
    DocumentLink,
    FoldingRange,
    Color,
    ColorInformation,
    ColorPresentation,
    InlayHint,
    RelativePattern,
    SemanticTokensLegend,
    SemanticTokensBuilder,
    FileSystemError,
    TabInputText,
    TabInputTextDiff,
    TabInputCustom,
    TabInputWebview,
    TabInputNotebook,
    ShellExecution,
    ProcessExecution,
    CustomExecution,
    Task,
    DataTransfer,
    DataTransferItem,
    NotebookRange,
    NotebookCellData,
    NotebookData,
    TestMessage,
    LanguageModelTextPart,
    LanguageModelToolCallPart,
    LanguageModelToolResultPart,
    LanguageModelToolResult,
    LanguageModelChatMessage,
    LanguageModelError,
    TaskGroup: { Clean: { id: 'clean' }, Build: { id: 'build' }, Rebuild: { id: 'rebuild' }, Test: { id: 'test' } },
    TaskScope: { Global: 1, Workspace: 2 },
    ShellQuoting: { Escape: 1, Strong: 2, Weak: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    ViewColumn: { Active: -1, Beside: -2, One: 1, Two: 2, Three: 3 },
    ExtensionMode: { Production: 1, Development: 2, Test: 3 },
    ExtensionKind: { UI: 1, Workspace: 2 },
    UIKind: { Desktop: 1, Web: 2 },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
    ProgressLocation: { SourceControl: 1, Window: 10, Notification: 15 },
    FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
    FileChangeType: { Changed: 1, Created: 2, Deleted: 3 },
    EndOfLine: { LF: 1, CRLF: 2 },
    OverviewRulerLane: { Left: 1, Center: 2, Right: 4, Full: 7 },
    TextEditorRevealType: { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 },
    TextEditorLineNumbersStyle: { Off: 0, On: 1, Relative: 2, Interval: 3 },
    TextEditorCursorStyle: { Line: 1, Block: 2, Underline: 3, LineThin: 4, BlockOutline: 5, UnderlineThin: 6 },
    TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: 3 },
    TextDocumentSaveReason: { Manual: 1, AfterDelay: 2, FocusOut: 3 },
    TextDocumentChangeReason: { Undo: 1, Redo: 2 },
    DecorationRangeBehavior: { OpenOpen: 0, ClosedClosed: 1, OpenClosed: 2, ClosedOpen: 3 },
    QuickInputButtons: { Back: { tooltip: 'Back' } },
    QuickPickItemKind: { Separator: -1, Default: 0 },
    InputBoxValidationSeverity: { Info: 1, Warning: 2, Error: 3 },
    SymbolKind: {
      File: 0, Module: 1, Namespace: 2, Package: 3, Class: 4, Method: 5, Property: 6, Field: 7,
      Constructor: 8, Enum: 9, Interface: 10, Function: 11, Variable: 12, Constant: 13, String: 14,
      Number: 15, Boolean: 16, Array: 17, Object: 18, Key: 19, Null: 20, EnumMember: 21,
      Struct: 22, Event: 23, Operator: 24, TypeParameter: 25,
    },
    CompletionItemKind: {
      Text: 0, Method: 1, Function: 2, Constructor: 3, Field: 4, Variable: 5, Class: 6, Interface: 7,
      Module: 8, Property: 9, Unit: 10, Value: 11, Enum: 12, Keyword: 13, Snippet: 14, Color: 15,
      File: 16, Reference: 17, Folder: 18, EnumMember: 19, Constant: 20, Struct: 21, Event: 22,
      Operator: 23, TypeParameter: 24, User: 25, Issue: 26,
    },
    CompletionItemTag: { Deprecated: 1 },
    CompletionTriggerKind: { Invoke: 0, TriggerCharacter: 1, TriggerForIncompleteCompletions: 2 },
    DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
    FoldingRangeKind: { Comment: 1, Imports: 2, Region: 3 },
    InlayHintKind: { Type: 1, Parameter: 2 },
    SignatureHelpTriggerKind: { Invoke: 1, TriggerCharacter: 2, ContentChange: 3 },
    IndentAction: { None: 0, Indent: 1, IndentOutdent: 2, Outdent: 3 },
    CodeActionTriggerKind: { Invoke: 1, Automatic: 2 },
    NotebookCellKind: { Markup: 1, Code: 2 },
    NotebookEditorRevealType: { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 },
    TerminalLocation: { Panel: 1, Editor: 2 },
    LogLevel: { Off: 0, Trace: 1, Debug: 2, Info: 3, Warning: 4, Error: 5 },
    EnvironmentVariableMutatorType: { Replace: 1, Append: 2, Prepend: 3 },
    TestRunProfileKind: { Run: 1, Debug: 2, Coverage: 3 },
    SourceControlInputBoxValidationType: { Error: 0, Warning: 1, Information: 2 },
    CommentThreadCollapsibleState: { Collapsed: 0, Expanded: 1 },
    CommentMode: { Editing: 0, Preview: 1 },
    LanguageModelChatMessageRole: { User: 1, Assistant: 2 },
    commands: withEventFallback('commands', commands),
    window: withEventFallback('window', window),
    workspace: withEventFallback('workspace', workspace),
    env: withEventFallback('env', env),
    extensions: withEventFallback('extensions', extensions),
    languages: withEventFallback('languages', languages),
    authentication: withEventFallback('authentication', {
      getSession: async () => undefined,
      registerAuthenticationProvider: () => new Disposable(),
      onDidChangeSessions: new EventEmitter<unknown>().event,
    }),
    tasks: withEventFallback('tasks', {
      registerTaskProvider: () => new Disposable(),
      fetchTasks: async () => [],
      executeTask: async () => undefined,
      onDidStartTask: new EventEmitter<unknown>().event,
      onDidEndTask: new EventEmitter<unknown>().event,
    }),
    debug: withEventFallback('debug', {
      activeDebugSession: undefined,
      registerDebugConfigurationProvider: () => new Disposable(),
      registerDebugAdapterDescriptorFactory: () => new Disposable(),
      onDidStartDebugSession: new EventEmitter<unknown>().event,
      onDidTerminateDebugSession: new EventEmitter<unknown>().event,
    }),
    scm: withEventFallback('scm', {
      createSourceControl: () => ({
        inputBox: { value: '', placeholder: '' },
        createResourceGroup: () => ({ resourceStates: [], dispose: () => undefined }),
        dispose: () => undefined,
      }),
    }),
    comments: withEventFallback('comments', {
      createCommentController: () => ({ dispose: () => undefined }),
    }),
    tests: withEventFallback('tests', {
      createTestController: () => ({ dispose: () => undefined }),
    }),
    l10n: {
      t: (message: string, ...args: unknown[]) => {
        let out = message;
        args.forEach((arg, idx) => {
          out = out.replace(`{${idx}}`, String(arg));
        });
        return out;
      },
      bundle: undefined,
      uri: undefined,
    },
    notebooks: withEventFallback('notebooks', {
      registerNotebookSerializer: () => new Disposable(),
      createNotebookController: () => ({ dispose: () => undefined }),
      registerNotebookCellStatusBarItemProvider: () => new Disposable(),
    }),
    chat: withEventFallback('chat', {
      createChatParticipant: () => ({ dispose: () => undefined }),
    }),
    lm: withEventFallback('lm', {
      selectChatModels: async () => [],
      registerTool: () => new Disposable(),
      registerMcpServerDefinitionProvider: () => new Disposable(),
    }),
  };
}

const vscodeShim = createVsCodeShim();

// Hook Node.js Module._load so any `require('vscode')` inside loaded extensions gets our shim.
const moduleInternal = Module as unknown as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};
const originalLoad = moduleInternal._load;
moduleInternal._load = function patchedLoad(request: string, parent: unknown, isMain: boolean) {
  if (request === 'vscode') {
    return vscodeShim;
  }
  return originalLoad.call(this, request, parent, isMain);
};

function createExtensionContext(id: string, extensionPath: string, manifest: Record<string, unknown>) {
  const storageBase = path.join(os.homedir(), '.nexcode', 'extension-storage', id.replace(/[^a-zA-Z0-9._-]/g, '_'));
  const globalStorageUri = Uri.file(path.join(storageBase, 'global'));
  const storageUri = Uri.file(path.join(storageBase, 'workspace'));
  const logUri = Uri.file(path.join(storageBase, 'logs'));
  const extensionUri = Uri.file(extensionPath);
  const secretsMap = new Map<string, string>();
  const secretsEmitter = new EventEmitter<{ key: string }>();

  return {
    subscriptions: [] as Array<{ dispose(): unknown }>,
    extensionPath,
    extensionUri,
    globalStoragePath: globalStorageUri.fsPath,
    globalStorageUri,
    storagePath: storageUri.fsPath,
    storageUri,
    logPath: logUri.fsPath,
    logUri,
    extensionMode: 1,
    workspaceState: new Memento(),
    globalState: new Memento(),
    environmentVariableCollection: {
      persistent: false,
      description: '',
      replace: () => undefined,
      append: () => undefined,
      prepend: () => undefined,
      get: () => undefined,
      forEach: () => undefined,
      delete: () => undefined,
      clear: () => undefined,
      getScoped: () => ({}),
    },
    secrets: {
      get: async (key: string) => secretsMap.get(key),
      store: async (key: string, value: string) => {
        secretsMap.set(key, value);
        secretsEmitter.fire({ key });
      },
      delete: async (key: string) => {
        secretsMap.delete(key);
        secretsEmitter.fire({ key });
      },
      onDidChange: secretsEmitter.event,
    },
    asAbsolutePath: (relativePath: string) => path.join(extensionPath, relativePath),
    extension: {
      id,
      extensionUri,
      extensionPath,
      isActive: true,
      packageJSON: manifest,
      exports: undefined,
      extensionKind: 1,
    },
    languageModelAccessInformation: {
      onDidChange: new EventEmitter<void>().event,
      canSendRequest: () => false,
    },
  };
}

async function handleActivate(msg: HostRequest): Promise<{ commands: string[] }> {
  const id = msg.id ?? '';
  const extensionPath = msg.extensionPath ?? '';
  const mainPath = msg.mainPath ?? '';
  const manifest = msg.manifest ?? {};

  if (msg.workspacePath !== undefined) {
    currentWorkspacePath = msg.workspacePath;
  }

  if (!id || !mainPath) {
    throw new Error('Missing extension id or main entry point');
  }

  const context = createExtensionContext(id, extensionPath, manifest);
  const beforeCommands = new Set(commandRegistry.keys());

  // Register before loading: extensions may look themselves up while their module is evaluated.
  const record: ActiveExtensionRecord = { id, extensionPath, manifest, exports: undefined, context };
  activeExtensions.set(id, record);

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(mainPath) as {
      activate?: (ctx: unknown) => unknown;
      deactivate?: () => unknown;
      default?: { activate?: (ctx: unknown) => unknown; deactivate?: () => unknown };
    };
    const activateFn = typeof mod?.activate === 'function' ? mod.activate : mod?.default?.activate;
    record.deactivate = typeof mod?.deactivate === 'function' ? mod.deactivate : mod?.default?.deactivate;

    if (typeof activateFn === 'function') {
      const prevExtPath = currentActivatingExtensionPath;
      currentActivatingExtensionPath = extensionPath;
      try {
        record.exports = await activateFn(context);
      } finally {
        currentActivatingExtensionPath = prevExtPath;
      }
    }
  } catch (error) {
    activeExtensions.delete(id);
    throw error;
  }

  const registeredCommands = [...commandRegistry.keys()].filter((c) => !beforeCommands.has(c));
  return { commands: registeredCommands };
}

async function handleDeactivate(id: string): Promise<void> {
  const rec = activeExtensions.get(id);
  if (!rec) return;
  activeExtensions.delete(id);
  try {
    await rec.deactivate?.();
  } catch {
    /* ignore */
  }
  for (const d of rec.context.subscriptions) {
    try {
      d?.dispose?.();
    } catch {
      /* ignore */
    }
  }
}

process.on('message', (raw: HostRequest) => {
  void (async () => {
    try {
      if (raw.type === 'activate') {
        const result = await handleActivate(raw);
        sendToParent({ type: 'response', reqId: raw.reqId, ok: true, result });
      } else if (raw.type === 'deactivate') {
        await handleDeactivate(raw.id ?? '');
        sendToParent({ type: 'response', reqId: raw.reqId, ok: true });
      } else if (raw.type === 'executeCommand') {
        const handler = commandRegistry.get(raw.command ?? '');
        if (!handler) throw new Error(`Command not found in Extension Host: ${raw.command}`);
        const result = await handler(...(raw.args ?? []));
        sendToParent({ type: 'response', reqId: raw.reqId, ok: true, result });
      } else if (raw.type === 'resolveWebviewView') {
        const viewId = raw.viewId ?? '';
        const entry = webviewViewProviders.get(viewId);
        if (!entry) {
          throw new Error(`No WebviewViewProvider registered for '${viewId}'`);
        }
        const webview = createWebviewHandle(viewId, entry.extensionPath);
        const cts = new CancellationTokenSource();
        const webviewView = {
          viewType: viewId,
          webview,
          title: viewId,
          description: '',
          visible: true,
          onDidDispose: new EventEmitter<void>().event,
          onDidChangeVisibility: new EventEmitter<void>().event,
          show: () => undefined,
        };
        await entry.provider.resolveWebviewView(webviewView, { state: undefined }, cts.token);
        sendToParent({
          type: 'response',
          reqId: raw.reqId,
          ok: true,
          result: { viewId, html: webview.html },
        });
      } else if (raw.type === 'webviewMessage') {
        const viewId = raw.viewId ?? '';
        const emitter = webviewMessageEmitters.get(viewId);
        if (emitter) {
          emitter.fire(raw.message);
        }
        sendToParent({ type: 'response', reqId: raw.reqId, ok: true });
      } else if (raw.type === 'shutdown') {
        for (const id of [...activeExtensions.keys()]) {
          await handleDeactivate(id);
        }
        sendToParent({ type: 'response', reqId: raw.reqId, ok: true });
        process.exit(0);
      }
    } catch (error) {
      sendToParent({
        type: 'response',
        reqId: raw.reqId,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();
});
