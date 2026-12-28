import { validateMarketplaceDownloadUrl } from './downloadMarketplaceExtension';

export interface MarketplaceSearchItem {
  identifier: string;
  publisher: string;
  name: string;
  displayName: string;
  description: string;
  version: string;
  downloadUrl: string;
  iconUrl: string | null;
  installs: number | null;
  rating: number | null;
  ratingCount: number | null;
}

export interface MarketplaceExtensionDetails {
  readme: string | null;
  changelog: string | null;
  categories: string[];
  tags: string[];
  license: string | null;
  repository: string | null;
  homepage: string | null;
  publishedDate: string | null;
}

interface OpenVsxExtensionMeta {
  files?: {
    download?: string;
    icon?: string;
    readme?: string;
    changelog?: string;
  };
  categories?: string[];
  tags?: string[];
  license?: string;
  repository?: string;
  homepage?: string;
  timestamp?: string;
}

const MAX_DOC_BYTES = 2 * 1024 * 1024;
const DOC_TIMEOUT_MS = 12_000;

interface OpenVsxSearchResponse {
  extensions?: Array<{
    namespace?: string;
    name?: string;
    version?: string;
    displayName?: string;
    description?: string;
    files?: { download?: string; icon?: string };
    downloadCount?: number;
    averageRating?: number;
    reviewCount?: number;
  }>;
}

const OPEN_VSX = 'https://open-vsx.org/api';

export async function searchMarketplaceExtensions(query: string, limit = 20): Promise<MarketplaceSearchItem[]> {
  const normalizedLimit = Math.max(1, Math.min(50, Math.floor(limit) || 20));
  const url = new URL(`${OPEN_VSX}/-/search`);
  url.searchParams.set('query', query);
  url.searchParams.set('size', String(normalizedLimit));
  url.searchParams.set('sortBy', 'downloadCount');
  url.searchParams.set('sortOrder', 'desc');

  const response = await fetch(url, { headers: { 'User-Agent': 'NexCode-IDE' } });
  if (!response.ok) throw new Error(`Open VSX search failed (${response.status})`);
  const data = (await response.json()) as OpenVsxSearchResponse;

  return (data.extensions ?? [])
    .map((extension) => {
      const publisher = extension.namespace ?? '';
      const name = extension.name ?? '';
      return {
        identifier: `${publisher}.${name}`,
        publisher,
        name,
        displayName: extension.displayName ?? name,
        description: extension.description ?? '',
        version: extension.version ?? 'unknown',
        downloadUrl: extension.files?.download ?? '',
        iconUrl: extension.files?.icon ?? null,
        installs: typeof extension.downloadCount === 'number' ? extension.downloadCount : null,
        rating: typeof extension.averageRating === 'number' ? extension.averageRating : null,
        ratingCount: typeof extension.reviewCount === 'number' ? extension.reviewCount : null,
      };
    })
    .filter((item) => item.publisher && item.name && item.downloadUrl);
}

async function fetchApprovedText(rawUrl: string | undefined): Promise<string | null> {
  if (!rawUrl) return null;
  let currentUrl: URL;
  try {
    currentUrl = validateMarketplaceDownloadUrl(rawUrl);
  } catch {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DOC_TIMEOUT_MS);
  try {
    let response: Response;
    for (let redirects = 0; ; redirects += 1) {
      response = await fetch(currentUrl, {
        headers: { 'User-Agent': 'NexCode-IDE' },
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status < 300 || response.status >= 400) break;
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location || redirects >= 3) return null;
      currentUrl = validateMarketplaceDownloadUrl(new URL(location, currentUrl));
    }

    if (!response.ok) return null;
    const text = await response.text();
    return text.length > MAX_DOC_BYTES ? text.slice(0, MAX_DOC_BYTES) : text;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getMarketplaceExtensionDetails(
  publisher: string,
  name: string,
  version?: string,
): Promise<MarketplaceExtensionDetails> {
  const empty: MarketplaceExtensionDetails = {
    readme: null,
    changelog: null,
    categories: [],
    tags: [],
    license: null,
    repository: null,
    homepage: null,
    publishedDate: null,
  };
  if (!publisher || !name) return empty;

  const basePath = `${OPEN_VSX}/${encodeURIComponent(publisher)}/${encodeURIComponent(name)}`;
  const metaUrl = version && version !== 'unknown'
    ? `${basePath}/${encodeURIComponent(version)}`
    : basePath;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DOC_TIMEOUT_MS);
  let meta: OpenVsxExtensionMeta;
  try {
    const response = await fetch(metaUrl, {
      headers: { 'User-Agent': 'NexCode-IDE' },
      signal: controller.signal,
    });
    if (!response.ok) return empty;
    meta = (await response.json()) as OpenVsxExtensionMeta;
  } catch {
    return empty;
  } finally {
    clearTimeout(timeout);
  }

  const [readme, changelog] = await Promise.all([
    fetchApprovedText(meta.files?.readme),
    fetchApprovedText(meta.files?.changelog),
  ]);

  return {
    readme,
    changelog,
    categories: Array.isArray(meta.categories) ? meta.categories : [],
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    license: typeof meta.license === 'string' ? meta.license : null,
    repository: typeof meta.repository === 'string' ? meta.repository : null,
    homepage: typeof meta.homepage === 'string' ? meta.homepage : null,
    publishedDate: typeof meta.timestamp === 'string' ? meta.timestamp : null,
  };
}
