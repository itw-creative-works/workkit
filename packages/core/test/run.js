#!/usr/bin/env node
/* eslint-disable no-console */
// The kit's test runner, over the repo at the cwd: the suites lib/pick.js
// picks, each in a worker process on Node's own runner, a parallel wave then
// the serial tail (the suites named `*.serial.test.js`), then the workspace
// packages' own `npm test` in a pool, totalled; non-zero on any failure. Suite
// paths after `--` narrow the run, `--filter=<text>` its cases and each
// package's, `--pool=<n>` the most suites or packages at once (else POOL),
// never inside a package. A repo reaches it through `workkit test`, the package's bin.

import fs from 'node:fs';
import { constants } from 'node:os';
import { fork } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { suiteName, POOL } from './lib/suites.js';
import { readFilter, readPool, writtenPaths } from './lib/suite-path.js';
import { pickSuites } from './lib/pick.js';
import { packagesOf, runPackage, packageOutcome, PlanError } from './lib/workspace-packages.js';
import { runNodeTest, endedMessage, howEnded } from './lib/node-test.js';
import { heldOutput } from './lib/held-output.js';
import { suiteTimeoutOf, fileTimeout, FILE_TIMEOUT_VAR } from './lib/suite-timeout.js';
import { endTree, endGroup, groupLives } from './lib/spawn.js';
import { indentRest } from './lib/log.js';
import { paint } from './lib/paint.js';
import { joinShare, leaveShare } from './lib/share.js';
import { kitModule } from './lib/kit-module.js';

// The kit's program starter: on Windows it finds an `npm.cmd` a raw start
// misses, and quotes each argument by its one rule.
const { spawn } = kitModule('run');

const SLOWEST = 5;
// How long a lane waits before it asks again whether the run may have another worker.
const SHARE_WAIT_MS = 200;
// The signals the runner passes on to its workers' groups before it exits.
const PASSED_ON = ['SIGINT', 'SIGTERM', 'SIGHUP'];

// The pids of the workers still running, whether a signal is ending the run, and
// the pids whose groups that signal began to end.
const live = new Set();
let stopping = false;
let ending = [];

// The repo the run covers, the cwd, the filter text (null without the flag),
// the pool's width (POOL without the flag) and the suite paths it was handed:
// `--` dropped, every other argument a suite path. A misused flag ends the run before any suite.
const parseArgs = (argv) => {
  const filtered = readFilter(argv);
  const pooled = readPool(filtered.rest);
  const error = filtered.error ?? pooled.error;
  if (error !== null) {
    console.error(error);
    process.exit(1);
  }
  return {
    root: process.cwd(), paths: writtenPaths(pooled.rest), filter: filtered.filter, pool: pooled.pool ?? POOL,
  };
};

// The timeout in ms a suite file runs under, its own <own> else the run's
// (lib/suite-timeout.js); a WORKKIT_SUITE_TIMEOUT it refuses ends the run before any suite.
const timeoutOf = (own = null) => {
  const { timeout, error } = suiteTimeoutOf(own);
  if (error !== null) {
    console.error(error);
    process.exit(1);
  }
  return timeout;
};

// Each picked suite's own ms read from its text (null for none) and the timeout it
// runs under, before any worker starts: a bad suiteTimeout() call ends the run, `<suite>:<line>: <message>`.
const timeoutsOf = (root, suites) => new Map(suites.map((suite) => {
  const { timeout: own, error } = fileTimeout(fs.readFileSync(suite, 'utf8'));
  if (error !== null) {
    console.error(`${suiteName(root, suite)}:${error}`);
    process.exit(1);
  }
  return [suite, { own, timeout: timeoutOf(own) }];
}));

// The workspace packages of <root>; a pattern the expansion refuses ends the
// run with the publish plan's own line, a package.json that does not parse by its path.
const packagesIn = (root) => {
  try {
    return packagesOf(root);
  } catch (err) {
    if (!(err instanceof PlanError)) throw err;
    console.error(err.message);
    process.exit(1);
  }
};

