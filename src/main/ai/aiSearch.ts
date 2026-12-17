/**
 * AI Web Search & URL Content Fetcher.
 *
 * Provides web search via DuckDuckGo (default, no API key required), Tavily, or
 * Google Serper, plus clean text extraction from http/https URLs for the AI agent.
 */

export type AiSearchProvider = 'duckduckgo' | 'tavily' | 'serper';

export interface AiSearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface AiSearchOptions {
  provider?: AiSearchProvider;
  apiKey?: string;
  maxResults?: number;
}

export interface AiSearchResponse {
  query: string;
  provider: AiSearchProvider;
  answer?: string;
  results: AiSearchResultItem[];
  formatted: string;
}

const REQUEST_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_RESULTS = 5;
const MAX_ALLOWED_RESULTS = 10;
const DEFAULT_MAX_FETCH_CHARS = 12_000;
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
};

/** Decodes common named and numeric HTML entities. */
export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    return NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? full;
  });
}

/** Validates that a URL string is a well-formed http: or https: URL. */
export function validateHttpUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('URL must not be empty.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL "${trimmed}": must be a valid http:// or https:// URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}": only http:// and https:// URLs are allowed.`);
  }
  return parsed;
}

/** Strips <script>, <style>, comments, and HTML tags into readable plain text. */
export function stripHtmlToText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
    : '';

  const withoutIgnoredBlocks = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  const withLineBreaks = withoutIgnoredBlocks
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|blockquote|pre)>/gi, '\n');

  const stripped = withLineBreaks.replace(/<[^>]+>/g, ' ');
  const decoded = decodeHtmlEntities(stripped);
  const normalized = decoded
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
    .filter((line, index, arr) => line.length > 0 || (index > 0 && arr[index - 1].length > 0))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text: normalized };
}

function clampMaxResults(maxResults?: number): number {
  if (typeof maxResults !== 'number' || !Number.isFinite(maxResults)) {
    return DEFAULT_MAX_RESULTS;
  }
  return Math.max(1, Math.min(MAX_ALLOWED_RESULTS, Math.floor(maxResults)));
}

