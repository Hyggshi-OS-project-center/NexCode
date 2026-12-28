/**
 * IndexedDB-backed extension package storage for the NexCode Web build.
 * Allows installing .vsix / .hsixet / .hsiext packages (themes, icon themes,
 * pure JS extensions, and declarative assets) and persisting them across reloads.
 */

const DB_NAME = 'nexcode-web-extensions';
const DB_VERSION = 1;
const STORE_NAME = 'packages';
export const WEB_EXT_SCHEME = 'idb://extensions/';

export interface StoredWebExtension {
  path: string;
  name: string;
  bytes: Uint8Array;
  installedAt: number;
}

export function isWebExtensionPath(filePath: string): boolean {
  return filePath.startsWith(WEB_EXT_SCHEME);
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? 'extension.vsix';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'extension.vsix';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'path' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveWebExtensionPackage(name: string, bytes: Uint8Array): Promise<string> {
  const db = await openDb();
  const safeName = sanitizeFileName(name);
  const storagePath = `${WEB_EXT_SCHEME}${safeName}-${Date.now()}`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      path: storagePath,
      name: safeName,
      bytes: copy,
      installedAt: Date.now(),
    } satisfies StoredWebExtension);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save extension in IndexedDB'));
  });
  db.close();
  return storagePath;
}

export async function readWebExtensionPackage(storagePath: string): Promise<Uint8Array | null> {
  const db = await openDb();
  try {
    const record = await new Promise<StoredWebExtension | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(storagePath);
      req.onsuccess = () => resolve(req.result as StoredWebExtension | undefined);
      req.onerror = () => reject(req.error ?? new Error('Failed to read extension from IndexedDB'));
    });
    if (!record?.bytes) return null;
    return record.bytes instanceof Uint8Array ? record.bytes : new Uint8Array(record.bytes);
  } finally {
    db.close();
  }
}

export async function listWebExtensionPackages(): Promise<Array<{ path: string; name: string }>> {
  const db = await openDb();
  try {
    const records = await new Promise<StoredWebExtension[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredWebExtension[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to list extensions from IndexedDB'));
    });
    return records
      .sort((a, b) => (a.installedAt ?? 0) - (b.installedAt ?? 0))
      .map((r) => ({ path: r.path, name: r.name }));
  } finally {
    db.close();
  }
}

export async function deleteWebExtensionPackage(storagePath: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(storagePath);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete extension from IndexedDB'));
    });
  } finally {
    db.close();
  }
}

/**
 * Opens a browser file picker for .vsix / .hsixet / .hsiext extension packages.
 */
export function pickWebExtensionFile(): Promise<{ name: string; bytes: Uint8Array } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.vsix,.hsixet,.hsiext,application/zip';
    input.style.display = 'none';

    let settled = false;
    const cleanup = () => {
      input.remove();
    };
    const finish = (value: { name: string; bytes: Uint8Array } | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      file
        .arrayBuffer()
        .then((buf) => finish({ name: file.name, bytes: new Uint8Array(buf) }))
        .catch(() => finish(null));
    });

    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
