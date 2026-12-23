/**
 * hooks/mods/script-write.js: safety:script-write. The write hooks fire on the
 * Edit and Write tools alone, so after a Bash call this lists the files that
 * changed on disk during it (changedSince), less the generated ones
 * (generatedOf), and runs the five write checks an Edit gets on each. A failed
 * check is a notice naming the file and the check; the file stays as written
 * and nothing is refused (docs/hooks.md § safety:script-write).
 * The five checks over one file (writeChecks) live here, and the Edit and
 * Write handler runs the same ones.
 */

import { boardGuardGather, boardGuardRepo } from './board-guard.js';
import { CAPTURE_PATH, changedSince, workkitTopSince } from './changed.js';
import { changelogGuardVerdict, isChangelog, linterPath } from './changelog-guard.js';
import { generatedOf } from './generated.js';
import { triageGoing, triageMarkerAge } from './markers.js';
import { dirOf, repoPathOf } from './optin.js';
import { runText, started } from './runs.js';
import { homeReminder, sessionGuardVerdict } from './session-guard.js';
import { testBarContext } from './test-bar.js';
import { isCodePath, isTestPath, testReminderContext } from './test-reminder.js';
import { workFolderAt } from './work-hook.js';
import { isMachineFolder, logEntryOf, strayEntry, strayNote } from './workkit-guard.js';

/** The most files one call's check runs on; the notice counts the rest. */
export const CHECK_LIMIT = 50;

const HOOK = {
  boardGuard: 'docs:board-guard', changelogGuard: 'docs:changelog-guard', sessionGuard: 'docs:session-guard',
  testReminder: 'safety:test-reminder', testBar: 'safety:test-bar',
};
/** The five write checks, as settings and the hooks log name them, in the order they run. */
export const WRITE_CHECKS = Object.values(HOOK);

// Each check fails open on its own: the error goes to the debug log and the check says nothing.
async function caught(io, hook, work) {
  try {
    return await work();
  } catch (err) {
    io.debug?.(`${hook}: ${err?.message ?? err}`);
    return null;
  }
}

async function changelogCheck(io, env, file, text) {
  if (!isChangelog(file) || text === null) return null;
  const linter = linterPath(env, io.pluginRoot);
  if (!(await io.exists(linter))) return null;
  const lint = await io.run(['node', linter, file, '--added-only'], { cwd: dirOf(file) });
  // No node to run the linter, or a run past its timeout: the check stands aside, out loud.
  if (started(lint)) return changelogGuardVerdict(file, lint);
  io.log?.(`docs/changelog-guard: the linter did not start (${lint.stderr.trim()}); the write is not judged`);
  return null;
}

// A written file in the call's own repo as `{ root, rel }`, else null: the
// gate docs:session-guard's reminder, test-reminder and test-bar share.
async function repoRel(io, cwd, file) {
  if (!file || !(await io.exists(file))) return null;
  const dir = dirOf(file);
  const [root, fileRoot] = await Promise.all([io.top(cwd), io.top(dir)]);
  const rel = root && root === fileRoot ? await repoPathOf(dir, io.run, file.split('/').pop()) : null;
  return rel && { root, rel };
}

// Asked once per file per session, through the session store where the io has
// one. It reads no marks: vendor-guard denies a generated file's Edit or Write
// before it lands, and scriptWriteGuard drops one a Bash call changed.
async function testReminderCheck(io, where) {
  if (!where) return null;
  const { root, rel } = where;
  const seen = (await io.storeGet?.('test-reminder')) ?? [];
  if (!isCodePath(rel) || seen.includes(`${root}/${rel}`)) return null;
  const listing = await io.run(['git', '-c', 'core.quotePath=false', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root });
  const files = listing.exitCode === 0 ? listing.stdout.split('\0').filter(Boolean) : [];
  const tests = {};
  await Promise.all(files.filter(isTestPath).map(async (path) => {
    tests[path] = (await io.read(`${root}/${path}`)) ?? '';
  }));
  const context = testReminderContext({ root, rel, files, tests }, seen);
  if (context) await io.storeSet?.('test-reminder', [...seen, `${root}/${rel}`]);
  return context;
}

