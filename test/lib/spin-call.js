/**
 * A spin of workflow/lib/spin.js driven in a node of its own, around a real child program that holds until the
 * case releases it, so a case sees the frames while the call runs; and the poll of workflow/lib/flows.js the same
 * way, a key typed once its countdown drew. Consumers: test/scripts/spin.test.js, test/scripts/flows.test.js,
 * test/scripts/workflow-standards/labels.test.js and test/hooks/twins.test.js.
 */

const fs = require('fs');
const path = require('path');
const { stripVTControlCharacters } = require('util');
const assert = require('node:assert/strict');
const {
  start, mkTmp, SPAWN_TIMEOUT,
} = require('./harness');
const { jsPath, RUN_JS } = require('./platform');
const { escapeRegex } = require('../../workflow/lib/regex');

const KIT = path.join(__dirname, '..', '..');
const MESSAGE = 'reading the roster';
// The frames spin.js draws, in order, and the clear it writes once the call is back.
const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const CLEAR = `\r${' '.repeat(72)}\r`;
// What the held call prints on the stdout it shares with the driver.
const ANSWER = 'owner/repo\n';

// The call: holds until argv[1] exists, then prints the answer; past the bound in argv[2] it gives up.
const HOLD = [
  "const fs = require('fs');",
  'const giveUp = setTimeout(() => process.exit(3), Number(process.argv[2]));',
  'const held = setInterval(() => {',
  '  if (!fs.existsSync(process.argv[1])) return;',
  '  clearInterval(held);',
  '  clearTimeout(giveUp);',
  `  process.stdout.write(${JSON.stringify(ANSWER)});`,
  '}, 20);',
].join('\n');

// The driver, one mode per argv[1]: each spins the message around the held call as a caller of spin would.
const DRIVER = [
  "const fs = require('fs');",
  `const { spin } = require(${jsPath(path.join(KIT, 'workflow', 'lib', 'spin.js'))});`,
  `const { spawnSync, spawn } = require(${jsPath(RUN_JS)});`,
  'const [mode, hold, release, bound, answers] = process.argv.slice(1);',
  "const argv = ['-e', hold, release, bound];",
  "const stdio = ['ignore', 'inherit', 'inherit'];",
  'const call = () => spawnSync(process.execPath, argv, { stdio });',
  "const later = () => new Promise((resolve) => { spawn(process.execPath, argv, { stdio }).on('close', resolve); });",
  `const message = ${JSON.stringify(MESSAGE)};`,
  'const modes = {',
  "  resolves: () => spin(message, () => later().then(() => 'the value')).then((value) => { process.stderr.write(`value: ${value}\\n`); }),",
  "  rejects: () => spin(message, () => later().then(() => { throw new Error('the promise broke'); }))",
  '    .then(() => {}, (err) => { process.stderr.write(`caught: ${err.message}\\n`); }),',
  "  call: () => { spin(message, call); process.stderr.write('after\\n'); },",
  '  last: () => { spin(message, call); },',
  "  unlined: () => { spin(message, call, { line: false }); process.stderr.write('after\\n'); },",
  '  throws: () => {',
  '    try {',
  "      spin(message, () => { call(); throw new Error('the call broke'); });",
  '    } catch (err) {',
  '      process.stderr.write(`caught: ${err.message}\\n`);',
  '    }',
  '  },',
  '  answer: async () => {',
  "    const handed = { the: 'answer' };",
  '    const sync = spin(message, () => { call(); return handed; }) === handed;',
  "    const pending = spin(message, () => new Promise((resolve) => { spawn(process.execPath, argv, { stdio }).on('close', () => resolve(handed)); }));",
  "    const thenable = typeof pending.then === 'function';",
  '    const resolved = (await pending) === handed;',
  "    const rejected = await spin(message, async () => { throw new Error('the promise broke'); }).then(() => null, (err) => err.message);",
  '    fs.writeFileSync(answers, JSON.stringify({ sync, thenable, resolved, rejected }));',
  '  },',
  '};',
  'modes[mode]();',
].join('\n');

/**
 * The frames in <text>: each piece after a carriage return that reads, its color codes aside,
 * `<indent><frame> <message> (<n>s)`, as it was drawn.
 * @param {string} text
 * @param {string} [message]
 * @returns {string[]}
 */
const framesIn = (text, message = MESSAGE) => {
  const words = escapeRegex(message);
  const frame = new RegExp(`^ *[${FRAMES.join('')}] ${words} \\(\\d+s\\)$`);
  return text.split('\r').slice(1).filter((piece) => frame.test(stripVTControlCharacters(piece)));
};

const readOr = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

/**
 * The node arguments of the driver in <mode>, its release and answers files in <dir>, for a case that starts it
 * another way (at a terminal); the call holds until the release file is written.
 * @param {string} mode
 * @param {string} dir
 * @returns {{args: string[], release: string, answers: string}}
 */
const spinArgs = (mode, dir) => {
  const release = path.join(dir, 'release');
  const answers = path.join(dir, 'answers.json');
  return { args: ['-e', DRIVER, mode, HOLD, release, String(SPAWN_TIMEOUT), answers], release, answers };
};

/**
 * spin around the held call in a node of its own under <env>, in <mode>: `call` (then `after` on stderr),
 * `last` (nothing after), `unlined` (`call` with `{ line: false }`), `resolves` and `rejects` (a run whose
 * promise settles once the held call ends; `value: <value>` or `caught: <message>` on stderr), `throws` (the run throws; `caught: <message>` on stderr) or `answer` (what spin
 * handed back, written to a file). With <frames>, the call holds until that many frames reached the stream
 * they are watched on, then is released; with none it is released before the start. <terminal> is a file
 * the logger's terminal device stands in for: WORKKIT_COMMAND_TERMINAL names it, and the frames are watched there.
 * @param {object} t the case's context, whose waitFor waits
 * @param {string} mode
 * @param {{env: object, frames?: number, terminal?: string}} opts
 * @returns {Promise<{status: ?number, timedOut: boolean, stdout: string, stderr: string, drawn: string, answers: ?object}>} `drawn` what reached <terminal>
 */
