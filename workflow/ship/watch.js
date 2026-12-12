#!/usr/bin/env node
/* eslint-disable no-console */
// workflow/ship/watch.js: the ship's CI wait, a library of the ship program (ship.js):
// a pushed sha in and one answer out. 0 green (or no CI for push), 1 red, 2 a sha
// this clone does not know, 3 not queued yet, 4 gh failed or the watch did not
// finish, 5 a watch already running, 130 interrupted; the lines and the log:
// `workflow/README.md`, the ship/watch.js row. watchCi runs this file as
// `--watch-body <sha>`, detached, and tails its log.
// Usage: const { watchCi } = require('./watch');

const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const { spawn } = require('../lib/run');
const { repoRoot, headSha, currentBranch } = require('../lib/git');
const { readOrNull } = require('../lib/read');
const { exitOf, startFailed } = require('../lib/detach');
const { msOf } = require('../lib/bounded');
const { REFUSED_MS } = require('../lib/platform');
const { lastLines } = require('../lib/attach');
const { run } = require('../lib/runs');
const { bodyEnd, unfinished } = require('../lib/body');
const { runPaths, LogsDirError } = require('../lib/run-paths');
const { sayAs } = require('../lib/say');
const { listensTo } = require('./triggers');
const { parseJson, isPlain } = require('../../hooks/mods/settings.js');
const { ghSaid } = require('../../hooks/mods/gh.js');

const BODY = '--watch-body';
const WATCHING = 'ci-watch: watching ';

// The ms between two tries, unless WORKKIT_CI_WATCH_INTERVAL sets it.
const CI_WATCH_INTERVAL = 10000;

// The lines of a red run's failed log a red answer prints.
const LOG_TAIL = 40;

// How long a refusal waits for a running watch's first line, in reads 100ms apart.
const SHA_READS = 20;
const SHA_READ_MS = 100;

const say = sayAs('ci-watch');

/** The body's end with its code, its line said already. */
class Done extends Error {
  constructor(code) {
    super(`ci-watch: exit ${code}`);
    this.name = 'Done';
    this.code = code;
  }
}

/** One line on stderr, then the body's end with <code>. */
const stop = (code, line) => {
  say(line);
  throw new Done(code);
};

/** The repo's root, or the folder the call was made in outside a repo. */
const rootHere = () => repoRoot(process.cwd()) ?? fs.realpathSync(process.cwd());

const firstLine = (text) => text.split('\n')[0];

/** Whether a list element reads as jq reads a row: an object, or null. */
const isRow = (value) => value === null || isPlain(value);

/** A field as jq -r prints it: nothing for null, false or none. */
const textOf = (value) => (value === null || value === undefined || value === false ? '' : String(value));

