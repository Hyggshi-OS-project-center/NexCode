const test = require('node:test');
const assert = require('node:assert');
const { detectInstallType } = require('../dist/main/about/installType.js');

const deb = '/opt/NexCode IDE/nexcode-ide';
const probe = (over = {}) => ({
  isPackaged: true, platform: 'linux', execPath: deb, env: {},
  readFile: () => null, ownedByRpm: () => false, ...over,
});

test('detects each install channel', () => {
  assert.equal(detectInstallType(probe({ isPackaged: false })), 'Development');
  assert.equal(detectInstallType(probe({ execPath: '/snap/nexcode-ide/x1/nexcode-ide', env: { SNAP: '/snap/nexcode-ide/x1' } })), 'Snap');
  assert.equal(detectInstallType(probe({ execPath: '/tmp/.mount_a/nexcode-ide', env: { APPIMAGE: '/a.AppImage', APPDIR: '/tmp/.mount_a' } })), 'AppImage');
  assert.equal(detectInstallType(probe({ readFile: () => `${deb}\n` })), '.deb');
  assert.equal(detectInstallType(probe({ readFile: () => '/usr/share/doc/nexcode-ide/README.Debian\n' })), 'APT Repository Hyggshi OS');
  assert.equal(detectInstallType(probe({ ownedByRpm: () => true })), '.rpm');
  assert.equal(detectInstallType(probe({ execPath: '/home/u/nc/nexcode-ide' })), 'Archive (tar.gz / zip)');
  assert.equal(detectInstallType(probe({ platform: 'win32' })), 'Windows Setup');
});

test('ignores SNAP inherited from another snap', () => {
  assert.equal(detectInstallType(probe({ env: { SNAP: '/snap/code/1' }, readFile: () => deb })), '.deb');
});
