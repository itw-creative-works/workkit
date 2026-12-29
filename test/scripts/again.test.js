// Tests for what a test run in a Claude session need not do again (workflow/lib/again.js, with seal.js and code-files.js), its
// rules asked in this process: which earlier run stands for the next one, what of the code, of the seal or of how that run went
// keeps it from it, and what a root run goes on with. No suite is started: `green` and `rootRun` are what npm's script shell
// does around one. That it does so is test-again.test.js's and test-resume.test.js's, end to end.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
const {
  describe, test, before, mkTmp, mock,
} = require('../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, SYSTEM_PATH, joinPath, skipWithoutModes,
} = require('../lib/platform');
const { repoSeed, writtenDown } = require('../lib/script-shell');
const { scratchWorkflowHome } = require('../lib/workflow-home');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { OPTED_IN, PRIVATE } = require('../lib/rerun-world');
const {
  answered, watched, takeBack, goOn,
} = require('../../workflow/lib/again');
const { differing, sealParts } = require('../../workflow/lib/seal');
const { narrowedTo } = require('../../workflow/lib/narrowed');
const { pkgHolds, writePkgRecord } = require('../../workflow/lib/records');
const { treeId } = require('../../workflow/lib/tree-hash');
const { codeOf } = require('../../workflow/lib/code-files');
const {
  begin, markRun, doneSuites, calledAlike,
} = require('../../packages/core/test/lib/done-suites.js');

const SETTINGS = '.workkit/settings.json';
const SCRIPT = 'workkit test';
const [A, B, C, D, E] = ['a', 'b', 'c', 'd', 'e'].map((name) => `test/${name}.test.js`);
const IGNORED = 'scratch/x.test.js';

// A repo whose package.json names a built folder or file in each field that can, all of them ignored by git, as is the
// folder scratch/ with a suite and a package of its own.
const onePackage = repoSeed({
  scripts: { test: SCRIPT },
  files: ['dist'],
  main: 'out/main.js',
  bin: { tool: 'programs/tool.js', cli: 'cli.js' },
  exports: { '.': { require: './cjs/index.js' } },
}, {
  ...OPTED_IN,
  '.gitignore': ['node_modules/', 'dist', 'out/', 'programs/', 'cjs/', 'coverage/', 'scratch/', 'local.json', '*.log', '.DS_Store', ''].join('\n'),
  ...Object.fromEntries([A, B, C, D, E].map((file) => [file, ''])),
  'cli.js': '',
  'lib/index.js': '',
  'lib/part/index.js': '',
  'node_modules/.package-lock.json': '{ "packages": { "node_modules/x": { "version": "1.0.0" } } }\n',
  'dist/deep/built.js': 'one\n',
  'out/main.js': 'one\n',
  'programs/tool.js': 'one\n',
  'cjs/index.js': 'one\n',
  'coverage/run.json': 'one\n',
  'local.json': 'one\n',
  'debug.log': 'one\n',
  '.DS_Store': 'one\n',
  [IGNORED]: '',
  'scratch/pkg/package.json': { name: 'pkg', scripts: { test: SCRIPT } },
});

// Workspace packages a, b and c, a depending on b alone, each handing on a built dist/ that git ignores.
const member = (name, more = {}) => ({
  [`packages/${name}/package.json`]: { name, version: '1.0.0', files: ['dist'], ...more },
  [`packages/${name}/dist/index.js`]: 'one\n',
});
const threePackages = repoSeed({ private: true, workspaces: ['packages/*'], scripts: { test: SCRIPT } }, {
  ...OPTED_IN,
  '.gitignore': 'dist/\n',
  ...member('a', { scripts: { test: SCRIPT }, dependencies: { b: '1.0.0' } }),
  [`packages/a/${A}`]: '',
  ...member('b'),
  ...member('c'),
});

// This process's environment less what the run it is in set, its PATH the node's folder and the system's alone; the session of
// a world is laid over it.
const OWN = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:WORKKIT_.*|CI|NODE_OPTIONS|PATH)$/i.test(name))),
  PATH: joinPath(NODE_DIR, SYSTEM_PATH),
};

// How long after a write a run must begin for the write to be before it, a disk's stamp being up to 20 ms behind the clock.
const CLOCK_MS = 25;

