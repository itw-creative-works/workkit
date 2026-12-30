// The world of a test run that goes away (workflow/cloud/): a computer of its own whose clock, load and
// kept times the case sets, a small repo on the kit's runner, the home repo as a bare repo on the disk, the
// `gh` that says it is private, and a small server for the task's address. The server reads a start as the
// real one does, and starts the session's own program in a clone of the home repo, so nothing here talks
// to Anthropic or GitHub: a request to any other host throws in the program that makes it.
// Consumers: test/scripts/cloud/where.test.js, parcel.test.js and send.test.js, and test/scripts/workkit-cli/cloud-tests.test.js (kitWith alone).

const fs = require('fs');
const http = require('http');
const path = require('path');
const {
  mkTmp, seeded, run, start, SPAWN_TIMEOUT,
} = require('./harness');
const {
  NODE_DIR, SYSTEM_PATH, RUN_JS, jsPath, joinPath, nodeHomeEnv, nodeTempEnv, stubToolJs, handOverJs,
} = require('./platform');
const {
  initRepo, gitIn, writeAt, TESTER, FIXTURE_ORIGIN, OPT_IN_SHAPES,
} = require('./git-repo');
const { copyPackedCore } = require('./core-repo');
const { mkWorld: mkMachine, linesOfBoth, recorded, packaged } = require('./script-shell');
const { makeGhStub, ghCalls } = require('./gh-stub');
const {
  computer, onAccount, timesIn, keptIn,
} = require('./runner-world');
const { mkPluginCopy } = require('./plugin-copy');
const { SPINS, ended: hasEnded } = require('./supervise');

const KIT = path.join(__dirname, '..', '..');
const WHERE = path.join(KIT, 'workflow', 'cloud', 'where.js');

// What of the kit a run and a session load, as a plugin install holds it, made once for the run and copied once for the process,
// since nothing writes in it: each run sends its kit whole, and this one is a third of the files and a fifth of the bytes.
const copyKit = seeded((seed) => { mkPluginCopy(seed, { dirs: ['workflow', 'hooks', 'packages', 'defaults', '.github', 'package.json', '.gitignore'] }); }, { share: 'cloud-kit' });
let kitCopy = null;
const smallKit = () => {
  if (kitCopy === null) {
    kitCopy = mkTmp('cloud-kit-');
    copyKit(kitCopy);
  }
  return kitCopy;
};

// The repo the test runs go to, as the settings name it, and the one route `gh` is asked about it.
const HOME_REPO = 'owner/home';
const HOME_ROUTE = `GET repos/${HOME_REPO}`;
const TOKEN = 'a-token-for-nobody';

// A run waits for its session, a whole program of its own, so the two get more time than one program does: on a busy Windows a
// run of one short suite takes close to a minute. It stays under a case's own limit, so a run that hangs still shows its output.
const RUN_TIMEOUT = 1.5 * SPAWN_TIMEOUT;

// The processors of the world's computer, so its runs have three workers.
const PROCESSORS = 4;
const MINUTE_MS = 60 * 1000;
// How many times faster the computer's clock runs once the case hurries it: a minute in a tenth of a second.
const HURRY = 600;

/** <minutes> kept for each of <files>, as `times` holds a package's. */
const each = (files, minutes) => Object.fromEntries(files.map((file) => [file, minutes]));

/** The test script of the world's repo: the runner of its own `core` folder, which a session has without a download. */
const scriptIn = (dir, flags = '') => `node ${path.posix.relative(dir || '.', 'core/bin/workkit.js')} test${flags && ` ${flags}`}`;

const manifest = (name, dir, more = {}) => `${JSON.stringify({ name, private: true, scripts: { test: scriptIn(dir) }, ...more }, null, 2)}\n`;

/**
 * A suite at <rel>, one case per entry of <cases>: a name, or a name with `there` or `always`, where it skips. A case
 * writes `<name> <there|here>` to the world's `ran` file, with ` told` where the flag's variable reached it, then
 * fails where the world's `red` file holds those words.
 */
