// workflow/batch/lib.js: what the `workkit batch` verbs and the hook's feed program share: the one
// pipeline every plan edit runs through (changePlan: lock, read, heal, catch up, change, write, healed after each,
// the session's list saved, unlock) and its two callers, a verb's call (planCall) and a catch-up alone (catchUpPlan);
// a printed number blanked in the session's list (blankLine, the plan lock's other taker); the plan a verb acts on,
// its read; the issue, batch number (shownBatch) and naming flag arguments; GitHub's answers, read before the lock;
// and the open-issues file's read and catch-up (hooks/mods/batch.js's rules).
// Usage: const { planLockPath, readPlan, changePlan, unchanged, refusedCall, issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag,
//   shownBatch, blankLine, notOptedIn, verbRoot, planCall, catchUpPlan, readOpenIssues, catchUpOpenIssues } = require('./lib');

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { readOrNull, readIfThere } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { takeLock, dropLock, writeMarker } = require('../lib/lock');
const { writeOut } = require('../lib/say');
const { ioIn } = require('../lib/io');
const { repoRoot } = require('../lib/git');
const { ghRepoSlug } = require('../lib/repo');
const { slugFromGhRepo } = require('../slug');
const { home } = require('../lib/records');
const { notParticipating, participatingRoot } = require('../lib/settings');
const { SLUG_RE, boundedRead } = require('../public/lib');
const {
  GH_TIMEOUT_MS, GH_UNPARSED, readIssues, stageList,
} = require('../../hooks/mods/gh.js');
const { batchHomePath, batchListPath } = require('../../hooks/mods/markers.js');
const { issuesAt } = require('../../hooks/mods/proof.js');
const {
  planPath, planOf, planText, planCaughtUp, planHealed, shortForm, listRead, listedAt, numberBlanked, openIssuesPath,
} = require('../../hooks/mods/batch.js');

/** The session id the verb runs under, or null outside a session. */
const sessionOf = () => process.env.CLAUDE_CODE_SESSION_ID || null;

/**
 * The plan lock's path in the machine folder <userDir>: the one lock every
 * batch plan writer on the machine takes, beside the state mutex (stateLockPath in lib/lock.js).
 * @param {string} userDir
 * @returns {string}
 */
const planLockPath = (userDir) => `${userDir}/.batch.lock`;

/**
 * The line said when the plan lock was not taken, ending on what the caller left undone.
 * @param {string} undone `nothing was written` for one hold, `no batch plan was brought up to date` for a catch-up
 * @returns {string}
 */
const lockBusy = (undone) => `the plan lock at ${planLockPath(home())} was not free; ${undone}`;

/**
 * The repo root whose plan a verb acts on: the one the session's batch-home
 * marker names, else the root of the repo holding <cwd>; null outside both.
 * @param {string} cwd the verb's folder
 * @returns {string|null}
 */
const planRootOf = (cwd) => {
  const session = sessionOf();
  const marked = session ? (readOrNull(batchHomePath(session, home())) ?? '').trim() : '';
  return marked || repoRoot(cwd);
};

/**
 * The plan of a repo root, the empty plan only when it has no file.
 * @param {string} root
 * @returns {{batches: object[]}}
 * @throws {Error} a file that is there but cannot be read (readIfThere), or is not a plan
 */
const readPlan = (root) => planOf(readIfThere(planPath(root)));

/**
 * The plan written whole (a temp file then a rename), only when its text changed; an empty
 * plan makes no file where there is none. changePlan is its one caller.
 * @param {string} root
 * @param {{batches: object[]}} plan a healed plan (planHealed)
 */
const writePlan = (root, plan) => {
  const file = planPath(root);
  const text = planText(plan);
  const held = readIfThere(file);
  if (held === text || (held === null && plan.batches.length === 0)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, text);
};

/**
 * A session's list read as its batches (listRead).
 * @param {string|null} session
 * @param {string} root the repo root of the plan a number is asked for
 * @returns {Array<{id: string, issues: object[]}|null>}
 */
const readList = (session, root) => listRead(readOrNull(batchListPath(session, home())), root);

