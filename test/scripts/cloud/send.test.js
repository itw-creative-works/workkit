// Tests for a test run that goes to cloud sessions, from end to end (workflow/cloud/send.js, through npm's script shell):
// what ran there and what runs here afterwards, what the record says, every way a part does not come back, and what the
// run leaves. The home repo is a bare repo on the disk, the task's address a small server, and each session the kit's own
// program in a clone (test/lib/cloud-world.js). Where a run goes is where.test.js's, what goes up parcel.test.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, before, after, mkTmp, SPAWN_TIMEOUT, waitTimedOut,
} = require('../../lib/harness');
const {
  IS_WINDOWS, RUN_JS, jsPath, skipWithoutCaughtSignal, skipWithoutModes,
} = require('../../lib/platform');
const { gitIn, initRepo, writeAt } = require('../../lib/git-repo');
const { cacheBase } = require('../../lib/workflow-home');
const { skipWithoutNpm } = require('../../lib/core-repo');
const {
  skipWithoutWrapper, assertRecord, wireShell, scratchNpmrc, EXE_CLAUDE_HOME,
} = require('../../lib/script-shell');
const { treeHash } = require('../../lib/suite-record');
const { STAYS } = require('../../lib/supervise');
const { listsOf, marksOf } = require('../../lib/run-lists');
const {
  cloudWorld, each, sentAlone, said, gitEnv, hooksOf, TELLING_HOOK, editingGh, holdAsk, holdPush,
  kitWithOther, RUNS, NEVER_STARTS, NEVER_ENDS, GARBLES, HANGS, refuses, MINUTE_MS,
} = require('../../lib/cloud-world');

const [A, B, C] = ['a', 'b', 'c'].map((name) => `test/${name}.test.js`);
/** `tests.cloud` of a computer where a run of 2 minutes is a long one already, so one of a few short suites goes. */
const LONG_FROM_2 = { minutes: 2 };
/** Suites of one case each, named by its letter, two of them just long enough for a part of their own. */
const TWO = { suites: { [A]: ['a'], [B]: ['b'] }, times: { fixture: each([A, B], 4.5) }, cloud: LONG_FROM_2 };
const ONE = { suites: { [A]: ['a'] }, times: { fixture: each([A], 3) }, cloud: LONG_FROM_2 };

/** The cases of each suite of <files> in the package <name>: its letter after the package's name. */
const inPackage = (name, files) => Object.fromEntries(files.map((file) => [`packages/${name}/${file}`, [`${name} ${path.basename(file)[0]}`]]));
/** A test script that starts no runner of the kit's: it writes `own <there|here>` to the world's `ran` file. */
const OWN_RUNNER = `const { out } = require('./world.json');
const where = process.env.CLAUDE_CODE_REMOTE === 'true' ? 'there' : 'here';
require('fs').appendFileSync(require('path').join(out, 'ran'), \`own \${where}\\n\`);\n`;

const LEFT_OUT = /were green on exactly this code in the run before, so they are left out$/;

/** The lines by which <res> says that part <index> of <of> did not come back. */
const lostLines = (res, index, of) => res.cloud.filter((line) => line.startsWith(`cloud: part ${index} of ${of} `));
/** The lines by which something runs here, or stays here, for a cause. */
const causeLines = (res) => res.cloud.filter((line) => /, so .+ here$/.test(line));
/** The lines that say why a green run has no record. */
const whyNoRecord = (res) => res.lines.filter((line) => line.startsWith('script-shell: ') && line.includes('no record was written'));
/** Nothing of <w>'s run went up or was started, and the hour has no start of it. */
const assertNothingSent = (w, res) => assert.deepStrictEqual([w.branches(), w.starts, w.hourStarts()], [['main'], [], 0], said(res));
/** The lines among <lines> on the end of the `afterCloudTest` command, the one that names it as it starts aside. */
const hookEnds = (lines) => lines.filter((line) => line.includes('afterCloudTest') && !line.includes('[1/1]'));
/** What each `afterCloudTest` of <w> was told and saw. */
const hooksTold = (w) => w.linesIn('hook').map((line) => JSON.parse(line));
/** A full run of <w>, and `looks(t)`, over once a look at the home repo that began after the call is over too, or the run is. */
const watchedRun = (w) => {
  const trace = path.join(w.out, 'git-trace');
  const begun = () => (fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').split('git ls-remote ').length : 0);
  const call = w.call('', { vars: { GIT_TRACE: trace } });
  const looks = (t) => {
    const before = begun();
    return t.waitFor(() => assert.ok(begun() > before + 1 || call.isOver(), 'it goes on looking'), { timeout: SPAWN_TIMEOUT });
  };
  return { call, looks };
};

/** What the sessions of <w> took: the ms of each test file there, by its name, and of all their parts together, each from its runner's first start to its last end. */
const tookThere = (w) => {
  const parts = w.endsThere().map((text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line)));
  const ofPart = (lines) => Math.max(...lines.filter(({ end }) => end).map(({ at }) => at)) - Math.min(...lines.filter(({ start }) => start).map(({ at }) => at));
  return {
    files: Object.fromEntries(parts.flat().filter(({ kind, ms }) => kind === 'suite' && ms > 0).map(({ name, ms }) => [name, ms])),
    parts: parts.reduce((sum, lines) => sum + ofPart(lines), 0),
  };
};
/** Those of <times>, the ones <w> was made with, that it still keeps as they were: each a package's name and a file. */
const stillKept = (w, times) => Object.entries(times).flatMap(([name, files]) => Object.keys(files).filter((file) => w.kept(name)[file] === files[file] * MINUTE_MS).map((file) => `${name} ${file}`));
/** <w> keeps the time of its last full run, which had been <before> minutes, and of no package's own run. */
const assertFullRunKept = (w, before) => {
  const { '': ms, ...packages } = w.keptRuns();
  assert.ok(ms > 0 && ms !== before * MINUTE_MS, `the full run has a new time, got: ${ms}`);
  assert.deepStrictEqual(packages, {}, 'and no package\'s run has one');
};

