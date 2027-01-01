import type { ReadFileForEditorResult } from '../../shared/types';

export interface WatchedFileSnapshot {
  size: number;
  mtimeMs: number;
}

/** In-memory state of the documents that are open in the editor. */
export class DocumentStore {
  readonly dirtyFiles = new Set<string>();
  /** Original file content at last save — used to restore when user clicks "Don't Save" */
  readonly originalContent = new Map<string, string>();
  readonly binaryMeta = new Map<string, ReadFileForEditorResult>();
  readonly forceTextOpen = new Set<string>();
  readonly fileSnapshots = new Map<string, WatchedFileSnapshot>();

  /** True when the path is shown in the binary viewer instead of the text editor. */
  isBinaryView(path: string): boolean {
    return this.binaryMeta.has(path) && !this.forceTextOpen.has(path);
  }

  setSnapshot(path: string, { size, mtimeMs }: WatchedFileSnapshot): void {
    this.fileSnapshots.set(path, { size, mtimeMs });
  }

  /** Drops all state for a closed tab, so reopening the file starts from what is on disk. */
  forget(path: string): void {
    this.originalContent.delete(path);
    this.binaryMeta.delete(path);
    this.forceTextOpen.delete(path);
    this.fileSnapshots.delete(path);
    this.dirtyFiles.delete(path);
  }

  /** Moves per-tab state for every path accepted by `matches`. */
  rename(matches: (path: string) => boolean, renamed: (path: string) => string): void {
    for (const map of [this.fileSnapshots, this.binaryMeta, this.originalContent] as Map<string, unknown>[]) {
      for (const [key, value] of [...map]) {
        if (!matches(key)) continue;
        map.delete(key);
        map.set(renamed(key), value);
      }
    }
    for (const set of [this.forceTextOpen, this.dirtyFiles]) {
      for (const key of [...set]) {
        if (!matches(key)) continue;
        set.delete(key);
        set.add(renamed(key));
      }
    }
  }
}
