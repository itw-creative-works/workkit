// Tests for hooks/mods/turn.js's stopNotesContext(notes): the context entry the next prompt carries for the
// notes a Stop left in the session's `stop-notes` store key. The carry through the module (the key read, the
// entry first, the key dropped) is test/mods/user-prompt-submit.test.ts. And agentWords(messages): the agent's text
// since the owner's previous message, which the owner-word reader is handed.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, row } = require('../lib/mods-inputs');

const BATCH = 'workflow:batch: the reply did not hold **[harness • Batch 2/3 • batch names and ids • `building`]**, the plan\'s line at this stop.';
const LEFT = 'background-guard: a subagent stopped while a command it started still ran, and it still runs: bg-7 (npm test -- the long suite). Stop it (TaskStop), or say why it runs.';

describe('turn: stopNotesContext', () => {
  test('no notes: no entry', () => {
    assert.strictEqual(mods('turn').stopNotesContext([]), null);
  });

  test('two notes: one entry holding both in order, then the instruction to act on each and never resend the reply', () => {
    assert.strictEqual(mods('turn').stopNotesContext([LEFT, BATCH]), `[workkit, at your last stop: ${LEFT} ${BATCH} Act on each in this turn; never send that reply again, whole or corrected.]`);
  });
});

describe('turn: agentWords, what the agent said since the owner\'s previous message', () => {
  // The agent's words over the session's rows, the message being read `yes`.
  const words = (...rows) => mods('turn').agentWords(rows, 'yes');
  const EARLIER = [row.user('file the docs gap'), row.say('An older reply.')];
  // The owner's previous message, then the agent's two replies around a tool call.
  const TURN = [row.user('run the suite'), row.say('It passed.'), row.tool('Bash'), row.result(), row.say('May I file it on me/there?')];
  // A blank line between two replies, so a question opening the second is read as its own.
  const SAID = 'It passed.\n\nMay I file it on me/there?';

  test('two agent rows between the owner\'s previous message and the new one: both texts, and not the new message', () => {
    assert.strictEqual(words(...EARLIER, ...TURN, row.user('yes')), SAID);
  });

  test('the same rows without the new message: the same texts', () => {
    assert.strictEqual(words(...EARLIER, ...TURN), SAID);
  });

  test('an owner message last whose text is not the one being read is his previous message, not yet answered: nothing', () => {
    assert.strictEqual(words(...TURN, row.user('wait, what does the build say')), '');
  });

  test('a hand-back between the two agent rows ends nothing: both texts', () => {
    const handBack = row.user('[Subagent hand-back]\nDONE: the tests pass.');
    assert.strictEqual(words(row.user('build it'), row.say('It passed.'), handBack, row.say('May I file it on me/there?'), row.user('yes')), SAID);
  });

  test('no owner message in view, or no agent text: nothing', () => {
    assert.strictEqual(words(row.say('May I file it on me/there?'), row.user('yes')), '', 'the new message alone is no turn');
    assert.strictEqual(words(row.user('run the suite'), row.tool('Bash'), row.result(), row.user('yes')), '', 'a turn of tool calls');
    assert.strictEqual(words(), '', 'no message at all');
  });

  test('more than 16,000 characters: the last 16,000', () => {
    const got = words(row.user('explain it'), row.say('a'.repeat(9000)), row.say('b'.repeat(9000)), row.user('yes'));
    assert.strictEqual(got, `${'a'.repeat(6998)}\n\n${'b'.repeat(9000)}`);
  });
});
