// Tests for standards.js setting workkit up by itself in a repo that has not answered (`autoEnable`
// in the machine's settings file): what makes one another person's, a no, the places never touched,
// and what a set-up waits for (workflow/standards/own.js). A plain folder is ./own-folder.test.js.
// The machine and its stand-in gh are ./own-world.js; the hook's half is ./own-session.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W, mkTmp, start, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const { gitPath, jsPath, stubToolJs } = require('../../lib/platform');
const { suiteLockPath } = require('../../lib/suite-record');
const { handLock, STAYS } = require('../../lib/supervise');
const { underEnv } = require('../../lib/under-env');
const { OPT_IN_SHAPES } = require('../../lib/git-repo');
const { WORKFLOW_DIR, rosterOf } = require('./helpers');
const {
  OFFER, HIS, THEIRS, ALICE, BOB, BOBS, git, mkWorld, commitYes, engine, autoHeal, stateOf, configOf, healWritesNothing, isSetUp, isOffered, each,
} = require('./own-world');

describe('standards.js: the owner\'s repo sets itself up', () => {
  test('case 1: a repo just made by git init that holds one file, no remote and no commit: opted in, on the roster, git\'s hooks the kit\'s', async () => {
    const w = mkWorld();
    const repo = w.repo('fresh');
    await isSetUp(w, repo, await engine(w, repo), 'the fresh repo');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(repo, W, 'settings.json'), 'utf8')).enabled, true, 'the file holds the committed yes');
    assert.strictEqual(rosterOf(w.user)[gitPath(repo)], 'enabled', 'the repo is on the machine\'s roster');
    assert.strictEqual(fs.realpathSync(configOf(w, repo, 'core.hooksPath')), fs.realpathSync(path.join(WORKFLOW_DIR, 'githooks')), 'git runs the kit\'s hooks');
  });

  test('case 2: an origin GitHub says he is an admin of, on an account nothing on the machine names: set up, GitHub asked about the repo once', async () => {
    const w = mkWorld();
    const repo = w.repo('tools', { remotes: { origin: 'https://github.com/acme/tools.git' } });
    await isSetUp(w, repo, await engine(w, repo), 'the repo');
    assert.deepStrictEqual(w.asked(), ['acme/tools'], 'one read of the repo');
  });

  test('cases 3 and 4: an origin on an account the roster knows that he is no admin of, and a fork he administers, with and without its parent as a remote: the offer, nothing written', async () => {
    const fork = { 'alice/tools': { ...HIS, fork: true }, ...BOBS };
    await each([
      ['case 3: a known account\'s repo', { origin: 'https://github.com/acme/tools.git' }, { 'acme/tools': THEIRS }],
      ['case 4: his fork', { origin: ALICE }, fork],
      ['case 4: his fork beside its parent', { origin: ALICE, upstream: BOB }, fork],
    ], async (what, remotes, knows) => {
      const w = mkWorld();
      w.github(knows);
      const known = w.repo('known', { remotes: { origin: 'https://github.com/acme/site.git' }, settings: OPT_IN_SHAPES.current });
      w.roster({ [gitPath(known)]: 'enabled' });
      const repo = w.repo('tools', { remotes });
      await isOffered(w, repo, what);
      assert.strictEqual(await stateOf(w, repo), 'undecided', `${what}: --state still answers undecided`);
    });
  });

  test('case 6: an origin that is a path on the disk, or on a host gh does not know: the offer, nothing written', async () => {
    await each([
      ['a disk path', (w) => w.repo('source', { at: path.join(w.root, 'alice', 'tools') })],
      ['another host', () => 'https://gitlab.com/alice/tools.git'],
    ], async (what, origin) => {
      const w = mkWorld();
      await isOffered(w, w.repo('tools', { remotes: { origin: origin(w) } }), what);
    });
  });

  test('case 7: a no is "enabled": false in the repo\'s own file, by hand or by --decline, which keeps the file\'s other keys: silent and untouched, renamed and cloned too', async () => {
    const isSilent = async (w, repo, what) => {
      const { code, said } = await healWritesNothing(w, repo, what);
      assert.deepStrictEqual({ code, said, state: await stateOf(w, repo) }, { code: 0, said: '', state: 'disabled' }, `${what}: silent, its state disabled`);
    };
    await each([
      ['typed by hand', '{ "enabled": false }\n', null],
      ['declined with no file', null, { enabled: false }],
      ['declined over a yes and another key', '{ "enabled": true, "docs": { "bullets": true } }\n', { enabled: false, docs: { bullets: true } }],
    ], async (what, settings, written) => {
      const w = mkWorld();
      const repo = w.repo('tools', { settings });
      if (written) {
        const { code, said } = await engine(w, repo, '--decline');
        assert.strictEqual(code, 0, `${what}: --decline exits 0, got: ${said}`);
        assert.match(said, /\bcommit\b/, `${what}: it says to commit the file, got: ${said}`);
        assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(repo, W, 'settings.json'), 'utf8')), written, `${what}: the file's keys`);
        assert.deepStrictEqual(rosterOf(w.user), {}, `${what}: the roster holds no decline`);
      }
      await isSilent(w, repo, what);
      const moved = path.join(w.root, 'repos', 'renamed');
      fs.renameSync(repo, moved);
      await isSilent(w, moved, `${what}, renamed`);
      w.git(moved, 'add', '-f', path.join(W, 'settings.json'));
      w.git(moved, 'commit', '-q', '-m', 'the no');
      const clone = path.join(w.root, 'repos', 'clone');
      w.git(w.root, 'clone', '-q', moved, clone);
      await isSilent(w, clone, `${what}, cloned`);
    });
  });

  test('case 8: the switch absent, or true in the repo\'s own file alone: a repo with no remote gets the offer, nothing written', async () => {
    await each([['absent', null], ['the repo\'s own', '{ "autoEnable": true }\n']], async (what, settings) => {
      const w = mkWorld({ machine: {} });
      await isOffered(w, w.repo('tools', { settings }), what);
    });
  });

  test('cases 9 and 35: a worktree, a submodule, a repo in a temp folder, below a hidden folder of the home or ~/Library, inside another repo, and a home that is a repo: the offer, nothing written', async () => {
    const places = {
      'a linked worktree': (w) => {
        const main = w.repo('main', { shape: 'forked' });
        const tree = path.join(w.root, 'repos', 'tree');
        w.git(main, 'worktree', 'add', '-q', tree);
        return [tree, main];
      },
      'a submodule': (w) => {
        const outer = w.repo('outer');
        w.git(outer, 'submodule', '--quiet', 'add', w.repo('inner', { shape: 'forked' }), 'sub');
        const sub = path.join(outer, 'sub');
        // With no remote, only its place keeps it from being his.
        w.git(sub, 'remote', 'remove', 'origin');
        return [sub, outer];
      },
      'the temp folder': (w) => [w.repo('scratch', { at: path.join(w.tmp, 'scratch') })],
      '~/.cache/workkit': (w) => [w.repo('copy', { at: path.join(w.home, '.cache', 'workkit', 'snapshot', 'copy') })],
      'another hidden folder of the home': (w) => [w.repo('theme', { at: path.join(w.home, '.shell', 'plugins', 'theme') })],
      '~/Library': (w) => [w.repo('cached', { at: path.join(w.home, 'Library', 'Caches', 'cached') })],
      'another repo\'s folder': (w) => {
        const outer = w.repo('outer');
        return [w.repo('parked', { at: path.join(outer, '_attic', 'parked') }), outer];
      },
      'the home folder': (w) => [w.repo('home', { at: w.home })],
    };
    // A Mac's scratchpads sit in /tmp, which its temp folder is not.
    if (process.platform === 'darwin') {
      const scratch = await underEnv({ TMPDIR: '/tmp' }, () => mkTmp('own-repos-'));
      places['/tmp on a Mac'] = (w) => [w.repo('pad', { at: path.join(scratch, 'pad') })];
    }
    await each(Object.entries(places), async (what, place) => {
      const w = mkWorld();
      const [repo, ...beside] = place(w);
      await isOffered(w, repo, what, beside);
    });
  });

  test('case 35: a repo in the home whose own name starts with a dot: set up', async () => {
    const w = mkWorld();
    const repo = w.repo('settings', { at: path.join(w.home, 'code', '.settings') });
    await isSetUp(w, repo, await engine(w, repo), 'the dot name');
  });

  test('cases 5 and 13: another person\'s repo and --enable by hand: enabled as ever', async () => {
    const w = mkWorld();
    w.github(BOBS);
    const repo = w.repo('tools', { remotes: { origin: BOB } });
    await isSetUp(w, repo, await engine(w, repo, '--enable'), 'by hand');
  });

  test('case 30: an origin GitHub says he is no admin of, that is archived, or that GitHub does not answer for: nothing written, no label or protection call', async () => {
    await each([
      ['no admin', { admin: false }],
      ['archived', { archived: true }],
      ['offline', {}, { refuses: 'error connecting to api.github.com' }],
      ['an answer on a failed exit', {}, { exits: 1 }],
      ['an answer that is no JSON', {}, { says: '<html>502 Bad Gateway</html>\n' }],
      ['signed out', {}, { refuses: 'To get started with GitHub CLI, please run:  gh auth login' }, false],
    ], async (what, knows, how = {}, authed = true) => {
      const w = mkWorld({ unlabeled: true, authed });
      w.github({ 'alice/tools': { ...HIS, ...knows } }, how);
      const repo = w.repo('tools', { remotes: { origin: ALICE } });
      await healWritesNothing(w, repo, what);
      assert.strictEqual(await stateOf(w, repo), 'undecided', `${what}: the repo has not answered`);
    });
  });

  test('case 32: GitHub is asked about the repo gh picks in the folder, and what a set-up writes there lands on that one', async () => {
    await each([
      ['gh-resolved', { origin: BOB }, { config: ['remote.origin.gh-resolved', 'alice/tools'] }, 'alice/tools', true],
      ['GH_REPO', { origin: BOB }, { env: { GH_REPO: 'alice/tools' } }, 'alice/tools', true],
      ['his upstream', { origin: BOB, upstream: ALICE }, {}, 'alice/tools', true],
      ['another person\'s upstream', { origin: ALICE, upstream: BOB }, {}, 'bob/tools', false],
    ], async (what, remotes, { config, env }, picked, his) => {
      const w = mkWorld({ unlabeled: true });
      w.github(BOBS);
      const repo = w.repo('tools', { remotes });
      if (config) w.git(repo, 'config', ...config);
      const { said } = await autoHeal(w, repo, env);
      assert.deepStrictEqual(
        { state: await stateOf(w, repo), asked: [...new Set(w.asked())], written: w.written() },
        { state: his ? 'enabled' : 'undecided', asked: [picked], written: his ? [picked] : [] },
        `${what}: the state, the repo asked about and the repos written to, got: ${said}`,
      );
    });
  });

  test('case 33: a roster that is cut off, or holds an old declined entry for the repo: set up by the repo\'s own file alone, the old entry gone', async () => {
    await each([
      ['cut off', (key) => `{\n  "repos": {\n    ${key}: "declined"`],
      ['an old decline', (key) => `{ "repos": { ${key}: "declined" } }\n`],
    ], async (what, text) => {
      const w = mkWorld();
      const repo = w.repo('tools');
      fs.writeFileSync(path.join(w.user, '.repos.json'), text(JSON.stringify(gitPath(repo))));
      const { said } = await engine(w, repo);
      assert.strictEqual(await stateOf(w, repo), 'enabled', `${what}: --state answers enabled, got: ${said}`);
      if (what !== 'cut off') assert.deepStrictEqual(rosterOf(w.user), { [gitPath(repo)]: 'enabled' }, `${what}: the roster holds the yes`);
    });
  });
});

