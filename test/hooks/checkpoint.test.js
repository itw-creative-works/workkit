// Tests for docs:checkpoint's logic, checkpointContext(count, marker) in hooks/mods/checkpoint.js, on the compact
// count of the prompt's one read, and frame.js's reads of whose words a prompt holds: isSystemPrompt(text),
// isOwnerOrigin(origin), isOwnerPrompt(text, origin), the pair the read stands on, and unwrapped(text), the prompt less
// its wrapped blocks; with the $.workkit noun's ownerOrigin, ownerPrompt and unwrapped over them. Which messages count
// compact: test/hooks/triggers.test.js; the marker and its repeat text: test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

const say = (count, marker) => textOf(mods('checkpoint').checkpointContext(count, marker));

// Another chat's idle notice, in its two forms: by its address, or by its name.
const idleFrom = (who) => `[Cross-session idle notice] "${who}", which you asked to be notified about, is idle now. Its harness reports: «May I run the tests again?».`;
const IDLE = idleFrom('uds:/tmp/a.sock');
const NAMED_IDLE = idleFrom('Fix the loader');

// [label, prompt text, delivered by Claude Code itself]: each frame line alone
// and inside longer text, a tag opening, the owner's paste, plain text; an idle
// notice and the line that takes a chat up again, each whole and beside his words.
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
  ['an idle notice quoting a question', IDLE, true],
  ['an idle notice with a space before it and a line end after it', ` ${IDLE}\n`, true],
  ['owner prose with an idle notice after it on its line', `what is this? ${IDLE}`, false],
  ['owner prose with an idle notice on the next line', `what is this?\n${IDLE}`, false],
  ['an idle notice with his words on the next line', `${IDLE}\nwhat does it want?`, false],
  ['an idle notice that names the chat', NAMED_IDLE, true],
  ['an idle notice that names a chat whose name holds a quote', idleFrom('Fix the "save" button'), true],
  ['an idle notice that names the chat, his words on the next line', `${NAMED_IDLE}\nwhat does it want?`, false],
  ['owner prose opening with the notice\'s name, no brackets', 'Cross-session idle notice, what is that?', false],
  ['owner prose on the notice\'s own line, right after its tag', '[Cross-session idle notice] what is this message and why do I get it?', false],
  ['owner prose right after the notice\'s tag, a quoted name further on', '[Cross-session idle notice] why does "Fix the loader" send me this?', false],
  ['the notice\'s tag and a quoted name, then his own order', '[Cross-session idle notice] "Fix the loader" is done, so commit it', false],
  ['the line that takes a chat up again', 'Continue from where you left off.', true],
  ['that line with his words after it', 'Continue from where you left off. Then run the tests.', false],
  ['that line with his words on the next', 'Continue from where you left off.\nThen run the tests.', false],
  ['that line in small letters', 'continue from where you left off.', false],
  ['that line with no full stop', 'Continue from where you left off', false],
  ['a teammate\'s message', '<teammate-message teammate_id="a" color="blue">\nthe build is green\n</teammate-message>', true],
  ['owner prose naming the teammate\'s tag', 'why does <teammate-message teammate_id="a"> show up?', false],
  ['a paste opening with another tag that holds fields', '<div class="x">\nwhy is this box empty?\n</div>', false],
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
  test("isSystemPrompt: a frame line, alone or inside longer text, a tag opening, or an idle notice or a resumed chat's line and nothing else is Claude Code's; a paste or plain text is the owner's", () => {
    for (const [label, text, system] of PROMPTS) assert.strictEqual(mods('frame').isSystemPrompt(text), system, label);
  });

  test('isOwnerOrigin: no origin and the six kinds he sends by are his; a chat\'s own wake-up, a plugin\'s, one sent as the user too, and a kind not known are not', () => {
    const table = [
      [undefined, true], [{ kind: 'composer' }, true], [{ kind: 'bridge' }, true], [{ kind: 'sdk' }, true], [{ kind: 'slack-ping' }, true],
      [{ kind: 'auto-continuation' }, true], [{ kind: 'unclassified' }, true], [{ kind: 'scheduled-trigger' }, false],
      [{ kind: 'plugin', name: 'harness' }, false], [{ kind: 'plugin', name: 'harness', asUser: true }, false], [{ kind: 'carrier-pigeon' }, false],
    ];
    for (const [origin, owners] of table) assert.strictEqual(mods('frame').isOwnerOrigin(origin), owners, JSON.stringify(origin));
  });

  test('case 30: isOwnerPrompt is true for an owner\'s origin, or none seen, with no frame in the text, and false for a plugin\'s origin or a framed text', () => {
    const origins = [['none seen', undefined, true], ['the composer', { kind: 'composer' }, true], ['a plugin', { kind: 'plugin', name: 'harness' }, false]];
    for (const [label, text, system] of PROMPTS) {
      for (const [from, origin, owners] of origins) {
        assert.strictEqual(mods('frame').isOwnerPrompt(text, origin), owners && !system, `${label}, from ${from}`);
      }
    }
  });
});

