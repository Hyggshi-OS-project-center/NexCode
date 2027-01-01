import { registerExtensionWallpapers, removeExtensionWallpapers } from '../wallpaper/extensionWallpapers';
/**
 * Loads .vsix convenience store extensions from the workspace.
 */
import { unzipSync, strFromU8 } from 'fflate';
import { initExtHostEventBridge } from './ExtHostWebviewBridge';
import {
  deleteWebExtensionPackage,
  isWebExtensionPath,
  listWebExtensionPackages,
  readWebExtensionPackage,
  saveWebExtensionPackage,
} from './webExtensionStorage';
import type { LoadedColorTheme } from '../../../shared/colorTheme';
import { parseVsCodeColorTheme } from '../../../shared/colorTheme';
import type { LoadedIconTheme } from '../../../shared/iconTheme';
import {
  buildIconThemeResolvedPaths,
  encodeIconAssetBytes,
  parseIconThemeJson,
} from '../../../shared/iconTheme';
import type {
  VsixExtensionManifest,
  VsixIconThemeContribution,
  VsixThemeContribution,
} from '../../../shared/vsix';
import {
  bytesToDataUrl,
  extractZipIconDataUrl,
  getImageMimeType,
  isSafeRelativeAssetPath,
  isVsixFile,
  isZipBytes,
  MAX_EXTENSION_ICON_BYTES,
  parseVsixManifest,
  resolveZipEntry,
} from '../../../shared/vsix';
import { joinPath } from '../../utils/pathUtils';
import type { ExtensionContext, NexusPlugin, PluginHost } from './PluginHost';

export interface ResolvedActivityBarItem {
  id: string;
  title: string;
  iconUrl: string | null;
  extensionId: string;
  extensionName: string;
  views: Array<{ id: string; name: string; type?: string }>;
}

export interface InstalledVsixExtension {
  path: string;
  /** All package files on disk belonging to this extension ID (handles duplicate installs). */
  paths: string[];
  manifest: VsixExtensionManifest;
  plugin: NexusPlugin;
  iconUrl: string | null;
  iconThemes: LoadedIconTheme[];
  colorThemes: LoadedColorTheme[];
  activityBarItems: ResolvedActivityBarItem[];
  scope: 'global' | 'workspace';
}

export interface UninstallExtensionResult {
  extensionId: string;
  removedPaths: string[];
  removedIconThemeIds: string[];
  removedColorThemeIds: string[];
  removedThemeId: string | null;
}

const EXTENSION_DIRS = ['.nexcode/extensions', '.nexus/extensions'];

export class VsixExtensionStore {
  private installed = new Map<string, InstalledVsixExtension>();
  private iconThemes = new Map<string, LoadedIconTheme>();
  private colorThemes = new Map<string, LoadedColorTheme>();
  private themeStyleElements = new Map<string, HTMLStyleElement>();
  private activeColorThemeStyle: HTMLStyleElement | null = null;
  private activeThemeId: string | null = null;
  private onThemeApplied?: (themeId: string) => void;
  private host: PluginHost | null = null;
  private currentScanScope: 'global' | 'workspace' = 'global';

  constructor(onThemeApplied?: (themeId: string) => void) {
    this.onThemeApplied = onThemeApplied;
  }

  getExtensions(): InstalledVsixExtension[] {
    return [...this.installed.values()];
  }

  getActivityBarItems(): ResolvedActivityBarItem[] {
    const items: ResolvedActivityBarItem[] = [];
    for (const ext of this.installed.values()) {
      items.push(...ext.activityBarItems);
    }
    return items;
  }

  getColorThemes(): LoadedColorTheme[] {
    return [...this.colorThemes.values()];
  }

  getColorTheme(id: string | undefined): LoadedColorTheme | null {
    if (!id) return null;
    return this.colorThemes.get(id) ?? null;
  }

  applyColorThemeCss(theme: LoadedColorTheme | null): void {
    this.activeColorThemeStyle?.remove();
    this.activeColorThemeStyle = null;
    if (!theme) return;
    const style = document.createElement('style');
    style.id = 'nexcode-active-color-theme';
    const declarations = Object.entries(theme.cssVars)
      .map(([k, v]) => `  ${k}: ${v};`)
      .join('\n');
    const escapedId = theme.id.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    style.textContent = `[data-theme="${escapedId}"] {\n${declarations}\n}`;
    document.head.appendChild(style);
    this.activeColorThemeStyle = style;
  }

