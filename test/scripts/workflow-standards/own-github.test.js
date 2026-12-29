// Tests for the GitHub steps (labels, the CI caller, branch protection) of a heal no person asked
// for (WORKKIT_AUTO_HEAL=1) in an opted-in repo: they run only for a repo he administers or one whose
// default branch says yes, the repo gh itself picks in that folder; a repo not on GitHub at all ends its
// day quietly, and a GitHub that gives no answer leaves it unfinished. The machine and its stand-in gh are ./own-world.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { NODE_DIR, joinPath } = require('../../lib/platform');
const { pathWithout } = require('./helpers');
const {
  HIS, THEIRS, ALICE, BOB, BOBS, mkWorld, commitYes, autoHeal, each,
} = require('./own-world');

/** An opted-in repo in <w>, its yes committed, its remotes and git config as given. */
const optedIn = (w, remotes, config = {}) => {
  const repo = w.repo('tools', { shape: 'forked', remotes });
  commitYes(w, repo);
  for (const [key, value] of Object.entries(config)) w.git(repo, 'config', key, value);
  return repo;
};

const holds = (repo, ...file) => fs.existsSync(path.join(repo, ...file));

/** Each row's repo healed: a clean exit, and exactly <written> written to on GitHub, the CI caller made with it. */
const reaches = (rows) => each(rows, async (what, { remotes, config, knows, pushed = false, machine = null, env }, written) => {
  const w = mkWorld({ unlabeled: true });
  w.github(knows);
  if (machine !== null) fs.writeFileSync(path.join(w.user, 'settings.json'), machine);
  const repo = optedIn(w, remotes, config);
  // A branch of the origin that holds the yes, as a push of one leaves it here.
  if (pushed) w.git(repo, 'update-ref', 'refs/remotes/origin/feature', 'HEAD');
  const { code, said } = await autoHeal(w, repo, env);
  assert.deepStrictEqual(
    { code, written: w.written(), caller: holds(repo, '.github', 'workflows', 'workkit-checks.yml') },
    { code: 0, written, caller: written.length > 0 },
    `${what}: the exit, the repos written to and the CI caller, got: ${said}`,
  );
});