/**
 * The five write checks an Edit gets, in order, over one written file:
 * docs:board-guard, docs:changelog-guard, docs:session-guard, then
 * docs:session-guard's reminder (homeReminder) and the two nudges
 * safety:test-reminder and safety:test-bar. The first block wins and the
 * checks after it do not run.
 * @param {object} io the engine calls (`ioOf`, or a guard's facts), `storeGet`/`storeSet` the session's
 * @param {object} env the variables the module read
 * @param {{file: string|null, cwd: string}} call the file where it really is, and the call's folder
 * @returns {Promise<{fires: Array<[string, string]>, block: {hook: string, text: string}|null, contexts: {hook: string, text: string}[]}>}
 */
export async function writeChecks(io, env, { file, cwd }) {
  const fires = [];
  const text = file ? await io.read(file) : null;
  const blocking = [
    [HOOK.boardGuard, () => caught(io, HOOK.boardGuard, () => boardGuardGather(file, text, `${io.pluginRoot}/docs/project-state.md`, () => boardGuardRepo(file, dirOf(file), env, io)))],
    [HOOK.changelogGuard, () => caught(io, HOOK.changelogGuard, () => changelogCheck(io, env, file, text))],
    [HOOK.sessionGuard, () => sessionGuardVerdict(file, text)],
  ];
  for (const [hook, check] of blocking) {
    fires.push([hook, 'run']);
    const block = await check();
    if (block) return { fires, block: { hook, text: block }, contexts: [] };
  }
  // The reminder and the two nudges share one repo read; none blocks.
  const where = await caught(io, `${HOOK.sessionGuard}, ${HOOK.testReminder}, ${HOOK.testBar} (repo read)`, () => repoRel(io, cwd, file));
  fires.push([HOOK.testReminder, 'run'], [HOOK.testBar, 'run']);
  const said = [
    [HOOK.sessionGuard, await caught(io, HOOK.sessionGuard, () => homeReminder(file, where?.rel ?? null, env, io))],
    [HOOK.testReminder, await caught(io, HOOK.testReminder, () => testReminderCheck(io, where))],
    [HOOK.testBar, await caught(io, HOOK.testBar, async () => (where ? testBarContext({ ...where, text }) : null))],
  ];
  return { fires, block: null, contexts: said.filter(([, context]) => context).map(([hook, context]) => ({ hook, text: context })) };
}

/**
 * docs:session-guard's reminder alone, for the user's global AGENTS.md written
 * outside every opted-in repo; the other write checks stand down, so nothing
 * else judges that file.
 * @param {object} io the engine calls (`ioOf`)
 * @param {object} env the variables the module read
 * @param {string} file the file where it really is
 * @returns {Promise<{fires: Array<[string, string]>, block: null, contexts: {hook: string, text: string}[]}>}
 */
export async function globalAgentsCheck(io, env, file) {
  const text = await caught(io, HOOK.sessionGuard, () => homeReminder(file, null, env, io));
  return {
    fires: WRITE_CHECKS.map((hook) => [hook, hook === HOOK.sessionGuard ? 'run' : 'stood-down']),
    block: null,
    contexts: text ? [{ hook: HOOK.sessionGuard, text }] : [],
  };
}

