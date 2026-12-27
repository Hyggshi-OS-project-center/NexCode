import fs from 'node:fs/promises';
import path from 'node:path';

const EXTENSION_SUFFIXES = new Set(['.vsix', '.hsixet', '.hsiext']);

export function isAllowedExtensionPath(
  extensionPath: string,
  allowedDirectories: string[],
): boolean {
  if (typeof extensionPath !== 'string' || !extensionPath.trim()) return false;
  const target = path.resolve(extensionPath);
  const ext = path.extname(target).toLowerCase();
  if (!EXTENSION_SUFFIXES.has(ext)) return false;

  return allowedDirectories.some((dir) => {
    if (!dir || typeof dir !== 'string') return false;
    const root = path.resolve(dir);
    const rel = path.relative(root, target);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
}

export async function uninstallExtensionFile(
  extensionPath: string,
  globalExtensionsDir: string,
  workspacePath?: string,
): Promise<void> {
  if (typeof extensionPath !== 'string' || !extensionPath.trim()) {
    throw new Error('Invalid extension path');
  }
  const target = path.resolve(extensionPath);
  const ext = path.extname(target).toLowerCase();
  if (!EXTENSION_SUFFIXES.has(ext)) {
    throw new Error(`Refusing to remove non-extension file: ${path.basename(target)}`);
  }

  const allowedDirs = [globalExtensionsDir];
  if (typeof workspacePath === 'string' && workspacePath.trim()) {
    const ws = path.resolve(workspacePath);
    allowedDirs.push(
      path.join(ws, '.nexcode', 'extensions'),
      path.join(ws, '.nexus', 'extensions'),
    );
  }

  if (!isAllowedExtensionPath(target, allowedDirs)) {
    throw new Error('Refusing to remove file outside NexCode extensions directories');
  }

  try {
    await fs.unlink(target);
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code;
    if (code !== 'ENOENT') throw error;
  }
}
