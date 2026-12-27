// `mkRepo`: a throwaway git repo on `main` for every suite that needs a real one, its own identity, its files in one
// commit, the unfetched FIXTURE_ORIGIN, a scratch home and TMPDIR so no child reads the real gitconfig, and opted in to
// workkit, since the hooks module stands down in a repo that is not. A shape of files is built once per process and
// copied per case. `initRepo` is the `git init` under it, for a suite with a world of its own; `mkOriginRepo` the
// minimal form, an init and an origin, nothing committed.
// `commitGh`: the `gh` the commit hooks and the CI release scan ask, `issue view`, the issues read, `release view`,
// `release create`, `run list` and `workflow run` answered from fixtures (commit-gh-answers.js).

const fs = require('fs');
const path = require('path');
const {
  homeEnv, nodeHomeEnv, nodeTempEnv, spawnSync,
} = require('./platform');
const { mkTmp, seeded, WORKKIT_DIR } = require('./harness');
const { readArgv } = require('./argv-log');
const { writeGh } = require('./gh-stub');
const { OPT_IN_SHAPES } = require('./mod-fixtures.mjs');

// The origin every fixture repo carries, never fetched: a repo without one is a
// throwaway the commit hooks skip.
const FIXTURE_ORIGIN = 'https://example.invalid/owner/repo.git';

// The opt-in committed with the seeded files unless `files` names its own.
const OPT_IN_FILE = `${WORKKIT_DIR}/settings.json`;

// The identity a fixture commits as. Git for Windows' system config turns autocrlf on and the scratch
// home hides CI's global off, so a file git writes back holds HEAD's bytes on every platform.
const TESTER = { 'user.email': 'test@example.com', 'user.name': 'Test', 'core.autocrlf': 'false' };

/** git in `cwd` under `env`, its stdout; a failure throws with git's own line. */
const gitIn = (cwd, env, ...args) => {
  const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout;
};

/** `body` written at `rel` under `root`, its folders made, its mtime `at` when given. */
const writeAt = (root, rel, body, at) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  if (at) fs.utimesSync(file, at, at);
};

/** A value as git's config file spells it, a Windows path's `\` doubled. */
const configValue = (value) => value.replace(/\\/g, '\\\\');

/** `<section>[.<name>].<key>` to value, as the text `git config` writes, with no git started per key. */
const configText = (values) => Object.entries(values).map(([at, value]) => {
  const [, section, name, key] = /^([^.]+)\.(?:(.+)\.)?([^.]+)$/.exec(at);
  return `[${section}${name ? ` "${name}"` : ''}]\n\t${key} = ${configValue(value)}\n`;
}).join('');

// The one `git init` of each kind. Git's own maintenance is off in it, so no commit or push of a fixture
// starts a second git to tidy it, and the template's sample hooks, which nothing reads, are out of its copies.
const blank = seeded((seed, { bare }) => {
  gitIn(seed, homeEnv(mkTmp('git-repo-home-'), { PATH: process.env.PATH }), 'init', '-q', '-b', 'main', ...(bare ? ['--bare'] : []));
  const gitDir = bare ? seed : path.join(seed, '.git');
  fs.rmSync(path.join(gitDir, 'hooks'), { recursive: true, force: true });
  fs.mkdirSync(path.join(gitDir, 'hooks'));
  fs.appendFileSync(path.join(gitDir, 'config'), configText({ 'maintenance.auto': 'false' }));
});

/**
 * What `git init` leaves in `dir`, on `main`, git's own maintenance off, copied from the one init of the process.
 * As with git, a repo already there keeps what it holds, and a second origin throws.
 * @param {string} dir - the folder, made if missing
 * @param {{bare?: boolean, origin?: string|null, config?: object}} [opts] - `origin` the URL of its one
 *   remote; `config` each `<section>.<key>` its config also holds
 * @returns {string} `dir`
 */
const initRepo = (dir, { bare = false, origin = null, config = {} } = {}) => {
  const file = path.join(dir, bare ? 'config' : path.join('.git', 'config'));
  if (!fs.existsSync(file)) blank(dir, { bare });
  else if (origin !== null && fs.readFileSync(file, 'utf8').includes('[remote "origin"]')) throw new Error(`initRepo: ${dir} already has an origin`);
  const remote = origin === null ? {} : { 'remote.origin.url': origin, 'remote.origin.fetch': '+refs/heads/*:refs/remotes/origin/*' };
  fs.appendFileSync(file, configText({ ...config, ...remote }));
  return dir;
};

