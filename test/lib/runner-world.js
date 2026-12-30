// A scratch repo the kit's runner (packages/core/test/run.js) runs in, as a case
// starts it: suites on the door, suites that meet across processes, a plugin's files, a recording `claude`, a done file, and the run with its exit and output.
// Consumers: test/runner-folders.test.js, runner-filter.test.js, runner-color.test.js, runner-pool.test.js,
// workspace-packages.test.js, app-cases.test.js, test/scripts/script-shell.test.js and script-shell-detached.test.js
// (SUITE, RUNNER), runner-folders.test.js (stamped), test/runner.test.js (MEET, stamped, MOD_FILES, claudeStub),
// runner-pool.test.js and runner-share.test.js (meets, stamped, runWith), runner-filter.test.js (runWith), workspace-packages.test.js (MEET, meetCase, stamped, runWith), test/mod-case.test.js (MOD_FILES, claudeStub),
// runner-memory.test.js (SUITE, MEET, WORKERS, computer, mkWorld, runWith), runner-order.test.js (SUITE, MEET, WORKERS, HARNESS, computer, onAccount, timesIn, keptIn, accountKeeping, mkWorld, runWith), runner-share.test.js (computer),
// runner-done.test.js and runner-part.test.js (mkWorld, packageOf, what is about a done file), runner-share.test.js, runner-shared.test.js and test/scripts/{script-shell,saved-runs}.test.js (packageOf), runner-part.test.js (HARNESS, SUITE, MEET, WATCH_MS, stamped, onAccount, keptIn, accountKeeping, runEnv), runner-done.test.js (onAccount, keptIn), test/lib/cloud-world.js (computer, onAccount, timesIn, keptIn), test/scripts/ci-parts.test.js (WATCH_MS, onAccount, says, packageOf), test/scripts/ci-times.test.js (says, packageOf), runner-narrow.test.js and runner-pattern.test.js (SUITE), wait-for.test.js (HARNESS, SUITE, MEET), stdout-guard.test.js (RUNNER, HARNESS), tool-case.test.js (HARNESS, SUITE), runner-shared.test.js (RUNNER, HARNESS, SUITE, runEnv) and quiet-git.test.js (RUNNER, HARNESS, SUITE, mkWorld, runEnv).

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { mkTmp, start, SPAWN_TIMEOUT } = require('./harness');
const {
  spawnSync, homeEnv, stubToolJs, joinPath, jsPath,
} = require('./platform');
const { aloneEnv } = require('./alone-env');
const { recordArgvJs, readArgv } = require('./argv-log');
const { STAYS } = require('./supervise');
const { linesOf, listsOf } = require('./run-lists');
const { cacheDirOf } = require('../../hooks/mods/log.js');
const { begin, markRun } = require('../../packages/core/test/lib/done-suites.js');

const CORE_TEST = path.join(__dirname, '..', '..', 'packages', 'core', 'test');
const RUNNER = path.join(CORE_TEST, 'run.js');
const HARNESS = path.join(CORE_TEST, 'lib', 'harness.js');

/** A suite on the door, its checks Node's own, its top level `inner`. */
const SUITE = (inner) => `const assert = require('node:assert/strict');\nconst { describe, test, SPAWN_TIMEOUT } = require(${JSON.stringify(HARNESS)});\n${inner}\n`;

// Fixture-side helpers for suites that meet across processes: the fixture
// root, Node's promise sleep, a marker file, and whether another suite's marker
// is there, for a case to wait on with its own `t.waitFor` up to the shared timeout.
const MEET = `
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { setTimeout: sleep } = require('node:timers/promises');
const mark = (name, text = '') => fs.appendFileSync(path.join(root, name), text);
const seen = (name) => fs.existsSync(path.join(root, name));
`;

// Beside MEET, for a suite that outlasts another: a suite writes its worker's pid down by a
// name (its own process's parent, the one the runner times), and one waits until that worker has ended.
const WORKERS = `
const { alive, pidIn } = require(${JSON.stringify(HARNESS)});
const markWorker = (name) => mark(name + '.pid', String(process.ppid));
const workerEnds = (t, name) => t.waitFor(() => {
  const pid = pidIn(path.join(root, name + '.pid'));
  assert.ok(pid > 0 && !alive(pid), 'the worker of ' + name + ' never ended');
}, { timeout: SPAWN_TIMEOUT });
`;

