import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'open-vsx.org',
  'openvsx.eclipsecontent.org',
  'openvsxorg.blob.core.windows.net',
]);
const MAX_REDIRECTS = 5;
const MAX_PACKAGE_BYTES = 500 * 1024 * 1024;
const IDLE_TIMEOUT_MS = 60_000;
const MAX_ATTEMPTS = 3;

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

function isRetryableError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = `${error.name} ${error.message}`.toLowerCase();
  if (
    msg.includes('download limit') ||
    msg.includes('approved https host') ||
    msg.includes('invalid open vsx') ||
    msg.includes('empty package') ||
    msg.includes('empty response') ||
    msg.includes('extension download failed (4')
  ) {
    return false;
  }
  return (
    msg.includes('terminated') ||
    msg.includes('aborted') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('epipe') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('socket') ||
    msg.includes('extension download failed (5')
  );
}

export async function downloadMarketplaceExtension(
  downloadUrl: string,
  fileName: string,
  extensionsDirectory: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const initialUrl = validateMarketplaceDownloadUrl(downloadUrl);
  const destination = path.join(extensionsDirectory, safePackageName(fileName));
  const temporaryPath = `${destination}.part`;

  let received = 0;
  let lastError: unknown;

  try {
    await mkdir(extensionsDirectory, { recursive: true });

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      let currentUrl = initialUrl;
      const controller = new AbortController();
      let timeout: ReturnType<typeof setTimeout> | null = null;
      const resetIdleTimeout = () => {
        if (timeout) clearTimeout(timeout);
        timeout = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
      };

      try {
        resetIdleTimeout();
        let response: Response;
        for (let redirects = 0; ; redirects += 1) {
          const headers: Record<string, string> = {
            'User-Agent': 'NexCode-IDE',
            'Accept-Encoding': 'identity',
          };
          if (received > 0) {
            headers['Range'] = `bytes=${received}-`;
          }
          response = await fetcher(currentUrl, {
            headers,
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
          resetIdleTimeout();
        }

        if (!response.ok && response.status !== 206) {
          throw new Error(`Extension download failed (${response.status})`);
        }

        const isResumed = response.status === 206 && received > 0;
        const contentLength = Number(response.headers.get('content-length') ?? 0);
        const totalExpected = isResumed ? received + contentLength : contentLength;
        if (totalExpected > MAX_PACKAGE_BYTES) {
          await response.body?.cancel();
          throw new Error('Extension package exceeds the 500 MB download limit');
        }
        if (!response.body) {
          throw new Error('Extension download returned an empty response');
        }

        if (!isResumed) {
          received = 0;
        }

        const fileHandle = await open(temporaryPath, isResumed ? 'a' : 'w');
        const reader = response.body.getReader();
        try {
          while (true) {
            resetIdleTimeout();
            const { done, value } = await reader.read();
            if (done) break;
            received += value.byteLength;
            if (received > MAX_PACKAGE_BYTES) {
              await reader.cancel();
              throw new Error('Extension package exceeds the 500 MB download limit');
            }
            await fileHandle.write(value);
          }
        } finally {
          reader.releaseLock();
          await fileHandle.close();
        }

        if (received === 0) {
          throw new Error('Extension download returned an empty package');
        }

        await rename(temporaryPath, destination);
        return destination;
      } catch (error) {
        lastError = error;
        if (attempt >= MAX_ATTEMPTS || !isRetryableError(error)) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }

    throw lastError ?? new Error('Extension download failed');
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