  getIconThemes(): LoadedIconTheme[] {
    return [...this.iconThemes.values()];
  }

  getIconTheme(id: string | undefined): LoadedIconTheme | null {
    if (!id || id === 'default') return null;
    return this.iconThemes.get(id) ?? null;
  }

  /** Read README.md and CHANGELOG.md directly from an installed extension package (offline-capable). */
  async getExtensionDocs(extensionId: string): Promise<{ readme: string | null; changelog: string | null }> {
    const entry = this.installed.get(extensionId);
    if (!entry) return { readme: null, changelog: null };

    const readMarkdownFromZip = (files: Record<string, Uint8Array>, names: string[]): string | null => {
      const normalized = new Map<string, Uint8Array>();
      for (const [rawKey, data] of Object.entries(files)) {
        const clean = rawKey.replace(/\\/g, '/').replace(/^\.\/+/, '');
        normalized.set(clean.toLowerCase(), data);
      }
      const prefixes = [entry.manifest.baseDir ?? '', 'extension/', ''];
      for (const prefix of prefixes) {
        const p = prefix.replace(/\\/g, '/').replace(/^\.\/+/, '').toLowerCase();
        for (const name of names) {
          const hit = normalized.get(`${p}${name.toLowerCase()}`);
          if (hit) return strFromU8(hit);
        }
      }
      return null;
    };

    try {
      const raw = isWebExtensionPath(entry.path)
        ? await readWebExtensionPackage(entry.path)
        : await window.electronAPI.readFileBinary(entry.path);
      if (raw && isZipBytes(raw)) {
        const zipFiles = unzipSync(raw);
        return {
          readme: readMarkdownFromZip(zipFiles, ['README.md', 'README.MD', 'readme.md', 'README.markdown', 'README']),
          changelog: readMarkdownFromZip(zipFiles, ['CHANGELOG.md', 'CHANGELOG.MD', 'changelog.md', 'CHANGELOG']),
        };
      }

      const baseDir = entry.path.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
      const readSibling = async (names: string[]): Promise<string | null> => {
        for (const name of names) {
          const p = joinPath(baseDir, name);
          try {
            if (await window.electronAPI.exists(p)) {
              return await window.electronAPI.readFile(p);
            }
          } catch {
            continue;
          }
        }
        return null;
      };

      const [readme, changelog] = await Promise.all([
        readSibling(['README.md', 'readme.md']),
        readSibling(['CHANGELOG.md', 'changelog.md']),
      ]);
      return { readme, changelog };
    } catch {
      return { readme: null, changelog: null };
    }
  }

  /**
   * Load extensions from the global, per-user extensions directory.
   * This mirrors VSCode's model: extensions are installed once for the
   * user and stay active across every workspace — they are NOT tied to
   * a project folder, and no `.nexcode/extensions` folder is required.
   * Call this once at app startup.
   */
  async loadGlobalExtensions(host: PluginHost): Promise<void> {
    this.host = host;

    if (window.electronAPI.isWeb) {
      try {
        const stored = await listWebExtensionPackages();
        for (const item of stored) {
          try {
            const bytes = await readWebExtensionPackage(item.path);
            if (!bytes) continue;
            await this.installFromBytes(bytes, item.path, host, 'global');
          } catch (err) {
            console.warn(`[VsixExtensionStore] Removing broken web extension "${item.name}":`, err);
            await host.unregister(item.name).catch(() => undefined);
            await deleteWebExtensionPackage(item.path).catch(() => undefined);
          }
        }
      } catch (err) {
        console.warn('[VsixExtensionStore] Could not load web extensions from IndexedDB:', err);
      }
      return;
    }

    const dir = await window.electronAPI.getExtensionsPath();
    await this.scanDir(dir, host);

    // Back-compat: still pick up any extensions a user already dropped
    // into a workspace-local `.nexcode/extensions` folder, if one is
    // open, but this is opportunistic — not required for extensions
    // to work, and never causes the section to show "no extensions".
    if (this.workspacePath) {
      await this.scanLegacyWorkspaceDirs(this.workspacePath, host);
    }
  }

  private workspacePath: string | null = null;

  /**
   * Optional: also pick up extensions from legacy workspace-local folders
   * for projects that pre-date the global extensions directory. This is
   * additive only and never required.
   */
  async scanWorkspace(workspacePath: string, host: PluginHost): Promise<void> {
    this.workspacePath = workspacePath;
    this.host = host;
    await this.scanLegacyWorkspaceDirs(workspacePath, host);
  }

