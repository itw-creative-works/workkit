// The shared world of the work-folder suites beside this one: one opted-in repo on a scratch home's roster,
// `app` (origin acme/app), and a second opted-in repo beside it, `lib` (origin acme/lib), each with its work folders
// under .workkit/state/<work>/, each chat's work marker in the
// machine folder (markers/claude-work/<session>), and a stateful fake GitHub on PATH. The verbs run whole
// through workflow/workkit.js and the hook's programs (workflow/work/feed.js, workflow/batch/feed.js) run
// whole too, so every take, release and delete is the real one under the real plan lock.

const fs = require('fs');
const path = require('path');
const {
  WORKKIT_DIR: W, mkTmp, seeded, run: runProgram, start,
} = require('../../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, gitPath, homeEnv, joinPath,
} = require('../../lib/platform');
const { mkOriginRepo } = require('../../lib/git-repo');
const { mkGhWorld } = require('../../lib/gh-world');
const { mods } = require('../../lib/mods-inputs');

const KIT = path.join(__dirname, '..', '..', '..');
const CLI = path.join(KIT, 'workflow', 'workkit.js');
const WORK_FEED = path.join(KIT, 'workflow', 'work', 'feed.js');
const BATCH_FEED = path.join(KIT, 'workflow', 'batch', 'feed.js');
const TEMPLATE = fs.readFileSync(path.join(KIT, 'workflow', 'templates', 'session.md'), 'utf8');
const APP = 'acme/app';

const seed = seeded((dir) => {
  for (const name of ['app', 'lib']) {
    const repo = path.join(dir, name);
    fs.mkdirSync(path.join(repo, W), { recursive: true });
    mkOriginRepo(repo, `https://github.com/acme/${name}.git`);
    fs.writeFileSync(path.join(repo, W, 'settings.json'), `${JSON.stringify({ enabled: true }, null, 2)}\n`);
  }
  fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tmp'));
});

/** A session.md of the template's shape whose `## Active` holds each of `active` as a bullet. */
const sessionDoc = (...active) => ['# Session', '', '## Active', ...active.map((l) => `- ${l}`), '', '## Queue', '', '## Notes', ''].join('\n');

/** A batch plan holding one batch named `name` at `status` with `numbers` of acme/app. */
const planOf = (name, status, ...numbers) => ({
  batches: [{
    name, description: 'the batch this work folder plans here', status, issues: numbers.map((number) => ({ repo: APP, number })),
  }],
});

/** A fake GitHub issue of acme/app numbered `number`, open, carrying `labels`. */
const ghIssue = (number, labels) => ({ number, title: `Issue ${number}`, labels, state: 'open' });

/** A run's own words for an assertion message. */
const said = (res) => `exit ${res.code}, stdout: ${res.out.trim()}, stderr: ${res.err.trim()}`;

/**
 * A copied world: GitHub holding `issues` (acme/app's), each issues read waiting `viewWaitMs`, and each of `folders` (`{ [work]: { session, plan, files } }`)
 * made under app's .workkit/state/, each of `libFolders` under lib's: `session` its session.md text (the template when absent, none when null), `plan` its
 * batch.json (an object as JSON, a string as given, none when absent), `files` any other file by name.
 * @returns {object} `root` (app's), `lib` (lib's root), `feedRoot(at)` a root as a request names it (app's by default), `workflowHome`;
 *   `folder(work, at)` a folder's path in the repo at `at` (app's by default),
 *   `folders()` the names under app's .workkit/state/ holding a session.md; `marker(session)` its marker read (null when
 *   absent), `markerPath(session)`, `markText(session)`, `mark(session, work, held, at)` writes one, `age(session, ms)` dates its last write `ms` ago, `holders(work)` the
 *   sessions whose marker holds that folder; `work(args, { session, cwd })` and `batch(args, { session, cwd })` run the verbs (cwd app's root by default),
 *   `startBatch` a batch verb without waiting, `feed(request)` the work program, `startFeed` without waiting, `batchFeed(request)` the batch program;
 *   `planText(work)` a folder's batch.json text ('' when absent)
 */
