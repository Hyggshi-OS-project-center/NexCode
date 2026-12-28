/**
 * Supported local extension manifests:
 * - .vsix  — ZIP archive chứa extension/package.json (VSCode format)
 * - .hsixet — INI-like manifest OR ZIP archive containing an activate file (NexCode native format)
 */
import { unzipSync, strFromU8 } from 'fflate';

export interface VsixCommandContribution {
  id: string;
  title: string;
  category?: string;
  /** VSCode raw field alias — normalized to id on parse */
  command?: string;
}

export interface VsixIconThemeContribution {
  id: string;
  label: string;
  path: string;
}

export interface VsixThemeContribution {
  id?: string;
  label: string;
  uiTheme?: string;
  path: string;
}

export interface VsixViewContainerContribution {
  id: string;
  title: string;
  icon?: string;
}

export interface VsixViewContribution {
  id: string;
  name?: string;
  type?: string;
  when?: string;
}

export interface VsixExtensionManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  main?: string;
  icon?: string;
  theme?: string;
  themeCss?: string;
  iconTheme?: string;
  iconThemeLabel?: string;
  iconThemePath?: string;
  audio?: string;
  error?: string;
  activationEvents?: string[];
  contributes?: {
    commands?: VsixCommandContribution[];
    iconThemes?: VsixIconThemeContribution[];
    themes?: VsixThemeContribution[];
    viewsContainers?: {
      activitybar?: VsixViewContainerContribution[];
      panel?: VsixViewContainerContribution[];
    };
    views?: Record<string, VsixViewContribution[]>;
  };
  commands?: VsixCommandContribution[];
  iconThemes?: VsixIconThemeContribution[];
  /** Internal ZIP directory prefix (e.g. "extension/" or "my-ext/") for resolving relative assets. */
  baseDir?: string;
}

export const VSIX_EXTENSION = 'vsix';
export const HSIXET_EXTENSION = 'hsixet';
export const HSIEXT_EXTENSION = 'hsiext';
export const MAX_EXTENSION_ICON_BYTES = 2 * 1024 * 1024;

const ACTIVATE_ENTRY_NAMES = ['activate.js', 'activate.mjs', 'activate.cjs', 'activate'];
const DEFAULT_ICON_FILENAMES = [
  'icon.png',
  'icon.svg',
  'icon.jpg',
  'icon.jpeg',
  'icon.webp',
  'icon.gif',
  'icon.ico',
];
const IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ico: 'image/x-icon',
};

export function isHsixetFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(`.${HSIXET_EXTENSION}`) || lower.endsWith(`.${HSIEXT_EXTENSION}`);
}

export function isVsixFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(`.${VSIX_EXTENSION}`) || isHsixetFile(name);
}

export function isZipBytes(raw: Uint8Array | string): boolean {
  if (typeof raw === 'string') return false;
  // ZIP magic: PK (0x50 0x4B)
  return raw.length > 2 && raw[0] === 0x50 && raw[1] === 0x4b;
}

export function isSafeRelativeAssetPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false;
  const normalized = trimmed.replace(/\\/g, '/').replace(/^\.\/+/, '');
  if (!normalized || normalized.startsWith('/')) return false;
  const segments = normalized.split('/');
  return segments.every((seg) => seg !== '' && seg !== '..');
}

export function getImageMimeType(filePath: string): string | null {
  const dot = filePath.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = filePath.slice(dot + 1).toLowerCase();
  return IMAGE_MIME_TYPES[ext] ?? null;
}

export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

export function normalizeZipEntries(files: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const normalized: Record<string, Uint8Array> = {};
  for (const [rawPath, data] of Object.entries(files)) {
    const clean = rawPath.replace(/\\/g, '/').replace(/^\.\/+/, '');
    if (!clean || clean.endsWith('/')) continue;
    const base = getBaseName(clean);
    if (clean.startsWith('__MACOSX/') || base.startsWith('._')) continue;
    normalized[clean] = data;
  }
  return normalized;
}

export function resolveZipEntry(
  rawFiles: Record<string, Uint8Array>,
  relativePath: string,
  baseDir?: string,
): { path: string; data: Uint8Array } | null {
  if (!isSafeRelativeAssetPath(relativePath)) return null;
  const files = normalizeZipEntries(rawFiles);
  const rel = relativePath.trim().replace(/\\/g, '/').replace(/^\.\/+/, '');
  const normalizedBase = normalizeBaseDir(baseDir);

  const candidates: string[] = [];
  if (normalizedBase) candidates.push(`${normalizedBase}${rel}`);
  candidates.push(rel, `extension/${rel}`, `theme/${rel}`, `dist/${rel}`);

  const singleTopDir = getSingleTopLevelDir(files);
  if (singleTopDir) candidates.push(`${singleTopDir}${rel}`);

  for (const candidate of candidates) {
    const entry = files[candidate];
    if (entry) return { path: candidate, data: entry };
  }
  return null;
}

