/**
 * hooks/engine.js: the readers of the engine interface `$` for the workkit
 * hooks module: the variables, files, programs, clock, session and store, each
 * failing quietly where its caller expects it, the rewrite of a log and the
 * hooks log writer on it, and `ioOf`, the engine calls a mods gatherer gets as
 * plain functions (`ioLoud` the same with a write and a store write that throw). With
 * hooks/register.js, one of the two files that touch `$`; nothing under
 * hooks/mods/ does (docs/hooks.md § The hooks module).
 */

import { ENGINE_UNNAMED_LINE, engineFloorLine } from './mods/engine-floor.js';
import { appendLog, hooksLogOf, logLine, userDirOf } from './mods/log.js';
import { managerConfig } from './mods/manager.js';
import { sha1Hex, shellEnvOf, windowsKit } from './mods/markers.js';
import { BESIDE_RUN_MS, runRead, thrownRun } from './mods/runs.js';
import { loadSettings } from './mods/settings.js';
import { goneError } from './mods/text.js';

export const storeKey = (sid, name) => `workkit:${sid}:${name}`;
export const quiet = (promise) => promise.catch(() => undefined);

// Every variable the module reads, once per dispatch, each folder the shell
// spelled translated to the one it names; an unreadable one is unset.
export async function envOf($) {
  const [
    WORKKIT_HOOKS_OFF, WORKKIT_USER_DIR, HOME, USERPROFILE, TMPDIR, TMP, TEMP, LOCALAPPDATA, WORKKIT_ENGINE_DIR,
    WORKKIT_CLAUDE_HOME, WORKKIT_STATE_CHECK_CACHE, WORKKIT_STANDARDS_CACHE, WORKKIT_RELOAD_GUARD_ROOT,
    CLAUDE_CODE_PLUGIN_DIRS, WORKKIT_MANAGER_LADDER, WORKKIT_MANAGER_USER_SETTINGS, WORKKIT_MANAGER_DEBUG,
    WORKKIT_MANAGER_CLOSE_EDITS, CLAUDE_CODE_REMOTE, GH_HOST, GH_CONFIG_DIR, XDG_CONFIG_HOME, APPDATA,
  ] = await Promise.all([
    quiet($.env.get('WORKKIT_HOOKS_OFF')), quiet($.env.get('WORKKIT_USER_DIR')), quiet($.env.get('HOME')),
    quiet($.env.get('USERPROFILE')), quiet($.env.get('TMPDIR')), quiet($.env.get('TMP')),
    quiet($.env.get('TEMP')), quiet($.env.get('LOCALAPPDATA')), quiet($.env.get('WORKKIT_ENGINE_DIR')),
    quiet($.env.get('WORKKIT_CLAUDE_HOME')), quiet($.env.get('WORKKIT_STATE_CHECK_CACHE')),
    quiet($.env.get('WORKKIT_STANDARDS_CACHE')), quiet($.env.get('WORKKIT_RELOAD_GUARD_ROOT')),
    quiet($.env.get('CLAUDE_CODE_PLUGIN_DIRS')), quiet($.env.get('WORKKIT_MANAGER_LADDER')),
    quiet($.env.get('WORKKIT_MANAGER_USER_SETTINGS')), quiet($.env.get('WORKKIT_MANAGER_DEBUG')),
    quiet($.env.get('WORKKIT_MANAGER_CLOSE_EDITS')), quiet($.env.get('CLAUDE_CODE_REMOTE')),
    quiet($.env.get('GH_HOST')), quiet($.env.get('GH_CONFIG_DIR')), quiet($.env.get('XDG_CONFIG_HOME')),
    quiet($.env.get('APPDATA')),
  ]);
  return shellEnvOf({
    WORKKIT_HOOKS_OFF, WORKKIT_USER_DIR, HOME, USERPROFILE, TMPDIR, TMP, TEMP, LOCALAPPDATA, WORKKIT_ENGINE_DIR,
    WORKKIT_CLAUDE_HOME, WORKKIT_STATE_CHECK_CACHE, WORKKIT_STANDARDS_CACHE, WORKKIT_RELOAD_GUARD_ROOT,
    CLAUDE_CODE_PLUGIN_DIRS, WORKKIT_MANAGER_LADDER, WORKKIT_MANAGER_USER_SETTINGS, WORKKIT_MANAGER_DEBUG,
    WORKKIT_MANAGER_CLOSE_EDITS, CLAUDE_CODE_REMOTE, GH_HOST, GH_CONFIG_DIR, XDG_CONFIG_HOME, APPDATA,
  }, windowsKit($.plugin.root) ? 'win32' : 'posix');
}

