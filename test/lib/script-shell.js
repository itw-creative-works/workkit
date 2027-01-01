/**
 * The world the workflow/script-shell.sh suites run npm in: a scratch machine
 * (its own home and TMPDIR), a committed scratch repo, npm spawned with the
 * wrapper named by `--script-shell`, the record a green root run leaves and the
 * package record every other green test run leaves, and npm's script shell as
 * setup wires it (the wrapper, or on Windows the built executable), and the
 * env a `workkit` verb runs npm under (wiredNpmEnv). The wrapper is also started
 * with no npm, over the call npm would make (npmCall, asNpm, testCall).
 * Consumers: test/scripts/script-shell.test.js, script-shell-deploy.test.js, script-shell-detached.test.js,
 * again.test.js, test-again.test.js, test-resume.test.js, suite-hold.test.js, prove.test.js, git-vars.test.js, workkit-cli/test-verb.test.js and test/lib/awake-world.js.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { mkTmp, seeded, SPAWN_TIMEOUT } = require('./harness');
const {
  IS_WINDOWS, NODE_DIR, NO_RC, SYSTEM_PATH, WINDOWS_CSC, shellPath, jsPath, gitPath, which, joinPath, homeEnv,
  spawnBash,
} = require('./platform');
const { suiteMarkerPath, pkgRecord } = require('./suite-record');
const { FIXTURE_ORIGIN } = require('./git-repo');
const { recordingNode } = require('./node-fakes');
const { linesOf } = require('./run-lists');

const WORKFLOW_DIR = path.join(__dirname, '..', '..', 'workflow');
/** The kit's own git hooks, the folder `core.hooksPath` names in a repo they judge. */
const KIT_HOOKS = path.join(WORKFLOW_DIR, 'githooks');

// npm's script shell, built once: the wrapper beside this checkout's engine, or
// on Windows the executable built into a scratch folder (null with no compiler)
// that wireShell copies into each machine folder; it reaches this checkout's
// wrapper through a scratch claude home whose `workkit` is a junction to it.
const EXE_TMP = mkTmp('script-shell-exe-');
const EXE_HOME = path.join(EXE_TMP, 'workkit-home');
const EXE_CLAUDE_HOME = path.join(EXE_TMP, 'claude-home');
const EXE = path.join(EXE_HOME, 'script-shell.exe');
fs.mkdirSync(EXE_HOME, { recursive: true });
const buildExe = () => {
  if (!fs.existsSync(WINDOWS_CSC)) return null;
  // The command's own builder, scriptShellExe of workflow/workkit/npm-shell.js, in a node of its own.
  const build = [
    `const { kitOf } = require(${jsPath(path.join(WORKFLOW_DIR, 'workkit', 'kit.js'))});`,
    `const { scriptShellExe } = require(${jsPath(path.join(WORKFLOW_DIR, 'workkit', 'npm-shell.js'))});`,
    'scriptShellExe(kitOf({}));',
  ].join('\n');
  const res = spawnSync(process.execPath, ['-e', build], {
    env: { ...process.env, WORKKIT_USER_DIR: EXE_HOME }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  // A compile error must never read as a machine without a compiler.
  if (!fs.existsSync(EXE)) throw new Error(`${WINDOWS_CSC} built no ${EXE}: ${res.stderr || res.error || ''}`);
  fs.mkdirSync(EXE_CLAUDE_HOME, { recursive: true });
  fs.symlinkSync(path.resolve(WORKFLOW_DIR), path.join(EXE_CLAUDE_HOME, 'workkit'), 'junction');
  return gitPath(EXE);
};
const WRAPPER = IS_WINDOWS ? buildExe() : path.join(WORKFLOW_DIR, 'script-shell.sh');

/**
 * npm's script shell for the machine folder <workflowHome>, as setup wires it:
 * on Windows the built executable copied in as its script-shell.exe (the file
 * the gate compares npm's value with), in git's spelling; elsewhere the wrapper.
 */
const wireShell = (workflowHome) => {
  if (!IS_WINDOWS) return WRAPPER;
  const exe = path.join(workflowHome, 'script-shell.exe');
  fs.mkdirSync(workflowHome, { recursive: true });
  fs.copyFileSync(EXE, exe);
  return gitPath(exe);
};

/** A scratch user npmrc naming <shell>, so npm's config is never the machine's. */
const scratchNpmrc = (shell) => {
  const file = path.join(mkTmp('script-shell-npmrc-'), 'npmrc');
  fs.writeFileSync(file, shell ? `script-shell=${shell}\n` : '');
  return file;
};

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

// git's own maintenance is off: a commit in a scratch repo starts no second git to tidy it.
const git = (dir, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args],
  { cwd: dir, encoding: 'utf8' }).stdout.trim();

const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};