export function extractZipIconDataUrl(
  rawFiles: Record<string, Uint8Array>,
  manifest: VsixExtensionManifest,
): string | null {
  const candidates: string[] = [];
  if (manifest.icon && isSafeRelativeAssetPath(manifest.icon) && getImageMimeType(manifest.icon)) {
    candidates.push(manifest.icon);
  }
  candidates.push(...DEFAULT_ICON_FILENAMES);

  for (const candidate of candidates) {
    const resolved = resolveZipEntry(rawFiles, candidate, manifest.baseDir);
    if (!resolved) continue;
    const mimeType = getImageMimeType(resolved.path);
    if (!mimeType) continue;
    if (resolved.data.byteLength === 0 || resolved.data.byteLength > MAX_EXTENSION_ICON_BYTES) continue;
    return bytesToDataUrl(resolved.data, mimeType);
  }
  return null;
}

/**
 * Parse manifest từ raw bytes (Uint8Array) hoặc plain text (string).
 *
 * - .vsix  → ZIP → đọc extension/package.json bên trong
 * - .hsixet (ZIP) → ZIP → bắt buộc có file activate (vd: activate.js), đọc manifest nếu có
 * - .hsixet (INI) → INI-like text
 */
export function parseVsixManifest(raw: Uint8Array | string, source = 'extension manifest'): VsixExtensionManifest {
  // ── ZIP archive (.vsix hoặc .hsixet đóng gói từ folder) ──────────────────────
  if (isZipBytes(raw)) {
    return parseFromZip(raw as Uint8Array, source);
  }

  const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
  const trimmed = text.trim();

  // ── Plain JSON (non-zip .vsix hoặc direct JSON) ─────────────────────────────
  if (trimmed.startsWith('{')) {
    return parseFromJson(trimmed, source);
  }

  // ── .hsixet INI-like ────────────────────────────────────────────────────────
  return parseFromIni(trimmed, source);
}

// ── ZIP (.vsix / zipped .hsixet) ─────────────────────────────────────────────

function parseFromZip(bytes: Uint8Array, source: string): VsixExtensionManifest {
  let rawFiles: Record<string, Uint8Array>;
  try {
    rawFiles = unzipSync(bytes);
  } catch (e) {
    throw new Error(`Failed to unzip ${source}: ${(e as Error).message}`);
  }

  const files = normalizeZipEntries(rawFiles);

  if (isHsixetFile(source)) {
    return parseHsixetZip(files, source);
  }

  // VSCode .vsix lưu manifest tại extension/package.json
  const entry = files['extension/package.json'];
  if (!entry) {
    throw new Error(
      `Invalid ${source}: missing extension/package.json inside ZIP. ` +
      `Found entries: ${Object.keys(files).slice(0, 8).join(', ')}`,
    );
  }

  const manifest = parseFromJson(strFromU8(entry), source);
  manifest.baseDir = 'extension/';
  return manifest;
}

function parseHsixetZip(files: Record<string, Uint8Array>, source: string): VsixExtensionManifest {
  const activatePath = findActivateEntry(files);
  if (!activatePath) {
    throw new Error(
      `Invalid ${source}: zipped .hsixet package must contain an activate file (e.g. activate.js). ` +
      `Found entries: ${Object.keys(files).slice(0, 8).join(', ') || '(empty archive)'}`,
    );
  }

  const activateDir = getDirName(activatePath);

  // Ưu tiên manifest .hsixet/.hsiext hoặc package.json bên trong ZIP
  const iniManifestPath = findManifestEntry(files, activateDir, (base) => isHsixetFile(base));
  if (iniManifestPath) {
    const manifest = parseFromIni(strFromU8(files[iniManifestPath]!), source);
    const manifestDir = getDirName(iniManifestPath);
    manifest.baseDir = manifestDir;
    if (!manifest.main || !resolveZipEntry(files, manifest.main, manifestDir)) {
      manifest.main = activatePath;
    }
    if (!manifest.iconThemes?.length) {
      manifest.iconThemes = detectIconThemesInZip(files, manifestDir, manifest.id, manifest.name);
    }
    return manifest;
  }

  const jsonManifestPath = findManifestEntry(files, activateDir, (base) => base.toLowerCase() === 'package.json');
  if (jsonManifestPath) {
    const manifest = parseFromJson(strFromU8(files[jsonManifestPath]!), source);
    const manifestDir = getDirName(jsonManifestPath);
    manifest.baseDir = manifestDir;
    if (!manifest.main || !resolveZipEntry(files, manifest.main, manifestDir)) {
      manifest.main = activatePath;
    }
    if (!manifest.iconThemes?.length) {
      manifest.iconThemes = detectIconThemesInZip(files, manifestDir, manifest.id, manifest.name);
    }
    return manifest;
  }

  // Không có manifest file: tự sinh metadata tối thiểu từ tên file .hsixet
  const fileName = getBaseName(source);
  const stem = fileName.replace(/\.(hsixet|hsiext)$/i, '').trim() || 'extension';
  const slug = stem.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'extension';
  const id = `local.${slug}`;

  return {
    id,
    name: stem,
    version: '1.0.0',
    description: `Local .hsixet extension (${getBaseName(activatePath)})`,
    main: activatePath,
    baseDir: activateDir,
    iconThemes: detectIconThemesInZip(files, activateDir, id, stem),
  };
}

