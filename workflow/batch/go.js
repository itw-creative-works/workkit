#!/usr/bin/env node
// workflow/batch/go.js (`workkit batch go <n>...`): the owner's go, each named waiting batch set to
// building (planStarted in hooks/mods/batch.js), which the heal puts ahead of the waiting ones, after bringing
// the plan up to date from GitHub; each line names a batch by its name. Each number is the batch this
// session's list names (shownBatch); one already building or complete, or out of the plan, is said and
// passed over. A number the list lacks, or a named waiting batch holding an issue the list did not show
// in it (unlisted), refuses the call, nothing written. A named waiting batch holding an issue at
// status:inbox or one GitHub could not read (unspecced) is refused alone, exit 1, the rest started and
// written with the catch-up; a call that starts nothing for such a refusal writes nothing. A recorded go is used up (usedGo).

const { unreadPathStop } = require('../lib/platform');
const { spawnSync } = require('../lib/run');
const { ownRun } = require('../lib/run-id');
const { sayAs } = require('../lib/say');
const { editSessionPass } = require('../lib/session-pass');
const {
  planCall, readPlan, refusedCall, isBatchNumber, shownBatch,
} = require('./lib');
const { verbFolder } = require('../work/lib');
const { openLines, taken } = require('../../hooks/mods/owner-pass.js');
const {
  planStarted, shortForm, unlisted, unspecced,
} = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch go <n>... [--work <work>]';

const say = sayAs('batch');

/**
 * The call's batch numbers, each once in the order named; null for a call
 * that does not read.
 * @param {string[]} argv
 * @returns {number[]|null}
 */
const parsed = (argv) => {
  if (argv.length === 0 || !argv.every(isBatchNumber)) return null;
  return [...new Set(argv.map(Number))];
};

// The refusal line of one issue that holds the batch <name> back.
const heldLine = (held, name) => (held.stage === 'inbox'
  ? `${shortForm(held)} in ${name} is at status:inbox: its Spec is not written yet`
  : `${shortForm(held)} in ${name} could not be read, so the go cannot tell it is specced`);

// The lines said for the batch at place n of the caught-up plan: each issue that holds it back, then its
// closing line; or, for one already building or complete, that the go changes nothing; none for a batch
// the go starts.
const saidFor = (plan, n, held) => {
  const mine = held.filter((h) => h.batch === n);
  const { name, status } = plan.batches[n - 1];
  if (mine.length > 0) return [...mine.map((h) => heldLine(h, name)), `${name} was not started: a go starts only batches whose every issue is specced`];
  return status === 'waiting' ? [] : [`${name} is ${status}, so the go changes nothing`];
};

// The lines refusing the go for one named batch: each issue the waiting batch holds that the list did not
// show in it (unlisted), so a go never starts work the owner did not see; none for any other batch.
const unseenLines = (plan, { n, issues }) => {
  const batch = plan.batches[n - 1];
  if (batch.status !== 'waiting') return [];
  return unlisted(batch, issues).map((issue) => `${batch.name} holds ${shortForm(issue)}, which this session's last list did not show; run workkit batch show and ask for the go again`);
};

/**
 * The go's change to the caught-up plan, pure: each named waiting batch all specced started
 * (planStarted), each other one said, one out of the plan passed over; exit 1 for one refused for an
 * issue not specced (unspecced), no plan when none started; or the first number the list lacks, else
 * each issue it did not show (unseenLines), said, and no plan.
 * @param {{batches: object[]}} plan
 * @param {object[]} shown the batches the call names (shownBatch), in its order
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @returns {{code: number, plan?: object, lines: function(object): {said: string[], out?: string[]}}}
 */
const started = (plan, shown, seen) => {
  const refused = shown.find((s) => s.refused);
  if (refused) return refusedCall([refused.refused]);
  const named = shown.filter((s) => s.n);
  const unseen = named.flatMap((s) => unseenLines(plan, s));
  if (unseen.length > 0) return refusedCall(unseen);
  const live = named.map((s) => s.n);
  const held = unspecced(plan, live, seen);
  const go = live.filter((n) => plan.batches[n - 1].status === 'waiting' && !held.some((h) => h.batch === n));
  return {
    code: held.length > 0 ? 1 : 0,
    // No batch started: changePlan writes the caught-up plan on exit 0, nothing on a refusal.
    plan: go.length > 0 ? planStarted(plan, go) : undefined,
    lines: () => ({
      said: shown.flatMap((s) => (s.gone ? [`${s.gone}, so the go changes nothing`] : saidFor(plan, s.n, held))),
      out: go.map((n) => `${plan.batches[n - 1].name}: building`),
    }),
  };
};

/**
 * Uses up the owner's go of each batch the call named and the plan holds past waiting, and the go of any batch the plan
 * has no more, with their open asks, in the session's marks pass (taken, safety:owner-pass). A batch the call refused
 * keeps its go. A go given with no ask has no line, and nothing is written. A failed write is one line, never a failed go.
 * @param {string} folder the work folder
 * @param {string[]} named the ids of the batches the call named
 * @returns {Promise<void>}
 */
const usedGo = async (folder, named) => {
  let plan;
  try {
    plan = readPlan(folder);
  } catch {
    // planCall said why the plan does not read.
    return;
  }
  const isOver = (id) => {
    const batch = plan.batches.find((each) => each.id === id);
    return !batch || (named.includes(id) && batch.status !== 'waiting');
  };
  // An issue's go (`<owner/name>#<n>`) is the issue's flip to use up.
  const over = ({ act, target }) => act === 'go' && !target.includes('#') && isOver(target);
  const failed = await editSessionPass('marks', process.cwd(), (held) => openLines(held).filter(over)
    .reduce((text, { act, target }) => taken(text, act, { run: ownRun(spawnSync), target }), held));
  if (failed !== null) say(`${failed}, so the owner's go this call used up may still be held`);
};

/**
 * Start the named batches of the work folder's plan (verbFolder), or say why not (planCall), then use their go up (usedGo).
 * @param {string[]} args
 * @returns {Promise<number>} the exit code
 */
const main = async (args) => {
  const at = verbFolder(args, say);
  if (at === null) return 1;
  const { folder, argv } = at;
  const numbers = parsed(argv);
  if (numbers === null) {
    say(USAGE);
    return 2;
  }
  let named = [];
  const code = await planCall(folder, say, {
    change: (plan, extra, seen) => {
      const shown = numbers.map((n) => shownBatch(folder, plan, n));
      named = shown.filter(({ n }) => n).map(({ n }) => plan.batches[n - 1].id);
      return started(plan, shown, seen);
    },
  });
  await usedGo(folder, named);
  return code;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