/** What a run needs whose script has npm start the packages: npm on <w>'s computer starts the kit's script shell for each, as `workkit setup` leaves it. */
const npmVars = (w) => ({ NPM_CONFIG_USERCONFIG: scratchNpmrc(wireShell(w.machine.workflowHome)), ...(IS_WINDOWS ? { WORKKIT_CLAUDE_HOME: EXE_CLAUDE_HOME } : {}) });

// Each case waits on a computer, a home repo and a server of its own, so four wait at once, in each describe inside it too. On
// Windows two, where the many programs of more at once each take three times as long as alone.
describe('a test run that goes to cloud sessions', { skip: skipWithoutWrapper(), concurrency: IS_WINDOWS ? 2 : 4 }, () => {
  describe('a full run in three parts, all green there, and a narrowed one beside it that ends green here while it waits', () => {
    let w;
    let res;
    let beside;
    before(async () => {
      w = await cloudWorld({
        suites: { [A]: ['a'], [B]: ['b'], [C]: ['c'] },
        times: { fixture: each([A, B, C], 9) },
        onStart: () => { if (w.starts.length === 3) beside = w.test(`${C} --local`, { isBeside: true }); },
      });
      res = await w.test();
      beside = await beside;
    });
    after(() => w.end());

    test('case 22: each part\'s output prints, nothing of it runs here, the suite record holds the tree, exit 0, and the home repo has no branch of it', () => {
      assert.deepStrictEqual([res.code, w.starts.toSorted()], [0, ['1/3', '2/3', '3/3']], said(res));
      assert.deepStrictEqual(marksOf(res.out).toSorted(), ['✓ a', '✓ b', '✓ c'], said(res));
      for (const index of [1, 2, 3]) assert.ok(res.cloud.includes(`cloud: part ${index} of 3: https://claude.ai/code/session_0${index}`), `a person can look at part ${index}, ${said(res)}`);
      assert.strictEqual(res.cloud.filter((line) => /^cloud: 3 parts back in .+: 3 test files green\b/.test(line)).length, 1, said(res));
      assertRecord(res.record, treeHash(w.repo), 'a full green run');
      assert.deepStrictEqual(w.branches(), ['main']);
    });

    // A red one takes the full run's green end its word (again.test.js).
    test('the one beside it takes nothing from it: its own case is the only one that ran here', () => {
      assert.strictEqual(beside.code, 0, said(beside));
      assert.deepStrictEqual(w.linesIn('ran').sort(), ['a there', 'b there', 'c here', 'c there'], said(res));
    });
  });

  // The clock there goes 600 times as fast, so no time of there can be taken for one of here.
  describe('the times of a full run in two parts that ends green: a file green there, one with a case that skipped there, and one red there alone', () => {
    let w;
    let res;
    let took;
    let there;
    before(async () => {
      w = await cloudWorld({
        suites: { [A]: ['a'], [B]: ['b', ['parked', 'there']], [C]: ['c'] },
        times: { fixture: each([A, B, C], 4.5) },
        cloud: LONG_FROM_2,
        fasterThere: 600,
      });
      w.red('c there');
      const from = Date.now();
      res = await w.test();
      took = Date.now() - from;
      there = tookThere(w);
    });
    after(() => w.end());

    test('case 59: the file that was green there is kept with its time from there, and the one that ran here with its own', () => {
      assert.deepStrictEqual([res.code, w.starts.length, res.ran], [0, 2, ['a there', 'b there', 'c here', 'c there', 'parked here']], said(res));
      assert.ok(there.files[A] > 0, `a has a time there, got: ${JSON.stringify(there)}`);
      assert.strictEqual(w.kept()[A], there.files[A]);
      const own = w.kept()[C];
      assert.ok(own > 0 && own <= took, `c: ${own} ms are kept, the whole run took ${took} here, and c ${there.files[C]} there`);
    });

    test('case 60: the file whose skipped case alone ran here is kept with its time from there and that case\'s here added', () => {
      const own = w.kept()[B] - there.files[B];
      assert.ok(own > 0 && own <= took, `b: ${w.kept()[B]} ms are kept, ${there.files[B]} of them from there; the whole run took ${took} here`);
    });

    test('case 61: the full run\'s time is kept: what ran here, and both parts\' own', () => {
      const own = w.keptRuns()[''] - there.parts;
      assert.ok(own > 0 && own <= took, `${JSON.stringify(w.keptRuns())} is kept: ${own} ms over the parts', which took ${there.parts} there; the whole run took ${took} here`);
    });
  });

  test('case 62: a suite kept at 30 minutes, as its last whole run is, that takes less by now, run twice under `busy` on a quiet computer: the first run goes, and the second stays with no line', async (t) => {
    const w = await cloudWorld({ suites: { [A]: ['a'] }, times: { fixture: { [A]: 30 } }, cloud: { when: 'busy' } });
    t.after(w.end);
    w.lastTook({ '': 30 });
    const first = await w.test();
    assert.deepStrictEqual([first.code, first.ran, w.starts], [0, ['a there'], ['1/1']], said(first));
    w.write('app.js', 'two\n');
    const second = await w.test();
    assert.deepStrictEqual([second.code, second.ran, second.cloud, w.starts], [0, ['a here'], [], ['1/1']], said(second));
  });

  test('case 63: a session with an older runner, whose lines tell no time: the run ends green and recorded as ever, and the kept times of its file and of the full run stand', async (t) => {
    const w = await cloudWorld({
      ...ONE,
      files: {
        'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { test: 'node core/bin/workkit.js test && node older.js' }, devDependencies: { 'workkit-core': 'file:core' } })}\n`,
        'older.js': `const fs = require('fs');
const file = process.env.WORKKIT_TEST_DONE;
if (process.env.CLAUDE_CODE_REMOTE === 'true') {
  const lines = fs.readFileSync(file, 'utf8').split('\\n').filter(Boolean).map((line) => JSON.parse(line));
  fs.writeFileSync(file, lines.map(({ ms, ...line }) => JSON.stringify(line) + '\\n').join(''));
}\n`,
      },
    });
    t.after(w.end);
    w.lastTook({ '': 4 });
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran], [0, ['a there']], said(res));
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
    assert.deepStrictEqual([w.kept(), w.keptRuns()], [{ [A]: 3 * MINUTE_MS }, { '': 4 * MINUTE_MS }]);
  });

  test('cases 23 and 61: a narrowed run of two files in a package\'s folder: the session runs those two alone, the package record names them, their times alone are kept, and the same command again is already green', async (t) => {
    const times = { p: each([A, B, C], 3) };
    const w = await cloudWorld({
      suites: Object.fromEntries([[A, 'a'], [B, 'b'], [C, 'c']].map(([file, name]) => [`packages/p/${file}`, [name]])),
      times,
      cloud: LONG_FROM_2,
    });
    t.after(w.end);
    const words = `${A} ${B}`;
    const res = await w.test(words, { dir: 'packages/p' });
    assert.deepStrictEqual([res.code, res.ran, w.starts], [0, ['a there', 'b there'], ['1/1']], said(res));
    assert.strictEqual(res.packaged?.length, 1, said(res));
    assert.deepStrictEqual(res.packaged[0].split(/[ \t]/).slice(1, 4), ['packages/p', A, B], 'the record names the two');
    assert.deepStrictEqual([stillKept(w, times), w.keptRuns()], [[`p ${C}`], {}], 'the two have new times, and no whole run of the package has one');
    const again = await w.test(words, { dir: 'packages/p' });
    assert.deepStrictEqual([again.code, again.ran, w.starts.length], [0, [], 1], said(again));
    assert.ok(again.lines.some((line) => line.includes('already green on exactly this code')), said(again));
  });

  describe('a full run, green here, with a case that skips there alone, one that skips on both, and a file red there alone', () => {
    const [PART, NEVER, SHAKY] = ['part', 'never', 'shaky'].map((name) => `test/${name}.test.js`);
    let w;
    let res;
    before(async () => {
      w = await cloudWorld({
        suites: { [PART]: ['one', ['two', 'there'], 'three'], [NEVER]: [['never', 'always'], 'other'], [SHAKY]: ['shaky'] },
        times: { fixture: each([PART, NEVER, SHAKY], 3) },
        cloud: LONG_FROM_2,
      });
      w.red('shaky there');
      res = await w.test();
    });
    after(() => w.end());

    test('case 24: the case that skipped there alone runs here, no other of its file does, and the record is written; the one that skips on both is named', () => {
      assert.deepStrictEqual(res.ran.filter((line) => !line.startsWith('shaky')), ['one there', 'other there', 'three there', 'two here'], said(res));
      assert.strictEqual(res.code, 0, said(res));
      assertRecord(res.record, treeHash(w.repo), 'what ran there and what ran here are one full green run');
      assert.ok(listsOf(res.out).some((line) => line.includes('never: on no machine')), `the skip is named after the totals, ${said(res)}`);
      assert.match(res.cloud.at(-1), /^cloud: 1 part back in .+: 0 test files green, 1 red, 2 with skipped cases\. The 1 red and the 2 skipped cases run here now$/, said(res));
    });

    test('case 25: the file that was red there and is green here is named after the totals, and holds no record up', () => {
      assert.deepStrictEqual(res.ran.filter((line) => line.startsWith('shaky')), ['shaky here', 'shaky there'], said(res));
      assert.ok(listsOf(res.out).includes(`red before, green now with no change: ${SHAKY}`), said(res));
      assertRecord(res.record, treeHash(w.repo), 'the last word is this computer\'s');
    });
  });

  test('case 26: a file red in both places: a full run ends 1 with no record, and the next one runs that file alone, here, with no start', async (t) => {
    const times = { fixture: each([A, B], 3) };
    const w = await cloudWorld({ suites: { [A]: ['a'], [B]: ['b'] }, times, cloud: LONG_FROM_2 });
    t.after(w.end);
    w.red('b there', 'b here');
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran, res.record], [1, ['a there', 'b here', 'b there'], undefined], said(res));
    assert.deepStrictEqual(stillKept(w, times), [`fixture ${B}`], 'the red one keeps the time it had, by which the next run is a long one');
    // One stopped while it reads what that one left, before its script starts, takes nothing of it.
    w.haltNext();
    const halted = await w.test();
    assert.deepStrictEqual([halted.code, halted.ran], [143, []], said(halted));
    w.red();
    const next = await w.test();
    assert.deepStrictEqual([next.code, next.ran, w.starts], [0, ['b here'], ['1/1']], said(next));
    assert.deepStrictEqual([next.cloud.length, causeLines(next).length], [1, 1], `one line says why it stays, ${said(next)}`);
    assertRecord(next.record, treeHash(w.repo), 'the two runs are one full green run');
  });

  test('cases 26 and 31: a narrowed run from the owner\'s own terminal, no Claude session: what was green there is left out here, the red file runs again, and no file of the run is left', async (t) => {
    const w = await cloudWorld({ suites: { [A]: ['a'], [B]: ['b'], [C]: ['c'] }, times: { fixture: each([A, B, C], 3) }, cloud: LONG_FROM_2 });
    t.after(w.end);
    w.red('b there', 'b here');
    // One typed as a path of this computer, which no session has.
    const res = await w.test(`${jsPath(path.join(w.repo, A))} ${B}`, { vars: { CLAUDECODE: undefined } });
    assert.deepStrictEqual([res.code, res.ran], [1, ['a there', 'b here', 'b there']], said(res));
    assert.strictEqual(res.lines.filter((line) => LEFT_OUT.test(line)).length, 1, said(res));
    const markers = fs.readdirSync(w.machine.workflowHome, { recursive: true }).map(String).filter((name) => name.endsWith('.done'));
    assert.deepStrictEqual([fs.readdirSync(w.machine.tmp), markers], [[], []], 'nothing in the temp folder, and nothing for a root run to go on from');
  });

  test('case 27: a 429 for the second part: its line says when to try again, its file runs here, and the record is written; case 35: an `afterCloudTest` command that exits 1 is one line and changes nothing', async (t) => {
    const w = await cloudWorld({ ...TWO, answers: (index) => (index === 2 ? refuses(429, { 'retry-after': '1200' }) : RUNS), hooks: hooksOf('exit 1') });
    t.after(w.end);
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran.map((line) => line.split(' ')[0]), res.ran.map((line) => line.split(' ')[1]).toSorted()], [0, ['a', 'b'], ['here', 'there']], said(res));
    const lost = lostLines(res, 2, 2);
    assert.strictEqual(lost.length, 1, said(res));
    assert.ok(lost[0].includes('try again in 20 min') && lost[0].includes('so its test files run here'), lost[0]);
    assertRecord(res.record, treeHash(w.repo), 'what ran there and what ran here are one full green run');
    assert.strictEqual(hookEnds(res.lines).length, 1, `one line on the failed command, ${said(res)}`);
    assert.strictEqual(w.hourStarts(), 1, 'the refused start is not counted for the hour');
  });

  test('a start that was refused is free for the hour while the part that did start is still out', async (t) => {
    const w = await cloudWorld({ ...TWO, answers: (index) => (index === 2 ? refuses(429) : NEVER_ENDS) });
    t.after(w.end);
    const call = w.call();
    await t.waitFor(() => assert.ok(call.output().includes('part 2 of 2 got a 429'), call.output()), { timeout: SPAWN_TIMEOUT });
    await t.waitFor(() => assert.strictEqual(w.hourStarts(), 1), { timeout: SPAWN_TIMEOUT });
    assert.ok(!call.isOver(), `and the run still waits: ${call.output()}`);
    w.hurry();
    const res = await call.ended();
    assert.deepStrictEqual([res.code, res.ran], [0, ['a here', 'b here']], said(res));
  });

  test('case 35: an `afterCloudTest` command that runs past its time is ended, one line saying so, and the run goes on', async (t) => {
    const w = await cloudWorld({ ...ONE, answers: () => NEVER_STARTS, hooks: hooksOf('node -e "setInterval(() => {}, 1000)"') });
    t.after(w.end);
    const { taken, lines } = await sentAlone(w, { start: 100, hook: 500 });
    assert.strictEqual(taken, 0, lines.join('\n'));
    assert.strictEqual(hookEnds(lines).length, 1, lines.join('\n'));
  });

  describe('case 39: another cloud is one more file in `providers/`, named in `tests.cloud.provider`', () => {
    test('a full run in two parts, green there, with no task file: each part has that cloud\'s own address, and `afterCloudTest` its ids', async (t) => {
      const w = await cloudWorld({
        ...TWO, kit: kitWithOther(), cloud: { ...LONG_FROM_2, provider: 'other' }, hasTask: false, hooks: TELLING_HOOK,
      });
      t.after(w.end);
      const res = await w.test();
      assert.deepStrictEqual([res.code, res.ran, w.starts.toSorted()], [0, ['a there', 'b there'], ['1/2', '2/2']], said(res));
      for (const index of [1, 2]) assert.ok(res.cloud.includes(`cloud: part ${index} of 2: https://other.invalid/machine-${index}`), said(res));
      assert.deepStrictEqual(hooksTold(w).map(({ sessions }) => sessions), ['machine-1 machine-2']);
      assertRecord(res.record, treeHash(w.repo), 'a full green run');
    });

    test('a name with no file there: the run stops before it starts, one line naming the ones there are, no stack', async (t) => {
      const w = await cloudWorld({ ...ONE, cloud: { ...LONG_FROM_2, provider: 'other' } });
      t.after(w.end);
      const res = await w.test();
      assert.deepStrictEqual([res.code !== 0, res.ran, w.starts], [true, [], []], said(res));
      assert.strictEqual(res.lines.filter((line) => /tests\.cloud\.provider must be one of (?:[\w-]+, )*claude(?:, [\w-]+)* \(got "other"\)/.test(line)).length, 1, said(res));
      assert.deepStrictEqual(res.lines.filter((line) => /^\s+at /.test(line)), [], said(res));
    });

    test('no task file on this computer: one line names the command that sets it up, and GitHub is asked nothing', async (t) => {
      const w = await cloudWorld({ ...ONE, hasTask: false });
      t.after(w.end);
      const res = await w.test();
      assert.deepStrictEqual([res.code, res.ran, w.asks()], [0, ['a here'], []], said(res));
      assert.ok(causeLines(res).length === 1 && causeLines(res)[0].includes('setup --cloud-tests'), said(res));
    });

    test('a public home repo: one line, and nothing is started', async (t) => {
      const w = await cloudWorld({ ...ONE, isPrivate: false });
      t.after(w.end);
      const res = await w.test();
      assert.deepStrictEqual([res.code, res.ran, w.starts], [0, ['a here'], []], said(res));
      assert.ok(causeLines(res).length === 1 && causeLines(res)[0].includes('is public'), said(res));
    });
  });

  describe('case 28: nothing can be started: one line for the cause, everything runs here, and no `afterCloudTest` fires', () => {
    const FAULTS = {
      'a 401 for every part': { answers: () => refuses(401), says: 'setup --cloud-tests' },
      'a 400 for every part, as a paused task answers': { answers: () => refuses(400), says: 'paused' },
      'no server at the task\'s address': { spoil: (w) => w.stopServer() },
      'a push the remote refuses': { spoil: (w) => gitIn(w.bare, gitEnv(), 'config', 'receive.maxInputSize', '1') },
    };
    for (const [what, { spoil = () => {}, says = '', ...opts }] of Object.entries(FAULTS)) {
      test(what, async (t) => {
        const w = await cloudWorld({ ...TWO, ...opts, hooks: TELLING_HOOK });
        t.after(w.end);
        await spoil(w);
        const res = await w.test();
        assert.deepStrictEqual([res.code, res.ran], [0, ['a here', 'b here']], said(res));
        assert.strictEqual(causeLines(res).length, 1, said(res));
        assert.ok(causeLines(res)[0].includes(says), said(res));
        assertRecord(res.record, treeHash(w.repo), 'a full green run');
        assert.deepStrictEqual([w.branches(), hooksTold(w)], [['main'], []], 'nothing of the run is left, and no session is told of');
        assert.strictEqual(w.hourStarts(), 0, 'and the hour\'s starts are whole again');
      });
    }
  });

  describe('a fault of the disk, or a file of another shape: one line and no stack, and the run goes on here', () => {
    const cacheOf = (w) => cacheBase(w.home);
    const FAULTS = {
      'the hour\'s starts cannot be written': { spoil: (w) => fs.chmodSync(cacheOf(w), 0o500), mend: (w) => fs.chmodSync(cacheOf(w), 0o700), skip: skipWithoutModes('a folder has no mode of its own') },
      'the disk is full once the branch is made': { vars: { WORKKIT_CASE_FULL: 'workkit-parcel.' } },
      // The first counts as no start, so the run goes and meets the second.
      'the file of the hour\'s starts holds no list, and a session\'s result is no JSON': {
        spoil: (w) => fs.writeFileSync(path.join(cacheOf(w), 'cloud-starts.json'), '{}\n'), answers: () => GARBLES,
      },
    };
    for (const [what, { spoil = () => {}, mend = () => {}, vars, skip = false, answers }] of Object.entries(FAULTS)) {
      test(what, { skip }, async (t) => {
        const w = await cloudWorld({ ...ONE, answers });
        t.after(async () => {
          mend(w);
          await w.end();
        });
        spoil(w);
        const res = await w.test('', { vars });
        assert.deepStrictEqual([res.code, res.ran, causeLines(res).length], [0, ['a here'], 1], said(res));
        assert.deepStrictEqual(res.lines.filter((line) => /^\s+at /.test(line)), [], said(res));
        assertRecord(res.record, treeHash(w.repo), 'a full green run');
        assert.deepStrictEqual(w.branches(), ['main']);
      });
    }
  });

  test('a home repo that answers no more once both sessions started: one line ends the wait long before a part\'s limit, and both files run here', async (t) => {
    const w = await cloudWorld({ ...TWO, answers: () => NEVER_ENDS });
    t.after(w.end);
    const { call, looks } = watchedRun(w);
    await t.waitFor(() => assert.strictEqual(w.branches().length, 4, `both sessions started: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    await looks(t);
    w.vanish();
    w.hurry();
    const res = await call.ended();
    assert.deepStrictEqual([res.code, res.ran, causeLines(res).length], [0, ['a here', 'b here'], 1], said(res));
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
  });

  test('cases 29 and 34: a session that never starts and one that starts and never ends: each part\'s line comes at its limit, both files run here, and `afterCloudTest` runs once with both ids, after the branches are gone', async (t) => {
    const w = await cloudWorld({
      ...TWO,
      answers: (index) => (index === 1 ? NEVER_STARTS : NEVER_ENDS),
      onStart: ({ index }) => { if (index === 2) w.hurry(); },
      hooks: TELLING_HOOK,
    });
    t.after(w.end);
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran], [0, ['a here', 'b here']], said(res));
    for (const index of [1, 2]) {
      const lost = lostLines(res, index, 2);
      assert.strictEqual(lost.length, 1, `part ${index}, ${said(res)}`);
      assert.ok(lost[0].endsWith(', so its test files run here'), lost[0]);
    }
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
    assert.deepStrictEqual(hooksTold(w), [{ sessions: 'session_01 session_02', branches: ['main'] }], said(res));
  });

  test('case 30: a file edited here while GitHub is asked: the edited code is what goes, so what was green there is taken, nothing of it runs here, and the record holds the edited tree', async (t) => {
    const w = await cloudWorld(ONE);
    t.after(w.end);
    const unedited = treeHash(w.repo);
    const res = await w.test('', { vars: { PATH: editingGh(w, 'app.js', 'edited\n') } });
    assert.deepStrictEqual([res.code, res.ran], [0, ['a there']], said(res));
    const edited = treeHash(w.repo);
    assert.notStrictEqual(edited, unedited, 'the edit was made during the run');
    assertRecord(res.record, edited, 'a full green run of the edited code');
  });

  test('case 30: a file edited here during the wait: what was green there is taken, and no record is written, one line saying so', async (t) => {
    const w = await cloudWorld({ ...ONE, onStart: () => w.write('app.js', 'edited\n') });
    t.after(w.end);
    const res = await w.test();
    assert.deepStrictEqual([res.ran, res.record], [['a there'], undefined], said(res));
    assert.strictEqual(whyNoRecord(res).length, 1, said(res));
  });

  describe('case 55: the package\'s test script edited while GitHub is asked: the text npm handed over runs here, and no record is written, in the line of a changed tree', () => {
    for (const [road, { ran, starts, ...opts }] of Object.entries({
      'a run that goes': { ran: [], starts: ['1/1'] },
      'one that stays': { ran: ['a here'], starts: [], isPrivate: false },
    })) {
      test(road, async (t) => {
        const w = await cloudWorld({ ...ONE, ...opts, files: { 'own.js': OWN_RUNNER } });
        t.after(w.end);
        const manifest = JSON.parse(fs.readFileSync(path.join(w.repo, 'package.json'), 'utf8'));
        manifest.scripts.test = `node own.js && ${manifest.scripts.test}`;
        const res = await w.test('', { vars: { PATH: editingGh(w, 'package.json', JSON.stringify(manifest)) } });
        assert.deepStrictEqual([res.code, res.ran.filter((line) => line.endsWith(' here')), w.starts, res.record], [0, ran, starts, undefined], said(res));
        assert.deepStrictEqual(whyNoRecord(res), ['script-shell: the suite passed, but the tree changed during the run, so no record was written; run npm test again'], said(res));
      });
    }
  });

  describe('cases 56 and 57: a run that would go meets a fault after its plan: nothing is sent, and no start stays counted', () => {
    /** The variable <name>, a number of milliseconds, holding a word: the run stops before its script. */
    const soon = (name) => ({ vars: { [name]: 'soon' }, code: 1, ran: [], says: `${name} must be a positive whole number of milliseconds, got soon` });
    const FAULTS = {
      // No tree of it can be taken afterwards either, and a green run with no tree to record is not green.
      'code git cannot take: one line, and it runs here': {
        spoil: (w) => {
          w.write('locked.js', '');
          fs.chmodSync(path.join(w.repo, 'locked.js'), 0);
        },
        skip: skipWithoutModes('a file of no mode is read'), code: 1, ran: ['a here'], says: 'cloud: git ',
      },
      'no file to note a result in: it runs here': { vars: { WORKKIT_CASE_FULL: 'workkit-done.' }, code: 0, ran: ['a here'] },
      'WORKKIT_CODE_LOOK_INTERVAL=soon': soon('WORKKIT_CODE_LOOK_INTERVAL'),
      'WORKKIT_CLOUD_POLL_INTERVAL=soon': soon('WORKKIT_CLOUD_POLL_INTERVAL'),
    };
    for (const [what, { spoil = () => {}, vars, skip = false, code, ran, says }] of Object.entries(FAULTS)) {
      test(what, { skip }, async (t) => {
        const w = await cloudWorld(ONE);
        t.after(w.end);
        spoil(w);
        const res = await w.test('', { vars });
        assert.deepStrictEqual([res.code, res.ran], [code, ran], said(res));
        if (says) assert.strictEqual(res.lines.filter((line) => line.startsWith(says)).length, 1, said(res));
        assertNothingSent(w, res);
      });
    }

    test('a TERM while GitHub is asked: it ends with 143', { skip: skipWithoutCaughtSignal() }, async (t) => {
      const w = await cloudWorld(ONE);
      const ask = holdAsk(w);
      t.after(() => {
        ask.release();
        return w.end();
      });
      const call = w.call(A, { vars: { PATH: ask.PATH } });
      await t.waitFor(() => assert.ok(ask.isGoing(), `it asks: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      process.kill(call.pid, 'SIGTERM');
      ask.release();
      const res = await call.ended();
      assert.deepStrictEqual([res.code, res.ran], [143, []], said(res));
      assertNothingSent(w, res);
    });
  });

  test('case 38: a step before the tests fails there: what it printed is printed here, one line names it, and the part\'s files run here, though this computer slept an hour meanwhile and woke without its network', async (t) => {
    const w = await cloudWorld({
      ...ONE,
      files: {
        'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { preinstall: 'node step.js', test: 'node core/bin/workkit.js test' }, devDependencies: { 'workkit-core': 'file:core' } })}\n`,
        // It ends once the case lets it.
        'step.js': `const goes = require('path').join(require('./world.json').out, 'step-goes');
setInterval(() => { if (require('fs').existsSync(goes)) { console.log('said-by-the-step'); process.exit(3); } }, 20);
${STAYS};\n`,
      },
    });
    const stepGoes = () => fs.writeFileSync(path.join(w.out, 'step-goes'), '');
    t.after(() => {
      stepGoes();
      return w.end();
    });
    const { call, looks } = watchedRun(w);
    await t.waitFor(() => assert.strictEqual(w.branches().length, 3, `its session started: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    await looks(t);
    // It falls asleep as a look is answered that found no result yet, and the result is there before its network is back.
    w.nap(60 * MINUTE_MS);
    await t.waitFor(() => assert.ok(!w.isReached(), `it sleeps: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    stepGoes();
    await w.sessionsEnd();
    await looks(t);
    w.reach();
    const res = await call.ended();
    assert.deepStrictEqual([res.code, res.ran], [0, ['a here']], said(res));
    assert.strictEqual(res.lines.filter((line) => line === 'said-by-the-step').length, 1, said(res));
    const lost = lostLines(res, 1, 1);
    assert.strictEqual(lost.length, 1, said(res));
    assert.match(lost[0], /ci-install\.js.*, so its test files run here$/);
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
  });

  test('case 41: a package linked from another repo goes along as it stands there, an edit nobody committed included, and so does the one that repo links to', async (t) => {
    const [other, third] = ['shared', 'third'].map((name) => {
      const repo = initRepo(mkTmp(`cloud-${name}-`));
      writeAt(repo, 'package.json', `{ "name": "${name}", "version": "1.0.0" }\n`);
      writeAt(repo, '.gitignore', 'node_modules/\n');
      return repo;
    });
    writeAt(other, 'index.js', "module.exports = `edited ${require('third')}`;\n");
    writeAt(third, 'index.js', "module.exports = 'and its own';\n");
    fs.mkdirSync(path.join(other, 'node_modules'));
    fs.symlinkSync(third, path.join(other, 'node_modules', 'third'), 'junction');
    const w = await cloudWorld({
      suites: {},
      files: {
        'test/linked.test.js': `const fs = require('fs');
const { test } = require('workkit-core/test');
const where = process.env.CLAUDE_CODE_REMOTE === 'true' ? 'there' : 'here';
test('linked', () => fs.appendFileSync(require('path').join(require('../world.json').out, 'ran'), \`\${require('shared')} \${where}\\n\`));\n`,
      },
      times: { fixture: { 'test/linked.test.js': 3 } },
      cloud: LONG_FROM_2,
    });
    t.after(w.end);
    fs.symlinkSync(other, path.join(w.repo, 'node_modules', 'shared'), 'junction');
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran], [0, ['edited and its own there']], said(res));
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
  });

  test('case 42: a script on another runner stays here, however long its last run took: with no line, and with `--cloud` one line says why', async (t) => {
    const w = await cloudWorld({
      suites: {},
      files: {
        'package.json': '{ "name": "fixture", "private": true, "scripts": { "test": "node own.js" } }\n',
        'own.js': OWN_RUNNER,
      },
    });
    t.after(w.end);
    fs.unlinkSync(path.join(w.repo, 'node_modules', 'workkit-core'));
    w.lastTook({ '': 9 });
    const quiet = await w.test();
    assert.deepStrictEqual([quiet.code, quiet.ran, quiet.cloud, w.starts], [0, ['own here'], [], []], said(quiet));
    w.write('app.js', 'two\n');
    const typedOne = await w.test('--cloud');
    assert.deepStrictEqual([typedOne.code, typedOne.ran, w.starts], [0, ['own here'], []], said(typedOne));
    assert.ok(causeLines(typedOne).length === 1 && causeLines(typedOne)[0].includes('workkit\'s own runner'), said(typedOne));
  });

  test('cases 43 and 61: a script that starts the runner in each package itself, as a repo of many apps does: its files are cut into the parts by their times, each runs in one of them, and none here; each file\'s time and the full run\'s are kept', async (t) => {
    const times = { one: { [A]: 2, [B]: 6, [C]: 2 }, two: { [A]: 5, [B]: 6 } };
    const w = await cloudWorld({
      suites: { ...inPackage('one', [A, B, C]), ...inPackage('two', [A, B]) },
      files: {
        'package.json': `${JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'], scripts: { test: 'node all.js' }, devDependencies: { 'workkit-core': 'file:core' } })}\n`,
        'all.js': `const { spawnSync } = require(${jsPath(RUN_JS)});
for (const name of ['one', 'two']) {
  const { status } = spawnSync(process.execPath, ['../../core/bin/workkit.js', 'test'], { cwd: \`packages/\${name}\`, stdio: 'inherit' });
  process.exitCode = process.exitCode || status;
}\n`,
      },
      times,
    });
    t.after(w.end);
    w.lastTook({ '': 8 });
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran, w.starts.sort()], [0, ['one a there', 'one b there', 'one c there', 'two a there', 'two b there'], ['1/2', '2/2']], said(res));
    // The slowest file alone in the first part, which by their names would hold the two others.
    const cuts = res.lines.map((line) => /^part \d of 2: \d of \d suites/.exec(line)?.[0]).filter(Boolean).sort();
    assert.deepStrictEqual(cuts, ['part 1 of 2: 1 of 2 suites', 'part 1 of 2: 1 of 3 suites', 'part 2 of 2: 1 of 2 suites', 'part 2 of 2: 2 of 3 suites'], said(res));
    assert.deepStrictEqual(stillKept(w, times), [], 'each file has a new time');
    assertFullRunKept(w, 8);
  });

  describe('cases 46 and 61: a root script that has npm start each package: what was green there is left out here too, and of the packages\' own runs the files\' times alone are kept', { skip: skipWithoutNpm() }, () => {
    const times = { one: { [A]: 2, [B]: 2 }, two: { [A]: 2 } };
    // The second one's red package ends it there, before the other's tests.
    for (const [script, two] of [['npm test --workspaces', 'there'], ['npm test -w one && npm test -w two', 'here']]) {
      test(`\`${script}\``, async (t) => {
        const w = await cloudWorld({
          suites: { ...inPackage('one', [A, B]), ...inPackage('two', [A]) },
          files: { 'package.json': `${JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'], scripts: { test: script }, devDependencies: { 'workkit-core': 'file:core' } })}\n` },
          times,
          cloud: LONG_FROM_2,
        });
        t.after(w.end);
        w.lastTook({ '': 3 });
        w.red('one b there');
        const res = await w.test('', { vars: npmVars(w) });
        assert.deepStrictEqual([res.code, res.ran], [0, ['one a there', 'one b here', 'one b there', `two a ${two}`]], said(res));
        assertRecord(res.record, treeHash(w.repo), 'a full green run');
        assert.deepStrictEqual(stillKept(w, times), [], 'each file has a new time');
        assertFullRunKept(w, 3);
      });
    }
  });

  test('a workspace package whose script fails there after its green tests: the line of what came back counts it as red, and it runs here', { skip: skipWithoutNpm() }, async (t) => {
    const w = await cloudWorld({
      suites: { [A]: ['a'], ...inPackage('one', [A]) },
      files: {
        'packages/one/package.json': '{ "name": "one", "private": true, "scripts": { "test": "node ../../core/bin/workkit.js test && node last.js" } }\n',
        'packages/one/last.js': "process.exitCode = process.env.CLAUDE_CODE_REMOTE === 'true' ? 1 : 0;\n",
      },
      times: { fixture: { [A]: 3, 'packages/one': 3 } },
      cloud: LONG_FROM_2,
    });
    t.after(w.end);
    const res = await w.test('', { vars: npmVars(w) });
    assert.strictEqual(res.code, 0, said(res));
    assert.match(res.cloud.at(-1), /^cloud: \d parts? back in .+: 2 test files green, 0 red, 1 red package, 0 with skipped cases\. The 0 red, the 1 red package and the 0 skipped cases run here now$/, said(res));
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
  });

  test('case 47: a script on another runner beside packages that keep times: it goes once, brings back nothing and runs here, and the next one stays with no line', async (t) => {
    const w = await cloudWorld({
      suites: inPackage('one', [A]),
      files: {
        'package.json': `${JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'], scripts: { test: 'node own.js' }, devDependencies: { 'workkit-core': 'file:core' } })}\n`,
        'own.js': OWN_RUNNER,
      },
      times: { one: { [A]: 3 } },
      cloud: LONG_FROM_2,
    });
    t.after(w.end);
    const kept = w.lastTook({ '': 3 });
    const first = await w.test();
    assert.deepStrictEqual([first.code, first.ran, w.starts], [0, ['own here', 'own there'], ['1/1']], said(first));
    assert.strictEqual(fs.readFileSync(kept, 'utf8').trim(), '{}', 'its older time is gone, and it has none of its own');
    w.write('app.js', 'two\n');
    const next = await w.test();
    assert.deepStrictEqual([next.code, next.ran, next.cloud, w.starts], [0, ['own here'], [], ['1/1']], said(next));
  });

  describe('case 32: a signal at a run that is away: no test file runs here, and no branch of it is left', { skip: skipWithoutCaughtSignal() }, () => {
    // Under a supervisor a narrowed run waits in the process signalled; a root run waits in a body of its own, which a Ctrl+C at the call ends.
    const AT_A_CALL = { vars: { WORKKIT_SUPERVISED: undefined } };

    test('a TERM to a narrowed run under a supervisor, during the wait, ends it with 143, and `afterCloudTest` ran', async (t) => {
      const w = await cloudWorld({ ...ONE, answers: () => NEVER_ENDS, hooks: TELLING_HOOK });
      t.after(w.end);
      const call = w.call(A);
      await t.waitFor(() => {
        assert.ok(call.output().includes('cloud: part 1 of 1: '), `it waits for its part: ${call.output()}`);
        assert.strictEqual(w.branches().length, 3, 'the sent branch and the part\'s stand');
      }, { timeout: SPAWN_TIMEOUT });
      process.kill(call.pid, 'SIGTERM');
      const res = await call.ended();
      assert.deepStrictEqual([res.code, res.ran, w.branches()], [143, [], ['main']], said(res));
      assert.deepStrictEqual(hooksTold(w), [{ sessions: 'session_01', branches: ['main'] }], said(res));
    });

    test('a Ctrl+C at a full run whose first part is back ends it with 130, `afterCloudTest` ran, and the next run leaves out what was green there and keeps its time too', async (t) => {
      const w = await cloudWorld({ ...TWO, answers: (index) => (index === 1 ? RUNS : NEVER_ENDS), hooks: TELLING_HOOK });
      t.after(w.end);
      const call = w.call('', AT_A_CALL);
      await t.waitFor(() => {
        assert.ok(call.output().includes('✓ a'), `the first part is back: ${call.output()}`);
        assert.strictEqual(w.branches().length, 4, 'the sent branch and both parts\' stand');
      }, { timeout: SPAWN_TIMEOUT });
      process.kill(call.pid, 'SIGINT');
      const res = await call.ended();
      assert.deepStrictEqual([res.code, res.ran, w.branches()], [130, ['a there'], ['main']], said(res));
      assert.deepStrictEqual(hooksTold(w), [{ sessions: 'session_01 session_02', branches: ['main'] }], said(res));
      const next = await w.test();
      assert.deepStrictEqual([next.code, next.ran, w.starts.length], [0, ['b here'], 2], said(next));
      assertRecord(next.record, treeHash(w.repo), 'the two runs are one full green run');
      assert.deepStrictEqual(stillKept(w, TWO.times), [], 'each file has a new time');
    });

    // The first reaches the run alone, the second the push as well.
    for (const [what, signal, code, ...how] of [['a TERM to a narrowed run', 'SIGTERM', 143, A], ['a Ctrl+C at a full run', 'SIGINT', 130, '', AT_A_CALL]]) {
      test(`${what} during the push: the push ends first, so its branch goes too, and no session is started`, async (t) => {
        const w = await cloudWorld({ ...ONE, hooks: TELLING_HOOK });
        const push = holdPush(w);
        t.after(async () => {
          push.release();
          await w.end();
        });
        const call = w.call(...how);
        await t.waitFor(() => assert.ok(push.isGoing(), `it pushes: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
        process.kill(call.pid, signal);
        // A supervisor hands it on up to a second later, as a TERM.
        await t.waitFor(() => assert.ok(w.hasHeard('SIGTERM'), `the run heard of it: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
        await assert.rejects(t.waitFor(() => assert.ok(call.isOver()), { interval: 1, timeout: 500 }), waitTimedOut, 'the run waits for its push');
        push.release();
        const res = await call.ended();
        assert.deepStrictEqual([res.code, res.ran, w.branches()], [code, [], ['main']], said(res));
        assert.deepStrictEqual([w.starts, hooksTold(w)], [[], []], said(res));
      });
    }

    // The first reaches what the run started too, the second the run alone.
    for (const [what, signal, code, ...how] of [['a Ctrl+C at a full run', 'SIGINT', 130, '', AT_A_CALL], ['a TERM to a narrowed run', 'SIGTERM', 143, A]]) {
      test(`${what} while the task answers nothing ends it with ${code}`, async (t) => {
        const w = await cloudWorld({ ...ONE, answers: () => HANGS });
        t.after(w.end);
        const call = w.call(...how);
        await t.waitFor(() => assert.strictEqual(w.starts.length, 1, `it starts the task: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
        process.kill(call.pid, signal);
        // Left alone, the start would be given up after its half minute.
        await t.waitFor(() => assert.ok(call.isOver(), `it ends at once: ${call.output()}`), { timeout: 20000 });
        const res = await call.ended();
        assert.deepStrictEqual([res.code, res.ran, w.branches()], [code, [], ['main']], said(res));
      });
    }
  });
});
