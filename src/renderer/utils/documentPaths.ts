import { basename } from './pathUtils';

export function isVirtualUntitledPath(filePath: string | null): boolean {
  return Boolean(filePath && filePath.startsWith('untitled:'));
}

export function isUntitledFilePath(filePath: string | null): boolean {
  if (!filePath) return false;
  return isVirtualUntitledPath(filePath) || /^untitled-\d+\.txt$/i.test(basename(filePath));
}