describe('standards.js: a repo set up before keeps what its other branches hold', () => {
  test('case 28: a chat on a branch older than the set-up: nothing written there, and git checkout of the main branch works', async () => {
    const w = mkWorld();
    const repo = w.repo('tools', { shape: 'forked' });
    await isSetUp(w, repo, await engine(w, repo), 'on main');
    w.git(repo, 'add', '-A');
    w.git(repo, 'commit', '-q', '-m', 'chore: set workkit up');
    w.git(repo, 'checkout', '-q', 'side');
    await isOffered(w, repo, 'the older branch');
    w.git(repo, 'checkout', '-q', 'main');
    assert.strictEqual(await stateOf(w, repo), 'enabled', 'main is back with its yes');
  });

  test('case 28: the yes held by a tag, by a remote\'s branch, or by a commit that a later one took back: the offer, nothing written', async () => {
    await each([
      ['a tag', (w, repo) => { w.git(repo, 'checkout', '-q', '--detach'); commitYes(w, repo); w.git(repo, 'tag', 'v1'); w.git(repo, 'checkout', '-q', 'main'); }],
      ['a remote\'s branch', (w, repo) => {
        w.git(repo, 'checkout', '-q', '-b', 'theirs');
        commitYes(w, repo);
        w.git(repo, 'checkout', '-q', 'main');
        w.git(repo, 'update-ref', 'refs/remotes/origin/theirs', 'theirs');
        w.git(repo, 'branch', '-q', '-D', 'theirs');
      }],
      ['a commit taken back', (w, repo) => { commitYes(w, repo); w.git(repo, 'rm', '-q', path.join(W, 'settings.json')); w.git(repo, 'commit', '-q', '-m', 'take it back'); }],
    ], async (what, hold) => {
      const w = mkWorld();
      const repo = w.repo('tools', { shape: 'forked' });
      hold(w, repo);
      await isOffered(w, repo, what);
    });
  });

  test('case 29: a clone behind a default branch that holds the settings file: nothing written, and git pull --ff-only brings it', async () => {
    const w = mkWorld();
    const source = w.repo('source', { shape: 'forked' });
    const clone = path.join(w.root, 'repos', 'clone');
    w.git(w.root, 'clone', '-q', source, clone);
    const url = 'https://github.com/alice/source.git';
    w.git(clone, 'remote', 'set-url', 'origin', url);
    commitYes(w, source);
    w.github({ 'alice/source': { ...HIS, file: true } });
    await isOffered(w, clone, 'the clone behind');
    // The pull alone reads the origin from the disk; the heal saw GitHub's address.
    w.git(clone, '-c', `url.${gitPath(source)}.insteadOf=${url}`, 'pull', '-q', '--ff-only');
    assert.strictEqual(await stateOf(w, clone), 'enabled', 'the pull brought the yes');
  });
});

