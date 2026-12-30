#!/usr/bin/env node
/* eslint-disable no-console */
// The kit's test runner, over the repo at the cwd: the suites lib/pick.js
// picks, each in a worker process on Node's own runner, a parallel wave, the
// slowest first, then the serial tail (the suites named `*.serial.test.js`), then the
// workspace packages' own `npm test` in a pool, totalled; non-zero on any failure. Suite
// paths after `--` narrow the run, `--filter=<text>` its cases and each
// package's, `--pool=<n>` the most suites or packages at once (else widthOf's),
// never inside a package. A repo reaches it through `workkit test`, the package's bin.

import fs from 'node:fs';
import { constants } from 'node:os';
import { once } from 'node:events';
import { fork } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { suiteName } from './lib/suites.js';
import { readFilter, readPool, writtenPaths } from './lib/suite-path.js';
import { pickSuites } from './lib/pick.js';
import { packagesOf, runPackage, packageOutcome } from './lib/workspace-packages.js';
import {
  runNodeTest, endedMessage, howEnded, lastOutput,
} from './lib/node-test.js';
import { heldOutput } from './lib/held-output.js';
import { suiteTimeoutOf, fileTimeout, FILE_TIMEOUT_VAR } from './lib/suite-timeout.js';
import { suiteMemoryOf, watchMemory } from './lib/suite-memory.js';
import { suiteTimes, knownCases } from './lib/suite-times.js';
import { doneSuites } from './lib/done-suites.js';
import { widthOf, takePart, casesFirst } from './lib/run-part.js';
import { endTree, endGroup, groupLives } from './lib/spawn.js';
import { indentRest } from './lib/log.js';
import { paint } from './lib/paint.js';
import { joinShare, leaveShare } from './lib/share.js';
import { openRunFolder, passRunFolder, dropFolderOf } from './lib/run-folder.js';
import { programPids, endPrograms } from './lib/shared-program.js';
import { kitModule } from './lib/kit-module.js';

// The kit's program starter: on Windows it finds an `npm.cmd` a raw start
// misses, and quotes each argument by its one rule.
const { spawn } = kitModule('run');

const SLOWEST = 5;
// How long a lane waits before it asks again whether the run may have another worker.
const SHARE_WAIT_MS = 200;
// How much of its output, the end, stays of a suite ended for its memory: the output may be what filled it.
const PAST_LIMIT_OUTPUT = 1024 * 1024;
// The signals the runner passes on to its workers' groups before it exits.
const PASSED_ON = ['SIGINT', 'SIGTERM', 'SIGHUP'];

// The pids of the workers still running, whether a signal is ending the run, and
// the pids whose groups that signal began to end.
const live = new Set();
let stopping = false;
let ending = [];

