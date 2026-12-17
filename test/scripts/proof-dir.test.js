// Tests for workflow/lib/proof-dir.js, the Node home of a proof run's folder: proofDir makes a
// new folder under proof/ in the kit's cache folder, first removing each run folder there last
// changed over a day ago, save one that holds `live` (a --live run's only copy of the live files),
// its links unlinked first. proofBase names proof/ itself; proofHome seeds a run's own home with
// git's user config, and proofEnv hands a command that home. In process, under a scratch HOME set
// before the module loads; the sweep and proofHome under a world's env in a node of their own.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { homeEnv, nodeHomeEnv, samePath } = require('../lib/platform');
const { proofBase, plantRun } = require('../lib/workflow-home');
const { kitUnder } = require('../lib/kit-under');
const { followingRemoval } = require('../lib/link-follow');
const { treeOf } = require('../lib/red-snapshot');

// A scratch HOME, and a machine folder outside it, for this process, set before
// proof-dir.js loads, so no run folder lands in the machine's own cache.
const HOME = mkTmp('proof-dir-home-');
const USER_DIR = mkTmp('proof-dir-kit-');
Object.assign(process.env, homeEnv(HOME, { WORKKIT_USER_DIR: USER_DIR }));

const kit = require('../../workflow/lib/proof-dir');

describe('proofDir', () => {
  test('two calls each make their own new folder under <HOME>/.cache/workkit/proof, which proofBase names; none under WORKKIT_USER_DIR', async () => {
    const base = proofBase(HOME);
    assert.strictEqual(samePath(await kit.proofBase(), base, process.platform), true, `proofBase names ${base}`);
    const [a, b] = [await kit.proofDir(), await kit.proofDir()];
    for (const made of [a, b]) {
      assert.strictEqual(samePath(path.dirname(made), base, process.platform), true, `${made} sits directly under ${base}`);
      assert.strictEqual(fs.statSync(made).isDirectory(), true, `${made} was made`);
    }
    assert.strictEqual(samePath(a, b, process.platform), false, `two folders: ${a} and ${b}`);
    assert.deepStrictEqual(fs.readdirSync(USER_DIR), [], 'nothing made in the WORKKIT_USER_DIR folder');
  });

  test('a run folder changed over a day ago is removed first; one changed within the day and an old one holding live/ stay', async () => {
    plantRun(HOME, 'stale1', 2);
    plantRun(HOME, 'fresh1', 1 / 24);
    plantRun(HOME, 'kept1', 2, 'live/x');
    const made = await kit.proofDir();
    const base = proofBase(HOME);
    assert.strictEqual(fs.existsSync(path.join(base, 'stale1')), false, 'the stale run folder is gone');
    assert.strictEqual(fs.readFileSync(path.join(base, 'fresh1', 'copy', 'left.js'), 'utf8'), '', 'the fresh run folder is whole');
    assert.strictEqual(fs.readFileSync(path.join(base, 'kept1', 'live', 'x'), 'utf8'), '', 'the old folder holding live/ is whole');
    assert.strictEqual(samePath(path.dirname(made), base, process.platform), true, `the new folder ${made} sits under ${base}`);
  });

  test('an old run folder whose copy links to a folder outside it, swept under a removal that follows links: every file of that folder kept, the run folder gone', () => {
    plantRun(HOME, 'linked1', 2);
    const run = path.join(proofBase(HOME), 'linked1');
    const outside = mkTmp('proof-dir-outside-');
    fs.mkdirSync(path.join(outside, 'sub'));
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    fs.writeFileSync(path.join(outside, 'sub', 'b.txt'), 'b\n');
    fs.symlinkSync(outside, path.join(run, 'copy', 'node_modules'), 'junction');
    kitUnder({ ...process.env, ...followingRemoval() }, 'proof-dir.js', 'proofDir', [[]]);
    assert.deepStrictEqual(treeOf(outside), { 'a.txt': 'file a\n', sub: 'dir', [path.join('sub', 'b.txt')]: 'file b\n' }, 'every file in the outside folder is still there');
    assert.strictEqual(fs.existsSync(run), false, 'the old run folder is gone');
  });
});

describe('proofHome', () => {
  test('a caller with XDG_CONFIG_HOME set: <dir>/home holds the caller\'s .gitconfig and no .config/git', () => {
    const caller = mkTmp('proof-dir-caller-');
    fs.writeFileSync(path.join(caller, '.gitconfig'), '[user]\n\temail = owner@example.com\n');
    fs.mkdirSync(path.join(caller, '.config', 'git'), { recursive: true });
    fs.writeFileSync(path.join(caller, '.config', 'git', 'ignore'), 'held.txt\n');
    const run = mkTmp('proof-dir-run-');
    const env = { ...process.env, ...nodeHomeEnv(caller), XDG_CONFIG_HOME: mkTmp('proof-dir-xdg-') };
    const [home] = kitUnder(env, 'proof-dir.js', 'proofHome', [[run]]);
    assert.strictEqual(samePath(home || '', path.join(run, 'home'), process.platform), true, `the home is <dir>/home, got: ${home}`);
    assert.deepStrictEqual(fs.readdirSync(home), ['.gitconfig'], 'the .gitconfig alone, no .config');
    assert.strictEqual(fs.readFileSync(path.join(home, '.gitconfig'), 'utf8'), '[user]\n\temail = owner@example.com\n', 'the caller\'s .gitconfig');
  });

  test('a caller home with no .gitconfig and no .config/git: <dir>/home is made holding an empty .gitconfig alone, never a refusal', () => {
    const run = mkTmp('proof-dir-run-');
    const [home] = kitUnder({ ...process.env, ...nodeHomeEnv(mkTmp('proof-dir-caller-')) }, 'proof-dir.js', 'proofHome', [[run]]);
    assert.strictEqual(samePath(home || '', path.join(run, 'home'), process.platform), true, `the home is <dir>/home, got: ${home}`);
    assert.deepStrictEqual(fs.readdirSync(home), ['.gitconfig'], 'the .gitconfig alone');
    assert.strictEqual(fs.readFileSync(path.join(home, '.gitconfig'), 'utf8'), '', 'an empty .gitconfig');
  });
});

describe('proofEnv', () => {
  test('HOME and USERPROFILE are the home, WORKKIT_USER_DIR and WORKKIT_CLAUDE_HOME absent, PATH unchanged, the env handed in untouched', () => {
    const home = path.join(HOME, 'run', 'home');
    const env = {
      HOME: path.join(HOME, 'caller'),
      USERPROFILE: path.join(HOME, 'caller'),
      WORKKIT_USER_DIR: path.join(HOME, 'caller', '.workkit'),
      WORKKIT_CLAUDE_HOME: path.join(HOME, 'caller', '.claude'),
      PATH: process.env.PATH,
    };
    const before = { ...env };
    assert.deepStrictEqual(kit.proofEnv(env, home), { HOME: home, USERPROFILE: home, PATH: process.env.PATH }, 'the command\'s env');
    assert.deepStrictEqual(env, before, 'the env handed in is untouched');
  });
});
