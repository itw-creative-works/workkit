// Tests for hooks/mods/suite.js, the one home of the record reads the suite,
// proof and commit guards share: factOf, suiteProved and pkgProved over the
// record text as workflow/lib/records.js writes it, hasTestScript over a parsed
// package.json, and testPackageDir over a `tested` predicate.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

// Two tree ids a record can hold, neither a real tree.
const ID = '1111111111111111111111111111111111111111';
const OTHER_ID = '2222222222222222222222222222222222222222';

const suite = () => mods('suite');

describe('suite.js: treeHash', () => {
  test('treeHash runs node <kit>/workflow/lib/tree-hash.js <root> [flags] in the root, under the env handed in and the long timeout', async () => {
    const { treeHash, LONG_RUN_MS } = suite();
    const env = { HOME: '/h/me', PATH: '/usr/bin:/bin', TMPDIR: '/t' };
    const calls = [];
    const answerer = (answer) => async (argv, init) => { calls.push({ argv: [...argv], init }); return answer; };
    const ok = { exitCode: 0, stdout: `${ID}\n`, stderr: '' };
    assert.deepStrictEqual(await treeHash(answerer(ok), '/k', '/w/repo', env), { id: ID, note: null }, 'the id, trimmed, and no note');
    assert.deepStrictEqual(calls[0].argv, ['node', '/k/workflow/lib/tree-hash.js', '/w/repo'], 'the entry over the root');
    assert.strictEqual(calls[0].init?.cwd, '/w/repo', 'run in the root');
    assert.deepStrictEqual(calls[0].init?.env, env, 'under the env handed in');
    assert.strictEqual(calls[0].init?.timeoutMs, LONG_RUN_MS, 'under the long-run timeout');
    await treeHash(answerer(ok), '/k', '/w/repo', env, '-i');
    assert.deepStrictEqual(calls[1].argv, ['node', '/k/workflow/lib/tree-hash.js', '/w/repo', '-i'], 'the flags after the root');
  });

  test("treeHash's note is every stderr line of the child starting workspaces:, trimmed, in order; a failed or empty hash has no id", async () => {
    const { treeHash } = suite();
    const answer = (res) => async () => res;
    const said = 'workspaces: package.json does not parse; packages/a keyed to the whole tree';
    const fellBack = { exitCode: 0, stdout: `${ID}\n`, stderr: `npm warn something else\n${said}  \nworkspaces: a later line\n` };
    assert.deepStrictEqual(await treeHash(answer(fellBack), '/k', '/w/repo', {}, 'packages/a'), { id: ID, note: `${said}\nworkspaces: a later line` }, 'the id and both workspaces lines');
    assert.deepStrictEqual(await treeHash(answer({ exitCode: 1, stdout: '', stderr: 'fatal\n' }), '/k', '/w/repo', {}), { id: null, note: null }, 'a failed hash is no id and no note');
    assert.strictEqual((await treeHash(answer({ exitCode: 0, stdout: '\n', stderr: '' }), '/k', '/w/repo', {})).id, null, 'an empty answer is no id');
  });
});

describe('suite.js: the suite record', () => {
  test('suiteProved is true only when the record holds the tree it is handed', () => {
    const { suiteProved } = suite();
    assert.strictEqual(suiteProved(null, ID), false, 'no record proves nothing');
    assert.strictEqual(suiteProved(`${ID}\n`, ID), true, 'the recorded tree is proved');
    assert.strictEqual(suiteProved(`${ID}\n`, OTHER_ID), false, 'another tree is not');
    assert.strictEqual(suiteProved(`${ID}\n`, ''), false, 'an empty tree (a failed hash) is never a match');
  });

  test('suiteProved reads the first line of a record carrying the run\'s ms', () => {
    const { suiteProved } = suite();
    assert.strictEqual(suiteProved(`${ID}\nms=312000\n`, ID), true, 'the tree, then ms=, proves the tree');
    assert.strictEqual(suiteProved(`${OTHER_ID}\nms=312000\n`, ID), false, 'another tree first proves nothing');
  });
});