// The notice lines one changed file earns: the capture file's owner line, then
// each check's. The listing cannot tell writers apart, so the words never blame the call.
async function linesFor(facts, root, rel) {
  const file = `${root}/${rel}`;
  const lines = [];
  if (rel === CAPTURE_PATH && !triageGoing(await triageMarkerAge(facts, root))) {
    lines.push(`script-write: ${file} changed during this Bash call, outside a triage run; it is the owner's capture surface, cleared only by the workkit:triage drain, and the agent never adds to it. If this call wrote it, tell the owner what changed there.`);
  }
  // The root the file was listed under is its call folder, so the two nudges judge it in its own repo.
  const { block, contexts } = await writeChecks(facts, facts.env, { file, cwd: root });
  if (block) {
    lines.push(`script-write: ${file} changed during this Bash call, and ${block.hook} flags it (the file stays as written; if this call wrote it, fix it with the Edit or Write tool; if another writer did, leave it): ${block.text}`);
  }
  // A check that never blocks asks for no fix.
  for (const { hook, text } of contexts) lines.push(`script-write: ${file} changed during this Bash call; ${hook} notes: ${text}`);
  return lines;
}

// The entries outside the closed list at the top of each root's own `.workkit/`
// changed since `since`, the kit's own logs (strayEntry) and the repo's own log
// folder (logEntryOf, read only when an entry is left) left out.
async function straysOf(facts, roots, since) {
  const found = await Promise.all(roots.filter((root) => !isMachineFolder(root, facts.env)).map(async (root) => {
    const names = (await workkitTopSince(facts, root, since)).filter(strayEntry);
    if (names.length === 0) return [];
    const logEntry = await logEntryOf(root, facts.env, facts);
    return names.filter((name) => name !== logEntry).map((name) => ({ root, name }));
  }));
  return found.flat();
}

// A root's changed files less the ones the generated check names, asked once
// for them all; a read of the marks that fails leaves the defaults alone to
// name them, with one debug line.
async function handWritten(facts, root, rels) {
  const { marked, unread } = await generatedOf(facts, root, rels);
  if (unread) {
    facts.debug?.(`safety:script-write: the generated marks in ${root} were not read (${runText(unread)}), so each file is checked as the kit's defaults alone say`);
  }
  const generated = new Set(marked.map(({ file }) => file));
  return rels.filter((rel) => !generated.has(rel));
}

/**
 * The guard's run over the facts of a Bash call that already ran: every file
 * the call changed since `since` in each of `roots`, less the generated ones
 * (generatedOf), at most CHECK_LIMIT, each run through the five write checks
 * in order (writeChecks), and one note for the stray entries changed at the
 * top of a root's `.workkit/` (strayNote), naming the work folder the chat holds.
 * @param {{since: number|null, roots: string[], cwd: string, session: string|null, run: function, read: function, list: function, stat: function, now: function, env: object, debug?: function}} facts
 *   the call's start time, the opted-in repo roots it began and ended in (runChain cuts them), the chain's session id, and the reads
 * @returns {Promise<{context: string}|null>}
 */
export async function scriptWriteGuard(facts) {
  const { since, roots } = facts;
  if (typeof since !== 'number' || roots.length === 0) return null;
  const lines = [];
  const changed = [];
  for (const root of roots) {
    let rels;
    try {
      rels = await changedSince(facts, root, since);
    } catch (err) {
      lines.push(`script-write: the files changed during this Bash call could not be listed (${err.message}), so none in that repo was checked.`);
      continue;
    }
    changed.push(...(await handWritten(facts, root, rels)).map((rel) => ({ root, rel })));
  }
  const strays = await straysOf(facts, roots, since);
  if (strays.length > 0) lines.push(strayNote(strays, (await workFolderAt(facts, facts.env, facts.session)).folder));
  for (const { root, rel } of changed.slice(0, CHECK_LIMIT)) lines.push(...(await linesFor(facts, root, rel)));
  if (changed.length > CHECK_LIMIT) {
    lines.push(`script-write: ${changed.length} files changed during this Bash call; ${changed.length - CHECK_LIMIT} were not checked, past the ${CHECK_LIMIT} a call is checked for.`);
  }
  return lines.length > 0 ? { context: lines.join('\n') } : null;
}