  private async scanLegacyWorkspaceDirs(workspacePath: string, host: PluginHost): Promise<void> {
    for (const rel of EXTENSION_DIRS) {
      const dir = joinPath(workspacePath, rel);
      if (!(await window.electronAPI.exists(dir))) continue;
      await this.scanDir(dir, host, 'workspace');
    }
  }

  private async scanDir(
    dir: string,
    host: PluginHost,
    scope: 'global' | 'workspace' = 'global',
  ): Promise<void> {
    if (!(await window.electronAPI.exists(dir))) return;
    const entries = await window.electronAPI.readDir(dir, { showHidden: true });
    for (const entry of entries) {
      if (!entry.isDirectory && isVsixFile(entry.name)) {
        try {
          await this.installFromPath(entry.path, host, scope);
        } catch (err) {
          if (scope === 'global' && typeof window.electronAPI.uninstallExtensionFile === 'function') {
            console.warn(`[VsixExtensionStore] Removing broken global extension "${entry.path}":`, err);
            await window.electronAPI.uninstallExtensionFile(entry.path).catch(() => undefined);
          } else {
            console.warn(`[VsixExtensionStore] Skipping "${entry.path}":`, err);
          }
        }
      }
    }
  }

  /**
   * Uninstall an extension: deactivate it, drop its themes/icon themes,
   * delete the package file, and remove it from the installed registry.
   */
  async uninstallExtension(extensionId: string, host: PluginHost): Promise<UninstallExtensionResult> {
    const entry = this.installed.get(extensionId);
    if (!entry) {
      throw new Error(`Extension is not installed: ${extensionId}`);
    }
    const targets = [...new Set(entry.paths.length > 0 ? entry.paths : [entry.path])];
    const errors: string[] = [];
    const removedPaths: string[] = [];
    for (const targetPath of targets) {
      try {
        if (isWebExtensionPath(targetPath)) {
          await deleteWebExtensionPackage(targetPath);
        } else {
          if (typeof window.electronAPI.uninstallExtensionFile !== 'function') {
            throw new Error('Uninstall IPC is unavailable. Please fully restart NexCode IDE.');
          }
          await window.electronAPI.uninstallExtensionFile(targetPath, this.workspacePath ?? undefined);
        }
        removedPaths.push(targetPath);
      } catch (err) {
        errors.push(`${targetPath}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (errors.length > 0) {
      throw new Error(errors.join('\n'));
    }

    await host.unregister(extensionId);
    removeExtensionWallpapers(extensionId);

    const removedIconThemeIds: string[] = [];
    for (const [themeId, theme] of this.iconThemes) {
      if (theme.extensionId === extensionId) {
        this.iconThemes.delete(themeId);
        removedIconThemeIds.push(themeId);
      }
    }

    const removedColorThemeIds: string[] = [];
    for (const [themeId, theme] of this.colorThemes) {
      if (theme.extensionId === extensionId) {
        this.colorThemes.delete(themeId);
        removedColorThemeIds.push(themeId);
      }
    }

    let removedThemeId: string | null = null;
    const cssThemeId = entry.manifest.theme?.trim();
    if (cssThemeId) {
      this.themeStyleElements.get(cssThemeId)?.remove();
      this.themeStyleElements.delete(cssThemeId);
      if (this.activeThemeId === cssThemeId) {
        this.activeThemeId = null;
        removedThemeId = cssThemeId;
      }
    }

    this.installed.delete(extensionId);
    return { extensionId, removedPaths, removedIconThemeIds, removedColorThemeIds, removedThemeId };
  }

  /**
   * Install flow used by the "Install Extension..." button: copies the
   * chosen file into the global extensions directory and activates it
   * immediately, without needing a workspace folder to be open at all.
   */
  async installExtension(sourcePath: string): Promise<InstalledVsixExtension> {
    if (!this.host) {
      throw new Error('Extension host is not ready yet');
    }
    const destPath = await window.electronAPI.installExtensionFile(sourcePath);
    try {
      await this.installFromPath(destPath, this.host);
    } catch (err) {
      await window.electronAPI.uninstallExtensionFile(destPath).catch(() => {});
      throw err;
    }
    const installedId = [...this.installed.entries()].find(([, v]) => v.path === destPath)?.[0];
    const result = installedId ? this.installed.get(installedId) : undefined;
    if (!result) {
      throw new Error('Extension installed but could not be found afterwards');
    }
    return result;
  }


  /**
   * Web install flow: persists a .vsix / .hsixet / .hsiext package in IndexedDB
   * and activates it immediately in the browser without requiring Electron IPC.
   */
  async installWebExtension(name: string, bytes: Uint8Array): Promise<InstalledVsixExtension> {
    if (!this.host) {
      throw new Error('Extension host is not ready yet');
    }
    const storagePath = await saveWebExtensionPackage(name, bytes);
    try {
      await this.installFromBytes(bytes, storagePath, this.host, 'global');
    } catch (err) {
      await deleteWebExtensionPackage(storagePath).catch(() => {});
      throw err;
    }
    const installedId = [...this.installed.entries()].find(([, v]) => v.path === storagePath)?.[0];
    const result = installedId ? this.installed.get(installedId) : undefined;
    if (!result) {
      throw new Error('Extension installed but could not be found afterwards');
    }
    return result;
  }

  async installFromPath(
    vsixPath: string,
    host: PluginHost,
    scope: 'global' | 'workspace' = this.currentScanScope,
  ): Promise<void> {
    const raw = await window.electronAPI.readFileBinary(vsixPath);
    await this.installFromBytes(raw, vsixPath, host, scope);
  }

  async installFromBytes(
    raw: Uint8Array,
    vsixPath: string,
    host: PluginHost,
    scope: 'global' | 'workspace' = this.currentScanScope,
  ): Promise<void> {
    const manifest = parseVsixManifest(raw, vsixPath);
    const zipFiles = isZipBytes(raw) ? unzipSync(raw) : null;

    const previous = this.installed.get(manifest.id);
    if (previous) {
      await previous.plugin.deactivate?.();
      for (const [themeId, theme] of this.iconThemes) {
        if (theme.extensionId === manifest.id) {
          this.iconThemes.delete(themeId);
        }
      }
      for (const [themeId, theme] of this.colorThemes) {
        if (theme.extensionId === manifest.id) {
          this.colorThemes.delete(themeId);
        }
      }
    }

    const iconUrl = await this.resolveIconUrl(manifest, zipFiles, vsixPath);
    const iconThemes = await this.loadIconThemes(manifest, zipFiles, vsixPath);
    const colorThemes = await this.loadColorThemes(manifest, zipFiles, vsixPath);
    const activityBarItems = this.resolveActivityBarItems(manifest, zipFiles, iconUrl);
    const wallpaperCount = registerExtensionWallpapers(
      manifest.id,
      (manifest.contributes as { wallpapers?: unknown } | undefined)?.wallpapers,
      zipFiles,
      manifest.baseDir,
    );
    const hasDeclarativeAssets =
      wallpaperCount > 0 ||
      iconThemes.length > 0 ||
      colorThemes.length > 0 ||
      Boolean(manifest.theme?.trim()) ||
      Boolean(manifest.contributes?.themes?.length);
    const plugin = await this.createPlugin(manifest, zipFiles, vsixPath, host, hasDeclarativeAssets);

    for (const theme of iconThemes) {
      this.iconThemes.set(theme.id, theme);
    }
    for (const theme of colorThemes) {
      this.colorThemes.set(theme.id, theme);
    }

    await host.register(plugin);
    const paths = [...new Set([...(previous?.paths ?? []), vsixPath])];
    this.installed.set(manifest.id, { path: vsixPath, paths, manifest, plugin, iconUrl, iconThemes, colorThemes, activityBarItems, scope });
    await this.applyThemeManifest(manifest, zipFiles, vsixPath);
  }

  private resolveActivityBarItems(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    fallbackIconUrl: string | null,
  ): ResolvedActivityBarItem[] {
    const containers = manifest.contributes?.viewsContainers?.activitybar ?? [];
    const viewsMap = manifest.contributes?.views ?? {};
    if (!containers.length) return [];

    return containers.map((container) => {
      let iconUrl: string | null = null;
      if (zipFiles && container.icon && isSafeRelativeAssetPath(container.icon)) {
        const entry = resolveZipEntry(zipFiles, container.icon, manifest.baseDir);
        const mime = entry ? getImageMimeType(entry.path) : null;
        if (entry && mime && entry.data.byteLength <= MAX_EXTENSION_ICON_BYTES) {
          iconUrl = bytesToDataUrl(entry.data, mime);
        }
      }
      const rawViews = viewsMap[container.id] ?? [];
      return {
        id: container.id,
        title: container.title || manifest.name,
        iconUrl: iconUrl ?? fallbackIconUrl,
        extensionId: manifest.id,
        extensionName: manifest.name,
        views: rawViews.map((v) => ({
          id: v.id,
          name: v.name || container.title || v.id,
          type: v.type,
        })),
      };
    });
  }

  private async createPlugin(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
    host: PluginHost,
    allowMainFailure = false,
  ): Promise<NexusPlugin> {
    let contextRef: ExtensionContext | null = null;
    const plugin: NexusPlugin = {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      activate: async (h) => {
        const context = h.createExtensionContext(plugin, sourcePath);
        contextRef = context;
        const api = h.createVsCodeApi(context) as ExtensionApi;
        context.subscriptions.push(
          h.on('fileOpened', (path) => {
            if (typeof path === 'string') {
              api.window.setStatusBarMessage(`Opened ${path}`, 1200);
            }
          }),
        );

        manifest.commands?.forEach((cmd) => {
          context.subscriptions.push(
            api.commands.registerCommand(`${manifest.id}.${cmd.id}`, async (...args: unknown[]) => {
              return api.window.showInformationMessage(`${manifest.name}: ${cmd.title}`);
            }),
          );
        });

        if (manifest.main) {
          const moduleCode = await this.loadExtensionModule(manifest, zipFiles, sourcePath);
          if (moduleCode) {
            const commonJs = /\bmodule\.exports\b|\bexports(?:\.|\[)|Object\.defineProperty\(exports/.test(moduleCode);
            const apiGlobalKey = '__NEXCODE_EXTENSION_VSCODE_API__';
            const globalWindow = globalThis as typeof globalThis & Record<string, unknown>;
            globalWindow[apiGlobalKey] = api;
            const source = commonJs
              ? `const module = { exports: {} };\nconst exports = module.exports;\nconst vscodeApi = globalThis.${apiGlobalKey};\nconst require = (id) => {\n  const normalizedId = typeof id === 'string' ? id.replace(/^node:/, '') : id;\n  if (normalizedId === 'vscode') return vscodeApi;\n  // Polyfill commonly required Node built-ins that extensions may import.\n  // These run in a browser context so we provide safe browser-compatible stubs.\n  if (normalizedId === 'util') return {\n    promisify: (fn) => (...args) => new Promise((res, rej) => fn(...args, (err, val) => err ? rej(err) : res(val))),\n    inspect: (v) => JSON.stringify(v),\n    format: (...args) => args.map(String).join(' '),\n    isString: (v) => typeof v === 'string',\n    isArray: Array.isArray,\n    deprecate: (fn) => fn,\n    inherits: (ctor, superCtor) => { ctor.prototype = Object.create(superCtor.prototype, { constructor: { value: ctor, writable: true, configurable: true } }); },\n  };\n  if (normalizedId === 'path') return {\n    join: (...parts) => parts.join('/').replace(/\\/+/g, '/'),\n    dirname: (p) => p.replace(/\\/[^/]+$/, '') || '.',\n    basename: (p, ext) => { const b = p.split('/').pop() || ''; return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; },\n    extname: (p) => { const m = p.match(/\\.[^.]+$/); return m ? m[0] : ''; },\n    resolve: (...parts) => parts.join('/').replace(/\\/+/g, '/'),\n    sep: '/',\n  };\n  throw new Error('Extension dependency is not available in NexCode: ' + id);\n};\n${moduleCode}\nexport const __nexcodeCommonJs = true;\nexport default module.exports;`
              : moduleCode;
            const blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
            try {
              const mod = await import(/* @vite-ignore */ blobUrl);
              await this.invokeActivate(mod, api, context);
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              const needsNodeHost = errMsg.includes('Extension dependency is not available in NexCode:');
              if (needsNodeHost && window.electronAPI.extHostActivate) {
                initExtHostEventBridge((text, timeoutMs) => {
                  api.window.setStatusBarMessage(text, timeoutMs ?? 3000);
                });
                console.info(
                  `[VsixExtensionStore] "${manifest.id}" requires Node.js APIs — activating in dedicated Node.js Extension Host…`,
                );
                const workspacePath = h.getWorkspacePath();
                const nodeResult = await window.electronAPI.extHostActivate(sourcePath, manifest.id, workspacePath);
                if (!nodeResult.ok) {
                  throw new Error(
                    `Node.js Extension Host failed to activate "${manifest.id}": ${nodeResult.error ?? 'Unknown error'}`,
                  );
                }
                for (const cmdId of nodeResult.commands ?? []) {
                  context.subscriptions.push(
                    api.commands.registerCommand(cmdId, async (...args: unknown[]) => {
                      return window.electronAPI.extHostExecuteCommand?.(cmdId, args);
                    }),
                  );
                }
              } else if (allowMainFailure) {
                console.warn(
                  `[VsixExtensionStore] Activated "${manifest.id}" in declarative mode (theme/icon theme only); optional script skipped:`,
                  err,
                );
              } else {
                throw err;
              }
            } finally {
              URL.revokeObjectURL(blobUrl);
              delete globalWindow[apiGlobalKey];
            }
          }
        }
      },
      deactivate: async () => {
        if (window.electronAPI.extHostDeactivate) {
          await window.electronAPI.extHostDeactivate(manifest.id).catch(() => undefined);
        }
        for (const disposable of contextRef?.subscriptions ?? []) {
          try {
            disposable.dispose();
          } catch {
            /* ignore extension cleanup failures */
          }
        }
        contextRef = null;
      },
    };
    return plugin;
  }

