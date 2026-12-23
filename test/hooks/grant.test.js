// Tests for grantPasses(text, deployName, command) in hooks/mods/grant.js: the passes Claude Code's note opens after the
// owner allows a command auto mode blocked, read from the quoted command(s) alone, `deployName` the repo's deploy script
// and `command` what that script runs, null for none (deployCommand in hooks/mods/deploy-command.js).
// The prompt step that writes them: test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

// The note around a quoted slice, the note for one command quoted as Claude Code quotes it (a JSON string), and the
// note for several, one per line.
const note = (quoted) => `Permission granted for this exact command only, as one whole string: ${quoted}. This does not approve any other command, any part of this one, or running it with added options such as turning off the sandbox, extra network access, or running in the background. You may now retry this exact command if you would like. This covers one run.`;
const granted = (command) => note(JSON.stringify(command));
const grantedAll = (...commands) => `Permission granted for these exact commands:\n${commands.join('\n')}`;
const passes = (text, deployName = 'deploy', command = null) => [...mods('grant').grantPasses(text, deployName, command)].sort();

describe('grant: grantPasses', () => {
  test('case 38: a grant for the repo\'s deploy script, for workkit ship deploy or for a bare workkit ship, which runs through the deploy, opens deploy; one for another script, an earlier stage, or any ship call in a repo with no deploy script opens no deploy', () => {
    const table = [
      ['npm run deploy', 'deploy', ['deploy']],
      ['npm run-script deploy', 'deploy', ['deploy']],
      ['workkit ship deploy', 'deploy', ['deploy']],
      ['cd site && npm run deploy', 'deploy', ['deploy']],
      ['npm run release', 'deploy', []],
      ['npm run release', 'release', ['deploy']],
      ['npm run deploy', 'release', []],
      ['npm run deploy', null, []],
      ['npm run build', 'deploy', []],
      ['echo npm run deploy', 'deploy', []],
      ['workkit ship', 'deploy', ['deploy']],
      ['workkit ship publish', 'deploy', []],
      ['workkit ship', null, []],
      ['workkit ship deploy', null, []],
      ['workkit ship --version 1.2.0', null, []],
      ['git commit -m x && workkit ship', null, ['commit']],
    ];
    for (const [command, deployName, wanted] of table) {
      assert.deepStrictEqual(passes(granted(command), deployName), wanted, `${command} where the deploy is ${deployName}`);
    }
  });

  test('case 38: npm\'s verb and script are found past its flags that take a value, before the verb or after it', () => {
    const table = [
      ['npm --prefix site run deploy', ['deploy']],
      ['npm -C site run deploy', ['deploy']],
      ['npm -w app run deploy', ['deploy']],
      ['npm --workspace app run-script deploy', ['deploy']],
      ['npm run -w app deploy', ['deploy']],
      ['npm --prefix site run build', []],
    ];
    for (const [command, wanted] of table) assert.deepStrictEqual(passes(granted(command)), wanted, command);
  });

  test('case 27: a grant for the command the repo\'s deploy script runs opens deploy alone, however it is written; one for another word of that program, its help, or any of it in a repo with no deploy script opens nothing', () => {
    const table = [
      ['npx omega deploy --target=web', 'omega deploy', ['deploy']],
      ['npm exec -- omega deploy', 'omega deploy', ['deploy']],
      ['./node_modules/.bin/omega deploy', 'omega deploy', ['deploy']],
      ['npx omega deploy > d.log 2>&1', 'omega deploy', ['deploy']],
      ['npx omega dev', 'omega deploy', []],
      ['npx omega deploy --help', 'omega deploy', []],
      ['npx omega deploy', null, []],
    ];
    for (const [command, deploy, wanted] of table) {
      assert.deepStrictEqual(passes(granted(command), deploy === null ? null : 'deploy', deploy), wanted, `${command} where the deploy runs ${deploy}`);
    }
  });

  test('a grant for a ship stage call opens the act it makes (commandAct), as the git call for that act does: its commit, push or deploy, never ship', () => {
    const table = [
      ['workkit ship commit', ['commit']],
      ['workkit ship push --version 1.2.0', ['push']],
      ['workkit ship deploy', ['deploy']],
      ['workkit ship release', []],
      ['workkit ship --version 1.2.0', ['deploy']],
    ];
    for (const [command, wanted] of table) assert.deepStrictEqual(passes(granted(command)), wanted, command);
  });

  test('a grant for a shell\'s -c script opens each act it runs, read as writesOf reads it (commandsRun)', () => {
    assert.deepStrictEqual(passes(granted('bash -c "git commit -m x && git push"')), ['commit', 'push'], 'the commit and the push');
    assert.deepStrictEqual(passes(granted('sh -c "npm run deploy"')), ['deploy'], 'the deploy script');
  });

  test('a grant\'s git command found past a wrapper or an assignment opens its pass', () => {
    assert.deepStrictEqual(passes(granted('env A=1 git commit -m x')), ['commit'], 'env and an assignment');
    assert.deepStrictEqual(passes(granted('A=1 git push')), ['push'], 'an assignment');
    assert.deepStrictEqual(passes(granted('env A=1 npm run deploy')), ['deploy'], 'the deploy past env');
  });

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

  test('a grant for git deploy opens nothing: deploy, an owner word, is no git command a grant opens', () => {
    assert.deepStrictEqual(passes(granted('git deploy')), []);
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