/** A copy of <copy>'s repo, opted in, with a machine folder and a Claude session of its own; `write(rel, text)` writes a file of it. */
const world = (copy = onePackage) => {
  const { workflowHome, env } = scratchWorkflowHome('again-home-');
  const repo = copy();
  const ids = new Map();
  return {
    repo,
    workflowHome,
    session: { ...OWN, ...env, CLAUDECODE: '1', TERM: 'xterm', npm_lifecycle_script: SCRIPT },
    // Each package's id, taken once, and anew once app.js is written, the one file of the code a case edits.
    ids,
    write: (rel, text) => {
      if (rel === 'app.js') ids.clear();
      fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
      fs.writeFileSync(path.join(repo, rel), text);
    },
  };
};

const takeEnv = (env) => {
  for (const name of Object.keys(process.env)) delete process.env[name];
  for (const [name, value] of Object.entries(env)) if (value !== undefined) process.env[name] = value;
};

/**
 * What <ask> answers in the session of <w>, <vars> over it, and the lines the kit says meanwhile. The rules read the
 * environment and the Node version of the process they run in, and say their lines straight to its stderr's descriptor, so
 * this process stands in for theirs and gets its own back: a node for each question is what these cases are here to save.
 */
const inSession = async (w, { vars = {}, node = process.version }, ask) => {
  const own = { ...process.env };
  const { version } = process;
  const { writeSync } = fs;
  const said = [];
  takeEnv({ ...w.session, ...vars });
  Object.defineProperty(process, 'version', { value: node, configurable: true });
  const heard = mock.method(fs, 'writeSync', (fd, bytes, ...rest) => {
    if (fd !== 2) return writeSync(fd, bytes, ...rest);
    said.push(String(bytes));
    return bytes.length;
  });
  try {
    const answer = await ask();
    return { answer, lines: said.join('').split('\n').filter(Boolean) };
  } finally {
    heard.mock.restore();
    Object.defineProperty(process, 'version', { value: version, configurable: true });
    takeEnv(own);
  }
};

const idIn = (w, pkg) => {
  if (!w.ids.has(pkg)) w.ids.set(pkg, treeId(w.repo, pkg));
  return w.ids.get(pkg);
};
const scriptOf = (words) => `${SCRIPT}${words && ` ${words}`}`;

/**
 * A green run of <words> in the package <pkg>, as the script shell records it, and the lines it says: `during()` is what
 * happens while it goes, `skips` the cases it tells it skipped, null for a runner that tells none.
 */
const green = async (w, words, {
  pkg = '.', during = () => {}, skips = 0, ...session
} = {}) => {
  await sleep(CLOCK_MS);
  const { lines } = await inSession(w, session, async () => {
    const script = scriptOf(words);
    const from = Date.now();
    const tree = idIn(w, pkg);
    const watch = watched(w.repo, pkg, script, from);
    during();
    const told = process.env.WORKKIT_TEST_SKIPS;
    if (told && skips !== null) fs.writeFileSync(told, `${skips}\n`);
    watch.close();
    await writePkgRecord(w.repo, tree, pkg, narrowedTo(path.join(w.repo, pkg), script).paths, watch.mark());
  });
  return lines;
};

/** Whether the run of <words> in the package <pkg> is answered, and the lines it says. */
const asks = (w, words, { pkg = '.', ...session } = {}) => inSession(w, session, () => answered(w.repo, pkg, scriptOf(words)));

/** Whether the proof guard reads <file> of <pkg> as green. */
const isProved = async (w, file, pkg = '.') => (await inSession(w, {}, () => pkgHolds(w.repo, idIn(w, pkg), pkg, file))).answer;

const ANSWER = /^script-shell: already green on exactly this code since .*?\d.*?: (.+)\. Nothing ran\. To run it anyway: WORKKIT_TEST_AGAIN=1 npm test/;

const assertAnswered = ({ answer, lines }, what, why = 'the run is answered') => {
  assert.strictEqual(answer, true, `${why}, got: ${lines}`);
  assert.deepStrictEqual(lines.map((line) => line.match(ANSWER)?.[1]), [what], `${why}: one line names what is green`);
};

/** The run goes on, saying nothing, or one line that names <named>. */
const assertGoesOn = ({ answer, lines }, named = null, why = 'the run goes on') => {
  assert.strictEqual(answer, false, `${why}, got: ${lines}`);
  assert.strictEqual(lines.length, named === null ? 0 : 1, `${why}: what it says, got: ${lines}`);
  if (named !== null) assert.ok(lines[0].startsWith('script-shell: ') && lines[0].includes(named), `${why}: the line names ${named}, got: ${lines}`);
};