/**
 * A session's list written through writeMarker, the one place a list is saved, always under the plan lock.
 * @param {string|null} session
 * @param {{root: string, batches: Array<object|null>}} list listOf's, or one with a number blanked
 * @returns {string|null} null once saved, or what went wrong, the path in it
 */
const saveList = (session, list) => {
  const file = batchListPath(session, home());
  try {
    writeMarker(file, home(), planText(list));
    return null;
  } catch (err) {
    return `this session's batch list at ${file} could not be written (${err.message})`;
  }
};

/**
 * <fn> run holding the plan lock, the queue each plan edit and each list write waits its turn in,
 * dropped on every way out.
 * @param {function(): *} fn synchronous: GitHub is asked before the lock, never under it
 * @returns {Promise<*>} what <fn> answers, or null for a lock not taken
 */
const withPlanLock = async (fn) => {
  const lock = planLockPath(home());
  if (!(await takeLock(lock))) return null;
  try {
    return fn();
  } finally {
    dropLock(lock);
  }
};

/**
 * The number a line printed blanked in the session's list when it has another batch there (numberBlanked),
 * the list read and written under the plan lock, so a `show` in between is never overwritten; no plan is read or written.
 * @param {string} root
 * @param {string|null} session
 * @param {{n: number, id: string|null}} line the number and the id of the batch the line printed (lineNumber)
 * @param {(line: string) => void} say
 * @returns {Promise<number>} the exit code; 1, said, for a lock not taken or a list that could not be written
 */
const blankLine = async (root, session, { n, id }, say) => {
  const answer = await withPlanLock(() => {
    const list = readList(session, root);
    const batches = numberBlanked(list, n, id);
    return { failed: batches === list ? null : saveList(session, { root, batches }) };
  });
  const failed = answer === null ? lockBusy('nothing was written') : answer.failed;
  if (failed) say(failed);
  return failed ? 1 : 0;
};

/**
 * The one way a plan is edited, every step under the plan lock (withPlanLock): the plan read, healed (planHealed),
 * caught up to <seen> (planCaughtUp), changed and written, healed again after each, then the session's list saved.
 * @param {string} root
 * @param {function(object): {code: number, plan?: object, list?: function(object): object, lines?: function(object): {said?: string[], out?: string[]}}} change
 *   `change(fresh)` of the caught-up plan. With no `plan`, code 0 writes the fresh plan and any other code writes nothing;
 *   `list(landed)` the session's list to save (listOf), whose failure is code 1 and the one line; `lines(landed)` the lines for stderr and stdout
 * @param {object[]} [seen] GitHub's answers read
 * @returns {Promise<{code: number, before: object, landed: object, said: string[], out: string[]}|{code: 1, failed: Error}|null>}
 *   `landed` the plan as written, the fresh one on a refusal; `failed` a plan that did not read or write; null for a lock not taken
 */
const changePlan = (root, change, seen = []) => withPlanLock(() => {
  let before;
  let fresh;
  try {
    before = readPlan(root);
    // Healed first, so an issue listed twice never starts the second batch that lists it.
    fresh = planHealed(planCaughtUp(planHealed(before, randomUUID), seen), randomUUID);
  } catch (failed) {
    return { code: 1, failed };
  }
  const {
    code, plan = code === 0 ? fresh : null, list = null, lines = () => ({}),
  } = change(fresh);
  const landed = plan === null ? fresh : planHealed(plan, randomUUID);
  if (plan !== null) {
    try {
      writePlan(root, landed);
    } catch (failed) {
      return { code: 1, failed };
    }
  }
  const unsaved = list === null ? null : saveList(sessionOf(), list(landed));
  const { said = [], out = [] } = unsaved === null
    ? lines(landed)
    : { said: [`the batch plan itself is saved, but ${unsaved}; run workkit batch show`] };
  return {
    code: unsaved === null ? code : 1, before, landed, said, out,
  };
});

/**
 * A change's answer (changePlan) that refuses the call: exit 1, nothing written, <said> its lines.
 * @param {string[]} said
 * @returns {{code: 1, lines: function(): {said: string[]}}}
 */