describe('suite.js: the package record', () => {
  test('pkgProved: a package is proved only by its own `<tree> <pkg>` line, each line its own id', () => {
    const { pkgProved } = suite();
    const record = `${ID} .\n${OTHER_ID} packages/foo\n`;
    assert.strictEqual(pkgProved(null, ID, '.'), false, 'no record proves nothing');
    assert.strictEqual(pkgProved(record, ID, '.'), true, 'the first line proves its package on its id');
    assert.strictEqual(pkgProved(record, OTHER_ID, 'packages/foo'), true, 'a later line proves its package on its own, other id');
    assert.strictEqual(pkgProved(record, ID, 'packages/foo'), false, "another package's id is not this one's");
    assert.strictEqual(pkgProved(record, OTHER_ID, '.'), false, "nor is a later line's id the root's");
    assert.strictEqual(pkgProved(record, ID, 'packages/bar'), false, 'a package never recorded is not');
    assert.strictEqual(pkgProved(record, OTHER_ID, 'packages/fo'), false, 'a prefix of a recorded folder is not');
    assert.strictEqual(pkgProved(record, '', '.'), false, 'an empty tree is never a match');
    assert.strictEqual(pkgProved(`${ID} .\n`, ID, 'packages/foo'), false, "the root's line never covers a nested package");
  });

  test('case 8: a narrowed line covers the files it names and every file under a folder it names, `test/a` never test/ab.test.js, and not the whole package', () => {
    const { pkgProved } = suite();
    const record = `${ID} .\ttest/a\ttest/b.test.js\n${ID} packages/foo\t.\n`;
    assert.strictEqual(pkgProved(record, ID, '.', 'test/b.test.js'), true, 'a file named');
    assert.strictEqual(pkgProved(record, ID, '.', 'test/a/deep/x.test.js'), true, 'a file under a folder named');
    assert.strictEqual(pkgProved(record, ID, '.', 'test/ab.test.js'), false, 'a name that only starts as the folder does');
    assert.strictEqual(pkgProved(record, ID, '.', 'test/c.test.js'), false, 'a file neither names');
    assert.strictEqual(pkgProved(record, OTHER_ID, '.', 'test/b.test.js'), false, 'nothing on another tree');
    assert.strictEqual(pkgProved(record, ID, 'packages/foo', 'test/c.test.js'), true, 'the package\'s own folder named, `.`');
    assert.strictEqual(pkgProved(record, ID, '.'), false, 'and with no file asked: the whole package did not run');
  });

  test('case 9: a line of the old shape, a tree and a package alone, reads as a whole run: every file of the package is covered', () => {
    const { pkgProved } = suite();
    const record = `${ID} .\n${OTHER_ID} packages/foo\n`;
    assert.strictEqual(pkgProved(record, ID, '.', 'test/a.test.js'), true, 'a file of the root');
    assert.strictEqual(pkgProved(record, OTHER_ID, 'packages/foo', 'test/a.test.js'), true, 'a file of the nested package, by its path from there');
    assert.strictEqual(pkgProved(record, ID, 'packages/foo', 'test/a.test.js'), false, 'on its own tree alone');
  });
});

describe('suite.js: the test script and the package it owns', () => {
  test('hasTestScript: a package.json whose scripts.test is a non-empty string, and nothing else', () => {
    const { hasTestScript } = suite();
    assert.strictEqual(hasTestScript({ scripts: { test: 'node --test' } }), true, 'a test script');
    assert.strictEqual(hasTestScript({ scripts: { test: '' } }), false, 'an empty one is none');
    assert.strictEqual(hasTestScript({ name: 'bare', scripts: { lint: 'x' } }), false, 'no test script');
    assert.strictEqual(hasTestScript(null), false, 'no package.json');
  });

  test('testPackageDir: the nearest tested folder below the root, the root\'s as \'\', node_modules never', async () => {
    const { testPackageDir } = suite();
    const tested = async (dir) => ['pkg', 'node_modules/x'].includes(dir);
    assert.strictEqual(await testPackageDir('pkg/src/deep/a.js', tested), 'pkg', 'a file under a tested package names it');
    assert.strictEqual(await testPackageDir('other/x.js', tested), '', 'a file under no tested package is the root\'s');
    assert.strictEqual(await testPackageDir('app.js', tested), '', 'a root file is the root\'s');
    assert.strictEqual(await testPackageDir('node_modules/x/index.js', tested), '', 'a vendored package is the root\'s, tested or not');
  });
});
