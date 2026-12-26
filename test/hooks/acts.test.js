// Tests for hooks/mods/acts.js, the one table of the words that open an act: a word is one entry there and nothing else.
// This process loads the table with entries of its own: `fold`, a word of his good for one run that covers the ship's
// merge, and two that last a ship (LASTING), so every module that reads the table reads those. What each entry of the
// real table opens, how long it lasts and what a no takes: ./owner-pass.test.js, triggers.test.js, ship-guard.test.js
// and test/scripts/ship.test.js.

const { registerHooks } = require('node:module');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { passesOf, answered } = require('../lib/asks-world');

const MEANS = 'merge the pull request into main';

// The new entry: a `commit` but for its words, its meaning, the name the reader counts it under and what it covers.
const FOLD = `ACTS.fold = {
  ...ACTS.commit, words: ['fold'], typos: [], means: () => '${MEANS}', counts: 'fold', covers: ['merge'], with: [], per: null, target: null,
};`;

// Two entries that last a ship: `launch`, a word of his, and `vouched`, a grant for the one repo its line names.
const LASTING = `ACTS.launch = {
  ...ACTS.ship, words: ['launch'], typos: [], commands: [], hint: null, counts: 'launch', with: [], without: null,
};
ACTS.vouched = { ...ACTS['agent:ok'], counts: 'vouched' };`;

// The table's own statement, from its export to the blank line under it, which the new entries follow: every list read
// off the table comes after it in the file, so it is read with them in.
const TABLE = /^export const ACTS = [\s\S]*?;\n(?=\n)/m;

registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    if (!url.endsWith('/hooks/mods/acts.js')) return loaded;
    const text = String(loaded.source);
    assert.match(text, TABLE, 'acts.js exports its table as one statement');
    return { ...loaded, source: text.replace(TABLE, (table) => `${table}${FOLD}\n${LASTING}\n`) };
  },
});

const { stageCovered } = require(path.join(__dirname, '..', '..', 'workflow', 'ship', 'preflight.js'));

describe('acts: one more word is one more entry', () => {
  test('case 54: alone on its line the word opens one line, both models\' rules hold its meaning, the ship\'s preflight lets the merge through on it and no other stage, and a no takes it back', async () => {
    const { passes, calls } = await answered(passesOf(), 'fold');
    assert.deepStrictEqual([passes.ship, calls], ['fold', 0], 'one line, no model asked');

    for (const [name, rules] of [['the owner\'s reader', mods('owner-reader').READER_RULES], ['the questions\' reader', mods('ask-reader').ASK_RULES]]) {
      assert.ok(rules.split('\n').includes(`- fold: ${MEANS}`), `${name} is told what it means`);
    }

    const covered = await Promise.all(['merge', 'push'].map((stage) => stageCovered(stage, passes.ship, '/w/repo', [])));
    assert.deepStrictEqual(covered.map(Boolean), [true, false], 'the merge goes on it, a push does not');

    const no = await answered(passes, 'dont fold', { reader: { no: ['fold'] } });
    assert.strictEqual(no.passes.ship, '', 'the word gone after his no');
  });

  test('an entry that lasts a ship ends with it: once the ship at /a is over, neither his word nor that repo\'s own grant covers a push there, and each still does at /b', () => {
    const { endShip, opening } = mods('owner-pass');
    const covered = (held) => ['/a', '/b'].map((root) => opening(held, 'push', { root }) !== null);
    for (const held of ['launch', 'vouched /a\nvouched /b']) {
      assert.deepStrictEqual([covered(held), covered(endShip(held, '/a'))], [[true, true], [false, true]], held);
    }
  });
});
