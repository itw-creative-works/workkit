#!/usr/bin/env node
// .github/scripts/ci-times.js <system> <shared file>...: how long the tests of a system took, for its next check, from the
// checkout's root. Each file is the runner's (ci-test.js), one of a whole run or of each part, and WORKKIT_CI_OUTCOME is `success`
// where the tests were green. The run's length and each name's time go over the older ones (timesFile), and `keep=true` to
// GITHUB_OUTPUT where it came in parts or took over 10 minutes.

const fs = require('fs');
const path = require('path');
const { isPlain } = require('../../hooks/mods/settings.js');
const { readJsonOrNull } = require('../../workflow/lib/read');
const { sayAs, writeErr } = require('../../workflow/lib/say');
const { withScratch } = require('../../workflow/lib/scratch');
const { appendTo } = require('../../workflow/lib/step-value');
const {
  begin, addRun, readHead, doneSuites,
} = require('../../packages/core/test/lib/done-suites.js');
const { timesInside } = require('../../packages/core/test/lib/suite-times.js');
const { packagesOf } = require('../../packages/core/test/lib/workspace-packages.js');

const USAGE = 'usage: ci-times.js <system> <shared file>...';

// A shorter run leaves nothing in the cache.
const KEEP_MS = 10 * 60000;

const say = sayAs('ci-times');

/** Where the times of a system lie in a checkout, the path ci.yml caches: one text on Linux and Windows, and no file of the repo. */
const timesFile = (root, system) => path.join(root, '.git', 'workkit-times', `${system}.json`);

/**
 * The times a file holds, by which ci-legs.js makes the parts and ci-test.js cuts one.
 * @param {string} file
 * @returns {{ms: number, times: Object<string, number>}|null} the last run's length and each name's time, from the repo root;
 *   null for no file, and for one that tells no length
 */
const readTimes = (file) => {
  const held = readJsonOrNull(file);
  return Number.isFinite(held?.ms) ? { ms: held.ms, times: isPlain(held.times) ? held.times : {} } : null;
};

/** The repo's workspace packages, in each of which a root script may start the runner itself; none, and the reason said, where their list does not read. */
const packagesIn = (root) => packagesOf(root, (message) => {
  say(message);
  return [];
});

/** The times one shared file tells, by name from the repo root; none of a red name. */
const timesIn = (root, packages, { file, head: { id, tree } }) => withScratch((scratch) => {
  // Read as a cloud run's sender does: taken in by a file of this computer's under the same id.
  const taken = path.join(scratch, 'ends');
  begin(taken, { id, tree, root });
  addRun(taken, fs.readFileSync(file, 'utf8'));
  const { msIn } = doneSuites(taken, { root, filter: null });
  const own = msIn(root);
  return { ...own, ...timesInside(packages, own, msIn) };
}, 'workkit-times.', (err) => { throw err; });

const main = ([system, ...files]) => {
  if (files.length === 0) {
    writeErr(`${USAGE}\n`);
    return 1;
  }
  const runs = files.map((file) => ({ file, head: readHead(file) }));
  const held = runs.filter(({ head }) => head !== null);
  for (const { file } of runs.filter(({ head }) => head === null)) say(`${file} holds no test run, so it does not count`);
  if (held.length === 0) return appendTo('ci-times', 'GITHUB_OUTPUT', 'keep=false\n');
  // ci.yml names the files it finds, so a part that left none shows in the number of parts alone.
  const parts = Math.max(files.length, held[0].head.part?.of ?? 1);
  if (files.length < parts) say(`${parts - files.length} of ${parts} parts left no file, so the others count alone`);

  const root = process.cwd();
  const kept = timesFile(root, system);
  const packages = packagesIn(root);
  const older = readTimes(kept);
  const took = held.reduce((sum, { head }) => sum + head.ms, 0);
  // Only a green check that every part told of makes the length shorter: a push that breaks everything ends in seconds, and the
  // repaired one after it needs its machines still.
  const isWhole = process.env.WORKKIT_CI_OUTCOME === 'success' && held.length === parts;
  const ms = isWhole ? took : Math.max(took, older?.ms ?? 0);
  const times = Object.assign({}, older?.times, ...held.map((run) => timesIn(root, packages, run)));
  // Sorted, so a folder's names stand together, by which each start of the runner gets its own place in the cut (doneSuites).
  const sorted = Object.fromEntries(Object.entries(times).sort(([a], [b]) => (a < b ? -1 : 1)));
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.writeFileSync(kept, JSON.stringify({ ms, times: sorted }));
  return appendTo('ci-times', 'GITHUB_OUTPUT', `keep=${parts > 1 || took > KEEP_MS}\n`);
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { timesFile, readTimes };
