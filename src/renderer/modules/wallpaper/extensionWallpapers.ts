/** Wallpapers contributed through `contributes.wallpapers`. Media files only, no code runs. */
export interface ExtensionWallpaper { id: string; label: string; extensionId: string; blob: Blob }

const MIME: Record<string, string> = {
  mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
};
const registry = new Map<string, ExtensionWallpaper>();

export const getExtensionWallpapers = () => [...registry.values()];
export const getExtensionWallpaper = (id: string) => registry.get(id);

export function removeExtensionWallpapers(extensionId: string): void {
  for (const [id, item] of registry) if (item.extensionId === extensionId) registry.delete(id);
}

/** Replace all wallpapers of one extension; returns how many were accepted. */
export function registerExtensionWallpapers(
  extensionId: string,
  declared: unknown,
  files: Record<string, Uint8Array> | null,
  baseDir = '',
): number {
  removeExtensionWallpapers(extensionId);
  let count = 0;
  for (const item of Array.isArray(declared) ? declared : []) {
    if (typeof item?.id !== 'string' || typeof item.path !== 'string') continue;
    const data = files?.[baseDir + item.path.replace(/^\.\//, '')];
    const type = MIME[item.path.split('.').pop()!.toLowerCase()];
    if (!data || !type) continue;
    const id = `${extensionId}/${item.id}`;
    const label = String(item.label ?? item.id).replace(/[<>&"]/g, '');
    registry.set(id, { id, label, extensionId, blob: new Blob([data.slice()], { type }) });
    count++;
  }
  if (count) window.dispatchEvent(new Event('nx-wallpaper-file'));
  return count;
}
