/**
 * hooks/mods/work-guard.js: safety:work-guard holds a chat's first real work step until it holds a work folder: an
 * Edit or Write in an opted-in repo (workGuardGuard, on FILE_GUARDS), and a new issue or pull request, judged in the
 * gh shim's gate and by the kit's own creating programs (workCreateVerdict). Reads run free, a write in the repo's own
 * `.workkit/` is safety:workkit-guard's alone, and a call with no session id passes (docs/hooks.md § safety:work-guard).
 */

import { rootOptedIn } from './gate.js';
import { ownWorkkitPath, resolveDots } from './optin.js';
import { workFolderAt } from './work-hook.js';

// The refusal's head: the chat's first work step, <what> (`writing <file>`, `this issue create`), while it holds no work folder.
const refusalHead = (what) => `work-guard: BLOCKED ${what}: this chat holds no work folder.`;

// The fix the main loop is told: show, take a released folder that fits or start one, then say which.
const MANAGER_FIX = 'Run workkit work show; take a released folder whose Active line fits (workkit work take <work>), else start one (workkit work new <work>); then tell the owner in one line which folder this chat holds.';

// A subagent shares its manager's session, so its own take or new would race the other workers': it reports instead.
const AGENT_FIX = 'Stop and report to the manager that this chat holds no work folder; never run workkit work take or workkit work new yourself, since the manager takes or makes the one folder its agents work in.';

// The refusal of <what> when the session holds no work folder in any opted-in repo (workFolderAt), worded for the
// subagent <agent> when one made the call; null with no session.
async function heldOrRefused(facts, session, what, agent) {
  if (!session || (await workFolderAt(facts, facts.env, session)).folder) return null;
  return { deny: `${refusalHead(what)}\n${agent ? AGENT_FIX : MANAGER_FIX}` };
}

/**
 * The guard's run over the file facts: a write while the chat holds no work folder is refused, a subagent's told to
 * report to the manager; one with no file, one in its repo's own `.workkit/` (ownWorkkitPath, the dots resolved), and
 * one by a call with no session id pass. The chain has already stood it down outside an opted-in repo.
 * @param {{file: string|null, session: string|null, agent?: string|null, env: object, read: function, run: function, stat: function}} facts the chain's file facts,
 *   `agent` the calling subagent's id, null on the main loop
 * @returns {Promise<{deny: string}|null>}
 */
export async function workGuardGuard(facts) {
  const file = facts.file ? resolveDots(facts.file) : null;
  if (!file || (await ownWorkkitPath(file, facts))) return null;
  return heldOrRefused(facts, facts.session, `writing ${facts.file}`, facts.agent);
}

/**
 * The verdict on a new issue or pull request made from <cwd>: refused while the session holds no work folder, where
 * the cwd's repo opted in. The session is the facts' own, else the shell's CLAUDE_CODE_SESSION_ID, which the gh
 * shim's gate and the kit's programs run under; none passes, and so does a cwd in no repo or one that has not opted in.
 * @param {{cwd: string, session?: string|null, agent?: string|null, env: object, read: function, top: function}} facts the call's facts (bashFacts)
 * @param {string} [verb] `issue` or `pr`, which the refusal names
 * @returns {Promise<{deny: string}|null>}
 */
export async function workCreateVerdict(facts, verb = 'issue') {
  const root = await facts.top(facts.cwd);
  if (!root || !(await rootOptedIn(root, facts.read))) return null;
  return heldOrRefused(facts, facts.session || facts.env.CLAUDE_CODE_SESSION_ID || null, `this ${verb} create`, facts.agent);
}
