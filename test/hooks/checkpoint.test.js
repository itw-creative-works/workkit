// Tests for docs:checkpoint's logic, checkpointContext(count, marker) in hooks/mods/checkpoint.js, on the compact
// count of the prompt's one read, and the prompt-shape test the read stands on, isSystemPrompt(text) in
// hooks/mods/frame.js. Which messages count compact: test/hooks/triggers.test.js; the marker and its repeat text:
// test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

const say = (count, marker) => textOf(mods('checkpoint').checkpointContext(count, marker));

// [label, prompt text, delivered by Claude Code itself]: each frame line alone
// and inside longer text, a tag opening, the owner's paste, plain text.
const PROMPTS = [
  ['the notification frame alone', '[SYSTEM NOTIFICATION - NOT USER INPUT]', true],
  ['the notification frame in longer text', 'A background task ended.\n[SYSTEM NOTIFICATION - NOT USER INPUT]\nIt exited 0.', true],
  ['the session frame alone', 'Another Claude session sent a message', true],
  ['the session frame in longer text', 'Heads up. Another Claude session sent a message:\nthe build is green', true],
  ['the agent-message frame alone', '<agent-message ', true],
  ['the agent-message frame in longer text', 'From the scout:\n<agent-message from="scout">recon done</agent-message>', true],
  ['the hand-back frame alone', '[Subagent hand-back]', true],
  ['the hand-back frame in longer text', 'DONE: the brief is built.\n[Subagent hand-back]\nall four suites green', true],
  ['a task-notification opening', '<task-notification>\n<task-id>b1</task-id>\nfinished\n</task-notification>', true],
  ['an indented tag opening', '  <ide_opened_file>x</ide_opened_file>', true],
  ['a pasted_content opening', '<pasted_content lines="2">\nline one\nline two\n</pasted_content>\nwhat does this do?', false],
  ['a bare pasted_content opening', '<pasted_content>\nline one\n</pasted_content>\nwhat does this do?', false],
  ['plain text', 'work on #12 and then compact', false],
  ['plain text that mentions a tag', 'why does <ide_opened_file> show up?', false],
  ['a frame word without its brackets', 'Subagent hand-back is what this is called', false],
];

describe('docs-checkpoint: the compact count', () => {
  test('a compact count above 0 hands over the instruction naming the skill', () => {
    for (const count of [1, 3]) {
      const ctx = say(count);
      assert.ok(ctx.includes('workkit:checkpoint'), `count ${count}: the injection must name the skill, got: ${ctx}`);
      assert.ok(ctx.includes('#238'), `count ${count}: the injection must cite its issue`);
    }
  });

  test('a compact count of 0 hands over nothing', () => {
    assert.strictEqual(say(0), '', 'no compact asked for');
  });
});

describe('docs-checkpoint: a system-delivered prompt', () => {
  test("isSystemPrompt: a frame line, alone or inside longer text, or a tag opening is Claude Code's; a paste or plain text is the owner's", () => {
    for (const [label, text, system] of PROMPTS) assert.strictEqual(mods('frame').isSystemPrompt(text), system, label);
  });
});