const refusedCall = (said) => ({ code: 1, lines: () => ({ said }) });

/**
 * An issue argument as `{ repo, number }`: `<n>` and `#<n>` the repo `here()`
 * answers; `owner/name#<n>` that repo.
 * @param {string} arg
 * @param {() => string} here the repo a bare number reads from, '' for none
 * @returns {{repo: string, number: number}}
 * @throws {Error} an argument of neither form, or `<n>` where neither GH_REPO nor a remote gh takes names a repo
 */
const issueOf = (arg, here) => {
  const [, repo, number] = /^(?:(.+)#|#)?([0-9]+)$/.exec(arg) ?? [];
  if (!number || (repo !== undefined && !SLUG_RE.test(repo))) throw new Error(`${arg} is not an issue: use <n>, #<n> or owner/name#<n>`);
  if (repo) return { repo, number: Number(number) };
  const named = here();
  if (!named) throw new Error(`${arg} names no repo, and neither GH_REPO nor this folder's remotes name one gh takes: use owner/name#<n>`);
  return { repo: named, number: Number(number) };
};

/**
 * Every issue argument read (issueOf), or null after the first that does not
 * read, said through <say>. A bare number is the repo `gh issue view <n>` reads
 * from the cwd: GH_REPO's (slugFromGhRepo), else the folder's (ghRepoSlug), read
 * once for the call and only when a bare number asks.
 * @param {string[]} args
 * @param {(line: string) => void} say
 * @returns {Array<{repo: string, number: number}>|null}
 */
const issuesOf = (args, say) => {
  let here;
  const hereOf = () => {
    here ??= (process.env.GH_REPO ? slugFromGhRepo(process.env.GH_REPO) : ghRepoSlug(process.cwd(), process.env)) ?? '';
    return here;
  };
  try {
    return args.map((arg) => issueOf(arg, hereOf));
  } catch (err) {
    say(err.message);
    return null;
  }
};

/**
 * Whether an argument is a batch number as `add --batch`, `move`, `go` and `edit` read it:
 * digits alone; shownBatch says which batch it means.
 * @param {string|undefined} arg
 * @returns {boolean}
 */
const isBatchNumber = (arg) => /^[0-9]+$/.test(arg ?? '');

/** The flags `add` and `edit` read a batch's words from, each the field it sets. */
const NAMING_FLAGS = { '--name': 'name', '--description': 'description' };

/**
 * The words a NAMING_FLAGS flag at argv[at] takes: every word after it up to
 * the next flag, as `add` and `edit` read them.
 * @param {string[]} argv
 * @param {number} at the flag's index
 * @returns {string[]} [] for a flag with no word after it
 */
const flagWords = (argv, at) => {
  const end = argv.findIndex((arg, i) => i > at && arg.startsWith('--'));
  return argv.slice(at + 1, end === -1 ? argv.length : end);
};

/**
 * Read the NAMING_FLAGS flag at argv[at] into <fields>: its words (flagWords),
 * joined by one space, set as the flag's field, as `add` and `edit` read it.
 * @param {string[]} argv
 * @param {number} at the flag's index
 * @param {{name?: string, description?: string}} fields the call's fields, set in place
 * @returns {number|null} the index of the flag's last word, where the caller's loop goes on; null for a flag with no word
 */
const namingFlag = (argv, at, fields) => {
  const words = flagWords(argv, at);
  if (words.length === 0) return null;
  fields[NAMING_FLAGS[argv[at]]] = words.join(' ');
  return at + words.length;
};

/**
 * Batch number n as a caller gives it: the batch this session's last `workkit batch show` printed under
 * it, found in <plan> (listedAt). The one place a verb's batch number is read.
 * @param {string} root the plan's repo root
 * @param {{batches: object[]}} plan
 * @param {number} n
 * @returns {{n: number, issues: object[]}|{refused: string}|{gone: string}} its place in <plan> and the
 *   issues the list showed in it; or the line of a number the list lacks, or of a batch <plan> lacks
 */
const shownBatch = (root, plan, n) => {
  const list = readList(sessionOf(), root);
  const at = listedAt(list, plan, n);
  return at.n ? { ...at, issues: list[n - 1].issues } : at;
};

// What a refused verb or feed call did not do, ending its line.
const NO_PLAN = 'there is no batch plan here';

/** The line for a repo root that has not opted in, the feed program's (notParticipating). */
const notOptedIn = (root) => notParticipating(root, NO_PLAN);

/** The line for a plan that did not read or write. */
const unwritten = (root, err) => `the batch plan at ${planPath(root)} could not be read or written: ${err.message}`;

/**
 * Whether a changePlan answer is of an edit that never ran or never landed, its line said: a lock
 * not taken, or a plan that did not read or write.
 * @param {string} root
 * @param {object|null} result changePlan's
 * @param {(line: string) => void} say
 * @returns {boolean}
 */
const unchanged = (root, result, say) => {
  if (result === null) say(lockBusy('nothing was written'));
  else if (result.failed) say(unwritten(root, result.failed));
  else return false;
  return true;
};

/**
 * The repo root whose plan a verb acts on (planRootOf), or null, said, outside
 * every repo or in a repo that has not opted in, where nothing is made or written.
 * @param {(line: string) => void} say
 * @returns {string|null}
 */
const verbRoot = (say) => participatingRoot(planRootOf(process.cwd()), NO_PLAN, say);

/**
 * GitHub's answer for each issue, every one asked whatever its batch, through the one issues reader
 * (readIssues in hooks/mods/gh.js, each read its own bounded child, boundedRead):
 * `{ repo, number, state, labels }`, or `{ repo, number, error }` for one its read did not answer.
 * @param {Array<{repo: string, number: number}>} issues
 * @param {string} cwd the folder gh runs in
 * @returns {Promise<object[]>} in the issues' order
 */
const askIssues = (issues, cwd) => readIssues(boundedRead(cwd), issues);

/**
 * The one line said through <say> for the listed issues of one plan the catch-up could not read:
 * none for none; one issue's line with its own remove hint; two or more named in plan order, one hint.
 * @param {Array<{repo: string, number: number}>} unread
 * @param {(line: string) => void} say
 */
const sayUnread = (unread, say) => {
  if (unread.length === 0) return;
  if (unread.length === 1) {
    const [issue] = unread;
    say(`GitHub could not be read for ${shortForm(issue)}; its batch stays as it is. If the issue is gone: workkit batch remove ${issue.repo}#${issue.number}`);
    return;
  }
  const named = unread.map(shortForm).join(', ');
  say(`GitHub could not be read for ${unread.length} planned issues (${named}), so their batches stay as they are. If one is gone: workkit batch remove <owner/name>#<n>`);
};

/**
 * A catch-up's first half, no lock held: the plan read, judged by <refuse>, then
 * GitHub asked for its listed issues and <extra> together (askIssues).
 * @param {string} root
 * @param {Array<{repo: string, number: number}>} [extra] issues asked besides the listed ones (`add`'s)
 * @param {function(object): string[]} [refuse] `refuse(plan)`: the lines refusing the call
 *   before GitHub is asked, [] for none (`add`'s caps)
 * @returns {Promise<{seen: object[], unread: object[], extra: object[]}|{refused: string[]}>} the listed
 *   answers read and not read, and <extra>'s answers in order; or <refuse>'s lines, GitHub not asked
 * @throws {Error} a plan file that is not a plan, or is there but cannot be read
 */
const askAhead = async (root, extra = [], refuse = () => []) => {
  const plan = readPlan(root);
  const refused = refuse(plan);
  if (refused.length > 0) return { refused };
  const listed = plan.batches.flatMap((batch) => batch.issues);
  const answers = await askIssues([...listed, ...extra], root);
  const read = answers.slice(0, listed.length);
  return { seen: read.filter((answer) => !answer.error), unread: read.filter((answer) => answer.error), extra: answers.slice(listed.length) };
};

/**
 * One verb's call on an opted-in root's plan: the plan as read judged by <refuse>, a refusal said with
 * nothing asked or written; else GitHub asked with no lock held (askAhead), the unread issues said
 * (sayUnread), then the plan changed (changePlan), its lines said once the lock is dropped.
 * @param {string} root
 * @param {(line: string) => void} say
 * @param {{extra?: object[], refuse?: function(object): string[], change?: function(object, object[], object[]): object}} [call]
 *   `refuse(plan)` askAhead's; `change(plan, extra answers, listed answers read)`, answering as changePlan's does
 * @returns {Promise<number>} the exit code; a refusal or a lock not taken is 1, its lines said
 */
const planCall = async (root, say, { extra = [], refuse, change = () => ({ code: 0 }) } = {}) => {
  let ahead;
  try {
    ahead = await askAhead(root, extra, refuse);
  } catch (err) {
    say(unwritten(root, err));
    return 1;
  }
  if (ahead.refused) {
    for (const line of ahead.refused) say(line);
    return 1;
  }
  sayUnread(ahead.unread, say);
  const result = await changePlan(root, (fresh) => change(fresh, ahead.extra, ahead.seen), ahead.seen);
  if (unchanged(root, result, say)) return 1;
  for (const line of result.said) say(line);
  for (const line of result.out) writeOut(`${line}\n`);
  return result.code;
};

/**
 * The catch-up of <root>'s plan: the plan read and GitHub asked with no lock
 * held (askAhead), then the plan caught up and written with no other change (changePlan);
 * the unread issues (sayUnread), a failure and a lock not taken said through
 * <say>, never a throw.
 * @param {string} root
 * @param {(line: string) => void} say
 * @returns {Promise<void>}
 */
const catchUpPlan = async (root, say) => {
  const notUp = (err) => `the batch plan of ${root} could not be brought up to date: ${err.message}`;
  let ahead;
  try {
    ahead = await askAhead(root);
  } catch (err) {
    say(notUp(err));
    return;
  }
  const result = await changePlan(root, () => ({ code: 0 }), ahead.seen);
  if (result === null) say(lockBusy('no batch plan was brought up to date'));
  else if (result.failed) say(notUp(result.failed));
  else sayUnread(ahead.unread, say);
};

// The stages an open issue waits at before a batch holds it.
const OPEN_STAGES = ['status:inbox', 'status:specced'];

/**
 * The open-issues file's list of <root> (openIssuesPath), [] for no file.
 * @param {string} root
 * @returns {Array<{repo: string, number: number}>}
 * @throws {Error} a file that is not JSON
 */
const readOpenIssues = (root) => JSON.parse(readOrNull(openIssuesPath(root)) ?? '[]');

/**
 * The open-issues file of <root> brought up to date: the open issues of the repo gh
 * acts on from it at each OPEN_STAGES stage (stageList, the stages read at once), written whole when they changed;
 * a repo gh names none for is skipped, and a list gh could not answer is one line said
 * through <say>, the file left as it was.
 * @param {string} root
 * @param {(line: string) => void} say
 * @returns {Promise<void>}
 */
const catchUpOpenIssues = async (root, say) => {
  const repo = ghRepoSlug(root, process.env);
  if (!repo) return;
  const { run } = ioIn(process.env);
  const open = [];
  // Both lists at once, beside the plan's catch-up (feed.js), so all fit the prompt's wait on the feed.
  const lists = await Promise.all(OPEN_STAGES.map((stage) => stageList(run, stage, { repo, cwd: root, timeoutMs: GH_TIMEOUT_MS })));
  for (const [at, { text, why }] of lists.entries()) {
    const stage = OPEN_STAGES[at];
    const numbers = text === null ? null : issuesAt(text, stage);
    if (numbers === null) {
      say(`the open issues of ${root} were not read (${text === null ? why : GH_UNPARSED}); the next line's plan step keeps the last list`);
      return;
    }
    open.push(...numbers.map((number) => ({ repo, number })));
  }
  const file = openIssuesPath(root);
  const text = `${JSON.stringify(open, null, 2)}\n`;
  if (readOrNull(file) === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, text);
};

module.exports = {
  planLockPath, readPlan, changePlan, unchanged, refusedCall, issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag, shownBatch, notOptedIn,
  blankLine, verbRoot, planCall, catchUpPlan, readOpenIssues, catchUpOpenIssues,
};
