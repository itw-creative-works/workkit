// Tests for `workkit awake`, workflow/awake/awake.js: the list of what the kit keeps the computer awake for and,
// on a Mac, of what else keeps it awake (its `pmset` a stand-in answering a saved text), and `hold` and `release`,
// the ask of a program in any language. The holds and the manager are real, in the case's own machine folder
// (test/lib/awake-world.js).

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, after, run, start, SPAWN_TIMEOUT, CASE_TIMEOUT,
} = require('../../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, joinPath, linkTool, skipWithoutModes, stubToolJs,
} = require('../../lib/platform');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');
const { deadPid, STAYS } = require('../../lib/supervise');
const {
  skipWithoutKeeper, mkWorld, noneLeft, idle, ask, plant, named, idsIn, stateOf, managerOf, runOf, looked, kept,
} = require('../../lib/awake-world');

const WORKFLOW = path.join(__dirname, '..', '..', '..', 'workflow');
const CLI = path.join(WORKFLOW, 'workkit.js');
const AWAKE_JS = path.join(WORKFLOW, 'awake', 'awake.js');

const NO_HOLD = 'No program asked workkit to keep this computer awake.';
const NO_OTHER = 'Nothing else keeps this Mac awake.';
const OTHERS = 'Also keeping this Mac awake:';
const POWERCFG = 'For what else keeps Windows awake, run `powercfg /requests` in a terminal opened as administrator.';
// The second part when nothing else keeps the computer awake, as each system says it.
const NO_MORE = IS_WINDOWS ? POWERCFG : NO_OTHER;

const skip = skipWithoutKeeper();
const macOnly = IS_WINDOWS && 'only a Mac says what else keeps it awake';

/** `pmset -g assertions`' text around <rows>, each one holder's lines. */
const assertions = (...rows) => [
  '2026-01-05 13:20:04 +0000 ',
  'Assertion status system-wide:',
  '   BackgroundTask                 0',
  '   PreventUserIdleDisplaySleep    1',
  '   PreventSystemSleep             1',
  '   PreventUserIdleSystemSleep     1',
  'Listed by owning process:',
  ...rows.flat(),
  'Kernel Assertions: 0x100=MAGICWAKE',
  '   id=584  level=255 0x100=MAGICWAKE creat=  mod= description=en0 owner=IOSkywalkNetworkBSDClient',
  '',
].join('\n');

/** One assertion of <pid>'s as pmset prints it, <details> on the lines under it. */
const assertion = (pid, program, since, kind, words, details = []) => [
  `   pid ${pid}(${program}): [0x0000a1b200019c3d] ${since} ${kind} named: "${words}"  `,
  ...details.map((line) => `\t${line}`),
];

const TOOL = 'caffeinate command-line tool';
const LOCALIZED = 'Localized=THE CAFFEINATE TOOL IS PREVENTING SLEEP.';

/** A `caffeinate -w <forPid>`'s two assertions, the screen's too. */
const caffeinateFor = (pid, forPid, since) => ['PreventUserIdleSystemSleep', 'PreventUserIdleDisplaySleep']
  .flatMap((kind) => assertion(pid, 'caffeinate', since, kind, TOOL, [
    `Details: caffeinate asserting on behalf of Process ID ${forPid}`, `Created for PID: ${forPid}. `, LOCALIZED,
  ]));

/** The world's `pmset`, answering <text>. */
const saysPmset = (w, text) => stubToolJs(w.bin, 'pmset', `process.stdout.write(${JSON.stringify(text)});`);

/** The command run in world <w>: its code, its lines on stdout with the empty ones and the indents left out, and its stderr. */
const awake = (w, args = [], { file = AWAKE_JS, node = [] } = {}) => {
  const res = run(process.execPath, [...node, file, ...args], { env: w.env, cwd: w.dir });
  const lines = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return { code: res.status, out: lines(res.stdout), err: lines(res.stderr) };
};

after((t) => noneLeft(t));

