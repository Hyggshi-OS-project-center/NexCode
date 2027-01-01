import type { FileStatResult, ReadFileForEditorResult } from '../../shared/types';
import { isVirtualUntitledPath } from '../utils/documentPaths';
import type { DocumentStore } from './DocumentStore';

export interface FileChangeWatcherDeps {
  docs: DocumentStore;
  getOpenPaths: () => string[];
  getActivePath: () => string | null;
  isIgnoredPath: (path: string) => boolean;
  isPaused: () => boolean;
  stat: (path: string) => Promise<FileStatResult | null>;
  readFile: (path: string) => Promise<string>;
  readFileForEditor: (path: string) => Promise<ReadFileForEditorResult>;
  updateEditorContent: (path: string, content: string) => void;
  setTabDirty: (path: string, dirty: boolean) => void;
  showBinaryTab: (path: string) => void;
  showTextTab: () => void;
  onStatusMessage: (message: string) => void;
  onFileUpdatedFromDisk: (path: string) => void;
  onGitPoll: () => void;
}

/** Polls open editor tabs for external disk modifications and refreshes git status periodically. */
export class FileChangeWatcher {
  private fileWatchTimer: number | null = null;
  private gitRefreshTimer: number | null = null;
  private checking = false;

  constructor(private readonly deps: FileChangeWatcherDeps) {}

  start(): void {
    if (this.fileWatchTimer !== null) return;
    this.fileWatchTimer = window.setInterval(() => {
      void this.pollOpenFileChanges();
    }, 1200);
    if (this.gitRefreshTimer === null) {
      this.gitRefreshTimer = window.setInterval(() => {
        this.deps.onGitPoll();
      }, 10000);
    }
  }

  stop(): void {
    if (this.fileWatchTimer !== null) {
      window.clearInterval(this.fileWatchTimer);
      this.fileWatchTimer = null;
    }
    if (this.gitRefreshTimer !== null) {
      window.clearInterval(this.gitRefreshTimer);
      this.gitRefreshTimer = null;
    }
  }

  async updateSnapshot(path: string): Promise<void> {
    if (this.deps.isIgnoredPath(path) || isVirtualUntitledPath(path)) return;
    const stat = await this.safeStat(path);
    if (!stat || stat.isDirectory) return;
    this.deps.docs.setSnapshot(path, stat);
  }

  async safeStat(path: string): Promise<FileStatResult | null> {
    try {
      return await this.deps.stat(path);
    } catch {
      return null;
    }
  }

  private async pollOpenFileChanges(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      for (const path of this.deps.getOpenPaths()) {
        await this.checkOpenFileChange(path);
      }
    } finally {
      this.checking = false;
    }
  }

  private async checkOpenFileChange(path: string): Promise<void> {
    if (this.deps.isIgnoredPath(path) || this.deps.isPaused()) return;
    const previous = this.deps.docs.fileSnapshots.get(path);
    if (!previous) {
      await this.updateSnapshot(path);
      return;
    }

    const stat = await this.safeStat(path);
    if (!stat || stat.isDirectory) return;
    if (stat.size === previous.size && stat.mtimeMs === previous.mtimeMs) return;

    if (this.deps.docs.dirtyFiles.has(path)) {
      this.deps.onStatusMessage(`${path.split(/[/\\]/).pop()} changed on disk`);
      await this.refreshBaselineFromDisk(path);
      return;
    }

    await this.reloadOpenFileFromDisk(path, stat);
  }

  async refreshBaselineFromDisk(path: string): Promise<void> {
    const previous = this.deps.docs.fileSnapshots.get(path);
    const stat = await this.safeStat(path);
    if (!previous || !stat || stat.isDirectory) return;
    if (stat.size === previous.size && stat.mtimeMs === previous.mtimeMs) return;
    this.deps.docs.originalContent.set(path, await this.deps.readFile(path));
    this.deps.docs.setSnapshot(path, stat);
  }

  private async reloadOpenFileFromDisk(path: string, stat?: FileStatResult): Promise<void> {
    try {
      if (this.deps.docs.forceTextOpen.has(path)) {
        const content = await this.deps.readFile(path);
        this.deps.updateEditorContent(path, content);
        this.deps.docs.originalContent.set(path, content);
        this.deps.setTabDirty(path, false);
      } else {
        const result = await this.deps.readFileForEditor(path);
        if (result.isBinary) {
          this.deps.docs.binaryMeta.set(path, result);
          if (this.deps.getActivePath() === path) this.deps.showBinaryTab(path);
        } else {
          this.deps.docs.binaryMeta.delete(path);
          this.deps.updateEditorContent(path, result.content ?? '');
          this.deps.docs.originalContent.set(path, result.content ?? '');
          this.deps.setTabDirty(path, false);
          if (this.deps.getActivePath() === path) {
            this.deps.showTextTab();
          }
        }
      }

      this.deps.docs.dirtyFiles.delete(path);
      const latest = stat ?? (await this.safeStat(path));
      if (latest && !latest.isDirectory) {
        this.deps.docs.setSnapshot(path, latest);
      }
      this.deps.onStatusMessage(`Updated ${path.split(/[/\\]/).pop()} from disk`);
      this.deps.onFileUpdatedFromDisk(path);
    } catch {
      // Non-fatal Monaco cancellation during view state restore or suggestion widget operation.
    }
  }
}
