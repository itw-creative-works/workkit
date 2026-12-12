// Tests for treeId of workflow/lib/tree-hash.js and the exports of
// workflow/lib/records.js, where tree-hash.test.js and records.test.js leave
// off: a package's own id as edits land in a workspaces repo, the edits that do
// and do not move an id, the package record's path, its refusal of an empty
// tree, and the reads of both records.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, before, mkTmp, run,
} = require('../lib/harness');
const { plantRecord } = require('../lib/suite-record');
const { mkRepo } = require('../lib/script-shell');
const { kitUnder } = require('../lib/kit-under');
const { scratchWorkflowHome } = require('../lib/workflow-home');
const { mods } = require('../lib/mods-inputs');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { treeId } = require('../../workflow/lib/tree-hash');

// Two tree ids a record can hold, neither a real tree.
const ID = '1111111111111111111111111111111111111111';
const OTHER_ID = '2222222222222222222222222222222222222222';

const sha1 = (text) => crypto.createHash('sha1').update(text).digest('hex');

// A committed workspaces repo: packages a, b and c under packages/, c depending on a.
const WORKSPACES = {
  'packages/a/package.json': { name: 'a', version: '1.0.0' },
  'packages/a/index.js': 'module.exports = 1;\n',
  'packages/b/package.json': { name: 'b', version: '1.0.0' },
  'packages/b/index.js': 'module.exports = 2;\n',
  'packages/c/package.json': { name: 'c', version: '1.0.0', dependencies: { a: '1.0.0' } },
  'packages/c/index.js': 'module.exports = 3;\n',
};
const mkWorkspaces = (extra = {}) => mkRepo({ private: true, workspaces: ['packages/*'] }, { ...WORKSPACES, ...extra });

// A repo's settings carrying an extra key, tracked; a case edits it to OPT_IN_SHAPES.current.
const EXTRA_KEY = { '.workkit/settings.json': OPT_IN_SHAPES.extraKey };

// The id of <pkg> (the whole tree with none), always a tree id.
const idOf = (dir, pkg) => {
  const id = treeId(dir, pkg);
  assert.match(id, /^[0-9a-f]{40,64}$/, `a tree id for ${pkg || 'the whole tree'}, got: ${id}`);
  return id;
};

