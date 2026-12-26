/**
 * hooks/mods/guards.js: the guard chains the hooks module runs, each an
 * ordered list of `{ hook, run }`, `run(facts)` async answering null,
 * `{ deny }` or `{ context, say? }`, and the one runner every chain shares: the
 * gate, each guard in order, the first deny ending the chain, the notices and
 * their owner lines joined (docs/hooks.md § The hooks module), and the gh journal lines a Bash
 * call left. It gathers through the engine calls register.js hands it as
 * plain functions.
 */

import { backgroundGuardGuard } from './background-guard.js';
import { batchGuard } from './batch-hook.js';
import { captureGuardGuard } from './capture-guard.js';
import { changeTrackerGuard } from './change-tracker.js';
import { bashFacts, guardEnv } from './facts.js';
import { rootOptedIn } from './gate.js';
import { issueToolGuard } from './issue-tools.js';
import { userDirOf } from './log.js';
import { journalSizes, journalTail, journalsGrown } from './markers.js';
import { rootOf } from './optin.js';
import { publicMirrorGuard } from './public-mirror.js';
import { scriptWriteGuard } from './script-write.js';
import { snapshotGuard } from './snapshot.js';
import { inboxGuard } from './state-check.js';
import { vendorGuardGuard } from './vendor-guard.js';
import { workGuardGuard } from './work-guard.js';
import { workFolderAt } from './work-hook.js';
import { workkitGuardGuard } from './workkit-guard.js';

/** The Bash guards on `tool.call`. */
export const BASH_GUARDS = [
  { hook: 'safety:capture-guard', run: captureGuardGuard },
  { hook: 'safety:background-guard', run: backgroundGuardGuard },
];

/** The guards on `tool.call` for Edit and Write. */
export const FILE_GUARDS = [
  { hook: 'safety:vendor-guard', run: vendorGuardGuard },
  { hook: 'safety:capture-guard', run: captureGuardGuard },
  { hook: 'safety:workkit-guard', run: workkitGuardGuard },
  { hook: 'safety:work-guard', run: workGuardGuard },
];

/** The guards on `tool.call` for Read and Grep. */
export const READ_GUARDS = [
  { hook: 'safety:capture-guard', run: captureGuardGuard },
];

/** The guard on `tool.call` for the GitHub tools an agent has beside `gh` (ISSUE_TOOL in issue-tools.js). */
export const ISSUE_TOOL_GUARDS = [
  { hook: 'safety:spec-guard', run: issueToolGuard },
];

/** The hooks on `classic.PostToolUse` and `classic.PostToolUseFailure` for Bash; they never block. */
export const POST_BASH_GUARDS = [
  { hook: 'workflow:snapshot', run: snapshotGuard },
  { hook: 'workflow:public-mirror', run: publicMirrorGuard },
  { hook: 'safety:script-write', run: scriptWriteGuard },
  { hook: 'workflow:batch', run: batchGuard },
  { hook: 'docs:state-check', run: inboxGuard },
  { hook: 'docs:change-tracker', run: changeTrackerGuard },
];

/** The refusal a chain that failed before its answer leads with; the failure's kind follows. */
export const GUARDS_FAILED = 'workkit: the guards failed before they could judge this call, so it did not run: ';

/**
 * The opt-in gate for a folder: the repo holding it, climbed to the nearest
 * folder that exists for a path not made yet (rootOf), judged by
 * rootOptedIn. The file chains and every other handler gate through it.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {string|undefined} dir the folder; none is a no
 * @returns {Promise<boolean>}
 */
export async function folderOpted(io, dir) {
  if (!dir) return false;
  const root = await rootOf(dir, io.top, io.exists);
  return root !== null && (await rootOptedIn(root, io.read));
}

/**
 * The gh journal lines a Bash call left, from the journal folder alone: each
 * journal the call changed (journalsGrown) read from the offset it answers,
 * the lines oldest first by `ms`, ties in read order. A line is kept with no `cwd`, when its `cwd`'s repo opted in
 * (folderOpted), or when the session that ran it holds a work folder whose repo opted in (workFolderAt), each asked once.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {{journal: string, bytes: number}[]} marks the journals and lengths the call's record holds (markCall)
 * @param {function} size async, a journal's length in bytes
 * @returns {Promise<object[]>} journalLines entries
 */
export async function grownLines(io, env, marks, size) {
  const now = await journalSizes(io.list, size, userDirOf(env));
  const reads = await Promise.all(journalsGrown(marks, now).map(({ journal, bytes }) => journalTail(io, journal, bytes)));
  const lines = reads.flat().sort((a, b) => a.ms - b.ms);
  const asked = new Map();
  const once = (key, ask) => {
    if (!asked.has(key)) asked.set(key, ask());
    return asked.get(key);
  };
  const holds = async (session) => Boolean(session) && Boolean((await workFolderAt(io, env, session)).folder);
  const keep = await Promise.all(lines.map(async (line) => !line.cwd
    || (await once(`cwd:${line.cwd}`, () => folderOpted(io, line.cwd)))
    || once(`session:${line.session}`, () => holds(line.session))));
  return lines.filter((_, i) => keep[i]);
}

