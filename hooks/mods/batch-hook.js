/**
 * hooks/mods/batch-hook.js: workflow:batch's gatherers around the plan's rules
 * (batch.js): the session's marker, kept at its start and each prompt and emptied
 * at its end; the prompt's line and the stop check; the journal feed, the number
 * either line gives another batch than the session's list, and the
 * prompt's catch-up, run once the last is past REFRESH_MS, handed to the feed
 * program (workflow/batch/feed.js). It writes no plan and no list.
 */

import {
  contextLine, journalEvents, lineNumber, listBlanked, listRead, planOf, planPath, stopNote,
} from './batch.js';
import { rootOptedIn } from './gate.js';
import { engineDirOf, userDirOf } from './log.js';
import { batchFreshPath, batchHomePath, batchListPath, writeOrSay } from './markers.js';
import { ghRepoSlug, placeLine, rosterOf } from './optin.js';
import { READER_LIMIT_MS } from './owner-reader.js';
import { LONG_RUN_MS } from './suite.js';
import { lastErrLine } from './text.js';
import { stopContinued } from './turn.js';

// The session's marker or the refresh marker written (writeOrSay), a failure one owner line naming the hook.
const writeMarker = (io, path, text, what) => writeOrSay(io, 'workflow:batch', path, text, what);

// The plan at a repo root (planOf).
const readPlan = async (read, root) => planOf(await read(planPath(root)));

// The session's marker (batchHomePath) holds its plan's repo root and a
// newline; it is read first and written only when it holds anything else.
async function markHome(io, env, session, root) {
  const path = batchHomePath(session, userDirOf(env));
  if ((await io.read(path)) !== `${root}\n`) await writeMarker(io, path, `${root}\n`, "the session's batch marker");
}

// What each op of the feed program updates, as a failed run's owner line names it.
const FED = { events: 'the plan', start: 'the plan', line: "the session's batch list" };

// The engine's feed program run once from the home root with one request and
// the caller's limit: its answer, each of its `notes` an owner line; or null
// after one owner line when it exits non-zero, cannot start, answers no JSON
// or passes the limit.
async function feed(io, env, request, timeoutMs) {
  const program = `${engineDirOf(env, io.pluginRoot)}/batch/feed.js`;
  const ran = await io.run(['node', program, JSON.stringify(request)], { cwd: request.home, timeoutMs });
  if (ran.exitCode !== 0) {
    io.log(`workflow:batch: ${FED[request.op]} was not updated (${lastErrLine(ran.stderr, `the feed program exited ${ran.exitCode}`)})`);
    return null;
  }
  let answer;
  try {
    answer = JSON.parse(ran.stdout);
  } catch {
    io.log(`workflow:batch: ${FED[request.op]} was not updated (the feed program answered no JSON)`);
    return null;
  }
  for (const note of answer?.notes ?? []) io.log(`workflow:batch: ${note}`);
  return answer;
}

// The number the line of <plan> prints blanked in the session's list (batchListPath) when the list has
// another batch under it (listBlanked), by the feed program's `line` under the plan lock, waited for up
// to READER_LIMIT_MS; a list that agrees, or none, runs nothing.
async function blankNumber(io, env, session, root, plan) {
  if (!session) return;
  const list = listRead(await io.read(batchListPath(session, userDirOf(env))), root);
  if (listBlanked(list, plan) === list) return;
  await feed(io, env, { op: 'line', home: root, session, ...lineNumber(plan) }, READER_LIMIT_MS);
}

/**
 * The repo root of the session's project root when it opted in, else null:
 * the gate of every part.
 * @param {{top: function, sessionRoot: function, read: function}} io the engine calls (`ioOf`), or the chain's facts
 * @returns {Promise<string|null>}
 */
export async function batchRoot(io) {
  const root = await io.top(await io.sessionRoot());
  return root && (await rootOptedIn(root, io.read)) ? root : null;
}

// The plan at a repo root (readPlan), or null for a plan that does not read:
// the feed program's `start` says why.
async function planOrNull(read, root) {
  try {
    return await readPlan(read, root);
  } catch {
    return null;
  }
}

/** The age of the refresh marker past which a prompt runs a refresh, in milliseconds: ten minutes. */
export const REFRESH_MS = 600000;

