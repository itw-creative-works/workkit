// Tests for one run shared by several computers, on the kit's runner (packages/core/test/run.js, lib/suite-times.js and
// lib/done-suites.js): what one part of it runs, and how many at once; and what this computer's run then leaves out, runs
// by its skipped cases alone or runs whole, by what the others ended (WORKKIT_TEST_DONE). How a computer goes on from a run
// of its own is runner-done.test.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('util');
const {
  describe, test, before, mkTmp, SPAWN_TIMEOUT,
} = require('./lib/harness');
const {
  linesOf, listsOf, marksOf, totalsOf, failuresOf,
} = require('./lib/run-lists');
const { skipWithoutNpm } = require('./lib/core-repo');
const { jsPath, spawnSync } = require('./lib/platform');
const { olderNode } = require('./lib/node-fakes');
const { coreBin } = require('./lib/workkit-bin');
const {
  HARNESS, SUITE, MEET, WATCH_MS, stamped, runEnv, onAccount, timesIn, mkWorld, begun, ranMark, says, packageOf, runUnder, leftOut, greenNow,
} = require('./lib/runner-world');
const {
  addRun, readHead, doneSuites, calledAlike,
} = require('../packages/core/test/lib/done-suites.js');
const { cut } = require('../packages/core/test/lib/suite-times.js');

const SUITE_TIMES = path.join(__dirname, '..', 'packages', 'core', 'test', 'lib', 'suite-times.js');

// The id every computer of one run begins its done file under.
const ID = 'the run';
// The part of a run that one other computer takes whole.
const WHOLE = { index: 1, of: 1, times: {} };
// Another computer's environment: a Node version and a variable this one does not have.
const ELSEWHERE = { FOO: 'there', NODE_OPTIONS: `--require ${jsPath(olderNode('22.22.0'))}` };
// The path from a workspace package's folder to the root.
const UP = '../../';
// A root package.json with workspace packages.
const ROOT = { 'package.json': { name: 'root', private: true, workspaces: ['packages/*'] } };

/** The source of a case, over MEET, that leaves its `word` (ranMark) and then runs `body`; `skip` is its skip value's source. */
const caseOf = (word, {
  title = word, skip = 'false', body = '', prefix = '',
} = {}) => `test(${JSON.stringify(title)}, { skip: ${skip} }, () => {
  ${ranMark(word, prefix)}
  ${body}
});`;

/** A suite over MEET of `cases`, each its source (caseOf). */
const suiteOf = (...cases) => SUITE([MEET, ...cases].join('\n'));

/** A skip value's source: skipped on the computer `there` alone, `prefix` the path from the start folder to the root. */
const skippedThere = (prefix = '') => `seen('${prefix}there') && 'no board'`;

/** The source of a case (caseOf) the computer `there` does not even register, `prefix` as above. */
const notThere = (source, prefix = '') => `if (!seen('${prefix}there')) {\n${source}\n}`;

/** The same files on two computers, each with a root of its own. `there` alone holds the file of that name, by which a suite skips or breaks on it. */
const twoComputers = (files) => {
  const [here, there] = [mkWorld(), mkWorld()];
  here.write(files);
  there.write({ ...files, there: '' });
  return { here, there };
};

/**
 * One part of a run on the computer of the world `there`: `text`, its done file once each of `calls`, runUnder's options, has
 * run there after the one before it, and `ran`, the names all of them left.
 */
const runThere = (there, { part = WHOLE, calls = [{}] } = {}) => {
  const file = begun({ id: ID, root: there.root, part });
  const ran = calls.flatMap((call) => runUnder(there, file, { isNext: true, env: ELSEWHERE, ...call }).ran);
  return { text: fs.readFileSync(file, 'utf8'), ran: ran.sort() };
};

/** The done file of the same run on this computer, its repo at `root`, after it took in each of `texts`. */
const takenIn = ({ root }, ...texts) => {
  const file = begun({ id: ID, root });
  for (const text of texts) assert.notStrictEqual(addRun(file, text), null, `the other computer's run is taken, got: ${text}`);
  return file;
};

