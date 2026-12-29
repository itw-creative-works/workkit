// The world the work-folder and batch-plan suites share (test/scripts/work/, test/scripts/batch/): a scratch home
// and two opted-in repos, `app` (origin acme/app) and `lib` (origin acme/lib), each with its work folders under
// .workkit/state/<work>/, a repo that has not opted in, `plain` (origin acme/plain, no .workkit/ at all), each chat's
// work marker in the machine folder (markers/claude-work/<session>), and a stateful fake GitHub on PATH. The verbs
// run whole through workflow/workkit.js and the hook's programs whole too, so every take, release and plan write is
// the real one under the real plan lock, and nothing reaches GitHub.

const fs = require('fs');
const path = require('path');
const {
  WORKKIT_DIR: W, mkTmp, seeded, run: runProgram, start,
} = require('./harness');
const {
  NODE_DIR, SYSTEM_PATH, gitPath, homeEnv, joinPath,
} = require('./platform');
const { mkOriginRepo } = require('./git-repo');
const { mkGhWorld } = require('./gh-world');
const { mods } = require('./mods-inputs');

const KIT = path.join(__dirname, '..', '..');
const CLI = path.join(KIT, 'workflow', 'workkit.js');
const WORK_FEED = path.join(KIT, 'workflow', 'work', 'feed.js');
const BATCH_FEED = path.join(KIT, 'workflow', 'batch', 'feed.js');
const APP = 'acme/app';
const LIB = 'acme/lib';
const PLAIN = 'acme/plain';

// The repos and the home; a `work` shape also seeds that work folder in each opted-in repo, its session.md one line.
const seed = seeded((dir, work) => {
  for (const [name, slug] of [['app', APP], ['lib', LIB]]) {
    const repo = path.join(dir, name);
    fs.mkdirSync(path.join(repo, W), { recursive: true });
    mkOriginRepo(repo, `https://github.com/${slug}.git`);
    fs.writeFileSync(path.join(repo, W, 'settings.json'), `${JSON.stringify({ enabled: true }, null, 2)}\n`);
    if (work) {
      fs.mkdirSync(path.join(repo, W, 'state', work), { recursive: true });
      fs.writeFileSync(path.join(repo, W, 'state', work, 'session.md'), '# Session\n');
    }
  }
  fs.mkdirSync(path.join(dir, 'plain'));
  mkOriginRepo(path.join(dir, 'plain'), `https://github.com/${PLAIN}.git`);
  fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tmp'));
});

/**
 * A copied world in a temp folder named from `prefix`.
 * @param {{prefix: string, work?: string|null, enabled: string[], repos: object, unreadable?: string[], held?: boolean}} opts
 *   `work` the work folder seeded in each opted-in repo (none by default); `enabled` the repos on the machine's roster, by
 *   folder name; `repos` GitHub's issues by slug, the slugs in `unreadable` failing every issue read, each issues read
 *   waiting for `gh.release()` when `held` (mkGhWorld's)
 * @returns {object} `roots` each repo's root by folder name (`app`, `lib`, `plain`), `workflowHome`, `env`, `gh`;
 *   `markerPath(session)` a chat's work marker, `writeMarker(session, folder, held)` writes one; `run(argv, { cwd, session, env })`
 *   runs `node <argv>` from `cwd` under the world's env, `env` laid over it and the session's id set when one is given,
 *   answering `{ code, out, err }`; `start(argv, { cwd, session, env })` the same without waiting
 */
const mkWorkRepos = ({
  prefix, work = null, enabled, repos, unreadable = [], held = false,
}) => {
  const dir = mkTmp(prefix);
  seed(dir, work);
  const roots = Object.fromEntries(['app', 'lib', 'plain'].map((name) => [name, fs.realpathSync(path.join(dir, name))]));
  const home = path.join(dir, 'home');
  const workflowHome = path.join(home, '.workkit');
  fs.writeFileSync(path.join(workflowHome, '.repos.json'),
    `${JSON.stringify({ repos: Object.fromEntries(enabled.map((name) => [gitPath(roots[name]), 'enabled'])) })}\n`);
  const gh = mkGhWorld(repos, { unreadable, held });
  // Native paths: the command is a node, which reads a shell's /d/a/x as D:\d\a\x.
  const env = homeEnv(home, {
    PATH: joinPath(gh.binDir, SYSTEM_PATH, NODE_DIR),
    TMPDIR: path.join(dir, 'tmp'),
    WORKKIT_USER_DIR: workflowHome,
    WORKKIT_CLAUDE_HOME: path.join(home, '.claude'),
  });
  const opts = (cwd, session, extra = {}) => ({ cwd, env: { ...env, ...(session ? { CLAUDE_CODE_SESSION_ID: session } : {}), ...extra }, input: '' });
  const markerPath = (session) => mods('markers').sessionMarkerPath('claude-work', session, workflowHome);
  const writeMarker = (session, folder, held) => {
    fs.mkdirSync(path.dirname(markerPath(session)), { recursive: true });
    fs.writeFileSync(markerPath(session), `${JSON.stringify({ folder, held })}\n`);
  };
  const run = (argv, { cwd, session = null, env: extra } = {}) => {
    const res = runProgram(process.execPath, argv, opts(cwd, session, extra));
    return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
  };
  return {
    roots, workflowHome, env, gh, markerPath, writeMarker, run, start: (argv, { cwd, session = null, env: extra } = {}) => start(process.execPath, argv, opts(cwd, session, extra)),
  };
};

/** A fake GitHub issue of number `number` carrying `labels`, open unless `state` says closed. */
const ghIssue = (number, labels, state = 'open') => ({
  number, title: `Issue ${number}`, labels, state,
});

/** A run's own words for an assertion message. */
const said = (res) => `exit ${res.code}, stdout: ${res.out.trim()}, stderr: ${res.err.trim()}`;

/** A started run's answer once it ended, as `run` answers: `{ code, out, err }`. */
const endedRun = async (started) => {
  const { status } = await started.done;
  return { code: status, out: started.stdout(), err: started.stderr() };
};

module.exports = {
  mkWorkRepos, ghIssue, said, endedRun, CLI, WORK_FEED, BATCH_FEED, APP, LIB, PLAIN,
};