/**
 * A gh journal's length in bytes, measured and never read: the stat's size,
 * which the engine's stat always carries; an absent journal is 0.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {string} journal the journal's path
 * @returns {Promise<number>}
 */
export async function journalSize(io, journal) {
  return (await io.stat(journal))?.size ?? 0;
}

// The session store's name of a Bash call's record; storeKey adds the session's prefix.
const callKey = (toolUseId) => `call:${toolUseId}`;

/**
 * Before a Bash call runs: its one record in the session's store (callKey),
 * `{ ms, root, journals }`: the time taken first, every gh journal on the
 * machine and its length (journalSizes), then its folder's repo root, one git
 * call, null outside a repo. No file is written for it.
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `storeSet` one that rejects on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} id the call's tool_use_id; none stores nothing
 * @param {string} cwd the call's folder
 * @returns {Promise<void>} rejected when the record could not be stored
 */
export async function markCall(io, env, id, cwd) {
  if (!id) return;
  const ms = await io.now();
  const journals = await journalSizes(io.list, (journal) => journalSize(io, journal), userDirOf(env));
  const root = cwd ? await io.top(cwd) : null;
  await io.storeSet(callKey(id), { ms, root, journals });
}

/**
 * After it ran: the call's record read and dropped from the session's store,
 * and the opted-in lines of each journal the call changed, oldest first
 * (grownLines); no record, no lines, no start time and no root.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {string|undefined} id the call's tool_use_id
 * @returns {Promise<{lines: object[], since: number|null, began: string|null}>}
 */
export async function callSince(io, env, id) {
  if (!id) return { lines: [], since: null, began: null };
  const record = await io.storeGet(callKey(id));
  if (!record) return { lines: [], since: null, began: null };
  await io.storeDrop(callKey(id));
  const lines = await grownLines(io, env, record.journals, (journal) => journalSize(io, journal));
  return { lines, since: record.ms, began: record.root };
}

/**
 * The repo roots of a Bash call that already ran: the root it began in and
 * the root of the folder it ended in, each once; runChain keeps those that
 * opted in.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {string|null} began the root the call's record holds, null outside a repo
 * @param {string} ended the folder the call ended in, the event's `cwd`
 * @returns {Promise<string[]>}
 */
export async function callRoots(io, began, ended) {
  return [...new Set([began, ended ? await io.top(ended) : null].filter(Boolean))];
}

// The roots that opted in, each asked once: the after-call gate's one opt-in filter.
async function optedRoots(io, roots) {
  const opted = await Promise.all(roots.map((root) => rootOptedIn(root, io.read)));
  return roots.filter((_, i) => opted[i]);
}

/**
 * Runs one chain. Facts carrying `lines` are the Bash chain after a call: its
 * `roots` (callRoots) are cut to those that opted in, and it runs when any did
 * or when the call left a journal line (grownLines kept only opted-in ones).
 * Before a call a Bash chain is gated by its real folder's repo, a file
 * chain by `gateDir`'s (folderOpted); a guard outside it stands down. A throw ends the chain, for the handler to rethrow.
 * @param {object} io the engine calls register.js hands over (`ioOf`, its `write` from `ioLoud` after a call); only docs:change-tracker writes through it, its fingerprint
 * @param {object} env the variables the module read
 * @param {Array<{hook: string, run: function}>} guards the chain, in order
 * @param {object} facts `{ cwd, background, agent, namesCapture }` before a Bash call, `{ cwd, lines, since, roots, session }` after, or a file's
 * @returns {Promise<{fires: Array<[string, string]>, deny: string|null, notice: string|null, say: string|null, error: *}>} `say` each verdict's `say`, else its `context`
 */
export async function runChain(io, env, guards, facts) {
  const chain = { fires: [], deny: null, notice: null, say: null, error: null };
  if (guards.length === 0) return chain;
  const after = Array.isArray(facts.lines);
  const isBash = after || typeof facts.tool !== 'string';
  const roots = after ? await optedRoots(io, facts.roots ?? []) : [];
  const opted = after ? roots.length > 0 || facts.lines.length > 0 : await folderOpted(io, isBash ? facts.cwd : facts.gateDir);
  const gathered = isBash ? bashFacts(io, env, after ? { ...facts, roots } : facts) : {
    ...facts, env: guardEnv(io, env), read: io.read, run: io.run, top: io.top, stat: io.stat, list: io.list, now: io.now, pluginRoot: io.pluginRoot,
  };
  const notices = [];
  const says = [];
  for (const { hook, run } of guards) {
    if (!opted) {
      chain.fires.push([hook, 'stood-down']);
      continue;
    }
    let verdict;
    try {
      verdict = await run(gathered);
    } catch (error) {
      chain.fires.push([hook, 'crashed']);
      return { ...chain, error };
    }
    chain.fires.push([hook, 'run']);
    if (verdict?.deny) return { ...chain, deny: verdict.deny };
    if (verdict?.context) {
      notices.push(verdict.context);
      says.push(verdict.say ?? verdict.context);
    }
  }
  return { ...chain, notice: notices.length > 0 ? notices.join('\n') : null, say: says.length > 0 ? says.join('\n') : null };
}