/**
 * A case over MEET, on its context `t`: it marks `<me>-ready` and waits for
 * `<other>-ready`, each marker path led by `prefix`, failing when the other
 * never ran alongside it.
 * @param {string} me this case's name in its marker and its title
 * @param {string} other the name whose marker it waits for
 * @param {string} [prefix] the path before each marker, from the fixture root
 * @returns {string} the case's text
 */
const meetCase = (me, other, prefix = '') => `test('${me} meets ${other}', async (t) => {
  mark('${prefix}${me}-ready');
  await t.waitFor(() => assert.ok(seen('${prefix}${other}-ready'), '${other} never ran alongside ${me}'), { timeout: SPAWN_TIMEOUT });
});`;

/** A suite of the one case where `me` waits for `other` (meetCase): it passes only when the other's suite runs beside it. */
const meets = (me, other) => SUITE(`${MEET}\n${meetCase(me, other)}`);

// How long a suite watches inside its span for one that must not start beside it (stamped), the short bound of its negative wait.
const WATCH_MS = 400;

/**
 * A suite over MEET whose one case stamps `start <name>` and `end <name>` to the
 * root's stamps.txt. Between the two it watches, up to WATCH_MS, for a `start` stamp of
 * any suite in `watched`, failing on one, so a watched suite started beside it fails the run.
 * @param {string} name the suite's name in its stamps and its case
 * @param {string[]} [watched] the suites that must not start inside this span; none, no watch
 * @param {string} [prefix] the path before stamps.txt, from the fixture root
 * @returns {string} the suite's text
 */
const stamped = (name, watched = [], prefix = '') => SUITE(`${MEET}
const { waitTimedOut } = require(${JSON.stringify(HARNESS)});
const stamps = '${prefix}stamps.txt';
const watched = ${JSON.stringify(watched.map((other) => `start ${other}`))};
const startedIn = () => seen(stamps) && fs.readFileSync(path.join(root, stamps), 'utf8').split('\\n').some((line) => watched.includes(line));
test('${name} stamps its span', async (t) => {
  mark(stamps, 'start ${name}\\n');
  if (watched.length > 0) {
    await assert.rejects(t.waitFor(() => assert.ok(startedIn()), { interval: 1, timeout: ${WATCH_MS} }), waitTimedOut, 'a watched suite started inside ${name}\\'s span');
  }
  mark(stamps, 'end ${name}\\n');
});
`);

// A plugin: its manifest and hooks module, beside one test/mods suite.
const MOD_FILES = {
  '.claude-plugin/plugin.json': '{ "name": "fixture", "version": "0.0.1" }\n',
  'hooks/hooks.json': '{ "modules": ["./register.js"] }\n',
  'hooks/register.js': 'export function register(on) {}\n',
  'test/mods/a.test.ts': "import { test, expect } from 'claude-code/testing'\ntest('the mod case', async () => { expect(1).toBe(1) })\n",
};

/**
 * The runner's env: this process's less what a run must not inherit. npm's own
 * config of the run that started this suite goes (its local prefix would send a
 * workspace package's `npm test` to this repo), and `CI` unless the case sets it.
 */
const runEnv = (home, extra) => {
  const env = homeEnv(home, aloneEnv(extra));
  for (const key of Object.keys(env)) if (/^npm_/i.test(key)) delete env[key];
  if (!('CI' in extra)) delete env.CI;
  return env;
};

/**
 * The env of a run on a computer of the case's own, by a preload. Every run that shares its workers
 * (WORKKIT_TEST_SHARE names a folder) takes one, since it keeps its suites' times in the account's home.
 * @param {object} [opts]
 * @param {number} [opts.processors] how many processors it has, so its runs share one less; this one's unless given
 * @param {number} [opts.memory] its memory in bytes; this one's unless given
 * @param {string} [opts.account] the account's home, whatever HOME says; a fresh one unless given
 * @returns {{NODE_OPTIONS: string}}
 */
