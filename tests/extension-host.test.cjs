const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');

test('extension can read its own manifest and config defaults while loading', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-ext-'));
  const mainPath = path.join(dir, 'main.js');
  fs.writeFileSync(mainPath, `
    const vscode = require('vscode');
    const props = vscode.extensions.getExtension('pub.demo').packageJSON.contributes.configuration.properties;
    Object.keys(props);
    exports.activate = () => {
      const cfg = vscode.workspace.getConfiguration('demo');
      if (cfg.get('size') !== 2 || cfg.inspect('size').defaultValue !== 2) throw new Error('missing default');
    };
  `);
  const manifest = { contributes: { configuration: { properties: { 'demo.size': { default: 2 } } } } };
  const child = fork(path.join(__dirname, '../dist/main/extensions/extensionHostProcess.js'), [], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  try {
    const reply = await new Promise((resolve) => {
      child.on('message', (m) => m.type === 'response' && resolve(m));
      child.send({ type: 'activate', reqId: 1, id: 'Pub.demo', extensionPath: dir, mainPath, manifest });
    });
    assert.equal(reply.ok, true, reply.error);
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
