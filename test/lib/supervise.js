/**
 * What the suites of the detached supervisor's checks share: the check length a
 * case sets, the settings that set it and a root holding them, the frozen line, the reason a process
 * read is skipped and the skip value of a case that needs one, the fake commands, how long one lives,
 * the reads of what they leave, whether a started call has ended, the end of whatever a red case left running, a run lock folder made by hand and read back, a
 * process that acts on a lock once a file appears, a pid that has ended, a node
 * attached to a run through attachRun, the end wait a case sets in process, and a
 * detached body in Node with a command that rides out signals.
 * Consumers: test/scripts/detach.test.js, runs.test.js, lock.test.js, script-shell-deploy.test.js, script-shell-detached.test.js, prove.test.js, supervise.test.js,
 * watch.test.js, saved-runs.test.js, in-use.test.js, proof-dir.test.js, leftovers.test.js, tree.test.js, logs-dir.test.js, attach-floor.test.js, awake/hold.test.js, awake/manager.test.js, awake/awake.test.js, workflow-standards/loud-failures.test.js, workkit-cli/setup.test.js and test/lib/supervise-world.js,
 * and STAYS and SPINS: every suite and helper whose own fake command would never end by itself.
 */

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  endTree, pidIn, alive, start, mkTmp, SPAWN_TIMEOUT, CASE_TIMEOUT,
} = require('./harness');
const {
  IS_WINDOWS, jsPath, spawnSync, RUN_JS,
} = require('./platform');
const { underEnv } = require('./under-env');

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib');
const ATTACH = path.join(LIB, 'attach.js');

// A check of about a second, so two checks pass well inside the spawn timeout.
const CHECK_MINUTES = 0.02;

const NO_PROCESS_READ = 'the supervisor reads no processor time on Windows, so it gives no frozen or look verdict there';

/** The skip value of a case that needs a process read: the reason on Windows, else false. */
const skipOnWindows = () => IS_WINDOWS && NO_PROCESS_READ;

// The line a frozen run's log ends with, its minutes as the supervisor spells them.
const FROZEN_LINE = /^detach: no output and no processor use for \S+ minutes, so the run was ended \(exit 124\)$/;

// 2^30: past macOS's 99999, Linux's 2^22 and Windows's below 2^26, and a multiple of 4, as
// Windows drops a pid's two low bits; no system gives it to a process.
const NO_PID = 1073741824;

/** A `.workkit/settings.json` body setting `tests.check` to <check>, `enabled` on when <optIn>. */
const checkSettings = (check, optIn = false) => `${JSON.stringify({ ...(optIn ? { enabled: true } : {}), tests: { check } })}\n`;

/** A scratch folder whose `.workkit/settings.json` is <body>, a run's `--root`. */
const rootHolding = (body) => {
  const root = mkTmp('supervise-root-');
  fs.mkdirSync(path.join(root, '.workkit'));
  fs.writeFileSync(path.join(root, '.workkit', 'settings.json'), body);
  return root;
};

/** A scratch folder whose `.workkit/settings.json` sets `tests.check` to <check>. */
const rootWith = (check) => rootHolding(checkSettings(check));

/** The pid <file> holds, once the command has written it; <t> the case's context, whose waitFor waits. */
const pidOf = async (t, file) => {
  await t.waitFor(() => assert.ok(pidIn(file) > 0, `no pid was written to ${file}`), { timeout: SPAWN_TIMEOUT });
  return pidIn(file);
};

/** Whatever a red case left running, ended hard so the next case starts clean. */
const reap = (...pids) => {
  for (const pid of pids.filter(Boolean)) endTree(pid, 'SIGKILL');
};

// How long a fake command lives that would never end by itself, five times a case's own limit: a test run
// ended from outside runs no cleanup, so the command it left behind ends itself.
const FAKE_LIFE_MS = 5 * CASE_TIMEOUT;

/**
 * The JS that gives a fake command that life. STAYS, a call, keeps a node up until then and ends it, beside a poll or
 * a server too (`.unref()` on it where the command may end by itself first). SPINS, a loop's head, spins until then.
 */
const STAYS = `setTimeout(() => process.exit(1), ${FAKE_LIFE_MS})`;
const SPINS = `for (const lifeEnd = Date.now() + ${FAKE_LIFE_MS}; Date.now() < lifeEnd;)`;

// The fake commands, each writing its own pid to <pidFile> once it is set up:
// one that waits in silence, one that keeps a processor busy in silence.
const writesPid = (pidFile) => `require('fs').writeFileSync(${jsPath(pidFile)}, String(process.pid));`;
const silent = (pidFile) => `${writesPid(pidFile)}\n${STAYS};`;
const busy = (pidFile) => `${writesPid(pidFile)}\n${SPINS} {}`;

/** Whether a started <child> has exited or died of a signal. */
const ended = (child) => child.exitCode !== null || child.signalCode !== null;

/** A file's text, or '' while it is not there. */
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

/** The last line of <text>, its closing newline aside. */
const lastLine = (text) => text.replace(/\n$/, '').split('\n').pop();

/** <file>'s real path, so two spellings of one file compare equal. */
const realOf = (file) => { try { return fs.realpathSync(file); } catch { return `(unresolved) ${file}`; } };

