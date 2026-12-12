// Tests for workflow/lib/spin.js, the Node spinner: `spin(message, run)` around a real child program, in a node of
// its own, since where the frames land and when the line clears is the wiring under test. The driver and the
// held call are test/lib/spin-call.js; the frames and the one line at each voice are test/hooks/twins.test.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { SYSTEM_PATH, homeEnv } = require('../lib/platform');
const { PTY, atTerminal } = require('../lib/identity');
const {
  driveSpin, spinArgs, framesIn, CLEAR, ANSWER, MESSAGE,
} = require('../lib/spin-call');

/** A scratch home's env with no spin, quiet or color setting carried in, <vars> beside it. */
const worldEnv = (vars = {}) => homeEnv(mkTmp('spin-home-'), { PATH: SYSTEM_PATH, ...vars });

/** Asserts <before> is frames alone, at least <least> of them, each opening on its carriage return. */
const onlyFrames = (before, least, what) => {
  const pieces = before.split('\r').length - 1;
  assert.strictEqual(framesIn(before).length >= least, true, `${what}: frames were drawn while the call ran, got: ${JSON.stringify(before)}`);
  assert.strictEqual(framesIn(before).length, pieces, `${what}: and nothing else came before the clear, got: ${JSON.stringify(before)}`);
};

describe('spin: the frames forced', () => {
  test('frames reach stderr while the call runs, the clear comes after the last of them and before the caller goes on, and stdout holds the call\'s output alone', async (t) => {
    const res = await driveSpin(t, 'call', { env: worldEnv({ WORKKIT_SPIN: '1' }), frames: 2 });
    const tail = `${CLEAR}after\n`;
    assert.strictEqual(res.stderr.endsWith(tail), true, `the line cleared, then the caller's own line, got: ${JSON.stringify(res.stderr)}`);
    onlyFrames(res.stderr.slice(0, -tail.length), 2, 'stderr');
    assert.strictEqual(res.stdout, ANSWER, 'the call\'s stdout carries its answer and no frame');
    assert.strictEqual(res.status, 0, `the driver ends clean, stderr: ${res.stderr}`);
  });

  test('what run hands back comes back: the same value, a promise of the same value, and a rejection as a rejection', async (t) => {
    const res = await driveSpin(t, 'answer', { env: worldEnv({ WORKKIT_SPIN: '1' }) });
    assert.deepStrictEqual(res.answers, {
      sync: true, thenable: true, resolved: true, rejected: 'the promise broke',
    }, `the driver's reading of what spin handed back, stderr: ${res.stderr}`);
  });

  test('an error run throws reaches the caller, the line already cleared', async (t) => {
    const res = await driveSpin(t, 'throws', { env: worldEnv({ WORKKIT_SPIN: '1' }), frames: 2 });
    const tail = `${CLEAR}caught: the call broke\n`;
    assert.strictEqual(res.stderr.endsWith(tail), true, `the clear, then the caller's catch, got: ${JSON.stringify(res.stderr)}`);
    onlyFrames(res.stderr.slice(0, -tail.length), 2, 'stderr');
  });

  test('a run that hands back a promise: the line is cleared before the caller sees its value, or its rejection', async (t) => {
    for (const [mode, line] of [['resolves', 'value: the value'], ['rejects', 'caught: the promise broke']]) {
      const res = await driveSpin(t, mode, { env: worldEnv({ WORKKIT_SPIN: '1' }), frames: 2 });
      const tail = `${CLEAR}${line}\n`;
      assert.strictEqual(res.stderr.endsWith(tail), true, `${mode}: the clear, then what the caller saw, got: ${JSON.stringify(res.stderr)}`);
      onlyFrames(res.stderr.slice(0, -tail.length), 2, mode);
    }
  });

  test('a process whose last work was a spin ends by itself', async (t) => {
    const res = await driveSpin(t, 'last', { env: worldEnv({ WORKKIT_SPIN: '1' }), frames: 2 });
    assert.strictEqual(res.timedOut, false, `nothing held the process open, stderr: ${JSON.stringify(res.stderr)}`);
    assert.strictEqual(res.status, 0, 'and it exits 0');
  });

});