function detectIconThemesInZip(
  files: Record<string, Uint8Array>,
  baseDir: string,
  extId: string,
  extName: string,
): VsixIconThemeContribution[] {
  const candidates = Object.keys(files)
    .filter((filePath) => filePath.toLowerCase().endsWith('.json'))
    .sort((a, b) => {
      const aPreferred = /(?:icon[-_]?theme|file[-_]?icons|icons)\.json$/i.test(a) ? 0 : 1;
      const bPreferred = /(?:icon[-_]?theme|file[-_]?icons|icons)\.json$/i.test(b) ? 0 : 1;
      const aInBase = getDirName(a) === baseDir ? 0 : 1;
      const bInBase = getDirName(b) === baseDir ? 0 : 1;
      return aPreferred - bPreferred || aInBase - bInBase || a.split('/').length - b.split('/').length || a.localeCompare(b);
    });

  for (const filePath of candidates) {
    if (getBaseName(filePath).toLowerCase() === 'package.json') continue;
    const entry = files[filePath];
    if (!entry) continue;
    try {
      const parsed = JSON.parse(strFromU8(entry)) as Record<string, unknown>;
      const defs = parsed?.['iconDefinitions'];
      if (!defs || typeof defs !== 'object' || Array.isArray(defs)) continue;
      const rel = baseDir && filePath.startsWith(baseDir) ? filePath.slice(baseDir.length) : filePath;
      return [{ id: `${extId}.icons`, label: extName, path: rel }];
    } catch {
      continue;
    }
  }
  return [];
}

function findActivateEntry(files: Record<string, Uint8Array>): string | null {
  const matches: Array<{ path: string; depth: number; rank: number }> = [];
  for (const filePath of Object.keys(files)) {
    const base = getBaseName(filePath).toLowerCase();
    const rank = ACTIVATE_ENTRY_NAMES.indexOf(base);
    if (rank === -1) continue;
    matches.push({ path: filePath, depth: filePath.split('/').length, rank });
  }
  matches.sort((a, b) => a.depth - b.depth || a.rank - b.rank || a.path.localeCompare(b.path));
  return matches[0]?.path ?? null;
}

function findManifestEntry(
  files: Record<string, Uint8Array>,
  preferredDir: string,
  predicate: (baseName: string) => boolean,
): string | null {
  const matches: Array<{ path: string; sameDir: number; depth: number }> = [];
  for (const filePath of Object.keys(files)) {
    const base = getBaseName(filePath);
    if (!predicate(base)) continue;
    const sameDir = getDirName(filePath) === preferredDir ? 0 : 1;
    matches.push({ path: filePath, sameDir, depth: filePath.split('/').length });
  }
  matches.sort((a, b) => a.sameDir - b.sameDir || a.depth - b.depth || a.path.localeCompare(b.path));
  return matches[0]?.path ?? null;
}

function normalizeBaseDir(baseDir?: string): string {
  if (!baseDir) return '';
  const clean = baseDir.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '');
  if (!clean) return '';
  return clean.endsWith('/') ? clean : `${clean}/`;
}

function getBaseName(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(idx + 1) : filePath;
}

function getDirName(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(0, idx + 1) : '';
}

function getSingleTopLevelDir(files: Record<string, Uint8Array>): string | null {
  let topDir: string | null = null;
  for (const filePath of Object.keys(files)) {
    const idx = filePath.indexOf('/');
    if (idx <= 0) return null;
    const dir = filePath.slice(0, idx + 1);
    if (topDir === null) {
      topDir = dir;
    } else if (topDir !== dir) {
      return null;
    }
  }
  return topDir;
}

// ── JSON ─────────────────────────────────────────────────────────────────────

