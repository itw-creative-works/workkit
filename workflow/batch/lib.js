// workflow/batch/lib.js: what the `workkit batch` verbs and the hook's feed program share: the plan
// lock, held only for a re-read, the rules and the write; the plan a verb acts on (the session's
// batch home, else the folder's repo's, refused unless it opted in), its read and whole write (ids
// minted there), the issue and batch number arguments (a number read against the shown plan) and a
// naming flag's words, GitHub's answers read before the lock, one request per 100 issues, the catch-up every verb
// and the feed program run, each on its one plan, and the open-issues file's read and catch-up (hooks/mods/batch.js's rules).
// Usage: const { planLockPath, withPlanLock, lockedRun, readPlan, writePlan, issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag,
//   shownBatch, notOptedIn, unwritten, verbRoot, planCall, catchUpPlan, readOpenIssues, catchUpOpenIssues } = require('./lib');

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { readOrNull } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { takeLock, dropLock } = require('../lib/lock');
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
const { batchHomePath } = require('../../hooks/mods/markers.js');
const { issuesAt } = require('../../hooks/mods/proof.js');
const {
  planPath, planOf, planText, planCaughtUp, shortForm, batchRefusal, batchAfter, withIds, openIssuesPath,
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
 * Run <fn> holding the plan lock (takeLock), dropped on every way out.
 * @param {function(): *} fn its whole read, change and write; it may answer a promise
 * @returns {Promise<*>} fn's answer; null when the lock was not taken
 */
const withPlanLock = async (fn) => {
  const lock = planLockPath(home());
  if (!(await takeLock(lock))) return null;
  try {
    return await fn();
  } finally {
    dropLock(lock);
  }
};

/**
 * The line said when the plan lock was not taken, ending on what the caller left undone.
 * @param {string} undone `nothing was written` for one hold, `no batch plan was brought up to date` for a catch-up
 * @returns {string}
 */
const lockBusy = (undone) => `the plan lock at ${planLockPath(home())} was not free; ${undone}`;

/**
 * The feed program's body (batch/feed.js, its one caller) run under the plan lock (withPlanLock).
 * @param {(line: string) => void} say
 * @param {function(): number|Promise<number>} fn the body, answering its exit code
 * @returns {Promise<number>} fn's code; 1, the lock's line said, when the lock was not taken
 */
const lockedRun = async (say, fn) => {
  const code = await withPlanLock(fn);
  if (code !== null) return code;
  say(lockBusy('nothing was written'));
  return 1;
};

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
 * The plan of a repo root, the empty plan when it has no file.
 * @param {string} root
 * @returns {{batches: object[]}}
 * @throws {Error} a file that is not a plan
 */
const readPlan = (root) => planOf(readOrNull(planPath(root)));

/**
 * The plan written whole (a temp file then a rename), each batch with no id
 * given a uuid (withIds), only when its text changed; an empty plan makes no file where there is none.
 * @param {string} root
 * @param {{batches: object[]}} plan
 */
const writePlan = (root, plan) => {
  const file = planPath(root);
  const text = planText(withIds(plan, randomUUID));
  const held = readOrNull(file);
  if (held === text || (held === null && plan.batches.length === 0)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, text);
};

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
 * digits alone; batchRefusal in hooks/mods/batch.js checks the range.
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
 * Batch n as the owner was shown it, read against <before>, the plan before the
 * catch-up, then found in the caught-up <plan> (batchAfter): `{ n }` its number
 * there; `{ refused }` the line of a number <before> lacks (batchRefusal); `{ gone }`
 * the line of a batch the catch-up dropped, shipped or emptied.
 * @param {{batches: object[]}} before
 * @param {{batches: object[]}} plan
 * @param {number} n
 * @returns {{n: number}|{refused: string}|{gone: string}}
 */
const shownBatch = (before, plan, n) => {
  const refused = batchRefusal(before, n);
  if (refused) return { refused };
  const at = batchAfter(before, plan, n);
  return at === null ? { gone: `batch ${n} is no longer in the plan` } : { n: at };
};

// What a refused verb or feed call did not do, ending its line.
const NO_PLAN = 'there is no batch plan here';

/** The line for a repo root that has not opted in, the feed program's (notParticipating). */
const notOptedIn = (root) => notParticipating(root, NO_PLAN);

/** The line for a plan that did not read or write. */
const unwritten = (root, err) => `the batch plan at ${planPath(root)} could not be read or written: ${err.message}`;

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
 * @param {function(object): string[]} [refuse] `refuse(plan)`, pure: the lines refusing the call
 *   before GitHub is asked, [] for none (`add`'s caps)
 * @returns {Promise<{seen: object[], unread: object[], extra: object[]}|{refused: string[]}>} the listed
 *   answers read and not read, and <extra>'s answers in order; or <refuse>'s lines, GitHub not asked
 * @throws {Error} a plan file that is not a plan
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
 * A catch-up's second half, the plan lock held: the plan read again, brought
 * up to the answers of <seen> (planCaughtUp), handed to <change> beside the plan
 * as read, the one the last prompt showed, and the plan it answers written; with
 * none, the caught-up one only for a code of 0, so a refused call leaves the file as it was.
 * @param {string} root
 * @param {{seen: object[]}} ahead askAhead's answers read
 * @param {function(object, object): {code: number, plan?: object}} change `change(fresh, before)`, pure
 * @returns {object} the change's answer, or `{ code: 1, failed }` for a plan that did not read or write
 */
const settle = (root, { seen }, change) => {
  let before;
  let fresh;
  try {
    before = readPlan(root);
    fresh = planCaughtUp(before, seen);
  } catch (failed) {
    return { code: 1, failed };
  }
  const result = change(fresh, before);
  const written = result.plan ?? (result.code === 0 ? fresh : null);
  if (written === null) return result;
  try {
    writePlan(root, written);
  } catch (failed) {
    return { code: 1, failed };
  }
  return result;
};

/**
 * One verb's call on an opted-in root's plan: the plan as read judged by <refuse>, a refusal said with
 * nothing asked or written; else GitHub asked with no lock held (askAhead), the unread issues said
 * (sayUnread), then under the plan lock the plan read again, caught up, changed and written: the
 * change's plan, else the caught-up plan on exit 0, else none (settle); its lines said once the lock is dropped.
 * @param {string} root
 * @param {(line: string) => void} say
 * @param {{extra?: object[], refuse?: function(object): string[], change?: function(object, object[], object[], object): {code: number, plan?: object, said?: string[], out?: string[]}}} [call]
 *   `refuse(plan)` askAhead's; `change(plan, extra answers, listed answers read, the plan before the
 *   catch-up)`, pure: the exit code, the plan to write, the lines for stderr and stdout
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
  const result = await withPlanLock(() => settle(root, ahead, (fresh, before) => change(fresh, ahead.extra, ahead.seen, before)));
  if (result === null) {
    say(lockBusy('nothing was written'));
    return 1;
  }
  if (result.failed) say(unwritten(root, result.failed));
  for (const line of result.said ?? []) say(line);
  for (const line of result.out ?? []) writeOut(`${line}\n`);
  return result.code;
};

/**
 * The catch-up of <root>'s plan: the plan read and GitHub asked with no lock
 * held (askAhead), then the plan lock held for its re-read and write (settle);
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
  const settled = await withPlanLock(() => settle(root, ahead, () => ({ code: 0 })));
  if (settled === null) say(lockBusy('no batch plan was brought up to date'));
  else if (settled.failed) say(notUp(settled.failed));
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
  planLockPath, withPlanLock, lockedRun, readPlan, writePlan, issuesOf, isBatchNumber, NAMING_FLAGS, namingFlag, shownBatch, notOptedIn,
  unwritten, verbRoot, planCall, catchUpPlan, readOpenIssues, catchUpOpenIssues,
};
