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
