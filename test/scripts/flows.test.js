// Tests for workflow/lib/flows.js, the terminal questions in Node: the terminal test, the yes or no question, the line
// the terminal never shows, the press Enter to open step and the poll, each handed its own streams (test/lib/io-streams.js). Every answer's words
// and keys, the opener's choice and the first frames drawn are test/hooks/twins.test.js's.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, before, after, waitTimedOut,
} = require('../lib/harness');
const {
  SYSTEM_PATH, stubToolJs, joinPath, homeEnv,
} = require('../lib/platform');
const { recordArgvJs, readArgv } = require('../lib/argv-log');
const { ioOf } = require('../lib/io-streams');
const { savedEnv } = require('../lib/under-env');
const {
  drivePoll, secondsOf, CLEAR, POLL_INTERVAL,
} = require('../lib/spin-call');

const {
  interactive, askYes, readHidden, enterToOpen, poll,
} = require(path.join(__dirname, '..', '..', 'workflow', 'lib', 'flows.js'));

// A poll interval, in ms, no case waits out: only a key moves the poll on.
const NEVER = 3600000;

// The in-process polls draw on this suite's own stderr: the one line, never frames. The frames are drawn in a node of its own.
let restoreSpin;
before(() => { restoreSpin = savedEnv(['WORKKIT_SPIN']); process.env.WORKKIT_SPIN = '0'; });
after(() => restoreSpin());

/** A check that answers each of <answers> in turn, counting how often it was asked. */
const checkOf = (answers) => {
  const check = async () => answers[Math.min(check.asked++, answers.length - 1)];
  check.asked = 0;
  return check;
};

describe('flows: interactive', () => {
  test('a stdin that is a terminal is interactive, a pipe is not', async () => {
    assert.strictEqual(await interactive(ioOf('', { tty: true }).io), true, 'the terminal');
    assert.strictEqual(await interactive(ioOf('').io), false, 'the pipe');
  });
});

describe('flows: askYes', () => {
  test('it asks with its default in the hint, and Enter takes the default', async () => {
    for (const [fallback, hint, answer] of [['n', '[y/N]', false], ['y', '[Y/n]', true]]) {
      const { io, said } = ioOf('\n');
      assert.strictEqual(await askYes('Create the home repo?', fallback, io), answer, `Enter under the default ${fallback}`);
      assert.strictEqual(said(), `Create the home repo? ${hint} `, `the question on the stderr it was handed, the hint by the default ${fallback}`);
    }
  });

  test('y is yes and n is no, whatever the default', async () => {
    assert.strictEqual(await askYes('Create the home repo?', 'n', ioOf('y\n').io), true, 'y under the default no');
    assert.strictEqual(await askYes('Create the home repo?', 'y', ioOf('n\n').io), false, 'n under the default yes');
  });
});

describe('flows: readHidden', () => {
  test('a line typed in pieces with a Backspace is answered whole, Ctrl+D is none, and the stream holds the prompt alone, asked once the terminal is raw', async () => {
    const PROMPT = 'Its token: ';
    for (const [pieces, answer] of [[['FAKE', 'qx77', '\x7f', 'rk', '2\r'], 'FAKEqx7rk2'], [['FAKE', '\x04'], '']]) {
      const { io, said } = ioOf('', { tty: true, open: true });
      const modes = [];
      io.stdin.isRaw = false;
      io.stdin.setRawMode = (isRaw) => {
        io.stdin.isRaw = isRaw;
        modes.push([isRaw, said()]);
      };
      const reading = readHidden(PROMPT, io);
      for (const piece of pieces) io.stdin.write(piece);
      assert.strictEqual(await reading, answer, `${JSON.stringify(pieces)}: the answer`);
      assert.strictEqual(said().trim(), PROMPT.trim(), `${JSON.stringify(pieces)}: the prompt and nothing of the line, got: ${JSON.stringify(said())}`);
      assert.deepStrictEqual([modes[0], io.stdin.isRaw], [[true, ''], false], `${JSON.stringify(pieces)}: raw before the first word, and as it was at the end`);
    }
  });
});

describe('flows: enterToOpen', () => {
  test('Enter hands the URL to the browser opener', async (t) => {
    const bin = mkTmp('flows-opener-');
    const log = path.join(bin, 'opener.log');
    // Both names, so whichever this platform's opener is, it is the stand-in and never a real browser.
    for (const tool of ['open', 'xdg-open']) stubToolJs(bin, tool, recordArgvJs(JSON.stringify(log)));
    t.after(savedEnv(['PATH']));
    process.env.PATH = joinPath(bin, SYSTEM_PATH);
    const url = 'https://example.invalid/owner/workkit/discussions/categories';
    const { io, said } = ioOf('', { open: true });
    const opening = enterToOpen(url, 'the categories page', 'Make the Daily category on this page.', io);
    await assert.rejects(t.waitFor(() => assert.ok(readArgv(log).length > 0), { interval: 1, timeout: 500 }), waitTimedOut, 'nothing opens before Enter');
    io.stdin.write('\n');
    await opening;
    assert.deepStrictEqual(readArgv(log), [[url]], `on Enter the opener got the URL alone, stderr: ${said()}`);
  });
});

