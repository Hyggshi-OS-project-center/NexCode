import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'open-vsx.org',
  'openvsxorg.blob.core.windows.net',
]);
const MAX_REDIRECTS = 3;
const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;

export function validateMarketplaceDownloadUrl(value: string | URL): URL {
  let url: URL;
  try {
    url = value instanceof URL ? new URL(value.href) : new URL(value);
  } catch {
    throw new Error('Invalid Open VSX download URL');
  }

  if (
    url.protocol !== 'https:' ||
    !ALLOWED_DOWNLOAD_HOSTS.has(url.hostname.toLowerCase()) ||
    (url.port !== '' && url.port !== '443') ||
    url.username !== '' ||
    url.password !== ''
  ) {
    throw new Error('Extension download URL is not from an approved HTTPS host');
  }
  return url;
}

function safePackageName(value: string): string {
  const name = path.basename(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  const stem = name.replace(/\.vsix$/i, '').replace(/^\.+$/, '').slice(0, 160);
  if (!stem) throw new Error('Invalid extension file name');
  return `${stem}-${randomUUID()}.vsix`;
}

export async function downloadMarketplaceExtension(
  downloadUrl: string,
  fileName: string,
  extensionsDirectory: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  let currentUrl = validateMarketplaceDownloadUrl(downloadUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  const destination = path.join(extensionsDirectory, safePackageName(fileName));
  const temporaryPath = `${destination}.part`;

  try {
    await mkdir(extensionsDirectory, { recursive: true });
    let response: Response;
    for (let redirects = 0; ; redirects += 1) {
      response = await fetcher(currentUrl, {
        headers: { 'User-Agent': 'NexCode-IDE' },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status < 300 || response.status >= 400) break;
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location || redirects >= MAX_REDIRECTS) {
        throw new Error('Invalid Open VSX download redirect');
      }
      currentUrl = validateMarketplaceDownloadUrl(new URL(location, currentUrl));
    }

    if (!response.ok) throw new Error(`Extension download failed (${response.status})`);
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > MAX_PACKAGE_BYTES) {
      throw new Error('Extension package exceeds the 50 MB download limit');
    }
    if (!response.body) throw new Error('Extension download returned an empty response');

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > MAX_PACKAGE_BYTES) {
          await reader.cancel();
          throw new Error('Extension package exceeds the 50 MB download limit');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    if (received === 0) throw new Error('Extension download returned an empty package');
    await writeFile(temporaryPath, Buffer.concat(chunks, received), { flag: 'wx' });
    await rename(temporaryPath, destination);
    return destination;
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
