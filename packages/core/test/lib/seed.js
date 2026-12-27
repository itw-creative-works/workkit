// A folder built once for each shape a caller asks for, on first use, and copied
// whole into a case's own folder: a case that writes into its copy writes alone,
// and no case is handed the seed. Once per process, else, under a `share` name,
// once per run (run-folder.js). The seeds go when the process, or the run, ends.

import fs from 'node:fs';
import { types } from 'node:util';
import { mkTmp } from './scratch.js';
import { checkOptions } from './options.js';
import { checkName, keyDir, once, onceSync } from './run-folder.js';

// A relative link in a seed copies as the link it is, the way cp -R copies it.
// A Windows junction copies as a real folder, so a seed must hold none.
const copy = (seed, dir) => fs.cpSync(seed, dir, { recursive: true, verbatimSymlinks: true });

// A plain <build> run to its end. One that answers a promise only starts there, and the copier would copy what it has so far.
const buildNow = (build, seed, shape) => {
  if (!types.isPromise(build(seed, shape))) return;
  throw new TypeError("seeded(): a build that goes on after its call is an async function, with a share: seeded(async (dir) => { ... }, { share: '<name>' })");
};

// The copier of a seed every suite of the run asks for by <name>, a promise's for an `async` <build>.
const sharedSeed = (build, name) => {
  checkName('seeded', name);
  const what = `seeded '${name}'`;
  if (types.isAsyncFunction(build)) {
    return async (dir, shape = null) => {
      const { tryDir } = await once(keyDir('seed', name, shape), what, async (seed) => {
        await build(seed, shape);
        return null;
      });
      copy(tryDir, dir);
    };
  }
  return (dir, shape = null) => {
    const { tryDir } = onceSync(keyDir('seed', name, shape), what, (seed) => {
      buildNow(build, seed, shape);
      return null;
    });
    copy(tryDir, dir);
  };
};

/**
 * @param {function(string, *): (void|Promise<void>)} build - fills the empty seed folder, given
 *   it and the shape it is for; an `async` one only with a `share`, else the copier throws
 * @param {{share?: string}} [options] - `share`: the name every suite of the run shares each
 *   shape's seed by, the first that asks its builder; one name is one build
 * @returns {function(string, *=): (void|Promise<void>)} the copier: `(dir, shape)` copies that
 *   shape's seed into `dir`, made if missing and merged into if not; a promise with an `async` build
 */
export const seeded = (build, options = {}) => {
  checkOptions('seeded', options, ['share']);
  if (options.share !== undefined) return sharedSeed(build, options.share);
  const seeds = new Map();
  return (dir, shape = null) => {
    const key = JSON.stringify(shape);
    if (!seeds.has(key)) {
      const seed = mkTmp('workkit-seed-');
      buildNow(build, seed, shape);
      seeds.set(key, seed);
    }
    copy(seeds.get(key), dir);
  };
};
