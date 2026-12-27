// Tests for an `npm test` that is already green on exactly the same code, end to end: in a Claude session npm's
// script shell (workflow/script-shell.js) answers it from the package record and starts no suite, and a run that
// was red, was stopped, skipped a case, or had something change under it, leaves nothing to answer from. Whether
// a suite ran is read from the file it writes. Which change keeps a run from being answered, rule by rule, is
// again.test.js's; a package's own whole run and the full run after a red one are test-resume.test.js's.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, before,
} = require('../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, shellPath, joinPath,
} = require('../lib/platform');
const { skipWithoutWrapper, repoSeed, writtenDown } = require('../lib/script-shell');
const {
  OPTED_IN, PRIVATE, testScript, steeredSuite, RED, writes, putsBack, STOPS, said, mkRerunWorld,
} = require('../lib/rerun-world');
const { flip, QA_BLOCK, assertBlocks, passText } = require('../hooks/proof-guard/helpers');

const FILE = 'test/a.test.js';
const BUILT = 'dist/built.js';

// Suites a and b, a built folder package.json names and a file in the root, both ignored by git.
const twoSuites = repoSeed({ scripts: { test: testScript('root') }, files: ['dist'] }, {
  ...OPTED_IN,
  '.gitignore': 'dist/\nlocal.json\n',
  [FILE]: steeredSuite('a'),
  'test/b.test.js': steeredSuite('b'),
  [BUILT]: 'one\n',
  'local.json': `${PRIVATE.text}\n`,
});

const ANSWER = /^script-shell: already green on exactly this code since .*?\d.*?: (.+)\. Nothing ran\. To run it anyway: WORKKIT_TEST_AGAIN=1 npm test/;
const answersIn = (res) => res.lines.map((line) => line.match(ANSWER)?.[1]).filter(Boolean);

/** The run started no suite, exited 0 and said in one line that <what> is green. */
const assertAnswered = (res, what) => {
  assert.deepStrictEqual(res.ran, [], `no suite started, ${said(res)}`);
  assert.strictEqual(res.code, 0, `exit 0, ${said(res)}`);
  assert.deepStrictEqual(answersIn(res), [what], `the one line says it is green already, ${said(res)}`);
};

/** The run ran <suites>, green, and one of its lines names <named>, none unless given. */
const assertRan = (res, suites, named = null) => {
  assert.deepStrictEqual(res.ran, suites, `the suites that ran, ${said(res)}`);
  assert.strictEqual(res.code, 0, `exit 0, ${said(res)}`);
  assert.deepStrictEqual(answersIn(res), [], `no line says that nothing ran, ${said(res)}`);
  const own = res.lines.filter((line) => line.startsWith('script-shell: ') && line !== 'script-shell: exit 0');
  assert.strictEqual(own.length, named === null ? 0 : 1, `what the script shell says, ${said(res)}`);
  if (named !== null) assert.ok(own[0].includes(named), `the line names ${named}, got: ${own}`);
};

// The qa flip in <w>'s repo as the gh shim judges it, through the real facts.
const flips = (w) => flip(w.repo, {
  ...process.env, WORKKIT_USER_DIR: shellPath(w.machine.workflowHome), PATH: joinPath(NODE_DIR, process.env.PATH),
});

