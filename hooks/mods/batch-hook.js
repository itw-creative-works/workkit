/**
 * hooks/mods/batch-hook.js: workflow:batch's gatherers around the plan's rules
 * (batch.js): the session's marker, kept at its start and each prompt and emptied
 * at its end; the prompt's line and the stop check; the journal feed and the start's
 * catch-up, which a prompt also runs once the last is past REFRESH_MS, handed to
 * the feed program (workflow/batch/feed.js). It writes no plan.
 */

import { contextLine, journalEvents, planOf, planPath, stopBlock } from './batch.js';
import { rootOptedIn } from './gate.js';
import { engineDirOf, userDirOf } from './log.js';
import { batchFreshPath, batchHomePath } from './markers.js';
import { placeLine, repoSlug, rosterOf } from './optin.js';
import { READER_LIMIT_MS } from './owner-reader.js';
import { LONG_RUN_MS } from './suite.js';
import { stopContinued } from './turn.js';

// A write of the session's marker or the refresh marker through `io.write`,
// which throws on a failure; the failure is one owner line, never quiet.
async function writeOrSay(io, path, text, what) {
  try {
    await io.write(path, text);
  } catch (err) {
    io.log(`workflow:batch: ${what} could not be written at ${path}: ${err?.message ?? err}`);
  }
}

// The plan at a repo root (planOf).
const readPlan = async (read, root) => planOf(await read(planPath(root)));

// The session's marker (batchHomePath) holds its plan's repo root and a
// newline; it is read first and written only when it holds anything else.
async function markHome(io, env, session, root) {
  const path = batchHomePath(session, userDirOf(env));
  if ((await io.read(path)) !== `${root}\n`) await writeOrSay(io, path, `${root}\n`, "the session's batch marker");
}

// The engine's feed program run once from the home root with one request and
// the caller's limit: its answer, each of its `notes` an owner line; or null
// after one owner line when it exits non-zero, cannot start, answers no JSON
// or passes the limit.
async function feed(io, env, request, timeoutMs) {
  const program = `${engineDirOf(env, io.pluginRoot)}/batch/feed.js`;
  const ran = await io.run(['node', program, JSON.stringify(request)], { cwd: request.home, timeoutMs });
  const said = String(ran.stderr ?? '').trim().split('\n').pop();
  if (ran.exitCode !== 0) {
    io.log(`workflow:batch: the plan was not updated (${said || `the feed program exited ${ran.exitCode}`})`);
    return null;
  }
  let answer;
  try {
    answer = JSON.parse(ran.stdout);
  } catch {
    io.log('workflow:batch: the plan was not updated (the feed program answered no JSON)');
    return null;
  }
  for (const note of answer?.notes ?? []) io.log(`workflow:batch: ${note}`);
  return answer;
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

// Whether the plan at a repo root reads and holds no batch; a plan that does
// not read is not empty, so the feed program runs and says why.
async function planEmpty(read, root) {
  try {
    return (await readPlan(read, root)).batches.length === 0;
  } catch {
    return false;
  }
}

/** The age of the refresh marker past which a prompt runs a refresh, in milliseconds: ten minutes. */
export const REFRESH_MS = 600000;

// The refresh marker of the plan at <root> (batchFreshPath) written with <ms>,
// the time the hook starts the feed program's `start`.
async function markFresh(io, env, root, ms) {
  await writeOrSay(io, await batchFreshPath(root, userDirOf(env)), String(ms), "the batch plan's refresh marker");
}

// Whether the refresh marker at <root> is absent, unreadable or more than REFRESH_MS older than <ms>.
async function stale(io, env, root, ms) {
  const text = await io.read(await batchFreshPath(root, userDirOf(env)));
  const held = text === null ? Number.NaN : Number(text);
  return !Number.isFinite(held) || ms - held > REFRESH_MS;
}

/**
 * The session's start: its marker holds the repo root (markHome), then, when
 * the plan holds a batch or does not read, the feed program's `start` brings
 * it up to date from GitHub, the refresh marker written first with the clock's
 * time; each of its notes is one owner line (feed).
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} session the event's session id; none runs nothing
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<null>}
 */
export async function batchStartGather(io, env, session, root) {
  if (!session) return null;
  await markHome(io, env, session, root);
  if (await planEmpty(io.read, root)) return null;
  await markFresh(io, env, root, await io.now());
  await feed(io, env, { op: 'start', home: root, session }, LONG_RUN_MS);
  return null;
}

/**
 * A prompt's context line (contextLine), or null for an empty plan, the
 * session's marker kept first (markHome). While the plan holds a batch, a complete
 * one included, a refresh marker absent, unreadable or past REFRESH_MS takes the prompt's
 * time and the feed's `start` is waited for up to READER_LIMIT_MS: the line is the plan after it.
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} session the event's session id
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<string|null>}
 */
export async function batchPromptGather(io, env, session, root) {
  if (session) await markHome(io, env, session, root);
  const line = contextLine(await readPlan(io.read, root));
  if (line === null) return null;
  const ms = await io.now();
  if (!(await stale(io, env, root, ms))) return line;
  await markFresh(io, env, root, ms);
  await feed(io, env, { op: 'start', home: root, session: session ?? null }, READER_LIMIT_MS);
  return contextLine(await readPlan(io.read, root));
}

/**
 * The manager's stop: the block for a final reply that does not hold the
 * plan's line (stopBlock), which it holds while the plan holds a batch; an empty
 * plan, an absent reply, or a stop already continued passes.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} e the Stop event's input
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<{block: string}|null>}
 */
export async function batchStopGather(io, e, root) {
  if (typeof e.last_assistant_message !== 'string') return null;
  const block = stopBlock(await readPlan(io.read, root), e.last_assistant_message, stopContinued(e));
  return block ? { block } : null;
}

// Each journal line placed as the sibling guards place one (placeLine), its
// folder the call's when it names none. The feed needs the repo alone: a line
// naming none takes its folder's origin, each folder asked once.
async function withRepos(facts, roster) {
  const asked = new Map();
  const slugOf = (dir) => {
    if (!asked.has(dir)) asked.set(dir, repoSlug(dir, facts.run));
    return asked.get(dir);
  };
  return Promise.all(facts.lines.map(async (line) => {
    const placed = await placeLine({ dir: line.cwd || facts.cwd, repo: line.repo }, { roster, slugOf });
    return placed.repo || !placed.dir ? line : { ...line, repo: await slugOf(placed.dir) };
  }));
}

/**
 * The journal feed, a guard on POST_BASH_GUARDS: the call's journal lines
 * turned into events (journalEvents), each under the session that ran its gh
 * call, and handed once to the feed program's `events` with the chain's
 * session and the home root; the program moves the plans (plansAfter) and, for
 * a park or a claim of a listed issue, catches up each plan listing its issue.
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
  await writeOrSay(io, batchHomePath(session, userDirOf(env)), '', "the session's batch marker");
  return null;
}
