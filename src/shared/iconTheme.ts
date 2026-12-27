/**
 * VS Code-compatible File Icon Theme parser and resolver.
 * Shared between tests, main/renderer, and .vsix / .hsixet extension loading.
 */
import { bytesToDataUrl, getImageMimeType, isSafeRelativeAssetPath } from './vsix';

export interface IconDefinition {
  iconPath?: string;
}

export interface IconThemeJson {
  iconDefinitions?: Record<string, IconDefinition>;
  file?: string;
  folder?: string;
  folderExpanded?: string;
  rootFolder?: string;
  rootFolderExpanded?: string;
  fileExtensions?: Record<string, string>;
  fileNames?: Record<string, string>;
  folderNames?: Record<string, string>;
  folderNamesExpanded?: Record<string, string>;
  languageIds?: Record<string, string>;
  light?: Partial<Omit<IconThemeJson, 'iconDefinitions' | 'light' | 'highContrast'>>;
  highContrast?: Partial<Omit<IconThemeJson, 'iconDefinitions' | 'light' | 'highContrast'>>;
}

export interface LoadedIconTheme {
  id: string;
  label: string;
  extensionId: string;
  definition: IconThemeJson;
  /** Map from normalized relative asset path (or definition key) -> data:image/... URL */
  assets: Record<string, string>;
  /** Map from iconDefinition key -> normalized relative asset path */
  resolvedPaths: Record<string, string>;
}

/** Lightweight metadata for Settings dropdown. */
export interface IconThemeOption {
  id: string;
  label: string;
  extensionId?: string;
}

export function isIconThemeJson(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const defs = (parsed as Record<string, unknown>)['iconDefinitions'];
    return Boolean(defs && typeof defs === 'object' && !Array.isArray(defs));
  } catch {
    return false;
  }
}

export function parseIconThemeJson(raw: string): IconThemeJson | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const defs = obj['iconDefinitions'];
    if (!defs || typeof defs !== 'object' || Array.isArray(defs)) return null;
    return parsed as IconThemeJson;
  } catch {
    return null;
  }
}

/**
 * Resolve a relative iconPath against the directory containing the icon theme JSON.
 * Returns null if the resulting path escapes the extension root or uses a URL scheme.
 */
export function resolveRelativeIconPath(jsonDir: string, rawIconPath: string): string | null {
  const trimmed = rawIconPath.trim();
  if (!trimmed || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
  const cleaned = trimmed.replace(/\\/g, '/');
  if (cleaned.startsWith('/')) return null;

  const baseSegments = jsonDir
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg && seg !== '.');

  const combined = [...baseSegments, ...cleaned.split('/')];
  const resolved: string[] = [];
  for (const seg of combined) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (resolved.length === 0) return null;
      resolved.pop();
    } else {
      resolved.push(seg);
    }
  }

  const out = resolved.join('/');
  return isSafeRelativeAssetPath(out) ? out : null;
}

function getStringMap(map: Record<string, string> | undefined): Map<string, string> {
  const result = new Map<string, string>();
  if (!map || typeof map !== 'object') return result;
  for (const [key, value] of Object.entries(map)) {
    if (typeof value === 'string' && value.trim()) {
      result.set(key.toLowerCase(), value.trim());
    }
  }
  return result;
}

/**
 * Returns the matching iconDefinition key for a file or folder.
 */
export function resolveIconDefinitionKey(
  definition: IconThemeJson,
  name: string,
  isDirectory: boolean,
  isExpanded = false,
): string | null {
  const lower = name.toLowerCase();

  if (isDirectory) {
    if (isExpanded) {
      const expandedNames = getStringMap(definition.folderNamesExpanded);
      const hit = expandedNames.get(lower);
      if (hit) return hit;
    }
    const folderNames = getStringMap(definition.folderNames);
    const folderHit = folderNames.get(lower);
    if (folderHit) return folderHit;
    if (isExpanded && typeof definition.folderExpanded === 'string' && definition.folderExpanded.trim()) {
      return definition.folderExpanded.trim();
    }
    if (typeof definition.folder === 'string' && definition.folder.trim()) {
      return definition.folder.trim();
    }
    return null;
  }

  const fileNames = getStringMap(definition.fileNames);
  const nameHit = fileNames.get(lower);
  if (nameHit) return nameHit;

  const fileExtensions = getStringMap(definition.fileExtensions);
  if (fileExtensions.size > 0) {
    const parts = lower.split('.');
    for (let i = 1; i < parts.length; i += 1) {
      const ext = parts.slice(i).join('.');
      const extHit = fileExtensions.get(ext);
      if (extHit) return extHit;
    }
  }

  if (typeof definition.file === 'string' && definition.file.trim()) {
    return definition.file.trim();
  }
  return null;
}

/**
 * Collect all unique icon definition keys referenced by the theme so we only
 * load and base64-encode icons that are actually used.
 */
export function buildIconThemeResolvedPaths(
  definition: IconThemeJson,
  jsonDir: string,
): Record<string, string> {
  const resolvedPaths: Record<string, string> = {};
  const defs = definition.iconDefinitions;
  if (!defs) return resolvedPaths;

  for (const [key, entry] of Object.entries(defs)) {
    const iconPath = entry?.iconPath;
    if (typeof iconPath !== 'string') continue;
    const resolved = resolveRelativeIconPath(jsonDir, iconPath);
    if (!resolved) continue;
    if (!getImageMimeType(resolved)) continue;
    resolvedPaths[key] = resolved;
  }
  return resolvedPaths;
}

export function resolveIconThemeUrl(
  theme: LoadedIconTheme | null | undefined,
  name: string,
  isDirectory: boolean,
  isExpanded = false,
): { url: string; key: string } | null {
  if (!theme) return null;
  const key = resolveIconDefinitionKey(theme.definition, name, isDirectory, isExpanded);
  if (!key) return null;
  const assetPath = theme.resolvedPaths[key];
  if (!assetPath) return null;
  const url = theme.assets[assetPath];
  if (!url) return null;
  return { url, key };
}

export function encodeIconAssetBytes(filePath: string, bytes: Uint8Array, maxBytes: number): string | null {
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null;
  const mime = getImageMimeType(filePath);
  if (!mime) return null;
  return bytesToDataUrl(bytes, mime);
}