// What an agent beside a run can do to the code of <w> and undo, so only the disk's times tell of it, and what a line names of
// it. The repo has a folder with no file in it, `empty`, and one of ignored files alone, `logs`, where a file of the code could be.
const comes = (rel) => (w) => { w.write(rel, ''); fs.rmSync(path.join(w.repo, rel)); };
const COME_AND_GONE = [
  ['a file of the code edited and put back', (w) => {
    const was = fs.readFileSync(path.join(w.repo, 'app.js'), 'utf8');
    for (const text of ['// between\n', was]) w.write('app.js', text);
  }, 'app.js'],
  ['a file added to a folder of the code and taken away', comes('lib/extra.js'), 'the folder lib'],
  ['a file added to an empty folder and taken away', comes('empty/extra.js'), 'the folder empty'],
  ['a file added to a folder of ignored files and taken away', comes('logs/extra.js'), 'the folder logs'],
  ['a folder of the code moved aside, another in its place, and swapped back', (w) => {
    const part = path.join(w.repo, 'lib', 'part');
    const aside = path.join(mkTmp('again-aside-'), 'part');
    fs.renameSync(part, aside);
    w.write('lib/part/index.js', '// another\n');
    fs.rmSync(part, { recursive: true });
    fs.renameSync(aside, part);
  }, 'the folder lib'],
];

// A link <name> in the repo's node_modules to the folder <target>.
const link = (w, name, target) => {
  const at = path.join(w.repo, 'node_modules', ...name.split('/'));
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at, 'junction');
};

describe('the seal: what differs between two runs on the same code', () => {
  // Every name that changes by itself.
  const BY_THEMSELVES = {
    npm_config_user_agent: 'npm/2', CLAUDE_CODE_SESSION_ID: 'two', VSCODE_PID: '2', TERM: 'dumb', TERM_SESSION_ID: 'two', SSH_TTY: '/dev/two',
    COLUMNS: '2', LINES: '2', WINDOWID: '2', SECURITYSESSIONID: 'two', GIT_EDITOR: 'two', SHLVL: '9', PWD: '/two', OLDPWD: '/two', _: '/two',
    NVM_LAST_CHECKED_DIR: '/two', FNM_MULTISHELL_PATH: '/two/fnm_multishells/2_2', INIT_CWD: '/two',
  };
  // What npm puts in front of PATH, for a script started by another package's, and what fnm does, once per shell.
  const FRONT = ['/two/node_modules/.bin', '/node_modules/.bin', '/two/npm/node_modules/@npmcli/run-script/lib/node-gyp-bin', '/two/fnm_multishells/2_2/bin'];
  const pathOf = (...dirs) => ({ PATH: joinPath(...dirs, OWN.PATH) });
  const writes = (rel, text) => (w) => w.write(rel, text);

  // One thing changed, each on a copy of its own: what, the parts it differs by, and how, a change of the files (`does`), of
  // the environment (`vars`) or of the Node version (`node`).
  const CHANGES = [
    ['nothing', [], {}],
    ['case 11: a log and a .DS_Store, in the root and in a built folder,', [], {
      does: (w) => { for (const rel of ['debug.log', '.DS_Store', 'dist/build.log', 'dist/.DS_Store']) w.write(rel, 'two\n'); },
    }],
    ['a file of an ignored folder package.json does not name', [], { does: writes('coverage/run.json', 'two\n') }],
    ['the variables that change by themselves', [], { vars: BY_THEMSELVES }],
    ['case 7: the folders npm and fnm put in front of PATH', [], { vars: pathOf(...FRONT) }],
    ['case 7: PATH by any other folder', ['the environment'], { vars: pathOf(...FRONT, '/two') }],
    ['case 7: a tracked file under .workkit', ['the tracked files under .workkit'], { does: writes(SETTINGS, OPT_IN_SHAPES.extraKey) }],
    ['case 7: the Node version', ['the Node version'], { node: 'v99.2.0' }],
    ['case 7: MAC_LIVE=1, a variable nobody listed,', ['the environment'], { vars: { MAC_LIVE: '1' } }],
    ['case 7: the value of a variable that was there', ['the environment'], { vars: { APP_MODE: 'two' } }],
    ['case 7: WORKKIT_X_LIVE=1, a WORKKIT_ name nobody listed,', ['the environment'], { vars: { WORKKIT_X_LIVE: '1' } }],
    ['case 7: WORKKIT_SUITE_TIMEOUT', ['the environment'], { vars: { WORKKIT_SUITE_TIMEOUT: '900000' } }],
    ['case 7: an installed package', ['the installed packages'], { does: writes('node_modules/.package-lock.json', '{ "packages": { "node_modules/x": { "version": "2.0.0" } } }\n') }],
    ['case 7: an ignored file in the root', ['built files'], { does: writes('local.json', 'two\n') }],
    ['case 7: a built file under `files`', ['built files'], { does: writes('dist/deep/built.js', 'two\n') }],
    ['case 7: a new file under `files`', ['built files'], { does: writes('dist/new.js', 'one\n') }],
    ['case 7: the built file `main` names', ['built files'], { does: writes('out/main.js', 'two\n') }],
    ['case 7: the built file `bin` names', ['built files'], { does: writes('programs/tool.js', 'two\n') }],
    ['case 7: the built file `exports` names', ['built files'], { does: writes('cjs/index.js', 'two\n') }],
  ];

  // What cannot be known, so two equal runs differ by it all the same.
  const UNKNOWN = [
    ['a link in node_modules leads out of the repo', ['a package linked from outside the repo'], (w) => link(w, 'outside', mkTmp('again-outside-'))],
    ['a link under a scope of node_modules leads out of the repo', ['a package linked from outside the repo'], (w) => link(w, '@scope/outside', mkTmp('again-outside-'))],
    ['a repo sits inside the repo', ['a repo inside the repo'], (w) => fs.cpSync(onePackage(), path.join(w.repo, 'inner'), { recursive: true })],
    ['a built folder is a link', ['built files'], (w) => {
      const elsewhere = mkTmp('again-built-');
      fs.cpSync(path.join(w.repo, 'dist'), elsewhere, { recursive: true });
      fs.rmSync(path.join(w.repo, 'dist'), { recursive: true });
      fs.symlinkSync(elsewhere, path.join(w.repo, 'dist'), 'junction');
    }],
  ];

  // A world with the npm workspaces shape, a link that stays in the repo, and what <does> makes of it.
  const made = (does = () => {}) => {
    const w = world();
    link(w, 'inside', path.join(w.repo, 'lib'));
    does(w);
    return w;
  };
  // The world the others are held against: its session is theirs too, so what differs is the change alone, and no change
  // here adds or takes a file of the code, so its list of them, `code`, is theirs.
  let base;
  let code;
  let held;
  const sealed = async (w, { vars, node } = {}) => (await inSession(base, { vars: { APP_MODE: 'one', ...vars }, node }, () => sealParts(w.repo, '.', code))).answer;
  before(async () => {
    base = made();
    code = codeOf(base.repo, '.');
    held = await sealed(base);
  });

  for (const [what, parts, { does, ...under }] of CHANGES) {
    test(`${what} changed: ${parts.length ? `${parts} differs` : 'nothing differs'}`, async () => {
      assert.deepStrictEqual(differing(held, await sealed(does ? made(does) : base, under)), parts);
    });
  }
  for (const [what, parts, does] of UNKNOWN) {
    test(`case 7: ${what}, in both runs: ${parts} still differs`, async () => {
      const w = made(does);
      const { answer: now } = await inSession(w, {}, () => sealParts(w.repo, '.'));
      assert.deepStrictEqual(differing(now, now), parts);
    });
  }
});