export async function readText($, path) {
  try {
    return await $.fs.read(path);
  } catch {
    return null;
  }
}

// A file's text, null only when no file is there (goneError), a rejection for any other refusal, so a caller that writes
// the file back never takes one it could not read for an absent one: the twin of workflow/lib/read.js's readIfThere.
async function readIfThere($, path) {
  try {
    return await $.fs.read(path);
  } catch (err) {
    if (goneError(err?.message ?? err)) return null;
    throw err;
  }
}

// A wait of `ms` in a node that only waits: a `$.clock` wait spends the hook's own 10 seconds, any other `$` call none of them.
export async function pause($, ms) {
  await run($, ['node', '-e', `setTimeout(() => {}, ${ms})`]);
}

// How often rewriteLog reads a log that comes back empty or cut before it takes it as it stands, and the ms it waits
// before each read again, beside the node's own start.
const REWRITE_READS = 5;
const REWRITE_WAIT_MS = 5;

// A log of whole lines changed whole, `change` given its text, '' for no file. The engine cannot append and a write
// empties the file first, so a text that is empty or ends inside a line may be another session's write half done and is
// read again after a pause; one still cut gets its line end. A refused read rejects, nothing written.
export async function rewriteLog($, path, change) {
  let text = await readIfThere($, path);
  for (let reads = 1; reads < REWRITE_READS && text !== null && !text.endsWith('\n'); reads += 1) {
    await pause($, REWRITE_WAIT_MS);
    text = await readIfThere($, path);
  }
  const cut = text && !text.endsWith('\n') ? '\n' : '';
  await $.fs.write(path, change(`${text ?? ''}${cut}`));
}

// A file's bytes from `offset`, at most `length` of them, through the engine's
// ranged read; null for a file that cannot be read.
async function readRange($, path, offset, length) {
  try {
    return Uint8Array.fromBase64((await $.fs.read(path, { as: 'bytes', offset, length })).base64);
  } catch {
    return null;
  }
}

// The line an engine below the floor gets, '' at or above it; a build with no
// version call is older than the floor.
export async function engineLine($) {
  try {
    return engineFloorLine((await $.session.version()).base);
  } catch {
    return ENGINE_UNNAMED_LINE;
  }
}

export async function exists($, path) {
  try {
    return await $.fs.exists(path);
  } catch {
    return false;
  }
}

// The written file where it really is: a
// linked file names its target's repo; a path not there yet keeps its spelling.
export async function physicalPath($, file) {
  if (!file) return null;
  const real = await realPath($, file);
  return real ? real.replace(/\\/g, '/') : file;
}

export async function realPath($, path) {
  try {
    return (await $.fs.stat(path, { resolve: true })).realPath ?? null;
  } catch {
    return null;
  }
}

// A command that cannot start, or outlives its timeout, reads as a failed run (thrownRun in mods/runs.js);
// so does one whose stdout the engine cut (runRead).
export async function run($, argv, init) {
  let res;
  try {
    res = await $.process.run(argv, init);
  } catch (err) {
    return thrownRun(err);
  }
  return runRead(argv, res);
}