// mkRepo's world, one per shape of files: `repo/` with them in one commit, beside an empty `home/` and `tmp/`.
const seedRepo = seeded((seed, files) => {
  const [repo, home] = ['repo', 'home', 'tmp'].map((name) => path.join(seed, name));
  for (const d of [home, path.join(seed, 'tmp')]) fs.mkdirSync(d);
  initRepo(repo, { config: TESTER, origin: FIXTURE_ORIGIN });
  for (const [rel, body] of Object.entries(files)) writeAt(repo, rel, body);
  const env = homeEnv(home, { PATH: process.env.PATH });
  gitIn(repo, env, 'add', '-A');
  gitIn(repo, env, 'commit', '-q', '-m', 'init');
});

/**
 * A scratch world whose repo holds `files` in one commit, a copy of its own of the shape's one seed.
 * @param {string} prefix - the scratch folder's name prefix
 * @param {object} files - root-relative path to content, all committed
 * @param {Date} [when] - the mtime every seeded file carries
 * @param {{optIn?: boolean, forNode?: boolean, config?: object}} [opts] - `optIn` false seeds no
 *   `.workkit/settings.json`; `config` each `<section>.<key>` its config also holds; `forNode` makes `env` a node's, the home
 *   native and `tmp` its temp folder under every name (nodeTempEnv), for a case reading back what a run left there
 * @returns {{dir: string, repo: string, tmp: string, workflowHome: string, env: object, git: Function, write: Function}}
 *   `workflowHome` is the home's `.workkit`, where the markers live; `git(...args)` runs in
 *   the repo under the shell's env and throws on a non-zero exit; `write(rel, body, when)` writes a file
 */
const mkRepo = (prefix, files, when, { optIn = true, forNode = false, config = {} } = {}) => {
  const dir = mkTmp(prefix);
  const [repo, home, tmp] = ['repo', 'home', 'tmp'].map((name) => path.join(dir, name));
  const held = optIn ? { [OPT_IN_FILE]: OPT_IN_SHAPES.current, ...files } : files;
  seedRepo(dir, held);
  if (when) for (const rel of Object.keys(held)) fs.utimesSync(path.join(repo, rel), when, when);
  fs.appendFileSync(path.join(repo, '.git', 'config'), configText(config));
  const workflowHome = path.join(home, '.workkit');
  const vars = { PATH: process.env.PATH, TMPDIR: tmp, WORKKIT_USER_DIR: workflowHome };
  const env = homeEnv(home, vars);
  return {
    dir,
    repo,
    tmp,
    workflowHome,
    env: forNode ? nodeTempEnv(tmp, nodeHomeEnv(home, vars)) : env,
    git: (...args) => gitIn(repo, env, ...args),
    write: (rel, body, at) => writeAt(repo, rel, body, at),
  };
};

/**
 * initRepo with `origin` as its one remote, no identity and no commit: what a
 * slug or kit-checkout read needs and nothing more.
 * @param {string} dir - an existing folder
 * @param {string} origin - the origin URL
 * @returns {string} `dir`
 */
const mkOriginRepo = (dir, origin) => initRepo(dir, { origin });

/**
 * A recording `gh` on its own bin folder, every answer from `opts`: `issue view <N>`
 * prints `issues[N]` as JSON (unknown: exit 1), as an issues read does each; `release view <tag>` runs `onView`
 * (JavaScript, given `argv`, the call's arguments, and `require`), then prints the tag when `tags` holds it
 * or `late` (tag to its "not found" misses) has spent them, else "release not found",
 * exit 1; `release create` runs `onCreate` (JavaScript, as `onView`), prints
 * `createSays` on stderr, exits `createExit`; `run list` prints `runs` as JSON, through
 * ghJq for `--jq`/`-q`; `workflow run <file>` exits 1 with a refusal on stderr when
 * `dispatchFails` names the file, else 0; with `fails` every call exits 1 the way a signed-out gh does.
 * @param {object} [opts]
 * @returns {{binDir: string, calls: Function}} `calls()` is every argv, in order
 */
const commitGh = ({
  issues = {}, tags = [], late = {}, fails = false, createExit = 0, createSays = '', onCreate = '', onView = '', runs = [], dispatchFails = [],
} = {}) => {
  const dir = mkTmp('commit-gh-');
  const binDir = path.join(dir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  // The misses left per tag, which each view spends.
  const lateFile = path.join(dir, 'late.json');
  fs.writeFileSync(lateFile, JSON.stringify(late));
  const log = path.join(dir, 'gh.log');
  writeGh(binDir, {
    log,
    answer: { module: require.resolve('./commit-gh-answers'), name: 'answerCommitGh' },
    config: {
      issues, tags, lateFile, fails, createExit, createSays, onCreate, onView, runs, dispatchFails,
    },
  });
  return { binDir, calls: () => readArgv(log) };
};

module.exports = {
  mkRepo, mkOriginRepo, initRepo, gitIn, writeAt, configValue, TESTER, commitGh, FIXTURE_ORIGIN, OPT_IN_SHAPES,
};
