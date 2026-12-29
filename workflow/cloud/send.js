/**
 * workflow/cloud/send.js: a test run sent to cloud sessions and waited for
 * (docs/tests.md § A run in the cloud): the branch pushed, a session started for
 * each part, each part's output printed as it comes back and what ended there
 * taken in, then the branches gone and the run's own hook. Whatever goes wrong
 * outside the kit is one line, and the test files it cost run here.
 * Usage: const { sendRun } = require('./cloud/send');
 */

const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const { msOf } = require('../lib/bounded');
const { runHooks } = require('../lib/hooks');
const { addedWords, startOf } = require('../lib/narrowed');
const { repoSlug } = require('../lib/repo');
const { sayAs, writeOut } = require('../lib/say');
const {
  pack, push, partsThere, readResult, drop,
} = require('./parcel');
const { providerOf } = require('./provider');
const { giveStarts } = require('./starts');
const { isFromOutside, stayFor } = require('./stay');
const { besideOf } = require('./beside');
const { andList, plural } = require('../../hooks/mods/text.js');
const { inStart } = require('../../packages/core/test/lib/suite-path.js');
const { suiteName } = require('../../packages/core/test/lib/suites.js');

const KIT = path.join(__dirname, '..', '..');

// The ms between two looks at the parts' branches, unless WORKKIT_CLOUD_POLL_INTERVAL sets it.
const POLL_INTERVAL = 5000;

// How many ms the push may take, and one command of the hook. A session's start, as long as the home repo may be silent too, has
// its provider's own limit (startMs), and a part's result the plan's.
const LIMITS = { push: 120000, hook: 60000 };

const say = sayAs('cloud');

const secondsFrom = (at) => Math.round((Date.now() - at) / 1000);

/** The line of parts that bring nothing: what happened to them, and what it costs. */
const lose = (indexes, of, what) => say(`part${plural(indexes.length)} ${andList(indexes.map(String))} of ${of} ${what}, so ${indexes.length === 1 ? 'its' : 'their'} test files run here`);

/** The words after `npm test --` for another computer: a path of this one from the folder the runner starts in. */
const wordsFor = (dir, script) => {
  const start = startOf(dir, script);
  return addedWords(script).map((word) => (path.isAbsolute(word) && inStart(start, word) !== null ? suiteName(start, word) || '.' : word));
};

/**
 * The branch pushed to its end, a signal or none, so it can be deleted then. A signal to every process of the run ends git
 * too, while the home repo may go on with what it got: so it is pushed once more.
 */
const pushed = (parcel, bound, stop) => push(parcel, { bound }).catch((err) => {
  if (stop.aborted) return push(parcel, { bound });
  throw err;
});

/** The starts noted for a run that made no session, free again for the hour. */
const giveBack = (many) => giveStarts(many).catch((err) => say(`${many} start${plural(many)} that made no session still count for the hour (${err.message})`));

/** A session started per part, a line for each and one for each cause that refused some, whose starts are given back; the parts whose session runs. */
const started = async (name, of, provider, stop) => {
  const texts = Array.from({ length: of }, (_, i) => `${name} ${i + 1}/${of}`);
  const parts = (await providerOf(provider).start(texts, stop)).map((part, i) => ({ index: i + 1, ...part, from: Date.now() }));
  const going = parts.filter(({ session }) => session);
  for (const { index, session } of going) say(`part ${index} of ${of}: ${session.url}`);
  const refused = Map.groupBy(parts.filter(({ fault }) => fault && !stop.aborted), ({ fault }) => fault);
  for (const [fault, those] of refused) lose(those.map(({ index }) => index), of, fault);
  if (going.length < of) await giveBack(of - going.length);
  return going;
};

/** A part's result printed and handed to `take`: how its test files ended there, or nothing, its line said, where none of it counts. */
const taken = ({ index }, {
  output, fault, tree, ends, code,
}, run, take) => {
  writeOut(output);
  if (fault) return lose([index], run.of, `failed there (${fault})`);
  if (tree !== run.tree) return lose([index], run.of, 'tested other code than this run began on');
  return take(ends) ?? lose([index], run.of, `brought back no end of a test file (exit ${code})`);
};

/**
 * The parts waited for until each brought its result or is past a limit, the home repo is silent for as long as a session
 * has to start, or a signal came; how the test files of each one taken in ended.
 */
