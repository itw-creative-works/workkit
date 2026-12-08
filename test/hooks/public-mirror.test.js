// Tests for workflow:public-mirror: after a Bash call whose gh journal lines add
// a status: label in a paired repo, the public issue takes that label. Each case
// runs the hook's entry on the post-Bash chain (hooks/mods/guards.js) over those
// lines with a real io, so the mirror it starts meets the fake GitHub of
// test/scripts/public/helpers.js.

const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_DEADLINE, waitTimedOut,
} = require('../lib/harness');
const { mods, ghEntry } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');
const { mkPublicWorld, publicLine, PUBLIC, PRIVATE } = require('../scripts/public/helpers');

const HOOK = 'workflow:public-mirror';

/** The journal line of a gh issue edit of #12 in the private repo, adding and removing those labels. */
const edit = (world, add, remove = []) => ghEntry({
  repo: PRIVATE, numbers: [12], add, remove, cwd: world.repo,
});

/** The post-Bash chain's public-mirror entry over a Bash call in the repo that journaled `lines`. */
const posted = async (world, lines) => {
  const { POST_BASH_GUARDS, runChain } = mods('guards');
  const entry = POST_BASH_GUARDS.filter((g) => g.hook === HOOK);
  assert.strictEqual(entry.length, 1, `${HOOK} is on the post-Bash chain once`);
  const chain = await runChain(ioIn(world.env), world.env, entry, { lines, cwd: world.repo });
  assert.ok(!chain.error && !chain.deny, `the hook neither crashed nor denied, got: ${chain.error || chain.deny}`);
  return chain;
};

// The private issue is already at status:qa, its public one still at status:building.
const linkedWorld = (opts = {}) => mkPublicWorld({
  ...opts,
  issues: {
    private: [{
      number: 12, title: 'Split the lists', body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:qa', 'type:bug', 'priority:high'],
    }],
    public: [{ number: 44, title: 'jsDelivr serves nothing over 20 MB', labels: ['status:building'] }],
  },
});
const publicLabels = (world) => world.gh.issue(PUBLIC, 44).labels;
// A negative case waits this long for a mirror that must not come.
const QUIET_MS = 1500;

describe('workflow:public-mirror', () => {
  test('case 2: a journal line adding status:qa to #12 in a paired repo runs the mirror for #12', async (t) => {
    const world = linkedWorld();
    await posted(world, [edit(world, ['status:qa'])]);
    await t.waitFor(() => assert.deepStrictEqual(publicLabels(world), ['status:qa'], 'the public issue took status:qa'), { timeout: SPAWN_DEADLINE });
  });

  test('case 2: a journal line adding no status: label runs nothing', async (t) => {
    const world = linkedWorld();
    await posted(world, [edit(world, ['priority:high'])]);
    await assert.rejects(t.waitFor(() => assert.notDeepStrictEqual(publicLabels(world), ['status:building']), { interval: 1, timeout: QUIET_MS }), waitTimedOut, `the public issue kept status:building, got: ${publicLabels(world)}`);
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing was written');
  });

  test('a line adding no status: label returns before the hook reads anything', async () => {
    const { publicMirrorGuard } = mods('public-mirror');
    const touched = [];
    const record = (what) => async (arg) => {
      touched.push(`${what} ${arg}`);
      return null;
    };
    const verdict = await publicMirrorGuard({
      lines: [ghEntry({ numbers: [12], add: ['priority:high'], remove: ['status:inbox'], cwd: '/nowhere' })],
      cwd: '/nowhere',
      env: {},
      read: record('read'),
      top: record('top'),
      run: record('run'),
    });
    assert.strictEqual(verdict, null, 'no notice');
    assert.deepStrictEqual(touched, [], 'no read, git root or program run');
  });
});

describe('workflow:public-mirror: a repo with no public key', () => {
  test('a repo with no public key: the hook does nothing', async (t) => {
    const world = linkedWorld({ paired: false });
    await posted(world, [edit(world, ['status:qa'])]);
    await assert.rejects(t.waitFor(() => assert.notDeepStrictEqual(publicLabels(world), ['status:building']), { interval: 1, timeout: QUIET_MS }), waitTimedOut, `the public issue kept status:building, got: ${publicLabels(world)}`);
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing was written');
  });
});
