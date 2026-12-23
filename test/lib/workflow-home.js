// A scratch workflow home, where every marker and record lives, a HOME's cache
// and its proof run folders (unlocked after a case that locked one), and a file or
// run folder aged by its mtime for the sweeps, and a preload that keeps a run's own
// home from being made. Consumers: the lib-record, twins, workflow:snapshot, proof-guard, commit-gate/marker,
// review-covers, detach, records, lock, saved-runs, leftovers, proof-dir, red-proof, red-proof --head, red-proof-run, prove and publish-plan suites, test/lib/red-snapshot.js and test/lib/red-proof-world.js.

const fs = require('fs');
const path = require('path');
const { shellPath } = require('./platform');
const { mkTmp } = require('./harness');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A scratch HOME whose `.workkit` is the workflow home.
 * @param {string} prefix - the scratch folder's name prefix
 * @returns {{workflowHome: string, env: {HOME: string, WORKKIT_USER_DIR: string}}}
 *   the workflow home, native; the env naming both in the shell's spelling
 */
const scratchWorkflowHome = (prefix) => {
  const home = mkTmp(prefix);
  const workflowHome = path.join(home, '.workkit');
  return { workflowHome, env: { HOME: shellPath(home), WORKKIT_USER_DIR: shellPath(workflowHome) } };
};

/**
 * The moment <days> days before now.
 * @param {number} days
 * @returns {Date}
 */
const daysAgo = (days) => new Date(Date.now() - days * DAY_MS);

/**
 * Write <file> empty, its folder made, with its mtime <days> days back.
 * @param {string} file - native
 * @param {number} days
 * @returns {string} the file
 */
const agedFile = (file, days) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  const at = daysAgo(days);
  fs.utimesSync(file, at, at);
  return file;
};

/**
 * The HOME of a world whose workflow home is its `.workkit`.
 * @param {{workflowHome: string}} w
 * @returns {string} native
 */
const homeOf = (w) => path.dirname(w.workflowHome);

/**
 * The kit's cache folder, `<home>/.cache/workkit`.
 * @param {string} home - the HOME, native
 * @returns {string}
 */
const cacheBase = (home) => path.join(home, '.cache', 'workkit');

/**
 * The folder every proof run folder lives under, `<home>/.cache/workkit/proof`.
 * @param {string} home - the HOME, native
 * @returns {string}
 */
const proofBase = (home) => path.join(cacheBase(home), 'proof');

/**
 * The run folders under proofBase(home), sorted, none when it is not there.
 * @param {string} home - the HOME, native
 * @returns {string[]}
 */
const runFolders = (home) => {
  const dir = proofBase(home);
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
};

/**
 * Each run folder's `copy/node_modules` under proofBase(home) made writable
 * again, after a case whose command took the write permission off it, so its
 * scratch can be removed.
 * @param {string} home - the HOME, native
 */
const unlockRuns = (home) => {
  for (const name of runFolders(home)) {
    const held = path.join(proofBase(home), name, 'copy', 'node_modules');
    if (fs.existsSync(held)) fs.chmodSync(held, 0o755);
  }
};

/**
 * A run folder `name` under proofBase(home) holding the empty file `rel`,
 * it and every folder from it up to the run folder last changed <days> days back.
 * @param {string} home - the HOME, native
 * @param {string} name
 * @param {number} days
 * @param {string} [rel] - the file, relative to the run folder
 */
const plantRun = (home, name, days, rel = 'copy/left.js') => {
  const run = path.join(proofBase(home), name);
  const file = agedFile(path.join(run, rel), days);
  const at = daysAgo(days);
  for (let dir = path.dirname(file); dir !== path.dirname(run); dir = path.dirname(dir)) fs.utimesSync(dir, at, at);
};

/**
 * The env a node needs so that, before each folder is made at or under the
 * `home` of a run folder under proofBase(home), a file is put at that `home`:
 * a preload on NODE_OPTIONS, so the run's own home cannot be made.
 * @param {string} home - the HOME, native
 * @returns {{NODE_OPTIONS: string}}
 */
const homeBlocked = (home) => {
  const preload = path.join(mkTmp('proof-home-block-'), 'block.js');
  fs.writeFileSync(preload, [
    "const fs = require('fs'), path = require('path');",
    `const base = ${JSON.stringify(proofBase(home))};`,
    'const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };',
    'const block = (target) => {',
    '  for (let at = path.resolve(String(target)); at !== path.dirname(at); at = path.dirname(at)) {',
    '    const run = path.dirname(at);',
    "    if (path.basename(at) === 'home' && real(path.dirname(run)) === real(base) && fs.existsSync(run) && !fs.existsSync(at)) fs.writeFileSync(at, '');",
    '  }',
    '};',
    'const { mkdirSync } = fs;',
    'fs.mkdirSync = (p, ...rest) => { block(p); return mkdirSync(p, ...rest); };',
    '',
  ].join('\n'));
  return { NODE_OPTIONS: `--require ${preload}` };
};

module.exports = {
  scratchWorkflowHome, daysAgo, agedFile, homeOf, cacheBase, proofBase, runFolders, unlockRuns, plantRun, homeBlocked,
};
