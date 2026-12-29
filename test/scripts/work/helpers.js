// The work-folder suites beside this one over the shared world (test/lib/work-world.js), `app` alone on the
// machine's roster: each work folder a case names made under app's or lib's .workkit/state/<work>/, the verbs
// and the hook's programs (workflow/work/feed.js, workflow/batch/feed.js) run from app's root.

const fs = require('fs');
const path = require('path');
const { WORKKIT_DIR: W } = require('../../lib/harness');
const { gitPath } = require('../../lib/platform');
const {
  mkWorkRepos, ghIssue, said, endedRun, CLI, WORK_FEED, BATCH_FEED, APP,
} = require('../../lib/work-world');

const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'workflow', 'templates', 'session.md'), 'utf8');

/** A session.md of the template's shape whose `## Active` holds each of `active` as a bullet. */
const sessionDoc = (...active) => ['# Session', '', '## Active', ...active.map((l) => `- ${l}`), '', '## Queue', '', '## Notes', ''].join('\n');

/** A batch plan holding one batch named `name` at `status` with `numbers` of acme/app. */
const planOf = (name, status, ...numbers) => ({
  batches: [{
    name, description: 'the batch this work folder plans here', status, issues: numbers.map((number) => ({ repo: APP, number })),
  }],
});

/** One message row of a chat's transcript, its `uuid` `id`: the chat's own, or one copied from the chat `from`. */
const chatRow = (id, text, from = null) => ({
  type: 'user', uuid: id, message: { role: 'user', content: text }, ...(from ? { forkedFrom: { sessionId: from, messageUuid: id } } : {}),
});

/** Chat `session`'s transcript made now in `dir`, one line per row: an object as JSON, a string as given. @returns {string} its path */
const writeTranscript = (dir, session, rows) => {
  const file = path.join(dir, `${session}.jsonl`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, rows.map((row) => `${typeof row === 'string' ? row : JSON.stringify(row)}\n`).join(''));
  return file;
};

/**
 * A copied world: GitHub holding `issues` (acme/app's), with `held` each issues read waiting for `gh.release()`, and each of `folders` (`{ [work]: { session, plan, files } }`)
 * made under app's .workkit/state/, each of `libFolders` under lib's: `session` its session.md text (the template when absent, none when null), `plan` its
 * batch.json (an object as JSON, a string as given, none when absent), `files` any other file by name.
 * @returns {object} `root` (app's), `lib` (lib's root), `feedRoot(at)` a root as a request names it (app's by default), `workflowHome`;
 *   `folder(work, at)` a folder's path in the repo at `at` (app's by default), `kitFolder(work, at)` the same as the kit spells it,
 *   `folders()` the names under app's .workkit/state/ holding a session.md; `marker(session)` its marker read (null when
 *   absent), `markerPath(session)`, `markText(session)`, `mark(session, work, held, at)` writes one, `age(session, ms)` dates its last write `ms` ago, `holders(work)` the
 *   sessions whose marker holds that folder; `work(args, { session, cwd })` and `batch(args, { session, cwd })` run the verbs (cwd app's root by default),
 *   `startBatch` a batch verb without waiting, `feed(request)` the work program, `startFeed` without waiting, `batchFeed(request)` the batch program;
 *   `planText(work)` a folder's batch.json text ('' when absent); `transcript(session, rows)` writes that chat's transcript in the home (writeTranscript), answering its path
 */
const mkWorkWorld = ({
  issues = [], folders = {}, libFolders = {}, held = false,
} = {}) => {
  const repos = mkWorkRepos({
    prefix: 'wk-work-', enabled: ['app'], repos: { [APP]: issues }, held,
  });
  const { app: root, lib } = repos.roots;
  const { markerPath } = repos;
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
  const markText = (session) => (fs.existsSync(markerPath(session)) ? fs.readFileSync(markerPath(session), 'utf8') : null);
  const marker = (session) => {
    const text = markText(session);
    return text === null || text.trim() === '' ? null : JSON.parse(text);
  };
  // A folder as the kit spells it, in a marker or a request: git's root, then /.workkit/state/<work>.
  const kitFolder = (work, at = root) => `${gitPath(at)}/${W}/state/${work}`;
  const mark = (session, work, held, at = root) => repos.writeMarker(session, kitFolder(work, at), held);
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
    workflowHome: repos.workflowHome,
    gh: repos.gh,
    folder,
    kitFolder,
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
    transcript: (session, rows) => writeTranscript(path.join(path.dirname(repos.workflowHome), '.claude', 'projects', 'app'), session, rows),
    work: (args, { session = null, cwd = root } = {}) => repos.run([CLI, 'work', ...args], { cwd, session }),
    batch: (args, { session = null, cwd = root } = {}) => repos.run([CLI, 'batch', ...args], { cwd, session }),
    startBatch: (args, { session = null } = {}) => repos.start([CLI, 'batch', ...args], { cwd: root, session }),
    feed: (request) => repos.run([WORK_FEED, requestArg(request)], { cwd: root }),
    startFeed: (request) => repos.start([WORK_FEED, requestArg(request)], { cwd: root }),
    batchFeed: (request) => repos.run([BATCH_FEED, requestArg(request)], { cwd: root }),
  };
};

module.exports = {
  mkWorkWorld, sessionDoc, planOf, chatRow, writeTranscript, ghIssue, said, endedRun, TEMPLATE, APP,
};
