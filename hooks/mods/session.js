/**
 * hooks/mods/session.js: docs:session's context at session start, after workflow:work's take: the
 * session.md of the work folder the chat holds with its closing lines, or, holding none, the repo's
 * work folders and the order to take or make one at the first work step; led by a line when the cloud brief has gone stale and
 * one per settings value the merge set aside (docs/hooks.md § docs:session).
 */

import { userDirOf } from './log.js';
import { MAX_CONTENT_LINES } from './session-guard.js';
import {
  BRIEF_WORKFLOW, homeSlugOf, isPlain, parseJson, rootFaults, rootSettings,
} from './settings.js';
import { chomp, contentLineCount } from './text.js';
import {
  NONE_OWNER_LINE, folderLine, holdsOwnerLine, sessionFileOf, workLabel,
} from './work.js';
import { workFoldersAt } from './work-hook.js';

// How old the newest brief may be, in whole UTC calendar days, before it is
// judged stopped: one day is the ordinary morning. FRESH_DAYS in
// tower/api/lib/history.js holds the same bar; change both together.
const FRESH_DAYS = 1;
const DAY_MS = 86400000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// The date at the front of a marker field (`lastBrief` is a day, `checkedAt`
// an ISO moment), or null for anything that is not one.
const markerDay = (brief, key) => {
  const value = brief[key];
  if (typeof value !== 'string') return null;
  const day = value.slice(0, 10);
  return DAY.test(day) ? day : null;
};

// Whole calendar days from a YYYY-MM-DD to `now`, both at UTC midnight; null
// for a date the arithmetic cannot place or one in the future.
const daysSince = (day, now) => {
  const today = new Date(now).toISOString().slice(0, 10);
  const days = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS);
  return Number.isFinite(days) && days >= 0 ? days : null;
};

/**
 * The stale-brief line, or null: every failure (no marker, a field that is
 * not a date, one in the future) is silence, since a guess is worse.
 * @param {object|null} brief the parsed brief-status.json, null when absent
 * @param {string|null|undefined} repoSlug the home repo (`site.repo`), when the settings name one
 * @param {number} now the time, in milliseconds
 * @returns {string|null}
 */
export function briefLine(brief, repoSlug, now) {
  if (!isPlain(brief)) return null;
  const last = markerDay(brief, 'lastBrief');
  const checked = markerDay(brief, 'checkedAt');
  if (!last || !checked) return null;
  const days = daysSince(last, now);
  if (days === null || days <= FRESH_DAYS) return null;
  const checkedDays = daysSince(checked, now);
  if (checkedDays === null) return null;
  // A marker is only as fresh as this machine's last morning: a laptop that
  // was off is not an expired token.
  const why = checkedDays > FRESH_DAYS
    ? `this machine last checked ${checked}, so the marker is that old too. Run the morning here before blaming the runner`
    : 'the runner likely needs a fresh token; fix: workkit setup --token';
  const line = `cloud brief: last posted ${last} (${days} days ago): ${why}`;
  return repoSlug ? `${line} · check: gh run list --repo ${repoSlug} --workflow ${BRIEF_WORKFLOW}` : line;
}

// The state block: the work folder's file, the light-bar note past the bar, then one closing
// line per reader under a rule, the owner's last.
const stateBlock = (state, path, lines, work) => {
  let block = `SESSION STATE: ${path} (this piece of work's task queue across compactions; keep it current):\n${chomp(state)}`;
  if (lines > MAX_CONTENT_LINES) {
    block += `\nNOTE: session.md is ${lines} content lines (bar ${MAX_CONTENT_LINES}). It is a queue, not a journal. Promote anything durable to its issue and prune the rest.`;
  }
  return `${block}\n\n---\nManager: open your first reply after a restart or compaction with this state in plain words.\nOwner: this chat holds the work folder ${work}. Say "continue" and it resumes the queue above.`;
};