const suiteOf = (rel, cases) => `const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { test } = require('workkit-core/test');
const { out } = require('${path.posix.relative(path.posix.dirname(rel), 'world.json')}');
const WHERE = process.env.CLAUDE_CODE_REMOTE === 'true' ? 'there' : 'here';
const TOLD = process.env.WORKKIT_TEST_CLOUD === undefined ? '' : ' told';
const runs = (name) => () => {
  fs.appendFileSync(path.join(out, 'ran'), name + ' ' + WHERE + TOLD + '\\n');
  const red = fs.readFileSync(path.join(out, 'red'), 'utf8').split('\\n');
  assert.ok(!red.includes(name + ' ' + WHERE), 'red as the case asked');
};
${cases.map((one) => [one, null].flat()).map(([name, skips]) => {
    const skip = { there: "WHERE === 'there' && 'not on that machine'", always: "'on no machine'" }[skips] ?? 'false';
    return `test('${name}', { skip: ${skip} }, runs('${name}'));`;
  }).join('\n')}
`;

// The repo of one shape of files in one commit, the runner's package in its `core` folder.
const seedRepo = seeded((seed, files) => {
  copyPackedCore(path.join(seed, 'core'));
  // It names the packed files, which this repo tracks.
  fs.rmSync(path.join(seed, 'core', '.gitignore'), { force: true });
  initRepo(seed, { config: TESTER, origin: FIXTURE_ORIGIN });
  for (const [rel, text] of Object.entries(files)) writeAt(seed, rel, text);
  const env = gitEnv();
  gitIn(seed, env, 'add', '-A');
  gitIn(seed, env, 'commit', '-q', '-m', 'init');
}, { share: 'cloud-repo' });

// The home repo: one commit on `main`, and beside its branches two a part's branch can hold, `started`, an empty file, as a
// session's first push has it, and `garbled`, a result that is no JSON.
const HOME_COMMITS = {
  'refs/heads/main': ['README.md', 'home\n'],
  'refs/fixture/started': ['started', ''],
  'refs/fixture/garbled': ['result.json', '<html>\n'],
};
const seedHome = seeded((seed) => {
  const work = initRepo(mkTmp('cloud-home-work-'), { config: TESTER });
  const env = gitEnv();
  initRepo(seed, { bare: true });
  for (const [ref, [file, text]] of Object.entries(HOME_COMMITS)) {
    writeAt(work, file, text);
    gitIn(work, env, 'add', '-A');
    gitIn(work, env, 'commit', '-q', '-m', file);
    gitIn(work, env, 'push', '-q', seed, `HEAD:${ref}`);
    fs.rmSync(path.join(work, file));
  }
}, { share: 'cloud-home' });

/** The env of the world's own git calls, a home of their own under it. */
const gitEnv = () => nodeHomeEnv(mkTmp('cloud-git-home-'), { PATH: process.env.PATH });

/**
 * A preload for each program of the world's computer: the load it reads (`WORKKIT_CASE_LOAD`, per core), as many
 * processors as it says it has, nodejs.org's list of versions, the running Node its newest (none where
 * `WORKKIT_CASE_NODES` is `none`), a disk that is full for a temp folder or a file whose name starts with `WORKKIT_CASE_FULL`, and in <out>:
 * `clock`, how the clock goes on from the moment written there; `nap`, the same once the next look at the home repo is answered,
 * and the way there, <remote>, gone with it; `halt`, a TERM at the first run that reads what an earlier one left; and `heard`, a
 * line for each signal a program took itself. A request to any other host throws.
 */