function parseFromJson(text: string, source: string): VsixExtensionManifest {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`Invalid ${source}: malformed JSON`);
  }

  // VSCode dùng "publisher" + "name" thay vì "id"
  // Synthesize id nếu thiếu
  if (!data['id'] && data['publisher'] && data['name']) {
    data['id'] = `${data['publisher']}.${data['name']}`;
  }

  const id = (data['id'] as string | undefined) ?? '';
  const name =
    (data['name'] as string | undefined) ??
    (data['displayName'] as string | undefined) ??
    '';
  const version = (data['version'] as string | undefined) ?? '';

  if (!id || !name || !version) {
    throw new Error(
      `Invalid ${source}: missing ${[!id && 'id', !name && 'name', !version && 'version'].filter(Boolean).join(', ')}`,
    );
  }

  const manifest: VsixExtensionManifest = {
    id,
    name,
    version,
    description: data['description'] as string | undefined,
    author: typeof data['author'] === 'string'
      ? data['author']
      : (data['author'] as { name?: string } | undefined)?.name,
    main: data['main'] as string | undefined,
    icon: typeof data['icon'] === 'string' ? data['icon'].trim() || undefined : undefined,
    theme: data['theme'] as string | undefined,
    themeCss: data['themeCss'] as string | undefined,
    audio: data['audio'] as string | undefined,
    error: data['error'] as string | undefined,
    activationEvents: data['activationEvents'] as string[] | undefined,
    contributes: data['contributes'] as VsixExtensionManifest['contributes'],
  };

  manifest.commands = normalizeCommands(manifest);
  manifest.iconThemes = normalizeIconThemes(manifest);
  return manifest;
}

// ── INI-like (.hsixet) ────────────────────────────────────────────────────────

function parseFromIni(text: string, source: string): VsixExtensionManifest {
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith(';') || t.startsWith('#') || t.startsWith('[')) continue;
    const eq = t.indexOf('=');
    if (eq <= 0) continue;
    map.set(t.slice(0, eq).trim().toLowerCase(), t.slice(eq + 1).trim());
  }

  const id = map.get('id') ?? '';
  const name = map.get('name') ?? '';
  const version = map.get('version') ?? '';

  if (!id || !name || !version) {
    throw new Error(`Invalid ${source}: missing ${[!id && 'id', !name && 'name', !version && 'version'].filter(Boolean).join(', ')}`);
  }

  const commandsRaw = map.get('commands') ?? '';
  const commands: VsixCommandContribution[] = commandsRaw
    ? commandsRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((item) => {
          const [cmdId, cmdTitle] = item.split(':');
          return { id: (cmdId ?? '').trim(), title: (cmdTitle ?? cmdId ?? '').trim() };
        })
        .filter((cmd) => cmd.id)
    : [];

  const iconTheme = map.get('icontheme') || undefined;
  const iconThemeLabel = map.get('iconthemelabel') || undefined;
  const iconThemePath = map.get('iconthemepath') || map.get('iconthemejson') || undefined;
  const iconThemes: VsixIconThemeContribution[] = iconThemePath
    ? [{ id: iconTheme || `${id}.icons`, label: iconThemeLabel || name, path: iconThemePath }]
    : [];

  return {
    id,
    name,
    version,
    author: map.get('author'),
    description: map.get('description'),
    main: map.get('main'),
    icon: map.get('icon') || undefined,
    theme: map.get('theme'),
    themeCss: map.get('themecss'),
    iconTheme,
    iconThemeLabel,
    iconThemePath,
    audio: map.get('audio'),
    error: map.get('error'),
    activationEvents: splitList(map.get('activationevents')),
    commands,
    iconThemes,
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function normalizeIconThemes(manifest: VsixExtensionManifest): VsixIconThemeContribution[] {
  const seen = new Set<string>();
  return [
    ...(manifest.iconThemes ?? []),
    ...(manifest.contributes?.iconThemes ?? []),
  ]
    .map((item) => {
      const raw = item as unknown as Record<string, unknown>;
      const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
      const label = (typeof raw['label'] === 'string' && raw['label'].trim()) || id || manifest.name;
      const themePath = typeof raw['path'] === 'string' ? raw['path'].trim() : '';
      return { id, label, path: themePath };
    })
    .filter((item) => {
      if (!item.id || !item.path || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
}

function normalizeCommands(manifest: VsixExtensionManifest): VsixCommandContribution[] {
  const seen = new Set<string>();
  return [
    ...(manifest.commands ?? []),
    ...(manifest.contributes?.commands ?? []),
  ]
    .map((cmd) => {
      const raw = cmd as Record<string, any>;
      const id = (raw['id'] as string) || (raw['command'] as string) || '';
      const title = (raw['title'] as string) || id;
      return { id, title, category: raw['category'] as string | undefined, command: raw['command'] as string | undefined } as VsixCommandContribution;
    })
    .filter((cmd) => {
      if (!cmd.id || seen.has(cmd.id)) return false;
      seen.add(cmd.id);
      return true;
    });
}

function splitList(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  return value.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
}