/** Why no npm run reaches a script shell here (none to name, or no npm to call it), or null. */
const wrapperMissing = () => {
  if (!WRAPPER) return 'no C# compiler on this Windows, so the script shell cannot be built';
  if (!which('npm', NODE_DIR)) return 'no npm beside this node, so no script shell is ever called';
  return null;
};

/** The suites' two preconditions, as a skip value: false when neither is missing, else the reason. */
const skipWithoutWrapper = () => wrapperMissing() || false;

/**
 * A committed repo: the root package.json (<pkg> merged over a name), app.js,
 * and any <extra> files by relative path, a string as text, anything else as JSON.
 */
const mkRepo = (pkg, extra = {}) => {
  const dir = mkTmp('script-shell-');
  git(dir, 'init', '-q');
  writeJson(path.join(dir, 'package.json'), { name: 'fixture', ...pkg });
  fs.writeFileSync(path.join(dir, 'app.js'), 'const x = 1;\n');
  for (const [rel, value] of Object.entries(extra)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'seed');
  git(dir, 'remote', 'add', 'origin', FIXTURE_ORIGIN);
  return dir;
};

/**
 * mkRepo's repo built once per process: the function it returns copies it into
 * a scratch folder of its own and answers that folder. A file of <extra> that
 * the repo's .gitignore names is there in each copy, uncommitted. It has no origin,
 * so a run in it asks GitHub for nothing.
 */
const repoSeed = (pkg, extra) => {
  const copy = seeded((seed) => {
    const repo = mkRepo(pkg, extra);
    git(repo, 'remote', 'remove', 'origin');
    // git's own sample hooks, more files than the repo's.
    fs.rmSync(path.join(repo, '.git', 'hooks'), { recursive: true, force: true });
    fs.cpSync(repo, seed, { recursive: true });
  });
  return () => {
    const dir = mkTmp('script-shell-');
    copy(dir);
    return dir;
  };
};

/**
 * A scratch machine: its own home and TMPDIR, node and npm on PATH; on Windows
 * a claude home through which its executable reaches this checkout.
 * `workflowHome` is the home's `.workkit`, where the records live; `wrapper`
 * is npm's script shell wired there (wireShell).
 */
const mkWorld = () => {
  const root = mkTmp('script-shell-world-');
  const home = path.join(root, 'home');
  const tmp = path.join(root, 'tmp');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  const workflowHome = path.join(home, '.workkit');
  return {
    root,
    tmp,
    workflowHome,
    wrapper: wireShell(workflowHome),
    env: homeEnv(home, {
      TMPDIR: shellPath(tmp),
      WORKKIT_USER_DIR: shellPath(workflowHome),
      PATH: joinPath(NODE_DIR, SYSTEM_PATH),
      ...(IS_WINDOWS ? { WORKKIT_CLAUDE_HOME: EXE_CLAUDE_HOME } : {}),
    }),
  };
};

