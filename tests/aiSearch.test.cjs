const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');

const {
  decodeHtmlEntities,
  fetchUrlContent,
  parseDuckDuckGoHtml,
  performAiSearch,
  stripHtmlToText,
  validateHttpUrl,
} = require('../dist/main/ai/aiSearch.js');
const {
  AGENT_TOOL_DEFS,
  AgentRunState,
  buildAiSearchConfig,
  executeAgentTool,
  toClaudeTools,
  toGeminiTools,
  toOpenAiTools,
} = require('../dist/main/ai/agentTools.js');

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('validateHttpUrl allows http/https and rejects non-http protocols or malformed URLs', () => {
  assert.equal(validateHttpUrl('https://example.com/docs').protocol, 'https:');
  assert.equal(validateHttpUrl('http://localhost:3000/api').protocol, 'http:');
  assert.throws(() => validateHttpUrl(''), /must not be empty/);
  assert.throws(() => validateHttpUrl('not-a-url'), /Invalid URL/);
  assert.throws(() => validateHttpUrl('file:///etc/passwd'), /Unsupported URL protocol/);
  assert.throws(() => validateHttpUrl('javascript:alert(1)'), /Unsupported URL protocol/);
});

test('decodeHtmlEntities and stripHtmlToText clean HTML documents cleanly', () => {
  assert.equal(decodeHtmlEntities('A &amp; B &lt;tag&gt; &quot;hi&quot; &#39;ok&#x27; &#65;'), 'A & B <tag> "hi" \'ok\' A');

  const { title, text } = stripHtmlToText(`
    <!doctype html>
    <html>
      <head>
        <title>Docs &amp; Guide</title>
        <style>body { color: red; }</style>
        <script>console.log("secret");</script>
      </head>
      <body>
        <!-- hidden comment -->
        <h1>Hello &amp; Welcome</h1>
        <p>First paragraph.<br>Second line.</p>
        <div>Another &quot;block&quot;.</div>
      </body>
    </html>
  `);

  assert.equal(title, 'Docs & Guide');
  assert.ok(!text.includes('console.log'));
  assert.ok(!text.includes('color: red'));
  assert.ok(!text.includes('hidden comment'));
  assert.match(text, /Hello & Welcome/);
  assert.match(text, /First paragraph\.\nSecond line\./);
  assert.match(text, /Another "block"\./);
});

test('parseDuckDuckGoHtml extracts organic results, unwraps uddg redirects, and skips ads', () => {
  const sampleHtml = `
    <div class="result results_links results_links_deep result--ad">
      <a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Ad Result</a>
      <a class="result__snippet" href="#">Buy something</a>
    </div>
    <div class="result results_links results_links_deep web-result">
      <h2 class="result__title">
        <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Ftypescriptlang.org%2Fdocs&amp;rut=123">TypeScript &amp; Docs</a>
      </h2>
      <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Ftypescriptlang.org%2Fdocs">Official <b>TypeScript</b> documentation.</a>
    </div>
    <div class="result results_links results_links_deep web-result">
      <h2 class="result__title">
        <a href="https://nodejs.org/api" class="result__a">Node.js API</a>
      </h2>
      <div class="result__snippet">Node.js reference manual.</div>
    </div>
  `;

  const results = parseDuckDuckGoHtml(sampleHtml, 5);
  assert.equal(results.length, 2);
  assert.deepEqual(results[0], {
    title: 'TypeScript & Docs',
    url: 'https://typescriptlang.org/docs',
    snippet: 'Official TypeScript documentation.',
  });
  assert.deepEqual(results[1], {
    title: 'Node.js API',
    url: 'https://nodejs.org/api',
    snippet: 'Node.js reference manual.',
  });
});

test('performAiSearch uses DuckDuckGo HTML by default without an API key and formats results', async () => {
  let requestedUrl = '';
  let requestedUa = '';
  globalThis.fetch = async (url, init) => {
    requestedUrl = String(url);
    requestedUa = init?.headers?.['User-Agent'] || '';
    return new Response(
      `<div class="result web-result">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Felectronjs.org">Electron</a>
        <a class="result__snippet">Build cross-platform desktop apps.</a>
      </div>`,
      { status: 200, headers: { 'content-type': 'text/html' } },
    );
  };

  const res = await performAiSearch('electron browserwindow');
  assert.match(requestedUrl, /^https:\/\/html\.duckduckgo\.com\/html\/\?q=electron%20browserwindow/);
  assert.ok(requestedUa.length > 10);
  assert.equal(res.provider, 'duckduckgo');
  assert.equal(res.results.length, 1);
  assert.match(res.formatted, /1\. Electron/);
  assert.match(res.formatted, /URL: https:\/\/electronjs\.org/);
});

