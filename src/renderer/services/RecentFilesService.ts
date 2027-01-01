import { basename } from '../utils/pathUtils';
import { isVirtualUntitledPath } from '../utils/documentPaths';

export interface RecentFilesDeps {
  getRecentFiles: () => Promise<string[]>;
  pushRecentFile: (path: string) => Promise<string[]>;
  clearRecentFiles: () => Promise<void>;
  shouldSkip: (path: string) => boolean;
}

/** In-memory cache and helpers for the Open Recent menu. */
export class RecentFilesService {
  private cache: string[] = [];
  private cacheAt = 0;

  constructor(
    private readonly deps: RecentFilesDeps,
    private readonly ttlMs = 5_000,
  ) {}

  async refresh(): Promise<string[]> {
    try {
      this.cache = await this.deps.getRecentFiles();
    } catch {
      this.cache = [];
    }
    this.cacheAt = Date.now();
    return this.cache;
  }

  async push(filePath: string): Promise<void> {
    if (!filePath) return;
    if (this.deps.shouldSkip(filePath)) return;
    if (isVirtualUntitledPath(filePath) || /untitled-\d+\.txt$/.test(basename(filePath))) return;
    try {
      this.cache = await this.deps.pushRecentFile(filePath);
      this.cacheAt = Date.now();
    } catch {
      /* non-fatal */
    }
  }

  async getCached(force = false): Promise<string[]> {
    const stale = Date.now() - this.cacheAt > this.ttlMs;
    if (force || stale || this.cacheAt === 0) {
      return this.refresh();
    }
    return this.cache;
  }

  getSnapshot(): string[] {
    return this.cache;
  }

  setCache(items: string[]): void {
    this.cache = items;
    this.cacheAt = Date.now();
  }

  async clear(): Promise<void> {
    try {
      await this.deps.clearRecentFiles();
    } catch {
      /* non-fatal */
    }
    this.cache = [];
    this.cacheAt = Date.now();
  }

  /** Format a recent-files entry: "filename.ext  —  /path/to/dir" */
  static shortenLabel(filePath: string): string {
    const filename = filePath.split(/[/\\]/).pop() ?? filePath;
    const dir = filePath.substring(0, filePath.length - filename.length).replace(/[/\\]+$/, '');
    const shortDir = dir.length > 40 ? `…${dir.slice(-37)}` : dir;
    return shortDir ? `${filename}  \u2014  ${shortDir}` : filename;
  }
}
