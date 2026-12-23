// Tests for workflow/identity/pass-write.js, safety:owner-pass's program: writePasses({ session, home, said }) bumps
// the passes' stamp, then writes each pass with passText's text under that pass's lock, so a guard's spend landing
// while the write waits is carried, never written over; a pass the prompt leaves as it was has its time moved on; a
// deploy run's record stays while that very process still runs (runAlive). A request holding `asks`, the stop's,
// writes each ask into its pass. The program form exits 1 with one stderr line when a write fails. The hook's run of
// it: test/mods/user-prompt-submit.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, run, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const { said: saidOf, chainFacts } = require('../../lib/mods-inputs');
const { nodeHomeEnv, spawnSync } = require('../../lib/platform');
const { deadPid } = require('../../lib/supervise');

const PROGRAM = path.join(__dirname, '..', '..', '..', 'workflow', 'identity', 'pass-write.js');
const { takeLock, dropLock } = require(path.join(__dirname, '..', '..', '..', 'workflow', 'lib', 'lock.js'));
const RUN_ID = path.join(__dirname, '..', '..', '..', 'workflow', 'lib', 'run-id.js');

// What wordsIn answers for a read the reader answered.
const said = (...args) => ({ ...saidOf(...args), guessed: [] });

/** A scratch machine folder, session s-1's passes and stamp each holding `held[name]`, none for null or absent. */
const world = (held) => {
  const { root } = chainFacts('ship', null);
  const home = path.join(root, '.workkit');
  const at = (dir) => path.join(home, 'markers', dir, 's_1');
  const files = {
    stamp: at('claude-pass-stamp'), findings: at('claude-findings-pass'), ship: at('claude-ship-pass'), repos: at('claude-repos-pass'), marks: at('claude-marks-pass'),
  };
  for (const [name, text] of Object.entries(held)) {
    if (text === null) continue;
    fs.mkdirSync(path.dirname(files[name]), { recursive: true });
    fs.writeFileSync(files[name], text);
  }
  return { root, home, files };
};

/** A file's text, null where it has none. */
const textAt = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

const writePasses = (...args) => require(PROGRAM).writePasses(...args);

