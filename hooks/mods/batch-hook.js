/**
 * hooks/mods/batch-hook.js: workflow:batch's gatherers around the plan's rules (batch.js), each on the plan
 * of the work folder the chat holds (workFolderAt in work-hook.js): the prompt's line and the stop check;
 * the journal feed, the number either line gives another batch than the session's list, and the
 * prompt's catch-up, run once the last is past REFRESH_MS, handed to the feed
 * program (workflow/batch/feed.js). It writes no plan and no list.
 */

import {
  contextLine, journalEvents, lineNumber, listBlanked, listRead, planOf, planPath, stopNote,
} from './batch.js';
import { rootOptedIn } from './gate.js';
import { userDirOf } from './log.js';
import { batchFreshPath, batchListPath, writeOrSay } from './markers.js';
import { ghRepoSlug, placeLine, rosterOf } from './optin.js';
import { BESIDE_RUN_MS } from './runs.js';
import { LONG_RUN_MS } from './suite.js';
import { stopContinued } from './turn.js';
import { rootOfFolder, workOf } from './work.js';
import { LINE_RUN_MS, runFeed, workFolderAt } from './work-hook.js';

// The plan of a work folder (planOf).
const readPlan = async (read, folder) => planOf(await read(planPath(folder)));

// What each op of the feed program updates, as a failed run's owner line names it.
const FED = { events: 'the plan', start: 'the plan', line: "the session's batch list" };

// The batch feed program run once from the repo root with one request, `folder` the work folder the
// chat holds, and the caller's limit (runFeed): its answer, each of its `notes` an owner line; or null.
async function feed(io, env, request, timeoutMs) {
  const answer = await runFeed(io, env, {
    hook: 'workflow:batch', script: 'batch/feed.js', request, cwd: rootOfFolder(request.folder), timeoutMs, undone: `${FED[request.op]} was not updated`,
  });
  for (const note of answer?.notes ?? []) io.log(`workflow:batch: ${note}`);
  return answer;
}

// The number the line of <plan> prints blanked in the session's list (batchListPath) when the list has
// another batch under it (listBlanked), by the feed program's `line` under the plan lock, waited for up
// to LINE_RUN_MS; a list that agrees, or none, runs nothing.
async function blankNumber(io, env, session, folder, plan) {
  if (!session) return;
  const list = listRead(await io.read(batchListPath(session, userDirOf(env))), folder);
  if (listBlanked(list, plan) === list) return;
  await feed(io, env, { op: 'line', folder, session, ...lineNumber(plan) }, LINE_RUN_MS);
}

/**
 * The repo root of the session's project root when it opted in, else null: the repo the lines of a chat
 * holding no work folder come from (workFolderAt in work-hook.js), for workflow:batch, workflow:work, workflow:next and docs:session.
 * @param {{top: function, sessionRoot: function, read: function}} io the engine calls (`ioOf`)
 * @returns {Promise<string|null>}
 */
export async function batchRoot(io) {
  const root = await io.top(await io.sessionRoot());
  return root && (await rootOptedIn(root, io.read)) ? root : null;
}

/**
 * The plan of a work folder (readPlan), or null for a plan that does not read: the feed program's `start` says why.
 * @param {(path: string) => Promise<string|null>} read a file's text or null
 * @param {string} folder the work folder
 * @returns {Promise<object|null>}
 */
export async function planOrNull(read, folder) {
  try {
    return await readPlan(read, folder);
  } catch {
    return null;
  }
}

/** The age of the refresh marker past which a prompt runs a refresh, in milliseconds: ten minutes. */
export const REFRESH_MS = 600000;

// The refresh marker of the plan in <folder> (batchFreshPath) written with <ms>,
// the time the hook starts the feed program's `start`.
async function markFresh(io, env, folder, ms) {
  await writeOrSay(io, 'workflow:batch', await batchFreshPath(folder, userDirOf(env)), String(ms), "the batch plan's refresh marker");
}

// Whether the refresh marker of <folder> is absent, unreadable or more than REFRESH_MS older than <ms>.
async function stale(io, env, folder, ms) {
  const text = await io.read(await batchFreshPath(folder, userDirOf(env)));
  const held = text === null ? Number.NaN : Number(text);
  return !Number.isFinite(held) || ms - held > REFRESH_MS;
}

