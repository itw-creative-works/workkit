// The computer's test workers, shared by every run of this runner the account
// has going, so many chats testing at once do not each fill every core. A run
// says in a file of its own how many workers it can use, and reads every other
// run's to work out its part. No run holds a lock or waits its turn: each
// always has one worker of its own. A run that starts beside a wide one takes its part at once, so
// the two are over the total until enough of the wide one's suites have ended.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// How often a run writes its file again, and how old one gets before it counts for nothing: a run that was killed leaves its own.
const BEAT_MS = 5_000;
const STALE_MS = 30_000;
// How long one look at the other runs serves.
const LOOK_MS = 500;

// The folder of the runs' files, or `off`.
const SHARE_VAR = 'WORKKIT_TEST_SHARE';
const OFF = 'off';
// Set by a root run on each package it starts (lib/workspace-packages.js).
export const COVERED_VAR = 'WORKKIT_TEST_COVERED';

// A run that shares with nobody is as wide as its pool.
const ALONE = { want: () => {}, part: () => Infinity };

/**
 * One run's part of <total> workers: the smallest wants are met first, and the
 * rest is split evenly, so what a narrow run leaves goes to the wide ones.
 * @param {{id: number, want: number, least: number}} mine
 * @param {Array<{id: number, want: number, least: number}>} others
 * @param {number} total
 * @returns {number} from its `least` to its `want`
 */
export const partOf = (mine, others, total) => {
  const runs = [mine, ...others].sort((a, b) => a.want - b.want || a.id - b.id);
  let left = total;
  for (const [i, run] of runs.entries()) {
    const part = Math.max(run.least, Math.min(run.want, Math.floor(left / (runs.length - i))));
    if (run === mine) return part;
    left = Math.max(0, left - part);
  }
  throw new Error('partOf: unreachable, since runs holds mine');
};

// The account's own home, never HOME: a proof's command has a home of its own, and it shares this computer all the same.
const accountHome = () => {
  try {
    return os.userInfo().homedir;
  } catch {
    // An account with no entry, as in some containers.
    return os.homedir();
  }
};

// The kit's cache folder. Its home is cacheDirOf (the kit's hooks/mods/log.js), which this
// package does not ship; the kit's test/runner-share.test.js holds the two equal.
export const CACHE_DIR = path.join(accountHome(), '.cache', 'workkit');

// Where the runs meet with no folder named.
export const RUNS_DIR = path.join(CACHE_DIR, 'test-runs');

// The other runs' files in <dir>, a stale one removed; none when the folder went meanwhile. A file
// that is not a run's own, by its name and its text, is left alone: the folder can be anybody's.
const othersIn = (dir) => {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((name) => /^\d+$/.test(name) && name !== String(process.pid)).flatMap((name) => {
    const at = path.join(dir, name);
    try {
      // Empty while its run writes it: the next look has it.
      const said = /^(\d+) (\d+)$/.exec(fs.readFileSync(at, 'utf8'));
      if (said === null) return [];
      if (Date.now() - fs.statSync(at).mtimeMs > STALE_MS) {
        fs.rmSync(at, { force: true });
        return [];
      }
      return [{ id: Number(name), want: Number(said[1]), least: Number(said[2]) }];
    } catch {
      // Its run ended meanwhile.
      return [];
    }
  });
};

/** The runs a suite starts take no part of their own: the suite is one of its run's workers already. */
export const leaveShare = () => { process.env[SHARE_VAR] = OFF; };

/** Whether this run shares with nobody, the times it keeps for the next run (lib/suite-times.js) included. */
export const sharesNothing = () => process.env[SHARE_VAR] === OFF;

/**
 * This run's place among the account's runs, until the process exits. A root run
 * counts each package it starts as one of its own workers (COVERED_VAR), so a package's run asks only for more.
 * @param {number} total the workers all runs share
 * @returns {{want: function(number): void, part: function(): number}} `want(n)`
 *   says how many workers the run can use now; `part()` how many it may have, at least one
 */
export const joinShare = (total) => {
  const own = process.env[COVERED_VAR] ? 1 : 0;
  delete process.env[COVERED_VAR];
  const dir = process.env[SHARE_VAR] || RUNS_DIR;
  if (dir === OFF) return ALONE;
  const mine = { id: process.pid, want: 0, least: 1 - own };
  const file = path.join(dir, String(process.pid));
  // Whether the file could be written, its folder made again when somebody cleared the cache.
  const say = () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, `${mine.want} ${mine.least}`);
      return true;
    } catch {
      return false;
    }
  };
  // Nowhere to meet the others, as in a home nobody can write in.
  if (!say()) return ALONE;
  setInterval(say, BEAT_MS).unref();
  process.on('exit', () => fs.rmSync(file, { force: true }));
  let looked = 0;
  let part = 1;
  return {
    want: (n) => {
      const past = Math.max(0, n - own);
      if (past === mine.want) return;
      mine.want = past;
      say();
    },
    part: () => {
      if (Date.now() - looked >= LOOK_MS) {
        part = partOf(mine, othersIn(dir), total) + own;
        looked = Date.now();
      }
      return part;
    },
  };
};
