// Tests for narrowedTo of workflow/lib/narrowed.js: which files and folders of a package a test run was given, read from
// the words npm added to the package's own script. It is asked in a node of its own, whose `npm_lifecycle_script` holds
// that script alone, as npm sets it, each word quoted as npm quotes it for a shell.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('../lib/harness');
const { IS_WINDOWS, homeEnv } = require('../lib/platform');
const { kitUnder } = require('../lib/kit-under');

const SCRIPT = 'workkit test';

// A package folder `app` holding two suites of its own and one below functions/, a folder with no package.json, and a
// suite beside it, outside the package.
const seedPackage = seeded((dir, script) => {
  const files = {
    'app/package.json': `${JSON.stringify({ name: 'app', private: true, scripts: { test: script } })}\n`,
    'app/test/a.test.js': '',
    'app/test/deep/c.test.js': '',
    'app/functions/test/a.test.js': '',
    'x.test.js': '',
  };
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
});

/** A package of its own whose test script is <script>, by its folder. */
const mkPackage = (script = SCRIPT) => {
  const base = mkTmp('narrowed-');
  seedPackage(base, script);
  return path.join(base, 'app');
};

/** narrowedTo's answer in the package <dir> for each of <added>, the text npm put after its <script>. */
const narrowedIn = (dir, added, script = SCRIPT) => {
  const env = homeEnv(mkTmp('narrowed-home-'), { PATH: process.env.PATH, npm_lifecycle_script: script });
  return kitUnder(env, 'narrowed.js', 'narrowedTo', added.map((words) => [dir, words === '' ? script : `${script} ${words}`]));
};

/** Every row's words read in one package whose test script is <script>, held to its answer. */
const holds = (rows, script = SCRIPT) => {
  const answers = narrowedIn(mkPackage(script), rows.map(([words]) => words), script);
  assert.deepStrictEqual(rows.map(([words], i) => [words, answers[i]]), rows, 'the words, and what they name');
};

describe('narrowed.js: what a run\'s own words name', () => {
  test('case 1: a file in any spelling, a folder, the package itself, a folder beside a file in it, a quoted pattern: their paths from the package; nothing, -- and --pool=2: none', () => {
    holds([
      ['test/a.test.js', { paths: ['test/a.test.js'] }],
      ['./test/a.test.js', { paths: ['test/a.test.js'] }],
      ["'test\\a.test.js'", { paths: ['test/a.test.js'] }],
      ['test/', { paths: ['test'] }],
      ['.', { paths: ['.'] }],
      ['test test/a.test.js', { paths: ['test/a.test.js'] }],
      ["'test/*.test.js'", { paths: ['test/a.test.js'] }],
      ['', { paths: [] }],
      ['--', { paths: [] }],
      ['--pool=2', { paths: [] }],
    ]);
  });

  test('case 2: a flag the kit does not know, alone or before a file, a name that is no path, and a suite outside the package: unread, each named as typed', () => {
    holds([
      ["-t 'some name'", { unread: '-t' }],
      ['--reporter=json test/a.test.js', { unread: '--reporter=json' }],
      ['auth', { unread: 'auth' }],
      ['../x.test.js', { unread: '../x.test.js' }],
    ]);
  });

  test('case 31: a script that starts with cd functions: each word is read from functions/ and spelled from the package, never as the package\'s own file of that name', () => {
    holds([
      ['test/a.test.js', { paths: ['functions/test/a.test.js'] }],
      ['test', { paths: ['functions/test'] }],
      ["'test/*.test.js'", { paths: ['functions/test/a.test.js'] }],
      ['test/deep/c.test.js', { unread: 'test/deep/c.test.js' }],
      ['', { paths: [] }],
    ], 'cd functions && node --test');
  });

  test('case 34: a script whose cd holds a variable, leads nowhere or stands beside a bracket: the word is unread, though the package\'s own folder holds that file; a run with no words is whole all the same', () => {
    for (const script of ['cd "$APP" && node --test', 'cd nowhere && node --test', 'cd functions && node --test --grep "(fast)"']) {
      holds([
        ['test/a.test.js', { unread: 'test/a.test.js' }],
        ['', { paths: [] }],
      ], script);
    }
  });

  test('a suite whose name holds a tab, the mark between two paths in a record: unread, naming it', { skip: IS_WINDOWS && 'Windows keeps no file name with a tab' }, () => {
    const dir = mkPackage();
    fs.writeFileSync(path.join(dir, 'test', 'a\tb.test.js'), '');
    assert.deepStrictEqual(narrowedIn(dir, ["'test/a\tb.test.js'"]), [{ unread: 'test/a\tb.test.js' }], 'never written as two paths');
  });
});