function extractAttribute(attrs: string, name: string): string {
  const regex = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`]+))', 'i');
  const match = attrs.match(regex);
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
}

function resolveDuckDuckGoHref(rawHref: string): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return null;

  let parsed: URL;
  try {
    parsed = new URL(decoded, 'https://html.duckduckgo.com');
  } catch {
    return null;
  }

  // Skip DuckDuckGo ad redirects and internal navigation links.
  if (parsed.hostname.endsWith('duckduckgo.com')) {
    if (parsed.pathname.startsWith('/y.js')) return null;
    if (parsed.pathname === '/l/' || parsed.pathname === '/l') {
      const target = parsed.searchParams.get('uddg');
      if (!target) return null;
      try {
        const targetUrl = validateHttpUrl(target);
        return targetUrl.toString();
      } catch {
        return null;
      }
    }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  return parsed.toString();
}

function cleanInlineHtml(fragment: string): string {
  return decodeHtmlEntities(fragment.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parses search results from DuckDuckGo's HTML endpoint (`html.duckduckgo.com/html/`). */
export function parseDuckDuckGoHtml(html: string, maxResults = DEFAULT_MAX_RESULTS): AiSearchResultItem[] {
  const limit = clampMaxResults(maxResults);
  const results: AiSearchResultItem[] = [];
  const seenUrls = new Set<string>();

  // Split by result container openings while keeping the opening tag for ad detection.
  const blocks = html.split(/(?=<div\b[^>]*class=(?:"[^"]*\bresult\b[^"]*"|'[^']*\bresult\b[^']*'))/i);

  for (const block of blocks) {
    if (results.length >= limit) break;
    if (!/^<div\b/i.test(block)) continue;
    const openTagEnd = block.indexOf('>');
    if (openTagEnd === -1) continue;
    const openTag = block.slice(0, openTagEnd);
    if (/\bresult--ad\b/i.test(openTag) || /\bbadge--ad\b/i.test(block)) continue;

    // Find anchor with class containing result__a (attributes in any order).
    let title = '';
    let url: string | null = null;
    const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let anchorMatch: RegExpExecArray | null;
    while ((anchorMatch = anchorRegex.exec(block)) !== null) {
      const attrs = anchorMatch[1];
      const cls = extractAttribute(attrs, 'class');
      if (/\bresult__a\b/.test(cls)) {
        const href = extractAttribute(attrs, 'href');
        url = resolveDuckDuckGoHref(href);
        title = cleanInlineHtml(anchorMatch[2]);
        break;
      }
    }

    if (!url || !title || seenUrls.has(url)) continue;

    let snippet = '';
    const snippetMatch = block.match(
      /<(a|div|span)\b([^>]*\bresult__snippet\b[^>]*)>([\s\S]*?)<\/\1>/i,
    );
    if (snippetMatch) {
      snippet = cleanInlineHtml(snippetMatch[3]);
    }

    seenUrls.add(url);
    results.push({ title, url, snippet });
  }

  return results;
}

/** Fallback parser for `lite.duckduckgo.com/lite/` if `html.duckduckgo.com` is challenged. */
function parseDuckDuckGoLiteHtml(html: string, maxResults = DEFAULT_MAX_RESULTS): AiSearchResultItem[] {
  const limit = clampMaxResults(maxResults);
  const results: AiSearchResultItem[] = [];
  const seenUrls = new Set<string>();

  const linkRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null && results.length < limit) {
    const attrs = match[1];
    const cls = extractAttribute(attrs, 'class');
    if (!/\bresult-link\b/.test(cls)) continue;

    const url = resolveDuckDuckGoHref(extractAttribute(attrs, 'href'));
    const title = cleanInlineHtml(match[2]);
    if (!url || !title || seenUrls.has(url)) continue;

    // Look ahead for the next result-snippet cell before the next result-link.
    const tail = html.slice(linkRegex.lastIndex, linkRegex.lastIndex + 2500);
    const snippetMatch = tail.match(/<td\b[^>]*class=(?:"[^"]*\bresult-snippet\b[^"]*"|'[^']*\bresult-snippet\b[^']*')[^>]*>([\s\S]*?)<\/td>/i);
    const snippet = snippetMatch ? cleanInlineHtml(snippetMatch[1]) : '';

    seenUrls.add(url);
    results.push({ title, url, snippet });
  }

  return results;
}

async function searchDuckDuckGo(query: string, maxResults: number): Promise<AiSearchResultItem[]> {
  const headers = {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(htmlUrl, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (res.ok) {
    const html = await res.text();
    const parsed = parseDuckDuckGoHtml(html, maxResults);
    if (parsed.length > 0) return parsed;

    // If the page returned 200/202 without standard results (e.g. anomaly challenge), try lite endpoint.
    const isChallenge = res.status === 202 || /anomaly\.js|challenge|bot/i.test(html);
    if (!isChallenge && !/result__a/i.test(html)) {
      return [];
    }
  } else if (res.status !== 202 && res.status !== 403 && res.status !== 429) {
    throw new Error(`DuckDuckGo search failed (HTTP ${res.status} ${res.statusText}).`);
  }

  // Fallback to DuckDuckGo Lite
  const liteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
  const liteRes = await fetch(liteUrl, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!liteRes.ok) {
    throw new Error(`DuckDuckGo search failed (HTTP ${liteRes.status} ${liteRes.statusText}).`);
  }

  const liteHtml = await liteRes.text();
  return parseDuckDuckGoLiteHtml(liteHtml, maxResults);
}

interface TavilyApiResponse {
  answer?: unknown;
  results?: Array<{
    title?: unknown;
    url?: unknown;
    content?: unknown;
    snippet?: unknown;
  }>;
}

async function searchTavily(
  query: string,
  apiKey: string,
  maxResults: number,
): Promise<{ answer?: string; results: AiSearchResultItem[] }> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Tavily AI Search requires an API key. Set AI Search API Key in Settings → AI, or switch provider to DuckDuckGo.');
  }

  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: trimmedKey,
      query,
      max_results: maxResults,
      include_answer: true,
      search_depth: 'basic',
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Tavily search failed (HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}).`);
  }

  const data = (await res.json()) as TavilyApiResponse;
  const answer = typeof data.answer === 'string' && data.answer.trim() ? data.answer.trim() : undefined;
  const results: AiSearchResultItem[] = (Array.isArray(data.results) ? data.results : [])
    .slice(0, maxResults)
    .map((item) => ({
      title: typeof item.title === 'string' ? item.title.trim() : '',
      url: typeof item.url === 'string' ? item.url.trim() : '',
      snippet:
        typeof item.content === 'string'
          ? item.content.trim()
          : typeof item.snippet === 'string'
            ? item.snippet.trim()
            : '',
    }))
    .filter((item) => item.url.length > 0);

  return { answer, results };
}

interface SerperApiResponse {
  answerBox?: {
    answer?: unknown;
    snippet?: unknown;
  };
  organic?: Array<{
    title?: unknown;
    link?: unknown;
    snippet?: unknown;
  }>;
}