describe('workkit awake: the list', { skip }, () => {
  test('case 24: two chats, a scheduled wake and a test run: each in its words, a chat\'s by the chat\'s name, since when, and how it ends', async (t) => {
    const w = mkWorld(t, { TZ: 'UTC' });
    saysPmset(w, assertions());
    const [one, two, tests] = [idle(t), idle(t), idle(t)];
    named(w, one.pid, 'Fix the login page');
    named(w, two.pid, 'Weekly report');
    const written = path.join(w.dir, 'chat.jsonl');
    fs.writeFileSync(written, '');
    const chat = { quiet: { paths: [written], minutes: 120 }, screen: true };
    const at = (hour, minute) => Date.UTC(2026, 0, 5, hour, minute);
    for (const [program, record] of [
      [one, { id: 'one', what: 'Claude chat in shop', since: at(13, 3), ...chat }],
      [two, { id: 'two', what: 'Claude chat in blog', since: at(9, 0), ...chat }],
      [two, { id: 'two-wake', what: "A chat's scheduled wake, held to 5 minutes past it", since: at(13, 10), until: Date.UTC(2099, 11, 31, 21, 5) }],
      [tests, { id: 'tests', what: 'Test run in shop', since: at(0, 12) }],
    ]) plant(w, { ...record, owner: runOf(w, program.pid) });
    await ask(w, { id: 'tests', what: 'Test run in shop' }, tests);
    await kept(t, w, { screen: true });
    const { code, out, err } = awake(w);
    assert.strictEqual(code, 0, `exit 0, stderr: ${err}`);
    assert.deepStrictEqual([out[0], out.at(-1)], ['Kept awake, screen on, by 4:', NO_MORE]);
    const holds = out.slice(1, -1);
    assert.deepStrictEqual(holds.filter((_, i) => i % 2 === 0).map((what, i) => [what, holds[2 * i + 1]]).sort(), [
      ['A chat\'s scheduled wake, held to 5 minutes past it: "Weekly report"', `since Jan 5, 1:10 PM; ends when let go, at Dec 31, 9:05 PM, or with process ${two.pid}`],
      ['Claude chat in blog: "Weekly report"', `since Jan 5, 9:00 AM, screen on; ends when let go, after 120 minutes with nothing written, or with process ${two.pid}`],
      ['Claude chat in shop: "Fix the login page"', `since Jan 5, 1:03 PM, screen on; ends when let go, after 120 minutes with nothing written, or with process ${one.pid}`],
      ['Test run in shop', `since Jan 5, 12:12 AM; ends when let go, or with process ${tests.pid}`],
    ]);
  });

  test('case 25: holds and no manager: the line that nothing holds them and what starts it again', (t) => {
    const w = mkWorld(t);
    saysPmset(w, assertions());
    const owner = runOf(w, idle(t).pid);
    for (const id of ['one', 'two']) plant(w, { id, what: 'Work', owner, since: Date.now() });
    const { code, out, err } = awake(w);
    assert.strictEqual(code, 0, `exit 0, stderr: ${err}`);
    assert.strictEqual(out[0], '2 on the list, but nothing holds them: the manager is not running. The next program that asks starts it again.');
  });

  test('no manager, and among the holds one whose program ended and one whose time passed: the list leaves both out', async (t) => {
    const w = mkWorld(t);
    saysPmset(w, assertions());
    const [running, ending] = [idle(t), idle(t)];
    plant(w, { id: 'standing', what: 'Standing', owner: runOf(w, running.pid), since: Date.now() });
    plant(w, { id: 'ended', what: 'Ended', owner: runOf(w, ending.pid), since: Date.now() });
    plant(w, {
      id: 'late', what: 'Late', owner: runOf(w, running.pid), since: Date.now() - 2000, until: Date.now() - 1000,
    });
    await ending.end('SIGKILL');
    const { out } = awake(w);
    assert.match(out[0], /^1 on the list, but nothing holds them: /);
    assert.deepStrictEqual(['Standing', 'Ended', 'Late'].filter((what) => out.includes(what)), ['Standing']);
  });

  test('a hold it may not read: one line on stderr that names its file, exit 1, and never a list without it', {
    skip: skipWithoutModes('a file with mode 0 still reads'),
  }, (t) => {
    const w = mkWorld(t);
    saysPmset(w, assertions());
    plant(w, { id: 'locked', what: 'My backup', owner: runOf(w, idle(t).pid), since: Date.now() });
    fs.chmodSync(path.join(w.holds, 'locked.json'), 0);
    const { code, out, err } = awake(w);
    assert.deepStrictEqual({ code, out, lines: err.length }, { code: 1, out: [], lines: 1 }, `stderr: ${err.join('\n')}`);
    assert.match(err[0], /^awake: .*locked\.json/);
  });

  test('a keep-awake program that cannot start: a fault in the manager\'s record, which the list says and when it is tried again; once it can start, it holds', {
    skip: IS_WINDOWS && 'Windows reads a program\'s start with the same script-shell.exe, so a machine without it runs no manager',
  }, async (t) => {
    const w = mkWorld(t);
    saysPmset(w, assertions());
    // A PATH with a ps and no caffeinate, which the system keeps in a folder of its own.
    w.env.PATH = joinPath(w.bin, NODE_DIR);
    linkTool(w.bin, '/bin/ps');
    await ask(w, { id: 'held', what: 'My backup' }, idle(t));
    await t.waitFor(() => assert.strictEqual(typeof stateOf(w)?.fault, 'string', 'the record names a fault'), { timeout: SPAWN_TIMEOUT });
    const pid = managerOf(w);
    assert.notStrictEqual(pid, null, 'the manager runs on');
    assert.strictEqual(awake(w).out[0], `1 on the list, but nothing holds them: ${stateOf(w).fault}. It is tried again every minute.`);
    linkTool(w.bin, '/usr/bin/caffeinate');
    assert.strictEqual((await kept(t, w)).pid, pid, 'the same manager');
    await looked(t, w);
    assert.strictEqual(awake(w).out[0], 'Kept awake, the screen may sleep, by 1:');
  });

  test('case 26: no hold: the one plain line, then what else keeps the computer awake', (t) => {
    const w = mkWorld(t);
    saysPmset(w, assertions());
    const { code, out, err } = awake(w);
    assert.deepStrictEqual({ code, out, err }, { code: 0, out: [NO_HOLD, NO_MORE], err: [] });
  });

  test('case 27: what else holds a Mac awake: Internet Sharing, the screen, Claude Code\'s own caffeinate and one another chat\'s was created for, each by name; the manager\'s own child and what keeps no computer awake are left out', {
    skip: macOnly,
  }, async (t) => {
    const w = mkWorld(t);
    // This test's own process is the first chat, so the idle program it started is that chat's child.
    named(w, process.pid, 'Fix the login page');
    const [own, other] = [idle(t), idle(t)];
    named(w, other.pid, 'Weekly report');
    await ask(w, { id: 'run', what: 'Test run in shop' }, idle(t));
    const manager = await kept(t, w);
    saysPmset(w, assertions(
      assertion(373, 'configd', '43:45:22', 'DenySystemSleep', 'InternetSharingPreferencePlugin'),
      caffeinateFor(manager.child.pid, manager.pid, '00:08:00'),
      assertion(own.pid, 'caffeinate', '00:02:31', 'PreventUserIdleSystemSleep', TOOL, [
        'Details: caffeinate asserting for 300 secs', LOCALIZED, 'Timeout will fire in 149 secs Action=TimeoutActionRelease',
      ]),
      caffeinateFor(deadPid(), other.pid, '12:56:16'),
      assertion(375, 'powerd', '18:02:37', 'PreventUserIdleSystemSleep', 'Powerd - Prevent sleep while display is on'),
      assertion(375, 'powerd', '00:00:13', 'InternalPreventDisplaySleep', 'com.apple.powermanagement.delayDisplayOff', ['Timeout will fire in 287 secs Action=TimeoutActionTurnOff']),
      assertion(434, 'WindowServer', '00:11:40', 'UserIsActive', 'com.apple.iohideventsystem.queue.tickle', ['Timeout will fire in 1100 secs Action=TimeoutActionRelease']),
      assertion(9120, 'Player', '00:40:00', 'NoDisplaySleepAssertion', 'Playing a film'),
    ));
    const { code, out, err } = awake(w);
    assert.strictEqual(code, 0, `exit 0, stderr: ${err}`);
    assert.strictEqual(out[0], 'Kept awake, the screen may sleep, by 1:');
    assert.notStrictEqual(out.indexOf(OTHERS), -1, `the second part's own line, got: ${out.join('\n')}`);
    assert.deepStrictEqual(out.slice(out.indexOf(OTHERS) + 1).sort(), [
      'Claude Code itself, in the chat "Fix the login page": caffeinate, for 00:02:31',
      'Claude Code itself, in the chat "Weekly report": caffeinate, for 12:56:16, screen on',
      'Playing a film: Player, for 00:40:00, screen on',
      'The screen is on: powerd, for 18:02:37',
      'macOS Internet Sharing: configd, for 43:45:22',
    ]);
  });

  test('a caffeinate that serves a program that is no chat, created for it or started by it: that program, by its name and its process id', {
    skip: macOnly,
  }, async (t) => {
    const w = mkWorld(t);
    // An npm run as the process table shows it: a node that titled itself so.
    const npm = start(process.execPath, ['-e', `process.title = 'npm run build';\nconsole.log('titled');\n${STAYS};`], { timeout: CASE_TIMEOUT });
    t.after(() => npm.end('SIGKILL'));
    await t.waitFor(() => assert.match(npm.stdout(), /titled/), { timeout: SPAWN_TIMEOUT });
    const own = idle(t);
    saysPmset(w, assertions(
      caffeinateFor(deadPid(), npm.pid, '12:56:16'),
      // As `caffeinate <program>` is listed: that program started it, and is named as it was typed.
      assertion(own.pid, 'caffeinate', '00:06:12', 'PreventUserIdleSystemSleep', TOOL, [
        `Details: caffeinate asserting on behalf of '${process.execPath}' (pid ${process.pid})`, LOCALIZED,
      ]),
    ));
    const { out } = awake(w);
    assert.deepStrictEqual(out.slice(out.indexOf(OTHERS) + 1).sort(), [
      `${path.basename(process.execPath)} (process ${process.pid}), with a caffeinate of its own, for 00:06:12`,
      `npm (process ${npm.pid}), with a caffeinate of its own, for 12:56:16, screen on`,
    ]);
  });

  test('case 28: on Windows the powercfg line comes last and no pmset runs', (t) => {
    const w = mkWorld(t);
    const log = path.join(w.dir, 'pmset-argv.log');
    stubToolJs(w.bin, 'pmset', recordArgvJs(JSON.stringify(log)));
    // The platform is set before the command loads, so a Mac answers as Windows does.
    const preload = path.join(w.dir, 'on-windows.js');
    fs.writeFileSync(preload, "Object.defineProperty(process, 'platform', { value: 'win32' });\n");
    const { code, out, err } = awake(w, [], { node: ['--require', preload] });
    assert.deepStrictEqual({ code, out, err }, { code: 0, out: [NO_HOLD, POWERCFG], err: [] });
    assert.deepStrictEqual(readArgv(log), []);
  });

  test('case 28: a pmset that fails: our own part, one line on stderr, exit 1', { skip: macOnly }, (t) => {
    const w = mkWorld(t);
    stubToolJs(w.bin, 'pmset', 'process.exitCode = 1;');
    const { code, out, err } = awake(w);
    assert.deepStrictEqual({ code, out, lines: err.length }, { code: 1, out: [NO_HOLD], lines: 1 }, `stderr: ${err.join('\n')}`);
  });
});

