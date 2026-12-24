// Tests for safety:commit-gate's logic, preCommitVerdict(facts) in
// hooks/mods/commit-gate.js: new source files need tests (the test-type
// proxy, check 1), and generated output (the kit's defaults, git's marks) and docs are no new source.
// The shared prologue (the repo in memory, the facts, the texts) is ./helpers.js.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { IS_WINDOWS } = require('../../lib/platform');
const {
  PREFIX, T, NOTICE, mkRepo, stage, write, gitRm, commit, touchMarker, proveTree, judge, denyOf, passes,
} = require('./helpers');

const TEST_SCRIPT = '{"scripts":{"test":"exit 0"}}';
// A copied demo script the repo commits on purpose, and the line marking its folder generated.
const GEN = 'site/demo/main.js';
const GEN_MARK = 'site/demo/** linguist-generated\n';

/** The new-files block naming `list` and nothing else: its opening as the gate words it, the ways out after it. */
const blocksNew = (v, list, what) => {
  const deny = denyOf(v);
  assert.ok(deny !== null && deny.startsWith(`${PREFIX}${T.newFiles(list)}`), `${what}, got: ${deny}`);
  return deny;
};

/** A repo with a root test script and `attributes` as its committed .gitattributes. */
const withAttributes = (attributes) => {
  const r = mkRepo();
  stage(r, 'package.json', TEST_SCRIPT);
  stage(r, '.gitattributes', attributes);
  commit(r);
  return r;
};

/** `file` new with no test: refused while unmarked, naming it as spelled; passed once a folder mark covers it. */
const markedBySpelling = async (file) => {
  const unmarked = withAttributes('vendor/** linguist-generated\n');
  stage(unmarked, file, 'module.exports = 1;\n');
  touchMarker(unmarked);
  blocksNew(await judge(unmarked, 'x'), file, `${file} unmarked: still new source`);
  const r = withAttributes('site/** linguist-generated\n');
  stage(r, file, 'module.exports = 1;\n');
  touchMarker(r);
  proveTree(r);
  passes(await judge(r, 'x'), NOTICE.proved, `${file} marked: git's answer matches the path as spelled`);
};

describe('commit-gate: new source files need tests (test-TYPE proxy)', () => {
  test('new .js file, no test file staged: exit 2', async () => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    stage(r, 'thing.js', 'module.exports = 1;\n');
    touchMarker(r);
    blocksNew(await judge(r, 'x'), 'thing.js', 'new source without tests must block, naming the file');
  });

  test('the new-files read failing or not starting: the commit is held naming the read, never passed', async () => {
    const answers = [['128', { exitCode: 128, stderr: 'fatal: the stub cannot list\n' }], ['did not start', { isStarted: false, stderr: 'spawn git ENOENT' }]];
    for (const [said, answer] of answers) {
      const r = mkRepo();
      stage(r, 'package.json', TEST_SCRIPT);
      stage(r, 'thing.js', 'module.exports = 1;\n');
      stage(r, 'thing.test.js', 'require("./thing");\n');
      touchMarker(r);
      proveTree(r);
      r.failOn = (argv) => (path.basename(argv[0]) === 'git' && argv.includes('--cached') && argv.some((a) => /^--diff-filter=.*A/.test(a)) ? answer : null);
      const deny = denyOf(await judge(r, 'x'));
      assert.ok(deny !== null && deny.startsWith(PREFIX), `${said}: the commit is held, got: ${deny}`);
      assert.match(deny, new RegExp(`could not run \\(git [^:]*--diff-filter=[^:]*: ${said}, `), `${said}: naming the read, got: ${deny}`);
    }
  });

  test('new .js file WITH a test file staged: exit 0', async () => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    stage(r, 'thing.js', 'module.exports = 1;\n');
    stage(r, 'thing.test.js', 'require("./thing");\n');
    touchMarker(r);
    proveTree(r);
    passes(await judge(r, 'x'), NOTICE.proved, 'a test file present passes');
  });

  test('new .js file in a repo with NO test script: proxy skipped, exit 0', async () => {
    const r = mkRepo();
    stage(r, 'thing.js', 'module.exports = 1;\n');
    touchMarker(r);
    passes(await judge(r, 'x'), '', 'repos without a test script are not asked to start here');
  });

  test('MODIFIED .js file (not added): proxy skipped, exit 0', async () => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    stage(r, 'thing.js', 'module.exports = 1;\n');
    commit(r);
    stage(r, 'thing.js', 'module.exports = 2;\n');
    touchMarker(r);
    proveTree(r);
    passes(await judge(r, 'x'), NOTICE.proved, 'only ADDED files trigger the proxy');
  });

  test('staged test-file DELETION does not satisfy the proxy', async () => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    stage(r, 'tests/old.test.js', 'x;\n');
    commit(r);
    gitRm(r, 'tests/old.test.js');
    stage(r, 'thing.js', 'module.exports = 1;\n');
    touchMarker(r);
    blocksNew(await judge(r, 'x'), 'thing.js', 'a deleted test file is not "touching tests"');
  });

  test('new config/test-named files are exempt: exit 0', async () => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    stage(r, 'eslint.config.mjs', 'export default [];\n');
    touchMarker(r);
    proveTree(r);
    passes(await judge(r, 'x'), NOTICE.proved, 'config files need no tests');
  });

  test('a new non-ASCII file name is named unquoted: exit 2', async () => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    stage(r, 'café.js', 'module.exports = 1;\n');
    touchMarker(r);
    blocksNew(await judge(r, 'x'), 'café.js', 'names the file as spelled');
  });

  test('a new file name holding a double quote, which git quotes in a line of output, is named as spelled: exit 2',
    { skip: IS_WINDOWS && 'Windows allows no double quote in a file name' }, async () => {
      const r = mkRepo();
      stage(r, 'package.json', TEST_SCRIPT);
      stage(r, 'lib/say "hi".js', 'module.exports = 1;\n');
      touchMarker(r);
      blocksNew(await judge(r, 'x'), 'lib/say "hi".js', 'names the file as spelled');
    });
});

