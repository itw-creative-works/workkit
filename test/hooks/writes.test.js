// Tests for writesOf(words) in hooks/mods/writes.js: every write one command makes, `{ write, kind, words }` each, read
// from the kit's own lists of the git, gh and workkit calls that write, the command's program found past its assignments,
// shell keywords and wrappers, and a shell's `-c` script read as the commands it runs (commandsRun). The noun's method
// over it: test/mods/noun.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

// The kind of the one write `command` makes, its words split on spaces; null for none.
const kindOf = (command) => {
  const found = mods('writes').writesOf(command.split(' '));
  assert.ok(found.length <= 1, `${command}: one write at most, got: ${JSON.stringify(found)}`);
  if (found.length === 0) return null;
  assert.ok(found[0].write, `${command}: a write names what it writes, got: ${JSON.stringify(found)}`);
  return found[0].kind;
};

describe('writes: writesOf', () => {
  test('case 46: an issue created by workkit is a record as one created by gh is, and so is every other issue write but a build\'s start', () => {
    for (const command of [
      'workkit issue create acme/app --title x', 'gh issue create --title x', 'gh issue comment 5 --body x', 'gh issue close 5', 'gh issue reopen 5',
      'gh issue edit 5 -R acme/app --add-label status:qa', 'gh issue edit 5 --title y', 'workkit issue comment acme/app 5',
      'workkit issue edit acme/app 5 --add-label status:qa', 'workkit issue close acme/app 5',
    ]) {
      assert.strictEqual(kindOf(command), 'record', command);
    }
  });

  test('case 46: a git push past -C and a commit past env are writes', () => {
    for (const command of ['git -C /w/repo push', 'env A=1 git commit -m x']) {
      assert.strictEqual(kindOf(command), 'write', command);
    }
  });

  test('case 46: a read is no write: an issue list, a git status, a ship plan', () => {
    for (const command of ['gh issue list', 'git status', 'workkit ship plan']) assert.strictEqual(kindOf(command), null, command);
  });

  test('case 46: an issue edit adding status:building starts a build, by gh or by workkit, and so does an issue created at it', () => {
    for (const command of [
      'gh issue edit 12 --add-label status:building', 'workkit issue edit acme/app 12 --add-label status:building',
      'gh issue create --title x --label status:building', 'gh issue create --title x -l bug,status:building',
      'gh issue new --title x --label=status:building', 'workkit issue create acme/app --title x --label status:building',
    ]) {
      assert.strictEqual(kindOf(command), 'build', command);
    }
  });

  test('a command run through a wrapper is read as that command: timeout with its options and duration, nohup, env with its options', () => {
    for (const command of [
      'timeout 30 git push', 'timeout -s KILL -k 5 30s git push', 'timeout --signal=TERM 1m git commit -m x', 'nohup git push',
      'env -C /w git push', 'env --chdir /w git commit -m x', 'env -u HOME --unset PATH git push', 'timeout 30 nohup env A=1 git push',
    ]) {
      assert.strictEqual(kindOf(command), 'write', command);
    }
    assert.strictEqual(kindOf('timeout 30 gh issue edit 5 --add-label status:building'), 'build', 'a build\'s start under timeout');
    for (const command of ['timeout 30 git status', 'nohup git log', 'env -C /w git diff']) assert.strictEqual(kindOf(command), null, command);
  });

  test('a shell\'s -c script is read as the commands it runs: every write of it, in order, each with its own words; none for a read', () => {
    const of = (words) => mods('writes').writesOf(words).map(({ write, kind, words: run }) => [write, kind, run.join(' ')]);
    for (const words of [['bash', '-c', 'git push origin main'], ['sh', '-c', 'cd /w && git commit -m x'], ['bash', '-lc', 'git push'], ['timeout', '30', 'bash', '-c', 'git push']]) {
      assert.deepStrictEqual(of(words).map(([, kind]) => kind), ['write'], words.join(' '));
    }
    assert.deepStrictEqual(of(['bash', '-c', 'git commit -m x; git push']), [['git commit', 'write', 'git commit -m x'], ['git push', 'write', 'git push']], 'the commit and the push');
    assert.deepStrictEqual(of(['bash', '-c', 'gh issue comment 5 -b x; sh -c "gh issue edit 5 --add-label status:building"']), [
      ['gh issue comment', 'record', 'gh issue comment 5 -b x'], ['gh issue edit', 'build', 'gh issue edit 5 --add-label status:building'],
    ], 'a record and, in a script inside it, a build\'s start');
    for (const words of [['bash', '-c', 'git status && git log'], ['bash', 'script.sh'], ['sh', '-c']]) assert.deepStrictEqual(of(words), [], words.join(' '));
  });

  test('git\'s tag, branch, stash and config write in the forms that change a ref, a stash or a setting, and read in the rest', () => {
    for (const command of [
      'git tag v1', 'git tag -a v1 -m x', 'git tag -d v1', 'git tag --delete v1', 'git tag -f v1 HEAD~1',
      'git branch topic', 'git branch -D topic', 'git branch -m old new', 'git branch --set-upstream-to=origin/main', 'git branch -u origin/main',
      'git stash', 'git stash push -m x', 'git stash pop', 'git stash drop', 'git stash -p',
      'git config user.name x', 'git config --global user.name x', 'git config --unset user.name', 'git config --add a.b c', 'git config set a.b c', 'git -C /w config core.hooksPath x',
    ]) {
      assert.strictEqual(kindOf(command), 'write', command);
    }
    for (const command of [
      'git tag', 'git tag -l', 'git tag --list v*', 'git tag -n', 'git tag --contains HEAD', 'git tag -v v1',
      'git branch', 'git branch -a', 'git branch -vv', 'git branch --list topic*', 'git branch --show-current', 'git branch --merged main',
      'git stash list', 'git stash show -p',
      'git config user.name', 'git config --get user.name', 'git config -l', 'git config --list --show-origin', 'git config get user.name', 'git config --global --get-regexp alias',
    ]) {
      assert.strictEqual(kindOf(command), null, command);
    }
  });

  test('case 46: a batch go is batch-go, and an add to a named batch is join', () => {
    assert.strictEqual(kindOf('workkit batch go 2'), 'batch-go', 'workkit batch go 2');
    assert.strictEqual(kindOf('workkit batch add --batch 2'), 'join', 'workkit batch add --batch 2');
  });

  test('a gh api call writes by its method or its fields, and reads with neither', () => {
    assert.strictEqual(kindOf('gh api -X POST repos/acme/app/issues'), 'write', 'a POST');
    assert.strictEqual(kindOf('gh api repos/acme/app/labels -f name=x'), 'write', 'a field');
    assert.strictEqual(kindOf('gh api repos/acme/app'), null, 'a bare GET');
  });

  test('gh\'s call is read as the gh shim reads it: an alias by its real name, the repo flag\'s value no subcommand', () => {
    assert.strictEqual(kindOf('gh issue new --title x'), 'record', 'gh issue new is gh issue create');
    assert.strictEqual(kindOf('gh pr -R acme/app create --title x'), 'write', 'a create after -R and its value');
  });
});
