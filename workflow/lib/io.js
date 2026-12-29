/**
 * workflow/lib/io.js: the real machine as the hooks module's io, the chain
 * hooks/register.js hands a guard (hooks/engine.js's `ioOf`), answered here by git, bash, npm
 * and node run for real with the env given, files read and statted off disk,
 * and a marker's locked edit.
 * The gh shim's gate, the git hooks' judge and the test library's real-gate.js
 * build their facts from it.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('./run');
const { repoRoot } = require('./git');
const { readOrNull, namesIn } = require('./read');
const { editMarker } = require('./lock');

const KIT = path.join(__dirname, '..', '..');

/** A run result in the engine's shape, as `$.process.run` answers. */
const runResult = ({ exitCode = 0, stdout = '', stderr = '' } = {}) => ({
  exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false,
});

// The bare name or the path of the real gh the shim's gate runs, on Windows a gh.exe or gh.cmd.
const GH = /(?:^|[\\/])gh(?:\.(?:exe|cmd))?$/i;

// A run's bound: a gh's by ghTimeout, the caller's own its fallback, any other program's the caller's;
// a gh run with none stays without. bounded.js loads only when it is asked, since each git call starts this file.
const boundIn = (env, program, timeoutMs) => (timeoutMs !== undefined && GH.test(program)
  ? require('./bounded').ghTimeout(env, timeoutMs)
  : timeoutMs);

// A program run the way $.process.run runs it: the env merged over the session's.
// A child named `node` runs under this process's own Node, so a caller whose
// PATH holds no node still runs the kit's Node files.
const runIn = (env) => async (argv, init = {}) => {
  const opts = {
    cwd: init.cwd, input: init.stdin, env: { ...env, ...(init.env || {}) }, encoding: 'utf8', timeout: boundIn(env, argv[0], init.timeoutMs),
  };
  const res = spawnSync(argv[0] === 'node' ? process.execPath : argv[0], argv.slice(1), opts);
  // Output past run.js's cap fails the run, as the engine's run answers a cut one.
  if (res.error?.code === 'ENOBUFS') {
    const { outputCut } = require('../../hooks/mods/text.js');
    return { ...runResult({ exitCode: 1, stderr: outputCut(argv[0]) }), isStarted: true };
  }
  // A run that did not start (isStarted false) carries its error as stderr, as the
  // engine's does; a null exitCode means that, or a child ended by a signal.
  const stderr = res.stderr || (res.error ? res.error.message : '');
  return { ...runResult({ stdout: res.stdout || '', stderr }), exitCode: res.error ? null : res.status, isStarted: !res.error };
};

const statOf = (p) => {
  try {
    const s = fs.lstatSync(p);
    return { kind: s.isDirectory() ? 'dir' : 'file', size: s.size, mtimeMs: s.mtimeMs, isLink: s.isSymbolicLink() };
  } catch { return null; }
};

// As the engine's ranged read: at most `length` bytes from `offset`, empty past
// the end, null for a file that cannot be read.
const readRangeOf = (p, offset, length) => {
  let fd;
  try {
    fd = fs.openSync(p, 'r');
    const bytes = new Uint8Array(Math.min(length, Math.max(fs.fstatSync(fd).size - offset, 0)));
    return bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, offset));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
};

/** The io chain for a process whose variables are `env`, `pluginRoot` this kit. */
const ioIn = (env) => ({
  top: async (dir) => repoRoot(dir),
  read: async (p) => readOrNull(p),
  readRange: async (p, offset, length) => readRangeOf(p, offset, length),
  exists: async (p) => fs.existsSync(p),
  list: async (dir) => namesIn(dir),
  run: runIn(env),
  pluginRoot: KIT,
  stat: async (p) => statOf(p),
  real: async (p) => { try { return fs.realpathSync(p); } catch { return null; } },
  // As the engine's write: the file's missing folders made first.
  write: async (p, text) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  },
  // A marker's locked edit (lib/lock.js), over the machine folder a guard reads
  // from these variables (guardEnv); the hooks' modules load only when it runs.
  editMarker: async (p, edit) => {
    const { guardEnv } = require('../../hooks/mods/facts.js');
    const { userDirOf } = require('../../hooks/mods/log.js');
    return editMarker(p, userDirOf(guardEnv({ pluginRoot: KIT }, env)), edit);
  },
  now: () => Date.now(),
});

module.exports = { ioIn, runResult };
