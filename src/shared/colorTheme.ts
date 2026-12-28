/**
 * VS Code Color Theme parser (JSON / JSONC) and converter for Monaco + NexCode CSS variables.
 */

export interface TokenThemeRule {
  token: string;
  foreground?: string;
  background?: string;
  fontStyle?: string;
}

export interface LoadedColorTheme {
  id: string;
  monacoId: string;
  label: string;
  extensionId: string;
  uiTheme: string;
  base: 'vs' | 'vs-dark' | 'hc-black';
  colors: Record<string, string>;
  rules: TokenThemeRule[];
  cssVars: Record<string, string>;
}

interface RawVsCodeTheme {
  name?: string;
  type?: string;
  include?: string;
  colors?: Record<string, unknown>;
  tokenColors?: Array<{
    name?: string;
    scope?: string | string[];
    settings?: {
      foreground?: string;
      background?: string;
      fontStyle?: string;
    };
  }>;
}

/**
 * Strip JSONC single-line comments, block comments, and trailing commas
 * without modifying string literals.
 */
export function stripJsonComments(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n') i++;
      if (i < input.length) out += '\n';
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i += 1;
      continue;
    }

    out += ch;
  }

  // Remove trailing commas before } or ] outside strings
  let result = '';
  inString = false;
  escape = false;
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    if (inString) {
      result += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      if (out[j] === '}' || out[j] === ']') {
        continue;
      }
    }
    result += ch;
  }

  return result;
}

export function sanitizeHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function toMonacoTokenColor(hex: string | undefined): string | undefined {
  if (!hex) return undefined;
  const raw = hex.slice(1);
  if (raw.length === 3) {
    return raw.split('').map((c) => c + c).join('');
  }
  if (raw.length === 4) {
    return raw.slice(0, 3).split('').map((c) => c + c).join('');
  }
  if (raw.length === 8) {
    return raw.slice(0, 6);
  }
  return raw;
}

export function toSafeMonacoThemeId(id: string): string {
  const slug = id.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `nexcode-ext-${slug || 'theme'}`;
}