const waitFor = async (parts, {
  parcel, run, within, every, take, stop,
}) => {
  const { of } = run;
  const began = Date.now();
  const ends = [];
  let silentFrom = null;
  let back = 0;
  let told = 0;
  let waiting = parts;

  const look = async () => {
    const there = await partsThere(parcel, { stop });
    for (const part of waiting.filter(({ index, commit }) => there.has(index) && there.get(index) !== commit)) {
      const result = await readResult(parcel, part.index, { stop });
      part.commit = there.get(part.index);
      if (result === null) continue;
      back += 1;
      waiting = waiting.filter((each) => each !== part);
      ends.push(taken(part, result, run, take));
    }
  };

  while (waiting.length > 0) {
    let asked;
    try {
      await sleep(every, undefined, { signal: stop });
      asked = Date.now();
      await look();
      silentFrom = null;
    } catch (err) {
      if (stop.aborted) break;
      if (!isFromOutside(err)) throw err;
      // Counted from the first look that failed, and no part judged by one: a computer that slept needs a moment to find its network.
      silentFrom ??= Date.now();
      if (Date.now() - silentFrom <= within.start) continue;
      lose(waiting.map(({ index }) => index), of, 'cannot be asked for, since the home repo no longer answers');
      break;
    }
    // By the time of the look, since the computer may have slept after its answer.
    const late = waiting.filter(({ commit, from }) => asked - from > (commit ? within.result : within.start));
    for (const { index, commit } of late) lose([index], of, commit ? 'brought no result in time' : 'did not start in time');
    waiting = waiting.filter((part) => !late.includes(part));
    const minutes = Math.floor(secondsFrom(began) / 60);
    if (waiting.length > 0 && minutes > told) say(`${back} of ${of} parts are back after ${minutes} min`);
    told = minutes;
  }
  return ends.filter(Boolean);
};

/** The line of what came back: how the test files ended there, and what of them is left to run here. */
const sayBack = (ends, seconds) => {
  const taken = `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  const [green, red, skips, cases, packages] = ['green', 'red', 'skips', 'cases', 'packages'].map((key) => ends.reduce((sum, end) => sum + end[key], 0));
  // A package may be red with no red file, by what its script does beside the runner.
  const more = packages > 0 ? [`${packages} red package${plural(packages)}`] : [];
  const left = red + cases + packages > 0 ? `. The ${[`${red} red`, ...more].join(', the ')} and the ${cases} skipped cases run here now` : '';
  return say(`${ends.length} part${plural(ends.length)} back in ${taken}: ${[`${green} test files green`, `${red} red`, ...more].join(', ')}, ${skips} with skipped cases${left}`);
};

/**
 * A run sent to cloud sessions and waited for. It prints each part's output as it comes back and hands what ended there to
 * the run's file; whatever keeps a part away is one line. At its end, at a signal and after any fault its branches go, then
 * the repo's `afterCloudTest` commands run once where a session was started.
 * @param {{root: string, pkg: string, script: string, tree: string, plan: object, rest: {head: {id: string}, take: function}, stop: AbortSignal, limits?: object}} run
 *   the repo root, the package and the text npm handed the shell, as planOf takes them; the package's id when the run began,
 *   since a result for another one is not taken; planOf's answer; goOn's (lib/again.js); what a signal aborts; and the
 *   milliseconds `{ push, start, hook }` may take, LIMITS' and the provider's for one left out
 * @returns {Promise<number>} how many parts were taken in
 */
const sendRun = async ({
  root, pkg, script, tree, plan, rest, stop, limits,
}) => {
  const every = msOf(process.env, 'WORKKIT_CLOUD_POLL_INTERVAL', POLL_INTERVAL);
  const {
    of, times, node, provider,
  } = plan;
  const within = {
    ...LIMITS, start: providerOf(provider).startMs, ...limits, result: plan.limit,
  };
  const began = Date.now();
  let parcel = null;
  let parts = [];
  try {
    const slug = repoSlug(root);
    const { at, repos, links } = besideOf(root, pkg || '.');
    const run = {
      id: rest.head.id,
      of,
      times,
      slug,
      // Alone it lies in a folder named as CI names it.
      at: repos.length > 0 ? at : path.posix.basename(slug || at),
      folder: pkg || '.',
      args: wordsFor(path.join(root, pkg), script),
      node,
      beside: repos.map((repo) => ({ at: repo.at, slug: repo.slug })),
      links,
    };
    parcel = pack({
      root, beside: repos.map((repo) => repo.root), kit: KIT, run,
    });
    await pushed(parcel, within.push, stop);
    parts = await started(parcel.name, of, provider, stop);
    const ends = await waitFor(parts, {
      parcel, run: { of, tree }, within, every, take: rest.take, stop,
    });
    if (ends.length > 0 && !stop.aborted) sayBack(ends, secondsFrom(began));
    return ends.length;
  } catch (err) {
    if (parts.length === 0) await giveBack(of);
    stayFor(err);
    return 0;
  } finally {
    if (parcel !== null) await drop(parcel).catch((err) => say(`a branch of this run may be left (${err.message}), which the daily cleanup deletes`));
    if (parts.length > 0) runHooks(root, 'afterCloudTest', null, { sessions: parts.map(({ session }) => session.id), timeout: within.hook });
  }
};

module.exports = { sendRun };
