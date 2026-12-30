// Tests for workflow:standards joined to the real engine in a repo of the owner's: the hook's
// own functions (hooks/mods/standards.js) called as a chat's first message and an after-call event call
// them, each program they ask for started for real, on the machine of ./own-world.js.
// The hook's wiring alone, its heal a stand-in, is test/mods/; the engine alone is ./own-repos.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, SPAWN_TIMEOUT } = require('../../lib/harness');
const { mods, runResult, textOf } = require('../../lib/mods-inputs');
const { ioIn } = require('../../../workflow/lib/io');
const {
  OFFER, THEIRS, ALICE, BOB, BOBS, git, mkWorld, commitYes, stateOf, each,
} = require('./own-world');

// The two steps a chat's first message runs for the machine and no repo: its upkeep and its cleanup.
const MACHINE_STEP = /[\\/](workkit|leftovers)\.js$/;

/** One chat in <w>: `start(folder)` a chat's first message there, `after(folder)` a call that ended there. */
const chatIn = (w) => {
  const { autoSetup, standardsGather, afterCallStandards } = mods('standards');
  const real = ioIn(w.env);
  const io = {
    ...real,
    // Each run under the shared bound: one the engine lets hang is cut there and answers nothing.
    run: (argv, init) => (MACHINE_STEP.test(argv[1] ?? '') ? Promise.resolve(runResult()) : real.run(argv, { ...init, timeoutMs: SPAWN_TIMEOUT })),
    sha1: mods('markers').sha1Hex,
    // The owner's line, the debug log and the hooks log, which these cases read none of.
    log: () => {},
    debug: () => {},
    fired: () => {},
  };
  return {
    start: async (folder) => {
      const setUp = await autoSetup(io, w.env, await io.top(folder));
      return standardsGather(io, w.env, { cwd: folder, source: 'startup', session_id: 'sess-1' }, setUp, (name, run) => run());
    },
    after: async (folder) => afterCallStandards(io, w.env, await io.top(folder)),
  };
};

/** <repo> given the origin <url>, as `gh repo create --push` leaves it. */
const addOrigin = (w, repo, url) => {
  w.git(repo, 'remote', 'add', 'origin', url);
  w.git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
};

/** Every daily mark in <w> dated back, as it stands on a later day. */
const nextDay = (w) => {
  const marks = path.join(w.root, 'marks');
  for (const name of fs.readdirSync(marks)) {
    const file = path.join(marks, name);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^\d{4}-\d{2}-\d{2}/, '2000-01-01'));
  }
};

describe('workflow:standards over the real engine', () => {
  test('case 37: a chat\'s first message in a repo of his, its origin his at GitHub: the repo ends enabled', async () => {
    const w = mkWorld();
    const repo = w.repo('tools', { remotes: { origin: ALICE } });
    await chatIn(w).start(repo);
    assert.strictEqual(await stateOf(w, repo), 'enabled', '--state answers enabled');
  });

  test('cases 34 and 37: a git init inside a session leaves an empty repo as it is, and the call that puts a file there sets it up', async () => {
    const w = mkWorld();
    const chat = chatIn(w);
    const folder = path.join(w.root, 'repos', 'fresh');
    fs.mkdirSync(folder);
    w.git(folder, 'init', '-q');
    await chat.after(folder);
    assert.strictEqual(await stateOf(w, folder), 'undecided', 'nothing but .git: not yet');
    fs.writeFileSync(path.join(folder, 'index.html'), '<!doctype html>\n');
    await chat.after(folder);
    assert.strictEqual(await stateOf(w, folder), 'enabled', 'with a file: --state answers enabled');
  });

  test('case 5: a chat\'s first message in another person\'s repo that says yes on its default branch, checked out with its file: healed as ever', async () => {
    const w = mkWorld({ unlabeled: true });
    w.github({ 'bob/tools': { ...THEIRS, file: true } });
    const repo = w.repo('tools', { shape: 'forked', remotes: { origin: BOB } });
    commitYes(w, repo);
    await chatIn(w).start(repo);
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'the repo is healed');
    assert.deepStrictEqual(w.written(), ['bob/tools'], 'its GitHub too, since its default branch says yes');
  });

  test('case 31: a repo set up with no remote that gets an origin: GitHub is written to where he is an admin, and never where he is none, that day or the next', async () => {
    await each([
      ['his', ALICE, ['alice/tools']],
      ['another person\'s', BOB, []],
    ], async (what, origin, written) => {
      const w = mkWorld({ unlabeled: true });
      w.github(BOBS);
      const repo = w.repo('tools');
      const chat = chatIn(w);
      await chat.after(repo);
      assert.strictEqual(await stateOf(w, repo), 'enabled', `${what}: set up while it had no remote`);
      addOrigin(w, repo, origin);
      await chat.after(repo);
      await chat.start(repo);
      nextDay(w);
      await chat.start(repo);
      assert.deepStrictEqual(w.written(), written, `${what}: the repos written to on GitHub`);
    });
  });

  test('a repo set up with no remote whose new origin GitHub does not answer for: nothing is written, the day stays open, and the next session\'s heal writes it', async () => {
    const w = mkWorld({ unlabeled: true });
    const repo = w.repo('tools');
    const chat = chatIn(w);
    await chat.after(repo);
    addOrigin(w, repo, ALICE);
    w.github({}, { refuses: 'error connecting to api.github.com' });
    await chat.after(repo);
    assert.deepStrictEqual(w.written(), [], 'offline: nothing written');
    w.github();
    await chat.start(repo);
    assert.deepStrictEqual(w.written(), ['alice/tools'], 'back online: the next chat\'s first message writes his repo');
  });

  test('case 12: a chat\'s first message in his repo while a rebase goes there: the wait line when GitHub says it is his, the offer when gh never answers', async () => {
    const WAIT = 'this repo is yours, and workkit sets itself up here once a rebase in it ends; there is nothing to run or ask.';
    await each([
      ['an answer', {}, WAIT],
      ['a gh that hangs', { hangs: true }, OFFER, { WORKKIT_GH_TIMEOUT: '500' }],
    ], async (what, how, line, env = {}) => {
      const w = mkWorld();
      w.github({}, how);
      const repo = w.repo('tools', { shape: 'forked', remotes: { origin: ALICE } });
      git(w.env, repo, ['rebase', 'side'], [1]);
      const said = textOf(await chatIn({ ...w, env: { ...w.env, ...env } }).start(repo));
      assert.ok(said.includes(line), `${what}: got: ${said}`);
    });
  });
});