/** The run of this computer that is under way in `file`. */
const runHere = (here, file, opts) => runUnder(here, file, { isNext: true, ...opts });

/** The line before a file that runs again whole. */
const wholeAgain = (suite) => `${suite}: a case that was skipped there is red alone, or has another name here, so the whole file runs`;

/** The line before a file that runs whole since `ran` of its cases came back and this computer knows of `known`. */
const unevenThere = (suite, ran, known) => `${suite}: ${ran} case${ran === 1 ? '' : 's'} ran there and ${known} are known here, so the whole file runs`;

/** How often <output> holds <line>. */
const times = (output, line) => linesOf(output).filter((each) => each === line).length;

describe('run.js: one part of a run', () => {
  test('case 1: five test files of 9, 5, 4, 3 and 3 seconds in three parts: each is in exactly one, and no part holds more than 9 seconds', () => {
    const took = {
      'test/a.test.js': 9000, 'test/b.test.js': 5000, 'test/c.test.js': 4000, 'test/d.test.js': 3000, 'test/e.test.js': 3000,
    };
    const parts = [1, 2, 3].map((index) => [...cut(Object.keys(took), { index, of: 3, times: took })]);
    assert.deepStrictEqual(parts.flat().sort(), Object.keys(took), 'each file once');
    const longest = Math.max(...parts.map((names) => names.reduce((sum, name) => sum + took[name], 0)));
    assert.strictEqual(longest, 9000, `the longest part, got: ${JSON.stringify(parts)}`);
  });

  // By the mean, 4.8 s, f and p are the third and the fourth longest, so they fill the third part. Counted as nothing
  // they would come last, beside others; counted as the longest each would have a part of its own. The two suites of p wait
  // for each other, so on 2 processors its own runner takes a part's width too.
  test('case 2: f and the package p have no time beside a, b, the package q, d and the serial e of 9, 5, 4, 3 and 3 seconds: each runs in exactly one of three parts, p whole and two suites at once, and f and p count as the mean', { skip: skipWithoutNpm() }, () => {
    const w = mkWorld();
    const own = ['a', 'b', 'd', 'e', 'f'];
    const beside = (name, other) => says(name, `mark('${name}');
  await t.waitFor(() => assert.ok(seen('${other}'), '${other} never ran beside ${name}'), { timeout: SPAWN_TIMEOUT / 2 });`, UP);
    w.write({
      ...ROOT,
      ...Object.fromEntries(own.map((name) => [`test/${name}${name === 'e' ? '.serial' : ''}.test.js`, says(name)])),
      ...packageOf('p', { p1: beside('p1', 'p2'), p2: beside('p2', 'p1') }),
      ...packageOf('q', { q1: says('q1', '', UP) }),
    });
    const took = {
      'test/a.test.js': 9000, 'test/b.test.js': 5000, 'packages/q': 4000, 'test/d.test.js': 3000, 'test/e.serial.test.js': 3000,
    };
    const opts = { isNext: true, bins: [coreBin()], env: onAccount(mkTmp('runner-account-'), 2) };
    const parts = [1, 2, 3].map((index) => {
      const file = begun({ id: ID, root: w.root, part: { index, of: 3, times: took } });
      const { code, output, ran } = runUnder(w, file, opts);
      assert.strictEqual(code, 0, `part ${index}: exit 0, got: ${output}`);
      const suites = ran.filter((name) => own.includes(name)).length;
      const packages = Number(ran.includes('p1')) + Number(ran.includes('q1'));
      assert.strictEqual(linesOf(output).find(Boolean), `part ${index} of 3: ${suites} of 5 suites and ${packages} of 2 packages`, `part ${index}: its first line, got: ${output}`);
      return ran;
    });
    assert.deepStrictEqual(parts.flat().sort(), ['a', 'b', 'd', 'e', 'f', 'p1', 'p2', 'q1'], 'each once');
    assert.ok(parts.some((ran) => isDeepStrictEqual(ran, ['f', 'p1', 'p2'])), `f and p fill one part, got: ${JSON.stringify(parts)}`);
  });

  describe('a script that starts the runner in the root and in three packages, a test file of 4 minutes in each', () => {
    const w = mkWorld();
    const folders = ['.', 'one', 'two', 'three'];
    const nameOf = (folder) => (folder === '.' ? 'own' : folder);
    const timesOver = (files, ms) => Object.fromEntries(files.map((file) => [file, ms]));
    // What each of `of` parts ran, one start of the runner in each folder of `starts`, by `took`, the times in the order the kit sends them.
    const partsOf = (of, took, starts = folders) => Array.from({ length: of }, (_, i) => {
      const file = begun({ id: ID, root: w.root, part: { index: i + 1, of, times: took } });
      return starts.flatMap((folder) => runUnder(w, file, { isNext: true, cwd: folder }).ran);
    });
    const took = timesOver(folders.map((folder) => path.posix.join(folder, 'test/a.test.js')), 240000);
    before(() => w.write(Object.fromEntries(folders.flatMap((folder) => [
      [path.posix.join(folder, 'package.json'), { name: nameOf(folder), private: true }],
      [path.posix.join(folder, 'test/a.test.js'), says(nameOf(folder), '', folder === '.' ? '' : '../')],
    ]))));

    for (const of of [4, 2]) {
      test(`of ${of} parts each runs ${4 / of}, and no file is in two`, () => {
        const parts = partsOf(of, took);
        assert.deepStrictEqual(parts.map((ran) => ran.length), Array(of).fill(4 / of), JSON.stringify(parts));
        assert.deepStrictEqual(parts.flat().sort(), folders.map(nameOf).sort());
      });
    }

    test('files that have a time and that no start runs, long ones too, take no part away: four test files of one folder are one for each of four parts', () => {
      const more = Object.fromEntries(['b', 'c', 'd'].map((name) => [`one/test/${name}.test.js`, says(name, '', '../')]));
      w.write(more);
      const own = timesOver(['one/test/a.test.js', ...Object.keys(more)], 240000);
      for (const others of [{ 'e2e/x.test.js': 1200000, 'e2e/y.test.js': 1200000 }, { 'one/e2e/x.test.js': 1200000 }]) {
        const parts = partsOf(4, { ...others, ...own }, ['one']);
        assert.deepStrictEqual(parts.map((ran) => ran.length), [1, 1, 1, 1], JSON.stringify(parts));
      }
    });
  });

  // Each of five suites waits until four have started, then stays a moment for a fifth, which a wider run would start beside
  // them. The first whose wait runs out lets the others go, so a narrower run fails by itself after one wait, half of what it has.
  test('case 3: a part on a computer of 2 processors runs four test files at once, the quickest by the times given last, and under --pool=1 one at a time; it keeps no time', () => {
    const waits = (name) => SUITE(`${MEET}
const { waitTimedOut } = require(${JSON.stringify(HARNESS)});
const started = () => fs.readFileSync(path.join(root, 'stamps.txt'), 'utf8').split('\\n').filter((line) => line.startsWith('start')).length;
test('${name}', async (t) => {
  mark('stamps.txt', 'start ${name}\\n');
  t.after(() => mark('over'));
  await t.waitFor(() => assert.ok(started() >= 4 || seen('over'), 'fewer than four ran at once'), { timeout: SPAWN_TIMEOUT / 2 });
  await t.waitFor(() => assert.ok(started() >= 5), { interval: 1, timeout: ${WATCH_MS} }).catch((err) => { if (!waitTimedOut(err)) throw err; });
  mark('stamps.txt', 'end ${name}\\n');
});`);
    const files = ['a', 'b', 'c', 'd', 'e'].map((name) => `test/${name}.test.js`);
    const took = Object.fromEntries(files.map((file, i) => [file, 1000 * (i + 1)]));
    const partOf = (texts, args) => {
      const w = mkWorld();
      const account = mkTmp('runner-account-');
      w.write(texts);
      const { code, output } = runUnder(w, begun({ id: ID, root: w.root, part: { ...WHOLE, times: took } }), { isNext: true, args, env: onAccount(account, 2) });
      assert.strictEqual(code, 0, `${args}: exit 0, got: ${output}`);
      assert.deepStrictEqual(fs.readdirSync(account), [], `${args}: no time kept`);
      return w.read('stamps.txt').split('\n').filter(Boolean);
    };
    const wide = partOf(Object.fromEntries(files.map((file) => [file, waits(path.basename(file, '.test.js'))])), []);
    const atOnce = wide.map((stamp, i) => wide.slice(0, i + 1).reduce((sum, each) => sum + (each.startsWith('start') ? 1 : -1), 0));
    assert.strictEqual(Math.max(...atOnce), 4, `four at the most, got: ${wide}`);
    assert.strictEqual(wide.findLast((stamp) => stamp.startsWith('start')), 'start a', `the quickest starts last, got: ${wide}`);

    const narrow = partOf({ 'test/a.test.js': stamped('a', ['b']), 'test/b.test.js': stamped('b') }, ['--pool=1']);
    assert.deepStrictEqual(narrow, ['start a', 'end a', 'start b', 'end b'], 'under --pool=1');
  });
});

