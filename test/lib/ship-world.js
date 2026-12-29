// The ship program's world: an opted-in repo on `main` with a bare origin, 1.1.0 released, and
// `node workflow/ship/ship.js [<stage>]` run there in a session whose ship pass holds `ship` and which holds a work folder. A
// fake gh answers the whole ship (ship-gh-answers.js), a fake npm notes each publish, and hooks,
// the root test, scripts and gh each append to one order file, read back for what ran and when.
// Consumers: the ship program's suites; ship-hooks, ci-scripts and publish-plan its `enabledWith`; release its `commitWork`;
// ci-watch, release, publish-plan, git-vars, ship-close and ship its `shipCall`, a library export called in a node of its own.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  mkTmp, seeded, start, SPAWN_TIMEOUT,
} = require('./harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, spawnSync, stubToolJs, handOverJs, which, homeEnv,
} = require('./platform');
const {
  initRepo, gitIn, writeAt, configValue, TESTER,
} = require('./git-repo');
const { readArgv, recordArgvJs, isCall } = require('./argv-log');
const { writeGh } = require('./gh-stub');
const { SESSION_ID, plantPass } = require('./ship-pass');
const { holdWork } = require('./held-work');

const KIT = path.join(__dirname, '..', '..');
const SHIP = path.join(KIT, 'workflow', 'ship', 'ship.js');
const PAUSE = path.join(KIT, 'workflow', 'lib', 'pause.js');
const CALLER = '.github/workflows/workkit-checks.yml';

/** The settings text turning workkit on, `hooks` mapping an event to its commands. */
const enabledWith = (hooks = {}) => `${JSON.stringify({
  enabled: true,
  hooks: Object.fromEntries(Object.entries(hooks).map(([event, commands]) => [event, commands.map((command) => ({ command }))])),
})}\n`;

const lines = (text) => text.split('\n').filter(Boolean);

// The work message a ship commits by default: a fix closing #5.
const MESSAGE = 'fix(ship): the thing the ship fixes\n\nThe body says why.\n\nFixes #5\n';

// An open issue every check passes: at status:complete, its Proof: comment there.
const passedIssue = (extra = []) => ({
  state: 'OPEN',
  labels: [{ name: 'status:complete' }, ...extra.map((name) => ({ name }))],
  comments: [{ body: 'Proof: unit: npm test' }],
});

// The CHANGELOG the world starts with: #5 under [Unreleased], over the released 1.1.0.
const CHANGELOG = [
  '# Changelog', '',
  '## [Unreleased]', '',
  '### Fixed', '',
  '- [#5](../../issues/5) - The thing the ship fixes.', '',
  '## [1.1.0] - 2026-11-01', '',
  '### Fixed', '',
  '- [#4](../../issues/4) - An older fix.', '',
  '[1.1.0]: ../../releases/tag/v1.1.0', '',
].join('\n');

// The kit's checks caller: CI on a push to main and on a pull request, and CI's release job.
const CALLER_TEXT = `${[
  'name: workkit checks', '',
  'on:', '  pull_request:', '  push:', '    branches: [main]', '',
  'jobs:',
  '  checks:',
  '    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main',
  '    secrets: inherit',
  '  release:',
  "    if: github.event_name == 'push'",
  '    permissions:',
  '      contents: write',
  '    uses: itw-creative-works/workkit/.github/workflows/release.yml@main',
].join('\n')}\n`;

// Appends its first argument to the order file, prints that it did, exits its second.
const MARK = [
  "const fs = require('fs');",
  'fs.appendFileSync(process.env.WORKKIT_CASE_SHIP_ORDER, `${process.argv[2]}\\n`);',
  'console.log(`marked ${process.argv[2]}`);',
  'process.exit(Number(process.argv[3] || 0));',
].join('\n');

/**
 * One commit per message, each adding it to work.txt, the one closing issue N authored as
 * `authors[N]` when given (git's `--author` form).
 * @returns {object} each commit's short sha, by the issue its message closes
 */
