const test = require('node:test');
const assert = require('node:assert');
const { shortcutFromInput } = require('../dist/shared/shortcuts');

test('F5 runs and Shift+F5 stops debugging', () => {
  assert.strictEqual(shortcutFromInput({ key: 'F5' }), 'run');
  assert.strictEqual(shortcutFromInput({ key: 'F5', shift: true }), 'stopDebug');
});