  private async loadExtensionModule(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
  ): Promise<string | null> {
    const main = manifest.main;
    if (!main) return null;
    const trimmed = main.replace(/^\.\/+/, '').replace(/\\/g, '/');
    if (!zipFiles) {
      if (trimmed.endsWith('.js') || trimmed.endsWith('.mjs') || trimmed.endsWith('.cjs')) {
        const baseDir = sourcePath.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
        const filePath = joinPath(baseDir, trimmed);
        return window.electronAPI.readFile(filePath);
      }
      return null;
    }

    const entry = resolveZipEntry(zipFiles, trimmed, manifest.baseDir);
    return entry ? strFromU8(entry.data) : null;
  }

  private async resolveIconUrl(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
  ): Promise<string | null> {
    if (zipFiles) {
      return extractZipIconDataUrl(zipFiles, manifest);
    }

    const normalizedSource = sourcePath.replace(/\\/g, '/');
    const baseDir = normalizedSource.replace(/\/[^/]+$/, '');
    const fileName = normalizedSource.slice(normalizedSource.lastIndexOf('/') + 1);
    const stem = fileName.replace(/\.(hsixet|hsiext|vsix)$/i, '');
    const candidates: string[] = [];
    if (manifest.icon && isSafeRelativeAssetPath(manifest.icon) && getImageMimeType(manifest.icon)) {
      candidates.push(manifest.icon.trim().replace(/^\.\/+/, '').replace(/\\/g, '/'));
    }
    if (stem) {
      candidates.push(`${stem}.png`, `${stem}.svg`);
    }
    candidates.push('icon.png', 'icon.svg', 'icon.jpg', 'icon.jpeg', 'icon.webp', 'icon.gif', 'icon.ico');

    for (const rel of candidates) {
      if (!isSafeRelativeAssetPath(rel)) continue;
      const mimeType = getImageMimeType(rel);
      if (!mimeType) continue;
      const filePath = joinPath(baseDir, rel);
      try {
        if (!(await window.electronAPI.exists(filePath))) continue;
        const data = await window.electronAPI.readFileBinary(filePath);
        if (data.byteLength === 0 || data.byteLength > MAX_EXTENSION_ICON_BYTES) continue;
        return bytesToDataUrl(data, mimeType);
      } catch {
        continue;
      }
    }
    return null;
  }

