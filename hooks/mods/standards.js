/**
 * hooks/mods/standards.js: workflow:standards: workkit set up in the repo a
 * session works in, at a chat's first message and after a call, and in the plain folder a
 * chat started in at its first file; the second heal of a repo whose remote comes
 * later; and the first message's report: the setup pester above every gate, then a
 * broken install, the offer to an undecided repo, the fault of a settings file
 * that cannot be read, or what the daily heal, `workkit update --auto` and the
 * start of the machine's cleanup did (docs/hooks.md § workflow:standards).
 */

import { repoFlag, rootOptedIn } from './gate.js';
import { engineDirOf, homeOf, pad } from './log.js';
import { rootOf } from './optin.js';
import { runSaid, started } from './runs.js';
import { autoEnableOn, repoSettingsFile, rootSettings } from './settings.js';
import { LONG_RUN_MS } from './suite.js';
import { chomp, slashed } from './text.js';

const ANSI = /\x1b\[[0-9;]*m/g;

const localDay = (ms) => {
  const at = new Date(ms);
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
};

/**
 * The engine's report lines: colors stripped, only the lines opening with its
 * ✓ or ⚠ kept (a child tool's stderr never reads as an action), indent and
 * glyph dropped.
 * @param {string} text what the engine printed
 * @returns {string}
 */
function engineLines(text) {
  return String(text ?? '').replace(ANSI, '').split('\n')
    .filter((line) => /^\s*(✓|⚠) /.test(line))
    .map((line) => line.replace(/^ *(✓|·|›|⚠|✖|⏳) /, ''))
    .join('\n');
}

/**
 * The folder holding the day each repo's heal last ran clean, one file per repo:
 * WORKKIT_STANDARDS_CACHE, else <home>/.claude/logs/workflow-standards.
 * @param {object} env the variables the module read
 * @returns {string}
 */
export const healDayDir = (env) => env.WORKKIT_STANDARDS_CACHE || `${homeOf(env)}/.claude/logs/workflow-standards`;

const outputOf = (result) => `${result.stdout ?? ''}${result.stderr ?? ''}`;

// A cloud session gets its own form of setup, the one that asks nothing.
const setupLine = (state) => {
  const where = state.isInCache ? ' (the engine in the plugin cache)' : '';
  if (state.isCloud) {
    return `SETUP: workkit is not set up in this cloud session (${state.cliLink} is missing). The workkit command is absent until it is. Run \`node ${state.engine}/workkit.js setup --cloud\` yourself${where} before other work, and hand the user only what it prints for them to do.`;
  }
  return `SETUP: workkit is not set up on this machine (${state.cliLink} is missing). The daily brief, the home repo, and the workkit command are all absent until it is. Run \`node ${state.engine}/workkit.js setup\` yourself${where} before other work, and hand the user only what it prints for them to do.`;
};

// The heal's report: a failure is worth a session's attention even when it
// printed no line of its own, since that is the half-finished case.
const healReport = (root, heal, update, cleanup) => {
  let msg = '';
  if (heal) {
    const actions = engineLines(outputOf(heal));
    if (heal.exitCode !== 0) {
      const tail = chomp(outputOf(heal).replace(ANSI, '')).split('\n').slice(-3).join('\n');
      msg = `workflow standards did not finish in ${root} (exit ${heal.exitCode}). It will retry next session:\n${actions || tail}`;
    } else if (actions) {
      msg = `workflow standards healed ${root}:\n${actions}`;
    }
  }
  const cleaned = cleanup ? outputOf(cleanup).split('\n').filter((line) => line.startsWith('leftovers: ')) : [];
  const upkeep = [update ? engineLines(outputOf(update)) : '', ...cleaned].filter(Boolean).join('\n');
  if (!upkeep) return msg;
  return msg ? `${msg}\n\n${upkeep}` : `workkit upkeep:\n${upkeep}`;
};

/**
 * The first message's report, or null when there is nothing to say.
 * @param {object} state what the hook found before any heal ran: `isSetUp`,
 *   `cliLink` (the CLI link setup makes), `engine` (its physical path),
 *   `isInCache`, `isCloud` (CLAUDE_CODE_REMOTE is true), `root` (null outside a repo), `broken` (a broken install's
 *   line, for a repo that said yes) and `announced` (the engine's `--announce` text for a repo undecided or unreadable)
 * @param {object|null} healResult the heal's `{ exitCode, stdout, stderr }`, null when none ran today, so a result means an enabled repo
 * @param {object|null} updateResult `workkit update --auto`'s, null when none ran
 * @param {object|null} [cleanupResult] the start of the daily cleanup's, null when none ran
 * @returns {string|null}
 */
export function standardsContext(state, healResult, updateResult, cleanupResult = null) {
  const msg = state.broken || state.announced || healReport(state.root, healResult, updateResult, cleanupResult);
  const pester = state.isSetUp ? '' : setupLine(state);
  const ctx = [pester, msg].filter(Boolean).join('\n\n');
  return ctx || null;
}

// Marks a run of the engine as one no person asked for, so each of its first answers from GitHub is bounded.
const AUTO_HEAL = { WORKKIT_AUTO_HEAL: '1' };

// The engine's heal of a repo, or its start of a plain folder: which repos it sets up and where it writes to GitHub are
// the engine's to say (workflow/standards/own.js).
const healArgv = (io, env, at, isFolder) => ['node', `${engineDirOf(env, io.pluginRoot)}/standards.js`, ...(isFolder ? ['--start'] : []), at];
const healRun = (io, env, at, isFolder = false) => io.run(healArgv(io, env, at, isFolder), { env: { WORKKIT_QUIET: '1', ...AUTO_HEAL }, timeoutMs: LONG_RUN_MS });

// The repo's participation, which the engine owns: its answer is stdout's last line, `nogit` where it failed.
const stateOf = async (io, env, root) => {
  const answer = await io.run(['node', `${engineDirOf(env, io.pluginRoot)}/standards.js`, '--state', root]);
  return answer.exitCode === 0 ? answer.stdout.trimEnd().split('\n').pop() : 'nogit';
};

// The engine's line for a repo workkit is off in: the offer to an undecided one, or the fault of an unreadable settings file.
const announce = async (io, env, root) => (await io.run(['node', `${engineDirOf(env, io.pluginRoot)}/standards.js`, '--announce', root], { env: AUTO_HEAL })).stdout.trimEnd();

// The repos this chat was told of, or asked the engine about, over an unreadable settings file.
const told = new Set();

// The line on a repo whose settings file cannot be read, for Claude, and said to the owner too, since with workkit off
// nothing else would tell him. A start's step says it each time, a call once per repo (afterCallStandards).
async function sayUnreadable(io, env, root) {
  const line = await announce(io, env, root);
  if (line) io.log(`workflow:standards: ${line}`);
  return line;
}

const isSwitchOn = async (io, env) => autoEnableOn(await rootSettings(null, env, io));

// The answer a repo's, or a plain folder's, own settings file holds (repoFlag): `true` is opted in, `false` starts nothing.
const answerAt = async (io, at) => repoFlag(await io.read(repoSettingsFile(at)));

const markPath = async (io, env, root) => `${healDayDir(env)}/${await io.sha1(root)}`;

const hasOrigin = async (io, root) => (await io.run(['git', 'remote', 'get-url', 'origin'], { cwd: root })).exitCode === 0;

// What the day ends with in the mark of a repo healed with no origin, whose GitHub half waits for one.
const NO_REMOTE = ' no remote';

const markHealed = async (io, env, root, day) => io.write(await markPath(io, env, root), `${day}${(await hasOrigin(io, root)) ? '' : NO_REMOTE}`);

// Whether a chat's first message owes the heal, by the repo's mark: once a day, and again once a repo marked with no remote
// has an origin. That mark is emptied first, so a heal that fails is the next session's to retry.
async function healDue(io, env, root, today) {
  const mark = await markPath(io, env, root);
  const held = await io.read(mark);
  if (held?.endsWith(NO_REMOTE) && (await hasOrigin(io, root))) {
    await io.write(mark, '');
    return true;
  }
  return held !== today && held !== `${today}${NO_REMOTE}`;
}

// The repo roots and plain folders whose setup this module started; one that waits, by the engine's own exit 1, is let go.
const asked = new Set();

// Whether a heal ended with no answer of the engine's: it never started, was cut off, or crashed, so what it printed holds
// none of the engine's lines.
const isUnanswered = (heal) => heal.exitCode !== 0
  && (!started(heal) || heal.exitCode !== 1 || (outputOf(heal).trim() !== '' && engineLines(outputOf(heal)) === ''));

// The setup of a repo that is not opted in, or of a plain folder (`isFolder`), while autoEnable is on: its result, the repo's
// root, and whether the repo is opted in after it; null when none was started.
async function setUpRun(io, env, at, isFolder = false) {
  if (asked.has(at) || !(await isSwitchOn(io, env))) return null;
  // Asked again past the reads, so two calls ending in one repo at once start one heal.
  if (asked.has(at)) return null;
  asked.add(at);
  const heal = await healRun(io, env, at, isFolder);
  const root = isFolder ? await io.top(at) : at;
  const isIn = root !== null && (await rootOptedIn(root, io.read));
  if (isIn) io.log(`workflow:standards: ${isFolder ? `made ${root} a git repo and set workkit up in it` : `workkit set itself up in ${root}`}; its files go in your next commit`);
  // One his interrupt ended is no answer of the engine's: the next message asks again.
  else if (io.signal?.aborted) asked.delete(at);
  else if (isUnanswered(heal)) io.debug(`workflow:standards: no answer, so ${at} is not tried again in this session: ${runSaid({ argv: healArgv(io, env, at, isFolder), run: heal })}`);
  else if (heal.exitCode !== 0) asked.delete(at);
  return { heal, root, isIn };
}

// The second heal of an opted-in repo whose last one found no origin, once it has one. The mark is emptied
// first, so a call meanwhile starts nothing and a heal that fails is the next session's to retry.
async function remoteRun(io, env, root) {
  const mark = await markPath(io, env, root);
  if (!(await io.read(mark))?.endsWith(NO_REMOTE) || !(await isSwitchOn(io, env)) || !(await hasOrigin(io, root))) return null;
  await io.write(mark, '');
  return { heal: await healRun(io, env, root), root, isIn: true };
}

// What the system or Claude Code puts in a folder by itself, so none of it says a chat's work began there.
const NOT_WORK = new Set(['.DS_Store', 'desktop.ini', 'Thumbs.db', '.claude']);

// The names the folder a chat started in held at this module's last look there.
const seen = new Map();

// The folder the chat started in, wherever its shell now stands, links resolved; null when the engine cannot say.
async function chatFolder(io) {
  const folder = await io.sessionRoot();
  return folder ? slashed((await io.real(folder)) ?? folder) : null;
}

// Whether the folder holds a name it did not at the last look; a first look only keeps the names.
async function hasNewName(io, folder) {
  const names = new Set((await io.list(folder)).filter((name) => !NOT_WORK.has(name)));
  const held = seen.get(folder);
  seen.set(folder, names);
  return held !== undefined && [...names].some((name) => !held.has(name));
}

// The folder the chat started in, when it is in no repo and this call wrote there: `file`, an Edit's or a Write's, below it,
// or, for a Bash call, a new name in it. Whether it may become a repo is the engine's to say (initFolder).
async function writtenFolder(io, env, file) {
  const folder = (await isSwitchOn(io, env)) ? await chatFolder(io) : null;
  if (folder === null || asked.has(folder)) return null;
  const isWritten = file ? slashed((await io.real(file)) ?? file).startsWith(`${folder}/`) : await hasNewName(io, folder);
  return isWritten && (await io.top(folder)) === null ? folder : null;
}

// A setup's answer, null for a failure, which goes to the debug log: it never stops a message or a call.
const orDebug = (io, work) => work.catch((err) => {
  io.debug(`workflow:standards: ${err?.message ?? err}`);
  return null;
});

/**
 * Workkit set up by the heal in a repo that has not answered, once per repo and
 * session, the owner's line said through `io.log`.
 * @param {object} io standardsGather's, with `log(text)`
 * @param {object} env the variables the module read
 * @param {string|null} root the repo root, null outside a repo
 * @returns {Promise<object|null>} the heal's result when the repo is opted in after it; null for no root, a repo
 *   that answered yes or no, one asked already, `autoEnable` off, and a repo the heal left out
 */
export async function autoSetup(io, env, root) {
  if (!root || ['true', 'false'].includes(await answerAt(io, root))) return null;
  const ran = await setUpRun(io, env, root);
  return ran?.isIn ? ran.heal : null;
}

/**
 * The setup at a chat's first message, before any other hook reads the repo, so that
 * message already runs as in an opted-in one; in no repo, the look a later Bash
 * call's new names are told by. A failure goes to the debug log.
 * @param {object} io autoSetup's, with `debug(text)`, `sessionRoot()`, `list(path)` and the event's `signal`, which his interrupt aborts
 * @param {object} env the variables the module read
 * @param {string|undefined} cwd the folder the session starts in
 * @returns {Promise<{opted: boolean, setUp: object|null}>} whether its repo is opted in now, and autoSetup's result
 */
export async function startSetup(io, env, cwd) {
  const root = cwd ? await rootOf(cwd, io.top, io.exists) : null;
  if (root === null) await orDebug(io, writtenFolder(io, env));
  const setUp = await orDebug(io, autoSetup(io, env, root));
  return { opted: root !== null && (await rootOptedIn(root, io.read)), setUp };
}

/**
 * The hook after a call: the setup of the repo it worked in, the second heal of
 * one whose origin has come since its last, the line on one whose settings file
 * cannot be read, once per repo and chat, or, in no repo, the start of the plain
 * folder it wrote in (docs/hooks.md § workflow:standards). A failure goes to the debug log.
 * @param {object} io startSetup's
 * @param {object} env the variables the module read
 * @param {string|null|undefined} root the repo root, none outside a repo
 * @param {function(Array<[string, string]>): *} [logFires] the hooks log's writer, called once the engine ran
 * @param {string|null} [file] the file an Edit or a Write wrote, none for a Bash call
 * @returns {Promise<string|null>} the heal's report or that line, null when there is nothing to say
 */
export async function afterCallStandards(io, env, root, logFires = () => {}, file = null) {
  const look = async () => {
    const folder = root ? null : await writtenFolder(io, env, file);
    if (!root && folder === null) return null;
    const answer = await answerAt(io, folder ?? root);
    if (answer === 'false') return null;
    // No file reads as unreadable too (answerAt): only one that is there has a fault to say.
    if (folder === null && answer === 'unreadable' && (await io.exists(repoSettingsFile(root)))) {
      if (told.has(root)) return null;
      told.add(root);
      // The engine answers another state for the home clone, and for a file read while it was being written.
      const line = (await stateOf(io, env, root)) === 'unreadable' ? await sayUnreadable(io, env, root) : '';
      await logFires([['workflow:standards', 'run']]);
      return line || null;
    }
    const isOpted = folder === null && answer === 'true';
    const ran = isOpted ? await remoteRun(io, env, root) : await setUpRun(io, env, folder ?? root, folder !== null);
    if (!ran) return null;
    await logFires([['workflow:standards', 'run']]);
    if (!ran.isIn) return null;
    if (ran.heal.exitCode === 0) await markHealed(io, env, ran.root, localDay(await io.now()));
    const report = healReport(ran.root, ran.heal, null, null);
    return (report && folder !== null ? `${ran.root} is a git repo now, made at its first file.\n${report}` : report) || null;
  };
  return orDebug(io, look());
}

/**
 * The hook: the setup state, the participation the engine reports, then the day's heal, upkeep and start of the machine's
 * cleanup, once per repo per day: only a clean heal, with no failed cloud update, writes the day's mark.
 * @param {object} io the engine calls (`ioOf`) as plain functions, `real(path)` null for a path that is not there; and
 *   startSetup's `signal`, if any
 * @param {object} env the variables the module read
 * @param {object} e the start's event (waitingStart in start.js), for its `cwd`
 * @param {object|null} setUp autoSetup's result at this start, which stands for the day's heal; null for none
 * @param {(name: string, run: () => Promise<*>) => Promise<*>|null} step runs the heal, the upkeep and the cleanup as steps
 *   of their own, so his interrupt drops only the one it cut off (runStep in start.js)
 * @returns {Promise<string|null>} the report
 */
export async function standardsGather(io, env, e, setUp, step) {
  const engine = engineDirOf(env, io.pluginRoot);
  const cliLink = `${homeOf(env)}/.local/bin/workkit`;
  const isSetUp = await io.exists(cliLink);
  const state = {
    isSetUp, cliLink, engine, isInCache: false, isCloud: env.CLAUDE_CODE_REMOTE === 'true', root: null, broken: null, announced: '',
  };
  const standards = `${engine}/standards.js`;
  if (!isSetUp) {
    state.engine = (await io.real(engine)) ?? engine;
    // The engine owns the plugin cache rule too: only a clean run answering yes is the cache.
    const cached = await io.run(['node', standards, '--in-cache']);
    state.isInCache = cached.exitCode === 0 && cached.stdout.trimEnd().split('\n').pop() === 'yes';
  }
  state.root = await io.top(e.cwd);
  const { root } = state;
  if (!root) return standardsContext(state, null, null);
  const manifest = `${engine}/labels.json`;
  // A broken install speaks once, only for a repo that said yes.
  let broken = null;
  if (!(await io.exists(standards))) broken = `workflow engine not found at ${standards}. Reinstall the workkit plugin.`;
  else if ((await io.read(manifest)) === null) broken = `workflow manifest missing or unreadable at ${manifest}. Reinstall the workkit plugin.`;
  if (broken) {
    state.broken = (await rootOptedIn(root, io.read)) ? broken : null;
    return standardsContext(state, null, null);
  }
  const today = localDay(await io.now());
  if (!setUp) {
    const participation = await stateOf(io, env, root);
    if (participation === 'undecided') state.announced = await announce(io, env, root);
    if (participation === 'unreadable') {
      told.add(root);
      state.announced = await sayUnreadable(io, env, root);
    }
    if (participation !== 'enabled') return standardsContext(state, null, null);
  }
  // Whether the heal is due is asked in its own step, so one that ended before his interrupt still has its report to
  // give at the next message, the day's mark written meanwhile or not.
  const heal = setUp ?? (await step('heal', async () => ((await healDue(io, env, root, today)) ? healRun(io, env, root) : null)));
  if (heal === null) return standardsContext(state, null, null);
  const cli = `${engine}/workkit.js`;
  const update = await step('upkeep', async () => ((await io.exists(cli)) ? io.run(['node', cli, 'update', '--auto'], { timeoutMs: LONG_RUN_MS }) : null));
  // The machine's daily cleanup, started in the background and never waited for.
  const leftovers = `${engine}/lib/leftovers.js`;
  const cleanup = await step('cleanup', async () => ((await io.exists(leftovers)) ? io.run(['node', leftovers, 'start']) : null));
  // Only a clean heal caches the day, so a partial one retries next session, and what his interrupt cut off runs at the
  // next message; in the cloud a failed update retries too, as the exit 1 that left git's identity unset is.
  const cloudUpdateFailed = state.isCloud && update !== null && update.exitCode !== 0;
  if (heal.exitCode === 0 && !cloudUpdateFailed && !io.signal?.aborted) await markHealed(io, env, root, today);
  return standardsContext(state, heal, update, cleanup);
}