// The repo the run covers, the cwd, the filter text and the pool's width (each
// null without its flag) and the suite paths it was handed: `--` dropped, every
// other argument a suite path. A misused flag ends the run before any suite.
const parseArgs = (argv) => {
  const filtered = readFilter(argv);
  const pooled = readPool(filtered.rest);
  const error = filtered.error ?? pooled.error;
  if (error !== null) {
    console.error(error);
    process.exit(1);
  }
  return {
    root: process.cwd(), paths: writtenPaths(pooled.rest), filter: filtered.filter, pool: pooled.pool,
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

// The most MB a suite file may take with all it started (lib/suite-memory.js);
// a WORKKIT_SUITE_MEMORY it refuses ends the run before any suite.
const memoryLimit = () => {
  const { limit, error } = suiteMemoryOf();
  if (error !== null) {
    console.error(error);
    process.exit(1);
  }
  return limit;
};

// The workspace packages of <root>; a list that does not read ends the run with the line that says why.
const packagesIn = (root) => packagesOf(root, (message) => {
  console.error(message);
  process.exit(1);
});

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
 * Up to <width> of `start(item)` at once, in <items>' order, and past the first
 * no more than the run's part of the computer's workers (lib/share.js), each
 * result handed to <report> as it comes.
 * @param {Array} items
 * @param {number} width the most that run at once
 * @param {(item: any) => Promise<object>} start
 * @param {(item: any, end: object) => void} report
 * @param {{want: Function, part: Function}} share joinShare's
 * @returns {Promise<void>}
 */
const inPool = async (items, width, start, report, share) => {
  let next = 0;
  let running = 0;
  const sayWant = () => share.want(Math.min(width, running + items.length - next));
  const lane = async (isFirst) => {
    while (next < items.length) {
      // The first lane never waits, so a run always goes on.
      if (!isFirst && running >= share.part()) {
        await sleep(SHARE_WAIT_MS);
        continue;
      }
      const item = items[next++];
      running++;
      sayWant();
      const end = await start(item);
      running--;
      sayWant();
      report(item, end);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, (_, i) => lane(i === 0)));
};

/**
 * <report> held to <items>' order: each end is passed on once it and every item before it have ended.
 * @param {Array} items
 * @param {(item: any, end: object) => void} report
 * @returns {(item: any, end: object) => void}
 */
const inOrder = (items, report) => {
  const ends = new Map();
  let next = 0;
  return (item, end) => {
    ends.set(item, end);
    while (ends.has(items[next])) {
      report(items[next], ends.get(items[next]));
      next++;
    }
  };
};

// <text> on stdout, painted by Node's rule for it (lib/paint.js): the workers
// write plain text, so every color the run shows is put on here.
const show = (text) => process.stdout.write(paint(text, process.stdout));
const showLine = (line) => show(`${line}\n`);

// A time as every line of the run gives it, `1.2s`.
const secondsOf = (ms) => `${(ms / 1000).toFixed(1)}s`;

// The lists' order, by suite name whatever order the suites ended in; the entries of one suite keep theirs.
const bySuite = (a, b) => Number(a.suite > b.suite) - Number(a.suite < b.suite);

// How a suite or a package ended, for the run after this one (lib/done-suites.js), and the line
// by which a package's held output tells of a skipped case, since its counts hold none.
const endOf = (isRed, hasSkips) => {
  if (isRed) return 'red';
  return hasSkips ? 'skips' : 'green';
};
const SKIP_LINE = /^ *⊘ /m;

// Worker mode: runs one suite on Node's runner and sends its result as ONE
// message, then exits 0 once its output is flushed.
const runOne = async (suite, root, filter) => {
  const result = await runNodeTest(suite, suiteName(root, suite), filter);
  process.send(result, () => {
    process.stdout.write('', () => process.stderr.write('', () => process.exit(0)));
  });
};

// One suite in a worker process, handed the ms read from its text (empty for none) and what to run of it, a
// filter text or the full names of its cases: everything it wrote, both streams in arrival order, its message (null when
// it ended without one), its wall time in ms and why the runner ended its process group (null when it did not):
// <timeout> ms passed first, or its memory passed what the run's <watch> (watchMemory) allows.
const runWorker = (suite, { root, filter }, { own, timeout }, watch) => new Promise((resolve) => {
  // A run a signal is ending starts no more workers; its exit ends the wait.
  if (stopping) return;
  const began = Date.now();
  // Names go as a message, since a list of them may be longer than an argument can: an empty text stands for them.
  const names = Array.isArray(filter) ? filter : null;
  const argv = ['--worker', suite, root, String(own ?? ''), ...(filter === null ? [] : [names ? '' : filter])];
  // Its own process group off Windows, so endGroup reaches what the suite started in it.
  const child = fork(import.meta.filename, argv, {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'], detached: process.platform !== 'win32',
  });
  live.add(child.pid);
  const output = heldOutput(child, () => memory.grew());
  let result = null;
  let cut = null;
  let settled = false;
  // Ends the worker, <how> what its failure says; false for one that is over already:
  // a result that arrived wins, and a worker that exited is a crash.
  const endWorker = (how) => {
    if (cut !== null || result !== null || child.exitCode !== null || child.signalCode !== null) return false;
    cut = how;
    // No caller awaits the ladder, so its failure is the file's last output line.
    endGroup(child.pid).catch((err) => {
      output.add(Buffer.from(`${err.message}\n`));
      settle({ code: null, signal: null });
    });
    return true;
  };
  const watchdog = setTimeout(() => endWorker(`timed out after ${timeout}ms without a result`), timeout);
  const memory = watch(child.pid, output.bytes, (how) => {
    if (endWorker(how)) output.keepLast(PAST_LIMIT_OUTPUT);
  });
  const settle = (outcome) => {
    if (settled) return;
    settled = true;
    clearTimeout(watchdog);
    memory.end();
    resolve({ output: output.text(), result, ms: Date.now() - began, cut, ...outcome });
  };
  child.on('message', (message) => { result = message; });
  child.on('exit', () => { live.delete(child.pid); });
  child.on('close', (code, signal) => settle({ code, signal }));
  child.on('error', (err) => settle({ code: null, signal: null, error: err.message }));
  if (names) child.send(names);
});

// Off Windows each worker leads its own group, which a signal to the runner's
// never reaches: on one the runner ends every live worker's group and every shared program's, starts and prints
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
      ending = [...live, ...programPids()];
      await Promise.all(ending.map((pid) => endGroup(pid).catch((err) => console.error(err.message))));
      // The programs are over by now: this waits for their keepers.
      await endPrograms();
      process.exit(code);
    });
  }
};

