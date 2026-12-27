// Tests for workflow/publish.js: the published branch (the built dashboard
// on gh-pages and never on main, updated, regenerated and pruned as the
// build changes, its worktree left as `<worktree>.gone` for a link that will not unlink). The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, start, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const {
  gitPath, nodeTempEnv, skipWithoutCaughtSignal, skipWithoutModes, stubToolJs,
} = require('../../lib/platform');
const { isCall, fmtCalls } = require('../../lib/argv-log');
const { removalOver } = require('../../lib/workflow-home');
const { cleanup, git, mkWorld, publishArgv, publish, fromPages, onMain } = require('./helpers');

describe('workflow/publish: the published branch', () => {
  test('the built dashboard is pushed to gh-pages, at its root', () => {
    const world = mkWorld();
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);

    const pages = fromPages(world);
    assert.ok(pages, 'the branch exists after the first publish');
    assert.strictEqual(fs.readFileSync(path.join(pages, 'index.html'), 'utf8'), '<html>the board</html>\n', 'the build is at the branch root');
    assert.ok(fs.existsSync(path.join(pages, 'assets', 'app.css')), 'assets and all');
    assert.ok(fs.existsSync(path.join(pages, '.nojekyll')), 'with .nojekyll, so Pages serves it as it is');

    const subject = spawnSync('git', ['-C', pages, 'log', '-1', '--pretty=%s'], { encoding: 'utf8' }).stdout.trim();
    assert.match(subject, /^chore\(site\): publish \d{4}-\d{2}-\d{2}$/, `one conventional subject, got: ${subject}`);

    // The wiring itself, pinned: the daily publish heals the home repo's labels
    // on the way, so deleting publish.js's call of the heal goes red here.
    assert.ok(world.ghCalls().some((call) => isCall(call, 'label', 'list')), `the publish healed the home repo's labels: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('nothing built is ever committed on main', () => {
    // The whole reason for a branch: main stays the project's source, and no
    // folder on it is named for a Pages rule.
    const world = mkWorld();
    publish(world);
    const main = onMain(world);
    const tracked = spawnSync('git', ['-C', main, 'ls-files'], { encoding: 'utf8' }).stdout.split('\n');
    assert.ok(!tracked.includes('index.html'), `no built page at the root of main: ${tracked.join(', ')}`);
    assert.ok(!tracked.some((f) => f.startsWith('docs/')), 'and no docs/ folder at all');
    assert.ok(!tracked.some((f) => f.includes('/dist/')), 'nor any build output');
    assert.ok(tracked.includes('package.json'), 'main carries the project it always did');
    assert.ok(!tracked.some((f) => f.startsWith('config/workkit.json')), 'and no site options of its own');
    cleanup(world.root);
  });

  test('main’s working tree is untouched by the branch it publishes', () => {
    const world = mkWorld();
    publish(world);
    const branch = spawnSync('git', ['-C', world.tower, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
    assert.strictEqual(branch, 'main', 'the clone is still on main');
    assert.ok(fs.existsSync(path.join(world.tower, 'targets', 'web', 'src', 'index.html')), 'with its source where it was');
    const worktrees = spawnSync('git', ['-C', world.tower, 'worktree', 'list'], { encoding: 'utf8' }).stdout;
    assert.strictEqual(worktrees.trim().split('\n').length, 1, `the temporary worktree is cleaned up: ${worktrees}`);
    cleanup(world.root);
  });

  test('with GIT_INDEX_FILE at the clone\'s own index: the branch is published, and main has nothing staged', () => {
    const world = mkWorld();
    const { code, out } = publish({ ...world, env: { ...world.env, GIT_INDEX_FILE: path.join(world.tower, '.git', 'index') } });
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.ok(fs.existsSync(path.join(fromPages(world), 'index.html')), 'the build is at the branch root');
    assert.strictEqual(git(world.tower, 'diff', '--cached', '--name-only').stdout, '', 'main\'s index is as the publish left it');
    cleanup(world.root);
  });

  test('a second publish updates the branch rather than starting a new one', () => {
    const world = mkWorld();
    publish(world);
    const first = spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim();

    // Something the build now ships that it did not before.
    fs.writeFileSync(path.join(world.tower, 'targets', 'web', 'src', 'index.html'), '<html>a newer board</html>\n');
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);

    const pages = fromPages(world);
    const gitLog = spawnSync('git', ['-C', pages, 'log', '--oneline'], { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.strictEqual(gitLog.length, 2, `the branch has a history, not a fresh root each time: ${gitLog.join(' | ')}`);
    assert.notStrictEqual(spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim(), first, 'and it moved');
    cleanup(world.root);
  });

  test('a deleted remote branch is regenerated fresh despite the stale local one', () => {
    // Regenerating gh-pages (delete the remote, publish again) is the history
    // scrub. The first publish leaves a local gh-pages branch in the clone, and
    // an orphan checkout refuses a name that already exists: the script must
    // drop the stale local branch first.
    const world = mkWorld();
    publish(world);
    spawnSync('git', ['-C', world.bare, 'branch', '-D', 'gh-pages']);

    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const pages = fromPages(world);
    assert.ok(pages, 'the branch is back');
    const gitLog = spawnSync('git', ['-C', pages, 'log', '--oneline'], { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.strictEqual(gitLog.length, 1, `one commit, no old history: ${gitLog.join(' | ')}`);
    cleanup(world.root);
  });

  test('a publish ended by SIGTERM mid-push leaves no worktree registered, and the next one publishes', {
    skip: skipWithoutCaughtSignal(),
  }, async (t) => {
    // The remote holds the first gh-pages push, the step that runs inside the
    // temp worktree, until the case writes `go`; that held push is refused.
    const world = mkWorld();
    const held = path.join(world.root, 'held');
    const go = path.join(world.root, 'go');
    const released = path.join(world.root, 'released');
    stubToolJs(path.join(world.bare, 'hooks'), 'pre-receive', [
      "const fs = require('fs');",
      "const refs = fs.readFileSync(0, 'utf8').split('\\n').filter(Boolean).map((line) => line.split(' ')[2]);",
      `if (refs.includes('refs/heads/gh-pages') && !fs.existsSync(${JSON.stringify(go)})) {`,
      `  fs.writeFileSync(${JSON.stringify(held)}, '');`,
      `  const wait = () => (!fs.existsSync(${JSON.stringify(go)}) && fs.existsSync(${JSON.stringify(world.root)}) ? setTimeout(wait, 100) : fs.writeFileSync(${JSON.stringify(released)}, ''));`,
      '  wait();',
      '  process.exitCode = 1;',
      '}',
    ].join('\n'));
    t.after(() => { if (fs.existsSync(world.root)) fs.writeFileSync(go, ''); });
    const worktrees = () => spawnSync('git', ['-C', world.tower, 'worktree', 'list'], { encoding: 'utf8' }).stdout.trim().split('\n');

    const call = start(process.execPath, publishArgv(world), { env: world.env });
    await t.waitFor(() => assert.ok(fs.existsSync(held), `the push was reached: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(worktrees().length, 2, `the temp worktree is registered while the push runs: ${worktrees().join(' | ')}`);

    // The step in hand ends once the held push is let go (refused); the run
    // must stop there, by the signal, with its cleanup done.
    process.kill(call.pid, 'SIGTERM');
    fs.writeFileSync(go, '');
    const { signal } = await call.done;
    assert.strictEqual(signal, 'SIGTERM', `publish ended by the signal it was sent: ${call.output()}`);
    assert.strictEqual(worktrees().length, 1, `and no temp worktree is left registered: ${worktrees().join(' | ')}`);

    await t.waitFor(() => assert.ok(fs.existsSync(released), 'the held push was let go'), { timeout: SPAWN_TIMEOUT });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `the next publish succeeds: ${out}`);
    assert.strictEqual(fs.readFileSync(path.join(fromPages(world), 'index.html'), 'utf8'), '<html>the board</html>\n', 'and publishes the build');
    cleanup(world.root);
  });

  test('--quiet stays the run\'s own: no program it starts sees WORKKIT_QUIET', () => {
    const world = mkWorld();
    const { code, out } = publish(world, ['--quiet']);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.ok(fs.existsSync(path.join(fromPages(world), 'index.html')), 'the quiet run published');
    const seen = world.quietSeen();
    assert.ok(seen.length > 0, 'the heal\'s gh and the build\'s npm were started');
    assert.deepStrictEqual([...new Set(seen)], ['unset'], 'and each of them started with no WORKKIT_QUIET in its environment');
    cleanup(world.root);
  });

  test('on Windows every path a line names is the native spelling', {
    skip: process.platform !== 'win32' && 'a path has a second, POSIX spelling only under Git Bash on Windows',
  }, () => {
    const world = mkWorld();
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const lines = out.split(/\r?\n/).filter(Boolean);
    const mounts = lines.filter((line) => /(^|[\s`'"(=])\/[a-zA-Z]\//.test(line));
    assert.deepStrictEqual(mounts, [], 'no line spells a drive as a Git Bash mount');
    const clone = gitPath(world.tower).toLowerCase();
    for (const step of ['installing the tower project', 'minting the brand assets', 'building the dashboard']) {
      const line = lines.find((l) => l.includes(step)) || '';
      assert.ok(line.toLowerCase().includes(clone), `the ${step} line names the clone as ${clone}, got: ${line}`);
    }
    cleanup(world.root);
  });

  test('a page the build stopped shipping stops being published', () => {
    const world = mkWorld();
    publish(world);
    // A leftover on the branch, exactly as an older build would have left it.
    const pages = fromPages(world);
    fs.writeFileSync(path.join(pages, 'retired.html'), 'from an older build\n');
    git(pages, 'add', '-A');
    git(pages, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'chore(site): an older build');
    git(pages, 'push', '-q');

    publish(world);
    const after = fromPages(world);
    assert.ok(!fs.existsSync(path.join(after, 'retired.html')), 'the branch mirrors the build');
    assert.ok(fs.existsSync(path.join(after, 'index.html')), 'and still carries what the build ships');
    cleanup(world.root);
  });

  test('a build holding a link in a folder without write permission: exit 0, no warning of the publish\'s, the worktree out of its place and off git\'s list, <worktree>.gone stays, the folder the link reaches whole', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, async (t) => {
    const world = mkWorld();
    // A temp folder of its own, where the run makes its worktree.
    const tmp = path.join(world.root, 'tmp');
    fs.mkdirSync(tmp);
    const outside = path.join(world.root, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    // The build leaves dist/locked/l, a link out of it, and takes the write permission off dist/locked.
    stubToolJs(path.join(world.root, 'bin'), 'npm', [
      "const fs = require('fs');",
      "const path = require('path');",
      "const prefix = process.argv[2] === '--prefix' ? process.argv[3] : '';",
      'if (prefix) {',
      "  const locked = path.join(prefix, 'dist', 'locked');",
      '  fs.mkdirSync(locked, { recursive: true });',
      "  fs.writeFileSync(path.join(prefix, 'dist', 'index.html'), '<html>the board</html>\\n');",
      `  fs.symlinkSync(${JSON.stringify(outside)}, path.join(locked, 'l'), 'dir');`,
      '  fs.chmodSync(locked, 0o555);',
      '}',
    ].join('\n'));
    // Unlocked at the end, so the suite's scratch can be removed.
    t.after(() => {
      for (const dir of [world.dist, ...fs.readdirSync(tmp).map((name) => path.join(tmp, name))]) {
        if (fs.existsSync(path.join(dir, 'locked'))) fs.chmodSync(path.join(dir, 'locked'), 0o755);
      }
    });
    const { code, out, err } = publish({ ...world, env: nodeTempEnv(tmp, world.env) });
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    // Its warnings go to stderr, beside the lines of the heal it runs last.
    assert.deepStrictEqual(err.split(/\r?\n/).filter((line) => line.includes('publish: ')), [], 'the publish warns of nothing');
    const worktrees = git(world.tower, 'worktree', 'list').stdout.trim().split('\n');
    assert.strictEqual(worktrees.length, 1, `git lists the clone alone: ${worktrees.join(' | ')}`);
    const left = fs.readdirSync(tmp);
    assert.strictEqual(left.length, 1, `one folder is left: ${left}`);
    assert.match(left[0], /^publish\..+\.gone$/, 'the worktree is out of its place');
    await removalOver(t, left[0]);
    assert.deepStrictEqual(fs.readdirSync(tmp), left, 'it stays once its removal has ended');
    assert.strictEqual(fs.readFileSync(path.join(outside, 'a.txt'), 'utf8'), 'a\n', 'the folder the link reaches is whole');
  });
});