describe('run.js: what ended on another computer', () => {
  test('case 4: two parts ran in another folder, environment and Node version, a and c green and b red: here a and c are left out, and b runs whole and is named as green now', (t) => {
    const { here, there } = twoComputers({
      'test/a.test.js': says('a'),
      'test/b.test.js': suiteOf(caseOf('b1'), caseOf('b2', { body: "assert.ok(!seen('there'), 'breaks there');" })),
      'test/c.test.js': says('c'),
    });
    const took = { 'test/a.test.js': 3000, 'test/b.test.js': 2000, 'test/c.test.js': 1000 };
    const parts = [1, 2].map((index) => runThere(there, { part: { index, of: 2, times: took } }));
    assert.deepStrictEqual(parts.flatMap(({ ran }) => ran).sort(), ['a', 'b1', 'b2', 'c'], 'the two parts ran all of it there');

    // The other computer's clock is an hour ahead, so an end there reads as one still to come.
    const { now } = Date;
    t.mock.method(Date, 'now', () => now() - 3_600_000);
    const file = takenIn(here, ...parts.map(({ text }) => text));
    assert.strictEqual(readHead(file).ms, 0, 'the runs there took no time of this computer\'s');
    const { code, output, ran, said } = runHere(here, file);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, said], [['b1', 'b2'], leftOut(2, 0)], `b alone, both its cases, got: ${output}`);
    assert.deepStrictEqual(greenNow(output), ['test/b.test.js'], `b named after the totals, got: ${output}`);
  });

  test('case 4: a run in inner/ is known here by that folder, the root here named through a link: inner/ leaves its suite out, and the root still runs its own of the same name, red there', () => {
    const { here, there } = twoComputers({
      'inner/package.json': { name: 'inner', private: true },
      'inner/test/a.test.js': says('inner', '', '../'),
      'test/a.test.js': says('outer', "assert.ok(!seen('there'), 'breaks there');"),
    });
    const { text } = runThere(there, { calls: [{}, { cwd: 'inner' }] });
    const link = path.join(mkTmp('runner-link-'), 'repo');
    // A junction on Windows, which needs no privilege; elsewhere the type is ignored.
    fs.symlinkSync(here.root, link, 'junction');
    const file = takenIn({ root: link }, text);
    const outer = runHere(here, file);
    assert.deepStrictEqual([outer.code, outer.ran, outer.said], [0, ['outer'], null], `the run in the root, got: ${outer.output}`);
    const inner = runHere(here, file, { cwd: 'inner' });
    assert.deepStrictEqual([inner.code, inner.ran, inner.said], [0, [], leftOut(1, 0)], `the run in inner/, got: ${inner.output}`);
  });

  // Read as a pattern, `reads a[0].b` would match the third case and not itself; matched as a part, it would match the second.
  test('case 5: of a file of five cases one and a describe of two were skipped there: those three alone run here, a case skipped here too is named, and no kept time changes', () => {
    const { here, there } = twoComputers({
      'package.json': { name: 'timed', private: true },
      'test/a.test.js': suiteOf(
        caseOf('skipped', { title: 'reads a[0].b', skip: skippedThere() }),
        caseOf('longer', { title: 'reads a[0].b twice' }),
        caseOf('alike', { title: 'reads a0xb' }),
        `describe('packs [x.y]', { skip: ${skippedThere()} }, () => {`,
        caseOf('first'),
        caseOf('second'),
        '});',
      ),
      'test/b.test.js': says('b'),
      'test/c.test.js': suiteOf(caseOf('c'), caseOf('parks', { skip: "'no board anywhere'" })),
    });
    const { text, ran: ranThere } = runThere(there);
    assert.deepStrictEqual(ranThere, ['alike', 'b', 'c', 'longer'], 'what ran there');

    const account = mkTmp('runner-account-');
    const kept = path.join(timesIn(account), 'timed.json');
    const took = { 'test/a.test.js': 123456, 'test/b.test.js': 234567, 'test/c.test.js': 345678 };
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    fs.writeFileSync(kept, JSON.stringify(took));
    const { code, output, ran, said } = runHere(here, takenIn(here, text), { env: onAccount(account) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, said], [['first', 'second', 'skipped'], leftOut(1, 0)], `the three alone, got: ${output}`);
    const lines = linesOf(output);
    assert.strictEqual(lines[lines.indexOf(said) + 1], '2 suites run only the cases that were skipped there', `the line after what is left out, got: ${output}`);
    assert.deepStrictEqual(listsOf(output).filter((line) => line.includes('⊘')), ['  ⊘ test/c.test.js › parks: no board anywhere'], `the skips named, got: ${output}`);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(kept, 'utf8')), took, 'the kept times');
  });

  test('case 6: a case skipped there is red alone and green after the one before it: the whole file runs once, after its line, and is green; red both times, it is red once in the totals', () => {
    const { here, there } = twoComputers({
      'test/a.test.js': suiteOf(
        'let ready = false;',
        caseOf('readies', { body: 'ready = true;' }),
        caseOf('leans', { skip: skippedThere(), body: "assert.ok(ready && !seen('broken'), 'not ready');" }),
      ),
    });
    const { text } = runThere(there);

    const green = runHere(here, takenIn(here, text));
    assert.strictEqual(green.code, 0, `green in the whole file: exit 0, got: ${green.output}`);
    assert.deepStrictEqual(green.ran, ['leans', 'leans', 'readies'], `alone, then the whole file once, got: ${green.output}`);
    const lines = linesOf(green.output);
    const [line, heading] = [lines.indexOf(wholeAgain('test/a.test.js')), lines.findIndex((each) => each.startsWith('▶ test/a.test.js'))];
    assert.ok(line >= 0 && line < heading, `the line before the file, got: ${green.output}`);
    assert.deepStrictEqual(marksOf(green.output), ['✓ readies', '✓ leans'], `the second result alone prints, got: ${green.output}`);
    assert.match(totalsOf(green.output), /^2 passed, 0 failed \(/, `and alone counts, got: ${green.output}`);

    here.write({ broken: '' });
    const red = runHere(here, takenIn(here, text));
    assert.strictEqual(red.code, 1, `red both times: exit 1, got: ${red.output}`);
    assert.deepStrictEqual(red.ran, ['leans', 'leans', 'readies'], `alone, then the whole file once, got: ${red.output}`);
    assert.match(totalsOf(red.output), /^1 passed, 1 failed \(/, `red once, got: ${red.output}`);
    assert.strictEqual(failuresOf(red.output).split('test/a.test.js › leans').length - 1, 1, `named once, got: ${red.output}`);
  });

  test('case 7: a skipped case whose name holds the folder it runs in, beside one that is found, and one inside a running test: each whole file runs', () => {
    const { here, there } = twoComputers({
      'test/a.test.js': suiteOf(
        caseOf('plain'),
        caseOf('found', { skip: skippedThere() }),
        `test('reads ' + root, { skip: ${skippedThere()} }, () => { ${ranMark('path')} });`,
      ),
      'test/b.test.js': suiteOf(`test('outer', async (t) => {
  ${ranMark('outer')}
  await t.test('inner', { skip: ${skippedThere()} }, () => { ${ranMark('inner')} });
});`),
    });
    const { text, ran: ranThere } = runThere(there);
    assert.deepStrictEqual(ranThere, ['outer', 'plain'], 'what ran there');
    const { code, output, ran } = runHere(here, takenIn(here, text));
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([...new Set(ran)], ['found', 'inner', 'outer', 'path', 'plain'], `every case ran, got: ${output}`);
    assert.deepStrictEqual(['test/a.test.js', 'test/b.test.js'].map((suite) => times(output, wholeAgain(suite))), [1, 1], `each file's line, once, got: ${output}`);
  });

  test('case 8: the package p skipped one case there and never registered another, and q, green there, never registered one either: both run here, the skipped case alone and the two files whole, and the root keeps no time of them', { skip: skipWithoutNpm() }, () => {
    const { here, there } = twoComputers({
      ...ROOT,
      'test/r.test.js': says('r'),
      ...packageOf('p', {
        x: suiteOf(caseOf('one', { prefix: UP }), caseOf('two', { prefix: UP, skip: skippedThere(UP) })),
        y: says('three', '', UP),
        z: suiteOf(caseOf('four', { prefix: UP }), notThere(caseOf('five', { prefix: UP }), UP)),
      }),
      ...packageOf('q', { q: suiteOf(caseOf('six', { prefix: UP }), notThere(caseOf('seven', { prefix: UP }), UP)) }),
    });
    const bins = [coreBin()];
    const { text, ran: ranThere } = runThere(there, { calls: [{ bins }] });
    assert.deepStrictEqual(ranThere, ['four', 'one', 'r', 'six', 'three'], 'what ran there');
    const account = mkTmp('runner-account-');
    const env = onAccount(account);
    for (const cwd of ['packages/p', 'packages/q']) {
      const known = here.run([], { cwd, env });
      assert.strictEqual(known.code, 0, `${cwd}: its own run, which counts its cases, got: ${known.output}`);
    }
    const { code, output, ran, said } = runHere(here, takenIn(here, text), { bins, env });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, said], [['five', 'four', 'seven', 'six', 'two'], leftOut(1, 0)], `the one case and the two files, got: ${output}`);
    assert.deepStrictEqual(['p', 'q'].map((name) => times(output, `▶ ${name}: npm test`)), [1, 1], `both packages ran, got: ${output}`);
    assert.deepStrictEqual(fs.readdirSync(timesIn(account)).sort(), ['p.json', 'q.json'], 'the packages\' own times alone');
  });

  // What the session's machine never registers it cannot name either: this computer sees it by the count its last whole run of the file left.
  test('another number of cases ran there than this computer counted: a and f, green there and red in their last run here, and b, a case of it skipped there, run whole after one line each; c, all its skipped ones back, and d, never counted, do not; e, a case taken out since, and g, two added, do once', () => {
    const [e1, g1, g4] = [caseOf('e1'), caseOf('g1'), notThere(caseOf('g4'))];
    const { here, there } = twoComputers({
      'package.json': { name: 'timed', private: true },
      'test/a.test.js': suiteOf(caseOf('a1'), caseOf('a2', { body: "if (seen('dies')) process.exit(3);" }), notThere(caseOf('a3'))),
      // The nested case has the bare name of the skipped one, by which Node runs it too: it ran there already, so it counts once.
      'test/b.test.js': suiteOf(
        caseOf('b1', { title: 'works', skip: skippedThere() }),
        "describe('nested', () => {",
        caseOf('b2', { title: 'works' }),
        '});',
        notThere(caseOf('b3')),
      ),
      'test/c.test.js': suiteOf(
        caseOf('c1'),
        `describe('packs', { skip: ${skippedThere()} }, () => {`,
        caseOf('c2'),
        caseOf('c3'),
        caseOf('c4'),
        '});',
        caseOf('parks', { skip: "'no board anywhere'" }),
      ),
      'test/d.test.js': suiteOf(caseOf('d1'), notThere(caseOf('d2'))),
      'test/e.test.js': suiteOf(e1),
      'test/f.test.js': suiteOf(`test('f1', async (t) => {
  ${ranMark('f1')}
  assert.ok(!seen('dies'));
  await t.test('inner', () => {});
});`, notThere(caseOf('f2'))),
      'test/g.test.js': suiteOf(g1, caseOf('g2'), caseOf('g3'), g4),
    });
    const { text, ran: ranThere } = runThere(there);
    assert.deepStrictEqual(ranThere, ['a1', 'a2', 'b2', 'c1', 'd1', 'e1', 'f1', 'g1', 'g2', 'g3'], 'what ran there');

    const account = mkTmp('runner-account-');
    const env = onAccount(account);
    const now = here.read('test/g.test.js');
    here.write({ 'test/e.test.js': suiteOf(e1, caseOf('e2')), 'test/g.test.js': suiteOf(g1, g4) });
    const counted = here.run(['a', 'b', 'c', 'e', 'f', 'g'].map((name) => `test/${name}.test.js`), { env });
    assert.strictEqual(counted.code, 0, `the run that counts them: exit 0, got: ${counted.output}`);
    // The process of a gone after two of its three cases, and f red before its case inside the first: neither says how many it has.
    here.write({ 'test/e.test.js': suiteOf(e1), 'test/g.test.js': now, dies: '' });
    const red = here.run(['test/a.test.js', 'test/f.test.js'], { env });
    assert.match(totalsOf(red.output), /^1 passed, 2 failed \(/, `a dies and f is red, got: ${red.output}`);
    fs.rmSync(path.join(here.root, 'dies'));
    const kept = JSON.parse(fs.readFileSync(path.join(timesIn(account), 'timed.json'), 'utf8'));
    assert.deepStrictEqual(['a', 'b', 'c', 'e', 'f', 'g'].filter((name) => !Number.isFinite(kept[`test/${name}.test.js`])), [], 'each time stays a number of its own, as an older runner reads it');

    const file = takenIn(here, text);
    const { code, output, ran, said } = runHere(here, file, { env });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, said], [['a1', 'a2', 'a3', 'b1', 'b1', 'b2', 'b2', 'b3', 'c2', 'c3', 'c4', 'e1', 'f1', 'f2', 'g1', 'g2', 'g3', 'g4'], leftOut(1, 0)], `all but c and d whole, got: ${output}`);
    assert.match(totalsOf(output), /^17 passed, 0 failed, 1 case skipped \(/, `each whole file counts once, got: ${output}`);
    assert.deepStrictEqual(linesOf(output).filter((line) => /^test\/\w\.test\.js: /.test(line)).sort(), [
      unevenThere('test/a.test.js', 2, 3), unevenThere('test/b.test.js', 2, 3), unevenThere('test/e.test.js', 1, 2),
      unevenThere('test/f.test.js', 2, 3), unevenThere('test/g.test.js', 3, 2),
    ], `one line for each, got: ${output}`);

    const next = runUnder(here, file, { env });
    assert.deepStrictEqual([next.code, next.ran, next.said], [0, [], leftOut(6, 0)], `the next run: only c, which still skips a case, starts, got: ${next.output}`);
  });

  test('case 9: the run there started the runner twice in one folder, its environment alone changed between: nothing is left out here', () => {
    const { here, there } = twoComputers({ 'test/a.test.js': says('a'), 'test/b.test.js': says('b') });
    const { text } = runThere(there, { calls: [{}, { env: { ...ELSEWHERE, FOO: 'there again' } }] });
    const { code, output, ran, said } = runHere(here, takenIn(here, text));
    assert.deepStrictEqual([code, ran, said], [0, ['a', 'b'], null], `both ran, got: ${output}`);
  });

  // What the runner asks and notes, with no suite started: a call that begins after the first cannot take back what that one left out.
  test('case 9: the run there started the runner once and this one starts it twice, a skipped case alone to go by: the first call takes that case, the second the whole file, and the run counts as one that called alike', () => {
    const file = 'test/a.test.js';
    const [here, there] = [mkTmp('runner-here-'), mkTmp('runner-there-')].map((root) => ({ root, filter: null }));
    const theirs = begun({ id: ID, root: there.root, part: WHOLE });
    doneSuites(theirs, there).note('suite', file, 'skips', ['parks']);
    const ours = takenIn(here, fs.readFileSync(theirs, 'utf8'));
    assert.deepStrictEqual([1, 2].map(() => doneSuites(ours, here).casesOf(file)), [['parks'], null], 'the two calls');
    assert.strictEqual(calledAlike(ours), true);
  });

  test('case 9: a run under another id, one with no end in it and an empty text: addRun answers null, and the file is as it was', () => {
    const { here, there } = twoComputers({ 'test/a.test.js': says('a') });
    const { text } = runThere(there);
    const unended = fs.readFileSync(begun({ id: ID, root: there.root, part: WHOLE }), 'utf8');
    for (const [what, id, given] of [['another id', 'another run', text], ['no end', ID, unended], ['empty', ID, '']]) {
      const file = begun({ id, root: here.root });
      const before = fs.readFileSync(file, 'utf8');
      assert.strictEqual(readHead(file).id, id, `${what}: the head's id`);
      assert.strictEqual(addRun(file, given), null, what);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), before, `${what}: the file`);
    }
  });
});

