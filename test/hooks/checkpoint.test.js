// Tests for docs:checkpoint's logic, checkpointContext(count, marker) in hooks/mods/checkpoint.js, on the compact
// count of the prompt's one read, and the two tests of who sent a prompt the read stands on, isSystemPrompt(text) and
// isOwnerOrigin(origin) in hooks/mods/frame.js. Which messages count compact: test/hooks/triggers.test.js; the marker and its repeat text:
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
  ['the plugin frame alone', 'The harness plugin sent a message:', true],
  ['the plugin frame in longer text', 'The harness plugin sent a message:\nThe session\'s history was just shortened. Continue the same work.', true],
  ['the plugin frame of any plugin\'s name', 'The cc-plugin-easel plugin sent a message:\nhello', true],
  ['the plugin frame with no colon', 'The harness plugin sent a message', false],
  ['the plugin frame with no name', 'The plugin sent a message:', false],
  ['plain text that mentions a plugin', 'what did the plugin send?', false],
  ['the plugin frame after a newline', 'Earlier text.\nThe harness plugin sent a message:\nContinue the same work.', true],
  ['owner prose opening with the frame words, his text on the same line', 'The Slack plugin sent a message: build failed. ship it', false],
  ['owner prose holding the frame words mid-line', 'fyi The Slack plugin sent a message:\nbuild failed. ship it', false],
  ['the plugin frame line ending in a carriage return', 'The harness plugin sent a message:\r\nContinue the same work.', true],
  ['the plugin frame line with a trailing space', 'The harness plugin sent a message: \nContinue the same work.', true],
  ['the plugin frame line with a leading space', ' The harness plugin sent a message:\nContinue the same work.', true],
  ['the plugin frame line with a tab before it and after its colon', '\tThe harness plugin sent a message:\t\nContinue the same work.', true],
  ['owner prose holding the frame words mid-sentence, a space and a carriage return after', 'fyi The Slack plugin sent a message: \r\nbuild failed. ship it', false],
  ['a task-notification opening', '<task-notification>\n<task-id>b1</task-id>\nfinished\n</task-notification>', true],
  ['an indented tag opening', '  <ide_opened_file>x</ide_opened_file>', true],
  ['a pasted_content opening', '<pasted_content lines="2">\nline one\nline two\n</pasted_content>\nwhat does this do?', false],
  ['a bare pasted_content opening', '<pasted_content>\nline one\n</pasted_content>\nwhat does this do?', false],
  ['plain text', 'work on #12 and then compact', false],
  ['plain text that mentions a tag', 'why does <ide_opened_file> show up?', false],
  ['a frame word without its brackets', 'Subagent hand-back is what this is called', false],
  ['a blocked command\'s permission grant', 'Permission granted for this exact command: python3 -c "re.compile(\'(?:a)\')"', true],
  ['a grant for several commands', 'Permission granted for these exact commands:\ngit status', true],
  ['owner prose quoting the grant words mid-line', 'why did it say Permission granted for this exact command?', false],
];

describe('docs-checkpoint: the compact count', () => {
  test('a compact count above 0 hands over the instruction naming the skill', () => {
    for (const count of [1, 3]) {
      const ctx = say(count);
      assert.ok(ctx.includes('workkit:checkpoint'), `count ${count}: the injection must name the skill, got: ${ctx}`);
      assert.doesNotMatch(ctx, /#\d/, `count ${count}: the injection names no issue number, which reads as the owner's`);
    }
  });

  test('the repeat instruction names no issue number either', () => {
    const ctx = say(1, Date.UTC(2026, 11, 16, 5, 1));
    assert.ok(ctx.includes('already issued'), `the repeat line, got: ${ctx}`);
    assert.doesNotMatch(ctx, /#\d/, 'no issue number in the repeat line');
  });

  test('a compact count of 0 hands over nothing', () => {
    assert.strictEqual(say(0), '', 'no compact asked for');
  });
});

describe('docs-checkpoint: a system-delivered prompt', () => {
  test("isSystemPrompt: a frame line, alone or inside longer text, or a tag opening is Claude Code's; a paste or plain text is the owner's", () => {
    for (const [label, text, system] of PROMPTS) assert.strictEqual(mods('frame').isSystemPrompt(text), system, label);
  });

  test('isOwnerOrigin: no origin and the seven kinds he sends by are his; a plugin\'s, one sent as the user too, and a kind not known are not', () => {
    const table = [
      [undefined, true], [{ kind: 'composer' }, true], [{ kind: 'bridge' }, true], [{ kind: 'sdk' }, true], [{ kind: 'slack-ping' }, true],
      [{ kind: 'auto-continuation' }, true], [{ kind: 'scheduled-trigger' }, true], [{ kind: 'unclassified' }, true],
      [{ kind: 'plugin', name: 'harness' }, false], [{ kind: 'plugin', name: 'harness', asUser: true }, false], [{ kind: 'carrier-pigeon' }, false],
    ];
    for (const [origin, owners] of table) assert.strictEqual(mods('frame').isOwnerOrigin(origin), owners, JSON.stringify(origin));
  });
});