/** `gh <args>`, its stdin closed: its code, stdout and stderr as text. */
const gh = (args) => new Promise((resolve) => {
  const child = spawn('gh', args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const out = [];
  const err = [];
  // A launch run.js refused comes back with no streams, only its error.
  child.stdout?.on('data', (chunk) => out.push(chunk));
  child.stderr?.on('data', (chunk) => err.push(chunk));
  let settled = false;
  const settle = (code, extra = '') => {
    if (settled) return;
    settled = true;
    resolve({ code, out: Buffer.concat(out).toString(), err: `${Buffer.concat(err).toString()}${extra}` });
  };
  child.on('error', (error) => settle(startFailed, `${error.message}\n`));
  child.on('close', (code, signal) => settle(exitOf(code, signal)));
});

/**
 * The body's steps over one sha: each gh call, and each wait between tries,
 * ends the body once a signal came, so nothing starts after it.
 */
const stepsOf = (sha, aborted) => {
  const root = rootHere();
  // A count that is no whole number of 1 or more would ask nothing or wait past its last ask.
  const triesSet = Number(process.env.WORKKIT_CI_WATCH_TRIES);
  const tries = Number.isInteger(triesSet) && triesSet >= 1 ? triesSet : 6;
  let wait;
  try {
    wait = msOf(process.env, 'WORKKIT_CI_WATCH_INTERVAL', CI_WATCH_INTERVAL);
  } catch (err) {
    if (err.code !== REFUSED_MS) throw err;
    stop(1, err.message);
  }
  const halted = () => {
    if (aborted.aborted) throw new Done(1);
  };
  const ask = async (args) => {
    const res = await gh(args);
    halted();
    return res;
  };
  // The wait between two tries, ended by a signal.
  const pause = () => sleep(wait, undefined, { signal: aborted }).catch(halted);

  // The sha's runs; gh failing, or answering anything but a run list, is exit 4.
  const listRuns = async () => {
    const res = await ask(['run', 'list', '--commit', sha, '--json', 'databaseId,name,status,conclusion,url']);
    if (res.code !== 0) stop(4, `gh run list --commit ${sha} failed: ${ghSaid({ stderr: res.err })}`);
    const list = parseJson(res.out);
    if (!Array.isArray(list) || !list.every(isRow)) stop(4, `gh run list --commit ${sha} answered no run list: ${firstLine(res.out)}`);
    return list.map((row) => ({ id: textOf(row?.databaseId), name: textOf(row?.name), url: textOf(row?.url) }));
  };

  // The runs, asked `tries` times `wait` ms apart while the list stays empty.
  const awaitRuns = async () => {
    let rows = [];
    for (let attempt = 1; attempt <= tries; attempt += 1) {
      rows = await listRuns();
      if (rows.length > 0) break;
      if (attempt < tries) await pause();
    }
    return rows;
  };

  // The open PR's number for the branch whose tip is the sha, '' when there is
  // none, the HEAD is detached or the tip is another commit: CI that never runs
  // on the branch's push may run on its PR.
  const openPr = async () => {
    const name = currentBranch(root);
    if (name === null || headSha(root) !== sha) return '';
    const res = await ask(['pr', 'list', '--head', name, '--state', 'open', '--json', 'number,url', '--limit', '1']);
    if (res.code !== 0) stop(4, `gh pr list --head ${name} failed: ${ghSaid({ stderr: res.err })}`);
    const list = parseJson(res.out);
    if (!Array.isArray(list) || (list.length > 0 && !isRow(list[0]))) stop(4, `gh pr list --head ${name} answered no PR list: ${firstLine(res.out)}`);
    return textOf(list[0]?.number);
  };

  // Whether any workflow at the repo's toplevel runs on the event.
  const triggeredOn = (event) => {
    const dir = path.join(root, '.github', 'workflows');
    const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => /^[^.].*\.ya?ml$/.test(name)) : [];
    return names.some((name) => listensTo(path.join(dir, name), event));
  };

  // One run watched to its end. A failed watch is no answer: a finished run's own
  // conclusion decides, and one not finished is watched again, `tries` watches in all.
  const watchRun = async ({ id, name, url }) => {
    const green = () => {
      console.log(`ci-watch: green: ${name} ${url}`);
      return 0;
    };
    let shown = null;
    for (let attempt = 1; ; attempt += 1) {
      const watched = await ask(['run', 'watch', id, '--exit-status']);
      if (watched.code === 0) return green();
      const view = await ask(['run', 'view', id, '--json', 'conclusion,jobs']);
      shown = view.code === 0 ? parseJson(view.out) : null;
      if (isPlain(shown) && textOf(shown.conclusion) !== '') break;
      const error = ghSaid({ stderr: `${watched.err}${view.err}` });
      if (attempt >= tries) stop(4, `gh run watch ${id} failed: ${error}`);
      say(`gh run watch ${id} failed: ${error}; watching again (${attempt + 1} of ${tries})`);
      await pause();
    }
    if (shown.conclusion === 'success') return green();
    const failed = (Array.isArray(shown.jobs) ? shown.jobs : []).find((job) => job?.conclusion === 'failure');
    say(`RED: ${name}, job ${textOf(failed?.name) || 'unknown'}: ${url}`);
    const logged = await ask(['run', 'view', id, '--log-failed']);
    process.stderr.write(lastLines(Buffer.from(logged.out), LOG_TAIL));
    return 1;
  };

  return {
    awaitRuns, openPr, triggeredOn, watchRun,
  };
};