describe('suite-times.js: the times of a monorepo root', () => {
  test('case 10: a green run of a root with the packages a and b: timesOf, null before it, answers each package\'s time under its folder beside the root\'s own suite\'s', { skip: skipWithoutNpm() }, () => {
    const w = mkWorld();
    w.write({
      ...ROOT, 'test/r.test.js': says('r'), ...packageOf('a', { a: says('a', '', UP) }), ...packageOf('b', { b: says('b', '', UP) }),
    });
    const env = onAccount(mkTmp('runner-account-'));
    const kept = () => {
      const asks = `console.log(JSON.stringify(require(${jsPath(SUITE_TIMES)}).timesOf(${jsPath(w.root)})))`;
      const { stdout, stderr } = spawnSync(process.execPath, ['-e', asks], { env: runEnv(w.home, env), encoding: 'utf8', timeout: SPAWN_TIMEOUT });
      assert.notStrictEqual(stdout, '', `timesOf answers, got: ${stderr}`);
      return JSON.parse(stdout);
    };
    assert.strictEqual(kept(), null, 'before any run');
    const { code, output } = w.run([], { bins: [coreBin()], env });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const after = kept();
    assert.deepStrictEqual(Object.keys(after).sort(), ['packages/a', 'packages/b', 'test/r.test.js'], 'each by its name');
    assert.deepStrictEqual(Object.values(after).filter((ms) => !(ms > 0)), [], `each a time, got: ${JSON.stringify(after)}`);
  });
});
