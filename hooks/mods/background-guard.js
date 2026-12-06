/**
 * hooks/mods/background-guard.js: safety:background-guard keeps a subagent
 * from leaving a command running behind it: its background Bash call is
 * refused, a task recorded under it that still runs at its stop is marked left
 * behind there and the stop sent back once, and the manager's stop names a
 * marked task that still runs in a note. The record is one session store key per task,
 * `background:<task id>`, holding `{ agent, left }`, so two agents recording
 * at once never overwrite each other (docs/hooks.md § safety:background-guard).
 * It reads no command text.
 */

import { stopContinued } from './turn.js';

const KEY_PREFIX = 'background:';
const keyOf = (id) => `${KEY_PREFIX}${id}`;

// The live tasks of the event's list whose id is among `ids`, in the list's order.
const liveOf = (ids, live) => live.filter((task) => ids.includes(task.id));

/**
 * The verdict at a Bash call: refused when a subagent asks to run it in the
 * background; the main chat's own background call is left alone.
 * @param {{background: boolean, agent: string|null}} facts the call's `run_in_background`, and the caller's agent id, null on the main loop
 * @returns {{deny: string}|null}
 */
export function backgroundCallVerdict({ background, agent }) {
  if (!background || !agent) return null;
  return { deny: 'background-guard: BLOCKED this command: a subagent may not run a command in the background, since it can finish while the command still runs and nothing then waits for it.\nRun it in the foreground, with a timeout long enough for it to finish.' };
}

/**
 * The verdict at a subagent's stop over the tasks recorded under it: each
 * task still in the event's list is marked left behind at that stop, and the
 * stop is sent back once, one reason naming each, unless the hook already
 * continued it (`active`). A task gone from the list is dropped.
 * @param {{owned: string[], live: Array<{id: string, description: string}>, active: boolean}} facts
 *   the ids recorded under the agent, the event's `background_tasks`, its `stop_hook_active`
 * @returns {{block: string|null, left: string[], drop: string[]}}
 */
export function backgroundStopVerdict({ owned, live, active }) {
  const running = liveOf(owned, live);
  const drop = owned.filter((id) => !running.some((task) => task.id === id));
  const left = running.map((task) => task.id);
  if (running.length === 0 || active) return { block: null, left, drop };
  const named = running.map((task) => `- ${task.id}: ${task.description}`).join('\n');
  return {
    block: `background-guard: a command you started still runs in the background, and nothing waits for it once you finish. Wait for it to end, or stop it (TaskStop), then finish:\n${named}`,
    left,
    drop,
  };
}

/**
 * The verdict at the manager's stop over the tasks marked left behind: each
 * still in the event's list is named once, by its id and description, in one
 * note, and dropped then; one gone from the list is dropped. A stop the
 * hook already continued (`active`) adds no note.
 * @param {{left: string[], live: Array<{id: string, description: string}>, active: boolean}} facts
 *   the ids marked left behind, the event's `background_tasks`, its `stop_hook_active`
 * @returns {{note: string|null, drop: string[]}}
 */
export function backgroundLeftVerdict({ left, live, active }) {
  const running = liveOf(left, live);
  const ended = left.filter((id) => !running.some((task) => task.id === id));
  if (running.length === 0 || active) return { note: null, drop: ended };
  const named = running.map((task) => `${task.id} (${task.description})`).join('; ');
  return {
    note: `background-guard: a subagent stopped while a command it started still ran, and it still runs: ${named}. Stop it (TaskStop), or say why it runs.`,
    drop: left,
  };
}

/**
 * The guard's run over the Bash chain's facts (`background`, `agent`).
 * @param {object} facts the chain's facts (bashFacts in hooks/mods/facts.js)
 * @returns {Promise<{deny: string}|null>}
 */
export async function backgroundGuardGuard(facts) {
  return backgroundCallVerdict({ background: facts.background, agent: facts.agent });
}

// The session's record, a task's id to `{ agent, left }`, read key by key
// through the store's names; a key gone between the listing and its read is left out.
async function recordOf(io) {
  const ids = (await io.storeNames()).filter((name) => name.startsWith(KEY_PREFIX)).map((name) => name.slice(KEY_PREFIX.length));
  const held = await Promise.all(ids.map((id) => io.storeGet(keyOf(id))));
  return Object.fromEntries(ids.map((id, i) => [id, held[i]]).filter(([, task]) => task));
}

// Each `drop` task's key deleted, each `left` task's key rewritten marked left behind.
async function settle(io, record, { left = [], drop = [] }) {
  await Promise.all([
    ...drop.map((id) => io.storeDrop(keyOf(id))),
    ...left.map((id) => io.storeSet(keyOf(id), { ...record[id], left: true })),
  ]);
}

/**
 * After a subagent's Bash call: a background task its result carries (Claude
 * Code moved the command there, at its timeout) is recorded under the agent.
 * @param {object} io the engine calls register.js hands over (`ioOf`), its store the session's
 * @param {string} agent the caller's agent id
 * @param {string} id the result's `backgroundTaskId`
 * @returns {Promise<null>}
 */
export async function backgroundRecordGather(io, agent, id) {
  await io.storeSet(keyOf(id), { agent, left: false });
  return null;
}

/**
 * A subagent's stop (`classic.SubagentStop`): the verdict over the tasks
 * recorded under its `agent_id`, the record settled, the block answered.
 * @param {object} io the engine calls register.js hands over (`ioOf`), its store the session's
 * @param {object} e the SubagentStop event's input
 * @returns {Promise<{block: string}|null>}
 */
export async function backgroundStopGather(io, e) {
  const record = await recordOf(io);
  const owned = Object.keys(record).filter((id) => record[id].agent === e.agent_id);
  if (owned.length === 0) return null;
  const verdict = backgroundStopVerdict({ owned, live: e.background_tasks ?? [], active: stopContinued(e) });
  await settle(io, record, verdict);
  return verdict.block ? { block: verdict.block } : null;
}

/**
 * The manager's stop (`classic.Stop`): the verdict over the tasks marked left
 * behind, the record settled, the note answered.
 * @param {object} io the engine calls register.js hands over (`ioOf`), its store the session's
 * @param {object} e the Stop event's input
 * @returns {Promise<{note: string}|null>}
 */
export async function backgroundLeftGather(io, e) {
  const record = await recordOf(io);
  const left = Object.keys(record).filter((id) => record[id].left);
  if (left.length === 0) return null;
  const verdict = backgroundLeftVerdict({ left, live: e.background_tasks ?? [], active: stopContinued(e) });
  await settle(io, record, verdict);
  return verdict.note ? { note: verdict.note } : null;
}
