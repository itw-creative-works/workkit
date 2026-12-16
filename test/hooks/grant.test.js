// Tests for grantPasses(text) in hooks/mods/grant.js: the passes Claude Code's note opens after the owner allows a
// command auto mode blocked, read from the quoted command(s) alone. The prompt step that writes them:
// test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

// The note around a quoted slice, the note for one command quoted as Claude Code quotes it (a JSON string), and the
// note for several, one per line.
const note = (quoted) => `Permission granted for this exact command only, as one whole string: ${quoted}. This does not approve any other command, any part of this one, or running it with added options such as turning off the sandbox, extra network access, or running in the background. You may now retry this exact command if you would like. This covers one run.`;
const granted = (command) => note(JSON.stringify(command));
const grantedAll = (...commands) => `Permission granted for these exact commands:\n${commands.join('\n')}`;
const passes = (text) => [...mods('grant').grantPasses(text)].sort();

describe('grant: grantPasses', () => {
  test('a grant for a git commit opens commit alone, never ship, whether it runs after another command or names a folder with -C', () => {
    const table = [
      ['git commit -m "ship it"', ['commit']],
      ['git add x && git commit -m msg', ['commit']],
      ['git -C /some/path commit -m msg', ['commit']],
    ];
    for (const [command, wanted] of table) assert.deepStrictEqual(passes(granted(command)), wanted, command);
  });

  test('a grant for a git push opens push; one for a commit then a push opens both', () => {
    assert.deepStrictEqual(passes(granted('git push')), ['push'], 'git push');
    assert.deepStrictEqual(passes(granted('git commit -m x && git push')), ['commit', 'push'], 'a commit and a push');
  });

  test('a grant whose command only names git commit or git push as text, or runs anything else, opens nothing', () => {
    for (const command of ['echo git commit', 'grep "git push" file', 'git status', 'npm test']) {
      assert.deepStrictEqual(passes(granted(command)), [], command);
    }
  });

  test('a grant for several commands, one per line, opens the passes of the commands it lists, and none when none commits or pushes', () => {
    assert.deepStrictEqual(passes(grantedAll('git add x', 'git commit -m msg', 'git push')), ['commit', 'push'], 'an add, a commit and a push');
    assert.deepStrictEqual(passes(grantedAll('git status', 'echo git push')), [], 'a status and an echo');
  });

  test('a grant for several commands, each quoted, one per line or after a comma, opens the passes of the quoted commands alone', () => {
    const table = [
      [grantedAll('"git add x"', '"git commit -m y"'), ['commit'], 'one per line'],
      [grantedAll('"git status", "git push".'), ['push'], 'after a comma'],
      [grantedAll('"echo git commit", "git status"'), [], 'none commits or pushes'],
    ];
    for (const [text, wanted, label] of table) assert.deepStrictEqual(passes(text), wanted, label);
  });

  test('the quoted command is read as the JSON string it is: its escaped quotes keep their text one word, and its line break ends a command', () => {
    const table = [
      ['echo "x; git commit -m y"', []],
      ['git commit -m "docs: run; git push now"', ['commit']],
      ['git commit -m "a && git push --force"', ['commit']],
      ['git add x\ngit commit -m y', ['commit']],
    ];
    for (const [command, wanted] of table) assert.deepStrictEqual(passes(granted(command)), wanted, JSON.stringify(command));
  });

  test('several quoted commands after a comma, the first holding an escaped quote and a period, open each one\'s pass', () => {
    const text = `Permission granted for these exact commands:\n${JSON.stringify('git commit -m "a". ')}, ${JSON.stringify('git push')}`;
    assert.deepStrictEqual(passes(text), ['commit', 'push']);
  });

  test('a quoted slice that is no valid JSON string opens nothing', () => {
    assert.deepStrictEqual(passes(note('"git commit -m \\q"')), []);
  });

  test('a prompt that is no grant note opens nothing: owner prose quoting the note mid-line, or a bare git command', () => {
    for (const text of [`fyi ${granted('git commit -m x && git push')}`, 'why did it say Permission granted for this exact command?', 'git commit -m x && git push']) {
      assert.deepStrictEqual(passes(text), [], text);
    }
  });
});