describe('the records', () => {
  describe('a package\'s own id in a workspaces repo', () => {
    const ids = (dir) => ({ a: idOf(dir, 'packages/a'), b: idOf(dir, 'packages/b'), c: idOf(dir, 'packages/c'), all: idOf(dir) });

    test('treeId <root> <pkg>: an edit changes the ids of the packages that can see it, and leaves the rest', () => {
      const dir = mkWorkspaces();
      const start = ids(dir);
      fs.writeFileSync(path.join(dir, 'packages', 'b', 'index.js'), 'module.exports = 20;\n');
      const bEdited = ids(dir);
      assert.strictEqual(bEdited.a, start.a, "an edit in packages/b leaves a's id");
      assert.notStrictEqual(bEdited.b, start.b, "and changes b's");
      assert.notStrictEqual(bEdited.all, start.all, "and the whole tree's");
      fs.writeFileSync(path.join(dir, 'packages', 'a', 'index.js'), 'module.exports = 10;\n');
      const aEdited = ids(dir);
      assert.notStrictEqual(aEdited.a, bEdited.a, "an edit in packages/a changes a's id");
      assert.notStrictEqual(aEdited.c, bEdited.c, "and c's, which depends on a");
      assert.strictEqual(aEdited.b, bEdited.b, "and leaves b's");
      fs.writeFileSync(path.join(dir, 'package.json'),
        JSON.stringify({ name: 'fixture', private: true, description: 'edited', workspaces: ['packages/*'] }));
      const rootEdited = ids(dir);
      for (const pkg of ['a', 'b', 'c']) assert.notStrictEqual(rootEdited[pkg], aEdited[pkg], `an edit to the root package.json changes ${pkg}'s id`);
      assert.strictEqual(idOf(dir, '.'), rootEdited.all, '`.` is the whole tree');
    });

    test('treeId <root> <pkg> in a repo with no workspaces field: every package is the whole tree', () => {
      const dir = mkRepo({ private: true }, {
        'packages/foo/package.json': { name: 'foo', scripts: { test: 'exit 0' } },
        'packages/bar/index.js': 'module.exports = 1;\n',
      });
      assert.strictEqual(idOf(dir, 'packages/foo'), idOf(dir), "packages/foo's id is the whole tree's");
    });
  });

  describe('a proof id leaves .workkit/ out', () => {
    test('treeId: a settings edit and a suite log written leave the whole and the package id as recorded', () => {
      const dir = mkWorkspaces(EXTRA_KEY);
      const before = { all: idOf(dir), a: idOf(dir, 'packages/a') };
      fs.writeFileSync(path.join(dir, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
      fs.writeFileSync(path.join(dir, '.workkit', 'suite.log'), 'script-shell: exit 0\n');
      assert.strictEqual(idOf(dir), before.all, 'the whole tree keeps the id its record holds');
      assert.strictEqual(idOf(dir, 'packages/a'), before.a, "and so does packages/a's own id");
    });

    test('treeId: an edit to .gitignore, CHANGELOG.md or the checks workflow changes the id, only .workkit/ is left out', () => {
      const dir = mkRepo({ private: true }, {
        ...EXTRA_KEY, '.gitignore': 'node_modules/\n', 'CHANGELOG.md': '# Changelog\n', '.github/workflows/checks.yml': 'name: checks\n',
      });
      let last = idOf(dir);
      for (const rel of ['.gitignore', 'CHANGELOG.md', '.github/workflows/checks.yml']) {
        fs.appendFileSync(path.join(dir, rel), '# edited\n');
        const now = idOf(dir);
        assert.notStrictEqual(now, last, `an edit to ${rel} changes the id`);
        last = now;
      }
    });
  });

  describe('the records read and written', () => {
    // HOME and WORKKIT_USER_DIR are handed over: a record lives under the workflow
    // home's markers folder, never the machine's.
    let HOME;
    before(() => {
      HOME = scratchWorkflowHome('lib-record-home-');
    });

    // A git root and its own workflow home, so no case reads another's record;
    // `ask(name, ...asks)` runs records.js's <name> once per argument list, root first.
    const pkgWorld = () => {
      const dir = mkTmp('lib-pkg-');
      run('git', ['init', '-q'], { cwd: dir });
      const { workflowHome: wh, env: homeEnv } = scratchWorkflowHome('lib-pkg-home-');
      const env = { PATH: process.env.PATH, ...homeEnv };
      const root = run('git', ['rev-parse', '--show-toplevel'], { cwd: dir }).stdout.trim();
      const ask = (name, ...asks) => kitUnder(env, 'records.js', name, asks.map((args) => [root, ...args]));
      return { dir, wh, ask };
    };

    test('suiteHolds: true only when the record holds the tree it is handed', () => {
      const { dir, wh, ask } = pkgWorld();
      assert.strictEqual(ask('suiteHolds', [ID])[0], false, 'no record proves nothing');
      plantRecord(wh, dir, ID);
      assert.deepStrictEqual(ask('suiteHolds', [ID], [OTHER_ID], ['']), [true, false, false], 'the recorded tree is proved, another tree and an empty one (a failed hash) are not');
    });

    test('pkgMarkerPath is the package marker dir plus the sha of the root, never the suite record', async () => {
      const markers = mods('markers');
      const pkg = await markers.pkgMarkerPath('/repos/thing', HOME.env.WORKKIT_USER_DIR);
      assert.strictEqual(pkg, `${HOME.env.WORKKIT_USER_DIR}/markers/claude-package-marker/${sha1('/repos/thing')}`, 'the path');
      assert.notStrictEqual(pkg, await markers.suiteMarkerPath('/repos/thing', HOME.env.WORKKIT_USER_DIR), 'a different file from the suite record');
    });

    test('writePkgRecord: an empty tree is refused and leaves no record', () => {
      const { wh, ask } = pkgWorld();
      assert.strictEqual(ask('writePkgRecord', ['', '.'])[0], false, 'an empty tree (a failed hash) is refused');
      assert.ok(!fs.existsSync(path.join(wh, 'markers', 'claude-package-marker')), 'and leaves no record');
    });

    test('pkgHolds: the first package line and a later one, on the recorded tree only', () => {
      const { ask } = pkgWorld();
      assert.strictEqual(ask('pkgHolds', [ID, '.'])[0], false, 'no record proves nothing');
      assert.deepStrictEqual(ask('writePkgRecord', [ID, '.'], [ID, 'packages/foo']), [true, true], 'the root, then the nested package, written');
      const asks = [[ID, '.'], [ID, 'packages/foo'], [ID, 'packages/bar'], [ID, 'packages/fo'], [OTHER_ID, '.'], ['', '.']];
      assert.deepStrictEqual(ask('pkgHolds', ...asks), [true, true, false, false, false, false], 'the first line and a later one are proved; a package never recorded, a prefix of a recorded folder, another tree and an empty tree are not');
    });

    test('the suite record and the package record never stand in for each other', () => {
      const suiteOnly = pkgWorld();
      plantRecord(suiteOnly.wh, suiteOnly.dir, ID);
      assert.strictEqual(suiteOnly.ask('suiteHolds', [ID])[0], true, 'the planted suite record proves its tree');
      assert.strictEqual(suiteOnly.ask('pkgHolds', [ID, '.'])[0], false, 'a suite record is no package record');
      const pkgOnly = pkgWorld();
      assert.strictEqual(pkgOnly.ask('writePkgRecord', [ID, '.'])[0], true, 'the package record is written');
      assert.strictEqual(pkgOnly.ask('suiteHolds', [ID])[0], false, 'a package record is no suite record');
    });
  });
});
