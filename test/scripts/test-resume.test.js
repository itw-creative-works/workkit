// Tests for the full `npm test` that follows one that ended red, or was stopped, on exactly the same code, end to end:
// in a Claude session npm's script shell (workflow/script-shell.js) hands the kit's runner a file of what ended green,
// and the runner starts what is not green yet. Which suites ran is read from the file each writes, and what a test
// script was handed from its own line. What starts everything instead, rule by rule, is again.test.js's; the runner's
// half by itself is test/runner-done.test.js's; the world is test/lib/rerun-world.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, before } = require('../lib/harness');
const { IS_WINDOWS, jsPath, samePath } = require('../lib/platform');
const { skipWithoutWrapper, repoSeed, assertRecord } = require('../lib/script-shell');
const { treeHash } = require('../lib/suite-record');
const {
  OPTED_IN, testScript, passesScript, steeredSuite, RED, redOn, TAKES_A_SECOND, writes, putsBack, STOPS, KILLS, said, mkRerunWorld,
} = require('../lib/rerun-world');
const { TOTALS_LINE, totalsOf } = require('../lib/run-lists');

const suites = (...names) => Object.fromEntries(names.map((name) => [`test/${name}.test.js`, steeredSuite(name)]));

// The root's suites a, b and c, and workspace packages p, one suite, and q, two.
const member = (name, own) => ({
  [`packages/${name}/package.json`]: { name, private: true, scripts: { test: testScript(name) } },
  ...Object.fromEntries(Object.entries(own).map(([file, text]) => [`packages/${name}/${file}`, text])),
});
const twoPackages = repoSeed({ private: true, workspaces: ['packages/*'], scripts: { test: testScript('root') } }, {
  ...OPTED_IN, ...suites('a', 'b', 'c'), ...member('p', suites('p')), ...member('q', suites('q1', 'q2')),
});

// Suites a and b, a file in the root that git ignores beside them.
const twoSuites = repoSeed({ scripts: { test: testScript('root') } }, {
  ...OPTED_IN, '.gitignore': 'local.json\n', 'local.json': 'one\n', ...suites('a', 'b'),
});

// Suites a and b beside a program package.json names.
const oneProgram = repoSeed({ bin: 'cli.js', scripts: { test: testScript('root') } }, { ...OPTED_IN, 'cli.js': 'one', ...suites('a', 'b') });

// Suites a and b under a script of two equal passes over them, the first of them only while no file beside the repo says to skip it.
const twoPasses = repoSeed({ scripts: { test: passesScript([{ state: 'one', skip: 'skip-one' }, { state: 'two' }]) } }, { ...OPTED_IN, ...suites('a', 'b') });

const LEFT_OUT = /^(\d+) suites? and (\d+) packages? were green on exactly this code in the run before, so they are left out$/;
const GREEN_NOW = 'red before, green now with no change: ';

/** The run ran <names>, in that order, ended with <code> and said what it left out: <left>, suites and packages, once for each call of the runner that left any. */
const assertRun = (res, names, code, ...left) => {
  assert.deepStrictEqual(res.ran, names, `the suites that ran, ${said(res)}`);
  assert.strictEqual(res.code, code, `the run's code, ${said(res)}`);
  assert.deepStrictEqual(res.lines.map((line) => line.match(LEFT_OUT)).filter(Boolean).map(([, ...counts]) => counts.map(Number)),
    left, `what it says it left out, ${said(res)}`);
};

/** The script shell says one line that names <named>. */
const assertNames = (res, named) => assert.strictEqual(res.lines.filter((line) => line.startsWith('script-shell: ') && line.includes(named)).length, 1, `one line names ${named}, ${said(res)}`);

