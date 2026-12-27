const assert = require('node:assert/strict');
const { test } = require('node:test');
const { UpdateService, selectUpdateAsset } = require('../dist/main/update/UpdateService.js');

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
