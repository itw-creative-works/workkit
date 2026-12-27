/**
 * The folder the suites of one run share, a root run's packages among them, and
 * what is made once in it: an answer under a key, made by the first process that
 * asks while every other waits for it. The runner makes the folder and hands it on
 * in RUN_FOLDER_VAR; a suite run by `node <file>` makes its own, so it shares with
 * nobody. seed.js and shared-program.js stand on it. The door does not re-export it.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inspect } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { kitModule } from './kit-module.js';
import { idLives, processId } from './proc-state.js';
import { mkTmp } from './scratch.js';
import { COVERED_VAR } from './share.js';
import { suiteLimit } from './suite-timeout.js';

const { tempOwner } = kitModule('owned-temp');
const { pause, whileHeld, writeWhole } = kitModule('whole-write');

// The variable a runner hands its folder on in, to its workers, their suites and a root run's packages.
// Taken out at load, so a run or a program a suite starts never sees it.
export const RUN_FOLDER_VAR = 'WORKKIT_TEST_FOLDER';
const handed = process.env[RUN_FOLDER_VAR];
delete process.env[RUN_FOLDER_VAR];
// Whether a root run started this one. A suite that loads no door lets the variable
// through to a run it starts, and that run's folder is its own all the same.
const ofRoot = process.env[COVERED_VAR] !== undefined;

// A key's folder holds one folder for each try at its answer, the answer under that try's name once
// there is one, and the mark naming the process that is at it: NOBODY when its try failed.
const TRY = 'try-';
const ANSWER = 'answer-';
const ANSWERED = /^answer-(try-[^.]+)$/;
const MAKER = 'maker-';
const NOBODY = '0';

// How often a waiting process looks for the answer, and how often it asks whether the
// maker still runs, which starts a `ps` or two on a Mac.
const LOOK_MS = 50;
const MAKER_LOOK_MS = 1000;
// How long a wait goes on before its suite's output says what it is for.
const SAY_AFTER_MS = 30000;
// How long before its suite's time is over a wait fails by itself, a quarter of that time at most.
const LIMIT_GAP_MS = 10000;

let folder = handed ?? null;

/** The run's folder, made at the first call where no runner handed one, and gone at this process's exit then. */
export const runFolder = () => {
  folder ??= mkTmp('workkit-run-');
  return folder;
};

/** The process whose run the folder <dir> is, read from its name: the runner, or a suite run by `node <file>`. */
export const ownerOf = (dir) => tempOwner(path.basename(dir));

/** The run's folder handed to all this process starts from now on: a worker's call, for its suite's process. */
export const passRunFolder = () => { process.env[RUN_FOLDER_VAR] = runFolder(); };

/** The runner's folder for its run, the root's in a package a root run started, handed to its workers and packages. */
export const openRunFolder = () => {
  if (!ofRoot) folder = null;
  passRunFolder();
};

/**
 * The run's folder <dir> removed for the process <gone>, which was killed before it could, when it is that one's:
 * a worker's call, or a program's keeper's. The caller knows that it is gone, since a
 * process just killed can still read as alive for a moment.
 */
export const dropFolderOf = (gone, dir = runFolder()) => {
  if (ownerOf(dir) !== gone) return;
  // One another of them removes at the same time, or a suite still ending writes in, is tried again.
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
};

/** Throws unless <name>, what the suites of a run share a thing by, is a text. */
export const checkName = (who, name) => {
  if (typeof name !== 'string' || name === '') throw new TypeError(`${who}() shares by a name, got ${inspect(name)}`);
};

/** The folder in the run's that <kind> keeps the thing named by <parts> in, any JSON values. */
export const keyDir = (kind, ...parts) => path.join(
  runFolder(),
  `${kind}-${createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 16)}`,
);

const namesIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

/** The folder of each try at the answer of <dir>, a key's folder. */
export const triesIn = (dir) => namesIn(dir).filter((name) => name.startsWith(TRY)).map((name) => path.join(dir, name));

/** Whether <dir>, a key's folder, holds its answer. */
export const isAnswered = (dir) => namesIn(dir).some((name) => ANSWERED.test(name));

/**
 * The making of <dir>'s answer passed from one process to another, by a
 * rename of its mark, so of two that try one gets it.
 * @param {string} dir a key's folder
 * @param {string} from the id of the one that has it (processId)
 * @param {string} to the other's
 * @returns {boolean} false when another process has it by now
 */
export const passMaker = (dir, from, to) => {
  try {
    whileHeld(() => fs.renameSync(path.join(dir, `${MAKER}${from}`), path.join(dir, `${MAKER}${to}`)));
    return true;
  } catch {
    return false;
  }
};

// The id of the process that is at <dir>'s answer, undefined for a mark that is being renamed just now.
const makerOf = (dir) => namesIn(dir).find((name) => name.startsWith(MAKER))?.slice(MAKER.length);