describe('spin: under a logged command, the terminal by name', () => {
  /** A logged command's variables: the raw log's path, and the terminal device <terminal> names when given. */
  const loggedEnv = (vars = {}) => worldEnv({ WORKKIT_COMMAND_LOG: path.join(mkTmp('spin-log-'), 'setup.log.raw'), ...vars });

  test('WORKKIT_COMMAND_TERMINAL naming a file: the frames and the clear land in that file, and none reach stderr', async (t) => {
    const terminal = path.join(mkTmp('spin-device-'), 'tty');
    const res = await driveSpin(t, 'call', { env: loggedEnv({ WORKKIT_SPIN: '1' }), frames: 2, terminal });
    assert.strictEqual(res.drawn.endsWith(CLEAR), true, `the device ends on the clear, got: ${JSON.stringify(res.drawn)}`);
    onlyFrames(res.drawn.slice(0, -CLEAR.length), 2, 'the device');
    assert.strictEqual(res.stderr, 'after\n', 'stderr, the stream the log reads, holds the caller\'s line alone');
    assert.strictEqual(res.stdout, ANSWER, 'stdout is the call\'s');
  });

  test('WORKKIT_COMMAND_TERMINAL unset: the frames forced by WORKKIT_SPIN=1 and the clear go to stderr', async (t) => {
    const res = await driveSpin(t, 'call', { env: loggedEnv({ WORKKIT_SPIN: '1' }), frames: 2 });
    const tail = `${CLEAR}after\n`;
    assert.strictEqual(res.stderr.endsWith(tail), true, `the clear, then the caller's line, got: ${JSON.stringify(res.stderr)}`);
    onlyFrames(res.stderr.slice(0, -tail.length), 2, 'stderr');
  });

  test('a WORKKIT_COMMAND_TERMINAL that does not open draws as if unset: forced frames on stderr, else the one line there', async (t) => {
    const terminal = path.join(mkTmp('spin-device-'), 'no-such-folder', 'tty');
    const forced = await driveSpin(t, 'call', { env: loggedEnv({ WORKKIT_SPIN: '1', WORKKIT_COMMAND_TERMINAL: terminal }), frames: 2 });
    const tail = `${CLEAR}after\n`;
    assert.strictEqual(forced.stderr.endsWith(tail), true, `forced: the clear, then the caller's line, got: ${JSON.stringify(forced.stderr)}`);
    onlyFrames(forced.stderr.slice(0, -tail.length), 2, 'forced');
    const plain = await driveSpin(t, 'call', { env: loggedEnv({ WORKKIT_COMMAND_TERMINAL: terminal }) });
    assert.strictEqual(plain.stderr, `⏳ ${MESSAGE}...\nafter\n`, 'unforced and no terminal: the one line, then the caller\'s');
  });
});

describe('spin: the one line', () => {
  const LINE = `⏳ ${MESSAGE}...\n`;

  test('with no terminal and WORKKIT_SPIN unset, and with WORKKIT_SPIN=0: the one line on stderr and no frame', async (t) => {
    for (const [what, vars] of [['unset', {}], ['WORKKIT_SPIN=0', { WORKKIT_SPIN: '0' }]]) {
      const res = await driveSpin(t, 'call', { env: worldEnv(vars) });
      assert.strictEqual(res.stderr, `${LINE}after\n`, `${what}: the line, then the caller's`);
      assert.strictEqual(res.stdout, ANSWER, `${what}: stdout is the call's`);
    }
  });

  test('at a terminal, WORKKIT_SPIN=0 still prints the one line and draws no frame', { skip: !PTY && 'no `script` here to give the spin a terminal' }, async () => {
    const dir = mkTmp('spin-tty-');
    const { args, release } = spinArgs('call', dir);
    fs.writeFileSync(release, '');
    const tty = atTerminal([process.execPath, ...args], { env: worldEnv({ WORKKIT_SPIN: '0' }), cwd: dir, dir });
    // The terminal turns each newline into a return and a newline; BSD script opens on its echo of the empty stdin's end.
    const shown = tty.terminal.replace(/^\^D\x08\x08/, '').replace(/\r\n/g, '\n');
    assert.strictEqual(shown, `${LINE}after\n`, 'the one line and the caller\'s, nothing drawn');
    assert.strictEqual(tty.stdout, ANSWER, 'stdout is the call\'s');
  });

  test('with { line: false }: no line where no frames are drawn, and the frames still drawn where they are forced', async (t) => {
    const off = await driveSpin(t, 'unlined', { env: worldEnv() });
    assert.strictEqual(off.stderr, 'after\n', 'off a terminal: the caller\'s line alone');
    assert.strictEqual(off.stdout, ANSWER, 'stdout is the call\'s');
    const forced = await driveSpin(t, 'unlined', { env: worldEnv({ WORKKIT_SPIN: '1' }), frames: 2 });
    const tail = `${CLEAR}after\n`;
    assert.strictEqual(forced.stderr.endsWith(tail), true, `forced: the clear, then the caller's line, got: ${JSON.stringify(forced.stderr)}`);
    onlyFrames(forced.stderr.slice(0, -tail.length), 2, 'forced');
  });

  test('under WORKKIT_QUIET=1 nothing is printed, and the call still answers', async (t) => {
    const res = await driveSpin(t, 'call', { env: worldEnv({ WORKKIT_QUIET: '1' }) });
    assert.strictEqual(res.stderr, 'after\n', 'the caller\'s line alone');
    assert.strictEqual(res.stdout, ANSWER, 'stdout is the call\'s');
  });
});