const computer = ({ processors, memory, account = mkTmp('runner-account-') } = {}) => {
  const preload = path.join(mkTmp('runner-computer-'), 'computer.js');
  fs.writeFileSync(preload, [
    "const os = require('os');",
    'const { userInfo } = os;',
    `os.userInfo = (...args) => ({ ...userInfo(...args), homedir: ${JSON.stringify(account)} });`,
    ...(processors ? [`os.availableParallelism = () => ${processors};`] : []),
    ...(memory ? [`os.totalmem = () => ${memory};`] : []),
    "require('module').syncBuiltinESMExports();",
    '',
  ].join('\n'));
  return { NODE_OPTIONS: `--require ${jsPath(preload)}` };
};

/**
 * A fresh scratch repo, a git work tree unless `git` is false, with a scratch home.
 * `write(files)` writes each path from the root (a string as text, anything else as JSON);
 * `read(rel)` is a file's text or null; `run(args, { cwd, env, bins })` runs the
 * runner in the root (or `cwd` under it), each of `bins` first on PATH, to its end;
 * `start` with the same arguments, and a `timeout` for the door's `start`, leaves it running.
 */
const mkWorld = ({ git = true } = {}) => {
  const root = mkTmp('runner-world-');
  const home = mkTmp('runner-world-home-');
  if (git) spawnSync('git', ['init', '-q'], { cwd: root, env: homeEnv(home, { PATH: process.env.PATH }) });
  const write = (files) => {
    for (const [rel, body] of Object.entries(files)) {
      const file = path.join(root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, typeof body === 'string' ? body : `${JSON.stringify(body)}\n`);
    }
  };
  const read = (rel) => {
    const file = path.join(root, rel);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  const optsOf = ({ cwd = '', env = {}, bins = [] }) => ({
    cwd: path.join(root, cwd),
    env: runEnv(home, { PATH: joinPath(...bins, process.env.PATH), ...env }),
  });
  const run = (args = [], opts = {}) => {
    const res = spawnSync(process.execPath, [RUNNER, ...args], { ...optsOf(opts), encoding: 'utf8', timeout: SPAWN_TIMEOUT });
    return { code: res.status, output: `${res.stdout || ''}${res.stderr || ''}`, stderr: res.stderr || '' };
  };
  // The runner left running, as the door's `start` hands it back.
  const startRun = (args = [], opts = {}) => start(process.execPath, [RUNNER, ...args], { ...optsOf(opts), timeout: opts.timeout });
  return {
    root, home, write, read, run, start: startRun,
  };
};

/** A fresh world holding `files`, the runner run in it to its end: mkWorld's `run`, with the world's `read` and `root`. */
const runWith = (files, args, opts) => {
  const w = mkWorld();
  w.write(files);
  return { ...w.run(args, opts), read: w.read, root: w.root };
};

/** The env of a run that shares with no other going on, as the account whose home is `account`, on a computer of `processors`, wide enough for every case unless given. */
const onAccount = (account, processors = 4) => ({ WORKKIT_TEST_SHARE: mkTmp('runner-share-'), ...computer({ processors, account }) });

/** The folder of the times files under the home `account`. */
const timesIn = (account) => path.normalize(`${cacheDirOf({ HOME: account })}/test-times`);

/** The milliseconds the account at `account` keeps for each suite and package of the package `name`, without the counts of cases beside them; none where it has no file of it. */
const keptIn = (account, name) => {
  const file = path.join(timesIn(account), `${name}.json`);
  const kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return Object.fromEntries(Object.entries(kept).filter(([, ms]) => typeof ms === 'number'));
};

/** A fresh account's home that keeps `took`, milliseconds by name, of the package `timed`. */
const accountKeeping = (took) => {
  const account = mkTmp('runner-account-');
  fs.mkdirSync(timesIn(account), { recursive: true });
  fs.writeFileSync(path.join(timesIn(account), 'timed.json'), JSON.stringify(took));
  return account;
};

/** A done file begun for one code id and seal, `more` of its head beside them, as the script shell begins it: no run has written to it. */
const begun = (more = {}) => {
  const file = path.join(mkTmp('runner-done-'), 'done');
  begin(file, { tree: 'the code', seal: 'the seal', ...more });
  return file;
};

/**
 * The line of a case, over MEET, that adds its `name`, one word, to the root's ran.txt, with what it reads of
 * WORKKIT_TEST_DONE, for runUnder; `prefix` is the path from its start folder to the root.
 */
const ranMark = (name, prefix = '') => `mark('${prefix}ran.txt', '${name} ' + (process.env.WORKKIT_TEST_DONE ?? 'sees none') + '\\n');`;

/** A suite whose one case leaves its `name` (ranMark), then runs `body` on its context `t`. */
const says = (name, body = '', prefix = '') => SUITE(`${MEET}
test('${name}', async (t) => {
  ${ranMark(name, prefix)}
  ${body}
});`);

/** The workspace package `name` on the kit's runner, as each file's text by its path from the root: `suites` is each of its suites' text by name. */
const packageOf = (name, suites) => ({
  [`packages/${name}/package.json`]: `${JSON.stringify({ name, private: true, scripts: { test: 'workkit test' } })}\n`,
  ...Object.fromEntries(Object.entries(suites).map(([suite, text]) => [`packages/${name}/test/${suite}.test.js`, text])),
});

/**
 * One call of the runner in the world `w` under the done file: its exit, its output, the names its cases left (ranMark), sorted,
 * and `said`, the line it leaves suites and packages out by, null when it printed none. It is a root run of its own, its start
 * marked in the file as the script shell marks it, unless `isNext` says it is a call of the run the file holds as under way.
 */
const runUnder = (w, file, { args = [], env = {}, isNext = false, ...opts } = {}) => {
  w.write({ 'ran.txt': '' });
  if (!isNext) markRun(file);
  const { code, output } = w.run(args, { ...opts, env: { ...env, WORKKIT_TEST_DONE: file } });
  const lines = linesOf(output);
  const at = lines.findIndex((line) => line.includes('left out'));
  const heading = lines.findIndex((line) => line.startsWith('▶'));
  assert.ok(at < 0 || heading < 0 || at < heading, `what is left out is said first, got: ${output}`);
  const ran = w.read('ran.txt').split('\n').filter(Boolean).map((line) => line.split(' '));
  assert.deepStrictEqual(ran.filter(([, ...sees]) => sees.join(' ') !== 'sees none'), [], 'no suite sees the variable');
  return {
    code, output, ran: ran.map(([name]) => name).sort(), said: at < 0 ? null : lines[at],
  };
};

/** The line by which a run leaves out what it holds as green. */
const leftOut = (suites, packages) => `${suites} suites and ${packages} packages were green on exactly this code in the run before, so they are left out`;

/** The suites and packages a run names, after its totals, as red before and green now. */
const greenNow = (output) => listsOf(output).filter((line) => line.startsWith('red before')).map((line) => line.replace('red before, green now with no change: ', ''));

/**
 * A scratch bin holding a `claude` that prints `lines`, exits `code`, and records the
 * arguments of each start; `started()` says whether it was, `args()` is the last start's.
 * With `hang` it never ends after its lines until `release()` (a case's `t.after`), or until it is ended.
 */
const claudeStub = ({ lines = [], code = 0, hang = false } = {}) => {
  const bin = mkTmp('runner-claude-');
  const log = path.join(bin, 'argv.log');
  const stop = path.join(bin, 'stop');
  stubToolJs(bin, 'claude', [
    "const fs = require('fs');",
    recordArgvJs(JSON.stringify(log)),
    ...lines.map((line) => `fs.writeSync(1, ${JSON.stringify(`${line}\n`)});`),
    ...(hang ? [
      `process.on('SIGINT', () => process.exit(130));`,
      `setInterval(() => { if (fs.existsSync(${JSON.stringify(stop)})) process.exit(${code}); }, 100);`,
      `${STAYS};`,
    ] : [`process.exitCode = ${code};`]),
  ].join('\n'));
  const starts = () => readArgv(log);
  return {
    bin,
    started: () => starts().length > 0,
    args: () => starts().at(-1) ?? null,
    release: () => fs.writeFileSync(stop, ''),
  };
};

module.exports = {
  RUNNER, HARNESS, SUITE, MEET, WORKERS, meetCase, meets, WATCH_MS, stamped, MOD_FILES, runEnv, computer, mkWorld, runWith, claudeStub,
  onAccount, timesIn, keptIn, accountKeeping, begun, ranMark, says, packageOf, runUnder, leftOut, greenNow,
};