  private async loadColorThemes(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
  ): Promise<LoadedColorTheme[]> {
    const declared: VsixThemeContribution[] = manifest.contributes?.themes ?? [];
    if (declared.length === 0) return [];

    const loaded: LoadedColorTheme[] = [];
    for (const contrib of declared) {
      if (!contrib.path || !isSafeRelativeAssetPath(contrib.path)) continue;
      let rawJson: string | null = null;
      if (zipFiles) {
        const entry = resolveZipEntry(zipFiles, contrib.path, manifest.baseDir);
        if (!entry) continue;
        rawJson = strFromU8(entry.data);
      } else {
        const baseDir = sourcePath.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
        const rel = contrib.path.trim().replace(/^\.\/+/, '').replace(/\\/g, '/');
        const fullPath = joinPath(baseDir, rel);
        try {
          if (!(await window.electronAPI.exists(fullPath))) continue;
          rawJson = await window.electronAPI.readFile(fullPath);
        } catch {
          continue;
        }
      }

      const id = contrib.id?.trim() || `${manifest.id}.${contrib.label}`;
      const theme = parseVsCodeColorTheme(rawJson, {
        id,
        label: contrib.label || id,
        extensionId: manifest.id,
        uiTheme: contrib.uiTheme,
      });
      if (theme) loaded.push(theme);
    }
    return loaded;
  }

