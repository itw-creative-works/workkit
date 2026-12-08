// A scratch repo the kit's runner (packages/core/test/run.js) runs in, as a case
// starts it: suites on the door, suites that meet across processes, a leftover list file,
// a plugin's files, a recording `claude`, and the run with its exit and output. Consumers:
// test/runner-folders.test.js, runner-filter.test.js, runner-skip.test.js, runner-color.test.js, runner-pool.test.js,
// workspace-packages.test.js, app-cases.test.js, test/scripts/script-shell.test.js and script-shell-detached.test.js
// (SUITE, RUNNER), runner-folders.test.js (stamped), runner-skip.test.js (listFile), test/runner.test.js (MEET, stamped, MOD_FILES, listFile, claudeStub),
// runner-pool.test.js (MEET, meetCase, stamped), workspace-packages.test.js (MEET, meetCase, stamped), test/mod-case.test.js (MOD_FILES, claudeStub),
// runner-narrow.test.js (SUITE), stdout-guard.test.js (RUNNER, HARNESS) and tool-case.test.js (HARNESS, SUITE).

const fs = require('fs');
const path = require('path');
const { mkTmp, start, SPAWN_DEADLINE } = require('./harness');
const {
  spawnSync, homeEnv, stubToolJs, joinPath,
} = require('./platform');
const { aloneEnv } = require('./alone-env');
const { recordArgvJs, readArgv } = require('./argv-log');

const CORE_TEST = path.join(__dirname, '..', '..', 'packages', 'core', 'test');
const RUNNER = path.join(CORE_TEST, 'run.js');
const HARNESS = path.join(CORE_TEST, 'lib', 'harness.js');

/** A suite on the door, its checks Node's own, its top level `inner`. */
const SUITE = (inner) => `const assert = require('node:assert/strict');\nconst { describe, test, SPAWN_DEADLINE } = require(${JSON.stringify(HARNESS)});\n${inner}\n`;

// Fixture-side helpers for suites that meet across processes: the fixture
// root, Node's promise sleep, a marker file, and whether another suite's marker
// is there, for a case to wait on with its own `t.waitFor` up to the shared deadline.
const MEET = `
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { setTimeout: sleep } = require('node:timers/promises');
const mark = (name, text = '') => fs.appendFileSync(path.join(root, name), text);
const seen = (name) => fs.existsSync(path.join(root, name));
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
  await t.waitFor(() => assert.ok(seen('${prefix}${other}-ready'), '${other} never ran alongside ${me}'), { timeout: SPAWN_DEADLINE });
});`;

// How long a stamped suite watches inside its span, the short bound of its negative wait.
const WATCH_MS = 400;

/**
 * A suite over MEET whose one case stamps `start <name>` and `end <name>` to the
 * root's stamps.txt. Between the two it watches, up to WATCH_MS, for a `start` stamp of
 * any suite in `watched`, failing on one, so a watched suite started beside it fails the run.
 * @param {string} name the suite's name in its stamps and its case
 * @param {string[]} [watched] the suites that must not start inside this span; none, no watch
 * @returns {string} the suite's text
 */
const stamped = (name, watched = []) => SUITE(`${MEET}
const { waitTimedOut } = require(${JSON.stringify(HARNESS)});
const watched = ${JSON.stringify(watched.map((other) => `start ${other}`))};
const startedIn = () => seen('stamps.txt') && fs.readFileSync(path.join(root, 'stamps.txt'), 'utf8').split('\\n').some((line) => watched.includes(line));
test('${name} stamps its span', async (t) => {
  mark('stamps.txt', 'start ${name}\\n');
  if (watched.length > 0) {
    await assert.rejects(t.waitFor(() => assert.ok(startedIn()), { interval: 1, timeout: ${WATCH_MS} }), waitTimedOut, 'a watched suite started inside ${name}\\'s span');
  }
  mark('stamps.txt', 'end ${name}\\n');
});
`);

/** A list file's text, a leftover `test/lib/serial.js` or `test/lib/skip.js`, exporting `lists`. */
const listFile = (lists) => `module.exports = ${JSON.stringify(lists)};\n`;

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
 * A fresh scratch repo, a git work tree unless `git` is false, with a scratch home.
 * `write(files)` writes each path from the root (a string as text, anything else as JSON);
 * `read(rel)` is a file's text or null; `run(args, { cwd, env, bins })` runs the
 * runner in the root (or `cwd` under it), each of `bins` first on PATH, to its end;
 * `start` with the same arguments, and a `deadline` for the door's `start`, leaves it running.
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
    const res = spawnSync(process.execPath, [RUNNER, ...args], { ...optsOf(opts), encoding: 'utf8', timeout: SPAWN_DEADLINE });
    return { code: res.status, output: `${res.stdout || ''}${res.stderr || ''}`, stderr: res.stderr || '' };
  };
  // The runner left running, as the door's `start` hands it back.
  const startRun = (args = [], opts = {}) => start(process.execPath, [RUNNER, ...args], { ...optsOf(opts), deadline: opts.deadline });
  return {
    root, home, write, read, run, start: startRun,
  };
};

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
  RUNNER, HARNESS, SUITE, MEET, meetCase, stamped, MOD_FILES, listFile, mkWorld, claudeStub,
};
