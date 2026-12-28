const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { afterEach, test } = require('node:test');
const { zipSync, strToU8 } = require('fflate');
const { ExtensionHostManager } = require('../dist/main/extensions/extensionHostManager.js');

const tempDirectories = [];
const managers = [];

afterEach(async () => {
  await Promise.all(managers.splice(0).map((m) => m.shutdown().catch(() => undefined)));
  await Promise.all(tempDirectories.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createTempDir(prefix = 'nexcode-exthost-test-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirectories.push(dir);
  return dir;
}

function createManager() {
  const manager = new ExtensionHostManager();
  managers.push(manager);
  return manager;
}

async function writeVsix(dir, files, name = 'test.vsix') {
  const vsixPath = path.join(dir, name);
  const zipped = zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])),
  );
  await fs.writeFile(vsixPath, zipped);
  return vsixPath;
}

test('activates a Node.js extension with real node:fs, workspacePath, and executeCommand', async () => {
  const dir = await createTempDir();
  const workspaceDir = await createTempDir('nexcode-exthost-ws-');
  const manager = createManager();

  const vsixPath = await writeVsix(dir, {
    'extension/package.json': JSON.stringify({
      name: 'fs-smoke',
      publisher: 'nexcode',
      version: '1.0.0',
      main: './extension.js',
    }),
    'extension/extension.js': `
      const fs = require('node:fs');
      const vscode = require('vscode');
      module.exports = {
        activate(ctx) {
          ctx.subscriptions.push(
            vscode.commands.registerCommand('fsSmoke.info', () => ({
              hasReadFileSync: typeof fs.readFileSync === 'function',
              workspacePath: vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath ?? null,
            })),
          );
        },
      };
    `,
  });

  const activated = await manager.activateExtension(vsixPath, 'nexcode.fs-smoke', dir, workspaceDir);
  assert.equal(activated.ok, true);
  assert.deepEqual(activated.commands, ['fsSmoke.info']);

  const info = await manager.executeCommand('fsSmoke.info');
  assert.deepEqual(info, {
    hasReadFileSync: true,
    workspacePath: workspaceDir,
  });

  const status = manager.getStatus();
  assert.equal(status.running, true);
  assert.ok(status.activeExtensions.includes('nexcode.fs-smoke'));
});

test('resolves WebviewView, inlines local extension scripts, and relays messages', async () => {
  const dir = await createTempDir();
  const manager = createManager();
  const events = [];
  manager.setEventListener((e) => events.push(e));

  const vsixPath = await writeVsix(dir, {
    'extension/package.json': JSON.stringify({
      name: 'webview-smoke',
      publisher: 'nexcode',
      version: '1.0.0',
      main: './extension.js',
    }),
    'extension/bridge.js': 'window.__bridgeLoaded = true;',
    'extension/extension.js': `
      const path = require('node:path');
      const vscode = require('vscode');
      module.exports = {
        activate(ctx) {
          let received = null;
          ctx.subscriptions.push(
            vscode.window.registerWebviewViewProvider('webviewSmoke.panel', {
              resolveWebviewView(view) {
                const scriptUri = vscode.Uri.file(path.join(ctx.extensionPath, 'bridge.js')).toString();
                view.webview.html = '<html><head></head><body><script src="' + scriptUri + '"></script></body></html>';
                view.webview.onDidReceiveMessage((msg) => {
                  received = msg;
                  void view.webview.postMessage({ echo: msg });
                });
              },
            }),
            vscode.commands.registerCommand('webviewSmoke.last', () => received),
          );
        },
      };
    `,
  });

  const activated = await manager.activateExtension(vsixPath, 'nexcode.webview-smoke', dir, null);
  assert.equal(activated.ok, true);

  const resolved = await manager.resolveWebviewView('webviewSmoke.panel');
  assert.equal(resolved.viewId, 'webviewSmoke.panel');
  assert.match(resolved.html, /window\.__bridgeLoaded = true;/);
  assert.doesNotMatch(resolved.html, /src="file:\/\//);

  await manager.sendWebviewMessage('webviewSmoke.panel', { hello: 'world' });
  // Give IPC a tick to deliver the echo event
  await new Promise((r) => setTimeout(r, 50));

  const last = await manager.executeCommand('webviewSmoke.last');
  assert.deepEqual(last, { hello: 'world' });
  assert.ok(
    events.some(
      (e) =>
        e.event === 'webviewPostMessage' &&
        e.payload &&
        e.payload.viewId === 'webviewSmoke.panel' &&
        e.payload.message?.echo?.hello === 'world',
    ),
  );
});

test('logs a warning once per unsupported VS Code API fallback', async () => {
  const dir = await createTempDir();
  const manager = createManager();
  const warnLogs = [];
  manager.setEventListener((e) => {
    if (e.event === 'log' && e.payload?.level === 'warn') {
      warnLogs.push(String(e.payload.args?.[0] ?? ''));
    }
  });

  const vsixPath = await writeVsix(dir, {
    'extension/package.json': JSON.stringify({
      name: 'fallback-warn',
      publisher: 'nexcode',
      version: '1.0.0',
      main: './extension.js',
    }),
    'extension/extension.js': `
      const vscode = require('vscode');
      module.exports = {
        activate() {
          // Access the same unsupported event twice — should only warn once.
          void vscode.window.onDidSomethingNonExistent;
          void vscode.window.onDidSomethingNonExistent;
          // Access an unsupported register* API — should warn once.
          const d = vscode.languages.registerFutureProvider();
          d.dispose();
        },
      };
    `,
  });

  const activated = await manager.activateExtension(vsixPath, 'nexcode.fallback-warn', dir, null);
  assert.equal(activated.ok, true);
  await new Promise((r) => setTimeout(r, 50));

  const matchingEvent = warnLogs.filter((l) => l.includes('vscode.window.onDidSomethingNonExistent'));
  const matchingRegister = warnLogs.filter((l) => l.includes('vscode.languages.registerFutureProvider'));
  assert.equal(matchingEvent.length, 1);
  assert.equal(matchingRegister.length, 1);
});

test('rejects unsafe zip-slip entries during streaming VSIX extraction', async () => {
  const dir = await createTempDir();
  const manager = createManager();

  const vsixPath = await writeVsix(dir, {
    'extension/package.json': JSON.stringify({
      name: 'slip',
      publisher: 'nexcode',
      version: '1.0.0',
      main: './extension.js',
    }),
    '../escaped.txt': 'nope',
  });

  const result = await manager.activateExtension(vsixPath, 'nexcode.slip', dir, null);
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /Unsafe archive entry rejected/);
});

test('deactivates extensions and shuts down idempotently without EPIPE', async () => {
  const dir = await createTempDir();
  const manager = createManager();

  const vsixPath = await writeVsix(dir, {
    'extension/package.json': JSON.stringify({
      name: 'lifecycle',
      publisher: 'nexcode',
      version: '1.0.0',
      main: './extension.js',
    }),
    'extension/extension.js': `
      module.exports = {
        activate() {},
        deactivate() {},
      };
    `,
  });

  const activated = await manager.activateExtension(vsixPath, 'nexcode.lifecycle', dir, null);
  assert.equal(activated.ok, true);
  assert.ok(manager.getStatus().activeExtensions.includes('nexcode.lifecycle'));

  await manager.deactivateExtension('nexcode.lifecycle');
  assert.equal(manager.getStatus().activeExtensions.includes('nexcode.lifecycle'), false);

  await manager.shutdown();
  await manager.shutdown();
  assert.equal(manager.getStatus().running, false);
});
