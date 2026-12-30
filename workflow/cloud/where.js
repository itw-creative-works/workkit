/**
 * workflow/cloud/where.js: where a test run goes, to cloud sessions or not at
 * all, for npm's script shell (docs/tests.md § A run in the cloud): the two typed
 * flags, the time a run is expected to take here by the runner's kept times, its
 * parts and its limit, and the look at how busy this computer is, which the longest go without.
 * Usage: const { typedWay, planOf, isTimed } = require('./cloud/where');
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const { inRootRun, wouldGoOn } = require('../lib/again');
const { isCloud } = require('../lib/cloud');
const { addedWords, filtered, startOf } = require('../lib/narrowed');
const { addedTo } = require('../lib/npm-script');
const { REFUSED_MS, relSlashed } = require('../lib/platform');
const { runTimeOf } = require('../lib/run-times');
const { sayAs } = require('../lib/say');
const { optedIn } = require('../lib/settings');
const { besideOf } = require('./beside');
const { nodeFor } = require('./machine');
const { cloudSettings, providerOf, startFault } = require('./provider');
const { takeStarts, pollInterval } = require('./starts');
const { Refused, stay, stayFor } = require('./stay');
const { commandsIn } = require('../../hooks/mods/shell.js');
const { pickSuites } = require('../../packages/core/test/lib/pick.js');
const { readFilter, readPool, writtenPaths } = require('../../packages/core/test/lib/suite-path.js');
const { GIT_FAILED } = require('../../packages/core/test/lib/suite-rule.js');
const {
  timesOf, keptSince, timesInside, partCount,
} = require('../../packages/core/test/lib/suite-times.js');
const { POOL, suiteName } = require('../../packages/core/test/lib/suites.js');
const { packagesOf } = require('../../packages/core/test/lib/workspace-packages.js');

const MINUTE = 60000;

// The typed way, `cloud` or `local`, from the script shell to its own body, which takes it out again; empty for none.
const WAY = 'WORKKIT_TEST_CLOUD';

// The two flags among the words npm appended, never inside one it quoted.
const FLAG = /'[^']*'|\\.|\s+--(cloud|local)(?!\S)/g;

// The time expected that makes one part.
const PART_MS = 4 * MINUTE;

// A result's limit: this much, then three times the time expected for its longest part, an hour at most.
const LIMIT_BASE_MS = 8 * MINUTE;
const LIMIT_TIMES = 3;
const LIMIT_MOST_MS = 60 * MINUTE;

// A run expected to take longer keeps a quiet computer busy by itself, so under `busy` it goes at any load.
const ANY_LOAD_MS = 20 * MINUTE;

// Windows has no load average, so there a look this long at the processor stands for it, and this much of it in use is busy.
const LOOK_MS = 3000;
const BUSY_USE = 0.75;

// The list that makes CI's Node version for a repo exact, which a session cannot reach.
const NODE_LIST = 'https://nodejs.org/dist/index.json';
const NODE_LIST_MS = 10000;

const say = sayAs('cloud');

/**
 * The two flags taken off a test run's call, so the run is the one it would be without them, and handed to its own planOf
 * (WAY), in its body or here under a supervisor; of two typed the last counts.
 * @param {string[]} argv npm's `-c <script>`
 * @returns {string[]} the call without them
 */
const typedWay = ([flag, script]) => {
  const added = addedTo(script);
  process.env[WAY] = '';
  const left = added.replace(FLAG, (all, typed) => {
    if (typed === undefined) return all;
    process.env[WAY] = typed;
    return '';
  });
  return [flag, `${script.slice(0, script.length - added.length)}${left}`];
};

/**
 * The time a run is expected to take here: its files' kept times shared by its workers, or the slowest file's where that is more.
 * @param {{files: string[], times: Object<string, number>|null, workers: number}} run
 * @returns {number|null} the milliseconds, null where most of the files have no time
 */
const expectedOf = ({ files, times, workers }) => {
  const known = files.map((name) => times?.[name]).filter(Number.isFinite);
  if (known.length === 0 || known.length < files.length - known.length) return null;
  return Math.max(known.reduce((sum, ms) => sum + ms, 0) / workers, ...known);
};

/**
 * Into how many parts a run is cut, `most` at the most, and how long each may take: by an even share, or the slowest file where
 * that is more. One with no time to go by, typed to go, stays whole; one with a package nobody knows the time of has all there is.
 */
const partsOf = ({
  files, times, expected, isOpen,
}, most) => {
  if (expected === null) return { of: 1, limit: LIMIT_MOST_MS };
  const of = partCount(expected, { each: PART_MS, most, names: files.length });
  const longest = Math.max(expected / of, ...files.map((name) => times?.[name] ?? 0));
  return { of, limit: isOpen ? LIMIT_MOST_MS : Math.min(LIMIT_MOST_MS, Math.round(LIMIT_BASE_MS + LIMIT_TIMES * longest)) };
};

