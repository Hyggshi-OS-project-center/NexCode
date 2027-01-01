import { getExtensionWallpapers } from '../wallpaper/extensionWallpapers';
import { saveWallpaperFile, youtubeId } from '../wallpaper/WallpaperEngine';
import type { WallpaperSettings } from '../../../shared/types';
/**
 * Settings panel — opens as a full-page tab inside the editor area.
 * Layout: left category nav + right scrollable content pane (VS Code style).
 */
import {
  COMPATIBLE_AI_PROVIDER_DEFAULTS,
  COMPATIBLE_AI_PROVIDER_LABELS,
  isCompatibleAiProvider,
  type AppSettings,
  type AppTheme,
  type CompatibleAiProvider,
  type CompatibleAiProviderSettings,
  type UpdateChannel,
} from '../../../shared/types';
import { bindReliableTextFocus } from '../../utils/textInputFocus';

export type SettingsChangeHandler = (settings: Partial<AppSettings>) => void;

const GEMINI_MODEL_FALLBACK = [
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { value: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
  { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
  { value: 'gemini-2.0-flash-lite', label: 'Gemini 2.0 Flash-Lite' },
] as const;

const COMPATIBLE_AI_PROVIDER_KEY_URLS: Partial<Record<CompatibleAiProvider, string>> = {
  openai: 'https://platform.openai.com/api-keys',
  deepseek: 'https://platform.deepseek.com/api_keys',
  groq: 'https://console.groq.com/keys',
  nvidia: 'https://build.nvidia.com/',
  pollinations: 'https://enter.pollinations.ai',
};

const THEME_OPTIONS: { value: AppTheme; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'cute', label: 'Cute Sakura' },
  { value: 'midnight', label: 'Midnight Neon' },
  { value: 'forest', label: 'Forest Mint' },
  { value: 'rose', label: 'Rose Latte' },
  { value: 'high-contrast-dark', label: 'High Contrast Dark' },
  { value: 'Cyber Lime', label: 'Cyber Lime' },
  { value: 'Electric Cobalt', label: 'Electric Cobalt' },
  { value: 'Absolute Obsidian', label: 'Absolute Obsidian' },
  { value: 'Crimson Matrix', label: 'Crimson Matrix' },
  { value: 'Ultraviolet Horizon', label: 'Ultraviolet Horizon' },
  { value: 'Toxic Amber', label: 'Toxic Amber' },
  { value: 'Glitch Teal', label: 'Glitch Teal' },
  { value: 'Deep Void Magenta', label: 'Deep Void Magenta' },
  { value: 'Neo Gold', label: 'Neo Gold' },
  { value: 'Radioactive Poison', label: 'Radioactive Poison' },
  { value: 'Polar Blizzard', label: 'Polar Blizzard' },
  { value: 'Laser Orange', label: 'Laser Orange' },
  { value: 'Deep Ocean Cyan', label: 'Deep Ocean Cyan' },
  { value: 'Synthwave Pink', label: 'Synthwave Pink' },
  { value: 'Industrial Steel', label: 'Industrial Steel' },
  { value: '2017 Dark (Visual Studio - C/C++)', label: 'C/C++ HC Dark' },
  { value: '2017 Light (Visual Studio - C/C++)', label: 'C/C++ HC Light' },
];

/** Proportional/sans-serif fonts — for UI */
const UI_FONT_OPTIONS = [
  { value: '"Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif', label: 'Segoe UI (default)' },
  { value: 'Inter, "Segoe UI", Arial, sans-serif', label: 'Inter' },
  { value: 'Roboto, Arial, sans-serif', label: 'Roboto' },
  { value: '"Open Sans", Arial, sans-serif', label: 'Open Sans' },
  { value: 'Montserrat, Arial, sans-serif', label: 'Montserrat' },
  { value: 'Poppins, Arial, sans-serif', label: 'Poppins' },
  { value: 'Lato, Arial, sans-serif', label: 'Lato' },
  { value: 'Verdana, Geneva, sans-serif', label: 'Verdana' },
  { value: 'Tahoma, Geneva, sans-serif', label: 'Tahoma' },
  { value: 'Arial, Helvetica, sans-serif', label: 'Arial' },
  { value: '"Helvetica Neue", Arial, sans-serif', label: 'Helvetica Neue' },
  { value: '"Trebuchet MS", Helvetica, sans-serif', label: 'Trebuchet MS' },
  { value: 'Georgia, "Times New Roman", serif', label: 'Georgia' },
] as const;

/** Monospace fonts — for code editor */
const EDITOR_FONT_OPTIONS = [
  { value: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace', label: 'JetBrains Mono (default)' },
  { value: '"Cascadia Code", "Cascadia Mono", Consolas, monospace', label: 'Cascadia Code' },
  { value: '"Fira Code", Consolas, monospace', label: 'Fira Code' },
  { value: 'Consolas, "Cascadia Code", "Courier New", monospace', label: 'Consolas' },
  { value: '"Source Code Pro", Consolas, monospace', label: 'Source Code Pro' },
  { value: '"Hack", Consolas, monospace', label: 'Hack' },
  { value: '"Inconsolata", Consolas, monospace', label: 'Inconsolata' },
  { value: '"Courier New", Courier, monospace', label: 'Courier New' },
] as const;

type SettingsCategory = 'appearance' | 'editor' | 'cursor-scroll' | 'ai' | 'terminal' | 'extensions' | 'advanced';

export interface InstalledExtensionSummary {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  iconUrl: string | null;
  path: string;
  paths: string[];
  scope: 'global' | 'workspace';
  iconThemeCount: number;
  colorThemeCount: number;
}

const CATEGORIES: { id: SettingsCategory; label: string }[] = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'editor', label: 'Editor' },
  { id: 'cursor-scroll', label: 'Cursor & Scroll' },
  { id: 'ai', label: 'AI' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'extensions', label: 'Extensions' },
  { id: 'advanced', label: 'Advanced' },
];

const WALLPAPER: WallpaperSettings = { enabled: false, type: 'gradient', speed: 1, sound: false, focusMode: true, uiOpacity: 0.92 };

export class SettingsPanel {
  private container: HTMLElement;
  private onChange: SettingsChangeHandler;
  private current: AppSettings;
  private activeCategory: SettingsCategory = 'appearance';
  private activeScope: 'user' | 'workspace' = 'user';
  private searchQuery = '';
  private workspacePath: string | null = null;
  private workspaceOverrides: Partial<AppSettings> = {};
  private onOpenJson?: (scope: 'user' | 'workspace') => void;
  private iconThemes: { id: string; label: string }[] = [];
  private colorThemes: { id: string; label: string }[] = [];
  private installedExtensions: InstalledExtensionSummary[] = [];
  private onUninstallExtension?: (extension: InstalledExtensionSummary) => Promise<void>;
  private pendingUninstallId: string | null = null;
  private removingExtensionId: string | null = null;
  private extensionFeedback: { kind: 'error' | 'success'; text: string } | null = null;
  private geminiModelsCache: { value: string; label: string; supportsImages: boolean }[] | null = null;
  private localModelsCache: { value: string; label: string; supportsImages: boolean }[] = [];
  private compatibleModelsCache: { value: string; label: string; supportsImages: boolean }[] = [];

  constructor(containerId: string, initial: AppSettings, onChange: SettingsChangeHandler) {
    this.container = document.getElementById(containerId)!;
    this.onChange = onChange;
    this.current = initial;
  }

  setIconThemes(themes: { id: string; label: string }[]): void {
    this.iconThemes = themes;
    if (this.activeCategory === 'appearance' && this.container.childElementCount > 0) {
      this.render();
    }
  }

  setColorThemes(themes: { id: string; label: string }[]): void {
    this.colorThemes = themes;
    if (this.activeCategory === 'appearance' && this.container.childElementCount > 0) {
      this.render();
    }
  }

  setInstalledExtensions(extensions: InstalledExtensionSummary[]): void {
    this.installedExtensions = extensions;
    if (this.activeCategory === 'extensions' && this.container.childElementCount > 0) {
      this.render();
    }
  }

  setUninstallExtensionHandler(handler: (extension: InstalledExtensionSummary) => Promise<void>): void {
    this.onUninstallExtension = handler;
  }

  setOpenJsonHandler(handler: (scope: 'user' | 'workspace') => void): void {
    this.onOpenJson = handler;
  }

  setWorkspacePath(workspacePath: string | null): void {
    this.workspacePath = workspacePath;
    if (!workspacePath) {
      this.workspaceOverrides = {};
      if (this.activeScope === 'workspace') this.activeScope = 'user';
    } else if (window.electronAPI.getWorkspaceSettings) {
      void window.electronAPI.getWorkspaceSettings(workspacePath).then((ws) => {
        this.workspaceOverrides = ws ?? {};
        if (this.activeScope === 'workspace' && this.container.childElementCount > 0) {
          this.render();
        }
      });
    }
  }

  update(settings: AppSettings): void {
    this.current = settings;
    this.render();
  }

