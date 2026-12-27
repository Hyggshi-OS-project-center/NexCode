const assert = require('node:assert/strict');
const { test } = require('node:test');
const { zipSync, unzipSync, strToU8 } = require('fflate');
const { parseVsixManifest } = require('../dist/shared/vsix.js');
const {
  buildIconThemeResolvedPaths,
  parseIconThemeJson,
  resolveIconDefinitionKey,
  resolveIconThemeUrl,
  resolveRelativeIconPath,
} = require('../dist/shared/iconTheme.js');

const SAMPLE_ICON_THEME = {
  iconDefinitions: {
    _file: { iconPath: './icons/file.svg' },
    _folder: { iconPath: './icons/folder.svg' },
    _folder_open: { iconPath: './icons/folder-open.svg' },
    _ts: { iconPath: './icons/ts.svg' },
    _dts: { iconPath: './icons/dts.svg' },
    _pkg: { iconPath: './icons/package.svg' },
    _src: { iconPath: './icons/src.svg' },
    _src_open: { iconPath: './icons/src-open.svg' },
    _bad: { iconPath: '../../escape.svg' },
  },
  file: '_file',
  folder: '_folder',
  folderExpanded: '_folder_open',
  fileExtensions: {
    ts: '_ts',
    'd.ts': '_dts',
  },
  fileNames: {
    'package.json': '_pkg',
  },
  folderNames: {
    src: '_src',
  },
  folderNamesExpanded: {
    src: '_src_open',
  },
};

test('parses VS Code .vsix contributes.iconThemes', () => {
  const pkg = JSON.stringify({
    publisher: 'demo',
    name: 'material-icons',
    displayName: 'Material Icons',
    version: '1.0.0',
    contributes: {
      iconThemes: [
        { id: 'demo.material', label: 'Demo Material', path: './themes/icon-theme.json' },
      ],
    },
  });
  const archive = zipSync({
    'extension/package.json': strToU8(pkg),
    'extension/themes/icon-theme.json': strToU8(JSON.stringify(SAMPLE_ICON_THEME)),
  });

  const manifest = parseVsixManifest(archive, 'demo.material-icons.vsix');
  assert.deepEqual(manifest.iconThemes, [
    { id: 'demo.material', label: 'Demo Material', path: './themes/icon-theme.json' },
  ]);
});

test('auto-detects icon theme JSON inside zipped .hsixet with activate.js', () => {
  const archive = zipSync({
    'my-icons/activate.js': strToU8('export function activate() {}'),
    'my-icons/icon-theme.json': strToU8(JSON.stringify(SAMPLE_ICON_THEME)),
    'my-icons/icons/ts.svg': strToU8('<svg></svg>'),
  });

  const manifest = parseVsixManifest(archive, 'My Icons.hsixet');
  assert.equal(manifest.baseDir, 'my-icons/');
  assert.deepEqual(manifest.iconThemes, [
    { id: 'local.my-icons.icons', label: 'My Icons', path: 'icon-theme.json' },
  ]);
});

test('parses plain INI .hsixet iconTheme fields', () => {
  const ini = [
    'id=hyggshi.icons',
    'name=Hyggshi Icons',
    'version=1.0.0',
    'iconTheme=hyggshi-flat',
    'iconThemeLabel=Hyggshi Flat',
    'iconThemePath=themes/flat-icons.json',
  ].join('\n');

  const manifest = parseVsixManifest(ini, 'hyggshi-icons.hsixet');
  assert.deepEqual(manifest.iconThemes, [
    { id: 'hyggshi-flat', label: 'Hyggshi Flat', path: 'themes/flat-icons.json' },
  ]);
});

test('resolves icon keys in VS Code priority order (fileNames -> compound ext -> ext -> default)', () => {
  const def = parseIconThemeJson(JSON.stringify(SAMPLE_ICON_THEME));
  assert.ok(def);

  assert.equal(resolveIconDefinitionKey(def, 'package.json', false), '_pkg');
  assert.equal(resolveIconDefinitionKey(def, 'PACKAGE.JSON', false), '_pkg');
  assert.equal(resolveIconDefinitionKey(def, 'global.d.ts', false), '_dts');
  assert.equal(resolveIconDefinitionKey(def, 'index.ts', false), '_ts');
  assert.equal(resolveIconDefinitionKey(def, 'notes.unknown', false), '_file');

  assert.equal(resolveIconDefinitionKey(def, 'src', true, false), '_src');
  assert.equal(resolveIconDefinitionKey(def, 'src', true, true), '_src_open');
  assert.equal(resolveIconDefinitionKey(def, 'other', true, false), '_folder');
  assert.equal(resolveIconDefinitionKey(def, 'other', true, true), '_folder_open');
});

test('resolves relative icon paths safely and blocks traversal outside root', () => {
  assert.equal(resolveRelativeIconPath('extension/themes/', '../icons/ts.svg'), 'extension/icons/ts.svg');
  assert.equal(resolveRelativeIconPath('extension/themes/', '../../../etc/passwd.svg'), null);
  assert.equal(resolveRelativeIconPath('extension/', 'https://evil.example/a.svg'), null);

  const def = parseIconThemeJson(JSON.stringify(SAMPLE_ICON_THEME));
  const resolvedPaths = buildIconThemeResolvedPaths(def, 'extension/');
  assert.equal(resolvedPaths['_ts'], 'extension/icons/ts.svg');
  assert.equal(resolvedPaths['_bad'], undefined);

  const loaded = {
    id: 'test.icons',
    label: 'Test Icons',
    extensionId: 'test.ext',
    definition: def,
    resolvedPaths,
    assets: { 'extension/icons/ts.svg': 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
  };
  assert.deepEqual(resolveIconThemeUrl(loaded, 'app.ts', false), {
    url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    key: '_ts',
  });
  assert.equal(resolveIconThemeUrl(loaded, 'unmapped.bin', false), null);
});