describe('standards.js: what a set-up waits for', () => {
  // What git leaves standing: each row's start of it in a forked repo, and its end.
  const conflicts = (...start) => ({ begin: (w, repo) => git(w.env, repo, start, [1]), end: (w, repo) => w.git(repo, start[0], '--abort') });
  const planted = (at, plant) => ({ begin: (w, repo) => plant(at(w, repo)), end: (w, repo) => fs.rmSync(at(w, repo), { recursive: true }) });
  const GOING = {
    index: planted((w, repo) => path.join(repo, '.git', 'index.lock'), (file) => fs.writeFileSync(file, '')),
    merge: conflicts('merge', 'side'),
    rebase: conflicts('rebase', 'side'),
    // A root `npm test` still running: its lock names this process, which lives.
    test: planted((w, repo) => suiteLockPath(w.user, repo), (lock) => handLock(lock, { pid: `${process.pid}\n` })),
  };

  test('case 10: a git command, a merge, a rebase or a test run going there: nothing written, exit 1 naming it; once it ended the same command sets the repo up', async () => {
    await each([
      ['a git command', GOING.index], ['a merge', GOING.merge], ['a rebase', GOING.rebase], ['a test run', GOING.test],
    ], async (going, { begin, end }) => {
      const w = mkWorld();
      const repo = w.repo('tools', { shape: 'forked' });
      begin(w, repo);
      const res = await healWritesNothing(w, repo, going);
      assert.strictEqual(res.code, 1, `${going}: exit 1, got: ${res.said}`);
      const line = `⚠ standards: ${gitPath(repo)} waits to be set up: ${going} is going in it`;
      assert.ok(res.said.split('\n').some((said) => said.trim() === line), `${going}: the line names it, got: ${res.said}`);
      assert.strictEqual(await stateOf(w, repo), 'undecided', `${going}: the repo has not answered yet`);
      end(w, repo);
      await isSetUp(w, repo, await engine(w, repo), `${going}, ended`);
    });
  });

  test('goingIn: the other work git leaves unfinished, each by its name, and null for a repo with nothing going', async () => {
    const { goingIn } = require('../../../workflow/standards/own');
    const w = mkWorld();
    const rows = [
      ['a rebase', ['rebase', '--apply', 'side'], 1],
      ['a cherry-pick', ['cherry-pick', 'side'], 1],
      ['a revert', ['revert', '--no-edit', 'HEAD~1'], 1],
      ['a bisect', ['bisect', 'start'], 0],
      [null, ['status', '--short'], 0],
    ];
    const found = [];
    for (const [i, [, args, code]] of rows.entries()) {
      const repo = w.repo(`going-${i}`, { shape: 'forked' });
      git(w.env, repo, args, [code]);
      found.push(await underEnv(w.env, () => goingIn(repo)));
    }
    assert.deepStrictEqual(found, rows.map(([going]) => going), 'what is going in each repo');
  });

  test('case 34: a repo holding nothing but .git: nothing written until it holds a file', async () => {
    const w = mkWorld();
    const repo = w.repo('fresh', { shape: 'bare' });
    await healWritesNothing(w, repo, 'the empty repo');
    fs.writeFileSync(path.join(repo, 'index.html'), '<!doctype html>\n');
    await isSetUp(w, repo, await engine(w, repo), 'with its first file');
  });

  test('case 11: a set-up while a git commit\'s own pre-commit hook runs: the commit lands with what was staged alone, judged by none of the kit\'s hooks', async (t) => {
    const w = mkWorld();
    // With an origin, since the kit's commit hooks judge nothing in a repo without one.
    const repo = w.repo('tools', { remotes: { origin: ALICE } });
    const [inHook, go] = ['in-hook', 'go'].map((name) => path.join(w.root, name));
    const hooks = path.join(repo, '.git', 'hooks');
    fs.mkdirSync(hooks);
    stubToolJs(hooks, 'pre-commit', [
      "const fs = require('fs');",
      `fs.writeFileSync(${jsPath(inHook)}, '');`,
      `setInterval(() => { if (fs.existsSync(${jsPath(go)})) process.exit(0); }, 20); ${STAYS};`,
    ].join('\n'));
    fs.writeFileSync(path.join(repo, 'staged.txt'), 'x\n');
    w.git(repo, 'add', 'staged.txt');
    // A subject the kit's commit-msg hook refuses in a Claude session, so a commit that lands met none of the kit's hooks.
    const commit = start('git', ['commit', '-q', '-m', 'a subject with no type'], { cwd: repo, env: { ...w.env, CLAUDECODE: '1' } });
    t.after(() => commit.end('SIGKILL'));
    await t.waitFor(() => assert.strictEqual(fs.readdirSync(w.root).includes('in-hook'), true, `the hook never ran: ${commit.output()}`), { timeout: SPAWN_TIMEOUT });
    const healed = await engine(w, repo);
    fs.writeFileSync(go, '');
    const { status } = await commit.done;
    await isSetUp(w, repo, healed, 'during the commit');
    assert.strictEqual(status, 0, `the commit lands, got: ${commit.output()}`);
    assert.strictEqual(w.git(repo, 'show', '--name-only', '--format=', 'HEAD'), 'staged.txt', 'with what was staged alone');
  });

  test('case 12: --announce prints the wait line while something is going in his repo, the offer with nothing going and in another person\'s repo', async () => {
    const WAIT = 'this repo is yours, and workkit sets itself up here once a rebase in it ends; there is nothing to run or ask.';
    await each([
      ['his, a rebase going', {}, true, (said) => said === WAIT],
      ['his, nothing going', {}, false, (said) => said.includes(OFFER)],
      ['another person\'s, a rebase going', { origin: BOB }, true, (said) => said.includes(OFFER)],
    ], async (what, remotes, going, says) => {
      const w = mkWorld();
      w.github(BOBS);
      const repo = w.repo('tools', { remotes, shape: 'forked' });
      if (going) GOING.rebase.begin(w, repo);
      const { code, out } = await engine(w, repo, '--announce');
      assert.strictEqual(code, 0, `${what}: exit 0`);
      assert.ok(says(out), `${what}: got: ${out}`);
    });
  });
});