/**
 * One look at this computer: whether it is busy, and by what, in the words of a line.
 * @param {number} load the load per core from which it is, tests.cloud.load; Windows does not read it
 * @param {{platform?: string, loadavg?: function(): number[], cpus?: function(): object[]}} [seams] this computer's by default
 * @returns {Promise<{isBusy: boolean, text: string}>}
 */
const lookOf = async (load, { platform = process.platform, loadavg = os.loadavg, cpus = os.cpus } = {}) => {
  if (platform !== 'win32') {
    const now = loadavg()[0] / cpus().length;
    return { isBusy: now >= load, text: `at a load of ${now.toFixed(1)} per core` };
  }
  const spent = () => cpus().reduce(([all, idle], { times }) => [
    all + Object.values(times).reduce((sum, ms) => sum + ms), idle + times.idle,
  ], [0, 0]);
  const [all, idle] = spent();
  await sleep(LOOK_MS);
  const [allNow, idleNow] = spent();
  const use = 1 - (idleNow - idle) / (allNow - all);
  return { isBusy: use >= BUSY_USE, text: `with ${Math.round(use * 100)}% of the processor in use` };
};

/** tests.cloud's settings. One that does not fit ends the run before it starts, in its own line, as a refused time variable does. */
const settingsOf = (root) => {
  try {
    return cloudSettings(root);
  } catch (err) {
    throw Object.assign(err, { code: REFUSED_MS });
  }
};

/** The times kept of a run started in the folder <start>, each file's name from the repo root; null where none is kept. */
const timesFrom = (root, start) => {
  const kept = timesOf(start);
  return kept && Object.fromEntries(Object.entries(kept).map(([name, ms]) => [relSlashed(root, path.join(start, name)), ms]));
};

/** The workspace packages with a test in the folder <start>; none where their list does not read, which the run says itself. */
const testedIn = (start) => packagesOf(start, () => []).filter(({ tested }) => tested);

/**
 * Whether a whole run here started the kit's runner, in its own folder or, a root run's script, in a package's: that runner
 * alone keeps its times, and what no such run kept, no later one can be cut by.
 * @param {string} root the repo root
 * @param {string} pkg '' for the root suite, else the package folder (`.` the root)
 * @param {string} script the text npm handed the shell
 * @param {number} from when the script began
 * @returns {boolean}
 */
const isTimed = (root, pkg, script, from) => {
  const dir = path.join(root, pkg);
  const packages = pkg === '' ? testedIn(root).map((tested) => tested.dir) : [];
  return [startOf(dir, script) ?? dir, ...packages].some((folder) => keptSince(folder, from));
};

/**
 * A run's test files by the runner's own rules, none where a path names none.
 * @throws {Refused} a git that gave the runner's search no answer
 */
const suitesFrom = (start, paths) => {
  try {
    return pickSuites({ root: start, paths }).suites ?? [];
  } catch (err) {
    if (err.code !== GIT_FAILED) throw err;
    // git may say more than one line, and a run that stays says one.
    throw new Refused(`git failed: ${err.reason.split('\n')[0]}`);
  }
};

/**
 * What a run is expected to do here: its test files by the runner's own rules, and the times of the folder its script starts
 * the runner in, every name from the repo root. A whole one takes at least as long as the last did, the script's own work too.
 * It has no times under a filter, since a file with cases left out keeps none, nor on another runner, which keeps none at all.
 * `isOpen` says that it starts a package with no time, its own or its files', so the time expected is less than it takes.
 */
const sizeOf = (root, pkg, script) => {
  const dir = path.join(root, pkg);
  const start = startOf(dir, script);
  const paths = writtenPaths(readPool(readFilter(addedWords(script)).rest).rest);
  const isWhole = paths.length === 0 && !filtered(script);
  const workers = Math.min(POOL, readPool(commandsIn(script).flat()).pool ?? POOL);
  const own = start === null || filtered(script) ? null : timesFrom(root, start);
  const isThere = (name) => fs.existsSync(path.join(root, name));
  const suites = start === null ? [] : suitesFrom(start, paths);
  // Of a full run also what its last ones kept a time of: a workspace package, or a file the script builds first.
  const kept = isWhole ? Object.keys(own ?? {}).filter(isThere) : [];
  const files = [...new Set([...suites.map((suite) => suiteName(root, suite)), ...kept])];
  const last = isWhole ? runTimeOf(dir) : null;
  // Of the packages a root script may start itself. With no time of the last run they would be cut, and nothing would say for how long.
  const more = last !== null && pkg === '' ? timesInside(testedIn(root), own, timesOf) : {};
  const times = own === null && Object.keys(more).length === 0 ? null : { ...more, ...own };
  const isTold = ({ dir }) => {
    const name = relSlashed(root, dir);
    return times?.[name] !== undefined || Object.keys(more).some((inside) => inside.startsWith(`${name}/`));
  };
  const byFiles = expectedOf({ files, times: own, workers });
  const all = [...new Set([...files, ...Object.keys(more).filter(isThere)])];
  return {
    files: all,
    // In this order, a folder's names together, by which each start of the runner has its own place in the cut (doneSuites).
    times: times && Object.fromEntries(all.filter((name) => times[name] !== undefined).map((name) => [name, times[name]])),
    expected: last === null || times === null ? byFiles : Math.max(byFiles ?? 0, last),
    isOpen: isWhole && start !== null && !testedIn(start).every(isTold),
  };
};

