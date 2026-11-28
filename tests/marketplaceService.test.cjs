const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const { searchMarketplaceExtensions } = require('../dist/main/extensions/marketplaceService.js');

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
});

test('searches Open VSX and maps extension metadata to NexCode results', async () => {
  let requestedUrl;
  global.fetch = async (url) => {
    requestedUrl = new URL(url);
    return new Response(JSON.stringify({
      extensions: [{
        namespace: 'sample-publisher',
        name: 'sample-extension',
        version: '1.2.3',
        displayName: 'Sample Extension',
        description: 'An example extension',
        files: {
          download: 'https://open-vsx.org/api/sample-publisher/sample-extension/1.2.3/file/sample.vsix',
          icon: 'https://open-vsx.org/icon.png',
        },
        downloadCount: 1234,
        averageRating: 4.5,
        reviewCount: 18,
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const result = await searchMarketplaceExtensions('sample extension', 12);

  assert.equal(requestedUrl.origin, 'https://open-vsx.org');
  assert.equal(requestedUrl.pathname, '/api/-/search');
  assert.equal(requestedUrl.searchParams.get('query'), 'sample extension');
  assert.equal(requestedUrl.searchParams.get('size'), '12');
  assert.equal(requestedUrl.searchParams.get('sortBy'), 'downloadCount');
  assert.equal(requestedUrl.searchParams.get('sortOrder'), 'desc');
  assert.deepEqual(result, [{
    identifier: 'sample-publisher.sample-extension',
    publisher: 'sample-publisher',
    name: 'sample-extension',
    displayName: 'Sample Extension',
    description: 'An example extension',
    version: '1.2.3',
    downloadUrl: 'https://open-vsx.org/api/sample-publisher/sample-extension/1.2.3/file/sample.vsix',
    iconUrl: 'https://open-vsx.org/icon.png',
    installs: 1234,
    rating: 4.5,
    ratingCount: 18,
  }]);
});

test('clamps result size and skips extensions without a downloadable package', async () => {
  let requestedUrl;
  global.fetch = async (url) => {
    requestedUrl = new URL(url);
    return new Response(JSON.stringify({
      extensions: [
        { namespace: 'missing-package', name: 'example', version: '1.0.0' },
        {
          namespace: 'sample',
          name: 'valid',
          version: '2.0.0',
          files: { download: 'https://open-vsx.org/api/sample/valid/2.0.0/file/sample.valid.vsix' },
        },
      ],
    }), { status: 200 });
  };

  const result = await searchMarketplaceExtensions('sample', 500);

  assert.equal(requestedUrl.searchParams.get('size'), '50');
  assert.equal(result.length, 1);
  assert.equal(result[0].identifier, 'sample.valid');
});

test('reports an unsuccessful Open VSX response', async () => {
  global.fetch = async () => new Response('unavailable', { status: 503 });

  await assert.rejects(
    searchMarketplaceExtensions('sample'),
    /Open VSX search failed \(503\)/,
  );
});
