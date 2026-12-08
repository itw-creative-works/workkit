// Tests for inReach of workflow/lib/reach.js, the reach of the `workkit issue`
// verbs and safety:reach-guard, called in this process under a scratch machine folder: the caller's own
// repo, an enabled roster repo still opted in by its own settings file, and
// the home repo are in reach; anything else is not, and a roster that does not
// parse leaves only the first and the last.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('../lib/harness');
const { mkOriginRepo } = require('../lib/git-repo');
const { mkRosterHome } = require('../lib/roster');
const { underEnv } = require('../lib/under-env');

const { inReach } = require('../../workflow/lib/reach.js');

// `app` (origin acme/app) with its opt-in on disk, and `here` (origin acme/here), the caller.
const seed = seeded((dir) => {
  for (const [name, slug] of [['app', 'acme/app'], ['here', 'acme/here']]) {
    const repo = path.join(dir, name);
    fs.mkdirSync(repo, { recursive: true });
    mkOriginRepo(repo, `https://github.com/${slug}.git`);
  }
  fs.mkdirSync(path.join(dir, 'app', '.workkit'));
  fs.writeFileSync(path.join(dir, 'app', '.workkit', 'settings.json'), '{\n  "enabled": true\n}\n');
});

/**
 * A copied world whose machine folder's roster lists `app` as `state` (none:
 * an empty roster; `roster` a string: the roster file's text), and whose
 * settings name `site` as the home repo when given.
 * `reach(slug)` is inReach(slug, here) under that machine folder.
 */
const mkWorld = ({ state = null, roster = null, site = null } = {}) => {
  const dir = mkTmp('lib-reach-');
  seed(dir);
  const app = fs.realpathSync(path.join(dir, 'app'));
  const here = fs.realpathSync(path.join(dir, 'here'));
  const home = mkRosterHome(state ? [[app, state]] : []);
  const machine = path.join(home, '.workkit');
  if (roster !== null) fs.writeFileSync(path.join(machine, '.repos.json'), roster);
  if (site) fs.writeFileSync(path.join(machine, 'settings.json'), `${JSON.stringify({ site: { repo: site } }, null, 2)}\n`);
  const reach = (slug) => underEnv({ WORKFLOW_HOME: machine, HOME: home, USERPROFILE: home }, () => inReach(slug, here));
  return { app, here, reach };
};

describe('lib/reach.js: inReach', () => {
  test('case 1: an enabled roster repo whose settings file opts it in is in reach, any letter case', async () => {
    const world = mkWorld({ state: 'enabled' });
    assert.strictEqual(await world.reach('acme/app'), true, 'acme/app');
    assert.strictEqual(await world.reach('ACME/App'), true, 'ACME/App');
  });

  test('case 2: the same entry whose settings say enabled false, or are gone, is out of reach', async () => {
    const world = mkWorld({ state: 'enabled' });
    const settings = path.join(world.app, '.workkit', 'settings.json');
    fs.writeFileSync(settings, '{\n  "enabled": false\n}\n');
    assert.strictEqual(await world.reach('acme/app'), false, 'settings saying enabled false');
    fs.rmSync(settings);
    assert.strictEqual(await world.reach('acme/app'), false, 'settings gone');
  });

  test('case 3: a roster entry recorded declined is out of reach', async () => {
    const world = mkWorld({ state: 'declined' });
    assert.strictEqual(await world.reach('acme/app'), false);
  });

  test('case 4: the home repo the machine settings name is in reach with no roster entry for it', async () => {
    const world = mkWorld({ site: 'me/workkit' });
    assert.strictEqual(await world.reach('me/workkit'), true);
  });

  test('case 5: with an empty roster the caller\'s own repo is in reach', async () => {
    const world = mkWorld();
    assert.strictEqual(await world.reach('acme/here'), true);
  });

  test('case 6: with a roster that does not parse, another repo is null and the caller\'s own repo still in reach', async () => {
    const world = mkWorld({ state: 'enabled', roster: '{ "version": 1, "repos": ' });
    assert.strictEqual(await world.reach('acme/app'), null, 'a repo that is neither the caller\'s nor the home repo');
    assert.strictEqual(await world.reach('acme/here'), true, 'the caller\'s own repo');
  });
});