test('performAiSearch supports Tavily and Serper and rejects missing API keys', async () => {
  await assert.rejects(
    performAiSearch('test', { provider: 'tavily', apiKey: '' }),
    /Tavily AI Search requires an API key/,
  );
  await assert.rejects(
    performAiSearch('test', { provider: 'serper', apiKey: '   ' }),
    /Google Serper AI Search requires an API key/,
  );

  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://api.tavily.com/search');
    const body = JSON.parse(init.body);
    assert.equal(body.api_key, 'tvly-secret');
    assert.equal(body.include_answer, true);
    return new Response(
      JSON.stringify({
        answer: 'Tavily direct summary.',
        results: [{ title: 'Result One', url: 'https://example.com/1', content: 'Snippet 1' }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const tavily = await performAiSearch('vite config', { provider: 'tavily', apiKey: 'tvly-secret' });
  assert.equal(tavily.answer, 'Tavily direct summary.');
  assert.equal(tavily.results.length, 1);
  assert.match(tavily.formatted, /Summary answer: Tavily direct summary\./);

  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://google.serper.dev/search');
    assert.equal(init.headers['X-API-KEY'], 'serper-secret');
    return new Response(
      JSON.stringify({
        organic: [{ title: 'Serper Result', link: 'https://example.com/2', snippet: 'Snippet 2' }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const serper = await performAiSearch('vite config', { provider: 'serper', apiKey: 'serper-secret' });
  assert.equal(serper.results[0].url, 'https://example.com/2');
  assert.match(serper.formatted, /1\. Serper Result/);
});

test('fetchUrlContent extracts clean text, truncates cleanly, and blocks non-http URLs', async () => {
  await assert.rejects(fetchUrlContent('file:///etc/hosts'), /only http:\/\/ and https:\/\//);

  const longParagraph = 'word '.repeat(60);
  globalThis.fetch = async () =>
    new Response(
      `<html><head><title>Test Page</title><script>bad()</script></head><body><p>${longParagraph}</p></body></html>`,
      { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
    );

  const text = await fetchUrlContent('https://example.com/page', 120);
  assert.match(text, /^Title: Test Page\nURL: https:\/\/example\.com\/page/);
  assert.ok(!text.includes('bad()'));
  assert.match(text, /\[Truncated at 120 characters/);
});

test('agentTools registers ai_search & fetch_url, enforces enabled flag, and records actions', async () => {
  const names = AGENT_TOOL_DEFS.map((d) => d.name);
  assert.ok(names.includes('ai_search'));
  assert.ok(names.includes('fetch_url'));
  assert.ok(toClaudeTools().some((t) => t.name === 'ai_search'));
  assert.ok(toOpenAiTools().some((t) => t.function.name === 'fetch_url'));
  assert.ok(toGeminiTools()[0].functionDeclarations.some((t) => t.name === 'ai_search'));

  assert.deepEqual(buildAiSearchConfig({}), {
    enabled: true,
    provider: 'duckduckgo',
    apiKey: undefined,
  });

  const disabledState = new AgentRunState(null, { enabled: false, provider: 'duckduckgo' });
  const disabledSearch = await executeAgentTool('ai_search', { query: 'test' }, disabledState);
  const disabledFetch = await executeAgentTool('fetch_url', { url: 'https://example.com' }, disabledState);
  assert.match(disabledSearch.error, /disabled in Settings/i);
  assert.match(disabledFetch.error, /disabled in Settings/i);
  assert.equal(disabledState.actions.length, 0);

  globalThis.fetch = async (url) => {
    if (String(url).includes('duckduckgo.com')) {
      return new Response(
        `<div class="result web-result"><a class="result__a" href="https://example.com/docs">Docs</a><a class="result__snippet">Helpful docs</a></div>`,
        { status: 200, headers: { 'content-type': 'text/html' } },
      );
    }
    return new Response('<html><body><p>Fetched doc body</p></body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  };

  const enabledState = new AgentRunState(null, buildAiSearchConfig({ aiSearchEnabled: true }));
  const searchOut = await executeAgentTool('ai_search', { query: 'electron ipc' }, enabledState);
  const fetchOut = await executeAgentTool('fetch_url', { url: 'https://example.com/docs' }, enabledState);

  assert.match(searchOut.result, /Helpful docs/);
  assert.match(fetchOut.result, /Fetched doc body/);
  assert.deepEqual(
    enabledState.actions.map((a) => ({ type: a.type, label: a.label })),
    [
      { type: 'ai_search', label: 'Search: "electron ipc"' },
      { type: 'fetch_url', label: 'Fetch: https://example.com/docs' },
    ],
  );
});
