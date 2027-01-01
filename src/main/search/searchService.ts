import fs from 'fs/promises';
import path from 'path';
import type { SearchOptions, SearchResult } from '../../shared/types';

const SKIP = new Set(['.git', 'node_modules', 'dist', 'build', 'out', 'release', '.next', 'target', '__pycache__']);
const MAX_BYTES = 1024 * 1024;
const MAX_MATCHES = 2000;

function toRegExp(query: string, o: SearchOptions): RegExp {
  let source = o.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (o.wholeWord) source = `(?<![\\w$])(?:${source})(?![\\w$])`;
  return new RegExp(source, o.matchCase ? 'gm' : 'gim');
}

/** Yields UTF-8 text files; skips symlinks, large files and binaries. */
async function* textFiles(dir: string): AsyncGenerator<{ file: string; text: string }> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) yield* textFiles(file);
    else if (entry.isFile()) {
      const stat = await fs.stat(file).catch(() => null);
      if (!stat || stat.size > MAX_BYTES) continue;
      const text = await fs.readFile(file, 'utf8').catch(() => null);
      // U+FFFD means the bytes were not valid UTF-8: rewriting would corrupt the file
      if (text !== null && !text.includes('\0') && !text.includes('\uFFFD')) yield { file, text };
    }
  }
}

export async function searchWorkspace(root: string, query: string, o: SearchOptions): Promise<SearchResult> {
  const result: SearchResult = { files: [], total: 0, truncated: false };
  if (!query) return result;
  const pattern = toRegExp(query, o);
  for await (const { file, text } of textFiles(root)) {
    const matches = [];
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      for (const m of line.matchAll(pattern)) {
        if (!m[0]) continue;
        const start = Math.max(0, m.index - 30);
        matches.push({ line: index + 1, column: m.index + 1, before: line.slice(start, m.index).trimStart(), match: m[0].slice(0, 200), after: line.slice(m.index + m[0].length, m.index + m[0].length + 80) });
        if (++result.total >= MAX_MATCHES) break;
      }
      if (result.total >= MAX_MATCHES) break;
    }
    if (matches.length) result.files.push({ path: file, relative: path.relative(root, file), matches });
    if (result.total >= MAX_MATCHES) { result.truncated = true; break; }
  }
  return result;
}

export async function replaceInWorkspace(root: string, query: string, replacement: string, o: SearchOptions): Promise<number> {
  if (!query) return 0;
  const pattern = toRegExp(query, o);
  let changed = 0;
  for await (const { file, text } of textFiles(root)) {
    // literal mode must not expand "$1" and friends
    const next = o.regex ? text.replace(pattern, replacement) : text.replace(pattern, () => replacement);
    if (next !== text) { await fs.writeFile(file, next, 'utf8'); changed++; }
  }
  return changed;
}
