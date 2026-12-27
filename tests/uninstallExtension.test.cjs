const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const {
  isAllowedExtensionPath,
  uninstallExtensionFile,
} = require('../dist/main/extensions/uninstallExtension.js');

test('allows removing extension packages inside global or workspace extensions dirs', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nexcode-ext-uninstall-'));
  try {
    const globalDir = path.join(tempRoot, 'global-ext');
    const workspaceDir = path.join(tempRoot, 'workspace');
    const wsExtDir = path.join(workspaceDir, '.nexcode', 'extensions');
    await fs.mkdir(globalDir, { recursive: true });
    await fs.mkdir(wsExtDir, { recursive: true });

    const globalFile = path.join(globalDir, 'sample.vsix');
    const wsFile = path.join(wsExtDir, 'my-pack.hsixet');
    await fs.writeFile(globalFile, 'vsix');
    await fs.writeFile(wsFile, 'hsixet');

    assert.equal(isAllowedExtensionPath(globalFile, [globalDir]), true);
    assert.equal(isAllowedExtensionPath(wsFile, [globalDir, wsExtDir]), true);

    await uninstallExtensionFile(globalFile, globalDir);
    await uninstallExtensionFile(wsFile, globalDir, workspaceDir);

    await assert.rejects(fs.access(globalFile));
    await assert.rejects(fs.access(wsFile));
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('refuses to delete files outside extensions dirs or with non-extension suffixes', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nexcode-ext-guard-'));
  try {
    const globalDir = path.join(tempRoot, 'global-ext');
    await fs.mkdir(globalDir, { recursive: true });

    const outsideFile = path.join(tempRoot, 'outside.vsix');
    const nonExtFile = path.join(globalDir, 'notes.txt');
    const traversalPath = path.join(globalDir, '..', 'outside.vsix');
    await fs.writeFile(outsideFile, 'keep');
    await fs.writeFile(nonExtFile, 'keep');

    await assert.rejects(
      uninstallExtensionFile(outsideFile, globalDir),
      /outside NexCode extensions directories/,
    );
    await assert.rejects(
      uninstallExtensionFile(traversalPath, globalDir),
      /outside NexCode extensions directories/,
    );
    await assert.rejects(
      uninstallExtensionFile(nonExtFile, globalDir),
      /non-extension file/,
    );

    assert.equal(await fs.readFile(outsideFile, 'utf-8'), 'keep');
    assert.equal(await fs.readFile(nonExtFile, 'utf-8'), 'keep');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