/** The folder of the kit's runner npm installed for a package at <dir>, as Node looks for it; null for none. */
const runnerFor = (dir) => {
  const at = path.join(dir, 'node_modules', 'workkit-core');
  if (fs.existsSync(at)) return at;
  return path.dirname(dir) === dir ? null : runnerFor(path.dirname(dir));
};

/** Whether the runner in a folder can run a part: it then takes in another computer's run too (addRun). */
const runsParts = (runner) => {
  try {
    return typeof require(path.join(runner, 'test', 'lib', 'done-suites.js')).addRun === 'function';
  } catch {
    return false;
  }
};

/**
 * What keeps a run here that would go, null for nothing; what asks GitHub comes last.
 * @throws {Refused} besideOf's
 */
const causeOf = async (root, pkg, provider) => {
  if (pkg === '' && await wouldGoOn(root)) return 'only what the run before this one left is still to do';
  // A linked package may bring the runner its repo's script starts.
  const runners = [path.join(root, pkg), ...besideOf(root, pkg || '.').packages].map(runnerFor).filter(Boolean);
  if (runners.length === 0) return 'only the tests of workkit\'s own runner can go, and no workkit-core is installed here';
  if (!runners.some(runsParts)) return 'the workkit-core installed here is too old to run a part';
  return startFault(providerOf(provider));
};

/** The exact Node version a run is tested on, CI's own choice for the repo; null where nodejs.org names none. */
const nodeOf = async (root) => {
  // At the call, not at load: npm's script shell runs from a copy of the kit with no .github/ too.
  const { versionIn } = require('../../.github/scripts/ci-node-version');
  const index = await fetch(NODE_LIST, { signal: AbortSignal.timeout(NODE_LIST_MS) }).then((res) => res.json()).catch(() => null);
  return nodeFor(versionIn(root), index);
};

/** Whether nothing is asked and nothing said of a run: in a repo that has not joined, CI's, one whose cases are counted, inside a root run or a cloud session. */
const isQuiet = (root) => !optedIn(root) || Boolean(process.env.CI || process.env.WORKKIT_TEST_SUMMARY) || inRootRun(root) || isCloud();

/** planOf's way through, each line that ends it a run that stays. */
const wayOf = async (root, pkg, script, way) => {
  const set = settingsOf(root);
  const isTyped = way === 'cloud';
  if (way === 'local' || (!isTyped && set.when === 'never')) return null;
  const size = sizeOf(root, pkg, script);
  const { times, expected } = size;
  if (!isTyped && (expected === null || expected < set.minutes * MINUTE)) return null;
  const isUnderBusy = !isTyped && set.when === 'busy';
  const look = isUnderBusy && expected <= ANY_LOAD_MS ? await lookOf(set.load) : null;
  const seen = `about ${Math.round(expected / MINUTE)} min expected${look === null ? '' : ` ${look.text}`}`;
  if (look && !look.isBusy) return stay(seen);
  const cause = await causeOf(root, pkg, set.provider);
  if (cause !== null) return stay(cause);
  const node = await nodeOf(root);
  if (node === null) return stay('nodejs.org did not say which Node this repo is tested on');
  const { of, limit } = partsOf(size, Math.min(set.parts, set.maxPerHour));
  // For its refusal alone, while no start is taken.
  pollInterval(process.env);
  const full = await takeStarts(of, set.maxPerHour);
  if (full !== null) {
    return stay(`${full.held} of the ${set.maxPerHour} sessions tests.cloud.maxPerHour allows were started in the last hour`, ` (free in ${full.free} min)`);
  }
  if (isUnderBusy) say(`${seen}, so this run goes to the cloud`);
  return {
    times, of, limit, node, provider: set.provider,
  };
};

/**
 * Whether a test run goes to cloud sessions, and how. It takes the typed way (typedWay) out of the environment before
 * anything is asked, says the one line of a long run under `busy` and of each cause that keeps a run here, and takes the
 * run's starts last.
 * @param {string} root the repo root
 * @param {string} pkg '' for the root suite, else the package folder (`.` the root)
 * @param {string} script the text npm handed the shell, the flags off it
 * @returns {Promise<{times: Object<string, number>|null, of: number, limit: number, node: string, provider: string}|null>} each test
 *   file's last time, the number of parts, the milliseconds one may take, the Node version and tests.cloud.provider; null for a run that stays
 */
const planOf = async (root, pkg, script) => {
  const way = process.env[WAY];
  delete process.env[WAY];
  return isQuiet(root) ? null : wayOf(root, pkg, script, way).catch(stayFor);
};

module.exports = {
  typedWay, planOf, isTimed, expectedOf, lookOf,
};