describe('workkit awake hold and release', { skip }, () => {
  test('case 51: hold --pid puts that program on the list by its words; the hold leaves with the program, or at release, which says the same with none there', async (t) => {
    const w = mkWorld(t);
    saysPmset(w, assertions());
    const workkit = (...args) => awake(w, ['awake', ...args], { file: CLI });
    const [ending, released] = [idle(t), idle(t)];
    for (const [program, what] of [[ending, 'My backup'], [released, 'My upload']]) {
      const { code, out, err } = workkit('hold', '--pid', String(program.pid), '--what', what);
      assert.deepStrictEqual({ code, out, err }, { code: 0, out: [`Held awake until process ${program.pid} ends: ${what}`], err: [] });
    }
    await kept(t, w);
    const list = workkit().out;
    assert.strictEqual(list[0], 'Kept awake, the screen may sleep, by 2:');
    assert.match(list[list.indexOf('My backup') + 1], new RegExp(`; ends when let go, or with process ${ending.pid}$`));
    await ending.end('SIGKILL');
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), [`run-${released.pid}`], 'the ended program\'s hold is off at the next look');
    for (const when of ['held', 'let go already']) {
      const { code, out } = workkit('release', '--pid', String(released.pid));
      assert.deepStrictEqual({ code, out }, { code: 0, out: [`Let go: process ${released.pid}`] }, when);
      assert.deepStrictEqual(idsIn(w), [], when);
    }
  });

  test('case 52: a hold with no --pid, no --what or a process id that does not run, and a word the command does not know: its line, its exit code, and nothing on the list', (t) => {
    const w = mkWorld(t);
    const pid = String(idle(t).pid);
    const gone = String(deadPid());
    for (const [args, wanted, line] of [
      [['hold', '--what', 'My backup'], 2, /^usage: /],
      [['hold', '--pid', pid], 2, /^usage: /],
      [['doze'], 2, /^usage: /],
      [['hold', '--pid', gone, '--what', 'My backup'], 1, new RegExp(`^awake: no process ${gone} is running$`)],
    ]) {
      const { code, out, err } = awake(w, args);
      assert.deepStrictEqual({ code, out, lines: err.length }, { code: wanted, out: [], lines: 1 }, `${args.join(' ')}: ${err.join('\n')}`);
      assert.match(err[0], line, args.join(' '));
    }
    assert.deepStrictEqual([idsIn(w), managerOf(w)], [[], null]);
  });
});
