// The kit's wiring suites wait one shared limit: test/lib/mod-testing.ts is their one door
// to claude-code/testing, its `test` running each case under TEST_WAIT, and TEST_WAIT is
// the kit's SPAWN_DEADLINE, so load alone fails no right case and a hang still fails.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, SPAWN_DEADLINE } = require('../lib/harness');
const { relSlashed } = require('../../workflow/lib/platform');

const TEST_DIR = path.join(__dirname, '..');
const WRAPPER = 'lib/mod-testing.ts';

// An import or re-export from the testing kit, in any of its static forms.
const KIT_IMPORT = /\b(?:from|import)\s*['"]claude-code\/testing['"]/;

// Each engine-side file under test/ that imports the testing kit, by its path from test/ with `/`.
const kitImporters = () => fs.readdirSync(TEST_DIR, { recursive: true })
  .filter((rel) => /\.(?:ts|mts|mjs)$/.test(rel))
  .filter((rel) => KIT_IMPORT.test(fs.readFileSync(path.join(TEST_DIR, rel), 'utf8')))
  .map((rel) => relSlashed(TEST_DIR, path.join(TEST_DIR, rel)))
  .sort();

describe('the wiring suites\' one limit', () => {
  test('only test/lib/mod-testing.ts imports claude-code/testing', () => {
    const importers = kitImporters();
    assert.deepEqual(importers.filter((rel) => rel !== WRAPPER), [], 'each of these imports claude-code/testing, not ../lib/mod-testing.ts');
    assert.deepEqual(importers, [WRAPPER], 'test/lib/mod-testing.ts imports claude-code/testing');
  });

  test('TEST_WAIT equals the kit\'s SPAWN_DEADLINE', () => {
    const { TEST_WAIT } = require('../lib/mod-fixtures.mjs');
    assert.equal(TEST_WAIT, SPAWN_DEADLINE);
  });
});
