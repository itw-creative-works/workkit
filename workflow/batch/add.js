#!/usr/bin/env node
// workflow/batch/add.js (`workkit batch add <issue>... [--batch <n>] [--name <words>] [--description <words>]`):
// put issues at a stage the plan holds in a new last batch at waiting, named and described, or in batch
// n not complete, n the batch the owner was shown (shownBatch), where an issue the plan holds moves from
// its batch; each judged by GitHub's labels and a new batch's words (admit in hooks/mods/batch.js),
// then the batch's status set from GitHub in the same call (planCaughtUp).
// One refusal refuses the call, and nothing is written; so does an added issue GitHub cannot read,
// and, before any read, a settings file adding nothing or a batch value the merge set aside (capsAt),
// a bad cap (batchCaps) or an add past batch.maxBatches or batch.maxSize (capRefusal).

const { sayAs } = require('../lib/say');
const { settingsAt, faultsAt } = require('../lib/settings');
const {
  verbRoot, planCall, issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag, shownBatch,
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
 * The add's change to the caught-up plan, pure: the issues added (admit), then the plan
 * caught up to the added and listed answers together (planCaughtUp), so the batch takes the
 * status GitHub shows; or each refusal and nothing added. An added issue GitHub could not read
 * refuses the call, as does a `--batch` <before> lacks or the catch-up took out (shownBatch).
 * @param {{batches: object[]}} plan
 * @param {object[]} answers GitHub's answer for each named issue, `error` on one not read
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @param {{batch?: number, name?: string, description?: string}} target
 * @param {{batches: object[]}} before the plan before the catch-up
 * @returns {{code: number, plan?: object, said?: string[], out?: string[]}}
 */
const added = (plan, answers, seen, target, before) => {
  const unread = answers.find((answer) => answer.error);
  if (unread) return { code: 1, said: [`GitHub could not be read for ${shortForm(unread)} (${unread.error}), so nothing was added`] };
  const shown = target.batch === undefined ? null : shownBatch(before, plan, target.batch);
  if (shown && !shown.n) return { code: 1, said: refusal([shown.refused ?? shown.gone]) };
  const admitted = admit(plan, answers, shown ? { ...target, batch: shown.n } : target);
  if (Array.isArray(admitted)) {
    return { code: 1, said: refusal(admitted.map((one) => (one.repo ? `${shortForm(one)}: ${one.reason}` : one.reason))) };
  }
  const result = planCaughtUp(admitted, [...seen, ...answers]);
  const at = batchIndexOf(result, answers[0]);
  return { code: 0, plan: result, out: [`batch ${at + 1} ${result.batches[at].name}: ${issuesText(result.batches[at])}`] };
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
  const refuse = (plan) => refusal(capRefusal(plan, named, call.target, caps));
  return planCall(root, say, { extra: named, refuse, change: (plan, answers, seen, before) => added(plan, answers, seen, call.target, before) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