// A program nothing waits for, answered as run answers one. It is a streamed child, since Claude Code holds his next
// message back while a $.process.run still goes, one left running after its hook included, and never for a stream, which
// has no limit of its own.
export async function runBeside($, argv, { timeoutMs = BESIDE_RUN_MS, ...place }) {
  const said = { stdout: '', stderr: '' };
  let isLate = false;
  let limit;
  try {
    const child = $.process.spawn({ argv, ...place });
    limit = $.clock.after(timeoutMs, () => { isLate = true; child.return(); });
    for await (const { stream, text } of child) said[stream] += text;
    if (isLate) throw new Error(`${argv[0]} was still running after ${timeoutMs}ms`);
    return { exitCode: (await child.result).code, ...said };
  } catch (err) {
    return thrownRun(err);
  } finally {
    limit?.cancel();
  }
}

export async function gitTop($, cwd) {
  if (!cwd) return null;
  const top = await run($, ['git', 'rev-parse', '--show-toplevel'], { cwd });
  return top.exitCode === 0 ? top.stdout.trim() || null : null;
}

export async function now($) {
  try {
    return await $.clock.now();
  } catch {
    return Date.now();
  }
}

export async function sessionModel($) {
  try {
    return await $.session.model();
  } catch {
    return undefined;
  }
}

// The session's own folder, '' when the engine cannot say: the quiet form, for
// where no folder is a stand-down (the hooks log, agent.spawn, the Agent tool's
// PreToolUse, test-reminder). The tool.call chains ask $.session.cwd() bare, so
// a throw there fails them closed.
export async function sessionCwd($) {
  try {
    return await $.session.cwd();
  } catch {
    return '';
  }
}

// The session's project root, where it started, wherever its shell now stands;
// '' when the engine cannot say.
async function sessionRoot($) {
  try {
    return await $.session.root();
  } catch {
    return '';
  }
}

export async function sessionId($, e) {
  if (e.session_id || e.sessionId) return e.session_id || e.sessionId;
  try {
    return await $.session.id();
  } catch {
    return '';
  }
}

export async function storeGet($, sid, name) {
  if (!sid) return undefined;
  try {
    return await $.store.get(storeKey(sid, name));
  } catch {
    return undefined;
  }
}

async function storeKeys($) {
  try {
    return await $.store.keys();
  } catch {
    return [];
  }
}

export async function storeDrop($, key) {
  try {
    await $.store.delete(key);
  } catch {
    // A key left behind is dropped by nothing else; it costs only its bytes.
  }
}

// The store write both io shapes share: it rejects with no session, or with the engine's refusal.
async function storeSetLoud($, sid, name, value) {
  if (!sid) throw new Error('no session id');
  await $.store.set(storeKey(sid, name), value);
}

export async function storeSet($, sid, name, value) {
  try {
    await storeSetLoud($, sid, name, value);
  } catch {
    // A lost marker costs one repeated line, never the hook.
  }
}

// The names of the session's store keys, its `workkit:<sid>:` prefix cut; none without a session.
export async function sessionNames($, sid) {
  if (!sid) return [];
  const prefix = storeKey(sid, '');
  return (await storeKeys($)).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
}

// Each hook fails open on its own: the error goes to the debug log and the
// hook says nothing.
export async function caught($, hook, work) {
  try {
    return await work;
  } catch (err) {
    $.ui.log(`${hook}: ${err?.message ?? err}`, { to: 'debug' });
    return null;
  }
}

// The classic events whose input carries the session's folder as `cwd`.
const CARRIES_CWD = new Set(['PostToolUse', 'PostToolUseFailure', 'SessionStart', 'UserPromptSubmit', 'SubagentStart', 'SubagentStop', 'Stop']);

// The last hooks-log write of this session, never rejecting: each logFires
// call chains its read and write onto it, so fires landing together run one at a time.
let logQueue = Promise.resolve();

