// Tests for workflow/awake/manager.js, the one program that keeps the computer awake for as long as its list
// holds anything: one manager and one child however many ask, what takes a hold off the list, its end, what a
// crash leaves, and what must never end it. Every process is real, in a machine folder of the case's own
// (test/lib/awake-world.js), so nothing here reads or reaches the machine's own list.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, after, start, alive, waitTimedOut, SPAWN_TIMEOUT, CASE_TIMEOUT,
} = require('../../lib/harness');
const {
  IS_WINDOWS, RUN_JS, jsPath, stubToolJs, handOverJs, skipWithoutModes, skipWithoutCaughtSignal,
} = require('../../lib/platform');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');
const { STAYS, handLock, claimNaming, tagOf, launchBody, reap } = require('../../lib/supervise');
const { agedFile, daysAgo } = require('../../lib/workflow-home');
const {
  LOOK_MS, skipWithoutKeeper, mkWorld, noneLeft, idle, ask, letGo, under, plant, isRead, recordOf, idsIn, stateOf, managerOf, managersIn,
  psRows, runOf, signAfter, looked, kept, endHard, whileStopped,
} = require('../../lib/awake-world');
const { runId } = require('../../../workflow/lib/proc-state');
const { endTreeOf } = require('../../../workflow/lib/tree');
const { endRun } = require('../../../workflow/lib/run-lock');
const { holdAwake } = require('../../../workflow/awake/hold');

const HOLD_JS = require.resolve('../../../workflow/awake/hold');
const HELD = { held: true, isSupported: true, why: null };
const MINUTE = 60000;
const HOUR_IN_DAYS = 1 / 24;

const skip = skipWithoutKeeper();
const macOnly = (why) => IS_WINDOWS && why;

/** Waits until the list holds exactly the holds of these ids. */
const listed = (t, w, ...ids) => t.waitFor(() => assert.deepStrictEqual(idsIn(w), ids), { timeout: SPAWN_TIMEOUT });

/** The source of a program that puts the hold <id> on the list, itself its owner, then stays. */
const asksAndStays = (id) => `require(${jsPath(HOLD_JS)}).holdAwake([{ id: '${id}', what: 'A run' }]);\n${STAYS};`;

after((t) => noneLeft(t));