describe('answered: an earlier green run stands for this one', () => {
  test('case 6: an equal run is answered, naming the file; under another environment it goes on, naming that; and no file holds a variable\'s value or an ignored root file\'s text', async () => {
    const w = world();
    w.write('local.json', `${PRIVATE.text}\n`);
    const vars = { MAC_LIVE: PRIVATE.value };
    assert.deepStrictEqual(await green(w, A, { vars }), [], 'the green run says nothing');
    assertAnswered(await asks(w, A, { vars }), A);
    assertGoesOn(await asks(w, A), 'the environment');
    assert.deepStrictEqual(Object.values(PRIVATE).flatMap((text) => writtenDown(w, text)), []);
  });

  test('case 7: each run the record is not asked for goes on and says nothing, on code it holds as green', async () => {
    const w = world();
    await green(w, A);
    for (const [how, words, vars] of [
      ['outside a Claude session', A, { CLAUDECODE: undefined }],
      ['under --filter', `${A} --filter=the`, {}],
      ['with CI set', A, { CI: 'true' }],
      ['with WORKKIT_TEST_AGAIN=1', A, { WORKKIT_TEST_AGAIN: '1' }],
      ['with WORKKIT_HOOKS_OFF=1', A, { WORKKIT_HOOKS_OFF: '1' }],
      ['with WORKKIT_TEST_SUMMARY set', A, { WORKKIT_TEST_SUMMARY: 'summary.jsonl' }],
      ['in a root run', A, { WORKKIT_ROOT_RUN: w.repo }],
    ]) assertGoesOn(await asks(w, words, { vars }), null, how);
    assertAnswered(await asks(w, A), A, 'the plain run after them all');
    w.write(SETTINGS, '{ "enabled": false }\n');
    assertGoesOn(await asks(w, A), null, 'in a repo that declined workkit');
  });

  test('case 7: after an edit of the code the run goes on and says nothing', async () => {
    const w = world();
    await green(w, A);
    w.write('app.js', 'const x = 2;\n');
    assertGoesOn(await asks(w, A));
  });

  test('case 8: a run is answered by each path it names, named in a green run itself: together, alone or in two runs, never by a file\'s folder, a folder\'s file or a whole run', async () => {
    const w = world();
    await green(w, A);
    assertGoesOn(await asks(w, 'test'), null, 'a folder, after a file in it');
    assertGoesOn(await asks(w, ''), null, 'the whole package, after a file of it');
    assertGoesOn(await asks(w, `${A} ${B}`), null, 'two files, one of them green');
    await green(w, B);
    assertAnswered(await asks(w, `${A} ${B}`), `${A}, ${B}`, 'two files, green in two runs');
    await green(w, `${C} ${D}`);
    assertAnswered(await asks(w, `${C} ${D}`), `${C}, ${D}`, 'two files, green in one run');
    assertAnswered(await asks(w, D), D, 'one of the two alone');
    await green(w, 'test');
    assertAnswered(await asks(w, 'test'), 'test', 'the folder');
    assertGoesOn(await asks(w, E), null, 'a file below it that was never named');
  });

  test('a package\'s own whole run is answered by one, not a file of it nor a word the kit cannot read; a built file counts where the package depends on its package', async () => {
    const w = world(threePackages);
    const inA = (words) => asks(w, words, { pkg: 'packages/a' });
    await green(w, '', { pkg: 'packages/a' });
    assertAnswered(await inA(''), 'the whole package');
    assertGoesOn(await inA(A), null, 'a file of the package');
    assertGoesOn(await inA('--other'), null, 'a word the kit cannot read');
    w.write('packages/c/dist/index.js', 'two\n');
    assertAnswered(await inA(''), 'the whole package', 'a built file of a package it does not depend on');
    w.write('packages/b/dist/index.js', 'two\n');
    assertGoesOn(await inA(''), 'built files', 'a built file of a package it depends on');
  });

  test('a suite git ignores, and a package in a folder git ignores: never answered', async () => {
    const w = world();
    await green(w, IGNORED);
    assertGoesOn(await asks(w, IGNORED), null, 'the suite');
    await green(w, '', { pkg: 'scratch/pkg' });
    assertGoesOn(await asks(w, '', { pkg: 'scratch/pkg' }), null, 'the package');
  });

  test('a green run that skipped a case, and one of a runner that tells no count: neither answers', async () => {
    const w = world();
    for (const [what, skips] of [['a case skipped', 1], ['no count', null]]) {
      await green(w, A, { skips });
      assertGoesOn(await asks(w, A), null, what);
    }
  });

  // Each on top of the one before: a green run that leaves nothing to answer from leaves the proof all the same.
  test('case 7: something written while a green run goes, even when it is as it was again: the file is green for the proof guard, the next run goes on, and one line names it', async () => {
    const w = world();
    const builds = (text) => () => w.write('dist/deep/built.js', text);
    for (const [what, during, then] of [
      ['a built file changed', builds('two\n'), () => {}],
      ['a built file changed, and as it was again after the run', builds('three\n'), builds('two\n')],
    ]) {
      const lines = await green(w, A, { during });
      then();
      assert.strictEqual(lines.length, 1, `${what}: the run says so, got: ${lines}`);
      assert.ok(lines[0].includes('built files'), `${what}: its line names built files, got: ${lines}`);
      assert.strictEqual(await isProved(w, A), true, `${what}: the file is proved`);
      assertGoesOn(await asks(w, A), null, what);
    }
    fs.mkdirSync(path.join(w.repo, 'empty'));
    w.write('logs/run.log', '');
    for (const [what, during, named] of COME_AND_GONE) {
      assert.deepStrictEqual(await green(w, A, { during: () => during(w) }), [], `${what}: the run says nothing`);
      assert.strictEqual(await isProved(w, A), true, `${what}: the file is proved`);
      assertGoesOn(await asks(w, A), named, what);
    }
  });

  test('npm sets a program\'s mode again after a green run, as `npm ci` does: the next run is answered; one written again, and another file\'s mode, go on', { skip: IS_WINDOWS && 'Windows keeps no mode' }, async () => {
    const w = world();
    const setMode = (rel, mode) => fs.chmodSync(path.join(w.repo, rel), mode);
    setMode('cli.js', 0o755);
    await green(w, A);
    await sleep(CLOCK_MS);
    setMode('cli.js', 0o755);
    assertAnswered(await asks(w, A), A, 'a program made one again');
    w.write('cli.js', '');
    assertGoesOn(await asks(w, A), 'cli.js', 'a program written again');
    await green(w, A);
    await sleep(CLOCK_MS);
    setMode('app.js', 0o644);
    assertGoesOn(await asks(w, A), 'app.js', 'the mode of a file that is no program');
  });

  test('case 9: a red or a stopped run takes back what its paths had: a file its folder\'s, a folder its file\'s, a file its whole package\'s, and neither the proof guard nor the next run reads it green', async () => {
    const one = world();
    const three = world(threePackages);
    for (const [what, w, pkg, ran, red] of [
      ['a file, then that file', one, '.', A, A],
      ['a folder, then a file below it', one, '.', 'test', A],
      ['a file, then the folder above it', one, '.', A, 'test'],
      ['a whole package, then a file of it', three, 'packages/a', '', A],
    ]) {
      await green(w, ran, { pkg });
      assert.strictEqual(await isProved(w, A, pkg), true, `${what}: proved by the green run`);
      await inSession(w, {}, () => takeBack(w.repo, pkg, idIn(w, pkg), scriptOf(red)));
      assert.strictEqual(await isProved(w, A, pkg), false, `${what}: proved no more`);
      assertGoesOn(await asks(w, ran, { pkg }), null, what);
    }
  });
});

