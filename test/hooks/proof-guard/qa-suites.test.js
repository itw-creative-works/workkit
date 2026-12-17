// Tests for safety:proof-guard's flip to status:qa in a package that runs the kit's
// runner (its package.json names workkit-core), through the real facts: a touched
// test file the kit's suite rule refuses from the package's folder, or one below a
// nested package, is set aside and named, never required; any other package keeps today's rule.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { mkRepo } = require('../../lib/script-shell');
const { plantPkgRecord, plantRecord } = require('../../lib/suite-record');
const {
  flip, sessionOf, denyOf, QA_BLOCK, assertBlocks, passText,
} = require('./helpers');

const NOT_SUITE = "Not a suite its package's runner takes (the kit's suite rule), so not required: ";
const CORE = { 'workkit-core': '^1.0.0' };
const KIT_RUNNER = { scripts: { test: 'workkit test' }, devDependencies: CORE };
const IN_APP = 'test/_in-app/a.test.js';
const PLAIN = 'test/b.test.js';

// A committed repo, its root package.json <pkg> over mkRepo's and <committed> beside it,
// then each <touched> path written new; the session over it.
const world = (prefix, pkg, touched, committed = {}) => {
  const dir = mkRepo(pkg, committed);
  for (const rel of touched) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "require('../app.js');\n");
  }
  return sessionOf(dir, `${prefix}home-`);
};

/** The text holds the not-a-suite sentence, naming each of <paths> after its head. */
const assertNamed = (text, paths) => {
  const at = text.indexOf(NOT_SUITE);
  assert.ok(at >= 0, `the notice names the files set aside, got: ${text}`);
  for (const p of paths) assert.ok(text.slice(at + NOT_SUITE.length).includes(p), `the sentence names ${p}, got: ${text}`);
};

/** The flip blocked on the root listing <file> alone, and named <aside> as not a suite. */
const assertBlocksOnly = (r, file, aside) => {
  const deny = denyOf(r) || '';
  const [head] = QA_BLOCK(1, '').split('\n');
  assert.ok(deny.startsWith(head), `blocked over one touched test file, got: ${deny}`);
  assert.deepStrictEqual(deny.split('\n').filter((line) => line.startsWith('the repo root:')), [`the repo root: ${file}`], `the block lists ${file} alone, got: ${deny}`);
  assertNamed(deny, [aside]);
};

describe('proof-guard: a kit-runner package\'s touched _in-app file', () => {
  for (const field of ['devDependencies', 'dependencies']) {
    test(`workkit-core under ${field}, an _in-app file beside a plain suite, no record: blocked listing only the suite, the _in-app file named`, async () => {
      const { dir, env } = world(`qa-suites-${field}-`, { scripts: { test: 'workkit test' }, [field]: CORE }, [IN_APP, PLAIN]);
      assertBlocksOnly(await flip(dir, env), PLAIN, IN_APP);
    });
  }

  test('the same package with a green record on its id: the flip passes, the _in-app file named', async () => {
    const { dir, env, workflowHome } = world('qa-suites-recorded-', KIT_RUNNER, [IN_APP, PLAIN]);
    plantPkgRecord(workflowHome, dir, ['.']);
    assertNamed(passText(await flip(dir, env), 'the record covers the suite'), [IN_APP]);
  });

  test('the same package with a whole root suite record on the tree: the notice counts the one suite, the _in-app file named', async () => {
    const { dir, env, workflowHome } = world('qa-suites-root-record-', KIT_RUNNER, [IN_APP, PLAIN]);
    plantRecord(workflowHome, dir);
    const text = passText(await flip(dir, env), 'the root suite covers the suite');
    assert.ok(text.startsWith('proof-guard: the whole root suite is green on this tree, which covers the 1 touched test file(s).'), `the count leaves the _in-app file out, got: ${text}`);
    assertNamed(text, [IN_APP]);
  });

  test('the _in-app file the only touched test file, no record: the flip passes, the file named', async () => {
    const { dir, env } = world('qa-suites-alone-', KIT_RUNNER, [IN_APP]);
    const text = passText(await flip(dir, env), 'nothing left to prove');
    assert.ok(text.startsWith(`proof-guard: no touched test file is required here, so the qa flip needs no test record. ${NOT_SUITE}`), `the notice says only that nothing is required, got: ${text}`);
    assertNamed(text, [IN_APP]);
  });
});

describe('proof-guard: every test file the kit\'s suite rule refuses', () => {
  const others = ['test/a.spec.js', 'test/a.test.ts', 'test/a.test.zsh', 'test/a_test.js'];

  test('a .test.ts, .spec.js, _test.js and .test.zsh file, no record: none required, each named', async () => {
    const { dir, env } = world('qa-suites-names-', KIT_RUNNER, others);
    assertNamed(passText(await flip(dir, env), 'no name the runner reads'), others);
  });

  test('a test file under .claude/plugins/x/test/, no record: not required, named', async () => {
    const file = '.claude/plugins/x/test/a.test.js';
    const { dir, env } = world('qa-suites-dot-', KIT_RUNNER, [file]);
    assertNamed(passText(await flip(dir, env), 'a dot folder'), [file]);
  });

  test('a test file below a folder holding a package.json with no test script, no record: not required, named', async () => {
    const file = 'test/fixtures/proj/a.test.js';
    const { dir, env } = world('qa-suites-nested-', KIT_RUNNER, [file], { 'test/fixtures/proj/package.json': { name: 'proj', private: true } });
    assertNamed(passText(await flip(dir, env), 'a nested package'), [file]);
  });

  test('the root naming workkit-core, a touched home/.x/test/a.test.ts, no record: not required, named', async () => {
    const file = 'home/.x/test/a.test.ts';
    const { dir, env } = world('qa-suites-root-', KIT_RUNNER, [file]);
    assertNamed(passText(await flip(dir, env), 'the root\'s own file'), [file]);
  });
});

describe('proof-guard: what a kit-runner package still requires', () => {
  test('a kit-runner package at packages/_core/ with a touched test/a.test.js, no record: blocked, the parts above the package never count', async () => {
    const { dir, env } = world('qa-suites-core-', {}, ['packages/_core/test/a.test.js'], {
      'packages/_core/package.json': { name: 'core', private: true, ...KIT_RUNNER },
    });
    assertBlocks(await flip(dir, env), QA_BLOCK(1, 'packages/_core: test/a.test.js'), 'the file is a suite from the package\'s folder');
  });

  test('a package naming no workkit-core, touched __tests__/a.test.js and test/_x/b.test.js, no record: both listed in the block', async () => {
    const { dir, env } = world('qa-suites-other-', { scripts: { test: 'node test/run.js' } }, ['__tests__/a.test.js', 'test/_x/b.test.js']);
    assertBlocks(await flip(dir, env), QA_BLOCK(2, 'the repo root: __tests__/a.test.js test/_x/b.test.js'), 'another runner keeps today\'s rule');
  });
});
