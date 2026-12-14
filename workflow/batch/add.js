#!/usr/bin/env node
// workflow/batch/add.js (`workkit batch add <issue>... [--batch <n>] [--name <words>] [--description <words>]`):
// put issues at a stage the plan holds in a new last batch at waiting, named and described, or in batch
// n not complete, n the batch this session's list names (shownBatch), where an issue the plan holds moves
// from its batch; each judged by GitHub's labels and a new batch's words (admit in hooks/mods/batch.js), then
// the batch's status set from GitHub (planCaughtUp). One refusal refuses the call, nothing written; so does
// an added issue GitHub cannot read, a batch number the list lacks or a batch out of the plan, and, before
// any read, a settings file adding nothing or a batch value the merge set aside (capsAt), a bad cap
// (batchCaps) or an add past batch.maxBatches or batch.maxSize (capRefusal).

const { sayAs } = require('../lib/say');
const { settingsAt, faultsAt } = require('../lib/settings');
const {
  verbRoot, planCall, refusedCall, issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag, shownBatch,
} = require('./lib');
const {
  admit, batchIndexOf, capRefusal, issuesText, planCaughtUp, shortForm,
} = require('../../hooks/mods/batch.js');
const { batchCaps, faultsUnder } = require('../../hooks/mods/settings.js');

const USAGE = 'usage: workkit batch add <issue>... [--batch <n>] [--name <words>] [--description <words>]';
// The line every refused add ends on.
const NOTHING = 'nothing was added';

const say = sayAs('batch');

/**
 * A refusal's lines, then the line every refused add ends on; none for no refusal.
 * @param {string[]} lines
 * @returns {string[]}
 */
const refusal = (lines) => (lines.length > 0 ? [...lines, NOTHING] : []);

/**
 * The call's issues and target: `--batch` takes one number, `--name` and
 * `--description` every word up to the next flag (namingFlag); null for a call that does not read.
 * @param {string[]} argv
 * @returns {{issues: string[], target: {batch?: number, name?: string, description?: string}}|null}
 */
const parsed = (argv) => {
  const issues = [];
  const target = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--batch') {
      if (!isBatchNumber(argv[i + 1])) return null;
      target.batch = Number(argv[i += 1]);
    } else if (Object.hasOwn(NAMING_FLAGS, argv[i])) {
      const last = namingFlag(argv, i, target);
      if (last === null) return null;
      i = last;
    } else if (argv[i].startsWith('--')) return null;
    else issues.push(argv[i]);
  }
  return issues.length > 0 ? { issues, target } : null;
};

/**
 * The call's target against <plan>: its `--batch` number as the batch's place there (shownBatch).
 * @param {string} root the repo whose plan the call acts on
 * @param {{batches: object[]}} plan
 * @param {{batch?: number, name?: string, description?: string}} target
 * @returns {{target: object}|{refused: string}} the target as it is with no `--batch`; or the line of a
 *   number that names no batch of <plan>
 */
const aimedAt = (root, plan, target) => {
  if (target.batch === undefined) return { target };
  const shown = shownBatch(root, plan, target.batch);
  return shown.n ? { target: { ...target, batch: shown.n } } : { refused: shown.refused ?? shown.gone };
};

/**
 * The add's change to the caught-up plan, pure: the issues added (admit), then the plan
 * caught up to the added and listed answers together (planCaughtUp), so the batch takes the
 * status GitHub shows, printed as written; or each refusal and nothing added: an added issue GitHub could not
 * read, or the line of a `--batch` that names no batch of <plan>.
 * @param {{batches: object[]}} plan
 * @param {object[]} answers GitHub's answer for each named issue, `error` on one not read
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @param {{target?: object, refused?: string}} aimed the call's target read against <plan> (aimedAt)
 * @returns {{code: number, plan?: object, lines: function(object): {said?: string[], out?: string[]}}}
 */
const added = (plan, answers, seen, aimed) => {
  const unread = answers.find((answer) => answer.error);
  if (unread) return refusedCall([`GitHub could not be read for ${shortForm(unread)} (${unread.error}), so nothing was added`]);
  if (aimed.refused) return refusedCall(refusal([aimed.refused]));
  const admitted = admit(plan, answers, aimed.target);
  if (Array.isArray(admitted)) {
    return refusedCall(refusal(admitted.map((one) => (one.repo ? `${shortForm(one)}: ${one.reason}` : one.reason))));
  }
  return {
    code: 0,
    plan: planCaughtUp(admitted, [...seen, ...answers]),
    // One line for each batch holding an added issue: a claimed `agent:ok` one may have moved apart.
    lines: (landed) => ({
      out: landed.batches
        .filter((batch, i) => answers.some((answer) => batchIndexOf(landed, answer) === i))
        .map((batch) => `${batch.name}: ${issuesText(batch)}`),
    }),
  };
};

/**
 * The repo's caps, or the lines refusing the add before any read: in any layer,
 * a settings file that adds nothing or a batch value the merge set aside, else
 * a cap batchCaps rejects.
 * @param {string} root the repo whose plan the call acts on
 * @returns {{caps?: {maxBatches: number, maxSize: number}, refused?: string[]}}
 */
const capsAt = (root) => {
  const faults = faultsAt(root);
  const underBatch = new Set(faultsUnder(faults, 'batch'));
  const setAside = faults.filter((fault) => fault.key === null || underBatch.has(fault));
  if (setAside.length > 0) return { refused: setAside.map(({ line }) => line) };
  try {
    return { caps: batchCaps(settingsAt(root)) };
  } catch (err) {
    return { refused: [err.message] };
  }
};

/**
 * Add the issues, or say each refusal and add nothing: the settings and caps
 * judged first (capsAt), then the caps judged on the plan as read, then GitHub
 * asked before the plan lock and the plan read again under it (planCall).
 * @param {string[]} argv
 * @returns {Promise<number>} the exit code
 */
const main = async (argv) => {
  const call = parsed(argv);
  if (call === null) {
    say(USAGE);
    return 2;
  }
  const root = verbRoot(say);
  if (root === null) return 1;
  const named = issuesOf(call.issues, say);
  if (named === null) return 1;
  const { caps, refused } = capsAt(root);
  if (refused) {
    for (const line of refusal(refused)) say(line);
    return 1;
  }
  const refuse = (plan) => {
    const { target } = aimedAt(root, plan, call.target);
    // A number naming no batch is refused after the reads, the plan caught up (added).
    return target ? refusal(capRefusal(plan, named, target, caps)) : [];
  };
  return planCall(root, say, { extra: named, refuse, change: (plan, answers, seen) => added(plan, answers, seen, aimedAt(root, plan, call.target)) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