// Why a worker that sent nothing ended: what the runner ended it for, else its exit
// code or signal, then the last lines it wrote, so the failure line alone says where it stopped.
const crashMessage = ({ output, code, signal, error, cut }) => {
  if (cut !== null) return `${cut}${lastOutput(output)}`;
  return endedMessage(error ? `did not run: ${error}` : howEnded({ code, signal }), output);
};

/**
 * One run over a repo: the whole of what `npm test` prints and exits with.
 * @param {string[]} argv `[--] [--filter=<text>] [--pool=<n>] [suite paths...]`, or a
 *   worker's `--worker <suite> <start folder> <own ms, or empty> [<filter text, empty for names sent as a message>]`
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
  // The file npm's script shell names for what ended green on this code, taken out alike, so
  // no suite and, unless other computers share it, no package's run leaves anything out by it.
  const doneFile = process.env.WORKKIT_TEST_DONE;
  delete process.env.WORKKIT_TEST_DONE;
  // The file it names for the count of skipped cases, taken out alike: with none told, no later run is answered from this one.
  const skipsFile = process.env.WORKKIT_TEST_SKIPS;
  delete process.env.WORKKIT_TEST_SKIPS;
  if (argv[0] === '--worker') {
    // A parent that is gone takes its workers with it, and each worker the
    // processes its suite started: off Windows its own group never hears the terminal.
    const runner = process.ppid;
    process.on('disconnect', () => {
      if (process.platform !== 'win32') endTree(process.pid, 'SIGINT');
      dropFolderOf(runner);
      process.exit(1);
    });
    // The timeout's ladder ends a worker through its exit handlers, so a
    // suite's scratch folders are removed.
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));
    // The suite process inherits the ms the runner read, so a call it could not read throws there.
    process.env[FILE_TIMEOUT_VAR] = argv[3];
    leaveShare();
    passRunFolder();
    await runOne(argv[1], argv[2], argv[4] === '' ? (await once(process, 'message'))[0] : argv[4] ?? null);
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
  const memory = watchMemory(memoryLimit());
  if (process.platform !== 'win32') passSignalsOn();
  const start = Date.now();
  const args = parseArgs(argv);
  const { root, filter } = args;
  // Ahead of the suites' search: a call that stops there has left its start in the file all the same.
  const done = doneSuites(doneFile, args);
  const width = widthOf(done);
  const pool = args.pool ?? width;
  const picked = takePart(root, startOf(args), done.part);
  if (picked.line !== null) showLine(picked.line);
  // How many cases of each suite in <dir> ran before, and how many this computer knows; a filter leaves some out itself.
  const casesIn = (dir) => ({ ran: done.ranIn(dir), known: filter === null ? knownCases(dir) : {} });
  const own = casesIn(root);
  // A green end stands for a suite, or for a package, only where each of its suites ran as many as are known.
  const isUneven = ({ ran, known }, names = Object.keys(known)) => names.some((name) => name in ran && name in known && ran[name] !== known[name]);
  const toRun = (suite) => !done.isGreen('suite', suiteName(root, suite)) || isUneven(own, [suiteName(root, suite)]);
  const suites = picked.suites.filter(toRun);
  const serial = picked.serial.filter(toRun);
  const packages = picked.packages.filter((pkg) => !done.isGreen('package', pkg.rel) || isUneven(casesIn(pkg.dir)));
  const timeouts = timeoutsOf(root, suites);
  const share = joinShare(width);
  // The folder the run's suites and packages share what they need in (lib/run-folder.js).
  openRunFolder();
  const times = suiteTimes(root, done.part?.times);
  // What to keep of each suite that ran whole: its ms, as of each package, over what the runs before told, and how many cases it had.
  const msBefore = (dir) => new Map(Object.entries(done.msIn(dir)));
  const wholeMs = msBefore(root);
  const wholeCases = new Map();
  // What a suite or a package takes whole, kept: where only its rest ran now, with what it took before. None of one with
  // cases left out by a filter, nor of a red one, which may have ended before its last case.
  const wholeTime = (name, ended, ms, isRest) => {
    const before = isRest ? wholeMs.get(name) : 0;
    if (filter !== null || ended === 'red' || before === undefined) return undefined;
    wholeMs.set(name, before + ms);
    return before + ms;
  };

  const suiteFailures = [];
  const skippedCases = [];
  const timings = [];
  let reported = 0;
  // The suites, then the packages, that were red before on this code and are green now.
  const turned = { suite: [], package: [] };

  // One finished suite: its block printed whole, its counts and time added.
  // Under a filter, a suite whose every case was left out prints and counts nothing,
  // and so does one that ends while a signal is ending the run.
  const report = (suite, outcome) => {
    if (stopping) return;
    const rel = suiteName(root, suite);
    const res = outcome.cut === null ? outcome.result : null;
    if (filter !== null && res && res.passed + res.failed + res.skips.length === 0) return;
    reported++;
    timings.push({ rel, ms: outcome.ms });
    const ended = endOf(res?.failed !== 0, res?.skips.length > 0);
    const ms = wholeTime(rel, ended, outcome.ms, outcome.ran !== undefined);
    if (ms !== undefined && outcome.ran === undefined) wholeCases.set(rel, res.passed + res.skips.length);
    if (done.note('suite', rel, ended, { cases: res?.skips.map((s) => s.cases), ran: outcome.ran ?? res?.passed, ms })) turned.suite.push(rel);
    show(`\n▶ ${rel} (${secondsOf(outcome.ms)})\n${outcome.output}`);
    if (!res) {
      failed++;
      suiteFailures.push({ suite: rel, name: `run ${rel}`, message: crashMessage(outcome) });
      return;
    }
    passed += res.passed;
    failed += res.failed;
    for (const f of res.failures) {
      suiteFailures.push({ suite: rel, name: f.whole ? f.name : `${rel} › ${f.name}`, message: f.message });
    }
    for (const s of res.skips) {
      skippedCases.push({ suite: rel, name: `${rel} › ${s.name}`, reason: s.reason });
    }
  };

  const suitesOut = picked.suites.length - suites.length;
  const packagesOut = picked.packages.length - packages.length;
  const someLeftOut = suitesOut + packagesOut > 0;
  if (someLeftOut) showLine(`${suitesOut} suites and ${packagesOut} packages were green on exactly this code in the run before, so they are left out`);
  // What each suite that skipped cases on another computer has left to run here: those cases.
  const casesLeft = new Map(suites.map((suite) => [suite, done.casesOf(suiteName(root, suite))]).filter(([, cases]) => cases !== null));
  if (casesLeft.size > 0) showLine(`${casesLeft.size} suite${casesLeft.size === 1 ? ' runs' : 's run'} only the cases that were skipped there`);
  if (filter !== null) showLine(`filter: ${filter}`);

  // The parallel wave: at most <pool> workers at a time, the slowest first where
  // more than one runs, each block printed as its suite ends. Then the serial
  // tail, one at a time, in the sorted list's order.
  const inSerial = new Set(serial);
  const wave = suites.filter((suite) => !inSerial.has(suite));
  const startSuite = (suite) => {
    const rel = suiteName(root, suite);
    const run = (cases) => runWorker(suite, { root, filter: cases ?? filter }, timeouts.get(suite), memory.watch);
    if (!casesLeft.has(suite) && !done.isGreen('suite', rel)) return run(null);
    const left = { cases: casesLeft.get(suite) ?? [], ran: own.ran[rel], known: own.known[rel] };
    return casesFirst(rel, left, run, (line) => { if (!stopping) showLine(line); });
  };
  await inPool(pool > 1 ? times.slowestFirst(wave) : wave, pool, startSuite, report, share);

  if (serial.length > 0) share.want(1);
  for (const suite of serial) {
    report(suite, await startSuite(suite));
  }

  // A worker that ended while a signal is ending the run lets the wave finish:
  // the signal's handler exits the run, so no package or totals follow.
  if (stopping) return;

  // Whether a case of the root's own matched the filter, skipped ones included;
  // what is left out as green before did.
  const rootMatched = someLeftOut || passed + failed + skippedCases.length > 0;

  const rows = [];
  const packageFailures = [];
  let packagesMatched = false;
  let skippingPackages = 0;
  // One finished package: its held block printed whole, then its row, counts
  // and failure. One that ends while a signal is ending the run prints nothing.
  const reportPackage = (pkg, { output, noMatch, outcome }) => {
    if (stopping) return;
    show(`\n▶ ${pkg.name}: npm test\n${output}`);
    if (!noMatch) packagesMatched = true;
    rows.push(outcome.row);
    passed += outcome.passed;
    failed += outcome.failed;
    if (outcome.failure) packageFailures.push(outcome.failure);
  };

  // The packages, at most the pool's width at a time, each on its own runner, its
  // output held and printed in folder order. Each end is noted as it comes, so a run
  // killed later still leaves it. A run a signal is ending starts no more; its exit ends the wait.
  const startPackage = async (pkg) => {
    if (stopping) await new Promise(() => {});
    const began = Date.now();
    const end = await runPackage(pkg, filter, { spawn, live, doneFile: done.isShared ? doneFile : null });
    const took = Date.now() - began;
    const outcome = packageOutcome(pkg.name, end);
    const ended = endOf(outcome.failure !== null, SKIP_LINE.test(stripVTControlCharacters(end.output)));
    if (ended === 'skips') skippingPackages++;
    // By a shared file it leaves out what of it ran there.
    const ms = wholeTime(pkg.rel, ended, took, Object.keys(done.ranIn(pkg.dir)).length > 0);
    if (!stopping && !end.noMatch && done.note('package', pkg.rel, ended, { ms })) turned.package.push(pkg.name);
    return { ...end, outcome };
  };
  await inPool(packages, pool, startPackage, inOrder(packages, reportPackage), share);
  // Every suite is over, so what they shared ends too; a signal's own end does it itself.
  if (!stopping) await endPrograms();
  if (stopping) return;

  times.keep(wholeMs, wholeCases);
  // A package left out starts no runner here that keeps what its suites took there.
  for (const { dir } of picked.packages.filter((pkg) => !packages.includes(pkg))) suiteTimes(dir).keep(msBefore(dir), new Map());
  const elapsed = secondsOf(Date.now() - start);
  const caseNote = skippedCases.length ? `, ${skippedCases.length} case${skippedCases.length === 1 ? '' : 's'} skipped` : '';
  const packageNote = rows.length ? `, ${rows.length} package${rows.length === 1 ? '' : 's'}` : '';
  if (rows.length) showLine(`\n${rows.join('\n')}`);
  showLine(`\n${passed} passed, ${failed} failed${caseNote} (${elapsed}, ${reported} suite${reported === 1 ? '' : 's'}${packageNote})`);
  if (timings.length) {
    const slowest = timings.sort((a, b) => b.ms - a.ms).slice(0, SLOWEST);
    showLine(`slowest: ${slowest.map(({ rel, ms }) => `${rel} ${secondsOf(ms)}`).join(', ')}`);
  }
  const blindLine = memory.blindLine();
  if (blindLine !== null) showLine(blindLine);
  // Red, then green on the same code: a failure by chance, never passed over in silence.
  for (const name of [...turned.suite.sort(), ...turned.package.sort()]) {
    showLine(`red before, green now with no change: ${name}`);
  }

  // Name every skipped case: a run must never quietly cover less than the
  // reader assumes.
  for (const s of skippedCases.sort(bySuite)) {
    showLine(`  ⊘ ${s.name}: ${indentRest(s.reason)}`);
  }

  if (failed > 0) {
    showLine('\nFailures:');
    for (const f of [...suiteFailures.sort(bySuite), ...packageFailures]) {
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
  // One line, since a script may start several runs; a package that skipped counts one.
  if (skipsFile) fs.appendFileSync(skipsFile, `${skippedCases.length + skippingPackages}\n`);
  // exitCode, not exit(): a block may still be draining into a slow pipe.
  process.exitCode = failed > 0 || noMatch ? 1 : 0;
};

if (import.meta.main) main(process.argv.slice(2));
