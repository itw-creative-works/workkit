// Tests for safety:commit-attribution's logic in hooks/mods/commit-attribution.js:
// claudeIdentity, the one rule of what a Claude identity is, and
// commitAttributionVerdict({ message, author, committer }) over the identities git
// commits as and the message: a Claude author or committer is denied, naming it and
// the fix; then a Claude co-author line or a "Generated with Claude Code" line is
// denied, quoting the line; a person's co-author line, a Claude-Session link and the
// word Claude in a subject pass. The setting that turns the check on is attributionOff
// (test/hooks/settings.test.js); the real commit-msg run is test/scripts/githooks.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

const PERSON = { name: 'Ana Diaz', email: 'ana@example.com' };
const CLAUDE = { name: 'Claude', email: 'noreply@anthropic.com' };

const verdict = (input) => mods('commit-attribution').commitAttributionVerdict(input);

// A message judged as a person's commit, author and committer alike.
const judge = (message) => verdict({ message, author: PERSON, committer: PERSON });

const PREFIX = 'commit-attribution: BLOCKED this commit:';
const CLEAN = 'fix(hooks): read the settings once\n\nThe body.';

const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny : null);

// A refusal opens with the check's prefix and quotes the attribution line.
const refuses = async (message, line) => {
  const deny = denyOf(await judge(message));
  assert.notStrictEqual(deny, null, `must refuse: ${message}`);
  assert.ok(deny.startsWith(PREFIX), `opens with the prefix: ${message}, got: ${deny}`);
  assert.ok(deny.includes(line), `quotes the line ${line}, got: ${deny}`);
};

const passes = async (message) => {
  const r = await judge(message);
  assert.strictEqual(denyOf(r), null, `must pass: ${message}`);
  assert.strictEqual(textOf(r), '', `silently: ${message}`);
};

// The identity deny: the prefix naming the role and the identity, the setting, and the fix.
const refusesIdentity = async (input, role) => {
  const deny = denyOf(await verdict(input));
  assert.notStrictEqual(deny, null, `a Claude ${role} must refuse`);
  const opening = `${PREFIX} its ${role} identity is Claude (Claude <noreply@anthropic.com>), and this repo turns attribution off (commit.attribution is false).`;
  assert.ok(deny.startsWith(opening), `opens naming the ${role}, got: ${deny}`);
  for (const fix of ['user.name', 'user.email', '--reset-author']) {
    assert.ok(deny.includes(fix), `the fix names ${fix}, got: ${deny}`);
  }
};

describe('commit-attribution: what a Claude identity is', () => {
  test('Claude by its first word in any case, or an anthropic.com address, is Claude', () => {
    const { claudeIdentity } = mods('commit-attribution');
    for (const id of [
      CLAUDE,
      { name: 'claude', email: 'x@example.com' },
      { name: 'claude[bot]', email: '1+claude[bot]@users.noreply.github.com' },
      { name: 'Helper', email: 'noreply@anthropic.com' },
    ]) {
      assert.strictEqual(claudeIdentity(id), true, `${id.name} <${id.email}> is Claude`);
    }
  });

  test('a person, and a name that only holds the word Claude, are not', () => {
    const { claudeIdentity } = mods('commit-attribution');
    for (const id of [{ name: 'Jean-Claude Van', email: 'j@example.com' }, PERSON]) {
      assert.strictEqual(claudeIdentity(id), false, `${id.name} <${id.email}> is a person`);
    }
  });
});

describe('commit-attribution: the identity refused', () => {
  test('a Claude author with a person committer and a clean message is refused, naming the author and the fix', async () => {
    await refusesIdentity({ message: CLEAN, author: CLAUDE, committer: PERSON }, 'author');
  });

  test('a person author with a Claude committer and a clean message is refused, naming the committer', async () => {
    await refusesIdentity({ message: CLEAN, author: PERSON, committer: CLAUDE }, 'committer');
  });
});

describe('commit-attribution: refused', () => {
  test('a message ending in the Claude co-author line is refused, the deny quoting the line', async () => {
    const line = 'Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>';
    await refuses(`fix(hooks): read the settings once\n\nThe body.\n\n${line}`, line);
  });

  test('a co-author line naming Claude in any letter case, or an anthropic.com address, is refused', async () => {
    for (const line of ['co-authored-by: claude <someone@example.com>', 'CO-AUTHORED-BY: Helper <noreply@anthropic.com>']) {
      await refuses(`fix(hooks): read the settings once\n\n${line}`, line);
    }
  });

  test('a co-author line carrying only an anthropic.com address, with no angle brackets, is refused', async () => {
    const line = 'Co-Authored-By: noreply@anthropic.com';
    await refuses(`fix(hooks): read the settings once\n\n${line}`, line);
  });

  test('a Generated with Claude Code line, with or without an emoji or the link brackets, is refused', async () => {
    for (const line of [
      'Generated with [Claude Code](https://claude.com/claude-code)',
      `${String.fromCodePoint(0x1F916)} Generated with [Claude Code](https://claude.com/claude-code)`,
      'Generated with Claude Code',
    ]) {
      await refuses(`fix(hooks): read the settings once\n\nThe body.\n\n${line}`, line);
    }
  });
});

describe('commit-attribution: passed', () => {
  test('a co-author line for a person passes', async () => {
    await passes('fix(hooks): read the settings once\n\nCo-Authored-By: Ana Diaz <ana@example.com>');
  });

  test('a co-author line for a person whose name holds the word Claude passes', async () => {
    await passes('fix(hooks): read the settings once\n\nCo-Authored-By: Jean-Claude Van <j@example.com>');
  });

  test('a Claude-Session link passes', async () => {
    await passes('fix(hooks): read the settings once\n\nClaude-Session: https://claude.ai/code/session_x');
  });

  test('the word Claude in a subject passes', async () => {
    await passes('fix(claude): read the settings once');
  });
});
