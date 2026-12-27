// How long each suite of a repo took when it last ran, kept for the next run, which
// starts the longest first: `{ "<suite>": <ms> }` in one file per package, in the
// kit's cache folder. The door does not re-export it.

import fs from 'node:fs';
import path from 'node:path';
import { suiteName } from './suites.js';
import { CACHE_DIR, sharesNothing } from './share.js';
import { kitModule } from './kit-module.js';

const { writeWhole } = kitModule('whole-write');

const TIMES_DIR = path.join(CACHE_DIR, 'test-times');

// A package name as npm takes one, so any other text never leaves the folder.
const PACKAGE_NAME = /^(?:@[\w.~-]+\/)?[\w~-][\w.~-]*$/;

// The name of <root>'s package, else the folder's own.
const nameOf = (root) => {
  let name = '';
  try {
    name = String(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).name ?? '');
  } catch {
    // No package.json, or one that does not parse, which the runner speaks of itself.
  }
  return PACKAGE_NAME.test(name) ? name : path.basename(root);
};

// The times <file> holds; none when it is absent or cannot be read.
const timesIn = (file) => {
  try {
    const said = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Object.fromEntries(Object.entries(said).filter(([, ms]) => Number.isFinite(ms)));
  } catch {
    return {};
  }
};

// A run that shares with nobody reads no times and leaves none.
const NONE = { slowestFirst: (suites) => suites, keep: () => {} };

/**
 * The times of <root>'s suites.
 * @param {string} root the folder the runner starts in
 * @returns {{slowestFirst: (suites: string[]) => string[], keep: (times: Map<string, number>) => void}}
 *   `slowestFirst` orders absolute suite paths by last time, the longest first, one
 *   with no time before them all and equals as given; `keep` writes this run's ms by
 *   suite name over the earlier ones
 */
export const suiteTimes = (root) => {
  if (sharesNothing()) return NONE;
  const file = path.join(TIMES_DIR, `${nameOf(root)}.json`);
  return {
    slowestFirst: (suites) => {
      const times = timesIn(file);
      const last = new Map(suites.map((suite) => [suite, times[suiteName(root, suite)] ?? Infinity]));
      return suites.toSorted((a, b) => Number(last.get(b) > last.get(a)) - Number(last.get(b) < last.get(a)));
    },
    keep: (times) => {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        writeWhole(file, `${JSON.stringify({ ...timesIn(file), ...Object.fromEntries(times) }, null, 2)}\n`);
      } catch {
        // A home nobody can write in: the next run starts these suites by name.
      }
    },
  };
};