// Whether this process makes <dir>'s answer from now on: the first to put the key's folder
// in place, its mark already in it, else the one that takes over from a maker that is gone.
const claim = (dir) => {
  if (!fs.existsSync(dir)) {
    const made = fs.mkdtempSync(path.join(path.dirname(dir), 'new-'));
    fs.writeFileSync(path.join(made, `${MAKER}${processId()}`), '');
    try {
      whileHeld(() => fs.renameSync(made, dir), { isHold: () => !fs.existsSync(dir) });
      return true;
    } catch (err) {
      // Another process was first: no rename puts a folder over one that holds a file.
      if (!fs.existsSync(dir)) throw err;
      fs.rmSync(made, { recursive: true, force: true });
      return false;
    }
  }
  const maker = makerOf(dir);
  return maker !== undefined && !idLives(maker) && passMaker(dir, maker, processId());
};

// <dir>'s answer and the folder of the try that made it; null with none yet.
const answerIn = (dir) => {
  const name = namesIn(dir).find((each) => ANSWERED.test(each));
  if (name === undefined) return null;
  try {
    return { answer: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), tryDir: path.join(dir, ANSWERED.exec(name)[1]) };
  } catch (err) {
    // Taken away meanwhile (dropAnswer).
    if (err.code === 'ENOENT') return null;
    throw err;
  }
};

/**
 * The answer of the try in <tryDir> taken away, since what it says is gone, so the next that asks makes another.
 * @param {string} tryDir
 * @returns {boolean} false when another process took it
 */
export const dropAnswer = (tryDir) => {
  try {
    whileHeld(() => fs.renameSync(path.join(path.dirname(tryDir), `${ANSWER}${path.basename(tryDir)}`), path.join(tryDir, 'gone')));
    return true;
  } catch {
    return false;
  }
};

// The waits before <dir>'s answer, each a yield of its ms. It returns that answer, or null once this process is
// its maker. <what> is said of a long wait, and in the error of one that would outlast the suite.
function* turnAt(dir, what) {
  const began = Date.now();
  let asked = 0;
  let isSaid = false;
  for (;;) {
    const there = answerIn(dir);
    if (there !== null) return there;
    if (Date.now() - asked >= MAKER_LOOK_MS) {
      if (claim(dir)) {
        // A maker that ended right after its answer left both.
        const left = answerIn(dir);
        if (left !== null) passMaker(dir, processId(), NOBODY);
        return left;
      }
      asked = Date.now();
    }
    const waited = Date.now() - began;
    const forWhom = () => `for process ${makerOf(dir)?.split('-', 1)[0]}, which is at it`;
    const limit = suiteLimit();
    // Only a runner holds a suite to its time.
    if (handed !== undefined && process.uptime() * 1000 >= limit - Math.min(LIMIT_GAP_MS, limit / 4)) {
      throw new Error(`${what}: waited ${Math.round(waited / 1000)}s ${forWhom()}, and this suite's time is nearly over`);
    }
    if (!isSaid && waited >= SAY_AFTER_MS) {
      isSaid = true;
      console.error(`${what}: still waits ${forWhom()}`);
    }
    yield LOOK_MS;
  }
}

// A new folder in <dir> for one try at its answer, so a try cut off leaves the next one nothing.
const newTry = (dir) => fs.mkdtempSync(path.join(dir, TRY));

// The answer <made> of the try in <tryDir>, kept for every later caller and given to this one as they get it.
const keep = (tryDir, made) => {
  const text = JSON.stringify(made);
  writeWhole(path.join(path.dirname(tryDir), `${ANSWER}${path.basename(tryDir)}`), text);
  return { answer: JSON.parse(text), tryDir };
};

/**
 * The answer of <dir>, made once in a run: by <make> in the first process that asks, or the next
 * one when that make failed or its process is gone, while each other caller waits for it. This one
 * waits as a build does, holding its process.
 * @param {string} dir keyDir's
 * @param {string} what the thing in a message, `seeded 'world'`
 * @param {(tryDir: string) => any} make fills the empty folder of its own it is given and answers plain JSON; its throw is the caller's
 * @returns {{answer: any, tryDir: string}} what <make> answered, and the folder it filled
 */
export const onceSync = (dir, what, make) => {
  const turn = turnAt(dir, what);
  let step = turn.next();
  while (!step.done) {
    pause(step.value);
    step = turn.next();
  }
  if (step.value !== null) return step.value;
  try {
    const tryDir = newTry(dir);
    return keep(tryDir, make(tryDir));
  } catch (err) {
    passMaker(dir, processId(), NOBODY);
    throw err;
  }
};

/** onceSync for a <make> that answers a promise: neither the wait nor the make holds the process. */
export const once = async (dir, what, make) => {
  const turn = turnAt(dir, what);
  let step = turn.next();
  while (!step.done) {
    await sleep(step.value);
    step = turn.next();
  }
  if (step.value !== null) return step.value;
  try {
    const tryDir = newTry(dir);
    return keep(tryDir, await make(tryDir));
  } catch (err) {
    passMaker(dir, processId(), NOBODY);
    throw err;
  }
};