export function parseVsCodeColorTheme(
  rawJson: string,
  meta: {
    id: string;
    label: string;
    extensionId: string;
    uiTheme?: string;
  },
): LoadedColorTheme | null {
  let parsed: RawVsCodeTheme;
  try {
    parsed = JSON.parse(stripJsonComments(rawJson)) as RawVsCodeTheme;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const uiTheme = meta.uiTheme || (parsed.type === 'light' ? 'vs' : 'vs-dark');
  const base: 'vs' | 'vs-dark' | 'hc-black' =
    uiTheme === 'vs'
      ? 'vs'
      : uiTheme === 'hc-black' || uiTheme === 'hc-light'
        ? 'hc-black'
        : 'vs-dark';

  const colors: Record<string, string> = {};
  if (parsed.colors && typeof parsed.colors === 'object') {
    for (const [key, value] of Object.entries(parsed.colors)) {
      const hex = sanitizeHexColor(value);
      if (hex) colors[key] = hex;
    }
  }

  const rules: TokenThemeRule[] = [];
  if (Array.isArray(parsed.tokenColors)) {
    for (const entry of parsed.tokenColors) {
      const settings = entry?.settings;
      if (!settings) continue;
      const foreground = toMonacoTokenColor(sanitizeHexColor(settings.foreground));
      const background = toMonacoTokenColor(sanitizeHexColor(settings.background));
      const fontStyle = typeof settings.fontStyle === 'string' ? settings.fontStyle.trim() : undefined;
      if (!foreground && !background && fontStyle === undefined) continue;

      const scopes = Array.isArray(entry.scope)
        ? entry.scope
        : typeof entry.scope === 'string'
          ? entry.scope.split(',')
          : [];

      if (scopes.length === 0) continue;
      for (const rawScope of scopes) {
        const token = String(rawScope).trim();
        if (!token) continue;
        const rule: TokenThemeRule = { token };
        if (foreground) rule.foreground = foreground;
        if (background) rule.background = background;
        if (fontStyle !== undefined) rule.fontStyle = fontStyle;
        rules.push(rule);
      }
    }
  }

  const isLight = base === 'vs';
  const pick = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      if (colors[k]) return colors[k];
    }
    return undefined;
  };

  const editorBg = pick('editor.background') ?? (isLight ? '#ffffff' : '#1e1e1e');
  const sidebarBg = pick('sideBar.background', 'editor.background') ?? (isLight ? '#f3f3f3' : '#252526');
  const activityBg = pick('activityBar.background', 'sideBar.background') ?? sidebarBg;
  const tabInactiveBg = pick('tab.inactiveBackground', 'editorGroupHeader.tabsBackground', 'sideBar.background') ?? sidebarBg;
  const tabActiveBg = pick('tab.activeBackground', 'editor.background') ?? editorBg;
  const titlebarBg = pick('titleBar.activeBackground', 'sideBar.background') ?? sidebarBg;
  const statusbarBg = pick('statusBar.background', 'sideBar.background') ?? sidebarBg;
  const inputBg = pick('input.background', 'dropdown.background', 'editor.background') ?? editorBg;
  const dropdownBg = pick('dropdown.background', 'editorWidget.background', 'sideBar.background') ?? sidebarBg;
  const terminalBg = pick('terminal.background', 'panel.background', 'editor.background') ?? editorBg;
  const panelBg = pick('panel.background', 'sideBar.background') ?? sidebarBg;

  const fgPrimary = pick('foreground', 'editor.foreground') ?? (isLight ? '#333333' : '#cccccc');
  const fgSecondary = pick('sideBar.foreground', 'tab.inactiveForeground', 'descriptionForeground') ?? fgPrimary;
  const fgMuted = pick('descriptionForeground', 'editorLineNumber.foreground', 'tab.inactiveForeground') ?? (isLight ? '#6e6e6e' : '#8a8a8a');
  const statusbarFg = pick('statusBar.foreground', 'foreground') ?? fgPrimary;
  const accent = pick('focusBorder', 'textLink.foreground', 'button.background', 'activityBar.activeBorder') ?? (isLight ? '#005fb8' : '#3794ff');
  const border = pick('panel.border', 'sideBar.border', 'editorGroup.border', 'contrastBorder') ?? (isLight ? '#e0e0e0' : '#3c3c3c');
  const borderSubtle = pick('tab.border', 'editorGroupHeader.tabsBorder', 'sideBar.border', 'panel.border') ?? border;
  const selectedBg = pick('list.activeSelectionBackground', 'editor.selectionBackground', 'list.inactiveSelectionBackground') ?? (isLight ? '#e4e6f1' : '#37373d');
  const hoverBg = pick('list.hoverBackground', 'toolbar.hoverBackground') ?? (isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.06)');

  const cssVars: Record<string, string> = {
    '--bg-app': editorBg,
    '--bg-sidebar': sidebarBg,
    '--bg-activity': activityBg,
    '--bg-editor': editorBg,
    '--bg-panel': panelBg,
    '--bg-hover': hoverBg,
    '--bg-active': selectedBg,
    '--bg-selected': selectedBg,
    '--bg-tab': tabInactiveBg,
    '--bg-tab-active': tabActiveBg,
    '--bg-titlebar': titlebarBg,
    '--bg-statusbar': statusbarBg,
    '--bg-input': inputBg,
    '--bg-terminal': terminalBg,
    '--bg-dropdown': dropdownBg,
    '--text-primary': fgPrimary,
    '--text-secondary': fgSecondary,
    '--text-muted': fgMuted,
    '--text-accent': accent,
    '--text-link': pick('textLink.foreground') ?? accent,
    '--text-statusbar': statusbarFg,
    '--border': border,
    '--border-subtle': borderSubtle,
    '--border-strong': pick('input.border', 'focusBorder', 'panel.border') ?? border,
    '--focus-border': pick('focusBorder') ?? accent,
    '--accent': accent,
    '--accent-primary': pick('button.background', 'focusBorder') ?? accent,
    '--danger': pick('errorForeground', 'editorError.foreground') ?? '#f14c4c',
    '--warning': pick('editorWarning.foreground') ?? '#cca700',
    '--success': pick('terminal.ansiGreen', 'gitDecoration.addedResourceForeground') ?? '#89d185',
  };

  return {
    id: meta.id,
    monacoId: toSafeMonacoThemeId(meta.id),
    label: meta.label || parsed.name || meta.id,
    extensionId: meta.extensionId,
    uiTheme,
    base,
    colors,
    rules,
    cssVars,
  };
}