/** The seconds a run prints for itself, and the milliseconds the suite record it left holds. */
const secondsOf = (res) => Number(totalsOf(res.out).match(/\((\d+(?:\.\d+)?)s\b/)[1]);
const msOf = (res) => Number(res.record.match(/^ms=(\d+)$/m)[1]);

describe('a full run after one that ended red or was stopped, on the same code', { skip: skipWithoutWrapper() }, () => {
  describe('three suites and two packages, suite b and a suite of package q red and then green, as typed', () => {
    const runs = {};
    let w;
    let tree;
    before(() => {
      w = mkRerunWorld(twoPackages);
      tree = treeHash(w.repo);
      const inP = path.join(w.repo, 'packages', 'p');
      runs.alone = w.npm(['test'], {}, inP);
      runs.aloneAgain = w.npm(['test'], {}, inP);
      w.does('b', RED);
      w.does('q1', RED);
      runs.red = w.npm();
      runs.narrowed = w.call('test/a.test.js');
      runs.own = w.call('', { WORKKIT_TEST_AGAIN: '1' }, 'packages/p');
      w.does('b');
      w.does('q1');
      runs.green = w.workkit();
      runs.held = w.npm();
    });

    test('case 6 for a package\'s own whole run: the next one starts nothing, and says it is the whole package', () => {
      assertRun(runs.alone, ['p'], 0);
      assertRun(runs.aloneAgain, [], 0);
      assertNames(runs.aloneAgain, ': the whole package. Nothing ran.');
    });

    test('case 12: the first run runs everything, a package already green by itself too; the file it was handed, beside the suite record, stays, and no package is handed it', () => {
      assertRun(runs.red, ['a', 'b', 'c', 'p', 'q1', 'q2'], 1);
      assert.ok(runs.red.handed.root, `the test script was handed a file, ${said(runs.red)}`);
      assert.strictEqual(samePath(path.dirname(runs.red.handed.root), path.dirname(w.marker), process.platform), true, `it is beside the suite record, got: ${runs.red.handed.root}`);
      assert.deepStrictEqual([runs.red.handed.p, runs.red.handed.q], ['', ''], 'the root alone was handed it');
      assert.strictEqual(runs.red.kept, true, 'and it is there after a red run');
    });

    test('case 18: a narrowed run and a package\'s own run are handed no file, so what the red run left green runs in them', () => {
      assertRun(runs.narrowed, ['a'], 0);
      assert.strictEqual(runs.narrowed.handed.root, '', 'nothing for the narrowed run');
      assertRun(runs.own, ['p'], 0);
      assert.strictEqual(runs.own.handed.p, '', 'nothing for the package\'s own run');
    });

    test('cases 12 and 16: the next one, typed as workkit test, runs b alone and package q whole; green, the suite record holds the code, and the file is gone', () => {
      assert.strictEqual(runs.red.record, undefined, 'a red run proves nothing');
      assertRun(runs.green, ['b', 'q1', 'q2'], 0, [2, 1]);
      assertRecord(runs.green.record, tree, 'the two runs together are one full green run');
      assert.ok(runs.green.handed.root, `it was handed the file, ${said(runs.green)}`);
      assert.strictEqual(runs.green.kept, false, 'which is gone once the run is green');
    });

    test('case 12: the record\'s ms is the two runs\' together, never the last one\'s alone', () => {
      const seconds = [runs.red, runs.green].map(secondsOf);
      // Each run prints its own seconds rounded to a tenth.
      assert.ok(msOf(runs.green) >= 1000 * (seconds[0] + seconds[1]) - 100, `the runs took ${seconds.join(', ')} s, the record says ${msOf(runs.green)} ms`);
    });

    test('case 12: one more full run on that code is refused by the hold, and nothing runs', () => {
      assertRun(runs.held, [], 1);
      assert.ok(runs.held.err.includes('this tree is already proved'), `the hold's line, ${said(runs.held)}`);
    });

    test('case 14: the run that turned b and q green names them after the totals, and the red one names none', () => {
      const at = runs.green.lines.findLastIndex((line) => TOTALS_LINE.test(line));
      assert.deepStrictEqual(runs.green.lines.slice(at + 1).filter((line) => line.includes(GREEN_NOW)).map((line) => line.trim()),
        [`${GREEN_NOW}test/b.test.js`, `${GREEN_NOW}q`], `after the totals, ${said(runs.green)}`);
      assert.ok(!runs.red.out.includes(GREEN_NOW), `a red one is not named, ${said(runs.red)}`);
    });
  });

  const NO_PID = IS_WINDOWS && 'the pid Git Bash gives a script is no Windows pid';

  /** The run was cut while b ran, not green. */
  const assertCut = (res) => {
    assert.deepStrictEqual(res.ran, ['a', 'b'], `the run was cut at b, ${said(res)}`);
    assert.notStrictEqual(res.code, 0, `a run cut short is not green, ${said(res)}`);
  };

  describe('two suites, b red in every run, or its runner killed while it runs in the first', () => {
    const runs = {};
    before(() => {
      const w = mkRerunWorld(twoSuites);
      w.does('b', IS_WINDOWS ? RED : KILLS);
      runs.cut = w.call();
      w.does('b', writes(path.join(w.repo, 'local.json'), 'changed while it ran\n'), RED);
      runs.whileBuilt = w.call();
      w.does('b', RED);
      w.write('local.json', 'one\n');
      runs.afterBuilt = w.call();
      runs.outside = w.call('', { CLAUDECODE: undefined });
      runs.afterOutside = w.call();
    });

    test('case 15: the runner killed while b runs: the next run leaves a out and runs b', { skip: NO_PID }, () => {
      assertCut(runs.cut);
      assertRun(runs.whileBuilt, ['b'], 1, [1, 0]);
    });

    test('case 13: an ignored root file changed while a red run went, and as it was again before the next: both run next', () => {
      assertRun(runs.whileBuilt, ['b'], 1, [1, 0]);
      assertRun(runs.afterBuilt, ['a', 'b'], 1);
    });

    test('case 17: outside a Claude session the run is whole and handed nothing, and red it ends the file: both run next', () => {
      assertRun(runs.outside, ['a', 'b'], 1);
      assert.strictEqual(runs.outside.handed.root, '', 'no file was handed');
      assertRun(runs.afterOutside, ['a', 'b'], 1);
    });
  });

  test('case 15: a run stopped by TERM while b runs: the next leaves a out and runs b, red, and edits a file of the code and puts it back; both run after that, one line naming the file', { skip: NO_PID }, () => {
    const w = mkRerunWorld(twoSuites);
    w.does('b', STOPS);
    assertCut(w.detached());
    w.does('b', putsBack(path.join(w.repo, 'app.js')), RED);
    assertRun(w.call(), ['b'], 1, [1, 0]);
    w.does('b');
    const last = w.call();
    assertRun(last, ['a', 'b'], 0);
    assertNames(last, 'app.js');
    assertRecord(last.record, treeHash(w.repo), 'a full green run');
  });

  test('a program of the package edited for a second while b ran, then put back with its old time, and the run ended red: both run next', { skip: IS_WINDOWS && 'Windows keeps no mode' }, () => {
    const w = mkRerunWorld(oneProgram);
    const file = path.join(w.repo, 'cli.js');
    fs.chmodSync(file, 0o755);
    w.does('b', `const { mtime } = fs.statSync(${jsPath(file)}); fs.writeFileSync(${jsPath(file)}, '// between'); await new Promise((r) => { setTimeout(r, 1000); }); fs.writeFileSync(${jsPath(file)}, 'one'); fs.utimesSync(${jsPath(file)}, mtime, mtime);`, RED);
    // The same for both runs, since the seal holds it.
    const looks = { WORKKIT_CODE_LOOK_INTERVAL: '50' };
    const red = w.call('', looks);
    assertRun(red, ['a', 'b'], 1);
    assertNames(red, 'cli.js');
    assert.strictEqual(red.kept, false, 'the file of what ended green is gone');
    w.does('b');
    assertRun(w.call('', looks), ['a', 'b'], 0);
  });

  test('case 15: a run killed whole, its supervisor and its script shell first, while b runs, after a took a second: the next leaves a out and runs b, naming it as no red one, and the record\'s ms holds that second', { skip: NO_PID }, () => {
    const w = mkRerunWorld(twoSuites);
    w.does('a', TAKES_A_SECOND);
    w.does('b', w.killsAll);
    assertCut(w.detached());
    w.does('b');
    const next = w.call();
    assertRun(next, ['b'], 0, [1, 0]);
    assert.ok(!next.out.includes(GREEN_NOW), `b never ended red, ${said(next)}`);
    assertRecord(next.record, treeHash(w.repo), 'the two runs together are one full green run');
    // The run prints its own seconds rounded to a tenth.
    assert.ok(msOf(next) >= 1000 * (1 + secondsOf(next)) - 50, `the first run took a second and more, the next ${secondsOf(next)} s, the record says ${msOf(next)} ms`);
  });

  test('two equal passes, the first not started in a red run and started in the next: what it left out may only be green in the second, so that run, green, counts as failed, writes no suite record, ends the file and says so, and the run after it runs both whole', () => {
    const w = mkRerunWorld(twoPasses);
    const skip = path.join(w.out, 'skip-one');
    fs.writeFileSync(skip, '');
    w.does('b', redOn('two'));
    assertRun(w.call(), ['a on two', 'b on two'], 1);
    fs.rmSync(skip);
    w.does('b');
    const doubted = w.call();
    assertRun(doubted, ['b on one', 'a on two', 'b on two'], 1, [1, 0]);
    assert.deepStrictEqual([doubted.record, doubted.kept], [undefined, false], 'no suite record, and no file for the next');
    assertNames(doubted, 'no record was written');
    const whole = w.call();
    assertRun(whole, ['a on one', 'b on one', 'a on two', 'b on two'], 0);
    assertRecord(whole.record, treeHash(w.repo), 'a full green run');
  });
});