describe('the keep-awake manager', { skip, concurrency: 5 }, () => {
  test('case 5: three programs ask at the same moment: one manager runs, with one child holding what the three ask for, and each hold is on the list', async (t) => {
    // A second manager waits a second for the lock at most, so the case sees soon that it gave up.
    const w = mkWorld(t, { WORKKIT_LOCK_TIMEOUT: '1000' });
    const [first, second, third] = [idle(t), idle(t), idle(t)];
    const answers = await under(w, () => Promise.all([
      holdAwake([{ id: 'first', what: 'First' }], { owner: first.pid }),
      holdAwake([{ id: 'second', what: 'Second', screen: true }], { owner: second.pid }),
      holdAwake([{ id: 'third', what: 'Third' }], { owner: third.pid }),
    ]));
    assert.deepStrictEqual(answers, [HELD, HELD, HELD]);
    const { pid, child } = await kept(t, w, { screen: true });
    if (!IS_WINDOWS) assert.match(child.command, new RegExp(`^(\\S*/)?caffeinate -i -d -w ${pid}$`));
    await t.waitFor(() => assert.deepStrictEqual(managersIn(w), [pid], 'every other manager gave up'), { timeout: SPAWN_TIMEOUT });
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), ['first', 'second', 'third']);
    assert.strictEqual((await kept(t, w, { screen: true })).child.pid, child.pid, 'one child, started once');
  });

  test('case 6: a hold that asks for nothing new leaves the child as it is; a strict one gets one new child, the old one ended', {
    skip: macOnly('Windows has no strict hold, so nothing changes the child there'),
  }, async (t) => {
    const w = mkWorld(t);
    const owner = idle(t);
    await ask(w, [{ id: 'chat', what: 'Chat', screen: true }], owner);
    const before = await kept(t, w, { screen: true });
    await ask(w, { id: 'run', what: 'Run' }, owner);
    await looked(t, w);
    assert.deepStrictEqual(await kept(t, w, { screen: true }), before, 'the same manager and the same child');
    await ask(w, { id: 'backup', what: 'Backup', strict: true }, owner);
    const strict = await kept(t, w, { screen: true, strict: true });
    assert.strictEqual(strict.pid, before.pid, 'the same manager');
    assert.strictEqual(alive(before.child.pid), false, 'the old child is gone');
  });

  test('case 7: the last hold let go: the child, the manager, its record and its lock are gone, and the list is empty', async (t) => {
    const w = mkWorld(t);
    const owner = idle(t);
    await ask(w, [{ id: 'one', what: 'One' }, { id: 'two', what: 'Two' }], owner);
    const { pid, child } = await kept(t, w);
    await letGo(w, 'one');
    await looked(t, w);
    assert.strictEqual(managerOf(w), pid, 'one hold left, so the manager stays');
    await letGo(w, 'two');
    await t.waitFor(() => assert.deepStrictEqual([pid, child.pid].filter(alive), []), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual([w.state, w.lock].filter((at) => fs.existsSync(at)), []);
    assert.deepStrictEqual(fs.readdirSync(w.holds), []);
  });

  test('case 9: a program that ends with no warning takes its own hold off the list, and the others stay', async (t) => {
    const w = mkWorld(t);
    const [ending, staying] = [idle(t), idle(t)];
    await ask(w, { id: 'ending', what: 'Ending' }, ending);
    const { pid } = await kept(t, w);
    await ask(w, { id: 'staying', what: 'Staying' }, staying);
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), ['ending', 'staying'], 'both while both run');
    await ending.end('SIGKILL');
    await listed(t, w, 'staying');
    await looked(t, w);
    assert.deepStrictEqual([idsIn(w), managerOf(w)], [['staying'], pid]);
  });

  test('case 10: a hold with an end 300 ms ahead is off the list after it, and not before', async (t) => {
    const w = mkWorld(t);
    const owner = idle(t);
    await ask(w, { id: 'staying', what: 'Staying' }, owner);
    await kept(t, w);
    const until = Date.now() + 300;
    await ask(w, { id: 'timed', what: 'Timed', until }, owner);
    await listed(t, w, 'staying');
    assert.ok(Date.now() > until, 'it stood until its time');
  });

  test('case 11: a quiet hold over an old file stands for its minutes from the ask and no longer; a folder counts by its newest file, never by its own time', async (t) => {
    const w = mkWorld(t);
    const owner = idle(t);
    await ask(w, { id: 'keeper', what: 'Keeper' }, owner);
    await kept(t, w);
    const TWO_HOURS = 2 * HOUR_IN_DAYS;
    const old = agedFile(path.join(w.dir, 'chat.jsonl'), TWO_HOURS);
    // Each folder's own time says the other thing than its files do.
    const [written, tidied] = ['written', 'tidied'].map((name) => path.join(w.dir, name));
    for (const folder of [written, tidied]) agedFile(path.join(folder, 'old.jsonl'), TWO_HOURS);
    agedFile(path.join(written, 'fresh.jsonl'), 0);
    fs.utimesSync(written, daysAgo(TWO_HOURS), daysAgo(TWO_HOURS));
    fs.utimesSync(tidied, new Date(), new Date());
    // An hour of quiet, each asked now or two hours ago, so no case's own time comes near an end of it.
    const quiet = (id, minutesAgo, at) => plant(w, {
      id, what: 'Chat', owner: runOf(w, owner.pid), since: Date.now() - minutesAgo * MINUTE, quiet: { paths: [at], minutes: 60 },
    });
    quiet('asked-now', 0, old);
    quiet('silent', 120, old);
    quiet('tidied', 120, tidied);
    quiet('written', 120, written);
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), ['asked-now', 'keeper', 'written']);
  });

  test('case 12: a manager ended hard: its child ends by itself and the list stays; the next ask starts one manager that holds every one of them', async (t) => {
    const w = mkWorld(t);
    const [one, two, three] = [idle(t), idle(t), idle(t)];
    await ask(w, { id: 'screen', what: 'Screen', screen: true }, one);
    await kept(t, w, { screen: true });
    await ask(w, { id: 'strict', what: 'Strict', strict: true }, two);
    const crashed = await kept(t, w, { screen: true, strict: true });
    await endHard(t, w, crashed.pid);
    await t.waitFor(() => assert.strictEqual(alive(crashed.child.pid), false, 'its child is gone'), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual(idsIn(w), ['screen', 'strict']);
    await ask(w, { id: 'plain', what: 'Plain' }, three);
    const next = await kept(t, w, { screen: true, strict: true });
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), ['plain', 'screen', 'strict']);
    assert.deepStrictEqual(managersIn(w), [next.pid], 'one manager for all of them');
  });

  test('case 13: a lock and a record left by a run whose process id belongs to another program now: the next ask still gets a manager that holds', async (t) => {
    const w = mkWorld(t);
    const owner = idle(t);
    await ask(w, { id: 'left', what: 'Left' }, owner);
    await endHard(t, w, (await kept(t, w)).pid);
    // As a power cut leaves them, that run's process id given to this test's own process since.
    const run = runId(process.pid, 'Thu Jan 1 00:00:00 2026');
    fs.writeFileSync(w.state, JSON.stringify({ ...stateOf(w), run }));
    fs.rmSync(w.lock, { recursive: true });
    const tag = tagOf(process.pid);
    handLock(w.lock, { claim: claimNaming(tag), [`id.${tag}`]: '' });
    await ask(w, { id: 'asked', what: 'Asked' }, owner);
    assert.notStrictEqual((await kept(t, w)).pid, process.pid);
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), ['asked', 'left']);
  });

  test('case 14: a hold is asked about in full when it is first seen, and 20 looks later no ps has run since', {
    skip: macOnly('Windows reads no process with ps'),
  }, async (t) => {
    const w = mkWorld(t);
    const log = path.join(w.dir, 'ps-argv.log');
    // Each ps notes its own time, so a slow test process never reads one of the thirtieth look, a full ask again, as earlier.
    stubToolJs(w.bin, 'ps', `${recordArgvJs(JSON.stringify(log), '[String(Date.now()), ...process.argv.slice(2)]')}\n${handOverJs('/bin/ps')}`);
    const owner = idle(t);
    await ask(w, { id: 'held', what: 'Held' }, owner);
    const asked = Date.now();
    /** What the manager asked ps about the owner, and when, the asker's own questions left out. */
    const questions = () => readArgv(log).map(([at, ...argv]) => ({ at: Number(at), argv: argv.join(' ') }))
      .filter(({ at, argv }) => at > asked && argv.split(/[ ,]/).includes(String(owner.pid)));
    await t.waitFor(() => assert.ok(questions().length > 0, 'the manager asks ps about the hold it sees first'), { timeout: SPAWN_TIMEOUT });
    const [{ at: first }] = questions();
    // Looks are LOOK_MS apart at least, so this is 20 of them at most.
    const window = 20 * LOOK_MS;
    await signAfter(t, w, first + window);
    const again = questions().filter(({ at, argv }, i, all) => at <= first + window && all.findIndex((each) => each.argv === argv) < i);
    assert.deepStrictEqual(again, [], 'no question asked twice');
    assert.deepStrictEqual(idsIn(w), ['held'], 'and it held on all along');
  });

  test('an owner that ended with nobody collecting it, and one whose process id another program has now: both holds leave at the next full ask, 30 looks on at most', {
    skip: macOnly('Windows keeps no ended process uncollected, and reads a start with no program a case can stand in for'),
  }, async (t) => {
    const w = mkWorld(t);
    // The one way to give a process id to another program at will: ps says another start for it, once <file> is there.
    const moved = idle(t);
    const isMoved = path.join(w.dir, 'moved');
    stubToolJs(w.bin, 'ps', [
      'const argv = process.argv.slice(2);',
      `const res = require(${jsPath(RUN_JS)}).spawnSync('/bin/ps', argv, { encoding: 'utf8' });`,
      `const isOther = (line) => argv.includes('${moved.pid}') || line.trim().startsWith('${moved.pid} ');`,
      `const said = !require('fs').existsSync(${jsPath(isMoved)}) ? res.stdout : res.stdout.split('\\n')`,
      "  .map((line) => (isOther(line) ? line.replace(/\\w{3} \\w{3} +\\d+ [\\d:]{8} \\d{4}/, 'Thu Jan  1 00:00:00 2026') : line)).join('\\n');",
      'process.stdout.write(said);',
      'process.exitCode = res.status;',
    ].join('\n'));
    // A parent that stands still collects no child, so the child it started ends and stays in the process table.
    const parent = start(process.execPath, ['-e', [
      `const child = require(${jsPath(RUN_JS)}).spawn(process.execPath, ['-e', ${JSON.stringify(STAYS)}], { stdio: 'ignore' });`,
      'console.log(child.pid);',
    ].join('\n')], { detached: true, timeout: CASE_TIMEOUT });
    t.after(() => parent.end('SIGKILL'));
    await t.waitFor(() => assert.match(parent.stdout(), /^\d+\n$/, parent.output()), { timeout: SPAWN_TIMEOUT });
    const uncollected = { pid: Number(parent.stdout()) };
    await ask(w, { id: 'keeper', what: 'Keeper' }, idle(t));
    await kept(t, w);
    await ask(w, { id: 'uncollected', what: 'Uncollected' }, uncollected);
    await ask(w, { id: 'moved', what: 'Moved' }, moved);
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), ['keeper', 'moved', 'uncollected'], 'all three while each owner runs');
    await whileStopped(parent.pid, async () => {
      process.kill(uncollected.pid, 'SIGKILL');
      fs.writeFileSync(isMoved, '');
      await looked(t, w, 31);
      assert.deepStrictEqual(idsIn(w), ['keeper']);
    });
  });

  test('case 15: an asker with a run\'s, an npm\'s and a Node\'s variables: none of them reaches the manager, its parent is gone, and it leads its own process group', {
    skip: macOnly('Windows shows no process\'s variables and has no process group'),
  }, async (t) => {
    const w = mkWorld(t);
    const marks = path.join(w.dir, 'marks');
    fs.mkdirSync(marks);
    const preload = path.join(w.dir, 'marks-each-node.js');
    fs.writeFileSync(preload, `require('fs').writeFileSync(require('path').join(${jsPath(marks)}, String(process.pid)), '');\n`);
    const asker = start(process.execPath, ['-e', asksAndStays('asked')], {
      env: {
        ...w.env, WORKKIT_RUN: '4242-x', npm_config_user_agent: 'npm/11', NODE_OPTIONS: `--require ${jsPath(preload)}`,
      },
    });
    t.after(() => asker.end('SIGKILL'));
    const { pid } = await kept(t, w);
    const marked = fs.readdirSync(marks).map(Number);
    assert.ok(marked.includes(asker.pid), 'the preload marks the asker');
    assert.ok(!marked.includes(pid), 'and never the manager');
    const { ppid, pgid, command } = psRows('-E', '-p', String(pid))[0];
    assert.doesNotMatch(command, / (?:WORKKIT_RUN|npm_config_user_agent|NODE_OPTIONS)=/);
    assert.deepStrictEqual({ ppid, pgid }, { ppid: 1, pgid: pid });
  });

  for (const [name, end] of [['endTreeOf', endTreeOf], ['endRun', endRun]]) {
    test(`case 16: ${name} on the supervised run whose ask started the manager: the run ends and the manager runs on`, async (t) => {
      const w = mkWorld(t);
      const supervisor = launchBody(w.dir, [process.execPath, '-e', asksAndStays('a-run')], { env: w.env });
      t.after(() => reap(supervisor));
      const { pid } = await kept(t, w);
      await ask(w, { id: 'other', what: 'Other' }, idle(t));
      await end(supervisor);
      await listed(t, w, 'other');
      await looked(t, w);
      assert.deepStrictEqual({ manager: managerOf(w), run: alive(supervisor) }, { manager: pid, run: false });
    });
  }

  test('case 17: the user folder removed while a hold stands: the manager and its child end', {
    skip: macOnly('Windows removes no folder that holds a running program, as this one\'s does'),
  }, async (t) => {
    const w = mkWorld(t);
    await ask(w, { id: 'held', what: 'Held' }, idle(t));
    const { pid, child } = await kept(t, w);
    fs.rmSync(w.userDir, { recursive: true, maxRetries: 20 });
    await t.waitFor(() => assert.deepStrictEqual([pid, child.pid].filter(alive), []), { timeout: SPAWN_TIMEOUT });
  });

  test('case 18: its child ended by hand: the manager starts a new one', async (t) => {
    const w = mkWorld(t);
    await ask(w, { id: 'held', what: 'Held' }, idle(t));
    const before = await kept(t, w);
    process.kill(before.child.pid, 'SIGKILL');
    await t.waitFor(() => assert.strictEqual(alive(before.child.pid), false), { timeout: SPAWN_TIMEOUT });
    const { pid, child } = await kept(t, w);
    assert.strictEqual(pid, before.pid, 'the same manager');
    assert.notStrictEqual(child.pid, before.child.pid);
  });

  test('a list it cannot read for a while ends nothing: the manager, its child and its hold stand, and its looks go on', {
    skip: skipWithoutModes('a folder with mode 0 still reads'),
  }, async (t) => {
    const w = mkWorld(t);
    await ask(w, { id: 'held', what: 'Held' }, idle(t));
    const before = await kept(t, w);
    fs.chmodSync(w.holds, 0o000);
    try {
      await assert.rejects(t.waitFor(() => assert.ok(!alive(before.pid) || !alive(before.child.pid)), { interval: 20, timeout: 5 * LOOK_MS }),
        waitTimedOut, 'both run on through five looks');
    } finally {
      fs.chmodSync(w.holds, 0o755);
    }
    await looked(t, w);
    assert.deepStrictEqual([await kept(t, w), idsIn(w)], [before, ['held']]);
    await letGo(w, 'held');
    await t.waitFor(() => assert.strictEqual(alive(before.pid), false, 'it sees the hold let go, and ends'), { timeout: SPAWN_TIMEOUT });
  });

  test('told to end with SIGTERM: its child, itself, its record and its lock are gone, and the list stays as it was', {
    skip: skipWithoutCaughtSignal(),
  }, async (t) => {
    const w = mkWorld(t);
    await ask(w, { id: 'held', what: 'Held' }, idle(t));
    const { pid, child } = await kept(t, w);
    const record = recordOf(w, 'held');
    process.kill(pid, 'SIGTERM');
    await t.waitFor(() => assert.deepStrictEqual([pid, child.pid].filter(alive), []), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual([w.state, w.lock].filter((at) => fs.existsSync(at)), []);
    assert.deepStrictEqual([idsIn(w), recordOf(w, 'held')], [['held'], record]);
  });

  test('a log grown to 6,000 lines is cut to its newest 5,000 when a manager starts', async (t) => {
    const w = mkWorld(t);
    const log = path.join(w.userDir, 'logs', 'awake.log');
    fs.mkdirSync(path.dirname(log));
    fs.writeFileSync(log, Array.from({ length: 6000 }, (_, n) => `old ${n + 1}\n`).join(''));
    await ask(w, { id: 'held', what: 'Held' }, idle(t));
    await kept(t, w);
    const old = fs.readFileSync(log, 'utf8').split('\n').filter((line) => /^old \d+$/.test(line));
    assert.deepStrictEqual([old.length, old[0], old.at(-1)], [5000, 'old 1001', 'old 6000']);
  });
});