  private render(): void {
    const s: AppSettings =
      this.activeScope === 'workspace'
        ? ({ ...this.current, ...this.workspaceOverrides } as AppSettings)
        : this.current;
    const hasWorkspace = Boolean(this.workspacePath);
    const scopeHint =
      this.activeScope === 'workspace'
        ? `<span class="stab-scope-hint">Saves to <code>.nexcode/settings.json</code></span>`
        : `<span class="stab-scope-hint">Saves to User <code>settings.json</code></span>`;

    this.container.innerHTML = `
      <div class="stab-root">
        <div class="stab-topbar">
          <div class="stab-search-row">
            <input
              type="text"
              class="stab-search-input"
              id="stab-search-input"
              placeholder="Search settings..."
              value="${this.escapeAttr(this.searchQuery)}"
              autocomplete="off"
              spellcheck="false"
            />
            <button
              type="button"
              class="stab-open-json-btn"
              id="stab-open-json"
              title="Open ${this.activeScope === 'workspace' ? 'Workspace' : 'User'} settings.json"
            >{ } Open Settings (JSON)</button>
          </div>
          <div class="stab-scope-bar" role="tablist" aria-label="Settings scope">
            <button
              type="button"
              role="tab"
              aria-selected="${this.activeScope === 'user'}"
              class="stab-scope-tab ${this.activeScope === 'user' ? 'active' : ''}"
              data-scope="user"
            >User</button>
            <button
              type="button"
              role="tab"
              aria-selected="${this.activeScope === 'workspace'}"
              class="stab-scope-tab ${this.activeScope === 'workspace' ? 'active' : ''}"
              data-scope="workspace"
              ${hasWorkspace ? '' : 'disabled title="Open a workspace folder to edit Workspace settings"'}
            >Workspace</button>
            ${scopeHint}
          </div>
        </div>
        <div class="stab-layout">
          <nav class="stab-nav" role="navigation" aria-label="Settings categories">
            <div class="stab-nav-title">Settings</div>
            ${CATEGORIES.map(cat => `
              <button
                class="stab-nav-item ${this.activeCategory === cat.id ? 'active' : ''}"
                data-cat="${cat.id}"
                type="button"
                aria-pressed="${this.activeCategory === cat.id}"
              >${cat.label}</button>
            `).join('')}
          </nav>
          <div class="stab-content" role="region" aria-label="${CATEGORIES.find(c => c.id === this.activeCategory)?.label}">
            <div class="stab-content-inner">
              ${this.renderCategory(s)}
            </div>
          </div>
        </div>
      </div>
    `;

    // Scope tabs (User / Workspace)
    this.container.querySelectorAll<HTMLButtonElement>('.stab-scope-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextScope = btn.dataset.scope as 'user' | 'workspace';
        if (nextScope === 'workspace' && !this.workspacePath) return;
        this.activeScope = nextScope;
        if (nextScope === 'workspace' && this.workspacePath && window.electronAPI.getWorkspaceSettings) {
          void window.electronAPI.getWorkspaceSettings(this.workspacePath).then((ws) => {
            this.workspaceOverrides = ws ?? {};
            this.render();
          });
          return;
        }
        this.render();
      });
    });

    // Open settings.json button
    this.container.querySelector('#stab-open-json')?.addEventListener('click', () => {
      this.onOpenJson?.(this.activeScope);
    });

    // Live search filter across setting rows
    const searchInput = this.container.querySelector<HTMLInputElement>('#stab-search-input');
    const applyFilter = (q: string) => {
      const needle = q.trim().toLowerCase();
      this.container.querySelectorAll<HTMLElement>('.stab-row, .stab-card, .stab-field').forEach((row) => {
        if (!needle) {
          row.style.display = '';
          return;
        }
        const text = (row.textContent ?? '').toLowerCase();
        row.style.display = text.includes(needle) ? '' : 'none';
      });
    };
    if (searchInput) {
      applyFilter(this.searchQuery);
      searchInput.addEventListener('input', () => {
        this.searchQuery = searchInput.value;
        applyFilter(this.searchQuery);
      });
    }

    // Nav clicks
    this.container.querySelectorAll<HTMLButtonElement>('.stab-nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeCategory = btn.dataset.cat as SettingsCategory;
        this.render();
      });
    });

    this.bindControls(s);

    this.container.querySelectorAll<HTMLElement>('input:not([type="checkbox"]), textarea').forEach(el => {
      bindReliableTextFocus(el);
    });

    void this.refreshGeminiModels();
    if (this.activeCategory === 'ai' && s.aiProvider === 'local') void this.refreshLocalModels();
    if (this.activeCategory === 'ai' && isCompatibleAiProvider(s.aiProvider)) void this.refreshCompatibleModels();
  }

  private renderCategory(s: AppSettings): string {
    switch (this.activeCategory) {
      case 'appearance': return this.renderAppearance(s);
      case 'editor':     return this.renderEditor(s);
      case 'cursor-scroll': return this.renderCursorScroll(s);
      case 'ai':         return this.renderAI(s);
      case 'terminal':   return this.renderTerminal(s);
      case 'extensions': return this.renderExtensions();
      case 'advanced':   return this.renderAdvanced(s);
      default:           return '';
    }
  }

  // ── Appearance ─────────────────────────────────────────────────────────────
  private renderExtensions(): string {
    const feedbackHtml = this.extensionFeedback
      ? `<div class="stab-ext-feedback stab-ext-feedback-${this.extensionFeedback.kind}" role="alert">${this.escapeAttr(this.extensionFeedback.text)}</div>`
      : '';

    if (this.installedExtensions.length === 0) {
      return `
        <h2 class="stab-section-title">Extensions</h2>
        ${feedbackHtml}
        <p class="stab-hint">No extensions are currently installed. Install a <code>.vsix</code> or <code>.hsixet</code> package from the Extensions panel.</p>
      `;
    }

    const items = this.installedExtensions.map((ext) => {
      const iconHtml = ext.iconUrl
        ? `<img class="stab-ext-icon" src="${this.escapeAttr(ext.iconUrl)}" alt="" />`
        : `<span class="stab-ext-icon stab-ext-icon-fallback" aria-hidden="true">◇</span>`;
      const badges = [
        `<span class="stab-ext-badge">${ext.scope === 'workspace' ? 'Workspace' : 'Global'}</span>`,
        ext.iconThemeCount > 0 ? `<span class="stab-ext-badge">Icon Theme</span>` : '',
        ext.paths.length > 1 ? `<span class="stab-ext-badge">${ext.paths.length} copies</span>` : '',
      ].filter(Boolean).join('');
      const meta = [ext.id, `v${ext.version}`, ext.author ?? ''].filter(Boolean).join(' · ');

      const isConfirming = this.pendingUninstallId === ext.id;
      const isRemoving = this.removingExtensionId === ext.id;
      const actionsHtml = isRemoving
        ? `<button type="button" class="stab-btn" disabled>Removing…</button>`
        : isConfirming
          ? `
            <div class="stab-ext-actions">
              <button type="button" class="stab-btn stab-btn-danger-solid" data-action="confirm-uninstall-ext" data-ext-id="${this.escapeAttr(ext.id)}">Confirm</button>
              <button type="button" class="stab-btn" data-action="cancel-uninstall-ext" data-ext-id="${this.escapeAttr(ext.id)}">Cancel</button>
            </div>
          `
          : `<button type="button" class="stab-btn stab-btn-danger" data-action="uninstall-ext" data-ext-id="${this.escapeAttr(ext.id)}">Uninstall</button>`;

      return `
        <div class="stab-ext-item" data-ext-id="${this.escapeAttr(ext.id)}">
          ${iconHtml}
          <div class="stab-ext-info">
            <div class="stab-ext-header">
              <strong class="stab-ext-name">${this.escapeAttr(ext.name)}</strong>
              ${badges}
            </div>
            <div class="stab-ext-meta">${this.escapeAttr(meta)}</div>
            ${ext.description ? `<div class="stab-ext-desc">${this.escapeAttr(ext.description)}</div>` : ''}
          </div>
          ${actionsHtml}
        </div>
      `;
    }).join('');

    return `
      <h2 class="stab-section-title">Extensions</h2>
      <p class="stab-hint">Manage and uninstall installed <code>.vsix</code> and <code>.hsixet</code> extensions. Removing an extension deletes its package file(s) and unloads its commands, theme, and icon themes.</p>
      ${feedbackHtml}
      <div class="stab-ext-list">${items}</div>
    `;
  }

  private renderWallpaper(s: AppSettings): string {
    const w = { ...WALLPAPER, ...s.wallpaper };
    const select = (id: string, value: unknown, options: [unknown, string][]) =>
      `<select id="${id}">${options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const onOff: [unknown, string][] = [[true, 'On'], [false, 'Off']];
    return `<h3 class="stab-subsection-title">Live Wallpaper</h3>
      ${this.row('Wallpaper', select('wp-enabled', w.enabled, onOff))}
      ${this.row('Style', select('wp-type', w.type === 'media' && w.source && !w.source.startsWith('lib:') ? `ext:${w.source}` : w.type, [['gradient', 'Dynamic gradient'], ['particles', 'Particles'], ['rain', 'Neon rain'], ['media', 'Video or GIF'], ...(w.type === 'youtube' ? [['youtube', 'YouTube link'] as [unknown, string]] : []), ...getExtensionWallpapers().map((x): [unknown, string] => [`ext:${x.id}`, x.label])]))}
      ${this.row('Video / GIF file', '<input type="file" id="wp-file" accept="video/mp4,video/webm,image/gif,image/png,image/jpeg,image/webp" />')}
      ${this.row('YouTube link', `<input type="url" id="wp-youtube" placeholder="Paste a link and press Enter" value="${w.type === 'youtube' && w.source ? `https://youtu.be/${w.source}` : ''}" />`, 'Streams from YouTube. Needs an internet connection.')}
      ${this.row('Speed', select('wp-speed', w.speed, [[0, 'Still'], [0.5, 'Slow'], [1, 'Normal'], [1.5, 'Fast']]))}
      ${this.row('Video sound', select('wp-sound', w.sound, onOff))}
      ${this.row('Focus Mode', select('wp-focusMode', w.focusMode, onOff), 'Hide the wallpaper while you type in the editor.')}
      ${this.row('Interface opacity', select('wp-uiOpacity', w.uiOpacity, [[0.92, '92%'], [0.85, '85%'], [0.75, '75%']]))}
      ${this.row('Window opacity', select('wp-window', s.windowOpacity ?? 1, [[1, '100%'], [0.95, '95%'], [0.88, '88%'], [0.8, '80%']]), 'See your desktop through the window. Windows and macOS only.')}`;
  }

  private renderAppearance(s: AppSettings): string {
    return `
      <h2 class="stab-section-title">Appearance</h2>
      ${this.row('Theme', `
        <select id="set-theme">${this.renderThemeOptions(s.theme)}</select>
      `)}
      ${this.row('File Icon Theme', `
        <select id="set-iconTheme">${this.renderIconThemeOptions(s.iconTheme ?? 'default')}</select>
      `, 'Choose icons for files and folders. Install .vsix or .hsixet icon themes to add more.')}
      <div class="stab-divider"></div>
      ${this.renderWallpaper(s)}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Font</h3>
      ${this.row('Editor Font', `
        <select id="set-editorFontFamily">${this.renderEditorFontOptions(s.editorFontFamily)}</select>
      `, 'Font used inside the code editor (monospace recommended).')}
      ${this.row('UI Font', `
        <select id="set-fontFamily">${this.renderUiFontOptions(s.fontFamily)}</select>
      `, 'Font used in the interface outside the editor.')}
      ${this.row('Add Custom Editor Font', `
        <div class="stab-input-row">
          <input type="text" id="set-customFontFamily" placeholder="Font name or CSS stack" autocomplete="off" />
          <button type="button" class="stab-btn" id="btn-add-custom-font">Add</button>
        </div>
      `, 'Add a font by name or CSS font stack (e.g. "Fira Code", monospace).')}
    `;
  }

  // ── Editor ─────────────────────────────────────────────────────────────────
  private renderEditor(s: AppSettings): string {
    return `
      <h2 class="stab-section-title">Editor</h2>
      ${this.row('Font Size', `
        <input type="number" id="set-fontSize" min="10" max="32" value="${s.fontSize}" />
        <span class="stab-unit">px</span>
      `)}
      ${this.row('Line Height', `
        <input type="number" id="set-lineHeight" min="0" max="64" value="${s.lineHeight ?? 0}" />
        <span class="stab-unit">px (0 = auto)</span>
      `, 'Controls the line height. Use 0 to compute automatically from font size.')}
      ${this.toggle('Font Ligatures', 'set-fontLigatures', s.fontLigatures ?? false, 'Enable font ligatures for fonts like Fira Code or JetBrains Mono.')}
      ${this.row('Tab Size', `
        <input type="number" id="set-tabSize" min="2" max="8" value="${s.tabSize}" />
        <span class="stab-unit">spaces</span>
      `)}
      ${this.toggle('Word Wrap', 'set-wordWrap', s.wordWrap, 'Wrap long lines at the editor boundary.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Display &amp; Layout</h3>
      ${this.row('Line Numbers', `
        <select id="set-lineNumbers">
          <option value="on" ${(s.lineNumbers ?? 'on') === 'on' ? 'selected' : ''}>On</option>
          <option value="off" ${(s.lineNumbers ?? 'on') === 'off' ? 'selected' : ''}>Off</option>
          <option value="relative" ${(s.lineNumbers ?? 'on') === 'relative' ? 'selected' : ''}>Relative</option>
          <option value="interval" ${(s.lineNumbers ?? 'on') === 'interval' ? 'selected' : ''}>Interval</option>
        </select>
      `, 'Controls the display of line numbers.')}
      ${this.row('Render Whitespace', `
        <select id="set-renderWhitespace">
          <option value="none" ${(s.renderWhitespace ?? 'selection') === 'none' ? 'selected' : ''}>None</option>
          <option value="boundary" ${(s.renderWhitespace ?? 'selection') === 'boundary' ? 'selected' : ''}>Boundary</option>
          <option value="selection" ${(s.renderWhitespace ?? 'selection') === 'selection' ? 'selected' : ''}>Selection</option>
          <option value="trailing" ${(s.renderWhitespace ?? 'selection') === 'trailing' ? 'selected' : ''}>Trailing</option>
          <option value="all" ${(s.renderWhitespace ?? 'selection') === 'all' ? 'selected' : ''}>All</option>
        </select>
      `, 'Controls how the editor renders whitespace characters.')}
      ${this.row('Render Line Highlight', `
        <select id="set-renderLineHighlight">
          <option value="none" ${(s.renderLineHighlight ?? 'all') === 'none' ? 'selected' : ''}>None</option>
          <option value="gutter" ${(s.renderLineHighlight ?? 'all') === 'gutter' ? 'selected' : ''}>Gutter</option>
          <option value="line" ${(s.renderLineHighlight ?? 'all') === 'line' ? 'selected' : ''}>Line</option>
          <option value="all" ${(s.renderLineHighlight ?? 'all') === 'all' ? 'selected' : ''}>All</option>
        </select>
      `, 'Controls how the editor highlights the current line.')}
      ${this.row('Cursor Style', `
        <select id="set-cursorStyle">
          <option value="line" ${(s.cursorStyle ?? 'line') === 'line' ? 'selected' : ''}>Line</option>
          <option value="block" ${(s.cursorStyle ?? 'line') === 'block' ? 'selected' : ''}>Block</option>
          <option value="underline" ${(s.cursorStyle ?? 'line') === 'underline' ? 'selected' : ''}>Underline</option>
          <option value="line-thin" ${(s.cursorStyle ?? 'line') === 'line-thin' ? 'selected' : ''}>Line Thin</option>
          <option value="block-outline" ${(s.cursorStyle ?? 'line') === 'block-outline' ? 'selected' : ''}>Block Outline</option>
          <option value="underline-thin" ${(s.cursorStyle ?? 'line') === 'underline-thin' ? 'selected' : ''}>Underline Thin</option>
        </select>
      `, 'Controls the shape of the cursor in the editor.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Minimap &amp; Scrolling</h3>
      ${this.toggle('Minimap', 'set-minimap', s.minimap, 'Show the code overview minimap.')}
      ${this.row('Minimap Side', `
        <select id="set-minimapSide">
          <option value="right" ${(s.minimapSide ?? 'right') === 'right' ? 'selected' : ''}>Right</option>
          <option value="left" ${(s.minimapSide ?? 'right') === 'left' ? 'selected' : ''}>Left</option>
        </select>
      `, 'Controls which side the minimap is rendered on.')}
      ${this.toggle('Sticky Scroll', 'set-stickyScroll', s.stickyScroll ?? true, 'Show nested current scopes at the top of the editor.')}
      ${this.toggle('Scroll Beyond Last Line', 'set-scrollBeyondLastLine', s.scrollBeyondLastLine ?? true, 'Allow scrolling past the last line of a file.')}
      ${this.toggle('Mouse Wheel Zoom', 'set-mouseWheelZoom', s.mouseWheelZoom ?? false, 'Zoom font size when scrolling with Ctrl pressed.')}
      ${this.toggle('Format On Paste', 'set-formatOnPaste', s.formatOnPaste ?? false, 'Automatically format pasted content when a formatter is available.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Bracket Pairs</h3>
      ${this.toggle('Bracket Pair Colorization', 'set-bracketColor', s.bracketPairColorization ?? true, 'Color-code matching bracket pairs for readability.')}
      ${this.row('Bracket Pair Guides', `
        <select id="set-bracketGuides">
          <option value="none" ${(s.bracketPairGuides ?? 'active') === 'none' ? 'selected' : ''}>None</option>
          <option value="active" ${(s.bracketPairGuides ?? 'active') === 'active' ? 'selected' : ''}>Active (highlight nearest pair)</option>
          <option value="always" ${(s.bracketPairGuides ?? 'active') === 'always' ? 'selected' : ''}>Always (show all guides)</option>
        </select>
      `, 'Draw vertical guide lines inside matched brackets.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">IntelliSense</h3>
      ${this.row('Word-based Suggestions', `
        <select id="set-wordSuggestions">
          <option value="off" ${s.wordBasedSuggestions === 'off' ? 'selected' : ''}>Off</option>
          <option value="currentDocument" ${s.wordBasedSuggestions === 'currentDocument' ? 'selected' : ''}>Current document</option>
          <option value="matchingDocuments" ${s.wordBasedSuggestions === 'matchingDocuments' ? 'selected' : ''}>Matching documents</option>
          <option value="allDocuments" ${s.wordBasedSuggestions === 'allDocuments' ? 'selected' : ''}>All documents</option>
        </select>
      `, 'Suggest words from open documents in addition to language service completions.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Files</h3>
      ${this.toggle('Auto Save', 'set-autoSave', s.autoSave, 'Automatically save files after each change.')}
      ${this.row('Auto Save Delay', `
        <input type="number" id="set-autoSaveDelay" min="300" max="10000" step="100" value="${s.autoSaveDelayMs}" />
        <span class="stab-unit">ms</span>
      `, 'Delay after the last keystroke before auto-saving.')}
    `;
  }

  // ── Cursor & Scroll ────────────────────────────────────────────────────────
  private renderCursorScroll(s: AppSettings): string {
    return `
      <h2 class="stab-section-title">Cursor &amp; Scroll</h2>
      <h3 class="stab-subsection-title">Cursor</h3>
      ${this.row('Cursor Blinking', `
        <select id="set-cursorBlinking">
          <option value="blink"  ${(s.cursorBlinking ?? 'smooth') === 'blink'  ? 'selected' : ''}>Blink (default)</option>
          <option value="smooth" ${(s.cursorBlinking ?? 'smooth') === 'smooth' ? 'selected' : ''}>Smooth</option>
          <option value="phase"  ${(s.cursorBlinking ?? 'smooth') === 'phase'  ? 'selected' : ''}>Phase (fade in/out)</option>
          <option value="expand" ${(s.cursorBlinking ?? 'smooth') === 'expand' ? 'selected' : ''}>Expand (pulse)</option>
          <option value="solid"  ${(s.cursorBlinking ?? 'smooth') === 'solid'  ? 'selected' : ''}>Solid (no blink)</option>
        </select>
      `, 'Animation style for the text cursor.')}
      ${this.row('Smooth Caret Animation', `
        <select id="set-cursorSmoothAnim">
          <option value="off"      ${(s.cursorSmoothCaretAnimation ?? 'on') === 'off'      ? 'selected' : ''}>Off</option>
          <option value="explicit" ${(s.cursorSmoothCaretAnimation ?? 'on') === 'explicit' ? 'selected' : ''}>Explicit (on arrow keys only)</option>
          <option value="on"       ${(s.cursorSmoothCaretAnimation ?? 'on') === 'on'       ? 'selected' : ''}>On (always animate)</option>
        </select>
      `, 'Animate cursor movement instead of jumping instantly.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Scrolling</h3>
      ${this.toggle('Smooth Scrolling', 'set-smoothScrolling', s.smoothScrolling ?? true, 'Animate editor scrolling with an easing curve.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Hover Tooltip</h3>
      ${this.row('Hover Delay', `
        <input type="number" id="set-hoverDelay" min="0" max="2000" step="50" value="${s.hoverDelay ?? 300}" />
        <span class="stab-unit">ms</span>
      `, 'How long to wait before showing the hover information tooltip.')}
    `;
  }

  // ── AI ────────────────────────────────────────────────────────────────────
  private renderAI(s: AppSettings): string {
    const compatibleProvider = isCompatibleAiProvider(s.aiProvider) ? s.aiProvider : null;
    const compatibleSettings = compatibleProvider
      ? {
          ...COMPATIBLE_AI_PROVIDER_DEFAULTS[compatibleProvider],
          ...s.compatibleAiProviders?.[compatibleProvider],
        }
      : null;
    const compatibleKeyUrl = compatibleProvider ? COMPATIBLE_AI_PROVIDER_KEY_URLS[compatibleProvider] : undefined;
    return `
      <h2 class="stab-section-title">AI</h2>
      <p class="stab-hint">Powers the autonomous agent in Chat AI.</p>
      ${this.row('Provider', `
        <select id="set-aiProvider" class="stab-select-wide">
          <option value="gemini"      ${s.aiProvider === 'gemini'      ? 'selected' : ''}>Google Gemini</option>
          <option value="openrouter"  ${s.aiProvider === 'openrouter'  ? 'selected' : ''}>OpenRouter</option>
          <option value="claude"      ${s.aiProvider === 'claude'      ? 'selected' : ''}>Anthropic Claude</option>
          <option value="openai"      ${s.aiProvider === 'openai'      ? 'selected' : ''}>OpenAI</option>
          <option value="deepseek"    ${s.aiProvider === 'deepseek'    ? 'selected' : ''}>DeepSeek</option>
          <option value="groq"        ${s.aiProvider === 'groq'        ? 'selected' : ''}>Groq</option>
          <option value="nvidia"       ${s.aiProvider === 'nvidia'       ? 'selected' : ''}>NVIDIA NIM</option>
          <option value="pollinations" ${s.aiProvider === 'pollinations' ? 'selected' : ''}>Pollinations AI (Free Text &amp; Image)</option>
          <option value="custom"       ${s.aiProvider === 'custom'       ? 'selected' : ''}>Custom OpenAI-compatible</option>
          <option value="local"       ${s.aiProvider === 'local'       ? 'selected' : ''}>Local (Ollama / LM Studio)</option>
        </select>
      `)}

      ${s.aiProvider === 'gemini' ? `
        ${this.row('Gemini API Key', `
          <div class="stab-input-row">
            <input type="password" id="set-geminiKey" placeholder="AIzaSy…" value="${this.escapeAttr(s.geminiApiKey || '')}" autocomplete="off" />
            <button type="button" class="stab-btn" id="btn-toggle-gemini-key">Show</button>
          </div>
        `, '<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Get a key at Google AI Studio</a>.')}
        ${this.row('Gemini Model', `<select id="set-geminiModel">${this.renderGeminiModelOptions(s.geminiModel)}</select>`)}
      ` : ''}
      ${s.aiProvider === 'openrouter' ? `
        ${this.row('OpenRouter API Key', `
          <div class="stab-input-row">
            <input type="password" id="set-openRouterKey" placeholder="sk-or-…" value="${this.escapeAttr(s.openRouterApiKey || '')}" autocomplete="off" />
            <button type="button" class="stab-btn" id="btn-toggle-openrouter-key">Show</button>
          </div>
        `)}
        ${this.row('OpenRouter Model', `
          <input type="text" id="set-openRouterModel" class="stab-input-wide" placeholder="openai/gpt-4o-mini" value="${this.escapeAttr(s.openRouterModel || '')}" autocomplete="off" />
        `, 'Use tool-capable models for best results.')}
      ` : ''}
      ${s.aiProvider === 'claude' ? `
        ${this.row('Claude API Key', `
          <div class="stab-input-row">
            <input type="password" id="set-claudeKey" placeholder="sk-ant-…" value="${this.escapeAttr(s.claudeApiKey || '')}" autocomplete="off" />
            <button type="button" class="stab-btn" id="btn-toggle-claude-key">Show</button>
          </div>
        `, '<a href="https://console.anthropic.com/" target="_blank" rel="noopener">Get a key at Anthropic Console</a>.')}
        ${this.row('Claude Model', `
          <input type="text" id="set-claudeModel" class="stab-input-wide" placeholder="claude-sonnet-4-20250514" value="${this.escapeAttr(s.claudeModel || '')}" autocomplete="off" />
        `)}
      ` : ''}
      ${s.aiProvider === 'local' ? `
        ${this.row('Local Server URL', `
          <input type="text" id="set-localAiBaseUrl" class="stab-input-wide" placeholder="http://localhost:11434/v1" value="${this.escapeAttr(s.localAiBaseUrl || '')}" autocomplete="off" />
        `, 'Any OpenAI-compatible server. Ollama: <code>http://localhost:11434/v1</code> · LM Studio: <code>http://localhost:1234/v1</code> · llama.cpp: <code>http://localhost:8080/v1</code>. Runs offline; code never leaves this machine.')}
        ${this.row('Local Model', `
          <div class="stab-input-row">
            <div class="stab-model-picker">
              <input type="text" id="set-localAiModel" class="stab-input-wide" placeholder="(auto: prefers a coder model)" value="${this.escapeAttr(s.localAiModel || '')}" autocomplete="off" />
              <button type="button" class="stab-model-toggle" id="btn-toggle-local-models" title="Browse models">▾</button>
              <div class="stab-model-dropdown" id="set-localModelDropdown" hidden></div>
            </div>
            <button type="button" class="stab-btn" id="btn-detect-local-models">Detect</button>
          </div>
        `, '<span id="local-ai-status">Click Detect to list the models installed on the server.</span> Pick a model that supports tool calling to let the agent edit files; other models still work as plain chat. Small models (1–4B, quantized) suit 8 GB RAM machines.')}
      ` : ''}
      ${compatibleProvider && compatibleSettings ? `
        ${this.row(`${COMPATIBLE_AI_PROVIDER_LABELS[compatibleProvider]} API Key`, `
          <div class="stab-input-row">
            <input type="password" id="set-compatibleApiKey" placeholder="${compatibleProvider === 'pollinations' ? 'Optional (free without key)' : 'API key'}" value="${this.escapeAttr(compatibleSettings.apiKey)}" autocomplete="off" />
            <button type="button" class="stab-btn" id="btn-toggle-compatible-key">Show</button>
          </div>
        `, compatibleProvider === 'pollinations'
          ? `Optional — Pollinations AI works free without a key. You can optionally add a token from <a href="${compatibleKeyUrl}" target="_blank" rel="noopener">enter.pollinations.ai</a> for higher limits.`
          : compatibleKeyUrl
            ? `Create an API key at <a href="${compatibleKeyUrl}" target="_blank" rel="noopener">${COMPATIBLE_AI_PROVIDER_LABELS[compatibleProvider]} developer portal</a>. Your key is stored in NexCode settings on this device.`
            : 'Enter the API key issued by your compatible service. Your key is stored in NexCode settings on this device.')}
        ${this.row('API Base URL', `
          <input type="text" id="set-compatibleBaseUrl" class="stab-input-wide" value="${this.escapeAttr(compatibleSettings.baseUrl)}" autocomplete="off" />
        `, 'OpenAI-compatible chat completions endpoint. You can change this for proxies or self-hosted gateways.')}
        ${this.row('Model', `
          <div class="stab-input-row">
            <div class="stab-model-picker">
              <input type="text" id="set-compatibleModel" class="stab-input-wide" placeholder="Model ID" value="${this.escapeAttr(compatibleSettings.model)}" autocomplete="off" />
              <button type="button" class="stab-model-toggle" id="btn-toggle-compatible-models" title="Browse models">▾</button>
              <div class="stab-model-dropdown" id="set-compatibleModelDropdown" hidden></div>
            </div>
            <button type="button" class="stab-btn" id="btn-detect-compatible-models">Detect</button>
          </div>
          <span id="compatible-ai-status">${this.compatibleModelsCache.length ? `Found ${this.compatibleModelsCache.length} models.` : 'Enter a model ID or click Detect to load available models.'}</span>
        `, 'Tool support depends on the selected model and provider.')}
      ` : ''}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Agent Approvals</h3>
      ${this.row('Command Execution', `
        <select id="set-commandApproval" class="stab-select-wide">
          <option value="ask"  ${s.commandApproval === 'ask'  ? 'selected' : ''}>Ask for approval (Always confirm before running commands)</option>
          <option value="auto" ${s.commandApproval === 'auto' ? 'selected' : ''}>Full access (Run commands automatically)</option>
        </select>
      `, 'Whether the AI agent asks for confirmation before executing shell commands.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Thinking &amp; Reasoning</h3>
      ${this.row('Reasoning Effort', `
        <select id="set-thinkingLevel" class="stab-select-wide">
          <option value="off"    ${s.thinkingLevel === 'off' ? 'selected' : ''}>Off (Fastest, no reasoning block)</option>
          <option value="low"    ${s.thinkingLevel === 'low' ? 'selected' : ''}>Low (Light reasoning)</option>
          <option value="medium" ${(s.thinkingLevel ?? 'medium') === 'medium' ? 'selected' : ''}>Medium (Balanced, default)</option>
          <option value="high"   ${s.thinkingLevel === 'high' ? 'selected' : ''}>High (Deep reasoning)</option>
        </select>
      `, 'Controls extended thinking / reasoning effort for supported Gemini, Claude, OpenRouter, and reasoning models.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Image Generation</h3>
      ${this.row('Image Provider', `
        <select id="set-imageProvider" class="stab-select-wide">
          <option value="auto"         ${(s.imageProvider ?? 'auto') === 'auto' ? 'selected' : ''}>Auto (Active / Keyed Provider → Pollinations fallback)</option>
          <option value="pollinations" ${s.imageProvider === 'pollinations' ? 'selected' : ''}>Pollinations AI (Free, no key required)</option>
          <option value="gemini"       ${s.imageProvider === 'gemini' ? 'selected' : ''}>Google Gemini (Nano Banana)</option>
          <option value="openai"       ${s.imageProvider === 'openai' ? 'selected' : ''}>OpenAI (gpt-image-1)</option>
          <option value="openrouter"   ${s.imageProvider === 'openrouter' ? 'selected' : ''}>OpenRouter</option>
        </select>
      `, 'Provider used by the AI Agent generate_image tool and /imagine command.')}
      ${this.row('Default Image Frame', `
        <select id="set-imageAspectRatio" class="stab-select-wide">
          <option value="1:1"  ${(s.imageAspectRatio ?? '1:1') === '1:1' ? 'selected' : ''}>1:1 (Square)</option>
          <option value="16:9" ${s.imageAspectRatio === '16:9' ? 'selected' : ''}>16:9 (Widescreen Landscape)</option>
          <option value="9:16" ${s.imageAspectRatio === '9:16' ? 'selected' : ''}>9:16 (Vertical / Portrait)</option>
          <option value="4:3"  ${s.imageAspectRatio === '4:3' ? 'selected' : ''}>4:3 (Standard Landscape)</option>
          <option value="3:4"  ${s.imageAspectRatio === '3:4' ? 'selected' : ''}>3:4 (Standard Portrait)</option>
          <option value="3:2"  ${s.imageAspectRatio === '3:2' ? 'selected' : ''}>3:2 (Photo Landscape)</option>
          <option value="2:3"  ${s.imageAspectRatio === '2:3' ? 'selected' : ''}>2:3 (Photo Portrait)</option>
          <option value="21:9" ${s.imageAspectRatio === '21:9' ? 'selected' : ''}>21:9 (Ultrawide Cinema)</option>
        </select>
      `, 'Default aspect ratio / frame used when generating images (can also be cycled from the Chat composer).')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">AI Search</h3>
      ${this.toggle('Enable AI Search', 'set-aiSearchEnabled', s.aiSearchEnabled ?? true, 'Allow the AI agent to search the web and fetch documentation URLs.')}
      ${this.row('Search Provider', `
        <select id="set-aiSearchProvider" class="stab-select-wide">
          <option value="duckduckgo" ${(s.aiSearchProvider ?? 'duckduckgo') === 'duckduckgo' ? 'selected' : ''}>DuckDuckGo (Free, no key)</option>
          <option value="tavily"     ${s.aiSearchProvider === 'tavily' ? 'selected' : ''}>Tavily AI Search</option>
          <option value="serper"     ${s.aiSearchProvider === 'serper' ? 'selected' : ''}>Google Serper</option>
        </select>
      `, 'Provider used by the AI agent when searching the web.')}
      ${this.row('Search API Key', `
        <div class="stab-input-row">
          <input type="password" id="set-aiSearchApiKey" placeholder="Optional (required for Tavily / Serper)" value="${this.escapeAttr(s.aiSearchApiKey || '')}" autocomplete="off" />
          <button type="button" class="stab-btn" id="btn-toggle-ai-search-key">Show</button>
        </div>
      `, 'Not needed for DuckDuckGo. Required if you select Tavily AI Search or Google Serper.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">MCP Servers (Local AI)</h3>
      ${this.row('MCP Configuration', `
        <textarea id="set-mcpServersJson" class="stab-input-wide" rows="7" spellcheck="false" placeholder='{"mcpServers":{"filesystem":{"command":"npx","args":["-y","@modelcontextprotocol/server-filesystem","."]}}}' >${this.escapeAttr(s.mcpServersJson ?? '{\n  "mcpServers": {}\n}')}</textarea>
      `, 'Local stdio MCP servers. Uses the standard <code>mcpServers</code> configuration shape (the legacy <code>servers</code> array also works). Restart the current AI request after changing this.')}
    `;
  }

  // ── Terminal ───────────────────────────────────────────────────────────────
  private renderTerminal(s: AppSettings): string {
    return `
      <h2 class="stab-section-title">Terminal</h2>
      ${this.row('Shell', `
        <select id="set-terminalShell">
          <option value="cmd"        ${s.terminalShell === 'cmd'        ? 'selected' : ''}>Command Prompt (CMD)</option>
          <option value="powershell" ${s.terminalShell === 'powershell' ? 'selected' : ''}>PowerShell</option>
          <option value="bash"       ${s.terminalShell === 'bash'       ? 'selected' : ''}>Bash</option>
          <option value="zsh"        ${s.terminalShell === 'zsh'        ? 'selected' : ''}>Zsh</option>
          <option value="sh"         ${s.terminalShell === 'sh'         ? 'selected' : ''}>sh</option>
        </select>
      `, 'Changing shell restarts the open terminal.')}
      ${this.row('Font Size', `
        <input type="number" id="set-terminalFont" min="10" max="24" value="${s.terminalFontSize}" />
        <span class="stab-unit">px</span>
      `)}
    `;
  }

  // ── Advanced ───────────────────────────────────────────────────────────────
  private renderAdvanced(s: AppSettings): string {
    return `
      <h2 class="stab-section-title">Advanced</h2>
      <h3 class="stab-subsection-title">Updates</h3>
      ${this.row('Update Channel', `
        <select id="set-updateChannel">
          <option value="stable"  ${s.updateChannel === 'stable'  ? 'selected' : ''}>Stable</option>
          <option value="insider" ${s.updateChannel === 'insider' ? 'selected' : ''}>Insider</option>
        </select>
      `, 'Stable: well-tested releases. Insider: preview builds with latest features.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Security</h3>
      ${this.toggle('Sandbox', 'set-sandbox', s.sandbox, 'Enable Chromium sandbox for stronger security isolation. Requires restart.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Performance (Large Files)</h3>
      ${this.toggle('Large File Optimizations', 'set-largeFileOpt', s.largeFileOptimizations, 'Enable virtual scrolling and reduced tokenization for large files.')}
      ${this.row('Max Tokenization Line Length', `
        <input type="number" id="set-maxTokenLen" min="1000" max="100000" step="1000" value="${s.maxTokenizationLineLength}" />
        <span class="stab-unit">chars</span>
      `, 'Lines longer than this skip syntax highlighting.')}
      ${this.row('Stop Rendering After', `
        <input type="number" id="set-stopRender" min="10000" max="500000" step="10000" value="${s.stopRenderingLineAfter}" />
        <span class="stab-unit">chars</span>
      `, 'Stop rendering line content after this column to avoid DOM blowup.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">Experience</h3>
      ${this.toggle('Enable Easter Egg', 'set-easterEggEnabled', s.easterEggEnabled ?? true, 'Show the NexCode Easter egg after the editor has been idle for a while.')}
      ${this.toggle('Reduced Motion', 'set-reducedMotion', s.reducedMotion ?? false, 'Reduce non-essential interface animation and transitions.')}
      ${this.toggle('Show Hidden Files', 'set-showHiddenFiles', s.showHiddenFiles ?? false, 'Show dot-prefixed files and folders in Explorer by default.')}
      <div class="stab-divider"></div>
      <h3 class="stab-subsection-title">About</h3>
      <button type="button" class="stab-btn stab-btn-about" id="btn-settings-about">About NexCode IDE…</button>
    `;
  }

  // ── Helpers ────────────────────────────────────────────────────────────────
  private row(label: string, control: string, hint?: string): string {
    return `
      <div class="stab-row">
        <div class="stab-row-label">${label}</div>
        <div class="stab-row-control">
          ${control}
          ${hint ? `<p class="stab-hint">${hint}</p>` : ''}
        </div>
      </div>
    `;
  }

  private toggle(label: string, id: string, checked: boolean, hint?: string): string {
    return `
      <div class="stab-row">
        <div class="stab-row-label">${label}</div>
        <div class="stab-row-control">
          <label class="stab-toggle">
            <input type="checkbox" id="${id}" ${checked ? 'checked' : ''} />
            <span class="stab-toggle-track"></span>
          </label>
          ${hint ? `<p class="stab-hint">${hint}</p>` : ''}
        </div>
      </div>
    `;
  }

  // ── Bind controls ──────────────────────────────────────────────────────────
  private bindControls(s: AppSettings): void {
    // Appearance
    const wp = (patch: Partial<WallpaperSettings>) => {
      // read the latest value, not `s` from the last render
      const latest = this.activeScope === 'workspace' ? { ...this.current, ...this.workspaceOverrides } : this.current;
      // do not re-render the panel, to keep the scroll position
      this.patch({ wallpaper: { ...WALLPAPER, ...latest.wallpaper, ...patch } });
    };
    for (const key of ['enabled', 'type', 'speed', 'sound', 'focusMode', 'uiOpacity'] as const) {
      this.bind(`wp-${key}`, 'change', el => {
        const raw = (el as HTMLSelectElement).value;
        if (key !== 'type') wp({ [key]: JSON.parse(raw) });
        else if (raw === 'youtube') return;
        else if (raw.startsWith('ext:')) wp({ type: 'media', source: raw.slice(4), enabled: true });
        else wp({ type: raw as WallpaperSettings['type'], source: undefined });
      });
    }
    this.bind('wp-window', 'change', el => this.patch({ windowOpacity: Number((el as HTMLSelectElement).value) }));
    this.bind('wp-youtube', 'change', el => {
      const input = el as HTMLInputElement;
      const id = youtubeId(input.value.trim());
      input.setCustomValidity(id || !input.value ? '' : 'That is not a YouTube video link.');
      input.reportValidity();
      if (!id) return;
      wp({ enabled: true, type: 'youtube', source: id });
      const type = document.getElementById('wp-type') as HTMLSelectElement | null;
      if (type && !type.querySelector('option[value="youtube"]')) type.add(new Option('YouTube link', 'youtube'));
      if (type) type.value = 'youtube';
      const enabled = document.getElementById('wp-enabled') as HTMLSelectElement | null;
      if (enabled) enabled.value = 'true';
    });
    this.bind('wp-file', 'change', el => {
      const file = (el as HTMLInputElement).files?.[0];
      if (!file) return;
      void saveWallpaperFile(file).then((key) => {
        wp({ enabled: true, type: 'media', source: key });
        for (const [id, value] of [['wp-enabled', 'true'], ['wp-type', 'media']]) {
          const select = document.getElementById(id) as HTMLSelectElement | null;
          if (select) select.value = value;
        }
        window.dispatchEvent(new Event('nx-wallpaper-file'));
      });
    });
    this.bind('set-theme', 'change', el => this.patch({ theme: (el as HTMLSelectElement).value as AppTheme }));
    this.bind('set-iconTheme', 'change', el => this.patch({ iconTheme: (el as HTMLSelectElement).value }));
    this.bind('set-fontFamily', 'change', el => this.patch({ fontFamily: (el as HTMLSelectElement).value }));
    this.bind('set-editorFontFamily', 'change', el => this.patch({ editorFontFamily: (el as HTMLSelectElement).value }));
    const customFont = this.container.querySelector<HTMLInputElement>('#set-customFontFamily');
    this.container.querySelector('#btn-add-custom-font')?.addEventListener('click', () => {
      const font = customFont?.value.trim().replace(/\s+/g, ' ') ?? '';
      if (!font) return;
      const customFontFamilies = [...new Set([...(this.current.customFontFamilies ?? []), font])];
      this.patch({ customFontFamilies, editorFontFamily: font });
      this.render();
    });

    // Editor
    this.bind('set-fontSize', 'change', el => this.patch({ fontSize: Number((el as HTMLInputElement).value) }));
    this.bind('set-tabSize', 'change', el => this.patch({ tabSize: Number((el as HTMLInputElement).value) }));
    this.bind('set-wordWrap', 'change', el => this.patch({ wordWrap: (el as HTMLInputElement).checked }));
    this.bind('set-minimap', 'change', el => this.patch({ minimap: (el as HTMLInputElement).checked }));
    this.bind('set-bracketColor', 'change', el => this.patch({ bracketPairColorization: (el as HTMLInputElement).checked }));
    this.bind('set-bracketGuides', 'change', el => this.patch({ bracketPairGuides: (el as HTMLSelectElement).value as AppSettings['bracketPairGuides'] }));
    this.bind('set-wordSuggestions', 'change', el => this.patch({ wordBasedSuggestions: (el as HTMLSelectElement).value as AppSettings['wordBasedSuggestions'] }));
    this.bind('set-autoSave', 'change', el => this.patch({ autoSave: (el as HTMLInputElement).checked }));
    this.bind('set-autoSaveDelay', 'change', el => this.patch({ autoSaveDelayMs: Number((el as HTMLInputElement).value) }));

    // Cursor & Scroll
    this.bind('set-cursorBlinking', 'change', el => this.patch({ cursorBlinking: (el as HTMLSelectElement).value as AppSettings['cursorBlinking'] }));
    this.bind('set-cursorSmoothAnim', 'change', el => this.patch({ cursorSmoothCaretAnimation: (el as HTMLSelectElement).value as AppSettings['cursorSmoothCaretAnimation'] }));
    this.bind('set-smoothScrolling', 'change', el => this.patch({ smoothScrolling: (el as HTMLInputElement).checked }));
    this.bind('set-hoverDelay', 'change', el => this.patch({ hoverDelay: Number((el as HTMLInputElement).value) }));

    // AI
    this.bind('set-aiProvider', 'change', el => {
      this.patch({ aiProvider: (el as HTMLSelectElement).value as AppSettings['aiProvider'] });
      this.compatibleModelsCache = [];
      this.render();
    });
    const geminiKey = this.container.querySelector<HTMLInputElement>('#set-geminiKey');
    geminiKey?.addEventListener('change', () => this.patch({ geminiApiKey: geminiKey.value.trim() }));
    this.bindKeyVisibility('set-geminiKey', 'btn-toggle-gemini-key');
    const geminiModel = this.container.querySelector<HTMLSelectElement>('#set-geminiModel');
    geminiModel?.addEventListener('change', () => this.patch({ geminiModel: geminiModel.value.trim() }));
    const orKey = this.container.querySelector<HTMLInputElement>('#set-openRouterKey');
    orKey?.addEventListener('change', () => this.patch({ openRouterApiKey: orKey.value.trim() }));
    this.bindKeyVisibility('set-openRouterKey', 'btn-toggle-openrouter-key');
    const orModel = this.container.querySelector<HTMLInputElement>('#set-openRouterModel');
    orModel?.addEventListener('change', () => this.patch({ openRouterModel: orModel.value.trim() }));
    const claudeKey = this.container.querySelector<HTMLInputElement>('#set-claudeKey');
    claudeKey?.addEventListener('change', () => this.patch({ claudeApiKey: claudeKey.value.trim() }));
    this.bindKeyVisibility('set-claudeKey', 'btn-toggle-claude-key');
    const claudeModel = this.container.querySelector<HTMLInputElement>('#set-claudeModel');
    claudeModel?.addEventListener('change', () => this.patch({ claudeModel: claudeModel.value.trim() }));
    const localUrl = this.container.querySelector<HTMLInputElement>('#set-localAiBaseUrl');
    localUrl?.addEventListener('change', () => {
      this.patch({ localAiBaseUrl: localUrl.value.trim() });
      void this.refreshLocalModels();
    });
    const localModel = this.container.querySelector<HTMLInputElement>('#set-localAiModel');
    localModel?.addEventListener('change', () => this.patch({ localAiModel: localModel.value.trim() }));
    this.bindSearchableModelPicker(
      'set-localAiModel',
      'btn-toggle-local-models',
      'set-localModelDropdown',
      () => this.localModelsCache,
      (val) => this.patch({ localAiModel: val }),
    );
    this.container.querySelector('#btn-detect-local-models')?.addEventListener('click', () => void this.refreshLocalModels());
    const compatibleProvider = isCompatibleAiProvider(this.current.aiProvider) ? this.current.aiProvider : null;
    if (compatibleProvider) {
      const apiKey = this.container.querySelector<HTMLInputElement>('#set-compatibleApiKey');
      apiKey?.addEventListener('change', () => this.patchCompatibleAiProvider(compatibleProvider, { apiKey: apiKey.value.trim() }));
      this.bindKeyVisibility('set-compatibleApiKey', 'btn-toggle-compatible-key');
      const baseUrl = this.container.querySelector<HTMLInputElement>('#set-compatibleBaseUrl');
      baseUrl?.addEventListener('change', () => this.patchCompatibleAiProvider(compatibleProvider, { baseUrl: baseUrl.value.trim() }));
      const model = this.container.querySelector<HTMLInputElement>('#set-compatibleModel');
      model?.addEventListener('change', () => this.patchCompatibleAiProvider(compatibleProvider, { model: model.value.trim() }));
      this.bindSearchableModelPicker(
        'set-compatibleModel',
        'btn-toggle-compatible-models',
        'set-compatibleModelDropdown',
        () => this.compatibleModelsCache,
        (val) => this.patchCompatibleAiProvider(compatibleProvider, { model: val }),
      );
      this.container.querySelector('#btn-detect-compatible-models')?.addEventListener('click', () => void this.refreshCompatibleModels());
    }
    const mcpServers = this.container.querySelector<HTMLTextAreaElement>('#set-mcpServersJson');
    mcpServers?.addEventListener('change', () => this.patch({ mcpServersJson: mcpServers.value.trim() || '{\n  "mcpServers": {}\n}' }));
    this.bind('set-commandApproval', 'change', el => this.patch({ commandApproval: (el as HTMLSelectElement).value as AppSettings['commandApproval'] }));
    this.bind('set-thinkingLevel', 'change', el => this.patch({ thinkingLevel: (el as HTMLSelectElement).value as AppSettings['thinkingLevel'] }));
    this.bind('set-imageProvider', 'change', el => this.patch({ imageProvider: (el as HTMLSelectElement).value as AppSettings['imageProvider'] }));
    this.bind('set-imageAspectRatio', 'change', el => this.patch({ imageAspectRatio: (el as HTMLSelectElement).value as AppSettings['imageAspectRatio'] }));
    this.bind('set-aiSearchEnabled', 'change', el => this.patch({ aiSearchEnabled: (el as HTMLInputElement).checked }));
    this.bind('set-aiSearchProvider', 'change', el => this.patch({ aiSearchProvider: (el as HTMLSelectElement).value as AppSettings['aiSearchProvider'] }));
    const aiSearchKey = this.container.querySelector<HTMLInputElement>('#set-aiSearchApiKey');
    aiSearchKey?.addEventListener('change', () => this.patch({ aiSearchApiKey: aiSearchKey.value.trim() }));
    this.bindKeyVisibility('set-aiSearchApiKey', 'btn-toggle-ai-search-key');

    // Terminal
    this.bind('set-terminalShell', 'change', el => this.patch({ terminalShell: (el as HTMLSelectElement).value as AppSettings['terminalShell'] }));
    this.bind('set-terminalFont', 'change', el => this.patch({ terminalFontSize: Number((el as HTMLInputElement).value) }));

    // Extensions
    this.container.querySelectorAll<HTMLImageElement>('.stab-ext-icon').forEach((img) => {
      img.addEventListener('error', () => {
        const fallback = document.createElement('span');
        fallback.className = 'stab-ext-icon stab-ext-icon-fallback';
        fallback.setAttribute('aria-hidden', 'true');
        fallback.textContent = '◇';
        img.replaceWith(fallback);
      }, { once: true });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-action="uninstall-ext"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const extId = btn.dataset.extId;
        if (!extId) return;
        this.extensionFeedback = null;
        this.pendingUninstallId = extId;
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-action="cancel-uninstall-ext"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pendingUninstallId = null;
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-action="confirm-uninstall-ext"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const extId = btn.dataset.extId;
        const ext = this.installedExtensions.find((item) => item.id === extId);
        if (!ext || !this.onUninstallExtension) return;
        this.pendingUninstallId = null;
        this.removingExtensionId = ext.id;
        this.extensionFeedback = null;
        this.render();
        try {
          await this.onUninstallExtension(ext);
          this.extensionFeedback = {
            kind: 'success',
            text: `Uninstalled "${ext.name}" (${ext.paths.length > 1 ? `${ext.paths.length} files removed` : 'removed'}).`,
          };
        } catch (err) {
          this.extensionFeedback = {
            kind: 'error',
            text: `Failed to uninstall "${ext.name}": ${err instanceof Error ? err.message : String(err)}`,
          };
        } finally {
          this.removingExtensionId = null;
          if (this.activeCategory === 'extensions') {
            this.render();
          }
        }
      });
    });

    // Advanced
    this.bind('set-updateChannel', 'change', el => {
      const ch = (el as HTMLSelectElement).value as UpdateChannel;
      this.patch({ updateChannel: ch });
      void window.electronAPI.setUpdateChannel(ch);
    });
    this.bind('set-sandbox', 'change', el => this.patch({ sandbox: (el as HTMLInputElement).checked }));
    this.bind('set-largeFileOpt', 'change', el => this.patch({ largeFileOptimizations: (el as HTMLInputElement).checked }));
    this.bind('set-maxTokenLen', 'change', el => this.patch({ maxTokenizationLineLength: Number((el as HTMLInputElement).value) }));
    this.bind('set-stopRender', 'change', el => this.patch({ stopRenderingLineAfter: Number((el as HTMLInputElement).value) }));
    this.bind('set-easterEggEnabled', 'change', el => this.patch({ easterEggEnabled: (el as HTMLInputElement).checked }));
    this.bind('set-reducedMotion', 'change', el => this.patch({ reducedMotion: (el as HTMLInputElement).checked }));
    this.bind('set-showHiddenFiles', 'change', el => this.patch({ showHiddenFiles: (el as HTMLInputElement).checked }));
    // Expanded Text Editor settings
    this.bind('set-lineHeight', 'change', el => this.patch({ lineHeight: Number((el as HTMLInputElement).value) || 0 }));
    this.bind('set-fontLigatures', 'change', el => this.patch({ fontLigatures: (el as HTMLInputElement).checked }));
    this.bind('set-lineNumbers', 'change', el => this.patch({ lineNumbers: (el as HTMLSelectElement).value as AppSettings['lineNumbers'] }));
    this.bind('set-renderWhitespace', 'change', el => this.patch({ renderWhitespace: (el as HTMLSelectElement).value as AppSettings['renderWhitespace'] }));
    this.bind('set-renderLineHighlight', 'change', el => this.patch({ renderLineHighlight: (el as HTMLSelectElement).value as AppSettings['renderLineHighlight'] }));
    this.bind('set-cursorStyle', 'change', el => this.patch({ cursorStyle: (el as HTMLSelectElement).value as AppSettings['cursorStyle'] }));
    this.bind('set-minimapSide', 'change', el => this.patch({ minimapSide: (el as HTMLSelectElement).value as AppSettings['minimapSide'] }));
    this.bind('set-stickyScroll', 'change', el => this.patch({ stickyScroll: (el as HTMLInputElement).checked }));
    this.bind('set-scrollBeyondLastLine', 'change', el => this.patch({ scrollBeyondLastLine: (el as HTMLInputElement).checked }));
    this.bind('set-mouseWheelZoom', 'change', el => this.patch({ mouseWheelZoom: (el as HTMLInputElement).checked }));
    this.bind('set-formatOnPaste', 'change', el => this.patch({ formatOnPaste: (el as HTMLInputElement).checked }));
    this.container.querySelector('#btn-settings-about')?.addEventListener('click', () => {
      try { window.electronAPI.showAboutWindow(); } catch { /* ignore */ }
    });
  }

  private bind(id: string, event: string, handler: (el: HTMLElement) => void): void {
    const el = this.container.querySelector(`#${id}`);
    el?.addEventListener(event, () => handler(el as HTMLElement));
  }

  private bindKeyVisibility(inputId: string, buttonId: string): void {
    const input = this.container.querySelector<HTMLInputElement>(`#${inputId}`);
    const btn = this.container.querySelector(`#${buttonId}`);
    btn?.addEventListener('click', () => {
      if (!input || !btn) return;
      if (input.type === 'password') { input.type = 'text'; btn.textContent = 'Hide'; }
      else { input.type = 'password'; btn.textContent = 'Show'; }
    });
  }

  private patch(partial: Partial<AppSettings>): void {
    if (this.activeScope === 'workspace' && this.workspacePath && window.electronAPI.setWorkspaceSettings) {
      this.workspaceOverrides = { ...this.workspaceOverrides, ...partial };
      void window.electronAPI.setWorkspaceSettings(partial, this.workspacePath);
      this.onChange(partial);
      return;
    }
    this.current = { ...this.current, ...partial };
    this.onChange(partial);
  }

  private patchCompatibleAiProvider(
    provider: CompatibleAiProvider,
    partial: Partial<CompatibleAiProviderSettings>,
  ): void {
    const settings = {
      ...COMPATIBLE_AI_PROVIDER_DEFAULTS[provider],
      ...this.current.compatibleAiProviders?.[provider],
      ...partial,
    };
    this.compatibleModelsCache = [];
    this.patch({
      compatibleAiProviders: {
        ...this.current.compatibleAiProviders,
        [provider]: settings,
      },
    });
  }

  async refreshGeminiModels(): Promise<void> {
    try {
      const models = await window.electronAPI.listGeminiModels();
      if (models.length > 0) this.geminiModelsCache = models;
    } catch { /* keep fallback */ }
  }

  /** Re-query the local server and update the datalist/status in place (no full re-render). */
  async refreshLocalModels(): Promise<void> {
    const status = this.container.querySelector<HTMLElement>('#local-ai-status');
    if (status) status.textContent = 'Checking local server…';
    try {
      this.localModelsCache = await window.electronAPI.listLocalModels();
    } catch {
      this.localModelsCache = [];
    }
    const el = this.container.querySelector<HTMLElement>('#local-ai-status');
    if (el) {
      el.textContent = this.localModelsCache.length > 0
        ? `Found ${this.localModelsCache.length} model(s) on the server.`
        : 'No models found — is the server running (e.g. "ollama serve") and a model pulled?';
    }
  }

  async refreshCompatibleModels(): Promise<void> {
    const provider = this.current.aiProvider;
    if (!isCompatibleAiProvider(provider)) return;
    const status = this.container.querySelector<HTMLElement>('#compatible-ai-status');
    const button = this.container.querySelector<HTMLButtonElement>('#btn-detect-compatible-models');
    if (status) status.textContent = `Loading ${COMPATIBLE_AI_PROVIDER_LABELS[provider]} models…`;
    if (button) button.disabled = true;
    try {
      this.compatibleModelsCache = await window.electronAPI.listCompatibleModels(provider);
    } catch {
      this.compatibleModelsCache = [];
    } finally {
      if (button) button.disabled = false;
    }
    const currentStatus = this.container.querySelector<HTMLElement>('#compatible-ai-status');
    if (currentStatus) {
      currentStatus.textContent = this.compatibleModelsCache.length
        ? `Found ${this.compatibleModelsCache.length} model(s).`
        : 'No models returned. Check the API key and base URL, or enter a model ID manually.';
    }
  }

  private bindSearchableModelPicker(
    inputId: string,
    toggleId: string,
    dropdownId: string,
    getOptions: () => { value: string; label: string }[],
    onSelect: (value: string) => void,
  ): void {
    const input = this.container.querySelector<HTMLInputElement>(`#${inputId}`);
    const toggle = this.container.querySelector<HTMLButtonElement>(`#${toggleId}`);
    const dropdown = this.container.querySelector<HTMLElement>(`#${dropdownId}`);
    if (!input || !toggle || !dropdown) return;

    let activeIdx = -1;
    let filtered: { value: string; label: string }[] = [];

    const close = () => {
      dropdown.hidden = true;
      activeIdx = -1;
    };

    const renderList = (query: string) => {
      const q = query.trim().toLowerCase();
      const all = getOptions();
      filtered = q
        ? all.filter((m) => m.value.toLowerCase().includes(q) || m.label.toLowerCase().includes(q))
        : all;

      if (filtered.length === 0) {
        dropdown.hidden = true;
        dropdown.innerHTML = '';
        return;
      }

      if (activeIdx >= filtered.length) activeIdx = 0;
      dropdown.innerHTML = filtered
        .map(
          (m, i) =>
            `<button type="button" class="stab-model-option${i === activeIdx ? ' is-active' : ''}" data-idx="${i}" title="${this.escapeAttr(m.label)}">${this.escapeAttr(m.label)}</button>`,
        )
        .join('');
      dropdown.hidden = false;

      dropdown.querySelectorAll('.stab-model-option').forEach((btn) => {
        btn.addEventListener('mousedown', (e) => {
          e.preventDefault();
          const idx = Number((btn as HTMLElement).dataset.idx);
          const picked = filtered[idx];
          if (picked) {
            input.value = picked.value;
            onSelect(picked.value);
            close();
          }
        });
      });
    };

    input.addEventListener('focus', () => renderList(''));
    input.addEventListener('input', () => {
      activeIdx = 0;
      renderList(input.value);
    });
    input.addEventListener('keydown', (e) => {
      if (dropdown.hidden) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          renderList('');
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % filtered.length;
        renderList(input.value);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
        renderList(input.value);
      } else if (e.key === 'Enter' && activeIdx >= 0 && filtered[activeIdx]) {
        e.preventDefault();
        const picked = filtered[activeIdx];
        input.value = picked.value;
        onSelect(picked.value);
        close();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(close, 120);
    });
    toggle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (dropdown.hidden) {
        input.focus();
        renderList('');
      } else {
        close();
      }
    });
  }

  private renderGeminiModelOptions(selectedModel: string): string {
    const selected = selectedModel || 'gemini-2.5-flash';
    const models = this.geminiModelsCache ?? GEMINI_MODEL_FALLBACK;
    const hasSelected = models.some(m => m.value === selected);
    const custom = hasSelected ? '' : `<option value="${this.escapeAttr(selected)}" selected>${this.escapeAttr(selected)}</option>`;
    return custom + models.map(m => `<option value="${this.escapeAttr(m.value)}" ${m.value === selected ? 'selected' : ''}>${m.label}</option>`).join('');
  }

  private renderThemeOptions(selected: AppTheme): string {
    const builtIn = THEME_OPTIONS.map(
      (o) => `<option value="${this.escapeAttr(o.value)}" ${o.value === selected ? 'selected' : ''}>${this.escapeAttr(o.label)}</option>`,
    );
    const custom = this.colorThemes.map(
      (t) => `<option value="${this.escapeAttr(t.id)}" ${t.id === selected ? 'selected' : ''}>${this.escapeAttr(t.label)}</option>`,
    );
    const allValues = new Set<string>([
      ...THEME_OPTIONS.map((o) => o.value),
      ...this.colorThemes.map((t) => t.id),
    ]);
    const extra = allValues.has(selected)
      ? ''
      : `<option value="${this.escapeAttr(selected)}" selected>${this.escapeAttr(selected)} (not installed)</option>`;
    return extra + [...builtIn, ...custom].join('');
  }

  private renderIconThemeOptions(selected: string): string {
    const options = [
      { id: 'default', label: 'NexCode Default' },
      ...this.iconThemes,
    ];
    const hasSelected = options.some(o => o.id === selected);
    const extra = hasSelected
      ? ''
      : `<option value="${this.escapeAttr(selected)}" selected>${this.escapeAttr(selected)} (not installed)</option>`;
    return extra + options.map(o => `<option value="${this.escapeAttr(o.id)}" ${o.id === selected ? 'selected' : ''}>${this.escapeAttr(o.label)}</option>`).join('');
  }

  private renderEditorFontOptions(selected: string): string {
    const safeSelected = selected ?? EDITOR_FONT_OPTIONS[0].value;
    const custom = (this.current.customFontFamilies ?? []).map(f => ({ value: f, label: this.fontLabel(f) }));
    const options = [...EDITOR_FONT_OPTIONS, ...custom];
    const hasSelected = options.some(o => o.value === safeSelected);
    const extra = hasSelected ? '' : `<option value="${this.escapeAttr(safeSelected)}" selected>${this.escapeAttr(this.fontLabel(safeSelected))}</option>`;
    return extra + options.map(o => `<option value="${this.escapeAttr(o.value)}" ${o.value === safeSelected ? 'selected' : ''}>${this.escapeAttr(o.label)}</option>`).join('');
  }

  private renderUiFontOptions(selected: string): string {
    const safeSelected = selected ?? UI_FONT_OPTIONS[0].value;
    const options = [...UI_FONT_OPTIONS];
    const hasSelected = options.some(o => o.value === safeSelected);
    const extra = hasSelected ? '' : `<option value="${this.escapeAttr(safeSelected)}" selected>${this.escapeAttr(this.fontLabel(safeSelected))}</option>`;
    return extra + options.map(o => `<option value="${this.escapeAttr(o.value)}" ${o.value === safeSelected ? 'selected' : ''}>${this.escapeAttr(o.label)}</option>`).join('');
  }

  private fontLabel(font: string): string {
    return font.split(',')[0].trim().replace(/^"|"$/g, '') || font;
  }

  private escapeAttr(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}