// Every fire of a dispatch in the hooks log, the one writer every handler
// calls: one line per fire (log.js's line and cap), the session and folder
// asked once, then one rewrite (rewriteLog) behind the session's last, so only
// two sessions writing at once may lose a line (docs/hooks.md § The hooks log).
export async function logFires($, env, event, e, fires) {
  if (fires.length === 0) return;
  try {
    const folder = CARRIES_CWD.has(event) ? e.cwd ?? '' : sessionCwd($);
    const [sid, cwd, at] = await Promise.all([sessionId($, e), folder, now($)]);
    const iso = new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const path = hooksLogOf(env);
    const lines = fires.map(([hook, verdict]) => logLine(iso, hook, event, sid, cwd, verdict)).join('');
    const write = logQueue.then(() => rewriteLog($, path, (text) => appendLog(text, lines)));
    logQueue = quiet(write);
    await write;
  } catch {
    // A write that fails never stops the hook.
  }
}

export async function configOf($, env, cwd) {
  const ladder = env.WORKKIT_MANAGER_LADDER || `${$.plugin.root}/hooks/manager/resources/ladder.json`;
  const user = env.WORKKIT_MANAGER_USER_SETTINGS || `${userDirOf(env)}/settings.json`;
  const root = await gitTop($, cwd);
  const [ladderText, settings] = await Promise.all([
    readText($, ladder), loadSettings((path) => readText($, path), { kit: $.plugin.root, root, user }),
  ]);
  return managerConfig(ladderText, settings);
}

// A folder's entries ({ name, kind }) in name order, the twin of workflow/lib/read.js's listing rule (change both
// together): none for a folder that is not there or is no folder (goneError), a rejection for any other read error.
export async function entriesIn($, path) {
  try {
    return (await $.fs.list(path)).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch (err) {
    if (goneError(err?.message ?? err)) return [];
    throw err;
  }
}

// A folder's entry names, under the listing rule (entriesIn).
async function namesIn($, path) {
  return (await entriesIn($, path)).map((f) => f.name);
}

// The engine calls a mods gatherer makes, as plain functions: `$` stays here.
// Given the session's id, the store reads, writes, names and drops are that session's.
// A function declaration, since the engine follows `$` across an import into no other form.
export function ioOf($, env, sid) {
  return {
    pluginRoot: $.plugin.root,
    top: (cwd) => gitTop($, cwd), sessionRoot: () => sessionRoot($), read: (path) => readText($, path), now: () => now($),
    readRange: (path, offset, length) => readRange($, path, offset, length),
    exists: (path) => exists($, path), real: (path) => realPath($, path), run: (argv, init) => run($, argv, init),
    runBeside: (argv, init = {}) => runBeside($, argv, init), caught: (hook, work) => caught($, hook, work),
    list: (path) => namesIn($, path), entries: (path) => entriesIn($, path),
    write: (path, text) => quiet($.fs.write(path, text)), sha1: sha1Hex, stat: (path) => $.fs.stat(path).catch(() => null),
    config: (cwd) => configOf($, env, cwd), model: () => sessionModel($),
    messages: () => $.session.messages(), log: (text) => $.ui.log(text), debug: (text) => $.ui.log(text, { to: 'debug' }),
    storeGet: (name) => storeGet($, sid, name), storeSet: (name, value) => storeSet($, sid, name, value),
    storeNames: () => sessionNames($, sid), storeDrop: async (name) => (sid ? storeDrop($, storeKey(sid, name)) : undefined),
  };
}

// ioOf with a `write` and a `storeSet` that reject on a failure, for a caller
// that reports its own failed write: a Bash call's record in the store,
// workflow:batch's refresh marker, workflow:crew's record of the session, and the
// after-Bash chain's write alone (docs:change-tracker's fingerprint).
export function ioLoud($, env, sid) {
  return {
    ...ioOf($, env, sid),
    write: (path, text) => $.fs.write(path, text),
    storeSet: (name, value) => storeSetLoud($, sid, name, value),
  };
}
