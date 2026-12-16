/**
 * hooks/mods/workkit-guard.js: safety:workkit-guard keeps the top of a
 * participating repo's own `.workkit/` a closed list: an Edit or Write whose
 * first part under it is anything else is refused, so is one inside the
 * committed `.workkit/agents/` but a kit agent's `<name>.md`, and so is one of a work
 * folder's batch plan, which only the kit's own Node writes: `workkit batch` and the
 * program the workflow:batch hook runs; so is one of the flat `.workkit/state/session.md`
 * or `.workkit/state/batch.json`, one of a session.md the chat does not hold, and one of a workflow named
 * `.github/workflows/workkit-*`, which the kit's heal and seed write. It also holds the kit's
 * own log names, the one list `strayEntry` and safety:script-write's note after
 * a Bash call read (docs/hooks.md § safety:workkit-guard).
 */

import { kitAgentFile } from './addon.js';
import { PLAN_NAME, planPath } from './batch.js';
import { userDirOf } from './log.js';
import { sessionKey } from './markers.js';
import { nearestFolder } from './optin.js';
import {
  ADDONS_DIR, SESSION_NAME, STATE_DIR, logDirOf, rootSettings,
} from './settings.js';
import {
  NO_FOLDER, sessionFileOf, workFileOf, workFolder,
} from './work.js';
import { workFolderAt, workHolders } from './work-hook.js';

/** The entries the top of a repo's `.workkit/` holds, and nothing else. */
export const TOP_ENTRIES = ['settings.json', 'capture.md', ...[ADDONS_DIR, STATE_DIR].map((dir) => dir.split('/').at(-1)), 'logs'];

// The closed list as the refusal and the note say it, and where agent scratch and a set-aside folder go:
// the work folder the chat holds, since the top of state/ holds only work folders and ship.json.
const TOP_LIST = `${TOP_ENTRIES.slice(0, -1).join(', ')} and ${TOP_ENTRIES.at(-1)}`;
const WORK_HOME = `${STATE_DIR}/<work>`;
const SCRATCH_HOMES = `agent scratch goes in the work folder the chat holds, ${WORK_HOME}/ (a chat holding none takes one first), and a set-aside folder in ${WORK_HOME}/aside/<number>/, the issue number alone`;