describe('a run already green on the same code', { skip: skipWithoutWrapper() }, () => {
  describe('one file run again and again, as typed', () => {
    const runs = {};
    let written;
    before(() => {
      const w = mkRerunWorld(twoSuites);
      const npm = (vars, from) => w.npm([...(from ? ['--prefix', w.repo] : []), 'test', '--', FILE], vars, from);
      w.does('a', "t.skip('the case asked');");
      runs.skipped = npm();
      w.does('a');
      runs.afterSkip = npm();
      runs.elsewhere = npm({ NVM_LAST_CHECKED_DIR: w.out }, w.out);
      runs.byWorkkit = w.workkit(['test', FILE]);
      runs.live = npm({ MAC_LIVE: PRIVATE.value });
      w.write('app.js', 'const x = 2;\n');
      runs.edited = w.workkit(['test', FILE]);
      runs.byNpm = npm();
      runs.unread = w.npm(['test', '--', FILE, '--other']);
      written = Object.values(PRIVATE).flatMap((text) => writtenDown(w.machine, text));
    });

    test('a green run that skipped a case: the next one runs', () => {
      assertRan(runs.skipped, ['a']);
      assertRan(runs.afterSkip, ['a']);
    });
    test('cases 6 and 7: with none skipped, the same run typed from another folder, npm --prefix <repo> test, after another cd: it starts no suite, says since when, and exits 0', () => assertAnswered(runs.elsewhere, FILE));
    test('case 7: npm test -- <file>, then workkit test <file>: answered', () => assertAnswered(runs.byWorkkit, FILE));
    test('case 7: under MAC_LIVE=1, a variable nobody listed: it runs, naming the environment', () => assertRan(runs.live, ['a'], 'the environment'));
    test('case 7: after an edit it runs; workkit test <file>, then npm test -- <file>: answered', () => {
      assertRan(runs.edited, ['a']);
      assertAnswered(runs.byNpm, FILE);
    });
    test('a word the kit cannot read beside a green file: it runs, and exits as the runner says', () => {
      assert.strictEqual(runs.unread.code, 1, `the runner's code, ${said(runs.unread)}`);
      assert.ok(runs.unread.out.includes('No suite matches --other'), `the runner's own line, ${said(runs.unread)}`);
    });
    test('no file the runs wrote on the machine, the record among them, holds a variable\'s value or an ignored root file\'s text', () => assert.deepStrictEqual(written, []));
  });

  describe('a folder run green, red and stopped, a file of it touched', () => {
    const runs = {};
    const guard = {};
    before(async () => {
      const w = mkRerunWorld(twoSuites);
      const again = { WORKKIT_TEST_AGAIN: '1' };
      w.write(FILE, `${steeredSuite('a')}// touched\n`);
      w.does('a', RED);
      runs.firstRed = w.call('test');
      w.does('a');
      runs.green = w.call('test');
      guard.green = await flips(w);
      w.does('a', RED);
      runs.red = w.call(FILE, again);
      guard.red = await flips(w);
      w.does('a');
      runs.afterRed = w.call('test');
      if (IS_WINDOWS) return;
      w.does('a', RED);
      w.does('b', STOPS);
      runs.stopped = w.detached('test', again);
      w.does('a');
      w.does('b');
      runs.afterStop = w.call('test');
    });

    test('case 10: a red run writes no green: the same run on the same code runs', () => {
      assert.strictEqual(runs.firstRed.code, 1, `the first run is red, ${said(runs.firstRed)}`);
      assertRan(runs.green, ['a', 'b']);
      passText(guard.green, 'the green run is recorded');
    });
    test('case 9: a file of the folder red with WORKKIT_TEST_AGAIN=1 on the same code: the proof guard reads no green, and the plain run of the folder runs', () => {
      assert.deepStrictEqual([runs.red.ran, runs.red.code], [['a'], 1], `the red run ran, ${said(runs.red)}`);
      assertBlocks(guard.red, QA_BLOCK(1, 'the repo root: test/a.test.js'), 'the file is green no more');
      assertRan(runs.afterRed, ['a', 'b']);
    });
    test('one with WORKKIT_TEST_AGAIN=1 stopped by TERM, a case red already: the next plain run runs', { skip: IS_WINDOWS && 'Windows sends no TERM' }, () => {
      assert.deepStrictEqual(runs.stopped.ran, ['a', 'b'], `the run was stopped at b, ${said(runs.stopped)}`);
      assert.notStrictEqual(runs.stopped.code, 0, `a stopped run is not green, ${said(runs.stopped)}`);
      assertRan(runs.afterStop, ['a', 'b']);
    });
  });

  describe('something changed while a green run went, and as it was again after it', () => {
    const runs = {};
    before(() => {
      const w = mkRerunWorld(twoSuites);
      w.does('a', writes(path.join(w.repo, BUILT), 'changed while it ran\n'));
      runs.built = w.call(FILE);
      w.write(BUILT, 'one\n');
      w.does('a', putsBack(path.join(w.repo, 'app.js')));
      runs.edited = w.call(FILE);
      w.does('a');
      runs.next = w.call(FILE);
      runs.last = w.call(FILE);
    });

    test('case 7: a built file: that run names it in one line, and the next one runs', () => {
      assertRan(runs.built, ['a'], 'built files');
      assertRan(runs.edited, ['a']);
    });
    test('case 7: a file of the code: the next run runs, naming it in one line, and the one after that is answered', () => {
      assertRan(runs.next, ['a'], 'app.js');
      assertAnswered(runs.last, FILE);
    });
  });
});
