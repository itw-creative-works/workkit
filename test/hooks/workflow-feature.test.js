// Tests for workflow:feature's logic, featureContext(count) in hooks/mods/feature.js, on the issue count of
// the prompt's one read: a count above 0 loads the workkit:feature skill. Which messages count issue:
// test/hooks/triggers.test.js; the marker and the skip after it: test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

const LINE = '[Issue work detected (#374): load the workkit:feature skill before working the issue.]';
const say = (count) => textOf(mods('feature').featureContext(count));

describe('workflow-feature: the issue count', () => {
  test('an issue count above 0 hands over exactly the one line', () => {
    for (const count of [1, 2]) assert.strictEqual(say(count), LINE, `count ${count}: the line, whole`);
  });

  test('an issue count of 0 hands over nothing', () => {
    assert.strictEqual(say(0), '', 'no issue work asked for');
  });
});