// Each of these is about a moment under a millisecond wide, so the manager is stopped in it while the case acts.
describe('the keep-awake manager: what lands between two of its steps', { skip }, () => {
  test('case 8: the last hold let go and another asked as the manager ends, 20 times over: each new one is held by a manager that runs', async (t) => {
    const w = mkWorld(t);
    const owner = idle(t);
    let id = 'turn-0';
    await ask(w, { id, what: 'Turn' }, owner);
    let { pid, child } = await kept(t, w);
    let named = 0;
    for (let turn = 1; turn <= 20; turn += 1) {
      await letGo(w, id);
      id = `turn-${turn}`;
      // Its child gone is the first sign of its end; every fourth turn asks some milliseconds further into it.
      const isNamed = await whileStopped(pid, async () => {
        const isThere = fs.existsSync(w.state);
        await ask(w, { id, what: 'Turn' }, owner);
        return isThere;
      }, { reached: () => !alive(child.pid), further: turn % 4 === 0 ? turn / 4 : 0 });
      if (isNamed) named += 1;
      await signAfter(t, w, Date.now());
      ({ pid, child } = await kept(t, w));
      assert.deepStrictEqual(idsIn(w), [id], `${id}, asked with the ending manager ${isNamed ? 'still named' : 'no longer named'}`);
    }
    t.diagnostic(`${named} of the 20 asks found the ending manager still named`);
    await looked(t, w);
    assert.deepStrictEqual([(await kept(t, w)).pid, idsIn(w)], [pid, [id]], 'the last one stands on');
  });

  test('case 19: a hold asked again after the look that judged it over and before its removal: the new hold stands', async (t) => {
    const w = mkWorld(t);
    const owner = idle(t);
    await ask(w, { id: 'keeper', what: 'Keeper' }, owner);
    const { pid } = await kept(t, w);
    // Files to look through between the hold's text and the word that nothing wrote for its minutes.
    const helpers = path.join(w.dir, 'helpers');
    for (let n = 0; n < 500; n += 1) agedFile(path.join(helpers, `${n}.jsonl`), 1);
    const over = {
      id: 'chat', what: 'The old work', owner: runOf(w, owner.pid), since: Date.now() - 120 * MINUTE, quiet: { paths: [helpers], minutes: 60 },
    };
    for (const further of [0, 1, 2, 4, 8]) {
      plant(w, over);
      const what = `The new work, asked ${further} ms after the old text was read`;
      await whileStopped(pid, () => ask(w, { id: 'chat', what }, owner), { reached: () => isRead(w, 'chat'), further });
      await looked(t, w);
      assert.strictEqual(recordOf(w, 'chat')?.what, what);
      await letGo(w, 'chat');
    }
  });
});
