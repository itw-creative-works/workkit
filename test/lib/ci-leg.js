// The legs of a test run on GitHub's machines, over ci-world.js: ci-legs.js on kept times, one leg's test step on a machine
// of its own, its shared file told over as a longer run's, and ci-times.js on what the legs left, with what ci.yml hands it.
// Consumers: test/scripts/ci-legs.test.js, test/scripts/ci-parts.test.js and test/scripts/ci-times.test.js, and
// test/scripts/ci-workflow-parts.test.js (timesFile).

const fs = require('fs');
const path = require('path');
const { homeEnv, joinPath } = require('./platform');
const {
  gitIn, initRepo, writeAt, TESTER,
} = require('./git-repo');
const { coreBin } = require('./workkit-bin');
const {
  SETTINGS, RUNNER, mkWorld, basePath, run, runnerFile,
} = require('./ci-world');
const { LINUX, WINDOWS, timesEnv } = require('./ci-run');

const MINUTE = 60000;

/** Where the kept times of <system> lie, from the root of a checkout. */
const timesFile = (system) => `.git/workkit-times/${system}.json`;

// What GitHub says of the one run that every leg of a case belongs to.
const ONE_RUN = {
  ...RUNNER, GITHUB_RUN_ID: '501', GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: 'a'.repeat(40), GITHUB_REPOSITORY: 'acme/app',
};

let bin = null;
// A PATH with the `workkit` a repo on the package finds, one for the process.
const corePath = () => {
  if (!bin) bin = coreBin();
  return joinPath(bin, basePath());
};

/** The runner's temp folder of the world `w`. */
const tempOf = (w) => {
  const temp = path.join(w.dir, 'runner-temp');
  fs.mkdirSync(temp, { recursive: true });
  return temp;
};

/** Leaves in the checkout at `repo` each system's kept file of `times`, as its text or its value; a system with none has no file. */
const keepIn = (repo, times = {}) => {
  for (const [system, kept] of Object.entries(times)) {
    if (kept === undefined) fs.rmSync(path.join(repo, timesFile(system)), { force: true });
    else writeAt(repo, timesFile(system), typeof kept === 'string' ? kept : JSON.stringify(kept));
  }
};

/** The lines a script printed. */
const saidIn = ({ all }) => all.split(/\r?\n/).filter(Boolean);

/**
 * ci-legs.js over a repo with the settings text `settings` (none when null) and the kept `times` (keepIn), named by its path from outside it.
 * @returns {object} run's answer, `appended` to GITHUB_OUTPUT, its `outputs`, each as its text, and of those `legs`, each `<system> <part>` or, with no part,
 *   `<system>`, and `split`
 */