const preloadFor = (dir, out, remote) => {
  const [clock, nap, halt, heard] = ['clock', 'nap', 'halt', 'heard'].map((name) => path.join(out, name));
  const file = path.join(dir, 'cloud-computer.js');
  fs.writeFileSync(file, [
    "const fs = require('fs');",
    "const os = require('os');",
    'const { cpus } = os;',
    'const cores = () => os.availableParallelism();',
    "os.loadavg = () => [Number(process.env.WORKKIT_CASE_LOAD || '0') * cores(), 0, 0];",
    'os.cpus = () => { const real = cpus(); return Array.from({ length: cores() }, (_, i) => real[i % real.length]); };',
    "require('module').syncBuiltinESMExports();",
    'const nodes = [{ version: process.version, date: "2026-01-01", files: ["linux-x64"], lts: "Fixture" }];',
    'const { fetch } = globalThis;',
    "const refuse = (to) => { throw new Error('the suite reached ' + to); };",
    'globalThis.fetch = async (to, init) => {',
    '  const { hostname } = new URL(String(to.url ?? to));',
    "  if (hostname === 'nodejs.org' && process.env.WORKKIT_CASE_NODES !== 'none') return Response.json(nodes);",
    "  return hostname === '127.0.0.1' ? fetch(to, init) : refuse(hostname);",
    '};',
    "const https = require('https');",
    "https.request = (to) => refuse(String(to.hostname ?? to));",
    'https.get = https.request;',
    "for (const [name, syscall] of [['mkdtempSync', 'mkdtemp'], ['writeFileSync', 'write']]) {",
    '  const own = fs[name];',
    '  fs[name] = (at, ...rest) => {',
    "    if (process.env.WORKKIT_CASE_FULL && require('path').basename(String(at)).startsWith(process.env.WORKKIT_CASE_FULL)) {",
    "      throw Object.assign(new Error(`ENOSPC: no space left on device, ${syscall}`), { code: 'ENOSPC', syscall });",
    '    }',
    '    return own(at, ...rest);',
    '  };',
    '}',
    'const { readFileSync } = fs;',
    'fs.readFileSync = (file, ...rest) => {',
    `  if (String(file).endsWith('.done') && process.listenerCount('SIGTERM') > 0 && fs.existsSync(${jsPath(halt)})) {`,
    `    fs.unlinkSync(${jsPath(halt)});`,
    "    process.emit('SIGTERM', 'SIGTERM');",
    '  }',
    '  return readFileSync(file, ...rest);',
    '};',
    'const { emit } = process;',
    'process.emit = (name, ...rest) => {',
    '  const answer = emit.call(process, name, ...rest);',
    `  if (/^SIG(?:INT|TERM)$/.test(name)) fs.appendFileSync(${jsPath(heard)}, name + '\\n');`,
    '  return answer;',
    '};',
    'const now = Date.now.bind(Date);',
    'let passed = null;',
    'let looked = 0;',
    "const children = process.getBuiltinModule('child_process');",
    'const { spawn } = children;',
    'children.spawn = (...call) => {',
    '  const child = spawn(...call);',
    // Windows' launch has each word in quotes.
    `  if ([call[1]].flat().some((word) => /^"?ls-remote"?$/.test(word)) && fs.existsSync(${jsPath(nap)})) {`,
    "    child.once('exit', () => {",
    `      fs.unlinkSync(${jsPath(remote)});`,
    `      fs.renameSync(${jsPath(nap)}, ${jsPath(clock)});`,
    '      looked = 0;',
    '    });',
    '  }',
    '  return child;',
    '};',
    'Date.now = () => {',
    '  const at = now();',
    '  if (passed === null && at - looked > 10) {',
    '    looked = at;',
    `    if (fs.existsSync(${jsPath(clock)})) passed = JSON.parse(readFileSync(${jsPath(clock)}, 'utf8'));`,
    '  }',
    '  return passed === null ? at : at + passed.slept + (at - passed.from) * passed.faster;',
    '};',
    '',
  ].join('\n'));
  return `--require ${jsPath(file)}`;
};

/**
 * The repo's .npmrc, by which an install in a session asks no registry, and npm starts each script there on a computer of the
 * case's own, since a session hands on no variable: its account is not that of the person who runs the suite, and its clock
 * goes <faster> times as fast. <dir> holds the preload.
 */
const npmrcFor = (dir, faster) => {
  const clock = path.join(dir, 'session-clock.js');
  fs.writeFileSync(clock, [
    'for (const [of, now] of [[Date, Date.now], [performance, performance.now.bind(performance)]]) {',
    '  const from = now();',
    `  of.now = () => from + (now() - from) * ${faster};`,
    '}',
    '',
  ].join('\n'));
  return `offline=true\npackage-lock=false\nupdate-notifier=false\nnode-options=${computer().NODE_OPTIONS} --require ${jsPath(clock)}\n`;
};

/** The settings of an `afterCloudTest` that runs <command>. */
const hooksOf = (command) => ({ afterCloudTest: [{ command }] });
/** A hook that adds a line to the world's file `hook`: the sessions it is told of, and the branches the home repo has then. */
const TELLING_HOOK = hooksOf('node "$WORKKIT_CASE_HOOK"');
const HOOK_PROGRAM = [
  `const { execFileSync } = require(${jsPath(RUN_JS)});`,
  "const refs = execFileSync('git', ['--git-dir', process.env.WORKKIT_HOME_REMOTE, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'], { encoding: 'utf8' });",
  "require('fs').appendFileSync(require('path').join(__dirname, 'hook'), JSON.stringify({ sessions: process.env.WORKKIT_CLOUD_SESSIONS, branches: refs.split('\\n').filter(Boolean) }) + '\\n');",
  '',
].join('\n');