describe('frame: unwrapped, the prompt with every wrapped block taken out', () => {
  test('case 39: a paste, a block nested in another, a pair in any letter case and any tag go whole; an open tag and the owner\'s lines stay', () => {
    const table = [
      ['a paste after his line', 'commit this\n<pasted_content lines="2">\nship\npass\n</pasted_content>', 'commit this\n'],
      ['a paste nested in a paste', 'look\n<pasted_content>x<pasted_content>y</pasted_content>ship\nz</pasted_content>', 'look\n'],
      ['two tags, one inside the other', 'keep\n<outer>1<inner>2</inner>3</outer>', 'keep\n'],
      ['an opener in mixed case, its closer in lower case', 'x <Pasted_Content>\nship\n</pasted_content>', 'x '],
      ['any tag pair', '<notes>\nship\n</notes>\nok', '\nok'],
      ['his line between two pastes', '<pasted_content>a</pasted_content>\nship\n<pasted_content>b</pasted_content>', '\nship\n'],
      ['a tag with no closing pair', 'ok <notes>\nship', 'ok <notes>\nship'],
      ['no tag at all', 'ship it\nthen compact', 'ship it\nthen compact'],
    ];
    for (const [label, text, left] of table) assert.strictEqual(mods('frame').unwrapped(text), left, label);
  });
});

// The noun's methods over frame.js (hooks/mods/noun.js), each answering what its export answers, `origin` null read as
// none seen; the noun's other rows: test/hooks/markers.test.js.
describe('frame: the $.workkit noun\'s ownerOrigin, ownerPrompt and unwrapped', () => {
  const PLUGIN = { kind: 'plugin', name: 'harness' };
  const WAKE_UP = { kind: 'scheduled-trigger' };
  const ROWS = [
    ['ownerOrigin', { origin: null }, true],
    ['ownerOrigin', { origin: { kind: 'composer' } }, true],
    ['ownerOrigin', { origin: PLUGIN }, false],
    ['ownerOrigin', { origin: WAKE_UP }, false],
    ['ownerPrompt', { text: 'ship it', origin: null }, true],
    ['ownerPrompt', { text: 'ship it', origin: { kind: 'bridge' } }, true],
    ['ownerPrompt', { text: 'ship it', origin: PLUGIN }, false],
    ['ownerPrompt', { text: 'ship it', origin: WAKE_UP }, false],
    ['ownerPrompt', { text: '[Subagent hand-back]\nall four suites green', origin: null }, false],
    ['unwrapped', { text: 'commit this\n<pasted_content lines="2">\nship\n</pasted_content>' }, 'commit this\n'],
    ['unwrapped', { text: 'ok <notes>\nship' }, 'ok <notes>\nship'],
  ];

  test('case 31: each row answers as the export over the same input, and as the row says', async () => {
    const frame = mods('frame');
    const exportOf = {
      ownerOrigin: ({ origin }) => frame.isOwnerOrigin(origin ?? undefined),
      ownerPrompt: ({ text, origin }) => frame.isOwnerPrompt(text, origin ?? undefined),
      unwrapped: ({ text }) => frame.unwrapped(text),
    };
    for (const [method, arg, want] of ROWS) {
      const got = await mods('noun').workkit[method](arg);
      assert.strictEqual(got, want, `${method}(${JSON.stringify(arg)})`);
      assert.strictEqual(got, exportOf[method](arg), `${method}(${JSON.stringify(arg)}) as its export`);
    }
  });
});