async function searchSerper(
  query: string,
  apiKey: string,
  maxResults: number,
): Promise<{ answer?: string; results: AiSearchResultItem[] }> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Google Serper AI Search requires an API key. Set AI Search API Key in Settings → AI, or switch provider to DuckDuckGo.');
  }

  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': trimmedKey,
    },
    body: JSON.stringify({
      q: query,
      num: maxResults,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Serper search failed (HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}).`);
  }

  const data = (await res.json()) as SerperApiResponse;
  const boxAnswer =
    typeof data.answerBox?.answer === 'string' && data.answerBox.answer.trim()
      ? data.answerBox.answer.trim()
      : typeof data.answerBox?.snippet === 'string' && data.answerBox.snippet.trim()
        ? data.answerBox.snippet.trim()
        : undefined;

  const results: AiSearchResultItem[] = (Array.isArray(data.organic) ? data.organic : [])
    .slice(0, maxResults)
    .map((item) => ({
      title: typeof item.title === 'string' ? item.title.trim() : '',
      url: typeof item.link === 'string' ? item.link.trim() : '',
      snippet: typeof item.snippet === 'string' ? item.snippet.trim() : '',
    }))
    .filter((item) => item.url.length > 0);

  return { answer: boxAnswer, results };
}

/** Formats structured search results into a clean, concise summary for the LLM. */
export function formatAiSearchResults(
  query: string,
  provider: AiSearchProvider,
  results: AiSearchResultItem[],
  answer?: string,
): string {
  const lines: string[] = [`Web search results for "${query}" (${provider}):`];

  if (answer) {
    lines.push('', `Summary answer: ${answer}`);
  }

  if (results.length === 0) {
    if (!answer) {
      lines.push('', 'No search results found.');
    }
    return lines.join('\n');
  }

  results.forEach((item, index) => {
    lines.push('', `${index + 1}. ${item.title || item.url}`);
    lines.push(`   URL: ${item.url}`);
    if (item.snippet) {
      lines.push(`   ${item.snippet}`);
    }
  });

  return lines.join('\n');
}

/**
 * Runs a web search using the configured provider (DuckDuckGo by default, no API key required).
 */
export async function performAiSearch(
  query: string,
  options: AiSearchOptions = {},
): Promise<AiSearchResponse> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    throw new Error('ai_search requires a non-empty "query" string.');
  }

  const provider: AiSearchProvider = options.provider ?? 'duckduckgo';
  const maxResults = clampMaxResults(options.maxResults);
  const apiKey = options.apiKey ?? '';

  let answer: string | undefined;
  let results: AiSearchResultItem[];

  switch (provider) {
    case 'tavily': {
      const response = await searchTavily(trimmedQuery, apiKey, maxResults);
      answer = response.answer;
      results = response.results;
      break;
    }
    case 'serper': {
      const response = await searchSerper(trimmedQuery, apiKey, maxResults);
      answer = response.answer;
      results = response.results;
      break;
    }
    case 'duckduckgo':
    default: {
      results = await searchDuckDuckGo(trimmedQuery, maxResults);
      break;
    }
  }

  return {
    query: trimmedQuery,
    provider,
    ...(answer ? { answer } : {}),
    results,
    formatted: formatAiSearchResults(trimmedQuery, provider, results, answer),
  };
}

function truncateCleanly(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;

  const slice = text.slice(0, maxChars);
  const lastBreak = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf(' '));
  const cut = lastBreak > maxChars - 200 && lastBreak > 0 ? slice.slice(0, lastBreak) : slice;
  return `${cut.trimEnd()}\n\n[Truncated at ${maxChars} characters; original length ${text.length} characters]`;
}

/**
 * Fetches an http:// or https:// URL and returns clean, truncated text content.
 */
export async function fetchUrlContent(url: string, maxChars = DEFAULT_MAX_FETCH_CHARS): Promise<string> {
  const parsed = validateHttpUrl(url);
  const limit =
    typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars > 0
      ? Math.floor(maxChars)
      : DEFAULT_MAX_FETCH_CHARS;

  const res = await fetch(parsed.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch ${parsed.toString()}: HTTP ${res.status} ${res.statusText}`);
  }

  const finalUrl = res.url || parsed.toString();
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();

  if (
    contentType.startsWith('image/') ||
    contentType.startsWith('audio/') ||
    contentType.startsWith('video/') ||
    contentType.includes('application/pdf') ||
    contentType.includes('application/zip') ||
    contentType.includes('application/octet-stream')
  ) {
    throw new Error(`Cannot extract text from binary content (${contentType}) at ${finalUrl}.`);
  }

  const rawBody = await res.text();
  let formattedBody: string;

  if (contentType.includes('application/json')) {
    try {
      formattedBody = JSON.stringify(JSON.parse(rawBody), null, 2);
    } catch {
      formattedBody = rawBody.trim();
    }
    return truncateCleanly(`URL: ${finalUrl}\n\n${formattedBody}`, limit);
  }

  const looksLikeHtml =
    contentType.includes('text/html') ||
    contentType.includes('application/xhtml+xml') ||
    (!contentType && /^\s*(<!doctype\s+html|<html\b)/i.test(rawBody));

  if (looksLikeHtml) {
    const { title, text } = stripHtmlToText(rawBody);
    const header = title ? `Title: ${title}\nURL: ${finalUrl}` : `URL: ${finalUrl}`;
    const body = text || '(no readable text extracted)';
    return truncateCleanly(`${header}\n\n${body}`, limit);
  }

  const plainText = rawBody.replace(/\r\n?/g, '\n').trim() || '(empty response)';
  return truncateCleanly(`URL: ${finalUrl}\n\n${plainText}`, limit);
}
