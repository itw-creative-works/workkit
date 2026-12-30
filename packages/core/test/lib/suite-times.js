// How long each suite of a repo, and each workspace package, took when it last ran, by which the next run starts the
// longest suite first and a run is cut into parts, and how many cases each suite had:
// `{ "<suite, or the package's folder>": <ms>, "/cases": { "<suite>": <cases> } }` in one file per package, in the kit's
// cache folder. The door does not re-export it.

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

// The name the counts of cases stand under: no path from a folder starts with a `/`, and an older runner passes over what is no number.
const CASES = '/cases';

// The times <file> holds and its counts of cases; none when it is absent or cannot be read.
const heldIn = (file) => {
  let said = null;
  try {
    said = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // The first run, or a file somebody spoiled.
  }
  const numbersOf = (held) => Object.fromEntries(Object.entries(held ?? {}).filter(([, number]) => Number.isFinite(number)));
  return { times: numbersOf(said), cases: numbersOf(said?.[CASES]) };
};

const fileOf = (root) => path.join(TIMES_DIR, `${nameOf(root)}.json`);

// <items> by their ms, the longest first and equals as given.
const longestFirst = (items, msOf) => {
  const ms = new Map(items.map((item) => [item, msOf(item)]));
  return items.toSorted((a, b) => Number(ms.get(b) > ms.get(a)) - Number(ms.get(b) < ms.get(a)));
};

/**
 * The times <root>'s last runs left, by suite name and package folder.
 * @param {string} root the folder the runner starts in
 * @returns {Object<string, number>|null} null where they left none
 */
export const timesOf = (root) => {
  const times = sharesNothing() ? {} : heldIn(fileOf(root)).times;
  return Object.keys(times).length > 0 ? times : null;
};

/**
 * Whether a run in <root> kept its times since a moment, as every whole one on this runner does.
 * @param {string} root the folder the runner starts in
 * @param {number} from
 * @returns {boolean}
 */
export const keptSince = (root, from) => (fs.statSync(fileOf(root), { throwIfNoEntry: false })?.mtimeMs ?? 0) >= from;

/**
 * How many cases each of <root>'s suites had in its last whole green run on this computer, by suite name.
 * @param {string} root the folder the runner starts in
 * @returns {Object<string, number>} without a suite whose count is not known
 */
export const knownCases = (root) => (sharesNothing() ? {} : heldIn(fileOf(root)).cases);

/**
 * The times inside each package the root's runner told none of, as where a root script starts the runner in every package itself.
 * One it did tell goes to a part whole, so its files are no names to cut by.
 * @param {{dir: string, rel: string}[]} packages the workspace packages (lib/workspace-packages.js)
 * @param {Object<string, number>|null} own what the root's runner told, null for nothing
 * @param {(dir: string) => Object<string, number>|null} timesIn a package's own times, by name from its folder
 * @returns {Object<string, number>} by name from the root
 */
export const timesInside = (packages, own, timesIn) => Object.fromEntries(packages.filter(({ rel }) => own?.[rel] === undefined)
  .flatMap(({ dir, rel }) => Object.entries(timesIn(dir) ?? {}).map(([name, ms]) => [`${rel}/${name}`, ms])));

/**
 * Into how many parts a run is cut: one for each <each> ms it takes, and never more than <most>, or than there are names.
 * @param {number} ms
 * @param {{each: number, most: number, names: number}} by
 * @returns {number} one at least
 */
export const partCount = (ms, { each, most, names }) => Math.max(1, Math.min(Math.ceil(ms / each), most, names));

/**
 * One part of a run cut by time: the longest name first, each to the part that holds the least so far, one with no time
 * counting as the mean of the others. It goes by the names and the times alone, so every computer cuts alike.
 * @param {string[]} names of suites and packages, each once
 * @param {{index: number, of: number, times: Object<string, number>|null, first?: number}} part the first part is 1; `first` is
 *   how many parts on from it the longest name goes, the first by default
 * @returns {Set<string>} the names in that part
 */
export const cut = (names, {
  index, of, times, first = 0,
}) => {
  const known = names.map((name) => times?.[name]).filter(Number.isFinite);
  const mean = known.length > 0 ? known.reduce((sum, ms) => sum + ms, 0) / known.length : 1;
  const msOf = (name) => (Number.isFinite(times?.[name]) ? times[name] : mean);
  const parts = Array.from({ length: of }, () => ({ ms: 0, names: new Set() }));
  for (const name of longestFirst(names.toSorted(), msOf)) {
    const least = parts.reduce((low, part) => (part.ms < low.ms ? part : low));
    least.names.add(name);
    least.ms += msOf(name);
  }
  return parts[(index - 1 - (first % of) + of) % of].names;
};

/**
 * The times of <root>'s suites.
 * @param {string} root the folder the runner starts in
 * @param {Object<string, number>|null} [given] another computer's times to go by, for a run that keeps none
 * @returns {{slowestFirst: (suites: string[]) => string[], keep: (times: Map<string, number>, cases: Map<string, number>) => void}}
 *   `slowestFirst` orders absolute suite paths by last time, one with no time before them all;
 *   `keep` writes this run's ms by suite name and package folder, and its cases by suite name, over the earlier ones,
 *   and nothing where the run has no time to keep
 */
export const suiteTimes = (root, given = null) => {
  const orderBy = (times) => (suites) => longestFirst(suites, (suite) => times[suiteName(root, suite)] ?? Infinity);
  if (given !== null) return { slowestFirst: orderBy(given), keep: () => {} };
  // A run that shares with nobody reads no times and leaves none.
  if (sharesNothing()) return { slowestFirst: (suites) => suites, keep: () => {} };
  const file = fileOf(root);
  return {
    slowestFirst: (suites) => orderBy(heldIn(file).times)(suites),
    keep: (times, cases) => {
      if (times.size === 0) return;
      const held = heldIn(file);
      const all = { ...held.times, ...Object.fromEntries(times), [CASES]: { ...held.cases, ...Object.fromEntries(cases) } };
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        writeWhole(file, `${JSON.stringify(all, null, 2)}\n`);
      } catch {
        // A home nobody can write in: the next run starts these suites by name.
      }
    },
  };
};
