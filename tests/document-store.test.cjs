const test = require('node:test');
const assert = require('node:assert');
const { loadTsModule } = require('./helpers/loadTs.cjs');

function load() {
  return loadTsModule('src/renderer/services/DocumentStore.ts').DocumentStore;
}

test('rename moves tab state and forget drops it', () => {
  const docs = new (load())();
  docs.dirtyFiles.add('/a/x');
  docs.binaryMeta.set('/a/x', {});
  assert.equal(docs.isBinaryView('/a/x'), true);
  docs.originalContent.set('/a/x', 'old');
  docs.rename((p) => p.startsWith('/a/'), (p) => p.replace('/a/', '/b/'));
  assert.equal(docs.dirtyFiles.has('/b/x'), true);
  assert.equal(docs.isBinaryView('/b/x'), true);
  assert.equal(docs.originalContent.get('/b/x'), 'old');
  docs.forceTextOpen.add('/b/x');
  assert.equal(docs.isBinaryView('/b/x'), false);
  docs.forget('/b/x');
  assert.equal(docs.dirtyFiles.size + docs.binaryMeta.size + docs.forceTextOpen.size, 0);
  assert.equal(docs.originalContent.size, 0);
});
