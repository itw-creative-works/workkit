// The machine of the own-* suites beside this one: a home whose settings file has `autoEnable` on, a
// temp folder of its own (so its repos sit outside it), git repos in the shapes the cases need, plain
// folders in the home, and a stand-in gh saying what GitHub knows of each repo (own-answers.js).

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  WORKKIT_DIR: W, mkTmp, seeded, start,
} = require('../../lib/harness');
const {
  SYSTEM_PATH, NODE_DIR, joinPath, nodeHomeEnv, nodeTempEnv, spawnSync,
} = require('../../lib/platform');
const { writeGh } = require('../../lib/gh-stub');
const { OPT_IN_SHAPES } = require('../../lib/git-repo');
const {
  SCRIPT, RULESET_NAMES, desiredLabels, seededEnv,
} = require('./helpers');

const OFFER = 'not in the issue workflow';
// What GitHub says of a repo the owner may set up: his to administer, live, no fork, no settings file on its default branch.
const HIS = { admin: true, archived: false, fork: false, file: false };
// The same of another person's repo.
const THEIRS = { ...HIS, admin: false };
// The origin of a repo of the owner's, that of another person's, and what `github` is told of the second.
const ALICE = 'https://github.com/alice/tools.git';
const BOB = 'https://github.com/bob/tools.git';
const BOBS = { 'bob/tools': THEIRS };
const GITCONFIG = [
  '[user]', '\tname = Test', '\temail = test@example.com', '[core]', '\tautocrlf = false', '[protocol "file"]', '\tallow = always', '',
].join('\n');

/** `git <args>` in <dir> under <env>; throws past <codes>, the exits a case expects. */
const git = (env, dir, args, codes = [0]) => {
  const res = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' });
  if (!codes.includes(res.status)) throw new Error(`git ${args.join(' ')} exited ${res.status}: ${res.stdout}${res.stderr}`);
  return res.stdout.trim();
};

const homeOf = (dir, env = {}) => nodeHomeEnv(dir, { PATH: joinPath(SYSTEM_PATH, NODE_DIR), ...env });