describe('goOn: a root run after one that ended red', () => {
  const SUITES = ['a', 'b', 'c'];

  /**
   * One root run of suites a, b and c, b red, as the script shell and the runner make it on <w>'s code, in a second by its own
   * count: what ran, what it was handed, the `ms` of the runs before it, the `doubt` in a green end of it, and the lines it says.
   * `during()` is what happens while it goes; `isKilled` ends it before it keeps anything.
   */
  const rootRun = async (w, { during = () => {}, isKilled = false, ...session } = {}) => {
    await sleep(CLOCK_MS);
    const { answer, lines } = await inSession(w, session, async () => {
      const rest = await goOn(w.repo, '', idIn(w, '.'), Date.now());
      const handed = process.env.WORKKIT_TEST_DONE;
      const done = doneSuites(handed, { root: w.repo, filter: null });
      const ran = SUITES.filter((name) => !done.isGreen('suite', name));
      await during();
      const doubt = rest.doubt();
      for (const name of ran) done.note('suite', name, name === 'b' ? 'red' : 'green');
      if (!isKilled && handed) rest.keep(1000);
      if (!handed) rest.drop();
      return {
        ran, handed, ms: rest.ms, doubt,
      };
    });
    return { ...answer, lines };
  };

  /** A narrowed run of <file> that ended red, as the script shell ends it, in a process of its own. */
  const narrowedRed = (w, file) => inSession(w, {}, () => takeBack(w.repo, '.', idIn(w, '.'), scriptOf(file)));

  // One world, one thing after another: a run that starts everything leaves what the next step goes on from.
  test('case 13: with nothing changed b alone runs; after an edit, under another environment, on a changed built file, on another Node version or with WORKKIT_TEST_AGAIN=1 all three do; and the file holds no value and no ignored file\'s text', async () => {
    const w = world();
    assert.deepStrictEqual((await rootRun(w)).ran, SUITES, 'the first run');
    for (const ms of [1000, 2000]) {
      const again = await rootRun(w);
      assert.deepStrictEqual([again.ran, again.ms], [['b'], ms], 'nothing changed: b alone, red as often as it is, on top of the time of every run before');
    }
    w.write('app.js', 'const x = 2;\n');
    assert.deepStrictEqual((await rootRun(w)).ran, SUITES, 'an edit');
    let session = { vars: { MAC_LIVE: PRIVATE.value } };
    assert.deepStrictEqual((await rootRun(w, session)).ran, SUITES, 'another environment');
    w.write('local.json', `${PRIVATE.text}\n`);
    assert.deepStrictEqual((await rootRun(w, session)).ran, SUITES, 'a changed built file');
    session = { ...session, node: 'v99.2.0' };
    assert.deepStrictEqual((await rootRun(w, session)).ran, SUITES, 'another Node version');
    assert.deepStrictEqual((await rootRun(w, { ...session, vars: { ...session.vars, WORKKIT_TEST_AGAIN: '1' } })).ran, SUITES, 'WORKKIT_TEST_AGAIN=1');
    const last = await rootRun(w, session);
    assert.deepStrictEqual(last.ran, ['b'], 'nothing changed since');
    assert.ok(fs.existsSync(last.handed), 'the file is there to be read');
    assert.deepStrictEqual(Object.values(PRIVATE).flatMap((text) => writtenDown(w, text)), []);
  });

  test('case 13: something written while b ran, even when it is as it was again, and the run ended red or killed: all three run next, and one line names what the code\'s id and the seal do not tell', async () => {
    const w = world();
    await rootRun(w);
    for (const [what, act, named, isKilled] of [
      ['a file of the code edited', () => w.write('app.js', 'const x = 3;\n'), null],
      ...COME_AND_GONE.filter(([, , at]) => ['app.js', 'the folder lib'].includes(at)),
      [`${COME_AND_GONE[0][0]}, the run killed`, ...COME_AND_GONE[0].slice(1), true],
    ]) {
      assert.deepStrictEqual((await rootRun(w, { during: () => act(w), isKilled })).ran, ['b'], `${what}: that run goes on`);
      const next = await rootRun(w);
      assert.deepStrictEqual(next.ran, SUITES, `${what}: the next run`);
      assert.strictEqual(next.lines.length, named === null ? 0 : 1, `${what}: what it says, got: ${next.lines}`);
      if (named !== null) assert.ok(next.lines[0].includes(named), `${what}: the line names ${named}, got: ${next.lines}`);
    }
  });

  test('a narrowed run that ends red ends the file, and beside a root run that goes on from it takes that one\'s green end its word; outside a Claude session a root run is handed none', async () => {
    const w = world();
    await rootRun(w);
    await narrowedRed(w, A);
    const whole = await rootRun(w);
    assert.deepStrictEqual([whole.ran, whole.doubt], [SUITES, null], 'after the narrowed run');
    const beside = await rootRun(w, { during: () => narrowedRed(w, A) });
    assert.deepStrictEqual(beside.ran, ['b'], 'it goes on');
    assert.match(beside.doubt, /the file that told what it may leave out is gone/, 'the file went under it');
    const outside = await rootRun(w, { vars: { CLAUDECODE: undefined } });
    assert.deepStrictEqual([outside.ran, outside.handed], [SUITES, undefined], 'outside a session');
    assert.deepStrictEqual((await rootRun(w)).ran, SUITES, 'and red, it ended the file for the next');
  });

  /**
   * A root run of <w> that was away, one session's end of it taken in with the suites <green> and <red> as they ended there, and
   * what <then> makes of the rest of it, handed goOn's answer and the file its script is handed.
   */
  const awayRun = async (w, { green = [], red = [] }, then) => {
    await sleep(CLOCK_MS);
    return inSession(w, {}, async () => {
      const tree = idIn(w, '.');
      const rest = await goOn(w.repo, '', tree, Date.now(), { isAway: true });
      const there = path.join(mkTmp('again-there-'), 'ends');
      begin(there, {
        tree, seal: null, id: rest.head.id, root: w.repo, part: { index: 1, of: 1, times: {} },
      });
      const done = doneSuites(there, { root: w.repo, filter: null });
      for (const [end, names] of Object.entries({ green, red })) for (const name of names) done.note('suite', name, end, []);
      assert.notStrictEqual(rest.take(fs.readFileSync(there, 'utf8')), null, 'the session\'s end is taken in');
      return then(rest, process.env.WORKKIT_TEST_DONE);
    });
  };

  test('a run that was away, its script calling the runner once there and twice alike here: the first call leaves out what was green there, the second nothing, and a green end of it does not stand', async () => {
    const w = world();
    const { answer } = await awayRun(w, { green: ['a'] }, (rest, handed) => {
      const calls = [1, 2].map(() => [doneSuites(handed, { root: w.repo, filter: null }).isGreen('suite', 'a'), rest.doubt()]);
      rest.drop();
      return calls;
    });
    const [[first, before], [second, doubt]] = answer;
    assert.deepStrictEqual([first, before, second], [true, null, false]);
    assert.match(doubt, /its script runs the same suites twice/);
  });

  test('a run that was away and ended red leaves the next one what was green there; where a narrowed run beside it ended red meanwhile, a green end of it does not stand and nothing is left', async () => {
    const w = world();
    const there = { green: ['a', 'c'], red: ['b'] };
    const ended = async (beside) => (await awayRun(w, there, async (rest) => {
      await beside();
      const doubt = rest.doubt();
      rest.keep(1000);
      return doubt;
    })).answer;
    assert.strictEqual(await ended(() => {}), null, 'nothing beside it');
    assert.deepStrictEqual((await rootRun(w)).ran, ['b'], 'nothing beside it');
    assert.match(await ended(() => narrowedRed(w, C)), /the file that told what it may leave out is gone/, 'c red beside it');
    assert.deepStrictEqual((await rootRun(w)).ran, SUITES, 'c red beside it');
  });

  test('a run that was away whose list cannot be left to the next one: one line, and its own file is gone all the same', { skip: skipWithoutModes('a file has no mode of its own') }, async (t) => {
    const w = world();
    const { handed: left } = await rootRun(w);
    t.after(() => fs.chmodSync(path.dirname(left), 0o755));
    const { answer, lines } = await awayRun(w, { green: ['a'] }, (rest, handed) => {
      fs.chmodSync(left, 0o444);
      fs.chmodSync(path.dirname(left), 0o500);
      rest.keep(1000);
      return [handed === left, fs.existsSync(handed)];
    });
    assert.deepStrictEqual([answer, lines.length], [[false, false], 1], `got: ${lines}`);
  });
});

