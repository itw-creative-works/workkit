// Tests for workflow/workkit.js: the map, printed with no arguments. Each verb
// of a command it lists is test/scripts/command-names.test.js's.
// The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  cleanup, mkWorld, runCli,
} = require('./helpers');

describe('workkit: the map', () => {
  test('no arguments print the map', () => {
    const world = mkWorld();
    const { code, out } = runCli(world, []);
    assert.strictEqual(code, 0, 'exit 0');
    for (const word of ['usage: workkit', 'setup', 'setup --cloud', 'update', 'doctor', 'enable', 'decline', 'heal [repo]', 'state [repo]', 'note']) {
      assert.ok(out.includes(word), `the map names ${word}, got: ${out}`);
    }
    cleanup(world.root);
  });
});