// A second provider as one more file of the kit: its machines are the sessions the task's address starts, under names of its own.
const OTHER_CLOUD = [
  'module.exports = {',
  "  title: 'the other cloud',",
  '  fault: async () => null,',
  '  kept: () => null,',
  '  startMs: 60000,',
  '  start: (texts) => Promise.all(texts.map(async (text) => {',
  "    await fetch(process.env.WORKKIT_CASE_ADDRESS, { method: 'POST', headers: JSON.parse(process.env.WORKKIT_CASE_HEADERS), body: JSON.stringify({ text }) });",
  "    const id = `machine-${text.split(' ')[1].split('/')[0]}`;",
  '    return { session: { id, url: `https://other.invalid/${id}` } };',
  '  })),',
  '};',
  '',
].join('\n');
/** A kit as smallKit's with one more provider in it, <text> under <name>. */
const kitWith = (name, text) => {
  const kit = mkTmp('cloud-kit-more-');
  copyKit(kit);
  writeAt(kit, `workflow/cloud/providers/${name}.js`, text);
  return kit;
};
/** One with that second provider, as `other`. */
const kitWithOther = () => kitWith('other', OTHER_CLOUD);

// What the task's address answers a start: a session that runs the part, one that never starts, one that pushes its first
// branch and never ends, one whose result is no JSON, no answer at all, and a refusal.
const RUNS = { opens: 'program' };
const NEVER_STARTS = { opens: null };
const NEVER_ENDS = { opens: 'started' };
const GARBLES = { opens: 'garbled' };
const HANGS = { hangs: true };
const refuses = (status, headers = {}) => ({ status, headers });

/** Why the real address would refuse <req>, as its status, or null. */
const faultOf = ({ method, headers }) => {
  if (headers.authorization !== `Bearer ${TOKEN}`) return 401;
  return method === 'POST' && headers['anthropic-version'] === '2023-06-01' && /^application\/json\b/.test(headers['content-type'] ?? '') ? null : 400;
};

/** A run's streams and its sessions' own output, for an assertion's message. */
const said = (res) => `got: ${res.code} ${res.out} ${res.err}\nthe sessions: ${res.sessions}`;

/**
 * A computer with one repo, and the home repo and the task beside it. `suites` holds each suite's path, at the root or under
 * `packages/<name>/`, to its cases (suiteOf); `files` more of the repo's one commit; `times` each package's kept times by its
 * name, `fixture` the root, in minutes; `cloud` and `hooks` this computer's settings; `answers(part)` what the task answers it,
 * RUNS unless given, and `onStart` is called before each answer; `hasTask` whether this computer holds the task file; `isPrivate` what `gh`
 * says of the home repo; `kit` the kit that runs here and is sent, smallKit's unless given; `fasterThere` how fast a session's clock is.
 * @param {{suites: object, files?: object, times?: object, cloud?: object, hooks?: object, answers?: function(number): object, onStart?: function({run: string, index: number}): void, hasTask?: boolean, isPrivate?: boolean, kit?: string, fasterThere?: number}} opts
 * @returns {Promise<object>} `call` starts a run and `test` runs one to its end; `red(...)` sets which cases fail, `<name> <there|here>`;
 *   `kept(name)` the times kept here of a package's suites, `keptRuns()` those of whole runs by the package's folder; `endsThere()` the runner's file each session sent back; `branches()` the home repo's; `starts` the parts started; `asks()` what `gh` was asked about it; `hourStarts()`; `hurry()` the clock; `vanish()` the
 *   way to the home repo, `reach()` it back, `isReached()`; `nap(ms)`, `haltNext()` and `hasHeard(signal)` (preloadFor); `sessionsEnd()`; `end()` once the case is over
 */