/**
 * The block of a chat holding no work folder: the folder another chat took from it, the repo's work
 * folders, one bullet each (folderLine, none of them this chat's), and the order for the first edit or new issue:
 * show, take a released folder that fits or start one, and tell the owner which in one line.
 * @param {{folders: Array<{work: string, holder: string|null, active: string|null}>, takenBy: {work: string, holder: string}|null}} none
 * @returns {string}
 */
export function noFolderBlock({ folders, takenBy }) {
  const taken = takenBy ? [`The work folder ${takenBy.work} this chat held is held now by the chat ${takenBy.holder}.`] : [];
  const listed = folders.length > 0 ? ["The repo's work folders:", ...folders.map((entry) => `- ${folderLine(entry, null)}`)] : ['The repo has no work folder yet.'];
  return [
    'WORK FOLDER: this chat holds no work folder yet.', ...taken, ...listed,
    'Manager: at the first edit or new issue, run workkit work show, take a released folder whose Active line fits the work (workkit work take <work>), else start one (workkit work new <work>), then tell the owner in one line which folder this chat holds.',
  ].join('\n');
}

/**
 * The session-start context: the stale-brief line, a `settings:` line per fault, then the state block
 * of the work folder the chat holds, or, holding none, the no-folder block.
 * @param {object} facts `state` the session.md text (null for none), `path` its path and `work` its folder's label (workLabel, null
 *   holding no folder), `brief` the parsed brief-status.json (null when absent), `repoSlug` the home repo from the machine
 *   settings, `now` the time in milliseconds, `faults` the repo's settings faults (rootFaults), `none` noFolderBlock's facts
 * @returns {{context: string|null}}
 */
export function sessionContext({
  state, path, work, brief, repoSlug, now, faults = [], none = null,
}) {
  const alert = briefLine(brief, repoSlug, now);
  const said = faults.map(({ line }) => `settings: ${line}`).join('\n');
  const lines = typeof state === 'string' ? contentLineCount(state) : 0;
  const block = lines > 0 ? stateBlock(state, path, lines, work) : null;
  const context = [alert, said, block, none ? noFolderBlock(none) : null].filter(Boolean).join('\n\n') || null;
  return { context };
}

/**
 * The hook, after workflow:work's take: the facts gathered from the repo the chat's lines come from, the machine folder
 * and, holding none, that repo's work folders (workFoldersAt); the context returned, and the owner told which work
 * folder the chat holds, its repo named when not the cwd's (workLabel), or that it holds none.
 * @param {object} io the engine calls as plain functions: `top(cwd)` (the git toplevel, null outside a repo),
 *   `read(path)` (text, null when absent), `list(path)`, `now()`, `log(text)`, and `pluginRoot`, the kit whose defaults
 *   the machine settings merge over
 * @param {object} env the variables the module read, for the machine folder
 * @param {object} e the SessionStart input, for its `cwd` and `session_id`
 * @param {{folder: string|null, root: string|null}} held workFolderAt's answer handed batchRoot, `root` null for no context
 * @returns {Promise<string|null>} the context
 */
export async function sessionGather(io, env, e, { folder, root }) {
  if (!root) return null;
  const none = folder ? null : await workFoldersAt(io, env, e.session_id, root);
  const path = folder ? sessionFileOf(folder) : null;
  const machine = userDirOf(env);
  const [state, brief, settings, faults, now] = await Promise.all([
    path ? io.read(path) : null, io.read(`${machine}/brief-status.json`), rootSettings(null, env, io), rootFaults(root, env, io), io.now(),
  ]);
  const work = folder ? workLabel(folder, await io.top(e.cwd)) : null;
  const { context } = sessionContext({
    state, path, work, brief: parseJson(brief), repoSlug: homeSlugOf(settings), now, faults, none,
  });
  io.log(folder ? holdsOwnerLine(work) : NONE_OWNER_LINE);
  return context;
}
