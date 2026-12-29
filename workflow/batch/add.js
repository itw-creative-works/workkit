#!/usr/bin/env node
// workflow/batch/add.js (`workkit batch add <issue>... [--batch <n> | --new] [--name <words>] [--description <words>]`):
// put issues at a stage the work folder's plan (verbFolder) holds in batch n not complete, n the batch this session's
// list names (shownBatch), where an issue the plan holds moves from its batch; or, with --new or no batch open, in a
// new last batch at waiting, named and described. With neither flag and a batch open it adds nothing and lists each
// open batch with the call that joins it (joinFirst). Each issue is judged by GitHub's labels and a new batch's words
// (admit), then the batch's status set from GitHub (planCaughtUp). One refusal refuses the call; before any read, so
// does a settings fault (capsAt) or a passed cap (capRefusal), and under the plan lock another plan's issue (elsewhereOf).

const { unreadPathStop } = require('../lib/platform');
const { sayAs } = require('../lib/say');
const { settingsAt, faultsAt } = require('../lib/settings');
const {
  planCall, refusedCall, issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag, readList, sessionOf, shownBatch,
} = require('./lib');
const { otherPlans, verbFolder } = require('../work/lib');
const {
  admit, batchIndexOf, capRefusal, elsewhereRefusal, issuesText, listGrown, openBatches, planCaughtUp, shortForm,
} = require('../../hooks/mods/batch.js');
const { batchCaps, faultsUnder } = require('../../hooks/mods/settings.js');
const { rootOfFolder } = require('../../hooks/mods/work.js');

const USAGE = 'usage: workkit batch add <issue>... [--batch <n> | --new] [--name <words>] [--description <words>] [--work <work>]';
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
 * The call's issues and target: `--batch` takes one number, `--new` nothing, `--name` and
 * `--description` every word up to the next flag (namingFlag); null for a call that does not read,
 * one with both `--batch` and `--new` among them.
 * @param {string[]} argv
 * @returns {{issues: string[], target: {batch?: number, new?: true, name?: string, description?: string}}|null}
 */
const parsed = (argv) => {
  const issues = [];
  const target = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--batch') {
      if (!isBatchNumber(argv[i + 1])) return null;
      target.batch = Number(argv[i += 1]);
    } else if (argv[i] === '--new') target.new = true;
    else if (Object.hasOwn(NAMING_FLAGS, argv[i])) {
      const last = namingFlag(argv, i, target);
      if (last === null) return null;
      i = last;
    } else if (argv[i].startsWith('--')) return null;
    else issues.push(argv[i]);
  }
  if (issues.length === 0 || (target.new && target.batch !== undefined)) return null;
  return { issues, target };
};

// Whether a target names no batch and no `--new`, so the call makes a batch only in a plan with none open.
const asksFirst = (target) => target.batch === undefined && !target.new;

/**
 * The start of the call that joins the named issues to a batch, run as printed: each issue with its repo, so it is the
 * same one from any folder, and `--work` where the call gave it.
 * @param {string[]} args the call's own arguments
 * @param {Array<{repo: string, number: number}>} named the issues it named (issuesOf)
 * @returns {string}
 */
const joinCall = (args, named) => {
  const at = args.indexOf('--work');
  return ['workkit batch add', ...named.map(({ repo, number }) => `${repo}#${number}`), ...(at === -1 ? [] : args.slice(at, at + 2))].join(' ');
};

/**
 * The call's target against <plan>: its `--batch` number as the batch's place there (shownBatch).
 * @param {string} folder the work folder whose plan the call acts on
 * @param {{batches: object[]}} plan
 * @param {{batch?: number, new?: true, name?: string, description?: string}} target
 * @returns {{target: object}|{refused: string}} the target as it is with no `--batch`; or the line of a
 *   number that names no batch of <plan>
 */
const aimedAt = (folder, plan, target) => {
  if (target.batch === undefined) return { target };
  const shown = shownBatch(folder, plan, target.batch);
  return shown.n ? { target: { ...target, batch: shown.n } } : { refused: shown.refused ?? shown.gone };
};

/**
 * The answer to a call naming no batch while one is open: nothing added, exit 1, each open batch said with the call that
 * joins it, its number the session's list's, grown by each batch that list lacks (listGrown). The caught-up plan is
 * written, so every batch listed is in the file.
 * @param {{folder: string, call: string, maxSize: number}} asked the work folder, joinCall's text and the cap
 * @param {{batches: object[]}} plan
 * @param {Array<{batch: object, room: boolean}>} open openBatches's
 * @returns {{code: 1, plan: object, list: function(): object, lines: function(): {said: string[]}}}
 */