/**
 * A prompt's context line (contextLine) for the plan of the work folder the chat holds as it stands, the
 * line's number blanked in the session's list where it names another batch (blankNumber). For a plan that is
 * not empty, a refresh marker absent, unreadable or past REFRESH_MS takes the prompt's time and starts the
 * feed's `start` beside the prompt, for the next one's line. An empty plan has nothing to catch up, so it
 * runs nothing. An empty plan, or one that does not read (planOrNull), is no line.
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} session the event's session id
 * @param {string} folder the work folder the chat holds (workPromptGather)
 * @returns {Promise<string|null>}
 */
export async function batchPromptGather(io, env, session, folder) {
  const plan = await planOrNull(io.read, folder);
  // A plan that does not read still runs `start`, whose note says why.
  const empty = plan !== null && plan.batches.length === 0;
  const ms = await io.now();
  if (!empty && await stale(io, env, folder, ms)) {
    await markFresh(io, env, folder, ms);
    // Never waited for, since it asks GitHub: it runs on beside the message, its notes said as they come.
    io.caught('workflow:batch', feed(io, env, { op: 'start', folder, session: session ?? null }, BESIDE_RUN_MS));
  }
  if (plan === null) return null;
  await blankNumber(io, env, session, folder, plan);
  return contextLine(plan, workOf(folder));
}

/**
 * The manager's stop: the line's number blanked in the session's list as at a prompt (blankNumber),
 * note or none, since workflow:next's line prints it too; then the note for a final reply that does
 * not hold the plan's line (stopNote), which it holds while the plan holds a batch; an empty
 * plan, an absent reply, or a stop already continued has none.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {object} e the Stop event's input
 * @param {string} folder the work folder the chat holds (workFolderAt)
 * @returns {Promise<{note: string}|null>}
 */
export async function batchStopGather(io, env, e, folder) {
  const plan = await readPlan(io.read, folder);
  await blankNumber(io, env, e.session_id, folder, plan);
  if (typeof e.last_assistant_message !== 'string') return null;
  const note = stopNote(plan, workOf(folder), e.last_assistant_message, stopContinued(e));
  return note ? { note } : null;
}

// Each journal line placed as the sibling guards place one (placeLine), its
// folder the call's when it names none. The feed needs the repo alone: a line
// naming none takes the repo gh acts on from its folder, each folder asked once.
async function withRepos(facts, roster) {
  const asked = new Map();
  const ghSlugOf = (dir) => {
    if (!asked.has(dir)) asked.set(dir, ghRepoSlug(dir, facts));
    return asked.get(dir);
  };
  return Promise.all(facts.allLines.map(async (line) => {
    const placed = await placeLine({ dir: line.cwd || facts.cwd, repo: line.repo }, { ...facts, roster });
    return placed.repo || !placed.dir ? line : { ...line, repo: await ghSlugOf(placed.dir) };
  }));
}

/**
 * The journal feed, a guard on POST_BASH_GUARDS: the call's journal lines, every
 * chat's (`facts.allLines`), turned into events (journalEvents), each under the session that ran its gh
 * call, and handed once to the feed program's `events` with the chain's
 * session and the work folder the chat holds (workFolderAt), whatever the cwd; the program moves that folder's plan
 * (planAfterEvents) and, for a park or a claim of a listed issue, catches it up. A chat holding no folder has no plan to move.
 * It never blocks, adds no context and writes no plan.
 * @param {object} facts the chain's facts after a Bash call (bashFacts in facts.js), `session` among them
 * @returns {Promise<null>}
 */
export async function batchGuard(facts) {
  const { env, read, session } = facts;
  if (facts.allLines.length === 0) return null;
  const { folder } = await workFolderAt(facts, env, session);
  if (!folder) return null;
  const events = journalEvents(await withRepos(facts, await rosterOf(env, read)));
  if (events.length === 0) return null;
  await feed(facts, env, {
    op: 'events', folder, session: session ?? null, events,
  }, LONG_RUN_MS);
  return null;
}