// A home whose folder ~/.workkit has an empty roster, a temp folder, a folder of repos and one for the stand-in gh.
const plantMachine = seeded((dir) => {
  for (const sub of [path.join('home', W), 'tmp', 'repos', 'gh']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  fs.writeFileSync(path.join(dir, 'home', '.gitconfig'), GITCONFIG);
  fs.writeFileSync(path.join(dir, 'home', W, '.repos.json'), '{\n  "repos": {}\n}\n');
});

// A repo by its shape: `bare` as `git init` leaves one; `made` that with one file; `forked` three commits on main
// and a branch `side`, each changing the one line of `f`, so a merge, a rebase, a pick or a revert stops on a conflict.
const plantRepo = seeded((dir, shape) => {
  const home = mkTmp('own-repos-');
  fs.writeFileSync(path.join(home, '.gitconfig'), GITCONFIG);
  const run = (...args) => git(homeOf(home), dir, args);
  const commit = (text) => { fs.writeFileSync(path.join(dir, 'f'), `${text}\n`); run('add', 'f'); run('commit', '-q', '-m', `f: ${text}`); };
  run('init', '-q', '-b', 'main', '--template=');
  if (shape === 'made') fs.writeFileSync(path.join(dir, 'f'), 'one\n');
  if (shape !== 'forked') return;
  commit('one');
  run('checkout', '-q', '-b', 'side');
  commit('side');
  run('checkout', '-q', 'main');
  commit('two');
  commit('three');
});

// A gh call that writes on GitHub, and one that reads the repo itself.
const writes = (argv) => /^(label (create|edit|delete|clone)|issue (create|edit|comment|close)|repo edit)$/.test(argv.slice(0, 2).join(' '))
  || (argv[0] === 'api' && argv.some((arg, i) => (['-X', '--method'].includes(arg) && argv[i + 1] !== 'GET') || /\bmutation\b/.test(arg)));
const readsRepo = (argv) => argv[0] === 'api' && /^\/?repos\/[^/]+\/[^/?]+$/.test(argv[1]);

/**
 * A stand-in gh in <dir>, its `bin` the folder to put first on a PATH.
 * `unlabeled`: GitHub lacks one of the kit's labels and both of its rulesets, so a heal that reaches it writes; without it
 * GitHub holds them all. `authed` false: gh signed in nowhere.
 * - `github(repos, how)` says what GitHub knows of a repo by its slug in small letters, every other one HIS, null one it does
 *   not show, `file` true a yes or the file's text; and how gh answers a read: `refuses` its stderr, `says` a text in place
 *   of the answer, `exits` its code, `hangs`;
 * - `written()` is each repo a call that writes has reached, and `asked()` the repo of each read of a repo itself, in order.
 */
const plantGh = (dir, { unlabeled = false, authed = true } = {}) => {
  const [bin, reached, github] = ['bin', 'reached.jsonl', 'github.json'].map((name) => path.join(dir, name));
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(reached, '');
  writeGh(bin, {
    answer: { module: require.resolve('./own-answers'), name: 'answerOwned' },
    config: {
      github, reached, authed, labels: desiredLabels().slice(unlabeled ? 1 : 0), issues: [], labeled: {},
      rulesets: unlabeled ? [] : RULESET_NAMES.map((name) => ({ name })), posted: path.join(dir, 'rulesets.jsonl'),
    },
  });
  const calls = (wanted) => fs.readFileSync(reached, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    .filter(({ argv }) => wanted(argv)).map(({ repo }) => repo);
  const gh = {
    bin,
    github: (repos = {}, how = {}) => fs.writeFileSync(github, JSON.stringify({ exits: 0, ...how, repos: { '*': HIS, ...repos } })),
    written: () => [...new Set(calls(writes))],
    asked: () => calls(readsRepo),
  };
  gh.github();
  return gh;
};

/**
 * A machine of the owner's, <machine> its settings file, with plantGh's stand-in (<gh> its options) and answers:
 * - `repo(name, { remotes, settings, shape, at })` puts a repo in it, `at` a folder of the case's own;
 * - `folder(rel, files)` makes a plain folder in the home holding `files`, by their path from it;
 * - `roster(repos)` writes the machine's roster.
 */
const mkWorld = ({ machine = { autoEnable: true }, ...gh } = {}) => {
  const root = mkTmp('own-repos-');
  plantMachine(root);
  const [home, tmp] = ['home', 'tmp'].map((name) => path.join(root, name));
  const user = path.join(home, W);
  fs.writeFileSync(path.join(user, 'settings.json'), `${JSON.stringify(machine, null, 2)}\n`);
  const { bin, ...said } = plantGh(path.join(root, 'gh'), gh);
  const env = nodeTempEnv(tmp, homeOf(home, {
    PATH: joinPath(bin, SYSTEM_PATH, NODE_DIR), WORKKIT_USER_DIR: user, WORKKIT_CLAUDE_HOME: path.join(home, '.claude'), WORKKIT_STANDARDS_CACHE: path.join(root, 'marks'),
  }));
  const w = {
    root, home, tmp, user, env, ...said, git: (dir, ...args) => git(env, dir, args),
  };
  w.repo = (name, {
    remotes = {}, settings = null, shape = 'made', at = path.join(root, 'repos', name),
  } = {}) => {
    plantRepo(at, shape);
    for (const [remote, url] of Object.entries(remotes)) w.git(at, 'remote', 'add', remote, url);
    // As a clone has it, so the default branch reads without GitHub.
    if (remotes.origin) w.git(at, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    if (settings !== null) {
      fs.mkdirSync(path.join(at, W), { recursive: true });
      fs.writeFileSync(path.join(at, W, 'settings.json'), settings);
    }
    return at;
  };
  w.folder = (rel, files = { 'notes.txt': 'x\n' }) => {
    const at = path.join(home, rel);
    fs.mkdirSync(at, { recursive: true });
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(at, file)), { recursive: true });
      fs.writeFileSync(path.join(at, file), text);
    }
    return at;
  };
  w.roster = (repos) => fs.writeFileSync(path.join(user, '.repos.json'), `${JSON.stringify({ repos }, null, 2)}\n`);
  return w;
};