const commitWork = (repo, env, messages, authors = {}) => {
  if (messages.length === 0) return {};
  const issues = messages.map((message) => /#(\d+)/.exec(message)[1]);
  for (const [i, message] of messages.entries()) {
    fs.appendFileSync(path.join(repo, 'work.txt'), `${message}\n`);
    if (i === 0) gitIn(repo, env, 'add', 'work.txt');
    gitIn(repo, env, 'commit', '-qam', message, ...(authors[issues[i]] ? ['--author', authors[issues[i]]] : []));
  }
  const shas = lines(gitIn(repo, env, 'log', '--reverse', '--format=%h', `-${messages.length}`));
  return Object.fromEntries(issues.map((issue, i) => [issue, shas[i]]));
};

// What a seed's config names its origin by, since each copy's origin is a folder of its own.
const SEED_ORIGIN = '{{origin}}';
/** `from` replaced by `to` in the config of the repo at `repo`, each as git spells it there. */
const moveOrigin = (repo, from, to) => {
  const config = path.join(repo, '.git', 'config');
  const text = fs.readFileSync(config, 'utf8');
  if (!text.includes(configValue(from))) throw new Error(`moveOrigin: ${config} does not name ${from}`);
  fs.writeFileSync(config, text.replace(configValue(from), () => configValue(to)));
};

// The world's seed, one per shape: the repo with its files committed, then the release commits
// and the settings', the bare origin holding them all, and the work commits origin has not seen,
// their shas in shas.json.
const seedWorld = seeded((seed, {
  files, version, publishable, scripts, released, settings, work,
}) => {
  const repo = path.join(seed, 'repo');
  const origin = path.join(seed, 'origin.git');
  for (const d of [path.join(seed, 'home'), path.join(seed, 'tmp')]) fs.mkdirSync(d);
  const env = homeEnv(path.join(seed, 'home'), { PATH: process.env.PATH });
  const git = (...args) => gitIn(repo, env, ...args);
  const pkg = {
    name: 'fixture',
    version,
    private: !publishable,
    ...(publishable ? { files: ['index.js'] } : {}),
    scripts: { test: 'node mark.js test', ...scripts },
  };
  const all = {
    '.gitignore': '.workkit/*\n!.workkit/settings.json\n',
    '.workkit/settings.json': enabledWith(),
    'package.json': `${JSON.stringify(pkg, null, 2)}\n`,
    'mark.js': `${MARK}\n`,
    'index.js': 'module.exports = 1;\n',
    'CHANGELOG.md': CHANGELOG,
    [CALLER]: CALLER_TEXT,
    'sub/.keep': '',
    ...files,
  };
  initRepo(repo, { config: TESTER, origin });
  for (const [rel, body] of Object.entries(all)) if (body !== null) writeAt(repo, rel, body);
  git('add', '-A');
  git('commit', '-q', '-m', 'chore: init');
  for (const v of released) git('commit', '-q', '--allow-empty', '-m', `chore(release): ${v}`);
  writeAt(repo, '.workkit/settings.json', settings);
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'chore: hooks');
  initRepo(origin, { bare: true });
  git('push', '-q', '-u', 'origin', 'main');
  git('remote', 'set-head', 'origin', 'main');
  moveOrigin(repo, origin, SEED_ORIGIN);
  fs.writeFileSync(path.join(seed, 'shas.json'), JSON.stringify(commitWork(repo, env, work)));
});

/**
 * A ship world, its own copy of the seed. `hooks(w)` maps an event to its bash commands (w.note(name) appends name to
 * the order file; worlds whose commands name no path of their own share a seed); `files` are committed over the
 * seed's (null leaves one out); `version` is package.json's; `released` the release commits the history holds; `work`
 * the messages of the commits origin has not seen (commitWork), `shas` theirs; `pass` the words the session's ship
 * pass holds (null: no pass file); `issues`, `tags`, `late`, `never`, `viewFails`, `run`, `prs`, `prListFails`,
 * `refuseClose` configure the fake gh (ship-gh-answers.js); `taken` the `name@version` npm already has, `failPublish`
 * the package whose npm publish fails. `npmRuns()` is each view and publish: its argv, folder and index.js there.
 * `held` false leaves the session holding no work folder; else it holds `harness` (holdWork).
 * @returns {object} the world: `repo`, `dir`, `origin`, `env`, `git`, `write`, `note`, `order`, ...
 */