// What one run covers, or the line that ends it before any suite: the suites
// lib/pick.js picks, and the workspace packages with a `test` script that a run
// with no suite path starts, under a filter too, in folder order.
const startOf = ({ root, paths }) => {
  const picked = pickSuites({ root, paths });
  if (picked.error !== undefined) {
    console.error(picked.error);
    process.exit(1);
  }
  const packages = paths.length === 0 ? packagesIn(root).filter((pkg) => pkg.tested) : [];
  if (picked.suites.length === 0 && packages.length === 0) {
    console.error('No test file found (*.test.js, *.test.mjs, *.test.cjs)');
    process.exit(1);
  }
  return { ...picked, packages };
};

/**
 * Up to <width> of `start(item)` at once, and past the first no more than the
 * run's part of the computer's workers (lib/share.js), each result handed to
 * <report> in <items>' order once it and every item before it have ended.
 * @param {Array} items
 * @param {number} width the most that run at once
 * @param {(item: any) => Promise<object>} start
 * @param {(item: any, end: object) => void} report
 * @param {{want: Function, part: Function}} share joinShare's
 * @returns {Promise<void>}
 */
const inOrder = async (items, width, start, report, share) => {
  const ends = [];
  let next = 0;
  let printed = 0;
  let running = 0;
  const sayWant = () => share.want(Math.min(width, running + items.length - next));
  const lane = async (isFirst) => {
    while (next < items.length) {
      // The first lane never waits, so a run always goes on.
      if (!isFirst && running >= share.part()) {
        await sleep(SHARE_WAIT_MS);
        continue;
      }
      const i = next++;
      running++;
      sayWant();
      ends[i] = await start(items[i]);
      running--;
      sayWant();
      while (printed < items.length && ends[printed]) {
        report(items[printed], ends[printed]);
        printed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, (_, i) => lane(i === 0)));
};

// <text> on stdout, painted by Node's rule for it (lib/paint.js): the workers
// write plain text, so every color the run shows is put on here.
const show = (text) => process.stdout.write(paint(text, process.stdout));
const showLine = (line) => show(`${line}\n`);

// Worker mode: runs one suite on Node's runner and sends its result as ONE
// message, then exits 0 once its output is flushed.
const runOne = async (suite, root, filter) => {
  const result = await runNodeTest(suite, suiteName(root, suite), filter);
  process.send(result, () => {
    process.stdout.write('', () => process.stderr.write('', () => process.exit(0)));
  });
};

// One suite in a worker process, handed the ms read from its text (empty for none)
// and the filter text when there is one: everything it wrote, both streams in arrival
// order, its message (null when it ended without one), its wall time in ms and
// whether <timeout> ms passed first, which ends the worker's process group.
const runWorker = (suite, { root, filter }, { own, timeout }) => new Promise((resolve) => {
  // A run a signal is ending starts no more workers; its exit ends the wait.
  if (stopping) return;
  const began = Date.now();
  const argv = ['--worker', suite, root, String(own ?? ''), ...(filter === null ? [] : [filter])];
  // Its own process group off Windows, so endGroup reaches what the suite started in it.
  const child = fork(import.meta.filename, argv, {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'], detached: process.platform !== 'win32',
  });
  live.add(child.pid);
  const { chunks, text } = heldOutput(child);
  let result = null;
  let timedOut = false;
  let settled = false;
  const watchdog = setTimeout(() => {
    // A result that arrived wins, and a worker that already exited is a crash.
    if (result !== null || child.exitCode !== null || child.signalCode !== null) return;
    timedOut = true;
    // No caller awaits the ladder, so its failure is the file's last output line.
    endGroup(child.pid).catch((err) => {
      chunks.push(Buffer.from(`${err.message}\n`));
      settle({ code: null, signal: null });
    });
  }, timeout);
  const settle = (outcome) => {
    if (settled) return;
    settled = true;
    clearTimeout(watchdog);
    resolve({ output: text(), result, ms: Date.now() - began, timedOut, ...outcome });
  };
  child.on('message', (message) => { result = message; });
  child.on('exit', () => { live.delete(child.pid); });
  child.on('close', (code, signal) => settle({ code, signal }));
  child.on('error', (err) => settle({ code: null, signal: null, error: err.message }));
});

// Off Windows each worker leads its own group, which a signal to the runner's
// never reaches: on one the runner ends every live worker's group, starts and prints
// no more, and exits as the signal would, 128 plus its number. A second KILLs each group the
// first began to end that still lives, before any await, so a KILL to the runner after it cannot land first.
const passSignalsOn = () => {
  for (const signal of PASSED_ON) {
    process.on(signal, async () => {
      const code = 128 + constants.signals[signal];
      if (stopping) {
        // A gone group is skipped: endTree would fall back to its pid, anyone's by now.
        for (const pid of ending) {
          try { if (groupLives(pid)) endTree(pid, 'SIGKILL'); } catch (err) { console.error(err.message); }
        }
        process.exit(code);
      }
      stopping = true;
      ending = [...live];
      await Promise.all(ending.map((pid) => endGroup(pid).catch((err) => console.error(err.message))));
      process.exit(code);
    });
  }
};

// Why a worker that sent nothing ended: its timeout, exit code or signal, then
// the last lines it wrote, so the failure line alone says where it stopped.
const crashMessage = ({ output, code, signal, error, timedOut }, timeout) => {
  const how = timedOut ? `timed out after ${timeout}ms`
    : error ? `did not run: ${error}` : howEnded({ code, signal });
  return endedMessage(how, output);
};

/**
 * One run over a repo: the whole of what `npm test` prints and exits with.
 * @param {string[]} argv `[--] [--filter=<text>] [--pool=<n>] [suite paths...]`, or a
 *   worker's `--worker <suite> <start folder> <own ms, or empty> [<filter text>]`
 * @returns {Promise<void>}
 */
export const main = async (argv) => {
  // Node's run() runs no file under a variable its own test files inherit, so a
  // run a case starts in a scratch folder would run nothing; this run is its own.
  delete process.env.NODE_TEST_CONTEXT;
  // The file `workkit proof red` names for this run's counts; taken out, so a
  // run a suite starts writes no line of its own.
  const summaryFile = process.env.WORKKIT_TEST_SUMMARY;
  delete process.env.WORKKIT_TEST_SUMMARY;
  // The file a root run names for a package's no-match line, taken out alike.
  const noMatchFile = process.env.WORKKIT_TEST_NO_MATCH;
  delete process.env.WORKKIT_TEST_NO_MATCH;
  if (argv[0] === '--worker') {
    // A parent that is gone takes its workers with it, and each worker the
    // processes its suite started: off Windows its own group never hears the terminal.
    process.on('disconnect', () => {
      if (process.platform !== 'win32') endTree(process.pid, 'SIGINT');
      process.exit(1);
    });
    // The timeout's ladder ends a worker through its exit handlers, so a
    // suite's scratch folders are removed.
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));
    // The suite process inherits the ms the runner read, so a call it could not read throws there.
    process.env[FILE_TIMEOUT_VAR] = argv[3];
    leaveShare();
    await runOne(argv[1], argv[2], argv[4] ?? null);
    return;
  }

  let passed = 0;
  let failed = 0;
  // One line added on every exit the run makes itself, one before any suite
  // included, since one proof command may start several runs.
  if (summaryFile) {
    process.on('exit', () => fs.appendFileSync(summaryFile, `${JSON.stringify({ passed, failed })}\n`));
  }
  // A bad WORKKIT_SUITE_TIMEOUT stops the run at its start, whatever a file states.
  timeoutOf();
  if (process.platform !== 'win32') passSignalsOn();
  const start = Date.now();
  const args = parseArgs(argv);
  const { root, filter } = args;
  const { suites, serial, packages } = startOf(args);
  const timeouts = timeoutsOf(root, suites);
  const share = joinShare(POOL);

  const allFailures = [];
  const skippedCases = [];
  const timings = [];
  let reported = 0;

  // One finished suite: its block printed whole, its counts and time added.
  // Under a filter, a suite whose every case was left out prints and counts nothing,
  // and so does one that ends while a signal is ending the run.
  const report = (suite, outcome) => {
    if (stopping) return;
    const rel = suiteName(root, suite);
    const res = outcome.result;
    if (filter !== null && res && !outcome.timedOut && res.passed + res.failed + res.skips.length === 0) return;
    reported++;
    timings.push({ rel, ms: outcome.ms });
    show(`\n▶ ${rel}\n${outcome.output}`);
    if (!res || outcome.timedOut) {
      failed++;
      allFailures.push({ name: `run ${rel}`, message: crashMessage(outcome, timeouts.get(suite).timeout) });
      return;
    }
    passed += res.passed;
    failed += res.failed;
    for (const f of res.failures) {
      allFailures.push({ name: f.whole ? f.name : `${rel} › ${f.name}`, message: f.message });
    }
    for (const s of res.skips) {
      skippedCases.push({ name: `${rel} › ${s.name}`, reason: s.reason });
    }
  };

  if (filter !== null) showLine(`filter: ${filter}`);

  // The parallel wave: at most `--pool`'s width, else POOL, workers at a time, each
  // block printed once it and every suite before it have finished, so the
  // order is the sorted list's. Then the serial tail, one at a time, in the same order.
  const inSerial = new Set(serial);
  const wave = suites.filter((suite) => !inSerial.has(suite));
  await inOrder(wave, args.pool, (suite) => runWorker(suite, args, timeouts.get(suite)), report, share);

  if (serial.length > 0) share.want(1);
  for (const suite of serial) {
    report(suite, await runWorker(suite, args, timeouts.get(suite)));
  }

  // A worker that ended while a signal is ending the run lets the wave finish:
  // the signal's handler exits the run, so no package or totals follow.
  if (stopping) return;

  // Whether a case of the root's own matched the filter, skipped ones included.
  const rootMatched = passed + failed + skippedCases.length > 0;

  const rows = [];
  let packagesMatched = false;
  // One finished package: its held block printed whole, then its row, counts
  // and failure. One that ends while a signal is ending the run prints nothing.
  const reportPackage = (pkg, end) => {
    if (stopping) return;
    show(`\n▶ ${pkg.name}: npm test\n${end.output}`);
    if (!end.noMatch) packagesMatched = true;
    const outcome = packageOutcome(pkg.name, end);
    rows.push(outcome.row);
    passed += outcome.passed;
    failed += outcome.failed;
    if (outcome.failure) allFailures.push(outcome.failure);
  };

  // The packages, at most the pool's width at a time, each on its own runner, its
  // output held and printed in folder order as the wave's blocks are. A run a
  // signal is ending starts no more packages; its exit ends the wait.
  const startPackage = (pkg) => (stopping ? new Promise(() => {}) : runPackage(pkg, filter, { spawn, live }));
  await inOrder(packages, args.pool, startPackage, reportPackage, share);
  if (stopping) return;

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  const caseNote = skippedCases.length ? `, ${skippedCases.length} case${skippedCases.length === 1 ? '' : 's'} skipped` : '';
  const packageNote = rows.length ? `, ${rows.length} package${rows.length === 1 ? '' : 's'}` : '';
  if (rows.length) showLine(`\n${rows.join('\n')}`);
  showLine(`\n${passed} passed, ${failed} failed${caseNote} (${elapsed}s, ${reported} suite${reported === 1 ? '' : 's'}${packageNote})`);
  if (timings.length) {
    const slowest = timings.sort((a, b) => b.ms - a.ms).slice(0, SLOWEST);
    showLine(`slowest: ${slowest.map(({ rel, ms }) => `${rel} ${(ms / 1000).toFixed(1)}s`).join(', ')}`);
  }

  // Name every skipped case: a run must never quietly cover less than the
  // reader assumes.
  for (const s of skippedCases) {
    showLine(`  ⊘ ${s.name}: ${indentRest(s.reason)}`);
  }

  if (failed > 0) {
    showLine('\nFailures:');
    for (const f of allFailures) {
      showLine(`  - ${f.name}: ${indentRest(f.message)}`);
    }
  }
  // A filter that matched no case anywhere proves nothing, so it is no pass:
  // no case of the root's own, and every package it started wrote the no-match line.
  const noMatch = filter !== null && !rootMatched && !packagesMatched;
  if (noMatch) {
    console.error(`No case matches ${filter}`);
    if (noMatchFile) fs.appendFileSync(noMatchFile, `${JSON.stringify(filter)}\n`);
  }
  // exitCode, not exit(): a block may still be draining into a slow pipe.
  process.exitCode = failed > 0 || noMatch ? 1 : 0;
};

if (import.meta.main) main(process.argv.slice(2));
