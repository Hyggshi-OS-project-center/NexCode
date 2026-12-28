const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  UpdateService,
  isInsiderVersion,
  isVersionGreater,
  selectReleaseForChannel,
  selectUpdateAsset,
} = require('../dist/main/update/UpdateService.js');

const SAMPLE_ASSETS = [
  {
    name: 'NexCode-Setup-4.2.0-x64.exe',
    browser_download_url: 'https://example.com/NexCode-Setup-4.2.0-x64.exe',
    size: 1000,
  },
  {
    name: 'NexCode-Portable-4.2.0-x64.exe',
    browser_download_url: 'https://example.com/NexCode-Portable-4.2.0-x64.exe',
    size: 1000,
  },
  {
    name: 'update.zip',
    browser_download_url: 'https://example.com/update.zip',
    size: 1000,
  },
];

test('selectUpdateAsset never selects Windows .exe assets on Linux or macOS', () => {
  assert.equal(selectUpdateAsset(SAMPLE_ASSETS, 'installed', 'x64', 'linux'), null);
  assert.equal(selectUpdateAsset(SAMPLE_ASSETS, 'portable', 'x64', 'linux'), null);
  assert.equal(selectUpdateAsset(SAMPLE_ASSETS, 'installed', 'arm64', 'darwin'), null);
});

test('selectUpdateAsset keeps selecting matching Windows installer and portable assets', () => {
  assert.equal(
    selectUpdateAsset(SAMPLE_ASSETS, 'installed', 'x64', 'win32')?.name,
    'NexCode-Setup-4.2.0-x64.exe',
  );
  assert.equal(
    selectUpdateAsset(SAMPLE_ASSETS, 'portable', 'x64', 'win32')?.name,
    'NexCode-Portable-4.2.0-x64.exe',
  );
});

test('UpdateService disables auto-update checks and downloads on Linux', async (t) => {
  if (process.platform !== 'linux') {
    t.skip('Linux-specific runtime check');
    return;
  }

  const service = new UpdateService(() => null);
  const checkResult = await service.checkForUpdates(true);
  assert.deepEqual(checkResult, { available: false });

  await assert.rejects(
    () => service.downloadAndInstall(),
    /disabled on Linux.*sudo apt update && sudo apt upgrade/i,
  );
});

test('selectReleaseForChannel strictly separates Stable and Insider channels', () => {
  const releases = [
    { tag_name: 'v4.4.0-insider.20261228', prerelease: true, assets: [] },
    { tag_name: 'v4.3.1', prerelease: false, assets: [] },
  ];

  assert.equal(selectReleaseForChannel(releases, 'stable')?.tag_name, 'v4.3.1');
  assert.equal(selectReleaseForChannel(releases, 'insider')?.tag_name, 'v4.4.0-insider.20261228');

  // Stable must never pick a prerelease or -insider tag.
  assert.equal(
    selectReleaseForChannel([{ tag_name: 'v4.4.0-insider.20261228', prerelease: false, assets: [] }], 'stable'),
    null,
  );
  // Insider must never fall back to a Stable release.
  assert.equal(
    selectReleaseForChannel([{ tag_name: 'v4.3.1', prerelease: false, assets: [] }], 'insider'),
    null,
  );
});

test('isInsiderVersion and isVersionGreater handle Insider build numbers correctly', () => {
  assert.equal(isInsiderVersion('4.4.0-insider.20261228'), true);
  assert.equal(isInsiderVersion('v4.4.0-insider.20261228'), true);
  assert.equal(isInsiderVersion('4.3.1'), false);

  assert.equal(isVersionGreater('4.4.0-insider.20261229', '4.4.0-insider.20261228'), true);
  assert.equal(isVersionGreater('4.4.0-insider.20261228', '4.4.0-insider.20261229'), false);
  assert.equal(isVersionGreater('4.4.0', '4.4.0-insider.20261228'), true);
  assert.equal(isVersionGreater('4.4.0-insider.20261228', '4.4.0'), false);
  assert.equal(isVersionGreater('4.4.0-insider.20261228', '4.3.1'), true);
});