describe('commit-gate: a new file git marks linguist-generated is no new source', () => {
  test('a new .js file marked linguist-generated, no test file staged: passes', async () => {
    for (const [why, attributes, before] of [
      ['the mark committed before', GEN_MARK, true],
      ['the mark staged with the file', GEN_MARK, false],
      ['the file marked linguist-generated=true', `${GEN} linguist-generated=true\n`, true],
    ]) {
      const r = mkRepo();
      stage(r, 'package.json', TEST_SCRIPT);
      if (before) stage(r, '.gitattributes', attributes);
      commit(r);
      if (!before) stage(r, '.gitattributes', attributes);
      stage(r, GEN, 'module.exports = 1;\n');
      touchMarker(r);
      proveTree(r);
      passes(await judge(r, 'x'), NOTICE.proved, `${why}: a generated file needs no test`);
    }
  });

  test('a mark saved in .gitattributes but not staged: refused; once .gitattributes is staged: passes', async () => {
    for (const [why, held] of [
      ['a new .gitattributes left unstaged', ''],
      ['the mark an unstaged edit of a tracked .gitattributes', 'vendor/** linguist-generated\n'],
    ]) {
      const r = mkRepo();
      stage(r, 'package.json', TEST_SCRIPT);
      if (held) stage(r, '.gitattributes', held);
      commit(r);
      stage(r, GEN, 'module.exports = 1;\n');
      write(r, '.gitattributes', `${held}${GEN_MARK}`);
      touchMarker(r);
      blocksNew(await judge(r, 'x'), GEN, `${why}: the commit's own attributes mark nothing, so it is refused`);
      stage(r, '.gitattributes', `${held}${GEN_MARK}`);
      proveTree(r);
      passes(await judge(r, 'x'), NOTICE.proved, `${why}: staged, the mark counts`);
    }
  });

  test('the same file unmarked, marked -linguist-generated, or linguist-generated=false over a folder mark: refused', async () => {
    for (const attributes of [
      'vendor/** linguist-generated\n',
      'site/demo/** -linguist-generated\n',
      `${GEN_MARK}${GEN} linguist-generated=false\n`,
    ]) {
      const r = withAttributes(attributes);
      stage(r, GEN, 'module.exports = 1;\n');
      touchMarker(r);
      proveTree(r);
      blocksNew(await judge(r, 'x'), GEN, `${JSON.stringify(attributes)}: still new source`);
    }
  });

  test('one generated file and one real new code file: refused, naming the real one alone', async () => {
    const r = withAttributes(GEN_MARK);
    stage(r, GEN, 'module.exports = 1;\n');
    stage(r, 'lib/feature.js', 'module.exports = 2;\n');
    touchMarker(r);
    proveTree(r);
    blocksNew(await judge(r, 'x'), 'lib/feature.js', 'the generated file is left out of the list');
  });

  test('the refusal names the way out for a generated file: linguist-generated in .gitattributes, staged', async () => {
    const r = withAttributes('vendor/** linguist-generated\n');
    stage(r, GEN, 'module.exports = 1;\n');
    touchMarker(r);
    const deny = blocksNew(await judge(r, 'x'), GEN, 'the new-files block');
    assert.match(deny, /linguist-generated/, 'names the attribute');
    assert.match(deny, /\.gitattributes/, 'names the file it is set in');
    const wayOut = deny.split(/(?<=\.) /).find((s) => s.includes('.gitattributes'));
    assert.match(wayOut, /\bstage\b/, `the sentence naming .gitattributes asks for it staged, got: ${wayOut}`);
  });

  test('the refusal\'s example line marks a folder the defaults leave as source: a new file there is refused until that line is staged', async () => {
    const r = withAttributes('vendor/** linguist-generated\n');
    stage(r, GEN, 'module.exports = 1;\n');
    touchMarker(r);
    const line = blocksNew(await judge(r, 'x'), GEN, 'the new-files block').match(/a line like `([^`]+)`/)?.[1];
    assert.ok(line, 'the refusal gives an example line');
    const file = line.split(' ')[0].replace('**', 'out.js');
    const fresh = withAttributes('');
    stage(fresh, file, 'module.exports = 1;\n');
    touchMarker(fresh);
    blocksNew(await judge(fresh, 'x'), file, `${file} unmarked: new source by default`);
    stage(fresh, '.gitattributes', `${line}\n`);
    proveTree(fresh);
    passes(await judge(fresh, 'x'), NOTICE.proved, `${line} staged: ${file} is generated output`);
  });

  test('a marked path with a non-ASCII letter or a space: passes; the same path unmarked is refused, named as spelled', async () => {
    for (const file of ['site/démo/main.js', 'site/demo files/main.js']) await markedBySpelling(file);
  });

  test('a marked path holding a double quote, which git quotes in a line of output whatever core.quotePath says: passes; unmarked, refused',
    { skip: IS_WINDOWS && 'Windows allows no double quote in a file name' }, async () => {
      await markedBySpelling('site/say "hi"/main.js');
    });

  test('git check-attr failing or not starting: the commit is held naming the failed read, a .md alone included, never judged as if nothing were marked', async () => {
    const answers = [['128', { exitCode: 128, stderr: 'fatal: the stub cannot read attributes\n' }], ['did not start', { isStarted: false, stderr: 'spawn git ENOENT' }]];
    for (const file of [GEN, 'README.md']) {
      for (const [said, answer] of answers) {
        const r = withAttributes(GEN_MARK);
        stage(r, file, 'module.exports = 1;\n');
        touchMarker(r);
        proveTree(r);
        r.failOn = (argv) => (path.basename(argv[0]) === 'git' && argv.includes('check-attr') ? answer : null);
        const deny = denyOf(await judge(r, 'x'));
        assert.ok(deny !== null && deny.startsWith(PREFIX), `${file}, ${said}: the commit is held, got: ${deny}`);
        assert.match(deny, new RegExp(`could not run \\(git [^:]*check-attr[^:]*: ${said}, `), `${file}, ${said}: naming the read, got: ${deny}`);
      }
    }
  });
});

describe('commit-gate: a new code file git marks linguist-documentation is no new source', () => {
  test('a new .js file under a folder marked linguist-documentation, no test file staged: passes', async () => {
    const r = withAttributes('site/** linguist-documentation\n');
    stage(r, GEN, 'module.exports = 1;\n');
    passes(await judge(r, 'x'), NOTICE.noCode, 'a docs file needs no test');
  });
});

describe('commit-gate: the kit\'s generated defaults and the vendored mark', () => {
  // New files no test is asked for: vendored, a dist/ under the root, minified, and one a staged mark calls vendored.
  const OUTPUT = ['vendor/lib.js', 'dist/app.js', 'lib/x.min.js', 'third/lib.js'];
  const VENDOR_MARK = 'third/** linguist-vendored\n';

  /** A repo with a root test script committed, then `attributes` as .gitattributes and `files` staged, reviewed and proved. */
  const staging = (attributes, files) => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    commit(r);
    stage(r, '.gitattributes', attributes);
    for (const file of files) stage(r, file, 'module.exports = 1;\n');
    touchMarker(r);
    proveTree(r);
    return r;
  };

  test('case 18: a new vendor/lib.js, a root dist/app.js, lib/x.min.js or a file the staged .gitattributes marks linguist-vendored, no test staged: passes', async () => {
    for (const file of OUTPUT) passes(await judge(staging(VENDOR_MARK, [file]), 'x'), NOTICE.proved, `${file}: no new source`);
  });

  test('case 18: the same four with a new src/x.js beside them: refused, naming src/x.js alone', async () => {
    blocksNew(await judge(staging(VENDOR_MARK, [...OUTPUT, 'src/x.js']), 'x'), 'src/x.js', 'the hand-written file alone');
  });

  test('a new build/ file inside a source folder that holds no package.json is new source: refused, the folder read off the tree', async () => {
    const r = mkRepo();
    stage(r, 'package.json', TEST_SCRIPT);
    stage(r, 'src/app.js', 'module.exports = 1;\n');
    commit(r);
    stage(r, 'src/build/x.js', 'module.exports = 2;\n');
    touchMarker(r);
    proveTree(r);
    blocksNew(await judge(r, 'x'), 'src/build/x.js', 'deeper in a source tree a build/ is source');
  });

  test('case 19: a new vendor/lib.js with vendor/** -linguist-vendored staged: refused, naming it', async () => {
    blocksNew(await judge(staging('vendor/** -linguist-vendored\n', ['vendor/lib.js']), 'x'), 'vendor/lib.js', 'a cleared default is new source');
  });
});
