// Tests for workflow/lib/workspaces.js, the read of npm's workspaces declaration
// that keys a package's test record to the code it can see: excludedFor names
// the workspace packages a package neither is nor depends on, the folders a
// package's tree id drops from its throwaway index.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { mkRepo } = require('../lib/script-shell');
const { treeId } = require('../../workflow/lib/tree-hash');

const MODULE = path.join(__dirname, '..', '..', 'workflow', 'lib', 'workspaces.js');
const workspaces = () => require(MODULE);

/** A folder holding a root package.json (<root> merged over a name) and each workspace package's by folder. */
const mkPackages = (root, packages) => {
  const dir = mkTmp('workspaces-');
  const write = (rel, value) => {
    fs.mkdirSync(path.join(dir, rel), { recursive: true });
    fs.writeFileSync(path.join(dir, rel, 'package.json'), JSON.stringify(value));
  };
  write('.', { name: 'fixture', private: true, ...root });
  for (const [rel, value] of Object.entries(packages)) write(rel, { version: '1.0.0', ...value });
  return dir;
};

// Packages a, b and c under packages/, c depending on a.
const PACKAGES = {
  'packages/a': { name: 'a' },
  'packages/b': { name: 'b' },
  'packages/c': { name: 'c', dependencies: { a: '1.0.0' } },
};

// excludedFor's answer for <pkg> in <root>, and the lines it wrote to stderr (console.error) meanwhile.
const excludedWithLines = (t, root, pkg) => {
  const said = t.mock.method(console, 'error', () => {});
  const folders = workspaces().excludedFor(root, pkg);
  const lines = said.mock.calls.map((c) => c.arguments.join(' '));
  said.mock.restore();
  return { folders, lines };
};

const FAMILY = mkPackages({ workspaces: ['packages/*'] }, PACKAGES);

describe('workspaces.js: the workspace packages a package neither is nor depends on', () => {
  test('excludedFor: a package drops the packages it does not depend on, `.` drops none', () => {
    const { excludedFor } = workspaces();
    assert.deepStrictEqual(excludedFor(FAMILY, 'packages/a').toSorted(), ['packages/b', 'packages/c'], 'a depends on no workspace package');
    assert.deepStrictEqual(excludedFor(FAMILY, 'packages/c').toSorted(), ['packages/b'], 'c keeps a, the package it depends on');
    assert.deepStrictEqual(excludedFor(FAMILY, '.').toSorted(), [], 'the root sees every package');
  });

  test('excludedFor: a dependency through another package is still one the package sees', () => {
    const { excludedFor } = workspaces();
    const chain = mkPackages({ workspaces: ['packages/*'] }, {
      ...PACKAGES, 'packages/d': { name: 'd', dependencies: { c: '1.0.0' } },
    });
    assert.deepStrictEqual(excludedFor(chain, 'packages/d').toSorted(), ['packages/b'], 'd sees c and, through c, a');
  });

  test('excludedFor: an optional dependency on a package keeps that package in the id', () => {
    const { excludedFor } = workspaces();
    const optional = mkPackages({ workspaces: ['packages/*'] }, {
      ...PACKAGES, 'packages/a': { name: 'a', optionalDependencies: { b: '*' } },
    });
    assert.deepStrictEqual(excludedFor(optional, 'packages/a').toSorted(), ['packages/c'], 'a keeps b, its optional dependency');
  });

  // A committed repo with packages packages/a and packages/a/sub, and b depending on <bDeps>.
  const mkNested = (bDeps) => mkRepo({ private: true, workspaces: ['packages/*', 'packages/a/sub'] }, {
    'packages/a/package.json': { name: 'a', version: '1.0.0' },
    'packages/a/sub/package.json': { name: 'sub', version: '1.0.0' },
    'packages/a/sub/index.js': 'module.exports = 1;\n',
    'packages/b/package.json': { name: 'b', version: '1.0.0', dependencies: bDeps },
  });
  const bId = (dir) => {
    const id = treeId(dir, 'packages/b');
    assert.match(id, /^[0-9a-f]{40,64}$/, `a tree id for packages/b, got: ${id}`);
    return id;
  };
  const editSub = (dir) => fs.writeFileSync(path.join(dir, 'packages', 'a', 'sub', 'index.js'), 'module.exports = 2;\n');

  test('excludedFor: a nested package a package depends on keeps its parent package in the id; one it does not, both drop', () => {
    const { excludedFor } = workspaces();
    const kept = mkNested({ sub: '1.0.0' });
    assert.deepStrictEqual(excludedFor(kept, 'packages/b').toSorted(), [], 'b depends on sub, so neither sub nor a, its parent, drops');
    const keptId = bId(kept);
    editSub(kept);
    assert.notStrictEqual(bId(kept), keptId, "an edit under packages/a/sub changes b's id");

    const dropped = mkNested({});
    assert.deepStrictEqual(excludedFor(dropped, 'packages/b').toSorted(), ['packages/a', 'packages/a/sub'], 'b depends on neither');
    const droppedId = bId(dropped);
    editSub(dropped);
    assert.strictEqual(bId(dropped), droppedId, "and the edit under packages/a/sub leaves b's id");
  });

  test('excludedFor: a folder that is no workspace package drops every package it does not depend on', () => {
    const { excludedFor } = workspaces();
    const withFunctions = mkPackages({ workspaces: ['packages/*'] }, PACKAGES);
    fs.mkdirSync(path.join(withFunctions, 'functions'));
    fs.writeFileSync(path.join(withFunctions, 'functions', 'package.json'), JSON.stringify({ name: 'functions' }));
    assert.deepStrictEqual(excludedFor(withFunctions, 'functions').toSorted(), ['packages/a', 'packages/b', 'packages/c'], 'every package');
  });

  test('excludedFor: a repo with no workspaces field drops nothing', () => {
    const { excludedFor } = workspaces();
    const plain = mkPackages({}, PACKAGES);
    assert.deepStrictEqual(excludedFor(plain, 'packages/a').toSorted(), [], 'no workspace packages, nothing to drop');
  });
});

describe('workspaces.js: a read that fails keys the package to the whole tree', () => {
  test('an unexpandable pattern drops no folder and says one workspaces: line naming it and the package', (t) => {
    const deep = mkPackages({ workspaces: ['packages/**'] }, PACKAGES);
    const { folders, lines } = excludedWithLines(t, deep, 'packages/a');
    assert.deepStrictEqual(folders.toSorted(), [], 'no folder: the package keeps the whole tree');
    assert.strictEqual(lines.length, 1, `one line, got: ${JSON.stringify(lines)}`);
    assert.ok(lines[0].startsWith('workspaces: ') && lines[0].endsWith('; packages/a keyed to the whole tree'), `the line speaks as workspaces: and keys the package to the whole tree, got: ${lines[0]}`);
    assert.ok(lines[0].slice('workspaces: '.length).includes('packages/**'), `and names the pattern, got: ${lines[0]}`);
  });

  test('a workspace package with a malformed package.json drops no folder and says a line naming that file', (t) => {
    const broken = mkPackages({ workspaces: ['packages/*'] }, PACKAGES);
    fs.writeFileSync(path.join(broken, 'packages', 'b', 'package.json'), '{bad');
    const { folders, lines } = excludedWithLines(t, broken, 'packages/a');
    assert.deepStrictEqual(folders.toSorted(), [], 'no folder: the package keeps the whole tree');
    assert.ok(lines.some((l) => /packages[\\/]b[\\/]package\.json/.test(l)), `a line names the malformed file, got: ${JSON.stringify(lines)}`);
  });
});