  private async loadIconThemes(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
  ): Promise<LoadedIconTheme[]> {
    const declared: VsixIconThemeContribution[] = manifest.iconThemes ?? manifest.contributes?.iconThemes ?? [];
    if (declared.length === 0) return [];

    const loaded: LoadedIconTheme[] = [];
    for (const contrib of declared) {
      if (!contrib.id || !contrib.path || !isSafeRelativeAssetPath(contrib.path)) continue;
      const theme = await this.loadSingleIconTheme(manifest, contrib, zipFiles, sourcePath);
      if (theme) loaded.push(theme);
    }
    return loaded;
  }

  private async loadSingleIconTheme(
    manifest: VsixExtensionManifest,
    contrib: VsixIconThemeContribution,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
  ): Promise<LoadedIconTheme | null> {
    let rawJson: string | null = null;
    let jsonDir = '';

    if (zipFiles) {
      const entry = resolveZipEntry(zipFiles, contrib.path, manifest.baseDir);
      if (!entry) return null;
      rawJson = strFromU8(entry.data);
      const lastSlash = entry.path.lastIndexOf('/');
      jsonDir = lastSlash >= 0 ? entry.path.slice(0, lastSlash + 1) : '';
    } else {
      const baseDir = sourcePath.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
      const rel = contrib.path.trim().replace(/^\.\/+/, '').replace(/\\/g, '/');
      const fullPath = joinPath(baseDir, rel);
      try {
        if (!(await window.electronAPI.exists(fullPath))) return null;
        rawJson = await window.electronAPI.readFile(fullPath);
      } catch {
        return null;
      }
      const lastSlash = rel.lastIndexOf('/');
      jsonDir = lastSlash >= 0 ? rel.slice(0, lastSlash + 1) : '';
    }

    const definition = parseIconThemeJson(rawJson);
    if (!definition) return null;

    const resolvedPaths = buildIconThemeResolvedPaths(definition, jsonDir);
    const uniquePaths = new Set(Object.values(resolvedPaths));
    const assets: Record<string, string> = {};

    if (zipFiles) {
      for (const assetPath of uniquePaths) {
        const entry = resolveZipEntry(zipFiles, assetPath, '');
        if (!entry) continue;
        const url = encodeIconAssetBytes(entry.path, entry.data, MAX_EXTENSION_ICON_BYTES);
        if (url) assets[assetPath] = url;
      }
    } else {
      const baseDir = sourcePath.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
      for (const assetPath of uniquePaths) {
        if (!isSafeRelativeAssetPath(assetPath)) continue;
        const filePath = joinPath(baseDir, assetPath);
        try {
          if (!(await window.electronAPI.exists(filePath))) continue;
          const bytes = await window.electronAPI.readFileBinary(filePath);
          const url = encodeIconAssetBytes(assetPath, bytes, MAX_EXTENSION_ICON_BYTES);
          if (url) assets[assetPath] = url;
        } catch {
          continue;
        }
      }
    }

    if (Object.keys(assets).length === 0) return null;

    return {
      id: contrib.id,
      label: contrib.label || manifest.name,
      extensionId: manifest.id,
      definition,
      assets,
      resolvedPaths,
    };
  }