// A path with its `.` and `..` parts resolved, as the tool will write it; a
// `..` above a relative path's start leaves it outside the repo, null.
function resolveDots(path) {
  const head = path.match(/^([A-Za-z]:)?\//)?.[0] ?? '';
  const kept = [];
  for (const part of path.slice(head.length).split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') kept.push(part);
    else if (kept.length > 0) kept.pop();
    else if (!head) return null;
  }
  return `${head}${kept.join('/')}`;
}

/**
 * The kit's own repo log names; a narrowed run's `test.log` also ends in its pid, and a saved run's name in its start and pid (isKitLog).
 * The first line is RUNS' logs (workflow/lib/run-paths.js), spelled here: a file the hooks module loads imports no workflow/ file.
 */
export const KIT_LOGS = [
  'suite.log', 'run.log', 'ci.log', 'ship.log',
  'proof-red.log', 'ship-items.log', 'ship-plan.log',
];

/** A saved test run's log name, ended by `.<start>-<pid>` (workflow/lib/saved-runs.js). */
export const SAVED_RUN = 'test-run.log';

// A saved run's id, `<start>-<pid>`, as savedRunId writes it.
const SAVED_ID = /^\d{8}T\d{9}Z-\d+$/;

/**
 * A test run's id, `<start>-<pid>`, the end of its saved log's name: its start in UTC as `20261204T101530123Z`, so names sort by it.
 * @param {Date} started
 * @param {number} pid the call's, the slot of a narrowed run
 * @returns {string}
 */
export const savedRunId = (started, pid) => `${started.toISOString().replace(/[-:.]/g, '')}-${pid}`;

/**
 * Whether a name is a saved run's: <prefix> then an id savedRunId writes. The
 * prefix is `test-run.log.` in a log folder, a repo's `<sha1>.` under the markers folder.
 * @param {string} name the entry's name
 * @param {string} [prefix]
 * @returns {boolean}
 */
export const isSavedRun = (name, prefix = `${SAVED_RUN}.`) => name.startsWith(prefix) && SAVED_ID.test(name.slice(prefix.length));

/**
 * Whether a name is one of the kit's own logs: a KIT_LOGS name, `test.log.<digits>`, or a saved run.
 * @param {string} name the entry's name
 * @returns {boolean}
 */
export const isKitLog = (name) => KIT_LOGS.includes(name) || /^test\.log\.\d+$/.test(name) || isSavedRun(name);

/**
 * Whether an entry at the top of `.workkit/` is outside the closed list and
 * not one of the kit's own logs: what the note after a Bash call names.
 * @param {string} name the entry's name
 * @returns {boolean}
 */
export const strayEntry = (name) => !TOP_ENTRIES.includes(name) && !isKitLog(name);

/**
 * Whether a repo root's `.workkit/` is the machine folder, which is never judged.
 * @param {string} root the repo root
 * @param {object} env the variables the module read
 * @returns {boolean}
 */
export const isMachineFolder = (root, env) => `${root}/.workkit` === userDirOf(env).replace(/\\/g, '/').replace(/\/+$/, '');

/**
 * The repo's own log folder's first part under `.workkit/` (logDirOf over its
 * merged settings), which the closed list allows too; null when the log
 * folder is not under `.workkit/` or `logs.dir` names no folder.
 * @param {string} root the repo root
 * @param {object} env the variables the module read
 * @param {{read: function, pluginRoot: string}} io a file's text, the kit root
 * @returns {Promise<string|null>}
 */
export async function logEntryOf(root, env, io) {
  const folder = logDirOf(await rootSettings(root, env, io));
  return 'dir' in folder && folder.dir.startsWith('.workkit/') ? folder.dir.split('/')[1] : null;
}

// Where a stray entry belongs: a log in its repo's logs/, the kit's own included, anything else in the
// work folder the chat holds, `held`; null while the chat holds none.
const homeFor = (root, name, held) => (isSavedRun(name) || /\.log(\.\d+)?$/.test(name) ? `${root}/.workkit/logs` : held);

/**
 * The note stray entries made or changed at the top of `.workkit/` during a
 * Bash call earn: each entry named with its home, never a block. The listing
 * cannot tell writers apart, so the words never blame the call.
 * @param {{root: string, name: string}[]} strays the entries, each with its repo root
 * @param {string|null} held the work folder the chat holds (workFolderAt), null for none
 * @returns {string}
 */
export function strayNote(strays, held) {
  const homes = strays.map(({ root, name }) => ({ root, name, home: homeFor(root, name, held) }));
  const moves = homes.map(({ root, name, home }) => `${root}/.workkit/${name} to ${home ? `${home}/${name}` : 'the work folder this chat takes first'}`).join(', ');
  const take = homes.some(({ home }) => home === null) ? `; ${NO_FOLDER}` : '';
  return `script-write: ${strays.map(({ root, name }) => `${root}/.workkit/${name}`).join(', ')} changed at the top of .workkit/ during this Bash call; the top holds ${TOP_LIST} only. If this call made it, move ${moves}${take}; ${SCRATCH_HOMES}.`;
}

// The refusal of a write to a batch plan, a work folder's `.workkit/state/<work>/batch.json`
// (planPath in batch.js), which only the kit's own Node writes (`workkit batch`, the
// workflow:batch hook's program); null for any other path. An agent's route is the verb.
function batchPlanVerdict(path) {
  if (workFileOf(path)?.name !== PLAN_NAME) return null;
  return { deny: `workkit-guard: BLOCKED writing ${path}: the batch plan is written by workkit batch alone; run it instead of editing the file.` };
}

// Where a flat file at the top of `state/` belongs, by its name, as its refusal says it, and its path in a work folder.
const FLAT_FILES = {
  [SESSION_NAME]: { home: `a piece of work's notes live in its own work folder, ${STATE_DIR}/<work>/${SESSION_NAME}`, pathIn: sessionFileOf },
  [PLAN_NAME]: { home: `a piece of work's batch plan lives in its own work folder, ${STATE_DIR}/<work>/${PLAN_NAME}, written by workkit batch alone`, pathIn: planPath },
};

/**
 * The refusal of a write to a flat `.workkit/state/session.md` or `.workkit/state/batch.json`, naming that file in the
 * work folder the chat holds, or, holding none, the no-folder line; the plan's refusal names its one writer, workkit
 * batch. Null for any other path.
 * @param {string|null} rel the path from the repo root, its dots resolved; null for one above the repo
 * @param {string} file the whole path, which the refusal names
 * @param {{env: object, session?: string|null, read: function}} facts the chain's file facts
 * @returns {Promise<{deny: string}|null>}
 */
async function flatFileVerdict(rel, file, facts) {
  const name = rel?.startsWith(`${STATE_DIR}/`) ? rel.slice(STATE_DIR.length + 1) : null;
  if (!Object.hasOwn(FLAT_FILES, name)) return null;
  const { home, pathIn } = FLAT_FILES[name];
  const held = (await workFolderAt(facts, facts.env, facts.session)).folder;
  const where = held ? `this chat's is ${pathIn(held)}` : `and ${NO_FOLDER}`;
  return { deny: `workkit-guard: BLOCKED writing ${file}: ${home}, ${where}.` };
}

/**
 * The refusal of a write to a work folder's `session.md` the chat does not hold: one held by another chat, naming
 * that chat, or by none. A chat with no session id is not judged. Null for any other path.
 * @param {string} root the repo root
 * @param {string} rel the path from the repo root, its dots resolved
 * @param {string} file the whole path, which the refusal names
 * @param {{env: object, session?: string|null, read: function, list: function, stat: function, now: function}} facts the chain's file facts
 * @returns {Promise<{deny: string}|null>}
 */
async function sessionFileVerdict(root, rel, file, facts) {
  const named = workFileOf(rel);
  if (named?.name !== SESSION_NAME || !facts.session) return null;
  const holder = (await workHolders(facts, userDirOf(facts.env))).get(workFolder(root, named.work)) ?? null;
  if (holder === sessionKey(facts.session)) return null;
  const why = holder === null
    ? `the work folder ${named.work} is held by no chat; take it on the owner's word (workkit work take ${named.work}) before writing its notes`
    : `the work folder ${named.work} is held by the chat ${holder}, not this one; a chat writes the session.md of the folder it holds alone`;
  return { deny: `workkit-guard: BLOCKED writing ${file}: ${why}.` };
}

// A workflow named workkit-*: the prefix is the ownership mark, so no list names them.
const KIT_WORKFLOW = /(^|\/)\.github\/workflows\/workkit-[^/]*$/;

// The refusal of a write to a workflow workkit owns, one in a `.github/workflows/`
// folder whose name starts `workkit-`, at any depth and with no git call; null for any other path.
function kitWorkflowVerdict(path) {
  const resolved = resolveDots(path);
  if (!resolved || !KIT_WORKFLOW.test(resolved)) return null;
  return {
    deny: `workkit-guard: BLOCKED writing ${resolved}: a workflow named workkit-* is workkit's, never an agent's edit, and workkit rewrites it; put the repo's own CI commands in hooks.beforeInstall or hooks.afterInstall, and its Windows runs in ci.windows, in .workkit/settings.json.`,
  };
}

/**
 * workkit-guard's verdict on the path an Edit or Write names, from its repo
 * root, judged with its `.` and `..` parts resolved: an entry at the top of
 * `.workkit/` outside its closed list is refused, and so is anything inside
 * `.workkit/agents/` that is no add-on (the batch plan is the guard's, before any git call).
 * @param {{rel: string|null, addon?: boolean, file: string}} facts the path from the repo root, null outside a repo;
 *   `addon`, whether it is `.workkit/agents/<name>.md` for an agent the kit ships; `file`, the whole
 *   path the tool names, which every refusal names
 * @returns {{deny: string}|null}
 */
export function workkitGuardVerdict({ rel, addon, file }) {
  const path = rel ? resolveDots(rel) : null;
  if (!path?.startsWith('.workkit/')) return null;
  if (path.startsWith(`${ADDONS_DIR}/`) && !addon) {
    return {
      deny: `workkit-guard: BLOCKED writing ${file}: ${ADDONS_DIR}/ holds the repo's add-ons alone, one <name>.md per kit agent, and it is committed; ${SCRATCH_HOMES}.`,
    };
  }
  const entry = path.split('/')[1];
  if (TOP_ENTRIES.includes(entry)) return null;
  return {
    deny: `workkit-guard: BLOCKED writing ${file}: the top of .workkit/ holds ${TOP_LIST} only. A log goes in .workkit/logs/; ${SCRATCH_HOMES}.`,
  };
}

// Whether a path from the repo root is `.workkit/agents/<name>.md` for an agent the kit ships.
async function isAddon(rel, { stat, pluginRoot }) {
  const path = resolveDots(rel);
  if (!path?.startsWith(`${ADDONS_DIR}/`)) return false;
  const kitFile = kitAgentFile(pluginRoot, path.slice(ADDONS_DIR.length + 1));
  return kitFile !== null && (await stat(kitFile)) !== null;
}

/**
 * The guard's run over the file facts, the path's `..` parts resolved: a batch
 * plan, then a workflow named workkit-*, is refused wherever it is, with no git
 * call (batchPlanVerdict, kitWorkflowVerdict); a path
 * with no `.workkit` part passes with no git call; else its path from its repo
 * root, asked of git in the nearest folder there (nearestFolder), so a linked spelling of the repo (`/tmp`, `/var` on a
 * Mac) still finds it. A path inside `.workkit/agents/` is an add-on when the kit ships its agent (kitAgentFile, asked
 * through `stat`). The machine folder passes, and so does the repo's own log folder (logEntryOf), read only for a path
 * the verdict refuses. A path it passes is judged last as a flat state file (flatFileVerdict), then a session.md.
 * @param {{file: string|null, env: object, run: function, stat: function, read: function, pluginRoot: string}} facts the chain's file facts
 * @returns {Promise<{deny: string}|null>}
 */
export async function workkitGuardGuard(facts) {
  const { env, run, stat } = facts;
  const file = facts.file ? resolveDots(facts.file) : null;
  const denied = file ? batchPlanVerdict(file) ?? kitWorkflowVerdict(file) : null;
  if (denied) return denied;
  if (!/(^|\/)\.workkit\//.test(file ?? '')) return null;
  const dir = await nearestFolder(file.slice(0, file.lastIndexOf('/')) || '/', async (path) => (await stat(path)) !== null);
  const asked = await run(['git', 'rev-parse', '--show-toplevel', '--show-prefix'], { cwd: dir });
  if (asked.exitCode !== 0) return null;
  const [root, prefix = ''] = asked.stdout.split('\n').map((line) => line.trim());
  if (!root || isMachineFolder(root, env)) return null;
  const rel = `${prefix}${file.slice(dir.length + (dir.endsWith('/') ? 0 : 1))}`;
  const verdict = workkitGuardVerdict({ rel, addon: await isAddon(rel, facts), file });
  if (verdict && rel.split('/')[1] === (await logEntryOf(root, env, facts))) return null;
  const resolved = resolveDots(rel);
  return verdict ?? (await flatFileVerdict(resolved, file, facts)) ?? sessionFileVerdict(root, resolved, file, facts);
}
