// workflow/batch/lib.js: what the `workkit batch` verbs, the hook's feed program and the work folders' writers share:
// the plan lock (withPlanLock); the one pipeline every plan edit runs through (changePlan: lock, read, heal, catch up,
// change, write, healed and stamped after each, the session's list saved, unlock), run with GitHub's answers for a verb's call
// (planCall) and a catch-up alone (catchUpPlan); a printed number blanked in the session's list (blankLine); a work
// folder's plan read; the issue, batch number (shownBatch) and naming flag arguments; GitHub's answers, read before the
// lock, again when the plan changed meanwhile (changeAsked). The folder a verb acts on is workflow/work/lib.js's (verbFolder).
// Usage: const { planLockPath, withPlanLock, lockBusy, sessionOf, claimCap, readList, readPlan, changePlan, unchanged, refusedCall,
//   issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag, shownBatch, blankLine, notOptedIn, NO_PLAN, planCall, catchUpPlan } = require('./lib');

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { readOrNull, readIfThere } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { takeLock, dropLock, writeMarker } = require('../lib/lock');
const { writeOut } = require('../lib/say');
const { nativePath } = require('../lib/platform');
const { ghRepoSlug } = require('../lib/repo');
const { slugFromGhRepo } = require('../slug');
const { home } = require('../lib/records');
const { notParticipating, settingsAt } = require('../lib/settings');
const { SLUG_RE, boundedRead } = require('../public/lib');
const { readIssues } = require('../../hooks/mods/gh.js');
const { batchListPath } = require('../../hooks/mods/markers.js');
const { batchCap } = require('../../hooks/mods/settings.js');
const { rootOfFolder } = require('../../hooks/mods/work.js');
const {
  placesAgentOk, planPath, planOf, planText, planCaughtUp, planHealed, planStamped, shortForm, listRead, listedAt, numberBlanked,
} = require('../../hooks/mods/batch.js');

/** The session id the verb runs under, or null outside a session. */
const sessionOf = () => process.env.CLAUDE_CODE_SESSION_ID || null;

/**
 * The cap a claim is placed under, `batch.maxSize` of a work folder's repo (batchCap).
 * @param {string} folder
 * @returns {{maxSize: number}}
 * @throws {Error} one that is not a whole number above 0, its key named
 */
const claimCap = (folder) => ({ maxSize: batchCap(settingsAt(rootOfFolder(folder)), 'maxSize') });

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
const lockBusy = (undone) => `the plan lock at ${nativePath(planLockPath(home()))} was not free; ${undone}`;

/**
 * The plan of a work folder, the empty plan only when it has no file.
 * @param {string} folder
 * @returns {{batches: object[]}}
 * @throws {Error} a file that is there but cannot be read (readIfThere), or is not a plan
 */
const readPlan = (folder) => planOf(readIfThere(planPath(folder)));

/**
 * The plan written whole (a temp file then a rename), only when its text changed; an empty
 * plan makes no file where there is none. changePlan is its one caller.
 * @param {string} folder
 * @param {{batches: object[]}} plan a healed plan (planHealed)
 */
const writePlan = (folder, plan) => {
  const file = planPath(folder);
  const text = planText(plan);
  const held = readIfThere(file);
  if (held === text || (held === null && plan.batches.length === 0)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, text);
};

/**
 * A session's list read as its batches (listRead).
 * @param {string|null} session
 * @param {string} folder the work folder of the plan a number is asked for
 * @returns {Array<{id: string, issues: object[]}|null>}
 */
const readList = (session, folder) => listRead(readOrNull(batchListPath(session, home())), folder);

/**
 * A session's list written through writeMarker, the one place a list is saved, always under the plan lock.
 * @param {string|null} session
 * @param {{folder: string, batches: Array<object|null>}} list listOf's, one with a number blanked, or one grown (listGrown)
 * @returns {string|null} null once saved, or what went wrong, the path in it
 */
