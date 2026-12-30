#!/usr/bin/env node
// workflow/ship/next.js: the program the workflow:next hook runs, never a verb, from the root of the repo it reads. One
// JSON request, one JSON line back, `{ line, open }`: the pipeline's next step (nextLine in hooks/mods/stages.js), null
// with nothing pending, and the open issues it was read by, the request's or, with none named there, GitHub's
// (heardIssues). A package.json that does not parse, or any other failure, is one `next:` line on stderr, exit 1.
// Usage: node next.js '{"folder":"<work folder>"|null,"open":{"repo":"<owner/name>","numbers":[<n>,...],"high":[<n>,...]}|null}'

const { sayAs, oldHooks, writeOut } = require('../lib/say');
const { repoRoot, hasOrigin } = require('../lib/git');
const { ioIn } = require('../lib/io');
const { ghRepoSlug } = require('../lib/repo');
const { pendingPaths } = require('./commit');
const { aheadCount } = require('./push');
const { unreleasedCount } = require('./release-commits');
const { treeVersion } = require('./release');
const { deployScript } = require('./deploy');
const { readPlan } = require('../batch/lib');
const { plansOf } = require('../work/lib');
const { stageList } = require('../../hooks/mods/gh.js');
const { issuesAt } = require('../../hooks/mods/proof.js');
const { BESIDE_RUN_MS } = require('../../hooks/mods/runs.js');
const { parseJson } = require('../../hooks/mods/settings.js');
const { currentIndex, unbatchedCount } = require('../../hooks/mods/batch.js');
const { UNPARSED, nextLine, unparsedRoot } = require('../../hooks/mods/stages.js');
const { sessionFileOf, workFileOf } = require('../../hooks/mods/work.js');

const USAGE = 'usage: next.js \'{"folder":"<work folder>"|null,"open":{"repo":"<owner/name>","numbers":[<n>,...],"high":[<n>,...]}|null}\', without "open" to ask GitHub';

const say = sayAs('next');

// The stages an open issue waits at before a batch holds it.
const PLAN_STAGES = ['status:inbox', 'status:specced'];

// How long gh has for the open issues, in ms: a stop alone asks, in a run nothing waits for, and the ten seconds that are
// left are for this program's own reads.
const HEARD_MS = BESIDE_RUN_MS - 10000;

// Whether a path is a work folder's.
const isWorkFolder = (folder) => workFileOf(sessionFileOf(folder)) !== null;

// Whether a chat's older hooks made the call: they hand over the work folder bare, or nothing for none.
const isOldCall = (argv) => argv.length === 0 || (argv.length === 1 && isWorkFolder(argv[0]));

// Whether a value is a list of issue numbers.
const isNumbers = (value) => Array.isArray(value) && value.every((number) => Number.isInteger(number) && number > 0);

// Whether a value is the open issues as this program answers them (heardIssues), null for none heard.
const isOpen = (value) => value === null
  || (typeof value?.repo === 'string' && value.repo !== '' && isNumbers(value.numbers) && isNumbers(value.high));

/**
 * The request the one argument holds, or null for one that does not read.
 * @param {string[]} argv
 * @returns {{folder: string|null, open: {repo: string, numbers: number[], high: number[]}|null|undefined}|null} `folder` the
 *   work folder the chat holds, null for none; `open` undefined where GitHub is to be asked
 */
const requestOf = (argv) => {
  const { folder, open } = (argv.length === 1 ? parseJson(argv[0]) : null) ?? {};
  const isFolder = folder === null || (typeof folder === 'string' && isWorkFolder(folder));
  return isFolder && (open === undefined || isOpen(open)) ? { folder, open } : null;
};

/**
 * The open issues of the repo gh acts on from <root> at the PLAN_STAGES stages, from one
 * list of every open issue (stageList, no stage) bounded by WORKKIT_GH_TIMEOUT, HEARD_MS by
 * default; null when no repo is named or gh gave no list, an outside condition that leaves the plan
 * step out of the line.
 * @param {string} root
 * @returns {Promise<{repo: string, numbers: number[], high: number[]}|null>} `high` the ones of `numbers` labelled priority:high
 */
const heardIssues = async (root) => {
  const repo = ghRepoSlug(root, process.env);
  if (!repo) return null;
  const { text } = await stageList(ioIn(process.env).run, null, { repo, cwd: root, timeoutMs: HEARD_MS });
  if (text === null) return null;
  const [inbox, specced] = PLAN_STAGES.map((stage) => issuesAt(text, stage));
  if (inbox === null) return null;
  const numbers = [...inbox, ...specced].sort((a, b) => a - b);
  const high = issuesAt(text, 'priority:high');
  return { repo, numbers, high: numbers.filter((number) => high.includes(number)) };
};

/**
 * The plan's batch in hand as the line names it, or null with none.
 * @param {{batches: object[]}} plan
 * @returns {{number: number, name: string, status: string}|null}
 */
const batchInHand = (plan) => {
  const at = currentIndex(plan);
  return at === -1 ? null : { number: at + 1, name: plan.batches[at].name, status: plan.batches[at].status };
};

/**
 * The answer for the repo the program runs in: the batch in hand the chat's work folder's, the open issues
 * counted less every work folder's plan, so one chat never offers another's issues.
 * @param {string[]} argv the one request
 * @returns {Promise<number>} 0; 1 for a package.json that does not parse, said; 2 for a bad request
 * @throws {Error} a work folder's plan that does not read, asked for only when the plan step needs every plan (plansOf)
 */
const main = async (argv) => {
  const request = requestOf(argv);
  if (request === null) {
    say(isOldCall(argv) ? oldHooks('hand over no request') : USAGE);
    return 2;
  }
  const root = repoRoot(process.cwd());
  const script = deployScript(root);
  if (script === UNPARSED) {
    say(unparsedRoot(root));
    return 1;
  }
  const deploy = script !== null;
  const batch = request.folder === null ? null : batchInHand(readPlan(request.folder));
  // A batch in hand comes before the plan step, so with one no issue is counted and gh is not asked.
  const heard = () => (request.open === undefined ? heardIssues(root) : request.open);
  const open = batch ? null : await heard();
  const held = open && { batches: plansOf(root).flatMap(({ plan }) => plan.batches) };
  const unheld = (numbers) => unbatchedCount(held, numbers.map((number) => ({ repo: open.repo, number })));
  const line = nextLine({
    changed: pendingPaths(root, []).length,
    origin: hasOrigin(root),
    ahead: aheadCount(root),
    unreleased: unreleasedCount(root),
    version: treeVersion(root) !== null,
    deploy,
    batch,
    open: open ? unheld(open.numbers) : 0,
    high: open ? unheld(open.high) : 0,
  });
  writeOut(`${JSON.stringify({ line, open })}\n`);
  return 0;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    say(err?.message ?? String(err));
    process.exitCode = 1;
  });
}