// `npm` or `npx`, by its name in `program`, run as npm below says.
const runOf = (program) => (world, cwd, args, shell = world.wrapper, extra = {}) => {
  const res = spawnBash([...NO_RC, '-c', `exec ${program} "$@"`, program, `--script-shell=${shell}`, ...args], {
    cwd, env: { ...world.env, ...extra }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `${program} ${args.join(' ')} finished: ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

/**
 * npm run in <cwd> with <args>, through the world's script shell unless `shell`
 * names another, with <extra> merged over the world's env. The flag goes first:
 * after a `--` npm hands it to the script instead. Started through run.js, so a
 * Windows child keeps the ComSpec a workspace package's `npm test` starts through.
 */
const npm = runOf('npm');

/** npx run the same way: `<args>` its command, a program of the repo's own `node_modules/.bin` among them. */
const npx = runOf('npx');

/** The stand-in `node` recordingNode writes in <dir>, recording each start to <log>, reading as v<older> when given. */
const nodeAt = (dir, log, older) => path.join(recordingNode(dir, { log, older }), 'node');

// The test script of the replay cases: it writes its env to $WORKKIT_CASE_DUMP, prints a
// token npm's echo never holds, and exits $WORKKIT_CASE_CODE (0 unless set); arguments
// npm appends land on the last node, which ignores them.
const DUMP_JS = "require('fs').writeFileSync(process.env.WORKKIT_CASE_DUMP, JSON.stringify(process.env));\n";
const DUMPING = 'node dump.js && echo ran-$((1+1)) && node -e "process.exit(Number(process.env.WORKKIT_CASE_CODE || 0))"';

/**
 * The env and the command line npm hands its script shell for `npm <args>`
 * (`npm test` by default) in <repo>, read by a run under plain sh, so a case can
 * make that same call to the wrapper with one key changed (npm sets
 * npm_node_execpath itself).
 */
const npmCall = (world, repo, extra, args = ['test']) => {
  const dump = path.join(world.root, `npm-env-${path.basename(repo)}.json`);
  const res = npm(world, repo, args, 'sh', { ...extra, WORKKIT_CASE_DUMP: dump });
  assert.strictEqual(res.code, 0, `the plain run read npm's env, got: ${res.out} ${res.err}`);
  return JSON.parse(fs.readFileSync(dump, 'utf8'));
};

/**
 * The wrapper started as npm starts it for <call>, in <repo>, <over> laid on its
 * env; <args> is what npm appends to the script for `npm test -- <args>`.
 */
const asNpm = (repo, call, over = {}, args = '') => {
  const res = spawnBash([...NO_RC, shellPath(path.join(WORKFLOW_DIR, 'script-shell.sh')), '-c', `${call.npm_lifecycle_script}${args}`], {
    cwd: repo, env: { ...call, ...over }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `the wrapper finished: ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

/**
 * `npm test` in the package folder <dir>, `npm test -- <words>` when given any,
 * with no npm run: the wrapper over the env npm would hand it, spelled here,
 * with <extra> laid over the world's env.
 */
const testCall = (world, dir, words = '', extra = {}) => asNpm(dir, {
  ...world.env,
  npm_lifecycle_event: 'test',
  npm_lifecycle_script: JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts.test,
  npm_package_json: path.join(dir, 'package.json'),
}, extra, words && ` ${words}`);

/** Every line a run printed: a detached run relays its body on stdout, so a line is read from both streams. */
const linesOfBoth = (res) => linesOf(`${res.out}\n${res.err}`);

/** The record a green root run left for <repo> in <world>, or undefined. */
const recorded = (world, repo) => {
  const marker = suiteMarkerPath(world.workflowHome, repo);
  return fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : undefined;
};

/** Assert <text> is the record of a green root run on <tree>: the tree, then `ms=<n>`. */
const assertRecord = (text, tree, msg) => {
  const [first, second] = (text || '').split('\n');
  assert.strictEqual(first, tree, `${msg}: the tree then ms=<n>, got ${JSON.stringify(text)}`);
  assert.match(second, /^ms=\d+$/, `${msg}: the tree then ms=<n>, got ${JSON.stringify(text)}`);
};

/** The package record's lines for <repo> in <world>, or undefined. */
const packaged = (world, repo) => pkgRecord(world.workflowHome, repo);

/** The files under <world>'s machine folder that hold <text>, each by its path from there: what the kit wrote down of it. */
const writtenDown = (world, text) => fs.readdirSync(world.workflowHome, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name))
  .filter((file) => fs.readFileSync(file, 'utf8').includes(text))
  .map((file) => path.relative(world.workflowHome, file));

/**
 * The env a `workkit` verb runs npm under in <world> (a script-shell world or a
 * git-repo one): the world's own, npm beside this node, and a scratch user
 * npmrc naming the script shell wired into its machine folder, as `workkit
 * setup` leaves a machine.
 */
const wiredNpmEnv = (world) => ({
  ...world.env,
  PATH: joinPath(NODE_DIR, world.env.PATH),
  NPM_CONFIG_USERCONFIG: scratchNpmrc(wireShell(world.workflowHome)),
  ...(IS_WINDOWS ? { WORKKIT_CLAUDE_HOME: EXE_CLAUDE_HOME } : {}),
});

module.exports = {
  WRAPPER, EXE_CLAUDE_HOME, KIT_HOOKS, wireShell, scratchNpmrc, wiredNpmEnv,
  cleanup, git, wrapperMissing, skipWithoutWrapper, mkRepo, repoSeed, mkWorld, npm, npx, recorded, assertRecord, packaged, writtenDown,
  nodeAt, DUMP_JS, DUMPING, npmCall, asNpm, testCall, linesOfBoth,
};
