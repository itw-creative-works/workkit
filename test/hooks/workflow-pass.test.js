// Tests for workflow:pass's logic, passContext(count) in hooks/mods/pass.js: the reminder a pass count above 0 hands
// the agent, naming the count. Which messages count pass: test/hooks/triggers.test.js; the prompt step:
// test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

const say = (count) => textOf(mods('pass').passContext(count));

describe('workflow-pass: passContext', () => {
  test('the reminder, whole, names the count of items passed', () => {
    const line = (n) => `[Owner pass detected: the owner passed ${n} item(s) in this message. For each one, quote the owner's words on its issue ("QA passed by @<login>, <date>") and move it from status:qa to status:complete. An issue with no "Proof:" comment stays at status:qa: say so. Apply only a pass the owner spoke.]`;
    assert.strictEqual(say(1), line(1), 'one item');
    assert.strictEqual(say(2), line(2), 'two items');
  });
});