describe('standards.js: a heal no person asked for writes on GitHub only where he may', () => {
  test('his repo, and a team repo whose default branch says yes, is written; one that says no, is archived or is not shown him is left alone', async () => {
    await reaches([
      ['his repo', { remotes: { origin: ALICE } }, ['alice/tools']],
      ['a team repo, its default branch saying yes', { remotes: { origin: BOB }, knows: { 'bob/tools': { ...THEIRS, file: true } } }, ['bob/tools']],
      ['a team repo, its default branch saying no', { remotes: { origin: BOB }, knows: { 'bob/tools': { ...THEIRS, file: '{ "enabled": false }\n' } }, pushed: true }, []],
      ['a repo GitHub does not show him', { remotes: { origin: BOB }, knows: { 'bob/tools': null } }, []],
      ['his repo, pushed and then archived', { remotes: { origin: ALICE }, knows: { 'alice/tools': { ...HIS, archived: true } }, pushed: true }, []],
    ]);
  });

  test('the repo gh picks in the folder is the one asked about, whichever remote or name leads to it', async () => {
    await reaches([
      ['a fork whose gh default is his own copy', { remotes: { origin: ALICE, upstream: BOB }, config: { 'remote.origin.gh-resolved': 'base' }, knows: BOBS }, ['alice/tools']],
      ['another\'s upstream added to his pushed repo', { remotes: { origin: ALICE, upstream: BOB }, knows: BOBS, pushed: true }, []],
      ['a gh default naming another\'s repo', { remotes: { origin: ALICE }, config: { 'remote.origin.gh-resolved': 'bob/tools' }, knows: BOBS }, []],
      ['GH_REPO naming another\'s repo', { remotes: { origin: ALICE }, knows: BOBS, env: { GH_REPO: 'bob/tools' } }, []],
      ['an ssh alias of his, which ssh alone resolves', { remotes: { origin: 'git@github-work:alice/tools.git' } }, ['alice/tools']],
      ['his GitHub copy beside an origin on another host', { remotes: { origin: 'https://gitlab.com/alice/tools.git', github: ALICE } }, ['alice/tools']],
      ['GH_REPO naming his repo in a clone of a folder on the disk', { remotes: { origin: '/srv/alice/tools.git' }, env: { GH_REPO: 'alice/tools' } }, ['alice/tools']],
    ]);
  });

  test('an origin on another host, or at a path on the disk: the local steps run, nothing is warned about, and the day is done, signed out or offline too where the address alone tells', async () => {
    const OFFLINE = { refuses: 'error connecting to api.github.com' };
    await each([
      ['another host', 'https://gitlab.com/alice/tools.git'],
      ['another host, signed out', 'https://gitlab.com/alice/tools.git', OFFLINE, false],
      ['a path on the disk, signed out', '/srv/alice/tools.git', OFFLINE, false],
      ['another host over ssh, which gh tells', 'git@gitlab.com:alice/tools.git'],
    ], async (what, origin, how = {}, authed = true) => {
      const w = mkWorld({ unlabeled: true, authed });
      w.github({}, how);
      const repo = optedIn(w, { origin });
      const { code, said } = await autoHeal(w, repo);
      assert.deepStrictEqual(
        { code, written: w.written(), forms: holds(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md') },
        { code: 0, written: [], forms: true },
        `${what}: the exit, the repos written to and the issue forms, got: ${said}`,
      );
      assert.doesNotMatch(said, /⚠/, `${what}: no warning, got: ${said}`);
    });
  });

  test('another\'s repo is left alone with his feature branch pushed there, with the switch off and with the machine\'s file cut off', async () => {
    await reaches([
      ['his feature branch with the yes pushed there', { remotes: { origin: BOB }, knows: BOBS, pushed: true }, []],
      ['the switch off', { remotes: { origin: BOB }, knows: BOBS, machine: '{}\n' }, []],
      ['the machine\'s file cut off', { remotes: { origin: BOB }, knows: BOBS, machine: '{ "autoEnable": ' }, []],
    ]);
  });

  test('a GitHub that gives no answer: nothing is written there, the local steps still run, and the heal warns and exits 1, but for a machine with no gh, which ends its day', async () => {
    await each([
      ['a refused read', { how: { refuses: 'error connecting to api.github.com' } }],
      ['an answer on a failed exit', { how: { exits: 1 } }],
      ['an answer that is no JSON', { how: { says: '<html>502 Bad Gateway</html>\n' } }],
      ['a read that never ends', { how: { hangs: true }, env: { WORKKIT_GH_TIMEOUT: '500' }, says: /no answer within 500 ms/ }],
      ['signed out', { authed: false, how: { refuses: 'To get started with GitHub CLI, please run:  gh auth login' } }],
      ['no gh', { how: {}, env: { PATH: joinPath(pathWithout('gh'), NODE_DIR) }, exits: 0 }],
    ], async (what, { how, env, authed = true, exits = 1, says = '' }) => {
      const w = mkWorld({ unlabeled: true, authed });
      w.github({}, how);
      const repo = optedIn(w, { origin: ALICE });
      const { code, said } = await autoHeal(w, repo, env);
      assert.deepStrictEqual(
        { code, written: w.written(), forms: holds(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md') },
        { code: exits, written: [], forms: true },
        `${what}: the exit, the repos written to and the issue forms, got: ${said}`,
      );
      assert.match(said, /^\s*⚠ .*(gh|GitHub|api\.github\.com)/m, `${what}: a warning says why, got: ${said}`);
      assert.match(said, new RegExp(says), `${what}: the reason, got: ${said}`);
    });
  });
});