const mkWorkWorld = ({
  issues = [], folders = {}, libFolders = {}, viewWaitMs = 0,
} = {}) => {
  const dir = mkTmp('wk-work-');
  seed(dir);
  const root = fs.realpathSync(path.join(dir, 'app'));
  const lib = fs.realpathSync(path.join(dir, 'lib'));
  const home = path.join(dir, 'home');
  const workflowHome = path.join(home, '.workkit');
  fs.writeFileSync(path.join(workflowHome, '.repos.json'), `${JSON.stringify({ repos: { [gitPath(root)]: 'enabled' } })}\n`);
  const state = path.join(root, W, 'state');
  const folder = (work, at = root) => path.join(at, W, 'state', work);
  for (const [at, made] of [[root, folders], [lib, libFolders]]) {
    for (const [work, { session, plan, files = {} }] of Object.entries(made)) {
      fs.mkdirSync(folder(work, at), { recursive: true });
      if (session !== null) fs.writeFileSync(path.join(folder(work, at), 'session.md'), session ?? TEMPLATE);
      if (plan !== undefined) fs.writeFileSync(path.join(folder(work, at), 'batch.json'), typeof plan === 'string' ? plan : `${JSON.stringify(plan, null, 2)}\n`);
      for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder(work, at), name), text);
    }
  }
  const gh = mkGhWorld({ [APP]: issues }, { viewWaitMs });
  // Native paths: the command is a node, which reads a shell's /d/a/x as D:\d\a\x.
  const env = homeEnv(home, {
    PATH: joinPath(gh.binDir, SYSTEM_PATH, NODE_DIR),
    TMPDIR: path.join(dir, 'tmp'),
    WORKKIT_USER_DIR: workflowHome,
    WORKKIT_CLAUDE_HOME: path.join(home, '.claude'),
  });
  const opts = (session, cwd = root) => ({ cwd, env: { ...env, ...(session ? { CLAUDE_CODE_SESSION_ID: session } : {}) }, input: '' });
  const answer = (res) => ({ code: res.status, out: res.stdout || '', err: res.stderr || '' });
  const markerPath = (session) => mods('markers').sessionMarkerPath('claude-work', session, workflowHome);
  const markText = (session) => (fs.existsSync(markerPath(session)) ? fs.readFileSync(markerPath(session), 'utf8') : null);
  const marker = (session) => {
    const text = markText(session);
    return text === null || text.trim() === '' ? null : JSON.parse(text);
  };
  const mark = (session, work, held, at = root) => {
    fs.mkdirSync(path.dirname(markerPath(session)), { recursive: true });
    fs.writeFileSync(markerPath(session), `${JSON.stringify({ folder: folder(work, at), held })}\n`);
  };
  const markers = () => {
    const at = path.dirname(markerPath('x'));
    return fs.existsSync(at) ? fs.readdirSync(at) : [];
  };
  // A marker's folder is named by its last part: the work, whichever spelling of the root it carries.
  const holders = (work) => markers().filter((key) => {
    const m = marker(key);
    return m && m.held === true && path.basename(m.folder) === work && path.basename(path.dirname(m.folder)) === 'state';
  });
  const workFolders = () => (fs.existsSync(state) ? fs.readdirSync(state).filter((name) => fs.existsSync(path.join(state, name, 'session.md'))).sort() : []);
  const planText = (work) => {
    const file = path.join(folder(work), 'batch.json');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  };
  const requestArg = (request) => JSON.stringify(request);
  return {
    root,
    lib,
    feedRoot: (at = root) => gitPath(at),
    workflowHome,
    gh,
    folder,
    folders: workFolders,
    marker,
    markerPath,
    markText,
    mark,
    // A marker's last write set `ms` before now.
    age: (session, ms) => {
      const at = new Date(Date.now() - ms);
      fs.utimesSync(markerPath(session), at, at);
    },
    holders,
    planText,
    work: (args, { session = null, cwd = root } = {}) => answer(runProgram(process.execPath, [CLI, 'work', ...args], opts(session, cwd))),
    batch: (args, { session = null, cwd = root } = {}) => answer(runProgram(process.execPath, [CLI, 'batch', ...args], opts(session, cwd))),
    startBatch: (args, { session = null } = {}) => start(process.execPath, [CLI, 'batch', ...args], opts(session)),
    feed: (request) => answer(runProgram(process.execPath, [WORK_FEED, requestArg(request)], opts(null))),
    startFeed: (request) => start(process.execPath, [WORK_FEED, requestArg(request)], opts(null)),
    batchFeed: (request) => answer(runProgram(process.execPath, [BATCH_FEED, requestArg(request)], opts(null))),
  };
};

/** A started run's answer once it ended, as `run` answers: `{ code, out, err }`. */
const endedRun = async (started) => {
  const { status } = await started.done;
  return { code: status, out: started.stdout(), err: started.stderr() };
};

module.exports = {
  mkWorkWorld, sessionDoc, planOf, ghIssue, said, endedRun, TEMPLATE, APP,
};
