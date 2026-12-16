// Tests for commandsIn(text) in hooks/mods/shell.js: a shell text's simple commands, each as its words, nothing
// expanded. Its reader, grantPasses: test/hooks/grant.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const commands = (text) => mods('shell').commandsIn(text);
// Each command's program, its first word: what a row with a redirection checks, the redirection's own words aside.
const programs = (text) => commands(text).map(([program]) => program);
// The command holding push: what the then row checks, the if and fi around it aside.
const pushCommand = (text) => commands(text).find((words) => words.includes('push'));

describe('shell: commandsIn', () => {
  test('one table row per rule: where a command ends, what stays one word, and what is skipped or left off', () => {
    const table = [
      ['&&, ||, ;, | and & each end a command', 'a && b || c; d | e & f', commands, [['a'], ['b'], ['c'], ['d'], ['e'], ['f']]],
      ['a line\'s end ends a command', 'git add x\ngit commit -m y', commands, [['git', 'add', 'x'], ['git', 'commit', '-m', 'y']]],
      ['a parenthesis ends a command', '(cd x && make); git push', commands, [['cd', 'x'], ['make'], ['git', 'push']]],
      ['a backtick ends a command, at its opening and its close', 'echo `git push` done', commands, [['echo'], ['git', 'push'], ['done']]],
      ['$( ends a command, leaving no $ word', 'echo $(git push)', commands, [['echo'], ['git', 'push']]],
      ['$((...)) stays in its word, its << no here-document', 'x=$((1 << 2)) && echo $((1 << 2))\ngit push', commands, [['echo', '$((1 << 2))'], ['git', 'push']]],
      ['((...)) opening a command runs no program, its << no here-document', 'if ((x <<= 2)); then git push; fi', commands, [['git', 'push'], ['fi']]],
      ['$(( closed by no )) is a command substitution', 'echo $((cd x); git push)', commands, [['echo'], ['cd', 'x'], ['git', 'push']]],
      ['a backslash-newline inside double quotes is dropped, as the shell joins the lines', '"gi\\\nt" push', commands, [['git', 'push']]],
      ['double quotes keep their text one word, its operators and line breaks inside', 'git commit -m "a && b; c\nd | e"', commands, [['git', 'commit', '-m', 'a && b; c\nd | e']]],
      ['single quotes keep their text one word', 'echo \'x | y; z\'', commands, [['echo', 'x | y; z']]],
      ['a backslash keeps the next character in the word', 'echo a\\ b\\;c', commands, [['echo', 'a b;c']]],
      ['a here-document\'s lines are no commands', 'cat <<EOF > notes\ngit push\nEOF\ngit status', programs, ['cat', 'git']],
      ['a quoted here-document delimiter is skipped the same way', 'cat <<\'EOF\'\ngit push\nEOF\ngit status', programs, ['cat', 'git']],
      ['a comment is skipped, to its line\'s end', 'git status # then git push\ngit log', commands, [['git', 'status'], ['git', 'log']]],
      ['2>&1 ends no command', 'npm test 2>&1 | tail', programs, ['npm', 'tail']],
      ['&> ends no command', 'make &> log && git push', programs, ['make', 'git']],
      ['leading NAME=value assignments are left off', 'GIT_DIR=x FOO=1 git push', commands, [['git', 'push']]],
      ['! is left off', 'true && ! git push', commands, [['true'], ['git', 'push']]],
      ['then is left off', 'if test -f x; then git push; fi', pushCommand, ['git', 'push']],
    ];
    for (const [rule, text, view, wanted] of table) assert.deepStrictEqual(view(text), wanted, rule);
  });
});
