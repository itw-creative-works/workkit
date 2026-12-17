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
      ['a $(...) inside double quotes runs its commands, the word kept whole', 'echo "x $(workkit ship; ls ")") y"', commands, [['workkit', 'ship'], ['ls', ')'], ['echo', 'x $(workkit ship; ls ")") y']]],
      ['a backtick inside double quotes runs its commands, the word kept whole', 'echo "`git push`"', commands, [['git', 'push'], ['echo', '`git push`']]],
      ['a $(...) inside an arithmetic $((...)) runs its commands', 'echo $(( $(git push) + 1 ))', commands, [['git', 'push'], ['echo', '$(( $(git push) + 1 ))']]],
      ['a $(...) inside an arithmetic ((...)) command runs its commands', '(( $(git push) > 0 )) && ls', commands, [['git', 'push'], ['ls']]],
      ['a here-document inside a quoted $(...) ends at its delimiter, a quote in its lines no quote', 'git commit -m "$(cat <<\'EOF\'\nfix: don\'t (x\nEOF\n)" && git push', programs, ['cat', 'git', 'git']],
      ['a case pattern\'s ) inside a quoted $(...) closes no parenthesis', 'echo "$(case x in a) git push;; esac)"', commands, [['case', 'x', 'in', 'a'], ['git', 'push'], ['esac'], ['echo', '$(case x in a) git push;; esac)']]],
      ['a case pattern\'s ) inside an unquoted $(...) closes no parenthesis', 'echo "$(echo $(case x in a) ls;; esac) ; git push)"', commands, [['echo'], ['case', 'x', 'in', 'a'], ['ls'], ['esac'], ['git', 'push'], ['echo', '$(echo $(case x in a) ls;; esac) ; git push)']]],
      ['a ) inside ${...} is text', 'echo "$(echo ${x%)} ; git push)"', commands, [['echo', '${x%)}'], ['git', 'push'], ['echo', '$(echo ${x%)} ; git push)']]],
      ['a bare { inside ${...} is text, so its first } closes it', 'echo ${x#{}; git push', commands, [['echo', '${x#{}'], ['git', 'push']]],
      ['a ${...} inside ${...} closes its own brace', 'echo ${a:-${b}}; git push', commands, [['echo', '${a:-${b}}'], ['git', 'push']]],
      ['a ) inside a backtick within a quoted $(...) closes nothing outside it', 'echo "$(echo `echo )` ; git push)"', commands, [['echo'], ['echo'], ['git', 'push'], ['echo', '$(echo `echo )` ; git push)']]],
      ['5000 nested quoted $(...) return, the innermost command still read', `echo ${'"$('.repeat(5000)}git push${')"'.repeat(5000)}`, (text) => commands(text).some((words) => words.join(' ') === 'git push'), true],
      ['5000 nested $((...)) return', `echo ${'$((1+'.repeat(5000)}1${'))'.repeat(5000)}`, (text) => Array.isArray(commands(text)), true],
      ['a $(...) inside single quotes stays literal', 'echo \'$(git push)\'', commands, [['echo', '$(git push)']]],
      ['an escaped \\$( inside double quotes stays literal', 'echo "\\$(git push)"', commands, [['echo', '$(git push)']]],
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