const driveSpin = async (t, mode, { env, frames = 0, terminal = null }) => {
  const dir = mkTmp('spin-call-');
  const { args, release, answers } = spinArgs(mode, dir);
  if (!frames) fs.writeFileSync(release, '');
  const call = start(process.execPath, args, { env: terminal ? { ...env, WORKKIT_COMMAND_TERMINAL: terminal } : env });
  const watched = () => (terminal ? readOr(terminal) : call.stderr());
  if (frames) {
    try {
      await t.waitFor(() => assert.ok(framesIn(watched()).length >= frames, `${frames} frames drawn, got: ${JSON.stringify(watched())}`), { timeout: SPAWN_TIMEOUT });
    } finally {
      fs.writeFileSync(release, '');
    }
  }
  const { status, timedOut } = await call.done;
  return {
    status,
    timedOut,
    stdout: call.stdout(),
    stderr: call.stderr(),
    drawn: terminal ? readOr(terminal) : '',
    answers: fs.existsSync(answers) ? JSON.parse(fs.readFileSync(answers, 'utf8')) : null,
  };
};

// The poll's message, and the ms between its checks: longer than any case waits, so only a key moves it.
const POLL_MESSAGE = 'Waiting for the categories';
const POLL_INTERVAL = 30000;

// A caller of the poll on the process's own streams: its check fails once, then passes; its answer goes on stderr.
const POLLER = [
  `const { poll } = require(${jsPath(path.join(KIT, 'workflow', 'lib', 'flows.js'))});`,
  'let asked = 0;',
  `poll(${JSON.stringify(POLL_MESSAGE)}, Number(process.argv[1]), () => asked++ > 0)`,
  '  .then((answer) => { process.stderr.write(`answer: ${answer}\\n`); });',
].join('\n');

/**
 * A wall clock that stands still, one second further on once <tick> exists, as the `env` a node preloads it by. The
 * thread that draws the frames loads it too, so a frame hangs on the case alone, never on how late the thread started.
 */
const steppedClock = (dir) => {
  const tick = path.join(dir, 'tick');
  const preload = path.join(dir, 'clock.js');
  fs.writeFileSync(preload, `Date.now = () => (require('fs').existsSync(${jsPath(tick)}) ? 1001000 : 1000000);\n`);
  return { tick, env: { NODE_OPTIONS: `--require ${jsPath(preload)}` } };
};

/** The seconds a countdown frame shows. */
const secondsOf = (frame) => Number(stripVTControlCharacters(frame).match(/\((\d+)s\)$/)[1]);

/**
 * The poll in a node of its own under <env>, <interval> ms between its checks, its stdin a pipe kept open: once its
 * countdown drew <frames> frames showing at least <counts> different seconds, <key> is typed; once it answered, the
 * stdin is closed. <terminal> is a file standing in for the logger's terminal device, as driveSpin's:
 * WORKKIT_COMMAND_TERMINAL names it, and the frames are watched there. <stepped> runs it on steppedClock's clock,
 * which steps its one second once the first frame drew.
 * @param {object} t the case's context, whose waitFor waits
 * @param {string} key
 * @param {{env: object, frames?: number, counts?: number, terminal?: string, interval?: number, stepped?: boolean}} opts
 * @returns {Promise<{status: ?number, timedOut: boolean, stderr: string, frames: string[], drawn: string}>}
 *   `frames` the countdown's, `drawn` what reached the <terminal> file
 */
const drivePoll = async (t, key, {
  env, frames = 1, counts = 1, terminal = null, interval = POLL_INTERVAL, stepped = false,
}) => {
  const clock = stepped ? steppedClock(mkTmp('poll-clock-')) : null;
  const call = start(process.execPath, ['-e', POLLER, String(interval)], {
    env: { ...env, ...(terminal ? { WORKKIT_COMMAND_TERMINAL: terminal } : {}), ...clock?.env }, stdin: 'open',
  });
  const watched = () => (terminal ? readOr(terminal) : call.stderr());
  const drawn = () => framesIn(watched(), `${POLL_MESSAGE}...`);
  try {
    if (clock) {
      await t.waitFor(() => assert.ok(drawn().length > 0, `a first frame drawn, got: ${JSON.stringify(watched())}`), { timeout: SPAWN_TIMEOUT });
      fs.writeFileSync(clock.tick, '');
    }
    await t.waitFor(() => assert.ok(
      drawn().length >= frames && new Set(drawn().map(secondsOf)).size >= counts,
      `${frames} frames over ${counts} seconds drawn, got: ${JSON.stringify(watched())}`,
    ), { timeout: SPAWN_TIMEOUT });
    call.child.stdin.write(key);
    await t.waitFor(() => assert.ok(call.stderr().includes('answer: '), `the poll answered, got: ${JSON.stringify(call.stderr())}`), { timeout: SPAWN_TIMEOUT });
  } finally {
    call.child.stdin.end();
  }
  const { status, timedOut } = await call.done;
  return {
    status, timedOut, stderr: call.stderr(), frames: drawn(), drawn: terminal ? readOr(terminal) : '',
  };
};

module.exports = {
  driveSpin, spinArgs, framesIn, drivePoll, secondsOf, MESSAGE, FRAMES, CLEAR, ANSWER, POLL_MESSAGE, POLL_INTERVAL,
};
