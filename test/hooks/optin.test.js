// Tests for the opt-in gate's logic: folderOpted(io, dir) in hooks/mods/guards.js, whether the repo holding a
// call's real folder opted in, and rosterOf, enabledRoots, repoNames and rosterPath in hooks/mods/optin.js, the one roster
// read, its enabled folders, the names they are granted by, and its lookup. The folder is the call's
// own ($.session.cwd() before a Bash call, the event's cwd after it), never one read off the command's text: the
// wiring cases, the hooks-log and HOOK_DISABLE ones included, are test/mods/guards-tree-guard.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { OPT_IN_SHAPES } = require('../lib/git-repo');

// Each repo's .workkit/settings.json as text, the form the gate reads.
const SETTINGS = {
  enabled: OPT_IN_SHAPES.current,
  declined: '{ "version": 1, "enabled": false }\n',
  unanswered: '{ "version": 1 }\n',
};

// An io over one repo at /w/r whose settings are `settings` (null for no file); /w/nowhere is in no repo.
const ioWith = (settings) => ({
  top: async (dir) => (dir === '/w/r' || dir.startsWith('/w/r/') ? '/w/r' : null),
  read: async (p) => (p === '/w/r/.workkit/settings.json' ? settings : null),
  exists: async () => false,
  run: async () => null,
  stat: async () => null,
  now: () => 0,
  pluginRoot: '/kit',
});

const opted = async (settings, dir = '/w/r') => Boolean(await mods('guards').folderOpted(ioWith(settings), dir));

describe('optin: the repo holding the folder', () => {
  test('enabled runs the hooks, from the root and from a folder under it', async () => {
    assert.strictEqual(await opted(SETTINGS.enabled), true, 'the root');
    assert.strictEqual(await opted(SETTINGS.enabled, '/w/r/packages/core'), true, 'a folder under it');
  });

  test('no settings file, "enabled": false and a file with no enabled key each stand the hooks down', async () => {
    for (const [answer, settings] of [['none', null], ['declined', SETTINGS.declined], ['no enabled key', SETTINGS.unanswered]]) {
      assert.strictEqual(await opted(settings), false, `a repo answering ${answer}`);
    }
  });

  test('outside any git repo: the gate says no', async () => {
    assert.strictEqual(await opted(SETTINGS.enabled, '/w/nowhere'), false, 'no repo');
  });
});

describe('optin.js: rosterOf, the one roster read', () => {
  test('rosterOf parses the machine folder\'s .repos.json, WORKFLOW_HOME moving it, null when absent or broken', async () => {
    const { rosterOf } = mods('optin');
    const roster = { repos: { '/w/o/repo': 'enabled' } };
    const files = { '/w/home/.workkit/.repos.json': JSON.stringify(roster), '/w/moved/.repos.json': '{ "repos": ' };
    const read = async (p) => files[p] ?? null;
    assert.deepStrictEqual(await rosterOf({ HOME: '/w/home' }, read), roster, 'the roster under HOME');
    assert.strictEqual(await rosterOf({ HOME: '/w/home', WORKFLOW_HOME: '/w/moved' }, read), null, 'WORKFLOW_HOME moves it, and a broken file is null');
    assert.strictEqual(await rosterOf({ HOME: '/w/empty' }, read), null, 'no roster is null');
  });
});

describe('optin.js: enabledRoots, the roster\'s enabled folders', () => {
  test('the enabled entries\' folders in roster order, a declined one left out; an empty roster has none', () => {
    const { enabledRoots } = mods('optin');
    const roster = { version: 1, repos: { '/w/one': 'enabled', '/w/declined': 'declined', '/w/two': 'enabled' } };
    assert.deepStrictEqual(enabledRoots(roster), ['/w/one', '/w/two'], 'two enabled around a declined one');
    assert.deepStrictEqual(enabledRoots({ version: 1, repos: {} }), [], 'an empty roster');
  });
});

describe('optin.js: repoNames, the names the owner may grant a repo by', () => {
  test('each enabled roster folder\'s name lowered, a leading dot dropped, a declined one left out, and the home repo by its slug\'s last segment', async () => {
    const files = {
      '/w/home/.workkit/.repos.json': JSON.stringify({ version: 1, repos: { '/w/o/.Dotfiles': 'enabled', '/w/o/gone': 'declined', '/w/o/Omega': 'enabled' } }),
      '/w/home/.workkit/settings.json': JSON.stringify({ site: { repo: 'me/workkit' } }),
    };
    const names = await mods('optin').repoNames({ HOME: '/w/home' }, async (p) => files[p] ?? null);
    const byName = [...names].sort((a, b) => a.name.localeCompare(b.name));
    assert.deepStrictEqual(byName, [
      { name: 'dotfiles', dir: '/w/o/.Dotfiles' },
      { name: 'omega', dir: '/w/o/Omega' },
      { name: 'workkit', slug: 'me/workkit' },
    ], 'the roster\'s names and the home repo\'s');
  });
});

describe('optin.js: rosterPath, the rostered folder of a slug', () => {
  // One enabled and one declined folder, each with its origin's slug.
  const ROSTER = { version: 1, repos: { '/w/mine': 'enabled', '/w/theirs': 'declined' } };
  const ORIGINS = { '/w/mine': 'Owner/Mine', '/w/theirs': 'owner/theirs' };
  const slugOf = async (dir) => ORIGINS[dir] ?? '';

  test('an enabled entry whose origin is the slug answers its folder, in any letter case', async () => {
    const { rosterPath } = mods('optin');
    assert.strictEqual(await rosterPath('Owner/Mine', ROSTER, slugOf), '/w/mine', 'as the origin spells it');
    assert.strictEqual(await rosterPath('owner/MINE', ROSTER, slugOf), '/w/mine', 'another letter case');
  });

  test('a declined entry, a slug no entry carries and no roster at all answer null', async () => {
    const { rosterPath } = mods('optin');
    assert.strictEqual(await rosterPath('owner/theirs', ROSTER, slugOf), null, 'a declined repo has not opted in');
    assert.strictEqual(await rosterPath('owner/absent', ROSTER, slugOf), null, 'not on the roster');
    assert.strictEqual(await rosterPath('Owner/Mine', null, slugOf), null, 'no roster');
  });

  test('with several folders answering the slug, the first enabled one in the roster wins, a declined one before it passed over', async () => {
    const { rosterPath } = mods('optin');
    // Each folder names acme/public, as the bot's public-repo read answers for a pairing.
    const roster = { version: 1, repos: { '/w/declined': 'declined', '/w/one': 'enabled', '/w/two': 'enabled' } };
    assert.strictEqual(await rosterPath('Acme/Public', roster, async () => 'acme/public'), '/w/one', 'the first enabled folder');
  });
});