  private async invokeActivate(mod: unknown, api: ExtensionApi, context: ExtensionContext): Promise<void> {
    const loaded = mod as {
      __nexcodeCommonJs?: boolean;
      activate?: (api: ExtensionApi, context: ExtensionContext) => void | Promise<void>;
      default?: { activate?: (api: ExtensionApi, context: ExtensionContext) => void | Promise<void> };
    };
    const candidate = typeof loaded.activate === 'function' ? loaded : loaded.default;
    if (typeof candidate?.activate === 'function') {
      if (loaded.__nexcodeCommonJs) {
        await (candidate.activate as unknown as (context: ExtensionContext, api: ExtensionApi) => void | Promise<void>)(context, api);
      } else {
        await candidate.activate(api, context);
      }
    }
  }

  private async applyThemeManifest(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
  ): Promise<void> {
    if (!manifest.theme) return;
    const themeId = manifest.theme.trim();
    if (!themeId) return;

    const css = await this.loadThemeCss(manifest, zipFiles, sourcePath);
    if (css) {
      this.installThemeCss(themeId, css);
    }

    document.documentElement.dataset.theme = themeId;
    this.activeThemeId = themeId;
    this.onThemeApplied?.(themeId);

    if (manifest.error) {
      window.console.warn(`[Theme ${manifest.id}] ${manifest.error}`);
    }

    if (manifest.audio) {
      void this.playThemeAudio(manifest.audio, zipFiles, manifest.baseDir, sourcePath);
    }
  }