/**
 * The body: its first line names the sha, its last is always its exit code.
 * @param {string} sha the full sha
 * @returns {Promise<number>} the exit code
 */
const watchBody = async (sha) => {
  const steps = stepsOf(sha, bodyEnd('ci-watch'));
  console.log(`${WATCHING}${sha}`);
  let rows = await steps.awaitRuns();
  const pr = rows.length === 0 && steps.triggeredOn('pull_request') ? await steps.openPr() : '';
  if (pr !== '') {
    console.log(`ci-watch: waiting for PR #${pr}'s run for ${sha}`);
    rows = await steps.awaitRuns();
    if (rows.length === 0) stop(3, `run not queued yet for ${sha} (PR #${pr})`);
  }
  if (rows.length === 0) {
    if (steps.triggeredOn('push')) stop(3, `run not queued yet for ${sha}`);
    console.log('ci-watch: no CI configured for push');
    return 0;
  }
  let status = 0;
  for (const row of rows) {
    if (await steps.watchRun(row) !== 0) status = 1;
  }
  return status;
};

/** The sha a running watch names on its log's first line, waited for, since a body just launched may not have written it yet. */
const watchedSha = async (log) => {
  for (let read = 0; read < SHA_READS; read += 1) {
    const line = firstLine(readOrNull(log) ?? '');
    if (line.startsWith(WATCHING)) return line.slice(WATCHING.length);
    await sleep(SHA_READ_MS);
  }
  return 'an unlogged sha';
};

/**
 * The foreground: this file run again as the body, detached, and its code
 * answered. A held lock is 5, nothing run. A code the body never logged is
 * the runner failing, which is no answer, never a red.
 * @param {string} sha the full sha
 * @param {function(string): void} say the caller's line, for the foreground's own lines
 * @returns {Promise<number>} the exit code
 */
const foreground = async (sha, say) => {
  let paths;
  try {
    paths = await runPaths(rootHere(), 'ci');
  } catch (err) {
    // A bad logs.dir is no answer, never a red.
    if (!(err instanceof LogsDirError)) throw err;
    say(err.message);
    return 4;
  }
  const { log } = paths;
  const done = await run({ ...paths, root: null, argv: [process.execPath, __filename, BODY, sha] });
  if (done.int) return done.rc;
  if (done.held !== null) {
    say(`a watch is already running for ${await watchedSha(log)} (pid ${done.held}); its output is in ${log}`);
    return 5;
  }
  if (unfinished(done, log, 'ci-watch')) {
    say(`the watch did not finish, so there is no answer; its output is in ${log}`);
    return 4;
  }
  return done.rc;
};

/**
 * The ship's CI wait on one pushed commit, run from inside its repo; the body's
 * lines stay in its own log, `ci-watch:` each, tailed into the caller's.
 * @param {string} sha the commit's full sha (`gh run list --commit` matches the full id only)
 * @param {function(string): void} say the ship's line
 * @returns {Promise<number>} the answer's code
 */
const watchCi = (sha, say) => foreground(sha, say);

/** The detached body's call, `--watch-body <full sha>`. */
const bodyMain = async (argv) => {
  const [flag, sha, ...rest] = argv;
  if (flag !== BODY || rest.length > 0 || !/^[0-9a-f]{40}$/i.test(sha ?? '')) {
    say(`usage: watch.js ${BODY} <full sha>`);
    return 2;
  }
  return watchBody(sha);
};

module.exports = { watchCi };

if (require.main === module) {
  bodyMain(process.argv.slice(2))
    .catch((err) => {
      if (!(err instanceof Done)) throw err;
      return err.code;
    })
    // Set the code, never process.exit(): the body's last line follows its output.
    .then((code) => { process.exitCode = code; });
}