const cloudWorld = async ({
  suites, files = {}, times = {}, cloud = {}, hooks = {}, answers = () => RUNS, onStart = () => {}, hasTask = true, isPrivate = true, kit = smallKit(), fasterThere = 1,
}) => {
  const machine = mkMachine();
  const home = path.join(machine.root, 'home');
  const out = path.join(machine.root, 'out');
  const repo = mkTmp('cloud-repo-');
  const bare = path.join(machine.root, 'home.git');
  // The way to it from this computer, which a session does not take.
  const remote = path.join(machine.root, 'way-home.git');
  // Whole at once, since a program may look for it meanwhile.
  const setClock = (name, goesOn) => {
    const file = path.join(out, name);
    fs.writeFileSync(`${file}.new`, JSON.stringify({ from: Date.now(), slept: 0, faster: 0, ...goesOn }));
    fs.renameSync(`${file}.new`, file);
  };
  fs.mkdirSync(out);
  seedHome(bare);
  const reach = () => fs.symlinkSync(bare, remote, 'junction');
  reach();
  const packages = [...new Set(Object.keys(suites).map((rel) => rel.match(/^packages\/([^/]+)\//)?.[1]).filter(Boolean))];
  seedRepo(repo, {
    'package.json': manifest('fixture', '', { devDependencies: { 'workkit-core': 'file:core' }, ...(packages.length > 0 ? { workspaces: ['packages/*'] } : {}) }),
    ...Object.fromEntries(packages.map((name) => [`packages/${name}/package.json`, manifest(name, `packages/${name}`)])),
    '.gitignore': 'node_modules/\n.env\n',
    '.workkit/settings.json': OPT_IN_SHAPES.current,
    'app.js': 'one\n',
    ...Object.fromEntries(Object.entries(suites).map(([rel, cases]) => [rel, suiteOf(rel, cases)])),
    ...files,
  });
  // As npm leaves it here; a session's own install makes it there.
  fs.mkdirSync(path.join(repo, 'node_modules'));
  fs.symlinkSync(path.join(repo, 'core'), path.join(repo, 'node_modules', 'workkit-core'), 'junction');
  // New and not committed, so a suite there finds the folder only where a new file goes up as well.
  writeAt(repo, 'world.json', JSON.stringify({ out }));
  writeAt(repo, '.npmrc', npmrcFor(machine.root, fasterThere));
  const setRed = (...cases) => fs.writeFileSync(path.join(out, 'red'), cases.join('\n'));
  setRed();
  for (const [name, minutes] of Object.entries(times)) {
    const kept = Object.fromEntries(Object.entries(minutes).map(([suite, taken]) => [suite, taken * MINUTE_MS]));
    writeAt(timesIn(home), `${name}.json`, JSON.stringify(kept));
  }
  const runTimes = path.join(path.dirname(timesIn(home)), 'run-times.json');

  const starts = [];
  const sessions = [];
  // A session as the task's prompt has it: the home repo cloned, the sent branch in a folder of its own, its program there.
  const openSession = ({ run: id, index, of }) => {
    const dir = mkTmp('cloud-session-');
    const [own, tmp, clone, at] = ['own', 'tmp', 'clone', 'run'].map((name) => path.join(dir, name));
    for (const folder of [own, tmp]) fs.mkdirSync(folder);
    const env = nodeTempEnv(tmp, nodeHomeEnv(own, { PATH: joinPath(NODE_DIR, SYSTEM_PATH), LANG: 'C.UTF-8', CLAUDE_CODE_REMOTE: 'true' }));
    gitIn(dir, env, 'clone', '-q', bare, clone);
    gitIn(clone, env, 'fetch', '-q', 'origin', `workkit-test/${id}`);
    gitIn(clone, env, 'worktree', 'add', '-q', '--detach', at, 'FETCH_HEAD');
    sessions.push(start(process.execPath, [path.join(at, 'kit', 'workflow', 'cloud', 'session.js'), id, `${index}/${of}`], { cwd: clone, env, timeout: RUN_TIMEOUT }));
  };
  const answer = (req, body, res) => {
    const say = (status, value, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(value));
    };
    const part = /^(\S+) (\d+)\/(\d+)$/.exec(faultOf(req) === null ? JSON.parse(body).text : '');
    if (part === null) return say(faultOf(req) ?? 400, { error: { message: 'refused' } });
    const [, id, index, of] = part;
    const {
      status = 200, headers, opens, hangs,
    } = answers(Number(index));
    starts.push(`${index}/${of}`);
    onStart({ run: id, index: Number(index) });
    if (hangs) return undefined;
    if (status !== 200) return say(status, { error: { message: 'refused' } }, headers);
    const session = `session_0${index}`;
    say(200, { type: 'routine_fire', claude_code_session_id: session, claude_code_session_url: `https://claude.ai/code/${session}` });
    if (opens === 'program') openSession({ run: id, index, of });
    else if (opens) gitIn(bare, gitEnv(), 'update-ref', `refs/heads/claude/workkit-test-${id}-${index}`, `refs/fixture/${opens}`);
    return undefined;
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8').on('data', (chunk) => { body += chunk; }).on('end', () => answer(req, body, res));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const stopServer = () => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });

  const gh = makeGhStub({ list: [], api: { [HOME_ROUTE]: { body: { full_name: HOME_REPO, private: isPrivate } } } });
  const saveSettings = (settings, dir = machine.workflowHome) => writeAt(dir, 'settings.json', `${JSON.stringify(settings)}\n`);
  const address = `http://127.0.0.1:${server.address().port}/v1/claude_code/routines/trig_fixture/fire`;
  const settings = {
    site: { repo: HOME_REPO }, tests: { cloud: { when: 'always', ...cloud } }, hooks,
  };
  const saveTask = (dir = machine.workflowHome) => {
    const file = path.join(dir, 'cloud', 'test-task.json');
    writeAt(dir, path.join('cloud', 'test-task.json'), `${JSON.stringify({ url: address, token: TOKEN })}\n`);
    fs.chmodSync(path.dirname(file), 0o700);
    fs.chmodSync(file, 0o600);
    return file;
  };
  saveSettings(settings);
  const task = hasTask ? saveTask() : null;

  const hook = path.join(out, 'hook.js');
  fs.writeFileSync(hook, HOOK_PROGRAM);
  const account = onAccount(home, PROCESSORS);
  const options = `${account.NODE_OPTIONS} ${preloadFor(machine.root, out, remote)}`;
  const env = nodeTempEnv(machine.tmp, {
    ...machine.env,
    ...account,
    HOME: home,
    WORKKIT_USER_DIR: machine.workflowHome,
    PATH: joinPath(gh.binDir, NODE_DIR, SYSTEM_PATH),
    NODE_OPTIONS: options,
    // An npm started here reads the sessions' .npmrc too, and takes this before what that says.
    npm_config_node_options: options,
    WORKKIT_HOME_REMOTE: remote,
    // Each look at the home repo starts two gits, so they are not put closer than a wait is long.
    WORKKIT_CLOUD_POLL_INTERVAL: '200',
    WORKKIT_CASE_HOOK: hook,
    WORKKIT_CASE_ADDRESS: address,
    WORKKIT_CASE_HEADERS: JSON.stringify({ Authorization: `Bearer ${TOKEN}`, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }),
    CLAUDECODE: '1',
  });

  const linesIn = (name) => {
    const file = path.join(out, name);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  };
  /**
   * `npm test -- <words>` in the package folder <dir>, started with no npm run, as under a supervisor, so nothing of it is
   * detached; <vars> over the world's env. `ended()` resolves the run: its code and streams, its `lines`, the `cloud` ones
   * among them, the cases that `ran`, sorted, the suite `record` and the package record's lines (`packaged`); `isOver()` asks
   * whether it has. With `isBeside` another run is going, whose cases that ran stand.
   */
  const call = (words = '', { dir = '', vars = {}, isBeside = false } = {}) => {
    if (!isBeside) fs.rmSync(path.join(out, 'ran'), { force: true });
    const folder = path.join(repo, dir);
    const file = path.join(folder, 'package.json');
    const script = JSON.parse(fs.readFileSync(file, 'utf8')).scripts.test;
    const started = start(process.execPath, [path.join(kit, 'workflow', 'script-shell.js'), '-c', `${script}${words && ` ${words}`}`], {
      cwd: folder,
      timeout: RUN_TIMEOUT,
      env: {
        ...env, WORKKIT_SUPERVISED: '1', npm_lifecycle_event: 'test', npm_lifecycle_script: script, npm_package_json: file, ...vars,
      },
    });
    const ended = async () => {
      const { status } = await started.done;
      const res = { code: status, out: started.stdout(), err: started.stderr() };
      const lines = linesOfBoth(res);
      return {
        ...res,
        lines,
        cloud: lines.filter((line) => line.startsWith('cloud: ')),
        ran: linesIn('ran').sort(),
        record: recorded(machine, repo),
        packaged: packaged(machine, repo),
        sessions: sessions.map((session) => session.output()).join('\n'),
      };
    };
    return {
      pid: started.pid, output: started.output, ended, isOver: () => hasEnded(started.child),
    };
  };

  return {
    repo, kit, out, home, machine, env, bare, gh, task, settings, starts, stopServer, saveSettings, saveTask, linesIn, call,
    test: (words, opts) => call(words, opts).ended(),
    red: setRed,
    write: (rel, text) => writeAt(repo, rel, text),
    // How many minutes the last whole green run of each package folder took here; the file that says so.
    lastTook: (minutes) => {
      writeAt(path.dirname(runTimes), path.basename(runTimes), JSON.stringify(Object.fromEntries(Object.entries(minutes).map(([dir, taken]) => [path.join(repo, dir), taken * MINUTE_MS]))));
      return runTimes;
    },
    kept: (name = 'fixture') => keptIn(home, name),
    keptRuns: () => {
      const runs = fs.existsSync(runTimes) ? JSON.parse(fs.readFileSync(runTimes, 'utf8')) : {};
      return Object.fromEntries(Object.entries(runs).map(([dir, ms]) => [path.relative(repo, dir), ms]));
    },
    // Read from the home repo's commits, which stand there once their branches are gone.
    endsThere: () => {
      const git = (...args) => gitIn(bare, gitEnv(), ...args);
      return git('cat-file', '--batch-all-objects', '--batch-check=%(objecttype) %(objectname)').split('\n')
        .flatMap((line) => line.match(/^commit (\S+)/)?.[1] ?? [])
        .filter((commit) => git('ls-tree', '--name-only', commit).split('\n').includes('ends'))
        .map((commit) => git('show', `${commit}:ends`));
    },
    // How many starts of the last hour are counted here; none where the file is not there.
    hourStarts: () => {
      const file = path.join(path.dirname(timesIn(home)), 'cloud-starts.json');
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).length : 0;
    },
    asks: () => ghCalls(gh).filter((argv) => argv.some((word) => word.includes(HOME_REPO))),
    branches: () => gitIn(bare, gitEnv(), 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').filter(Boolean),
    hurry: () => setClock('clock', { faster: HURRY }),
    nap: (ms) => setClock('nap', { slept: ms }),
    reach,
    isReached: () => fs.existsSync(remote),
    vanish: () => fs.unlinkSync(remote),
    haltNext: () => fs.writeFileSync(path.join(out, 'halt'), ''),
    hasHeard: (signal) => linesIn('heard').includes(signal),
    sessionsEnd: () => Promise.all(sessions.map((session) => session.done)),
    end: async () => {
      // A session ends by itself soon after its result is up; its own bound ends one that hangs.
      await Promise.allSettled(sessions.map((session) => session.done));
      await stopServer();
    },
  };
};

/** The JS of a stand-in in <w> that waits, and what the case holds of it: `isGoing()` once it came there, until `release()`. */
const heldIn = (w, name) => {
  const [came, goes] = ['came', 'goes'].map((at) => path.join(w.out, `${name}-${at}`));
  const waits = [
    `require('fs').writeFileSync(${jsPath(came)}, '');`,
    `${SPINS} { if (require('fs').existsSync(${jsPath(goes)})) break; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); }`,
  ].join('\n');
  return { waits, isGoing: () => fs.existsSync(came), release: () => fs.writeFileSync(goes, '') };
};

/** A push to <w>'s home repo held there, as a slow network holds one (heldIn). */
const holdPush = (w) => {
  const push = heldIn(w, 'push');
  stubToolJs(path.join(w.bare, 'hooks'), 'pre-receive', push.waits);
  return push;
};

/** The PATH of a `gh` ahead of <w>'s own that runs <source> when it is asked about the home repo, then answers as that one: something that happens once the run began and before its code is taken. */
const ghDoing = (w, source) => {
  const bin = mkTmp('cloud-gh-');
  stubToolJs(bin, 'gh', [
    `if (process.argv.some((word) => word.includes(${JSON.stringify(HOME_REPO)}))) {\n${source}\n}`,
    handOverJs(path.join(w.gh.binDir, 'gh')),
  ].join('\n'));
  return joinPath(bin, w.env.PATH);
};

/** One that writes <text> to the repo's file <rel> then. */
const editingGh = (w, rel, text) => ghDoing(w, `require('fs').writeFileSync(${jsPath(path.join(w.repo, rel))}, ${JSON.stringify(text)});`);

/** One that is held then (heldIn), and its `PATH`. */
const holdAsk = (w) => {
  const ask = heldIn(w, 'ask');
  return { ...ask, PATH: ghDoing(w, ask.waits) };
};

/**
 * A full run of <w>'s repo sent off by sendRun itself, in one part, under <limits> of the case's own, so no limit is waited for:
 * how many parts were taken in, and the lines it said. <edits>, each path's text, are written once the code is taken and before it is sent.
 * @param {object} w cloudWorld's
 * @param {{push?: number, start?: number, hook?: number}} limits milliseconds
 * @param {object} [edits]
 * @returns {Promise<{taken: number, lines: string[]}>}
 */
const sentAlone = async (w, limits, edits = {}) => {
  const program = [
    `const { sendRun } = require(${jsPath(path.join(w.kit, 'workflow', 'cloud', 'send.js'))});`,
    `const { codeId, diskTree } = require(${jsPath(path.join(w.kit, 'workflow', 'lib', 'tree-hash.js'))});`,
    'const [root, script, limits, edits] = JSON.parse(process.argv[1]);',
    'const code = diskTree(root);',
    "const tree = codeId(root, '', code);",
    "for (const [rel, text] of Object.entries(edits)) require('fs').writeFileSync(require('path').join(root, rel), text);",
    `const plan = { of: 1, times: null, limit: ${MINUTE_MS}, node: process.version, provider: 'claude' };`,
    "const rest = { head: { id: 'an-id' }, take: () => null };",
    'const { signal: stop } = new AbortController();',
    "sendRun({ root, pkg: '', script, code, tree, plan, rest, stop, limits }).then(({ parts }) => process.stdout.write('\\ntaken ' + parts + '\\n'));",
  ].join('\n');
  const script = scriptIn('');
  const sent = start(process.execPath, ['-e', program, JSON.stringify([w.repo, script, limits, edits])], { cwd: w.repo, env: { ...w.env, npm_lifecycle_script: script } });
  await sent.done;
  const lines = sent.output().split('\n').filter(Boolean);
  return { taken: Number(lines.find((line) => line.startsWith('taken '))?.slice('taken '.length)), lines };
};

// planOf asked for each of argv[1]'s runs in turn, in one process: each under its own variables (null unset) and at its own
// time, `ago` minutes back; the lines the kit says meanwhile kept beside each answer.
const PLANS = [
  "const fs = require('fs');",
  "const { mock } = require('node:test');",
  `const { planOf } = require(${jsPath(WHERE)});`,
  '(async () => {',
  '  const answers = [];',
  '  for (const { root, pkg, script, vars, ago } of JSON.parse(process.argv[1])) {',
  '    const own = { ...process.env };',
  '    for (const [name, value] of Object.entries(vars)) if (value === null) delete process.env[name]; else process.env[name] = value;',
  '    let said = "";',
  '    const hear = (text) => { said += text; return true; };',
  '    const { writeSync } = fs;',
  '    const heard = [',
  "      mock.method(fs, 'writeSync', (fd, text, ...rest) => (fd === 1 || fd === 2 ? hear(text) && Buffer.byteLength(text) : writeSync(fd, text, ...rest))),",
  "      mock.method(process.stdout, 'write', hear), mock.method(process.stderr, 'write', hear),",
  '    ];',
  `    if (ago > 0) mock.timers.enable({ apis: ['Date'], now: Date.now() - ago * ${MINUTE_MS} });`,
  '    try {',
  '      answers.push({ plan: await planOf(root, pkg, script), lines: null });',
  '    } finally {',
  '      for (const one of heard) one.mock.restore();',
  '      mock.timers.reset();',
  '      for (const name of Object.keys(process.env)) delete process.env[name];',
  '      Object.assign(process.env, own);',
  '    }',
  "    answers.at(-1).lines = said.split('\\n').filter(Boolean);",
  '  }',
  '  process.stdout.write(JSON.stringify(answers));',
  '})();',
].join('\n');

/**
 * Where each of <asks> goes on <w>'s computer (planOf): its answer and the lines it said.
 * @param {object} w cloudWorld's
 * @param {Array<{dir?: string, words?: string, flags?: string, root?: string, vars?: object, ago?: number}>} asks `dir` the package's
 *   folder, none for a root run; `words` what is typed after `npm test --`; `flags` the script's own; `ago` how many minutes back it is asked
 * @returns {Array<{plan: object|null, lines: string[]}>}
 */
const plansOf = (w, asks) => {
  const given = asks.map(({
    dir = '', words = '', flags = '', root = w.repo, vars = {}, ago = 0,
  }) => {
    const own = scriptIn(dir, flags);
    const isRoot = dir === '' && words === '';
    return {
      root, pkg: isRoot ? '' : dir || '.', script: `${own}${words && ` ${words}`}`, vars: { npm_lifecycle_script: own, ...vars }, ago,
    };
  });
  const res = run(process.execPath, ['-e', PLANS, JSON.stringify(given)], { env: w.env });
  if (res.status !== 0) throw new Error(`planOf: ${res.output}`);
  return JSON.parse(res.stdout);
};

module.exports = {
  cloudWorld, each, plansOf, sentAlone, said, hooksOf, TELLING_HOOK, editingGh, holdAsk, holdPush, gitEnv,
  RUNS, NEVER_STARTS, NEVER_ENDS, GARBLES, HANGS, refuses, smallKit, kitWith, kitWithOther, HOME_ROUTE, MINUTE_MS,
};