describe('doneSuites: a script that calls the runner twice over the same suites', () => {
  /** A file of root runs begun on one code, no run in it yet. */
  const begun = () => {
    const file = path.join(mkTmp('again-done-'), 'done');
    begin(file, { tree: 'the code', seal: 'the seal' });
    return file;
  };

  /**
   * One root run on <file> whose script calls the runner once for each of <passes> over suites a and b: each pass its `red`
   * suite, none for a green pass, and what it runs under. What each ran, and `isAlike`, whether a pass left out what a second
   * one alike may have been the green one of, so the run's green end stands for nothing.
   */
  const rootRun = async (file, ...passes) => {
    markRun(file);
    const ran = [];
    for (const { red, ...under } of passes) {
      const { answer } = await inSession({ session: OWN }, under, () => {
        const done = doneSuites(file, { root: '/w/repo', filter: null });
        const rests = ['a', 'b'].filter((name) => !done.isGreen('suite', name));
        for (const name of rests) done.note('suite', name, name === red ? 'red' : 'green');
        return rests.join('');
      });
      ran.push(answer);
    }
    return { ran, isAlike: calledAlike(file) };
  };

  test('two equal passes, a red in either: the next run runs both whole', async () => {
    for (const passes of [[{ red: 'a' }, {}], [{}, { red: 'a' }]]) {
      const file = begun();
      assert.deepStrictEqual(await rootRun(file, ...passes), { ran: ['ab', 'ab'], isAlike: false }, 'the first run');
      assert.deepStrictEqual(await rootRun(file, ...passes), { ran: ['ab', 'ab'], isAlike: false }, 'the next');
    }
  });

  test('a green in the first of two equal passes and red in the second, then the first does not start: a runs in the second', async () => {
    const file = begun();
    await rootRun(file, {}, { red: 'a' });
    assert.deepStrictEqual(await rootRun(file, { red: 'a' }), { ran: ['ab'], isAlike: false });
  });

  test('the first of two equal passes does not start and the second is green, then both start: the second runs whole, the run stands for nothing, and one after it runs both whole', async () => {
    const file = begun();
    await rootRun(file, {});
    assert.deepStrictEqual(await rootRun(file, {}, {}), { ran: ['', 'ab'], isAlike: true });
    assert.deepStrictEqual((await rootRun(file, {}, {})).ran, ['ab', 'ab']);
  });

  test('a call whose start cannot be written ends the file, since no other call could tell of it, and leaves nothing out', async () => {
    const file = begun();
    await rootRun(file, {});
    markRun(file);
    fs.chmodSync(file, 0o444);
    const { answer } = await inSession({ session: OWN }, {}, () => doneSuites(file, { root: '/w/repo', filter: null }).isGreen('suite', 'a'));
    assert.deepStrictEqual([answer, fs.existsSync(file)], [false, false]);
  });

  test('two passes under another variable or another Node version: each goes on by itself, whether the first starts or not', async () => {
    for (const [one, two] of [[{ vars: { APP_MODE: 'one' } }, { vars: { APP_MODE: 'two' }, red: 'a' }], [{ node: 'v99.1.0' }, { node: 'v99.2.0', red: 'a' }]]) {
      const file = begun();
      assert.deepStrictEqual((await rootRun(file, one, two)).ran, ['ab', 'ab'], 'the first run');
      assert.deepStrictEqual(await rootRun(file, one, two), { ran: ['', 'a'], isAlike: false }, 'the next');
      assert.deepStrictEqual((await rootRun(file, two)).ran, ['a'], 'the second alone');
    }
  });
});