const ciLegs = (settings, times) => {
  const w = mkWorld(settings === null ? {} : { [SETTINGS]: settings });
  keepIn(w.repo, times);
  const output = runnerFile(w, 'github-output');
  const res = run(w, 'ci-legs.js', { env: { ...ONE_RUN, RUNNER_TEMP: tempOf(w), GITHUB_OUTPUT: output.file } });
  const appended = output.appended();
  const outputs = Object.fromEntries(appended.split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  const { legs, split } = Object.fromEntries(Object.entries(outputs).map(([name, text]) => [name, JSON.parse(text)]));
  return {
    ...res, appended, outputs, legs: legs?.map((each) => ('part' in each ? `${each.os} ${each.part}` : each.os)), split,
  };
};

/**
 * One leg's test step on a machine of its own: a checkout of the repo that holds `files`, and ci-test.js started from its root.
 * @param {object} files - each file's text by its path; its suites leave their names by runner-world.js's `says`
 * @param {string} part - `<index>/<of>`
 * @param {object} [options] - `times` its system's kept file (keepIn), none unless given; `env` more of its environment
 * @returns {object} run's answer, the names its suites left, sorted, `ends`, its shared file's text, and its `repo`
 */
const leg = (files, part, { times, env = {} } = {}) => {
  const w = mkWorld(files);
  initRepo(w.repo, { config: TESTER });
  const git = (...args) => gitIn(w.repo, homeEnv(w.home, { PATH: process.env.PATH }), ...args);
  git('add', '-A');
  git('commit', '-q', '-m', 'the code');
  keepIn(w.repo, { [LINUX]: times });
  const temp = tempOf(w);
  const res = run(w, 'ci-test.js', {
    args: [],
    cwd: w.repo,
    PATH: corePath(),
    env: {
      ...ONE_RUN, RUNNER_TEMP: temp, WORKKIT_CI_PART: part, WORKKIT_CI_TIMES: timesFile(LINUX), ...env,
    },
  });
  const ends = path.join(temp, 'workkit-ends');
  return {
    ...res,
    ran: (w.read('ran.txt') ?? '').split('\n').filter(Boolean).map((line) => line.split(' ')[0]).sort(),
    ends: fs.existsSync(ends) ? fs.readFileSync(ends, 'utf8') : null,
    repo: w.repo,
  };
};

/** The lines of a shared file's text (packages/core/test/lib/done-suites.js holds the format) that tell of an end. */
const endsIn = (text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter(({ end }) => end !== undefined);

/**
 * A leg's shared file as its run would have left it on GitHub in `minutes`: its ends came evenly, in the order they did, the last one at the full time.
 * @param {string} text - the file, whole
 * @param {number} minutes
 * @param {object} [told] - `took` how many ms each suite and package of the root's own call took, by name, where its end tells it, as a
 *   red one's does not; `root` where the repo lay there; `tellsTimes` false for an older runner, whose ends say no time
 * @returns {string}
 */
const retold = (text, minutes, { took = {}, root, tellsTimes = true } = {}) => {
  const lines = text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const ends = lines.filter(({ end }) => end !== undefined);
  const { call: own } = lines.find(({ start }) => start !== undefined);
  const from = Date.UTC(2026, 0, 1);
  const lasted = minutes * MINUTE;
  const atOf = (line) => from + Math.round(((ends.indexOf(line) + 1) * lasted) / ends.length);
  const msOf = ({ call, name, ms }) => (call === own && name in took ? took[name] : ms);
  return lines.map((line) => {
    if (line.tree !== undefined) return { ...line, root: root ?? line.root };
    if (line.run !== undefined) return { ...line, run: from };
    if (line.call === undefined) return line.ms === undefined ? line : { ...line, ms: lasted };
    return { ...line, at: atOf(line), ...(line.ms === undefined ? {} : { ms: tellsTimes ? msOf(line) : undefined }) };
  }).map((line) => `${JSON.stringify(line)}\n`).join('');
};

/**
 * ci-times.js for <system> on the shared files `texts`, each on the disk but a null one, over the kept `old` (keepIn), with the
 * variables ci.yml hands it there (timesEnv).
 * @param {string} system
 * @param {(string|null)[]} texts
 * @param {object} options - `repo` the checkout it starts in, a leg's; `old`, none unless given; `job` the one that starts it, `suite`
 *   unless given, `times` after parts; `tests` how the check's tests ended, `success` unless given
 * @returns {object} run's answer, `appended` to GITHUB_OUTPUT, `kept`, the value of the system's file now, null for none, and `next`,
 *   the times the next check finds: those kept where it said to keep them, else the older ones
 */
const ciTimes = (system, texts, {
  repo, old, job = 'suite', tests = 'success',
}) => {
  const w = mkWorld();
  keepIn(repo, { [system]: old });
  const files = texts.map((text, i) => {
    if (text !== null) writeAt(w.dir, `legs/${i + 1}/workkit-ends`, text);
    return path.join(w.dir, 'legs', String(i + 1), 'workkit-ends');
  });
  const output = runnerFile(w, 'github-output');
  const res = run(w, 'ci-times.js', {
    args: [system, ...files],
    cwd: repo,
    env: {
      ...ONE_RUN, ...timesEnv(job, tests), RUNNER_TEMP: tempOf(w), GITHUB_OUTPUT: output.file,
    },
  });
  const file = path.join(repo, timesFile(system));
  const [appended, kept] = [output.appended(), fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null];
  return {
    ...res, appended, kept, next: appended === 'keep=true\n' ? kept : old,
  };
};

module.exports = {
  MINUTE, LINUX, WINDOWS, timesFile, saidIn, ciLegs, leg, endsIn, retold, ciTimes,
};
