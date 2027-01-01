/**
 * workflow/lib/platform.js: the platform reads the kit's Node scripts share:
 * a path's native spelling and a command's stop when it, or a time variable,
 * cannot be read, a path from a root with `/`, a program's stop on any error its
 * top caught, the claude home, a folder's or a file's physical path, and whether the
 * kit runs from Claude's plugin cache, where a workkit clone outranks it.
 * Usage: const { nativePath, relSlashed, UNREAD_PATH, REFUSED_MS, unreadPathStop, errorStop, claudeHome, physicalDir, physicalPath, inPluginCache, cloneOutranks } = require('../lib/platform');
 */

const os = require('os');
const path = require('path');
const { spawnSync } = require('./run');
const { endOf, errLine, writeErr } = require('./say');
const { PIPE_CLOSED, isClosedPipe } = require('./closed-pipe');
const { readJsonOrNull } = require('./read');
const { isDir } = require('./lock');
const { physical } = require('./link');
const { isKitCheckout } = require('./repo');

// Read once at load, as lib/run.js reads it: nativePath's `platform` is the seam.
const PLATFORM = process.platform;

// A path already spelled for Windows: a drive letter and `:` then a separator, or two separators.
const WINDOWS_SPELLED = /^(?:[A-Za-z]:[\\/]|[\\/]{2})/;

// The code nativePath's error carries, so a command tells it from any other error.
const UNREAD_PATH = 'WK_UNREAD_PATH';

// The code of msOf's refusal (lib/bounded.js), here since bounded.js loads this file.
const REFUSED_MS = 'WORKKIT_REFUSED_MS';

// A trailing slash trimmed, a drive root (`C:/`) kept whole: the twin of shellDirOf's
// trim (hooks/mods/markers.js), held to it by test/hooks/twins.test.js.
const trimSlash = (p) => p.replace(/([^:/])\/+$/, '$1');

/**
 * The native spelling of a path: `D:/a/x`, never `/d/a/x`, the letter case kept.
 * On Windows a path WINDOWS_SPELLED matches starts no program, any other goes through
 * `cygpath -m`, and either answer has `/` for `\` and its trailing slash trimmed
 * (trimSlash), as the hooks spell it. Unchanged elsewhere.
 * @param {string} p
 * @param {{ platform?: string, variable?: string }} [context] - the platform the
 *   spelling is for, and the variable the path was read from, named by unreadPathStop
 * @returns {string}
 * @throws {Error} when cygpath fails, its code UNREAD_PATH and its `path`,
 *   `variable` and `reason` set: an empty key is worse than none
 */
