// A scratch workflow home, where every marker and record lives, a HOME's cache
// and its proof run folders (unlocked after a case that locked one), the waits for the
// background removal of an ended run's folder, a file or run folder aged by its mtime
// for the sweeps, and a preload that keeps a run's own home from being made.
// Consumers: the lib-record, twins, workflow:snapshot, proof-guard, commit-gate/marker, review-covers, detach, records, lock, saved-runs,
// awake/manager, leftovers, proof-dir, tree-copy, red-proof, red-proof --head, red-proof-run, prove and publish-plan suites, test/lib/red-snapshot.js and test/lib/red-proof-world.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { shellPath, spawnSync } = require('./platform');
const { mkTmp, SPAWN_TIMEOUT } = require('./harness');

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
 * Every name under proofBase(home), sorted, none when it is not there: the run folders,
 * and each `<run>.gone` an ended run left for its background removal.
 * @param {string} home - the HOME, native
 * @returns {string[]}
 */
const proofNames = (home) => {
  const dir = proofBase(home);
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
};

/**
 * The run folders in their own place under proofBase(home), sorted: a `<run>.gone` is none.
 * @param {string} home - the HOME, native
 * @returns {string[]}
 */
const runFolders = (home) => proofNames(home).filter((name) => !name.endsWith('.gone'));

/**
 * Wait until the background removals have left nothing under proofBase(home).
 * @param {object} t - the case's context
 * @param {string} home - the HOME, native
 * @returns {Promise<void>}
 */
const proofEmptied = (t, home) => t.waitFor(() => assert.deepStrictEqual(proofNames(home), [], 'nothing is left under proof/'), { timeout: SPAWN_TIMEOUT });

/**
 * Wait until the background removal of the folder `name` has ended, whether or not it could take the
 * folder: no command line names it any more. A caller starts the wait once the program that left it has ended.
 * @param {object} t - the case's context
 * @param {string} name - the folder's path, or a part of it no other program names
 * @returns {Promise<void>}
 */
const removalOver = (t, name) => t.waitFor(() => {
  const res = spawnSync('ps', ['-A', '-ww', '-o', 'command='], { encoding: 'utf8' });
  assert.strictEqual(res.status, 0, `ps answered: ${res.stderr}`);
  assert.strictEqual(res.stdout.includes(name), false, `a process still removes ${name}`);
}, { timeout: SPAWN_TIMEOUT });

/**
 * The one folder an ended run left under proofBase(home) that its background removal,
 * over by now, could not take: `<run>.gone`, its path.
 * @param {object} t - the case's context
 * @param {string} home - the HOME, native
 * @returns {Promise<string>}
 */
const stuckRun = async (t, home) => {
  const left = proofNames(home);
  assert.strictEqual(left.length, 1, `one folder is left under proof/: ${left}`);
  assert.match(left[0], /^[^/\\]{6}\.gone$/, 'the run folder is out of its place');
  await removalOver(t, left[0]);
  assert.deepStrictEqual(proofNames(home), left, 'it stays once its removal has ended');
  return path.join(proofBase(home), left[0]);
};

/**
 * Remove a case's world. The background removal of a run in it may be at work there still,
 * so a folder that will not go now goes with the suite's other scratch at its exit.
 * @param {string} dir - native
 */
const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

/**
 * The folder `rel` of each folder under proofBase(home) made writable
 * again, after a case whose command took the write permission off it, so its
 * scratch can be removed.
 * @param {string} home - the HOME, native
 * @param {string} [rel] - relative to the run folder, its copy's node_modules by default
 */
const unlockRuns = (home, rel = path.join('copy', 'node_modules')) => {
  for (const name of proofNames(home)) {
    const held = path.join(proofBase(home), name, rel);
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
  scratchWorkflowHome, daysAgo, agedFile, homeOf, cacheBase, proofBase, runFolders, proofEmptied, removalOver, stuckRun, cleanup, unlockRuns, plantRun, homeBlocked,
};