// The refresh marker of the plan at <root> (batchFreshPath) written with <ms>,
// the time the hook starts the feed program's `start`.
async function markFresh(io, env, root, ms) {
  await writeMarker(io, await batchFreshPath(root, userDirOf(env)), String(ms), "the batch plan's refresh marker");
}

// Whether the refresh marker at <root> is absent, unreadable or more than REFRESH_MS older than <ms>.
async function stale(io, env, root, ms) {
  const text = await io.read(await batchFreshPath(root, userDirOf(env)));
  const held = text === null ? Number.NaN : Number(text);
  return !Number.isFinite(held) || ms - held > REFRESH_MS;
}

/**
 * The session's start: its marker holds the repo root (markHome), and nothing
 * else runs; the catch-up is the first prompt's (batchPromptGather).
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} session the event's session id; none writes nothing
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<null>}
 */
export async function batchStartGather(io, env, session, root) {
  if (session) await markHome(io, env, session, root);
  return null;
}

/**
 * A prompt's context line (contextLine), the session's marker kept first (markHome) and the line's
 * number blanked in the session's list where it names another batch (blankNumber). For a plan that is
 * not empty, a refresh marker absent, unreadable or past REFRESH_MS takes the prompt's time and the feed's
 * `start` is waited for up to READER_LIMIT_MS: the line is the plan read after it. An empty plan has nothing
 * to catch up, so it runs nothing. An empty plan, or one that does not read (planOrNull), is no line.
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} session the event's session id
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<string|null>}
 */
export async function batchPromptGather(io, env, session, root) {
  if (session) await markHome(io, env, session, root);
  let plan = await planOrNull(io.read, root);
  // A plan that does not read still runs `start`, whose note says why.
  const empty = plan !== null && plan.batches.length === 0;
  const ms = await io.now();
  if (!empty && await stale(io, env, root, ms)) {
    await markFresh(io, env, root, ms);
    await feed(io, env, { op: 'start', home: root, session: session ?? null }, READER_LIMIT_MS);
    plan = await planOrNull(io.read, root);
  }
  if (plan === null) return null;
  await blankNumber(io, env, session, root, plan);
  return contextLine(plan);
}

/**
 * The manager's stop: the line's number blanked in the session's list as at a prompt (blankNumber),
 * note or none, since workflow:next's line prints it too; then the note for a final reply that does
 * not hold the plan's line (stopNote), which it holds while the plan holds a batch; an empty
 * plan, an absent reply, or a stop already continued has none.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {object} e the Stop event's input
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<{note: string}|null>}
 */
export async function batchStopGather(io, env, e, root) {
  const plan = await readPlan(io.read, root);
  await blankNumber(io, env, e.session_id, root, plan);
  if (typeof e.last_assistant_message !== 'string') return null;
  const note = stopNote(plan, e.last_assistant_message, stopContinued(e));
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
  return Promise.all(facts.lines.map(async (line) => {
    const placed = await placeLine({ dir: line.cwd || facts.cwd, repo: line.repo }, { ...facts, roster });
    return placed.repo || !placed.dir ? line : { ...line, repo: await ghSlugOf(placed.dir) };
  }));
}

/**
 * The journal feed, a guard on POST_BASH_GUARDS: the call's journal lines
 * turned into events (journalEvents), each under the session that ran its gh
 * call, and handed once to the feed program's `events` with the chain's
 * session and the home root; the program moves the home plan (planAfterEvents) and,
 * for a park or a claim of a listed issue, catches it up.
 * It never blocks, adds no context and writes no plan.
 * @param {object} facts the chain's facts after a Bash call (bashFacts in facts.js), `session` among them
 * @returns {Promise<null>}
 */
export async function batchGuard(facts) {
  const { env, read, session } = facts;
  if (facts.lines.length === 0) return null;
  const home = await batchRoot(facts);
  if (!home) return null;
  const events = journalEvents(await withRepos(facts, await rosterOf(env, read)));
  if (events.length === 0) return null;
  await feed(facts, env, { op: 'events', home, session: session ?? null, events }, LONG_RUN_MS);
  return null;
}

/**
 * The session's end: its marker is ended, written empty; no program runs.
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} session the ending session's id; none writes nothing
 * @returns {Promise<null>}
 */
export async function batchEndGather(io, env, session) {
  if (!session) return null;
  await writeMarker(io, batchHomePath(session, userDirOf(env)), '', "the session's batch marker");
  return null;
}
