// Tests for workflow/lib/proof-dir.js, the Node home of a proof run's folder: proofDir makes a
// new folder under proof/ in the kit's cache folder, first removing each run folder there last
// changed over a day ago, save one that holds `live` (a --live run's only copy of the live files),
// its links unlinked first. proofBase names proof/ itself. In process, under a scratch HOME set
// before the module loads; the sweep under a removal that follows links in a node of its own.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { homeEnv, samePath } = require('../lib/platform');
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
