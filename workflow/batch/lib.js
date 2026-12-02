// workflow/batch/lib.js: what the `workkit batch` verbs and the hook's feed program share: the plan
// lock, held only for a re-read, the rules and the write; the plan a verb acts on (the session's
// batch home, else the folder's repo's, refused unless it opted in), its read and whole write, the
// issue and batch number arguments, GitHub's answers and open-issue lists read all at once before the
// lock, the roster walk, and the catch-up every verb, the feed program and `workkit ship cut` run. The
// rules are hooks/mods/batch.js's.
// Usage: const { planLockPath, withPlanLock, lockedRun, readPlan, writePlan, issuesOf, isBatchNumber, optedIn,
//   notOptedIn, unwritten, ROSTER_UNPARSED, verbRoot, planCall, askOpen, rosterRoots, catchUpPlans, catchUpRoster } = require('./lib');

const fs = require('fs');
const path = require('path');
const { readOrNull } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { takeLock, dropLock } = require('../lib/lock');
const { writeOut } = require('../lib/say');
const { repoRoot } = require('../lib/git');
const { repoSlug } = require('../lib/repo');
const { home } = require('../lib/records');
const { ghViewAsync, ghListAsync, SLUG_RE } = require('../public/lib');
const { batchHomePath } = require('../../hooks/mods/markers.js');
const { rosterFile } = require('../../hooks/mods/log.js');
const { settingsOptedIn } = require('../../hooks/mods/gate.js');
const { enabledRoots } = require('../../hooks/mods/optin.js');
const { parseJson, repoSettingsFile } = require('../../hooks/mods/settings.js');
const {
  planPath, planOf, planText, planCaughtUp, shortForm,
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
 * The plan written whole (a temp file then a rename), only when its text
 * changed; an empty plan makes no file where there is none.
 * @param {string} root
 * @param {{batches: object[]}} plan
 */
const writePlan = (root, plan) => {
  const file = planPath(root);
  const text = planText(plan);
  const held = readOrNull(file);
  if (held === text || (held === null && plan.batches.length === 0)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, text);
};

/**
 * An issue argument as `{ repo, number }`: `<n>` and `#<n>` are the repo of
 * <cwd>, `owner/name#<n>` that repo.
 * @param {string} arg
 * @param {string} cwd the verb's folder
 * @returns {{repo: string, number: number}}
 * @throws {Error} an argument of neither form, or `<n>` in a folder whose repo has no origin
 */
const issueOf = (arg, cwd) => {
  const [, repo, number] = /^(?:(.+)#|#)?([0-9]+)$/.exec(arg) ?? [];
  if (!number || (repo !== undefined && !SLUG_RE.test(repo))) throw new Error(`${arg} is not an issue: use <n>, #<n> or owner/name#<n>`);
  if (repo) return { repo, number: Number(number) };
  const here = repoSlug(cwd);
  if (!here) throw new Error(`${arg} names no repo, and this folder is in no repo with an origin: use owner/name#<n>`);
  return { repo: here, number: Number(number) };
};

/**
 * Every issue argument read (issueOf), or null after the first that does not
 * read, said through <say>.
 * @param {string[]} args
 * @param {(line: string) => void} say
 * @returns {Array<{repo: string, number: number}>|null}
 */
const issuesOf = (args, say) => {
  try {
    return args.map((arg) => issueOf(arg, process.cwd()));
  } catch (err) {
    say(err.message);
    return null;
  }
};

/**
 * Whether an argument is a batch number as `add --batch`, `move` and `go` read it:
 * digits alone; batchRefusal in hooks/mods/batch.js checks the range.
 * @param {string|undefined} arg
 * @returns {boolean}
 */
const isBatchNumber = (arg) => /^[0-9]+$/.test(arg ?? '');

/** Whether a repo root opted in, by its settings file (settingsOptedIn). */
const optedIn = (root) => settingsOptedIn(readOrNull(repoSettingsFile(root)));

/** The line for a repo root that has not opted in, the verbs' and the feed program's. */
const notOptedIn = (root) => `${root} is not a participating repo, so there is no batch plan here; \`workkit enable\` joins it`;

/** The line for a plan that did not read or write. */
const unwritten = (root, err) => `the batch plan at ${planPath(root)} could not be read or written: ${err.message}`;

/** The fact a roster that does not parse opens its line with; each caller adds its own consequence. */
const ROSTER_UNPARSED = 'the roster does not parse';

/**
 * The repo root whose plan a verb acts on (planRootOf), or null, said, outside
 * every repo or in a repo that has not opted in, where nothing is made or written.
 * @param {(line: string) => void} say
 * @returns {string|null}
 */
const verbRoot = (say) => {
  const root = planRootOf(process.cwd());
  if (root === null) {
    say(`${process.cwd()} is not inside a git repo, so there is no batch plan here`);
    return null;
  }
  if (optedIn(root)) return root;
  say(notOptedIn(root));
  return null;
};

/**
 * GitHub's answer for each issue, every read started at once (ghViewAsync,
 * bound to GH_TIMEOUT_MS): `{ ...issue, state, labels }`, or `{ ...issue, error }`
 * for a read that failed or timed out.
 * @param {Array<{repo: string, number: number}>} issues
 * @param {string} cwd the folder gh runs in
 * @returns {Promise<object[]>} in the issues' order
 */
const askIssues = (issues, cwd) => Promise.all(issues.map(async (issue) => {
  try {
    const { state, labels } = await ghViewAsync(issue.number, 'state,labels', issue.repo, cwd);
    return { ...issue, state, labels };
  } catch (err) {
    return { ...issue, error: err.message };
  }
}));

/**
 * Each repo's open issues, every list started at once (ghListAsync, bound to
 * GH_TIMEOUT_MS), no lock held: `{ repo, number, state, labels }` each, the
 * repos' order kept; or the first repo whose list failed, in the repos' order.
 * @param {string[]} slugs owner/name each
 * @param {string} cwd the folder gh runs in
 * @returns {Promise<Array<{repo: string, number: number, state: string, labels: object[]}>|{repo: string, error: string}>}
 */
const askOpen = async (slugs, cwd) => {
  const lists = await Promise.all(slugs.map((repo) => ghListAsync(repo, 'number,state,labels', cwd).then(
    (issues) => ({ repo, issues }),
    (err) => ({ repo, error: err.message }),
  )));
  const failed = lists.find((list) => list.error);
  if (failed) return failed;
  return lists.flatMap(({ repo, issues }) => issues.map(({ number, state, labels }) => ({
    repo, number: Number(number), state, labels,
  })));
};

/**
 * The line said for each issue the catch-up could not read, through <say>.
 * @param {Array<{repo: string, number: number}>} unread
 * @param {(line: string) => void} say
 */
const sayUnread = (unread, say) => {
  for (const issue of unread) say(`GitHub could not be read for ${shortForm(issue)}; its batch stays as it is. If the issue is gone: workkit batch remove ${issue.repo}#${issue.number}`);
};

/**
 * A catch-up's first half, no lock held: the plan read, then GitHub asked for
 * its listed issues and <extra> all at once (askIssues).
 * @param {string} root
 * @param {Array<{repo: string, number: number}>} [extra] issues asked besides the listed ones (`add`'s)
 * @returns {Promise<{seen: object[], unread: object[], extra: object[]}>} the listed answers read and
 *   not read, and <extra>'s answers in order
 * @throws {Error} a plan file that is not a plan
 */
const askAhead = async (root, extra = []) => {
  const listed = readPlan(root).batches.flatMap((batch) => batch.issues);
  const answers = await askIssues([...listed, ...extra], root);
  const read = answers.slice(0, listed.length);
  return { seen: read.filter((answer) => !answer.error), unread: read.filter((answer) => answer.error), extra: answers.slice(listed.length) };
};

/**
 * A catch-up's second half, the plan lock held: the plan read again, brought
 * up to the answers of <seen> (planCaughtUp), handed to <change>, and the plan
 * it answers written; with none, the caught-up one only for a code of 0, so a
 * refused call leaves the file as it was.
 * @param {string} root
 * @param {{seen: object[]}} ahead askAhead's answers read
 * @param {function(object): {code: number, plan?: object}} change pure
 * @returns {object} the change's answer, or `{ code: 1, failed }` for a plan that did not read or write
 */
const settle = (root, { seen }, change) => {
  let fresh;
  try {
    fresh = planCaughtUp(readPlan(root), seen);
  } catch (failed) {
    return { code: 1, failed };
  }
  const result = change(fresh);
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
 * One verb's call on an opted-in root's plan:
 * GitHub asked first with no lock held (askAhead), each unread issue said;
 * then under the plan lock the plan read again, caught up, changed and
 * written, a refusal writing nothing (settle); the change's lines said and printed once the lock is dropped.
 * @param {string} root
 * @param {(line: string) => void} say
 * @param {{extra?: object[], change?: function(object, object[], object[]): {code: number, plan?: object, said?: string[], out?: string[]}}} [call]
 *   `change(plan, extra answers, listed answers read)`, pure: the exit code, the plan to write, the lines for stderr and stdout
 * @returns {Promise<number>} the exit code; a lock not taken is 1, its line said
 */
const planCall = async (root, say, { extra = [], change = () => ({ code: 0 }) } = {}) => {
  let ahead;
  try {
    ahead = await askAhead(root, extra);
  } catch (err) {
    say(unwritten(root, err));
    return 1;
  }
  sayUnread(ahead.unread, say);
  const result = await withPlanLock(() => settle(root, ahead, (fresh) => change(fresh, ahead.extra, ahead.seen)));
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
 * The roster walk: each enabled roster repo (enabledRoots) that opted in, in
 * the roster's order; no roster file is none, and null is a roster that does not parse.
 * @returns {string[]|null}
 */
const rosterRoots = () => {
  const text = readOrNull(rosterFile(home()));
  const roster = parseJson(text);
  if (text !== null && roster === null) return null;
  return enabledRoots(roster).filter(optedIn);
};

/**
 * The catch-up of each root's plan: each plan read and GitHub asked, all with
 * no lock held (askAhead), then one hold of the plan lock for every re-read and
 * write (settle); each unread issue, each failure and a lock not taken one line
 * through <say>, never a throw.
 * @param {string[]} roots
 * @param {(line: string) => void} say
 * @returns {Promise<void>}
 */
const catchUpPlans = async (roots, say) => {
  const notUp = (root, err) => `the batch plan of ${root} could not be brought up to date: ${err.message}`;
  const ahead = (await Promise.all(roots.map((root) => askAhead(root).then((asked) => ({ root, ...asked }), (err) => {
    say(notUp(root, err));
    return null;
  })))).filter(Boolean);
  const settled = await withPlanLock(() => ahead.map((asked) => settle(asked.root, asked, () => ({ code: 0 }))));
  if (settled === null) {
    say(lockBusy('no batch plan was brought up to date'));
    return;
  }
  ahead.forEach(({ root, unread }, i) => {
    if (settled[i].failed) say(notUp(root, settled[i].failed));
    else sayUnread(unread, say);
  });
};

/**
 * The catch-up of every plan on the machine, each roster repo's (catchUpPlans);
 * a roster that does not parse is one line through <say>, and no plan is caught up.
 * @param {(line: string) => void} say
 * @returns {Promise<void>}
 */
const catchUpRoster = async (say) => {
  const roots = rosterRoots();
  if (roots === null) say(`${ROSTER_UNPARSED}, so no batch plan was brought up to date`);
  else await catchUpPlans(roots, say);
};

module.exports = {
  planLockPath, withPlanLock, lockedRun, readPlan, writePlan, issuesOf, isBatchNumber, optedIn, notOptedIn,
  unwritten, ROSTER_UNPARSED, verbRoot, planCall, askOpen, rosterRoots, catchUpPlans, catchUpRoster,
};