/** A run lock folder made by hand at <lock>, holding each file <files> names (its claim and mark among them) with its text. */
const handLock = (lock, files) => {
  fs.mkdirSync(lock, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(lock, name), text);
  return lock;
};

/** A lock's `claim` text naming the mark `id.<tag>`: the taker's tag. */
const claimNaming = (tag) => `${tag}\n`;

/** A take's tag whose first field is <pid>, the process that made it. */
const tagOf = (pid) => `${pid}.1.1`;

/**
 * A node process that runs the JS statements <action> <ms> after <trigger> appears;
 * it lives on when <stays>.
 */
const actsAfter = (trigger, ms, action, stays = false) => start(process.execPath, ['-e', [
  "const fs = require('fs');",
  `const seen = setInterval(() => { if (!fs.existsSync(${jsPath(trigger)})) return; clearInterval(seen);`,
  `setTimeout(() => { ${action} }, ${ms}); }, 50);`,
  `${STAYS}${stays ? '' : '.unref()'};`,
].join('\n')]);

/**
 * A node process that writes the JS expression <text> to <file> <ms> after <trigger>
 * appears, whole through a rename from outside <file>'s folder; it lives on when <stays>.
 */
const writesAfter = (trigger, file, ms, text, stays = false) => {
  const next = path.join(path.dirname(path.dirname(file)), `${path.basename(file)}.next`);
  return actsAfter(trigger, ms, `fs.writeFileSync(${jsPath(next)}, ${text}); fs.renameSync(${jsPath(next)}, ${jsPath(file)});`, stays);
};

/** A pid no process can hold: the <nth> one (0 the first), each another, for a case that needs two. */
const deadPid = (nth = 0) => {
  const pid = NO_PID + 4 * nth;
  assert.ok(!alive(pid), `the pid ${pid} is gone`);
  return pid;
};

/** The names <lock> holds, sorted; null once the folder is gone. */
const holding = (lock) => (fs.existsSync(lock) ? fs.readdirSync(lock).sort() : null);

/**
 * The node argv of a call attached to supervisor <pid>'s run through attachRun
 * (workflow/lib/attach.js), in its own process, <marker> touched first when
 * given; it exits with the attach's rc.
 */
const attachArgv = (log, lock, pid, marker = null) => ['-e', [
  `const { attachRun } = require(${jsPath(ATTACH)});`,
  marker ? `require('fs').writeFileSync(${jsPath(marker)}, '');` : '',
  `attachRun(${jsPath(log)}, ${jsPath(lock)}, ${Number(pid)}).then((done) => { process.exitCode = done.rc; });`,
].join('\n')];

/** What <fn> resolves to, awaited with WORKKIT_RUN_END_TIMEOUT at <ms> in this process, the variable put back after. */
const underEndWait = (ms, fn) => underEnv({ WORKKIT_RUN_END_TIMEOUT: String(ms) }, fn);

/** The node source of a command that rides out HUP, INT and TERM and, once <go> exists, writes <ended> and exits <code>. */
const ridesSignals = (go, ended, code = 0) => [
  "const fs = require('fs');",
  "for (const s of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.on(s, () => {});",
  `setInterval(() => { if (fs.existsSync(${jsPath(go)})) { fs.writeFileSync(${jsPath(ended)}, ''); process.exit(${code}); } }, 50);`,
  `${STAYS};`,
].join('\n');

/**
 * The argv of a Node body under bodyEnd('probe') (workflow/lib/body.js): it writes its pid
 * to <pidFile>, runs `node -e <command>` and takes its code; <cleanup> is bodyEnd's cleanup, as source.
 */
const nodeBody = (pidFile, command, cleanup = '() => {}') => [process.execPath, '-e', [
  `const { bodyEnd } = require(${jsPath(path.join(LIB, 'body.js'))});`,
  `const { spawn } = require(${jsPath(RUN_JS)});`,
  `bodyEnd('probe', ${cleanup});`,
  writesPid(pidFile),
  `spawn(process.execPath, ['-e', ${JSON.stringify(command)}], { stdio: 'ignore' }).on('close', (code) => { process.exitCode = code; });`,
].join('\n')];

/**
 * detach.js launching <argv> with its log and done file in <dir>, under <env>, from <cwd>, the
 * run's settings read from <root> when given; the supervisor's pid it printed.
 */
const launchBody = (dir, argv, { root, env = process.env, cwd } = {}) => {
  const res = spawnSync(process.execPath, [path.join(LIB, 'detach.js'), path.join(dir, 'log'), path.join(dir, 'done'),
    ...(root ? ['--root', root] : []), '--', ...argv], { env, cwd, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, `detach.js exits 0, stderr: ${res.stderr}`);
  return Number(res.stdout.trim());
};

module.exports = {
  CHECK_MINUTES, NO_PROCESS_READ, skipOnWindows, FROZEN_LINE, checkSettings, rootHolding, rootWith, pidOf, reap,
  FAKE_LIFE_MS, STAYS, SPINS, writesPid, silent, busy, ended, read, lastLine, realOf, handLock, claimNaming, tagOf, actsAfter, writesAfter, deadPid, holding,
  attachArgv, underEndWait, ridesSignals, nodeBody, launchBody,
};