describe('flows: poll', () => {
  test('a check that fails waits, Enter checks again at once, and a check that passes answers true', async () => {
    const check = checkOf([false, true]);
    assert.strictEqual(await poll('Waiting for the categories', NEVER, check, ioOf('\n', { open: true }).io), true, 'the second check passed');
    assert.strictEqual(check.asked, 2, 'asked once, then again on Enter');
  });

  test('s skips: false, and the check is not asked again', async () => {
    const check = checkOf([false]);
    assert.strictEqual(await poll('Waiting for the categories', NEVER, check, ioOf('s', { open: true }).io), false, 'skipped');
    assert.strictEqual(check.asked, 1, 'the one check before the key');
  });

  for (const [name, key, answer] of [['Enter', '\n', true], ['s', 's', false]]) {
    test(`with the frames forced, the countdown draws <message>... (<seconds left>s) counting down, and ${name} stops it and clears the line before poll answers ${answer}`, async (t) => {
      const env = homeEnv(mkTmp('flows-poll-home-'), { PATH: SYSTEM_PATH, WORKKIT_SPIN: '1' });
      const res = await drivePoll(t, key, { env, frames: 2, counts: 2 });
      const seconds = res.frames.map(secondsOf);
      assert.strictEqual(seconds.every((s, i) => s <= POLL_INTERVAL / 1000 && (i === 0 || s <= seconds[i - 1])), true, `the seconds left never go up, got: ${JSON.stringify(seconds)}`);
      assert.strictEqual(new Set(seconds).size >= 2, true, `and they went down while it waited, got: ${JSON.stringify(seconds)}`);
      const tail = `${CLEAR}answer: ${answer}\n`;
      assert.strictEqual(res.stderr.endsWith(tail), true, `the line cleared, then the answer, got: ${JSON.stringify(res.stderr.slice(-200))}`);
      const before = res.stderr.slice(0, -tail.length);
      assert.strictEqual(before.slice(before.lastIndexOf('\r') + 1), res.frames[res.frames.length - 1], 'a frame is the last thing before the clear');
    });
  }

  // Twenty seconds, since the poll's own timer is real: the key comes long before it.
  test('poll(message, 20000, check) with the frames forced: its countdown reads (20s), then (19s) a second on', async (t) => {
    const env = homeEnv(mkTmp('flows-poll-home-'), { PATH: SYSTEM_PATH, WORKKIT_SPIN: '1' });
    const res = await drivePoll(t, '\n', {
      env, frames: 2, counts: 2, interval: 20000, stepped: true,
    });
    const shown = res.frames.map(secondsOf).filter((s, i, all) => i === 0 || s !== all[i - 1]);
    assert.deepStrictEqual(shown, [20, 19], 'the whole seconds left of a 20000 ms gap, in order');
  });

  test('WORKKIT_COMMAND_TERMINAL naming a file, the frames forced: the countdown\'s frames and its clear land in that file, and none reach stderr', async (t) => {
    const terminal = path.join(mkTmp('flows-poll-device-'), 'tty');
    const env = homeEnv(mkTmp('flows-poll-home-'), {
      PATH: SYSTEM_PATH, WORKKIT_SPIN: '1', WORKKIT_COMMAND_LOG: path.join(mkTmp('flows-poll-log-'), 'setup.log.raw'),
    });
    const res = await drivePoll(t, '\n', { env, frames: 2, terminal });
    assert.strictEqual(res.drawn.endsWith(CLEAR), true, `the device ends on the clear, got: ${JSON.stringify(res.drawn.slice(-200))}`);
    const before = res.drawn.slice(0, -CLEAR.length);
    assert.strictEqual(res.frames.length >= 2 && before.split('\r').length - 1 === res.frames.length, true, `the device holds the countdown's frames and nothing else before the clear, got: ${JSON.stringify(before.slice(-200))}`);
    assert.strictEqual(res.stderr, '\n(enter)=check now, (s)=skip\n\nanswer: true\n', 'stderr, the stream the log reads, holds the key hint and the answer, no frame and no clear');
  });

  test('a closed stdin skips', async () => {
    const check = checkOf([false]);
    assert.strictEqual(await poll('Waiting for the categories', NEVER, check, ioOf('').io), false, 'skipped');
    assert.strictEqual(check.asked, 1, 'the one check before the stdin closed');
  });
});