describe('pass-write: an owner prompt\'s passes', () => {
  test('the stamp one message on, each pass its prompt\'s text with the held lines first, and no lock left', async () => {
    const asked = 'ask new 6.1 create me/there 1 File the ruling on me/there?';
    const w = world({
      stamp: '1', ship: 'commit', repos: asked, marks: 'pass me/app#33',
    });
    await writePasses({ session: 's-1', home: w.home, said: said({ file: 1, ship: 1 }, [], ['o/n']) });
    assert.deepStrictEqual(
      Object.fromEntries(Object.entries(w.files).map(([name, file]) => [name, textAt(file)])),
      {
        stamp: '2', findings: 'file', ship: 'commit\nship', repos: `${asked}\no/n\nship`, marks: 'pass me/app#33',
      },
      'each file after the prompt',
    );
    const locks = Object.values(w.files).filter((file) => fs.existsSync(`${file}.lock`));
    assert.deepStrictEqual(locks, [], 'every lock dropped');
  });

  test('a spend landing while a prompt ordering one filing waits on the findings pass\'s lock: the stamp is already one on, the spend is kept and the new grant added', async (t) => {
    const w = world({ stamp: '1', findings: 'file\nfile' });
    const lock = `${w.files.findings}.lock`;
    assert.strictEqual(await takeLock(lock), true, 'the test holds the findings pass\'s lock');
    const writing = writePasses({ session: 's-1', home: w.home, said: said({ file: 1 }) });
    await t.waitFor(() => assert.strictEqual(textAt(w.files.stamp), '2', 'the stamp written first'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(textAt(w.files.findings), 'file\nfile', 'the findings pass waits on its lock');
    // The spend of one `file`, made by the lock's holder as its locked edit would.
    fs.writeFileSync(w.files.findings, 'file');
    dropLock(lock);
    await writing;
    assert.strictEqual(textAt(w.files.findings), 'file\nfile', 'one held line after the spend, then the prompt\'s one filing');
  });

  test('a deadline already passed, the stamp\'s and the findings pass\'s locks held: every file written before a take that waits out the wait', async () => {
    const w = world({ stamp: '1', findings: 'file' });
    const locks = [w.files.stamp, w.files.findings].map((file) => `${file}.lock`);
    for (const lock of locks) assert.strictEqual(await takeLock(lock), true, 'the test holds the lock');
    // A second take of a lock the test holds answers only once its whole wait is out.
    const control = { answered: false };
    takeLock(locks[0]).then(() => { control.answered = true; });
    await writePasses({ session: 's-1', home: w.home, said: said({ file: 1 }) }, { deadline: Date.now() });
    assert.strictEqual(control.answered, false, 'the passes written before a take that waits out the wait');
    assert.deepStrictEqual([textAt(w.files.stamp), textAt(w.files.findings)], ['2', 'file\nfile'], 'each file edited anyway');
    for (const lock of locks) dropLock(lock);
  });

  test('a no to filing over a findings pass that held a line: the findings pass removed, never left empty', async () => {
    const w = world({ stamp: '1', findings: 'file' });
    await writePasses({ session: 's-1', home: w.home, said: said({}, ['file']) });
    assert.strictEqual(textAt(w.files.findings), null, 'no findings pass file');
  });

  test('a ship pass and a repos pass the prompt leaves as they were have their time moved on; an empty findings pass, which holds nothing, is removed', async () => {
    const held = { ship: 'commit', repos: 'me/there\nask new 3.1 create me/web 1 Move web#7 to me/web?' };
    const w = world({ stamp: '1', findings: '', ...held });
    // An hour back: inside the marker sweep's keep days, which the stamp's write runs first.
    const past = new Date(Date.now() - 3600 * 1000);
    const timeOf = (file) => fs.statSync(file).mtimeMs;
    for (const pass of Object.keys(held)) fs.utimesSync(w.files[pass], past, past);
    const before = timeOf(w.files.ship);
    await writePasses({ session: 's-1', home: w.home, said: said() });
    for (const [pass, text] of Object.entries(held)) {
      assert.strictEqual(textAt(w.files[pass]), text, `the ${pass} pass as it was`);
      assert.ok(timeOf(w.files[pass]) > before, `the ${pass} pass's time moved on`);
    }
    assert.strictEqual(textAt(w.files.findings), null, 'no findings pass file');
  });

  test('cases 23, 24 and 27: an owner message keeps the record of a run whose process still runs, its id with no start included, and drops a gone run\'s and one whose process id another process took', async () => {
    const { runId, procStart } = require(RUN_ID);
    const live = runId(process.pid, procStart(process.pid, spawnSync));
    const records = [`used deploy ${live}`, `kept deploy ${process.pid}`, `used deploy ${process.pid}-a start no process had`, `kept deploy ${deadPid()}`];
    const w = world({ stamp: '1', ship: [...records, 'push'].join('\n') });
    await writePasses({ session: 's-1', home: w.home, said: said() });
    assert.strictEqual(textAt(w.files.ship), [`used deploy ${live}`, `kept deploy ${process.pid}`, 'push'].join('\n'));
  });

  test('a prompt that grants nothing over no repos pass makes none', async () => {
    const w = world({ stamp: '1' });
    await writePasses({ session: 's-1', home: w.home, said: said() });
    assert.strictEqual(textAt(w.files.repos), null);
  });

  test('a stop\'s asks land each in its own pass beside what it holds, the stamp as it was, and a missing ship pass stays missing', async () => {
    const asks = [
      ['5.1', 'commit', '-', 'Commit the 12 files?'], ['6.1', 'create', 'me/there', 'File it on me/there?'], ['8.1', 'go', 'id-two', 'Go on batch 2?'],
    ].map(([at, act, target, words]) => ({
      at, act, target, count: 1, words,
    }));
    const request = (w) => ({
      session: 's-1', home: w.home, asks, asked: true, numbers: ['5.1', '6.1', '8.1'],
    });
    const w = world({ stamp: '1', ship: 'push', repos: 'me/web' });
    await writePasses(request(w));
    assert.deepStrictEqual(
      Object.fromEntries(Object.entries(w.files).map(([name, file]) => [name, textAt(file)])),
      {
        stamp: '1',
        findings: null,
        ship: 'push\nask new 5.1 commit - 1 Commit the 12 files?',
        repos: 'me/web\nask new 6.1 create me/there 1 File it on me/there?',
        marks: 'ask new 8.1 go id-two 1 Go on batch 2?',
      },
      'each file after the stop',
    );
    const none = world({ stamp: '1' });
    await writePasses(request(none));
    assert.strictEqual(textAt(none.files.ship), null, 'no ship pass made');
  });

  test('case 25: a stop of a chat whose hooks module is older than this program, so it says no numbers: its ask lands, and one held before it has no number', async () => {
    const w = world({ stamp: '1', repos: 'ask new 6.1 create me/there 1 File it on me/there?' });
    const asks = [{
      at: '6.1', act: 'create', target: 'me/web', count: 1, words: 'File it on me/web?',
    }];
    await writePasses({
      session: 's-1', home: w.home, asks, asked: true, numbered: true,
    });
    assert.strictEqual(textAt(w.files.repos), 'ask old - create me/there 1 File it on me/there?\nask new 6.1 create me/web 1 File it on me/web?');
  });

  // 59 seconds is the run test/mods/user-prompt-submit.test.ts holds the hook to waiting for.
  test('case 8: the program\'s budget: its lock waits may run far past 8 seconds, and end some room inside the hook\'s 60', () => {
    const { budgetDeadline, START_ROOM_MS } = require(PROGRAM);
    const budget = budgetDeadline(1_000_000) - 1_000_000;
    assert.ok(START_ROOM_MS > 0, `some room is kept, got ${START_ROOM_MS}`);
    assert.ok(budget > 30_000 && budget <= 59_000, `the budget, got ${budget}`);
  });

  test('the program form: a pass it cannot write exits 1 with one stderr line naming the file, nothing on stdout', () => {
    const w = world({ stamp: null });
    fs.mkdirSync(w.files.stamp, { recursive: true });
    const request = JSON.stringify({ session: 's-1', home: w.home, said: said({ ship: 1 }) });
    const ran = run(process.execPath, [PROGRAM, request], { env: nodeHomeEnv(w.root, { PATH: process.env.PATH }) });
    assert.strictEqual(ran.status, 1, `exit 1, got: ${ran.output}`);
    assert.strictEqual(ran.stdout, '', 'nothing on stdout');
    assert.match(ran.stderr, /^pass-write: .*claude-pass-stamp.* is there but could not be read\n$/, 'one line naming the file');
    assert.strictEqual(textAt(w.files.ship), null, 'no pass written after the failure');
  });
});
