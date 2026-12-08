// Tests for manager:addon's logic in hooks/mods/addon.js: addonPaths, the
// files tried in order, the repo's before the machine's; kitAgentFile, the
// kit file an add-on's name answers to; addonContext(text), a blank add-on
// adds nothing. The rest of the hook is test/mods/subagent-start.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

describe('manager-addon: silence', () => {
  for (const [label, text] of [['an empty file', '']]) {
    test(`${label}: exit 0, no output`, () => {
      assert.strictEqual(textOf(mods('addon').addonContext(text)), '', 'a blank add-on adds nothing');
    });
  }
});

describe('manager-addon: addonPaths', () => {
  test('workkit:scout: the repo file first, then the machine file', () => {
    assert.deepStrictEqual(
      mods('addon').addonPaths('/w/repo', '/w/wh', 'workkit:scout'),
      ['/w/repo/.workkit/agents/scout.md', '/w/wh/agents/scout.md'],
      'the repo layer before the machine layer',
    );
  });

  for (const type of ['Explore', 'verifier', 'other-plugin:verifier']) {
    test(`${type}: no file to try`, () => {
      assert.deepStrictEqual(mods('addon').addonPaths('/w/repo', '/w/wh', type), [], `${type} is no kit agent`);
    });
  }
});

describe('manager-addon: kitAgentFile', () => {
  test('scout.md answers to the kit\'s agents/scout.md', () => {
    assert.strictEqual(mods('addon').kitAgentFile('/k', 'scout.md'), '/k/agents/scout.md', 'the kit agent file');
  });

  for (const entry of ['notes.txt', 'held/x.md', 'session']) {
    test(`${entry}: no kit agent file`, () => {
      assert.strictEqual(mods('addon').kitAgentFile('/k', entry), null, `${entry} is no add-on name`);
    });
  }
});
