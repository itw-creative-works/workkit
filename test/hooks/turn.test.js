// Tests for hooks/mods/turn.js's stopNotesContext(notes): the context entry the next prompt carries for the
// notes a Stop left in the session's `stop-notes` store key. The carry through the module (the key read, the
// entry first, the key dropped) is test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const BATCH = 'workflow:batch: the reply did not hold [Batch 2/3 • batch names and ids • building], the plan\'s line at this stop.';
const LEFT = 'background-guard: a subagent stopped while a command it started still ran, and it still runs: bg-7 (npm test -- the long suite). Stop it (TaskStop), or say why it runs.';

describe('turn: stopNotesContext', () => {
  test('no notes: no entry', () => {
    assert.strictEqual(mods('turn').stopNotesContext([]), null);
  });

  test('two notes: one entry holding both in order, then the instruction to act on each and never resend the reply', () => {
    assert.strictEqual(mods('turn').stopNotesContext([LEFT, BATCH]), `[workkit, at your last stop: ${LEFT} ${BATCH} Act on each in this turn; never send that reply again, whole or corrected.]`);
  });
});