const saveList = (session, list) => {
  const file = batchListPath(session, home());
  try {
    writeMarker(file, home(), planText(list));
    return null;
  } catch (err) {
    return `this session's batch list at ${nativePath(file)} could not be written (${err.message})`;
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
 * @param {string} folder
 * @param {string|null} session
 * @param {{n: number, id: string|null}} line the number and the id of the batch the line printed (lineNumber)
 * @param {(line: string) => void} say
 * @returns {Promise<number>} the exit code; 1, said, for a lock not taken or a list that could not be written
 */
const blankLine = async (folder, session, { n, id }, say) => {
  const answer = await withPlanLock(() => {
    const list = readList(session, folder);
    const batches = numberBlanked(list, n, id);
    return { failed: batches === list ? null : saveList(session, { folder, batches }) };
  });
  const failed = answer === null ? lockBusy('nothing was written') : answer.failed;
  if (failed) say(failed);
  return failed ? 1 : 0;
};

/**
 * The one way a plan is edited, every step under the plan lock (withPlanLock): the plan read, healed (planHealed),
 * caught up to <seen> (planCaughtUp), changed and written, healed and stamped (planStamped) after each, then the session's list saved.
 * @param {string} folder the plan's work folder
 * @param {function(object): {code: number, plan?: object, named?: object[], list?: function(object): object, lines?: function(object): {said?: string[], out?: string[]}}} change
 *   `change(fresh)` of the caught-up plan. With no `plan`, code 0 writes the fresh plan and any other code writes nothing;
 *   `named` the issues it puts in by name, stamped though the plan listed them; `list(landed)` the session's list to save (listOf), whose failure is code 1 and the one line; `lines(landed)` the lines for stderr and stdout
 * @param {{asked: string|null, seen: object[], ms: number}} [ahead] GitHub's answers read (`seen`), the plan's text (`asked`) and the time (`ms`) they were asked for, as askAhead gives them
 * @returns {Promise<{code: number, before: object, landed: object, said: string[], out: string[]}|{code: 1, failed: Error}|{overtaken: true}|null>}
 *   `landed` the plan as written, the fresh one on a refusal; `failed` a plan that did not read or write; `overtaken` a plan
 *   another writer changed since it was asked for, nothing written; null for a lock not taken
 */
const changePlan = (folder, change, { asked, seen, ms } = { asked: null, seen: [], ms: Date.now() }) => withPlanLock(() => {
  let before;
  let healed;
  try {
    before = readPlan(folder);
    if (asked !== null && planText(before) !== asked) return { overtaken: true };
    // Healed first, so an issue listed twice never starts the second batch that lists it.
    healed = planHealed(before, randomUUID);
  } catch (failed) {
    return { code: 1, failed };
  }
  let cap;
  try {
    // Read only with an `agent:ok` claim to place, so a bad cap stops no other catch-up.
    cap = placesAgentOk(healed, seen) ? claimCap(folder) : undefined;
  } catch (bad) {
    return {
      code: 1, before, landed: before, said: [bad.message], out: [],
    };
  }
  // Stamped with the time GitHub was asked, not the write's, so a claim made in between still counts.
  const fresh = planStamped(healed, planHealed(planCaughtUp(healed, seen, cap), randomUUID), ms);
  const {
    code, plan = code === 0 ? fresh : null, named, list = null, lines = () => ({}),
  } = change(fresh);
  const landed = plan === null ? fresh : planStamped(fresh, planHealed(plan, randomUUID), Date.now(), named);
  if (plan !== null) {
    try {
      writePlan(folder, landed);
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
 * Batch number n as a caller gives it: the batch this session's last `workkit batch show` printed under it, or one a
 * refused `add` numbered after those (listGrown), found in <plan> (listedAt). The one place a verb's batch number is read.
 * @param {string} folder the plan's work folder
 * @param {{batches: object[]}} plan
 * @param {number} n
 * @returns {{n: number, issues: object[]}|{refused: string}|{gone: string}} its place in <plan> and the
 *   issues the list showed in it; or the line of a number the list lacks, or of a batch <plan> lacks
 */
const shownBatch = (folder, plan, n) => {
  const list = readList(sessionOf(), folder);
  const at = listedAt(list, plan, n);
  return at.n ? { ...at, issues: list[n - 1].issues } : at;
};

// What a refused verb or feed call did not do, ending its line.
const NO_PLAN = 'there is no batch plan here';

/** The line for a repo root that has not opted in, the feed program's (notParticipating). */
const notOptedIn = (root) => notParticipating(root, NO_PLAN);

/** The line for a plan that did not read or write. */
const unwritten = (folder, err) => `the batch plan at ${nativePath(planPath(folder))} could not be read or written: ${err.message}`;

/**
 * Whether a changePlan answer is of an edit that never ran or never landed, its line said: a lock
 * not taken, or a plan that did not read or write.
 * @param {string} folder
 * @param {object|null} result changePlan's
 * @param {(line: string) => void} say
 * @returns {boolean}
 */
const unchanged = (folder, result, say) => {
  if (result === null) say(lockBusy('nothing was written'));
  else if (result.failed) say(unwritten(folder, result.failed));
  else return false;
  return true;
};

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
 * GitHub asked for its listed issues and <extra> together (askIssues), from the folder's repo root.
 * @param {string} folder
 * @param {Array<{repo: string, number: number}>} extra issues asked besides the listed ones (`add`'s)
 * @param {function(object): string[]} refuse `refuse(plan)`: the lines refusing the call
 *   before GitHub is asked, [] for none (`add`'s caps)
 * @returns {Promise<{asked: string, ms: number, seen: object[], unread: object[], extra: object[]}|{refused: string[]}>} the plan's
 *   text as read, the time just before GitHub was asked, the listed answers read and not read, and <extra>'s answers in order; or
 *   <refuse>'s lines, GitHub not asked
 * @throws {Error} a plan file that is not a plan, or is there but cannot be read
 */
const askAhead = async (folder, extra, refuse) => {
  const plan = readPlan(folder);
  const refused = refuse(plan);
  if (refused.length > 0) return { refused };
  const listed = plan.batches.flatMap((batch) => batch.issues);
  const ms = Date.now();
  const answers = await askIssues([...listed, ...extra], rootOfFolder(folder));
  const read = answers.slice(0, listed.length);
  return {
    asked: planText(plan), ms, seen: read.filter((answer) => !answer.error), unread: read.filter((answer) => answer.error), extra: answers.slice(listed.length),
  };
};

/**
 * The plan changed with GitHub's answers: GitHub asked with no lock held (askAhead), then the plan changed
 * (changePlan), both again while another writer changed the plan in between, so an answer older than that
 * change is never applied over it.
 * @param {string} folder
 * @param {{extra?: object[], refuse?: function(object): string[], change?: function(object, object[], object[]): object}} [call]
 *   `refuse(plan)` askAhead's; `change(plan, extra answers, listed answers read)`, answering as changePlan's does
 * @returns {Promise<{refused: string[]}|{unread: object[], result: object|null}>} <refuse>'s lines; or the
 *   listed issues not read and changePlan's answer, a plan askAhead could not read its `failed`
 */
const changeAsked = async (folder, { extra = [], refuse = () => [], change = () => ({ code: 0 }) } = {}) => {
  // No cap: a turn is taken again only after another writer's change landed, so some writer always goes on.
  for (;;) {
    let ahead;
    // Around the read alone, so a throw of <change> is never said as a plan that did not read.
    try {
      ahead = await askAhead(folder, extra, refuse);
    } catch (failed) {
      return { unread: [], result: { code: 1, failed } };
    }
    if (ahead.refused) return ahead;
    const result = await changePlan(folder, (fresh) => change(fresh, ahead.extra, ahead.seen), ahead);
    if (!result?.overtaken) return { unread: ahead.unread, result };
  }
};

/**
 * One verb's call on a work folder's plan: the plan as read judged by <refuse>, a refusal said with
 * nothing asked or written; else GitHub asked and the plan changed (changeAsked), the unread issues said
 * (sayUnread), then the change's lines, once the lock is dropped.
 * @param {string} folder the work folder (verbFolder in workflow/work/lib.js)
 * @param {(line: string) => void} say
 * @param {object} [call] changeAsked's
 * @returns {Promise<number>} the exit code; a refusal or a lock not taken is 1, its lines said
 */
const planCall = async (folder, say, call) => {
  const { refused, unread, result } = await changeAsked(folder, call);
  if (refused) {
    for (const line of refused) say(line);
    return 1;
  }
  sayUnread(unread, say);
  if (unchanged(folder, result, say)) return 1;
  for (const line of result.said) say(line);
  for (const line of result.out) writeOut(`${line}\n`);
  return result.code;
};

/**
 * The catch-up of <folder>'s plan: GitHub asked, then the plan caught up and written with no other change (changeAsked);
 * the unread issues (sayUnread), a bad cap, a failure and a lock not taken said through
 * <say>, never a throw.
 * @param {string} folder
 * @param {(line: string) => void} say
 * @returns {Promise<void>}
 */
const catchUpPlan = async (folder, say) => {
  const { unread, result } = await changeAsked(folder);
  if (result === null) say(lockBusy('no batch plan was brought up to date'));
  else if (result.failed) say(`the batch plan of ${nativePath(folder)} could not be brought up to date: ${result.failed.message}`);
  else {
    sayUnread(unread, say);
    for (const line of result.said) say(line);
  }
};

module.exports = {
  planLockPath, withPlanLock, lockBusy, sessionOf, claimCap, readList, readPlan, changePlan, unchanged, refusedCall, issuesOf, isBatchNumber, NAMING_FLAGS,
  namingFlag, shownBatch, notOptedIn, NO_PLAN, blankLine, planCall, catchUpPlan,
};