/** The kit's yes written and committed in <repo>'s branch, as a repo set up and committed holds it. */
const commitYes = (w, repo) => {
  fs.mkdirSync(path.join(repo, W), { recursive: true });
  fs.writeFileSync(path.join(repo, W, 'settings.json'), OPT_IN_SHAPES.current);
  w.git(repo, 'add', '-f', path.join(W, 'settings.json'));
  w.git(repo, 'commit', '-q', '-m', 'the yes');
};

/** `node standards.js <args> <repo>` in <w>: its exit, its stdout, and both streams. */
const engine = async (w, repo, ...args) => {
  const call = start(process.execPath, [SCRIPT, ...args, repo], { env: seededEnv(w.env) });
  const { status } = await call.done;
  return { code: status, out: call.stdout().trim(), said: call.output() };
};

/** The heal of <repo> as a hook starts it, which no person asked for, `env` over the machine's. */
const autoHeal = (w, repo, env = {}) => engine({ env: { ...w.env, WORKKIT_AUTO_HEAL: '1', ...env } }, repo);

const stateOf = async (w, repo) => (await engine(w, repo, '--state')).out;

/** One local git config value of <repo>, '' when unset. */
const configOf = (w, repo, key) => git(w.env, repo, ['config', '--local', '--get', key], [0, 1]);

/** Every file under <dir> with its text, of git's own folder its config alone. */
const filesOf = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name))
  .filter((file) => file === path.join(dir, '.git', 'config') || !path.relative(dir, path.dirname(file)).split(path.sep).includes('.git'))
  .map((file) => [path.relative(dir, file), fs.readFileSync(file, 'utf8')]));

/** The heal on <repo>, which writes nothing: not in it, not in <beside>, not in the machine's settings file, not on GitHub. */
const healWritesNothing = async (w, repo, what, beside = []) => {
  const look = () => ({
    files: [repo, ...beside].map(filesOf),
    hooks: configOf(w, repo, 'core.hooksPath'),
    machine: fs.readFileSync(path.join(w.user, 'settings.json'), 'utf8'),
    github: w.written(),
  });
  const before = look();
  const res = await engine(w, repo);
  assert.deepStrictEqual(look(), before, `${what}: nothing is written, got: ${res.said}`);
  return res;
};

/** Asserts the heal <res> of <repo> set it up. */
const isSetUp = async (w, repo, res, what) => {
  assert.strictEqual(res.code, 0, `${what}: the heal exits 0, got: ${res.said}`);
  assert.strictEqual(await stateOf(w, repo), 'enabled', `${what}: --state answers enabled, got: ${res.said}`);
};

/** Asserts the heal on <repo> prints the offer and leaves it as it was. */
const isOffered = async (w, repo, what, beside) => {
  const res = await healWritesNothing(w, repo, what, beside);
  assert.strictEqual(res.code, 0, `${what}: the heal exits 0, got: ${res.said}`);
  assert.ok(res.said.includes(OFFER), `${what}: the offer is printed, got: ${res.said}`);
};

/** Each row's check on a machine of its own, all at once. */
const each = (rows, check) => Promise.all(rows.map(([what, ...row]) => check(what, ...row)));

module.exports = {
  OFFER, HIS, THEIRS, ALICE, BOB, BOBS, git, plantGh, mkWorld, commitYes, engine, autoHeal, stateOf, configOf, filesOf, healWritesNothing, isSetUp, isOffered, each,
};
