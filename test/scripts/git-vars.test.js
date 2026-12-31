// Tests that a run started under git's own repo variables, as a git hook hands them on, keeps to the repo of the
// folder it works in: `workkit prove`, `workkit proof red`, the ship's publish and npm's script shell each drop them
// before a test starts or a copy is worked in. Every variable names a scratch repo's index or git folder, never a
// real one. `dropRepoVars` itself is lib-git.test.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../lib/harness');
const { RUN_JS, jsPath, pathWith } = require('../lib/platform');
const { mkRepo } = require('../lib/git-repo');
const { kitIndexTree, suiteMarkerPath } = require('../lib/suite-record');
const shell = require('../lib/script-shell');
const redProof = require('../lib/red-proof-world');
const { SHIP_SAY, shipCall } = require('../lib/ship-world');
const { mkPackagesRepo, makeNpmStub } = require('../lib/publish-world');
const { runCli } = require('./workkit-cli/helpers');

// A suite that makes a repo of its own in the folder WORKKIT_CASE_OWN names, adds one file there and leaves the
// repo's file list beside it.
const OWN_REPO = [
  "const fs = require('fs'), path = require('path');",
  `const { execFileSync } = require(${jsPath(RUN_JS)});`,
  "const own = path.join(process.env.WORKKIT_CASE_OWN, 'own');",
  'fs.mkdirSync(own);',
  "const git = (...args) => execFileSync('git', args, { cwd: own, encoding: 'utf8' });",
  "git('init', '-q');",
  "fs.writeFileSync(path.join(own, 'own.txt'), 'own\\n');",
  "git('add', 'own.txt');",
  "fs.writeFileSync(path.join(process.env.WORKKIT_CASE_OWN, 'listed'), git('ls-files'));",
  '',
].join('\n');

/** A folder for OWN_REPO's repo: the env naming it, and `listed()`, the files that suite saw. */
const ownRepo = () => {
  const dir = mkTmp('git-vars-own-');
  return { env: { WORKKIT_CASE_OWN: dir }, listed: () => redProof.lines(fs.readFileSync(path.join(dir, 'listed'), 'utf8')) };
};

/** The full path of the index of the repo at `repo`. */
const indexOf = (repo) => path.join(repo, '.git', 'index');

/** The paths the world's repo has staged. */
const staged = (w) => redProof.lines(w.git('diff', '--cached', '--name-only'));

describe('git vars: a suite keeps to its own repo', { skip: shell.skipWithoutWrapper() }, () => {
  test('case 14: workkit prove with GIT_INDEX_FILE at another index: that index\'s tree is proved and recorded, the suite\'s own repo holds its own file alone, the index is not written', () => {
    const w = mkRepo('git-vars-prove-', {
      'package.json': JSON.stringify({ name: 'fixture', version: '1.0.0', scripts: { test: 'node suite.js' } }),
      '.gitignore': 'node_modules/\nkept.log\n',
      'app.js': 'module.exports = 1;\n',
      'suite.js': `require('assert').strictEqual(require('./app'), 2);\n${OWN_REPO}`,
    }, undefined, { forNode: true });
    const index = path.join(w.repo, '.git', 'next-index');
    fs.copyFileSync(indexOf(w.repo), index);
    const vars = { GIT_INDEX_FILE: index };
    w.write('app.js', 'module.exports = 2;\n');
    w.write('kept.log', 'kept\n');
    const add = run('git', ['add', '-f', 'app.js', 'kept.log'], { cwd: w.repo, env: { ...w.env, ...vars } });
    assert.strictEqual(add.status, 0, `the other index holds the staged work: ${add.output}`);
    const tree = kitIndexTree(w.repo, { ...w.env, ...vars });
    const before = fs.readFileSync(index);
    const own = ownRepo();

    const res = runCli(w, ['prove'], { cwd: w.repo, env: { ...shell.wiredNpmEnv(w), ...own.env, ...vars } });
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.said}`);
    assert.deepStrictEqual(own.listed(), ['own.txt'], 'the suite\'s own repo holds its own file alone');
    shell.assertRecord(fs.readFileSync(suiteMarkerPath(w.workflowHome, w.repo), 'utf8'), tree, 'the record holds that index\'s tree');
    assert.deepStrictEqual(fs.readFileSync(index), before, 'that index, byte for byte');
  });

  test('case 17: a root npm test under GIT_INDEX_FILE, and under GIT_DIR, as a git hook hands them on: the suite\'s own repo holds its own file alone', () => {
    const world = shell.mkWorld();
    for (const varsOf of [(repo) => ({ GIT_INDEX_FILE: indexOf(repo) }), (repo) => ({ GIT_DIR: path.join(repo, '.git') })]) {
      const repo = shell.mkRepo({ scripts: { test: 'node suite.js' } }, { 'suite.js': OWN_REPO });
      const vars = varsOf(repo);
      const own = ownRepo();
      const res = shell.npm(world, repo, ['test'], world.wrapper, { ...own.env, ...vars });
      assert.strictEqual(res.code, 0, `${Object.keys(vars)}: exit 0, got: ${res.out}${res.err}`);
      assert.deepStrictEqual(own.listed(), ['own.txt'], `${Object.keys(vars)}: the suite's own repo holds its own file alone`);
    }
  });
});

describe('git vars: a copy\'s work leaves the caller\'s index alone', () => {
  test('case 15: proof red --head with GIT_INDEX_FILE at the repo\'s own index, on a staged edit the test needs: red, the same paths still staged', () => {
    const w = redProof.mkWorld();
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', redProof.TEST_OF(2));
    w.git('add', 'src/x.js', 'tests/x.test.js');
    const { code, out, err } = redProof.runScript(w, ['--head', 'src/x.js', '--', 'node', 'tests/x.test.js'], w.repo, { ...w.env, GIT_INDEX_FILE: indexOf(w.repo) });
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(redProof.lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.deepStrictEqual(staged(w), ['src/x.js', 'tests/x.test.js'], 'both paths still staged');
  });

  test('case 16: publishTree of a private package with GIT_INDEX_FILE at the repo\'s own index, a staged edit in the folder: exit 0, the same path still staged', () => {
    const w = mkPackagesRepo({ root: { name: 'widget', version: '2.1.0', private: true } }, { 'index.js': 'committed\n' });
    w.write('index.js', 'held\n');
    w.git('add', 'index.js');
    // An npm of the case's own first on PATH, so no publish could reach the real one.
    const env = { ...w.env, PATH: pathWith(makeNpmStub().binDir), GIT_INDEX_FILE: indexOf(w.repo) };
    const { answer, err } = shipCall(env, w.repo, 'publish.js', `({ publishTree }) => publishTree(${JSON.stringify(w.repo)}, { before: () => 0, after: () => 0, isOut: () => false, landed: () => {} }, ${SHIP_SAY})`);
    assert.strictEqual(answer.code, 0, `exit 0: ${err}`);
    assert.deepStrictEqual(staged(w), ['index.js'], 'the edit is still staged');
  });
});