const mkShipWorld = ({
  hooks = () => ({}), files = {}, version = '1.1.0', publishable = false, scripts = {}, released = ['1.1.0'], work = [],
  pass = ['ship'], issues = { 5: passedIssue() }, tags = [], late = {}, never = [], viewFails = false, run = {}, prs = [], prListFails = false, refuseClose = {},
  taken = [], failPublish = null, held = true,
} = {}) => {
  const dir = mkTmp('ship-world-');
  const repo = path.join(dir, 'repo');
  const origin = path.join(dir, 'origin.git');
  const home = path.join(dir, 'home');
  const tmp = path.join(dir, 'tmp');
  const workflowHome = path.join(home, '.workkit');
  const orderPath = path.join(dir, 'order.txt');
  const base = homeEnv(home, { PATH: process.env.PATH, TMPDIR: tmp, WORKKIT_USER_DIR: workflowHome });
  const git = (...args) => gitIn(repo, base, ...args);
  const w = {
    dir, repo, origin, home, tmp, workflowHome, orderPath, sub: path.join(repo, 'sub'), git,
    write: (rel, body) => writeAt(repo, rel, body),
    note: (name) => `echo ${name} >> "$WORKKIT_CASE_SHIP_ORDER"`,
    order: () => (fs.existsSync(orderPath) ? lines(fs.readFileSync(orderPath, 'utf8')) : []),
  };
  seedWorld(dir, {
    files, version, publishable, scripts, released, settings: enabledWith(hooks(w)), work,
  });
  moveOrigin(repo, SEED_ORIGIN, origin);
  w.shas = JSON.parse(fs.readFileSync(path.join(dir, 'shas.json'), 'utf8'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const npmrc = path.join(dir, 'npmrc');
  fs.writeFileSync(npmrc, '');

  const ghLog = path.join(dir, 'gh.log');
  const ghState = path.join(dir, 'gh-state.json');
  writeGh(bin, {
    log: ghLog,
    answer: { module: require.resolve('./ship-gh-answers'), name: 'answerShipGh' },
    config: {
      state: ghState,
      origin,
      order: orderPath,
      issues,
      refuseClose,
      tags,
      late,
      never,
      viewFails,
      prs,
      prListFails,
      run: { id: 42, conclusion: 'success', watches: [], ...run },
    },
  });
  const npmLog = path.join(dir, 'npm.log');
  const npmRuns = path.join(dir, 'npm-runs.jsonl');
  stubToolJs(bin, 'npm', [
    "const fs = require('fs');",
    'const argv = process.argv.slice(2);',
    `const taken = ${JSON.stringify(taken)};`,
    "if (argv[0] === 'view' || argv[0] === 'publish') {",
    `  ${recordArgvJs(JSON.stringify(npmLog))}`,
    "  const held = fs.existsSync('index.js') ? fs.readFileSync('index.js', 'utf8') : null;",
    `  fs.appendFileSync(${JSON.stringify(npmRuns)}, \`\${JSON.stringify({ argv, cwd: process.cwd(), held })}\\n\`);`,
    "  if (argv[0] === 'view') {",
    "    const spec = argv.find((a) => a.includes('@', 1)) || '';",
    "    if (taken.includes(spec)) process.stdout.write(`${spec.slice(spec.lastIndexOf('@') + 1)}\\n`);",
    "    else { process.stderr.write('npm error code E404\\n'); process.exitCode = 1; }",
    '  } else {',
    "    const space = argv.find((a) => a.startsWith('--workspace='));",
    "    const name = space ? space.slice('--workspace='.length) : JSON.parse(fs.readFileSync('package.json', 'utf8')).name;",
    `    if (name === ${JSON.stringify(failPublish)}) { process.stderr.write('npm error code E403\\n'); process.exitCode = 1; }`,
    `    else fs.appendFileSync(${JSON.stringify(orderPath)}, \`publish \${name}\\n\`);`,
    '  }',
    '} else {',
    handOverJs(which('npm', NODE_DIR)),
    '}',
  ].join('\n'));
  w.env = {
    ...base,
    PATH: joinPath(bin, NODE_DIR, SYSTEM_PATH),
    NPM_CONFIG_USERCONFIG: npmrc,
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    WORKKIT_CASE_SHIP_ORDER: orderPath,
    CLAUDECODE: '1',
    CLAUDE_CODE_SESSION_ID: SESSION_ID,
    WORKKIT_CI_WATCH_TRIES: '2',
    WORKKIT_CI_WATCH_INTERVAL: '1',
    WORKKIT_RELEASE_TIMEOUT: String(SPAWN_TIMEOUT),
    WORKKIT_RELEASE_POLL_INTERVAL: '1',
  };
  w.ghCalls = () => readArgv(ghLog);
  // When each release view came, in ms.
  w.viewedAt = () => JSON.parse(fs.readFileSync(ghState, 'utf8')).viewedAt;
  w.npmCalls = () => readArgv(npmLog);
  w.npmRuns = () => (fs.existsSync(npmRuns) ? lines(fs.readFileSync(npmRuns, 'utf8')).map((l) => JSON.parse(l)) : []);
  if (pass !== null) plantPass(w, ...pass);
  if (held) holdWork(git('rev-parse', '--show-toplevel').trim(), SESSION_ID, workflowHome);
  return w;
};

/**
 * `node workflow/ship/ship.js [<stage>] <args>` from `cwd`, `input` on its stdin. A world
 * from mkShipWorld runs under its own env; any other (`binDirs` given) under its env with
 * PATH being `binDirs`, node and the system tools.
 * @returns {{code: number, out: string, err: string, all: string}}
 */
const runShip = (g, stage, args = [], {
  cwd = g.repo, binDirs = null, input = '', env = {},
} = {}) => {
  const res = spawnSync(process.execPath, [SHIP, ...(stage ? [stage] : []), ...args], {
    cwd,
    env: {
      ...g.env,
      ...(binDirs ? { PATH: joinPath(...binDirs, NODE_DIR, SYSTEM_PATH), NPM_CONFIG_UPDATE_NOTIFIER: 'false' } : {}),
      ...env,
    },
    input,
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `ship ${stage || ''} finished (no timeout, no signal): ${res.error || ''}`);
  const out = res.stdout || '';
  const err = res.stderr || '';
  return {
    code: res.status, out, err, all: `${out}${err}`,
  };
};

/** runShip with MESSAGE on stdin, unless `opts` gives its own input. */
const ship = (w, stage, args = [], opts = {}) => runShip(w, stage, args, { input: MESSAGE, ...opts });

/**
 * The node argv calling the exports of workflow/ship/<file>: `call` is the source of a
 * function handed them, its answer written as JSON to fd 3 (`answer`) or made the exit code (`exit`).
 */
const shipCallArgv = (file, call, to = 'answer') => ['-e', [
  `const lib = require(${JSON.stringify(path.join(KIT, 'workflow', 'ship', file))});`,
  `Promise.resolve((${call})(lib)).then((answer) => {`,
  `  if (${JSON.stringify(to)} === 'exit') process.exitCode = answer;`,
  "  else require('fs').writeSync(3, JSON.stringify(answer === undefined ? null : answer));",
  '});',
].join('\n')];

/**
 * An export of workflow/ship/<file> called in a node of its own from `cwd` under `env`, so
 * the gh, npm, home and temp folder it reads are a world's: `call` the source of a function
 * handed the file's exports. Its answer comes back as JSON brings it, beside what it printed.
 * @returns {{answer: *, out: string, err: string, all: string}}
 */
const shipCall = (env, cwd, file, call) => {
  const res = spawnSync(process.execPath, shipCallArgv(file, call), {
    cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe', 'pipe'], timeout: SPAWN_TIMEOUT,
  });
  const out = res.stdout || '';
  const err = res.stderr || '';
  assert.strictEqual(res.status, 0, `the call of ${file} answered (no throw, no timeout): ${res.error || ''}${err}`);
  return {
    answer: JSON.parse(res.output[3]), out, err, all: `${out}${err}`,
  };
};

// The source of the ship's own line writer, for a shipCall handing a library its `say`.
const SHIP_SAY = `require(${JSON.stringify(path.join(KIT, 'workflow', 'lib', 'say.js'))}).sayAs('ship')`;

/** The same call started without waiting, its numeric answer the exit code: the harness start handle. */
const startShipCall = (env, cwd, file, call, { detached = false } = {}) => start(
  process.execPath, shipCallArgv(file, call, 'exit'), { cwd, env, detached },
);

/** The same call started without waiting: the harness start handle. */
const startShip = (w, stage, args = [], { input = MESSAGE, detached = false } = {}) => start(
  process.execPath, [SHIP, ...(stage ? [stage] : []), ...args], {
    cwd: w.repo, env: w.env, input, detached,
  },
);

/** The order file's lines that are one of `names` (or start with one followed by a space). */
const orderOf = (w, ...names) => w.order().filter((l) => names.some((n) => l === n || l.startsWith(`${n} `)));

/** That `want` appear in the order file in that order: each line orderOf matches, read as the name it matched. */
const assertOrder = (w, want, why) => {
  const names = [...new Set(want)];
  const seen = orderOf(w, ...names).map((l) => names.find((n) => l === n || l.startsWith(`${n} `)));
  assert.deepStrictEqual(seen, want, `${why}, got: ${w.order().join(' | ')}`);
};

/** The index of the first order line that is `name` or starts with it and a space; -1 when none. */
const at = (w, name) => w.order().findIndex((l) => l === name || l.startsWith(`${name} `));

/** releaseAll for <version> in world <w>, each version its hooks ran for recorded; <env> over the world's. */
const releaseAllOf = (w, version, env = {}) => {
  const call = `({ releaseAll }) => {
    const seen = [];
    const code = releaseAll(process.cwd(), ${JSON.stringify(version)}, (v) => { seen.push(v); return 0; });
    return { code, seen };
  }`;
  const { answer, err } = shipCall({ ...w.env, ...env }, w.repo, 'releases.js', call);
  return { ...answer, err };
};

const headOf = (w, rev = 'HEAD') => w.git('rev-parse', rev).trim();

/** The sha `branch` names on the bare origin, null while it has none. */
const originHas = (w, branch) => {
  const res = spawnSync('git', ['--git-dir', w.origin, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`], { env: w.env, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
};

/** The subjects of `rev`'s history on the origin, newest first. */
const originSubjects = (w, rev = 'main') => gitIn(w.repo, w.env, '--git-dir', w.origin, 'log', rev, '--format=%s').split('\n').filter(Boolean);

/** The full message of `rev` on the origin. */
const originMessage = (w, rev = 'main') => gitIn(w.repo, w.env, '--git-dir', w.origin, 'log', '-1', rev, '--format=%B');

/** The message HEAD's commit stores, byte for byte. */
const storedMessage = (w, rev = 'HEAD') => {
  const raw = w.git('cat-file', 'commit', rev);
  return raw.slice(raw.indexOf('\n\n') + 2);
};

/** The fake gh's calls that start `...prefix`. */
const ghCallsOf = (w, ...prefix) => w.ghCalls().filter((c) => isCall(c, ...prefix));

/** `rel` changed in the tree, left for the ship to commit. */
const dirty = (w, rel = 'sub/note.md') => w.write(rel, `# ${rel}\n`);

/** The text of the ship's log, `.workkit/logs/ship.log`, null when none. */
const shipLog = (w) => {
  const file = path.join(w.repo, '.workkit', 'logs', 'ship.log');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
};

/** The ship's progress file, `.workkit/state/ship.json`, parsed; null when none. */
const progressOf = (w) => {
  const file = path.join(w.repo, '.workkit', 'state', 'ship.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
};

// The gate a gateHook runs: it notes its name, then holds until its open file is there.
const GATE = [
  "const fs = require('fs');",
  'const [name, open] = process.argv.slice(2);',
  'fs.appendFileSync(process.env.WORKKIT_CASE_SHIP_ORDER, `${name}\\n`);',
  `const end = Date.now() + ${SPAWN_TIMEOUT};`,
  `while (!fs.existsSync(open) && Date.now() < end) require(${JSON.stringify(PAUSE)}).pause(20);`,
].join('\n');

/** `file` of the world's own folder, beside its order file, as a hook's bash spells it. */
const beside = (file) => `"\${WORKKIT_CASE_SHIP_ORDER%order.txt}${file}"`;

/** A hook that notes `name`, then holds until openGate(w, name), bounded by the shared timeout. */
const gateHook = (w, name) => {
  fs.writeFileSync(path.join(w.dir, 'gate.js'), `${GATE}\n`);
  return `node ${beside('gate.js')} ${name} ${beside(`open-${name}`)}`;
};
const openGate = (w, name) => fs.writeFileSync(path.join(w.dir, `open-${name}`), '');

/** A hook that fails the first time it runs, noting `<name> failed`, and notes `name` and passes after. */
const failOnce = (w, name) => {
  const flag = beside(`failed-${name}`);
  return `if [ -e ${flag} ]; then ${w.note(name)}; else : > ${flag}; ${w.note(`"${name} failed"`)}; exit 1; fi`;
};

/** A hook noting `<name> <version> <tag> <previous tag>`, `<unset>` for each unset. */
const versionSeen = (w, name) => w.note(`"${name} \${WORKKIT_VERSION-<unset>} \${WORKKIT_TAG-<unset>} \${WORKKIT_PREVIOUS_TAG-<unset>}"`);

/** Every event of `events` noted by its own name, as hooks(w) wants. */
const noting = (...events) => (w) => Object.fromEntries(events.map((e) => [e, [w.note(e)]]));

/** The repo's root as git prints it, the spelling a shipped line names. */
const rootOf = (w) => w.git('rev-parse', '--show-toplevel').trim();

module.exports = {
  KIT, SHIP, CALLER, CHANGELOG, MESSAGE, SHIP_SAY,
  enabledWith, lines, passedIssue, commitWork, mkShipWorld, runShip, ship, startShip, shipCallArgv, shipCall, startShipCall, releaseAllOf, orderOf, assertOrder, at, headOf, originHas,
  originSubjects, originMessage, storedMessage, ghCallsOf, dirty, shipLog, progressOf, gateHook, openGate, failOnce,
  versionSeen, noting, rootOf,
};
