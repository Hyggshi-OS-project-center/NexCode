const assert = require('node:assert/strict');
const { test } = require('node:test');
const { zipSync, unzipSync, strToU8 } = require('fflate');
const {
  parseVsixManifest,
  extractZipIconDataUrl,
  isSafeRelativeAssetPath,
  resolveZipEntry,
} = require('../dist/shared/vsix.js');

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('accepts zipped .hsixet with only activate.js and auto-detects icon.png', () => {
  const archive = zipSync({
    'activate.js': strToU8('export function activate() {}'),
    'icon.png': PNG_HEADER,
  });

  const manifest = parseVsixManifest(archive, '/tmp/My Cool Ext.hsixet');
  assert.equal(manifest.id, 'local.my-cool-ext');
  assert.equal(manifest.name, 'My Cool Ext');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.main, 'activate.js');

  const iconUrl = extractZipIconDataUrl(unzipSync(archive), manifest);
  assert.ok(iconUrl && iconUrl.startsWith('data:image/png;base64,'));
});

test('accepts zipped .hsixet wrapped in a single folder with manifest and custom icon', () => {
  const ini = [
    'id=hyggshi.sample',
    'name=Sample Packaged Ext',
    'version=2.3.4',
    'description=Zipped folder test',
    'icon=assets/logo.svg',
  ].join('\n');

  const archive = zipSync({
    'sample-folder/extension.hsixet': strToU8(ini),
    'sample-folder/activate.js': strToU8('module.exports = { activate() {} };'),
    'sample-folder/assets/logo.svg': strToU8('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    '__MACOSX/sample-folder/._activate.js': strToU8('junk'),
  });

  const manifest = parseVsixManifest(archive, 'sample.hsixet');
  assert.equal(manifest.id, 'hyggshi.sample');
  assert.equal(manifest.name, 'Sample Packaged Ext');
  assert.equal(manifest.version, '2.3.4');
  assert.equal(manifest.main, 'sample-folder/activate.js');
  assert.equal(manifest.icon, 'assets/logo.svg');
  assert.equal(manifest.baseDir, 'sample-folder/');

  const iconUrl = extractZipIconDataUrl(unzipSync(archive), manifest);
  assert.ok(iconUrl && iconUrl.startsWith('data:image/svg+xml;base64,'));
});

test('accepts zipped .hsixet with bare activate file when no extension suffix is used', () => {
  const archive = zipSync({
    'activate': strToU8('export function activate() {}'),
  });

  const manifest = parseVsixManifest(archive, 'bare.hsixet');
  assert.equal(manifest.main, 'activate');
});

test('rejects zipped .hsixet missing an activate file', () => {
  const archive = zipSync({
    'extension.hsixet': strToU8('id=test.noactivate\nname=No Activate\nversion=1.0.0\nmain=index.js'),
    'index.js': strToU8('export function hello() {}'),
  });

  assert.throws(
    () => parseVsixManifest(archive, 'no-activate.hsixet'),
    /must contain an activate file/,
  );
});

test('parses .vsix icon field relative to extension/ directory', () => {
  const pkg = JSON.stringify({
    publisher: 'demo',
    name: 'with-icon',
    displayName: 'With Icon',
    version: '1.0.0',
    icon: 'media/icon.png',
  });
  const archive = zipSync({
    'extension/package.json': strToU8(pkg),
    'extension/media/icon.png': PNG_HEADER,
  });

  const manifest = parseVsixManifest(archive, 'demo.with-icon.vsix');
  assert.equal(manifest.id, 'demo.with-icon');
  assert.equal(manifest.icon, 'media/icon.png');
  assert.equal(manifest.baseDir, 'extension/');

  const iconUrl = extractZipIconDataUrl(unzipSync(archive), manifest);
  assert.ok(iconUrl && iconUrl.startsWith('data:image/png;base64,'));
});

test('parses plain INI .hsixet icon field', () => {
  const manifest = parseVsixManifest(
    'id=my.theme\nname=My Theme\nversion=1.0.0\nicon=theme-icon.png\n',
    'my-theme.hsixet',
  );
  assert.equal(manifest.icon, 'theme-icon.png');
});

test('blocks unsafe icon or asset paths', () => {
  assert.equal(isSafeRelativeAssetPath('../secret.png'), false);
  assert.equal(isSafeRelativeAssetPath('/etc/passwd'), false);
  assert.equal(isSafeRelativeAssetPath('https://evil.example/icon.png'), false);
  assert.equal(isSafeRelativeAssetPath('data:image/png;base64,abc'), false);
  assert.equal(isSafeRelativeAssetPath('assets/icon.png'), true);

  const files = { 'extension/icon.png': PNG_HEADER };
  assert.equal(resolveZipEntry(files, '../extension/icon.png', 'extension/'), null);
});