const nativePath = (p, { platform = PLATFORM, variable } = {}) => {
  if (platform !== 'win32') return p;
  if (WINDOWS_SPELLED.test(p)) return trimSlash(p.replace(/\\/g, '/'));
  const res = spawnSync('cygpath', ['-m', p], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  if (res.status !== 0) {
    throw Object.assign(new Error(`nativePath: cygpath -m ${p} ${endOf(res)}`), {
      code: UNREAD_PATH, path: p, variable, reason: res.error ? res.error.code || res.error.message : errLine(res),
    });
  }
  return trimSlash(res.stdout.replace(/[\r\n]+$/, ''));
};

/**
 * `file`'s path from `root` with `/` between its parts on every platform, as git
 * and the kit's lists spell it: the one home of that spelling. workkit-core's
 * `suiteName` is its twin in the published package, which cannot require this file.
 * @param {string} root
 * @param {string} file
 * @param {object} [paths] the `node:path` flavor to read both with (`path.win32` for Windows)
 * @returns {string} `paths.relative(root, file)`, `/`-joined
 */
const relSlashed = (root, file, paths = path) => paths.relative(root, file).split(paths.sep).join('/');

/**
 * A command's stop on a variable it could not read: one line on stderr, then 1.
 * A path nativePath could not read is named with the fix, no folder guessed in its
 * place; a time value msOf refused is msOf's own line. A write nobody reads any more (isClosedPipe) says nothing and is 141.
 * @param {*} err what the command's run threw
 * @returns {number} 1, or PIPE_CLOSED for that write
 * @throws {*} err itself, whole, when it is none of them
 */
const unreadPathStop = (err) => {
  if (isClosedPipe(err)) return PIPE_CLOSED;
  if (err?.code === REFUSED_MS) {
    writeErr(`${err.message}\n`);
    return 1;
  }
  if (!err || err.code !== UNREAD_PATH) throw err;
  const what = err.variable ? `${err.variable} (${err.path})` : err.path;
  const fix = err.variable ? `, or set ${err.variable} to a drive path (C:/Users/name)` : '';
  writeErr(`workkit: cannot read ${what}: cygpath could not convert it (${err.reason}); start the command from Git Bash${fix}\n`);
  return 1;
};

/**
 * A program's stop on the error its top caught: a path nativePath could not
 * read, a time value msOf refused and a write nobody reads any more are
 * unreadPathStop's, any other error is one plain line on stderr and 1.
 * @param {*} err what the program's run threw
 * @param {(err: *) => string} [lineOf] the plain line, without its newline; the message by default
 * @returns {number} 1, or PIPE_CLOSED for that write
 */
const errorStop = (err, lineOf = (e) => e.message) => {
  if (isClosedPipe(err) || [UNREAD_PATH, REFUSED_MS].includes(err?.code)) return unreadPathStop(err);
  writeErr(`${lineOf(err)}\n`);
  return 1;
};

/**
 * The claude home the workflow/ programs share, read at the call: WORKKIT_CLAUDE_HOME
 * (the tests' seam), else `<home>/.claude`. A `home` given is taken as is; else HOME,
 * else `os.homedir()`. Each variable or homedir read is in its native spelling (nativePath).
 * The home is read only when WORKKIT_CLAUDE_HOME is unset. It reads no hooks/ module:
 * standards.js runs from workflow/ alone, and hooks/mods/standards.js asks it (`--in-cache`).
 * @param {{ env?: object, home?: string, platform?: string }} [context] - the
 *   variables read, the home already read, and the platform the spelling is for, nativePath's seam
 * @returns {string}
 */
const claudeHome = ({ env = process.env, home, platform } = {}) => (env.WORKKIT_CLAUDE_HOME
  ? nativePath(env.WORKKIT_CLAUDE_HOME, { platform, variable: 'WORKKIT_CLAUDE_HOME' })
  : `${home || nativePath(env.HOME || os.homedir(), { platform, variable: 'HOME' })}/.claude`);

/** The physical path of a folder, or null when it is not one. */
const physicalDir = (dir) => {
  const real = physical(dir);
  return real !== null && isDir(real) ? real : null;
};

/**
 * A path's folder resolved through every link, its own name kept as written,
 * so a link to the file itself stays its own path.
 * @param {string} p
 * @returns {string|null} null when the folder does not resolve
 */
const physicalPath = (p) => {
  const dir = physicalDir(path.dirname(p));
  return dir === null ? null : `${dir}/${path.basename(p)}`;
};

/**
 * Whether the kit at `kitDir` is the workkit plugin's copy in Claude's plugin
 * cache: its manifest names workkit and its physical
 * path lies under the physical `<claude home>/plugins/cache/` (`claudeHome`).
 * @param {string} kitDir
 * @returns {boolean}
 */
const inPluginCache = (kitDir) => {
  const kit = physicalDir(kitDir);
  if (!kit || readJsonOrNull(path.join(kit, '.claude-plugin', 'plugin.json'))?.name !== 'workkit') return false;
  const home = physicalDir(claudeHome());
  return Boolean(home) && kit.startsWith(path.join(home, 'plugins', 'cache') + path.sep);
};

/**
 * Whether a clone outranks the cache: the kit is the
 * cached copy and the folder a machine-wide link names is a workkit clone.
 * @param {string} kitDir
 * @param {string} linkedDir
 * @returns {boolean}
 */
const cloneOutranks = (kitDir, linkedDir) => inPluginCache(kitDir) && isKitCheckout(linkedDir || '');

module.exports = {
  nativePath, relSlashed, UNREAD_PATH, REFUSED_MS, unreadPathStop, errorStop, claudeHome, physicalDir, physicalPath, inPluginCache, cloneOutranks,
};
