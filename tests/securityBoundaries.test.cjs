const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { afterEach, test } = require('node:test');
const { downloadMarketplaceExtension, validateMarketplaceDownloadUrl } = require('../dist/main/extensions/downloadMarketplaceExtension.js');
const { createTrustedIpc, isTrustedIpcEvent } = require('../dist/main/ipc/trustedIpc.js');

const tempDirectories = [];

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

test('accepts only HTTPS download URLs on the Open VSX hosts', () => {
  assert.equal(
    validateMarketplaceDownloadUrl('https://open-vsx.org/api/publisher/name/1.0.0/file/package.vsix').hostname,
    'open-vsx.org',
  );
  assert.equal(
    validateMarketplaceDownloadUrl('https://openvsxorg.blob.core.windows.net/package.vsix').hostname,
    'openvsxorg.blob.core.windows.net',
  );
  for (const url of [
    'http://open-vsx.org/package.vsix',
    'https://open-vsx.org.attacker.invalid/package.vsix',
    'https://user:password@open-vsx.org/package.vsix',
    'https://open-vsx.org:444/package.vsix',
  ]) {
    assert.throws(() => validateMarketplaceDownloadUrl(url), /approved HTTPS host/);
  }
});

test('follows approved Open VSX redirects and writes a unique VSIX file', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nexcode-vsix-test-'));
  tempDirectories.push(directory);
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url: new URL(url), options });
    if (requests.length === 1) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://openvsxorg.blob.core.windows.net/package.vsix' },
      });
    }
    return new Response('vsix-package', { status: 200 });
  };

  const firstPath = await downloadMarketplaceExtension(
    'https://open-vsx.org/api/publisher/name/1.0.0/file/package.vsix',
    '../sample.vsix',
    directory,
    fetcher,
  );
  const secondPath = await downloadMarketplaceExtension(
    'https://open-vsx.org/api/publisher/name/1.0.0/file/package.vsix',
    '../sample.vsix',
    directory,
    fetcher,
  );

  assert.equal(path.dirname(firstPath), directory);
  assert.notEqual(firstPath, secondPath);
  assert.equal(await fs.readFile(firstPath, 'utf8'), 'vsix-package');
  assert.ok(requests.every(({ options }) => options.redirect === 'manual'));
  assert.equal(requests[1].url.hostname, 'openvsxorg.blob.core.windows.net');
});

test('rejects an external redirect before requesting its destination', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nexcode-vsix-test-'));
  tempDirectories.push(directory);
  const requestedHosts = [];
  const fetcher = async (url) => {
    requestedHosts.push(new URL(url).hostname);
    return new Response(null, {
      status: 302,
      headers: { location: 'https://attacker.invalid/payload.vsix' },
    });
  };

  await assert.rejects(
    downloadMarketplaceExtension('https://open-vsx.org/package.vsix', 'package', directory, fetcher),
    /approved HTTPS host/,
  );
  assert.deepEqual(requestedHosts, ['open-vsx.org']);
});

test('rejects a package above the configured download limit', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nexcode-vsix-test-'));
  tempDirectories.push(directory);

  await assert.rejects(
    downloadMarketplaceExtension(
      'https://open-vsx.org/package.vsix',
      'package',
      directory,
      async () => new Response('', { headers: { 'content-length': String(501 * 1024 * 1024) } }),
    ),
    /500 MB download limit/,
  );
  assert.deepEqual(await fs.readdir(directory), []);
});

test('rejects IPC from an unregistered webContents or a child frame', () => {
  const mainFrame = {};
  const trustedSender = { mainFrame };
  const untrustedSender = { mainFrame: {} };

  assert.equal(isTrustedIpcEvent({ sender: trustedSender, senderFrame: mainFrame }, [trustedSender]), true);
  assert.equal(isTrustedIpcEvent({ sender: untrustedSender, senderFrame: untrustedSender.mainFrame }, [trustedSender]), false);
  assert.equal(isTrustedIpcEvent({ sender: trustedSender, senderFrame: {} }, [trustedSender]), false);
});

test('applies the IPC sender guard to invoke and terminal event channels', async () => {
  const handlers = new Map();
  const listeners = new Map();
  const ipcMain = {
    handle: (channel, listener) => handlers.set(channel, listener),
    on: (channel, listener) => listeners.set(channel, listener),
  };
  const mainFrame = {};
  const trustedSender = { mainFrame };
  const trustedIpc = createTrustedIpc(ipcMain, () => [trustedSender]);
  let writeCount = 0;
  trustedIpc.handle('terminal:create', () => 17);
  trustedIpc.on('terminal:write', () => { writeCount += 1; });

  const invoke = handlers.get('terminal:create');
  assert.equal(await invoke({ sender: trustedSender, senderFrame: mainFrame }), 17);
  await assert.rejects(Promise.resolve().then(() => invoke({ sender: trustedSender, senderFrame: {} })), /untrusted frame/);

  const write = listeners.get('terminal:write');
  write({ sender: trustedSender, senderFrame: {} }, 17, 'echo unsafe');
  assert.equal(writeCount, 0);
  write({ sender: trustedSender, senderFrame: mainFrame }, 17, 'echo safe');
  assert.equal(writeCount, 1);
});