  private async loadThemeCss(
    manifest: VsixExtensionManifest,
    zipFiles: Record<string, Uint8Array> | null,
    sourcePath: string,
  ): Promise<string | null> {
    const rel = (manifest.themeCss || manifest.main || '').trim().replace(/^\.\/+/, '').replace(/\\/g, '/');
    if (!rel) return null;

    if (zipFiles) {
      const entry = resolveZipEntry(zipFiles, rel, manifest.baseDir);
      return entry ? strFromU8(entry.data) : null;
    }

    const baseDir = sourcePath.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
    const cssPath = joinPath(baseDir, rel);
    try {
      return await window.electronAPI.readFile(cssPath);
    } catch {
      return null;
    }
  }

  private installThemeCss(themeId: string, css: string): void {
    this.themeStyleElements.get(themeId)?.remove();
    const style = document.createElement('style');
    style.dataset.themeId = themeId;
    style.textContent = css;
    document.head.appendChild(style);
    this.themeStyleElements.set(themeId, style);
  }

  private async playThemeAudio(
    audioPath: string,
    zipFiles: Record<string, Uint8Array> | null,
    baseDir: string | undefined,
    sourcePath: string,
  ): Promise<void> {
    const rel = audioPath.trim().replace(/^\.\/+/, '').replace(/\\/g, '/');
    if (!rel) return;

    let url: string | null = null;
    if (zipFiles) {
      const entry = resolveZipEntry(zipFiles, rel, baseDir);
      if (entry) {
        url = URL.createObjectURL(new Blob([Uint8Array.from(entry.data)], { type: 'audio/ogg' }));
      }
    } else {
      const dir = sourcePath.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
      const filePath = joinPath(dir, rel);
      const data = await window.electronAPI.readFileBinary(filePath);
      const copy = Uint8Array.from(data);
      url = URL.createObjectURL(new Blob([copy], { type: 'audio/ogg' }));
    }

    if (!url) return;
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.play().catch(() => undefined);
    audio.addEventListener('ended', () => URL.revokeObjectURL(url!), { once: true });
  }

  private clearThemeStyles(): void {
    for (const style of this.themeStyleElements.values()) style.remove();
    this.themeStyleElements.clear();
    this.activeThemeId = null;
  }
}

interface ExtensionApi {
  commands: {
    registerCommand: (id: string, callback: (...args: unknown[]) => void | Promise<unknown>) => { dispose: () => void };
    executeCommand: (id: string, ...args: unknown[]) => Promise<unknown>;
    getCommands: () => Promise<string[]>;
  };
  window: {
    activeTextEditor: unknown;
    showInformationMessage: (message: string) => Promise<string>;
    showWarningMessage: (message: string) => Promise<string>;
    showErrorMessage: (message: string) => Promise<string>;
    setStatusBarMessage: (message: string, timeout?: number) => { dispose: () => void };
    onDidChangeActiveTextEditor: (handler: (editor: unknown) => void) => { dispose: () => void };
  };
  workspace: {
    workspaceFolders: Array<{ uri: string; name: string }>;
    getConfiguration: () => { get: <T>(key: string, defaultValue?: T) => T | undefined };
    openTextDocument: (path: string) => Promise<unknown>;
    onDidOpenTextDocument: (handler: (document: unknown) => void) => { dispose: () => void };
    onDidSaveTextDocument: (handler: (document: unknown) => void) => { dispose: () => void };
    fs: {
      readFile: (path: string) => Promise<Uint8Array>;
      writeFile: (path: string, data: Uint8Array | string) => Promise<void>;
    };
  };
}