const joinFirst = ({ folder, call, maxSize }, plan, open) => {
  const batches = listGrown(readList(sessionOf(), folder), plan);
  const row = ({ batch, room }) => {
    const n = batches.findIndex((held) => held?.id === batch.id) + 1;
    return `${n} ${batch.name} [${batch.status}]: ${issuesText(batch)}; ${room ? `join it: ${call} --batch ${n}` : `no room under batch.maxSize (${maxSize})`}`;
  };
  return {
    code: 1,
    plan,
    list: () => ({ folder, batches }),
    lines: () => ({
      said: refusal([
        'an open batch is joined first, and the call named none',
        ...open.map(row),
        'for a batch of its own, on purpose, give the call --new, with --name and --description',
      ]),
    }),
  };
};

/**
 * The add's change to the caught-up plan: the issues added (admit), then the plan caught up to the added and listed
 * answers together (planCaughtUp), so the batch takes the status GitHub shows, printed as written; or each refusal and
 * nothing added, the last of them a batch to join and none named (joinFirst), a named issue the plan holds stamped even so.
 * @param {{batches: object[]}} plan
 * @param {object[]} answers GitHub's answer for each named issue, `error` on one not read
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @param {{target?: object, refused?: string}} aimed the call's target read against <plan> (aimedAt)
 * @param {string[]} elsewhere the lines of the named issues another work folder's plan holds, or of its plan not read (elsewhereOf)
 * @param {{folder: string, call: string, maxSize: number}} asked joinFirst's
 * @returns {{code: number, plan?: object, named?: object[], list?: function(object): object, lines: function(object): {said?: string[], out?: string[]}}}
 */
const added = (plan, answers, seen, aimed, elsewhere, asked) => {
  if (elsewhere.length > 0) return refusedCall(refusal(elsewhere));
  const unread = answers.find((answer) => answer.error);
  if (unread) return refusedCall([`GitHub could not be read for ${shortForm(unread)} (${unread.error}), so nothing was added`]);
  if (aimed.refused) return refusedCall(refusal([aimed.refused]));
  const admitted = admit(plan, answers, aimed.target);
  const open = asksFirst(aimed.target) ? openBatches(plan, answers, asked.maxSize) : [];
  // An issue's own refusal comes before the list, so each call listed is one that adds; a new batch's words wait for --new.
  const refused = Array.isArray(admitted) ? admitted.filter((one) => one.repo || open.length === 0) : [];
  if (refused.length > 0) {
    const refuses = refusedCall(refusal(refused.map((one) => (one.repo ? `${shortForm(one)}: ${one.reason}` : one.reason))));
    // Naming an issue the plan holds is a newer word than any older move to blocked, so it is stamped all the same.
    const held = answers.filter((answer) => batchIndexOf(plan, answer) !== -1);
    return held.length > 0 ? { ...refuses, plan, named: held } : refuses;
  }
  if (open.length > 0) return joinFirst(asked, plan, open);
  return {
    code: 0,
    plan: planCaughtUp(admitted, [...seen, ...answers], { maxSize: asked.maxSize }),
    named: answers,
    // One line for each batch holding an added issue: a claimed `agent:ok` one may have moved to another.
    lines: (landed) => ({
      out: landed.batches
        .filter((batch, i) => answers.some((answer) => batchIndexOf(landed, answer) === i))
        .map((batch) => `${batch.name}: ${issuesText(batch)}`),
    }),
  };
};

/**
 * The lines of the named issues another work folder's plan holds (elsewhereRefusal), or the one line of
 * another work folder's plan that does not read (plansOf), so an unread plan never lets its issues in.
 * @param {string} folder the work folder whose plan the call acts on
 * @param {Array<{repo: string, number: number}>} named
 * @returns {string[]}
 */
const elsewhereOf = (folder, named) => {
  try {
    return elsewhereRefusal(otherPlans(folder), named);
  } catch (failed) {
    return [failed.message];
  }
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
 * judged first (capsAt), then the caps on the plan as read, then GitHub asked before the plan lock and the
 * plan read again under it (planCall), where every other work folder's plan is read too: the one lock all
 * plans share keeps them still, so two chats adding one issue at once never both place it.
 * @param {string[]} args
 * @returns {Promise<number>} the exit code
 */
const main = async (args) => {
  const at = verbFolder(args, say);
  if (at === null) return 1;
  const { folder, argv } = at;
  const call = parsed(argv);
  if (call === null) {
    say(USAGE);
    return 2;
  }
  const named = issuesOf(call.issues, say);
  if (named === null) return 1;
  const { caps, refused } = capsAt(rootOfFolder(folder));
  if (refused) {
    for (const line of refusal(refused)) say(line);
    return 1;
  }
  const refuse = (plan) => {
    const { target } = aimedAt(folder, plan, call.target);
    // A number naming no batch is refused after the reads, the plan caught up (added).
    if (!target) return [];
    // With no flag, a batch is made only where none is open, so batch.maxBatches never refuses it.
    return refusal(capRefusal(asksFirst(target) ? { batches: [] } : plan, named, target, caps));
  };
  const asked = { folder, call: joinCall(args, named), maxSize: caps.maxSize };
  const change = (plan, answers, seen) => added(plan, answers, seen, aimedAt(folder, plan, call.target), elsewhereOf(folder, named), asked);
  return planCall(folder, say, { extra: named, refuse, change });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
