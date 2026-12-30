// Tests for the program a cloud session runs, workflow/cloud/session.js, and the reads of
// workflow/cloud/machine.js under it: the steps out of ci.yml, what a step sees, the result on a branch of its own,
// what keeps one back, the user it runs as and the Node it runs on. Each session is the real program, started in a clone of a bare repo
// on disk that holds the sent branch; a small server on this computer stands in for npm's registry.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { createHash } = require('crypto');
const { once } = require('events');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded, start,
} = require('../../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, RUN_JS, NO_RC, SYSTEM_PATH, handOverJs, homeEnv, joinPath, nodeHomeEnv, nodeTempEnv, shellPath, spawnBash, spawnSync, stubToolJs, which,
} = require('../../lib/platform');
const {
  gitIn, initRepo, writeAt, TESTER,
} = require('../../lib/git-repo');
const { kitUnder } = require('../../lib/kit-under');
const { skipWithoutNpm } = require('../../lib/core-repo');
const { enabledWith } = require('../../lib/ship-world');
const { treeFiles } = require('../../lib/tree-files');
const { underEnv } = require('../../lib/under-env');
const KIT = path.join(__dirname, '..', '..', '..');
const CLOUD = path.join(KIT, 'workflow', 'cloud');
const machine = () => require(path.join(CLOUD, 'machine.js'));

// One run, the branch it was sent on and the branch its one part answers on.
const RUN = '20261228T042652123Z-1a2b3c';
const SENT = `workkit-test/${RUN}`;
const RESULT = `claude/workkit-test-${RUN}-1`;
// The id of the runner's file on the computer that sent the run.
const ID = '6f0f6a52-0d0c-4d0e-9a43-2f9f1f1d7b11';

/** git in the bare repo at `bare` over the folder `from`, on an index of its own in `scratch`, its answer trimmed. */
const gitOver = (bare, from, scratch, home) => {
  const env = homeEnv(home, { PATH: process.env.PATH, GIT_INDEX_FILE: scratch });
  return (...args) => gitIn(from, env, '--git-dir', bare, '--work-tree', from, ...args).trim();
};

// `home.git`, a home repo with one commit on `main` and, in the file `kit` beside it, the id of a tree it holds: the kit as
// git sees it, less its own tests, which no session reads.
const seedHome = seeded((seed) => {
  const [bare, own, home, list] = ['home.git', 'own', 'git-home', 'files'].map((name) => path.join(seed, name));
  initRepo(bare, { bare: true, config: TESTER });
  writeAt(own, 'README.md', 'the home repo\n');
  const readme = gitOver(bare, own, path.join(seed, 'own-index'), home);
  readme('add', 'README.md');
  readme('update-ref', 'refs/heads/main', readme('commit-tree', '-m', 'home', readme('write-tree')));
  fs.writeFileSync(list, treeFiles().filter((file) => !file.startsWith('test/')).join('\0'));
  const kit = gitOver(bare, KIT, path.join(seed, 'kit-index'), home);
  kit('--literal-pathspecs', 'add', '-f', '--pathspec-file-nul', `--pathspec-from-file=${list}`);
  const tree = kit('write-tree');
  // In one pack, so a case copies one file; the ref only holds the tree while git packs.
  kit('update-ref', 'refs/seed/kit', kit('commit-tree', '-m', 'kit', tree));
  kit('repack', '-a', '-d', '-q');
  kit('update-ref', '-d', 'refs/seed/kit');
  fs.writeFileSync(path.join(seed, 'kit'), tree);
});

/**
 * A home repo holding one sent run, one commit with no parent, and a clone of it, where a session starts.
 * @param {(code: string, bare: string) => void} fill - fills the repo under test's folder, handed the home repo's too; a file it
 *   writes in the `kit` folder beside takes the place of the kit's own
 * @param {object} [run] - what its run.json says over a run of one part of `pkg` on this Node
 * @param {(beside: string) => void} [fillBeside] - fills the folder of the repos sent beside it, each under its number
 * @returns {object} the folders, `env` a session machine's, and `inHome(...args)`, git in the home repo
 */
const mkSent = (fill, run = {}, fillBeside = () => {}) => {
  const dir = mkTmp('cloud-session-');
  const [sent, bare, clone, home, tmp] = ['sent', 'home.git', 'clone', 'home', 'tmp'].map((name) => path.join(dir, name));
  const code = path.join(sent, 'code');
  for (const folder of [home, tmp, code]) fs.mkdirSync(folder, { recursive: true });
  seedHome(dir);
  fill(code, bare);
  fillBeside(path.join(sent, 'beside'));
  writeAt(sent, 'run.json', JSON.stringify({
    id: ID, of: 1, times: {}, slug: 'acme/app', at: 'app', folder: 'pkg', args: [], node: process.versions.node, beside: [], links: [], ...run,
  }));
  const git = gitOver(bare, sent, path.join(dir, 'sent-index'), home);
  git('read-tree', '--prefix=kit/', fs.readFileSync(path.join(dir, 'kit'), 'utf8'));
  git('add', '--ignore-removal', '.');
  git('update-ref', `refs/heads/${SENT}`, git('commit-tree', '-m', RUN, git('write-tree')));
  const env = nodeTempEnv(tmp, nodeHomeEnv(home, { PATH: joinPath(NODE_DIR, SYSTEM_PATH), CLAUDE_CODE_REMOTE: 'true' }));
  gitIn(dir, env, 'clone', '-q', bare, clone);
  return {
    dir, code, clone, home, tmp, env, inHome: (...args) => gitIn(bare, env, ...args),
  };
};

/** The branches of the home repo, each with its commit. */
const branches = (w) => w.inHome('for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads').trim().split('\n');

/** The run's branch in a work tree of its own, and its session.js started from the clone with `args`, this run and its one part by default. */
const session = async (w, { args = [RUN, '1/1'], env = {} } = {}) => {
  const tree = path.join(w.tmp, 'workkit-run');
  if (!fs.existsSync(tree)) {
    gitIn(w.clone, w.env, 'fetch', '-q', 'origin', SENT);
    gitIn(w.clone, w.env, 'worktree', 'add', '-q', '--detach', tree, 'FETCH_HEAD');
  }
  const call = start(process.execPath, [path.join(tree, 'kit', 'workflow', 'cloud', 'session.js'), ...args], { cwd: w.clone, env: { ...w.env, ...env } });
  const { status } = await call.done;
  return { code: status, said: call.output() };
};

// `timeout -k <s> <s> <program> <args>`, for a Mac, which ships none: the program run to its own end.
const TIMEOUT_JS = [
  'const [flag, grace, limit, program, ...args] = process.argv.slice(2);',
  "if (flag !== '-k' || !(Number(grace) > 0 && Number(limit) > 0)) throw new Error(`timeout got ${process.argv.slice(2)}`);",
  `process.exitCode = require(${JSON.stringify(RUN_JS)}).spawnSync(program, args, { stdio: 'inherit' }).status ?? 1;`,
].join('\n');

/**
 * The first call of the saved prompt for this run, in <w>'s temp folder and waited for: its paths there, and neither nohup nor `&`.
 * @param {object} w - mkSent's answer
 * @param {object} [env] - what the session's own environment says over `w.env`
 * @returns {{isDone: boolean, log: string}} whether the done file the prompt's second call waits for is there, and all that was said
 */
const promptCall = (w, env = {}) => {
  const written = require(path.join(CLOUD, 'providers', 'claude.js')).TASK_PROMPT.split('\n').map((line) => line.trim()).find((line) => line.includes('session.js'));
  const line = [
    ['<run>', RUN], ['<part>', '1/1'], ['/tmp/', `${shellPath(w.tmp)}/`], ['(nohup ', '('], [' &)', ')'],
  ].reduce((said, [from, to]) => {
    assert.ok(said.includes(from), `the prompt's first call holds ${from}, got: ${said}`);
    return said.replaceAll(from, to);
  }, written);
  const bin = path.join(w.dir, 'bin');
  fs.mkdirSync(bin);
  if (which('timeout', SYSTEM_PATH) === null) stubToolJs(bin, 'timeout', TIMEOUT_JS);
  const { stdout, stderr } = spawnBash([...NO_RC, '-c', line], { cwd: w.clone, env: { ...w.env, ...env, PATH: joinPath(bin, w.env.PATH) }, encoding: 'utf8' });
  const [done, log] = ['workkit-done', 'workkit-log'].map((name) => path.join(w.tmp, name));
  return { isDone: fs.existsSync(done), log: `${stdout}${stderr}${fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''}` };
};

/** What the part's branch holds at `file`. */
const answered = (w, file) => w.inHome('show', `${RESULT}:${file}`);

const manifest = (scripts) => `${JSON.stringify({ name: 'fixture', private: true, scripts })}\n`;

// Why no session is started here: its machine is never Windows, and as root it would add a user to this one.
const notHere = () => {
  if (IS_WINDOWS) return 'a cloud session is a Linux machine';
  return process.getuid() === 0 && 'as root a session adds a user to the machine';
};
const NO_SESSION = notHere() || skipWithoutNpm();

describe('cloud session: its steps', () => {
  const ci = fs.readFileSync(path.join(KIT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const today = ['ci-hooks.js beforeInstall', 'ci-install.js', 'ci-hooks.js afterInstall', 'ci-test.js'];
  const ONE_MORE = '      - name: One more\n        run: |\n          sfw "$WORKKIT_NODE" "$RUNNER_TEMP/workkit-kit/.github/scripts/ci-more.js" one two\n';

  test('they are the kit scripts the suite job of ci.yml starts after ci-node-version.js, in its order, one put between them included', () => {
    const { stepsOf } = machine();
    assert.deepStrictEqual(stepsOf(ci), today, 'the steps of today');
    const install = '      - name: Install dependencies\n';
    assert.deepStrictEqual(stepsOf(ci.split(install).join(`${ONE_MORE}${install}`)), [today[0], 'ci-more.js one two', ...today.slice(1)], 'a step the workflow gained');
  });

  test('case 15: they end with the tests, so a kit script the suite job starts after them is GitHub\'s alone', () => {
    const tests = '/.github/scripts/ci-test.js"\n';
    assert.strictEqual(ci.split(tests).length, 2, 'ci.yml starts the tests once');
    assert.deepStrictEqual(machine().stepsOf(ci.split(tests).join(`${tests}${ONE_MORE}`)), today);
  });
});

describe('cloud session: a run', { skip: NO_SESSION }, () => {
  test('started by the saved prompt\'s own call: the test step sees what a hook appended to GITHUB_ENV and GITHUB_PATH and no CI, and its end is on the part\'s branch', () => {
    const w = mkSent((code, bare) => {
      writeAt(code, '.workkit/settings.json', enabledWith({
        beforeInstall: ['echo "WORKKIT_CASE_SAID=two words" >> "$GITHUB_ENV"', "printf 'WORKKIT_CASE_LINES<<END\\none\\ntwo\\nEND\\n' >> \"$GITHUB_ENV\"", 'printf \'%s\\n\' "$PWD/older" "$PWD/tools" >> "$GITHUB_PATH"'],
      }));
      writeAt(code, 'pkg/package.json', manifest({ test: 'node probe.js' }));
      writeAt(code, 'pkg/probe.js', [
        `const { spawnSync } = require(${JSON.stringify(RUN_JS)});`,
        "const said = (program, ...args) => spawnSync(program, args, { encoding: 'utf8' }).stdout;",
        'const { env } = process;',
        'console.log(`seen: ${JSON.stringify({',
        "  said: env.WORKKIT_CASE_SAID, lines: env.WORKKIT_CASE_LINES, tool: said('case-tool'), ci: env.CI, outer: env.WORKKIT_CASE_OUTER, cloud: env.CLAUDE_CODE_REMOTE,",
        "  words: process.argv.slice(2), origin: said('git', 'remote', 'get-url', 'origin'),",
        `  answering: said('git', 'ls-remote', '--heads', ${JSON.stringify(bare)}, ${JSON.stringify(RESULT)}).trim().split('\\t')[1],`,
        '})}`);',
        "require('fs').appendFileSync(env.WORKKIT_TEST_DONE, '{\"case\":\"probe\"}\\n');",
        '',
      ].join('\n'));
      for (const folder of ['older', 'tools']) {
        fs.mkdirSync(path.join(code, folder));
        stubToolJs(path.join(code, folder), 'case-tool', `process.stdout.write('the one in ${folder}');`);
      }
    }, { args: ['a b.test.js'] });
    const { isDone, log } = promptCall(w, { CI: 'true', WORKKIT_CASE_OUTER: 'outer' });
    assert.ok(isDone, `the done file the prompt waits for is there, got: ${log}`);
    const output = answered(w, 'output');
    const seen = output.split('\n').find((line) => line.startsWith('seen: '));
    assert.ok(seen, `the tests' own output came back, got: ${output}${log}`);
    assert.deepStrictEqual(JSON.parse(seen.slice('seen: '.length)), {
      said: 'two words',
      lines: 'one\ntwo',
      tool: 'the one in tools',
      cloud: 'true',
      words: ['a b.test.js'],
      origin: 'https://github.com/acme/app.git\n',
      answering: `refs/heads/${RESULT}`,
    }, 'every append, the last folder first on PATH, no CI and nothing else of the machine\'s own, the words, the repo\'s plain address, and the branch there since the start');
    const repo = initRepo(path.join(w.dir, 'repo'), { config: TESTER });
    fs.cpSync(w.code, repo, { recursive: true });
    const [tree] = kitUnder(w.env, 'tree-hash.js', 'treeId', [[repo, 'pkg']]);
    assert.deepStrictEqual(JSON.parse(answered(w, 'result.json')), { tree, code: 0, fault: null }, 'the id the package has where it came from, the exit and no fault');
    const ends = answered(w, 'ends');
    assert.ok(ends.includes(ID) && ends.includes('{"case":"probe"}'), `the runner's file, begun under the sender's id, got: ${ends}`);
  });

  test('the saved prompt\'s own call leaves its done file with the sent branch gone before it, and with a session.js that cannot load', () => {
    const fillers = {
      'the sent branch gone': () => {},
      'a session.js that cannot load': (code) => writeAt(path.dirname(code), 'kit/workflow/cloud/session.js', "require('./not-there');\n"),
    };
    for (const [name, fill] of Object.entries(fillers)) {
      const w = mkSent(fill);
      if (name === 'the sent branch gone') w.inHome('update-ref', '-d', `refs/heads/${SENT}`);
      const before = branches(w);
      const { isDone, log } = promptCall(w);
      assert.ok(isDone, `${name}: the done file is there, got: ${log}`);
      assert.notStrictEqual(log, '', `${name}: what went wrong is said`);
      assert.deepStrictEqual(branches(w), before, `${name}: nothing pushed`);
    }
  });

  test('an install that fails: the result holds the fault and the install\'s own output, and no test ran', async () => {
    const w = mkSent((code) => {
      writeAt(code, 'package.json', manifest({ preinstall: 'node install.js', test: 'node tests.js' }));
      writeAt(code, 'install.js', "console.log('the install spoke');\nprocess.exit(7);\n");
      writeAt(code, 'tests.js', "console.log('the tests ran');\n");
    }, { folder: '.' });
    const { said } = await session(w);
    const { code, fault } = JSON.parse(answered(w, 'result.json'));
    assert.ok(typeof fault === 'string' && fault.includes('ci-install.js'), `the fault names the step, got: ${JSON.stringify(fault)}, said: ${said}`);
    assert.notStrictEqual(code, 0, 'no green end');
    const output = answered(w, 'output');
    assert.ok(output.includes('the install spoke'), `the step's output, got: ${output}`);
    assert.ok(!output.includes('the tests ran'), `no test ran, got: ${output}`);
  });

  test('a hook\'s command that fails ends nothing: the one after it and the tests run, and its own last words come back where a test is red, and not where all are green', async () => {
    for (const [exit, isTold] of [[1, true], [0, false]]) {
      const w = mkSent((code) => {
        writeAt(code, '.workkit/settings.json', enabledWith({ beforeInstall: ["echo 'first said this'; exit 3", 'echo "WORKKIT_CASE_SAID=second" >> "$GITHUB_ENV"; echo "all is well"'] }));
        writeAt(code, 'pkg/package.json', manifest({ test: `node -e "console.log('the tests saw ' + process.env.WORKKIT_CASE_SAID); process.exit(${exit})"` }));
      });
      const { said } = await session(w);
      assert.deepStrictEqual([JSON.parse(answered(w, 'result.json')).code, JSON.parse(answered(w, 'result.json')).fault], [exit, null], said);
      const output = answered(w, 'output');
      assert.ok(output.split('\n').includes('the tests saw second'), `the second command and the tests ran, got: ${output}`);
      const told = output.split('\n').filter((line) => line.includes('beforeInstall') && line.includes('first said this'));
      assert.strictEqual(told.length, Number(isTold), `exit ${exit}, got: ${output}`);
    }
  });

  test('a repo sent beside the code lies where it lies from the code on the computer that sent it, is installed ahead of it, and each link between them is there, one npm put its own copy in place of too', async () => {
    const [app, tools] = ['owner/app', 'shared/tools'];
    const w = mkSent((code) => {
      writeAt(code, 'package.json', `${JSON.stringify({ name: 'app', private: true, scripts: { preinstall: 'node said.js app', test: 'node probe.js' }, dependencies: { copied: 'file:published', tool: 'file:../../shared/tools/tool' } })}\n`);
      writeAt(code, 'said.js', "const fs = require('fs');\nconst log = require('path').join(process.env.HOME, 'installs');\nfs.appendFileSync(log, process.argv[2] + '\\n');\n");
      // What npm installs under this name when its package.json asks for the published one.
      writeAt(code, 'published/package.json', '{ "name": "copied", "version": "1.0.0" }\n');
      writeAt(code, 'published/index.js', "module.exports = 'the copy';\n");
      writeAt(code, '.workkit/settings.json', enabledWith({ beforeInstall: ['true'] }));
      writeAt(code, 'probe.js', [
        "const fs = require('fs');",
        "const path = require('path');",
        'const own = (name) => fs.realpathSync(path.join(__dirname, "node_modules", name));',
        "const top = path.resolve(__dirname, '..', '..');",
        'console.log(`seen: ${JSON.stringify({',
        "  installs: fs.readFileSync(path.join(process.env.HOME, 'installs'), 'utf8').trim().split('\\n'),",
        "  tool: [require('tool'), path.relative(top, own('tool')).split(path.sep)],",
        "  copied: [require('copied'), path.relative(top, own('copied')).split(path.sep)],",
        `  origin: require(${JSON.stringify(RUN_JS)}).execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: own('tool'), encoding: 'utf8' }).trim(),`,
        '})}`);',
        '',
      ].join('\n'));
    }, {
      folder: '.', at: app, beside: [{ at: tools, slug: 'acme/tools' }], links: [{ from: `${app}/node_modules/tool`, to: `${tools}/tool` }, { from: `${app}/node_modules/copied`, to: `${tools}/copied` }],
    }, (beside) => {
      writeAt(beside, '0/package.json', `${JSON.stringify({ name: 'tools', private: true, scripts: { preinstall: 'node said.js tools' } })}\n`);
      writeAt(beside, '0/said.js', "require('fs').appendFileSync(require('path').join(process.env.HOME, 'installs'), process.argv[2] + '\\n');\n");
      for (const name of ['tool', 'copied']) {
        writeAt(beside, `0/${name}/package.json`, `{ "name": "${name}", "version": "1.0.0" }\n`);
        writeAt(beside, `0/${name}/index.js`, `module.exports = 'the linked ${name}';\n`);
      }
    });
    const { said } = await session(w);
    const output = answered(w, 'output');
    const seen = output.split('\n').find((line) => line.startsWith('seen: '));
    assert.ok(seen, `the tests' own output came back, got: ${output}${said}`);
    assert.deepStrictEqual(JSON.parse(seen.slice('seen: '.length)), {
      installs: ['tools', 'app'],
      tool: ['the linked tool', `${tools}/tool`.split('/')],
      copied: ['the linked copied', `${tools}/copied`.split('/')],
      origin: 'https://github.com/acme/tools.git',
    });
  });

  test('an install that fails in a repo sent beside the code: the fault names the step and that repo, and no test ran', async () => {
    const w = mkSent((code) => {
      writeAt(code, 'package.json', manifest({ test: 'node tests.js' }));
      writeAt(code, 'tests.js', "console.log('the tests ran');\n");
    }, { folder: '.', at: 'owner/app', beside: [{ at: 'shared/tools', slug: 'acme/tools' }] }, (beside) => {
      writeAt(beside, '0/package.json', manifest({ preinstall: 'exit 7' }));
    });
    const { said } = await session(w);
    const { code, fault } = JSON.parse(answered(w, 'result.json'));
    assert.ok(code !== 0 && ['ci-install.js', 'shared/tools'].every((name) => String(fault).includes(name)), `got: ${code} ${fault}, said: ${said}`);
    assert.ok(!answered(w, 'output').includes('the tests ran'), 'no test ran');
  });

  test('a run or a part in another shape: exit 1, nothing pushed', async () => {
    const w = mkSent((code) => writeAt(code, 'pkg/package.json', manifest({ test: 'exit 0' })));
    const before = branches(w);
    const shapes = [['main', '1/1'], [`../${RUN}`, '1/1'], [`${RUN} --force`, '1/1'], [RUN, '1'], [RUN, '0/1'], [RUN, '2/1'], [RUN, '']];
    for (const args of shapes) {
      const { code, said } = await session(w, { args });
      assert.strictEqual(code, 1, `${JSON.stringify(args)}: exit 1, said: ${said}`);
      assert.deepStrictEqual(branches(w), before, `${JSON.stringify(args)}: the home repo is as it was`);
    }
  });

  test('the sent branch gone when the tests are over: no result is pushed', async () => {
    const w = mkSent((code, bare) => {
      writeAt(code, 'pkg/package.json', manifest({ test: 'node drops.js' }));
      writeAt(code, 'pkg/drops.js', `require(${JSON.stringify(RUN_JS)}).spawnSync('git', ['--git-dir', ${JSON.stringify(bare)}, 'update-ref', '-d', 'refs/heads/${SENT}']);\n`);
    });
    const { said } = await session(w);
    const left = branches(w).map((line) => line.split(' ')[0]);
    assert.ok(!left.includes(SENT), `the tests dropped the sent branch, left: ${left}, said: ${said}`);
    const held = left.flatMap((name) => w.inHome('ls-tree', '--name-only', name).trim().split('\n'));
    assert.ok(!held.includes('result.json'), `no branch holds a result, got: ${held}, said: ${said}`);
  });
});

/** The skip value of a case that hands files to another group of this user's: Windows has none, and a user may be in one alone. */
const otherGroup = () => (IS_WINDOWS ? undefined : process.getgroups().find((gid) => gid !== fs.statSync(mkTmp('cloud-group-')).gid));
const NO_GROUP = otherGroup() === undefined && 'this user has no second group to hand a file to';

describe('cloud session: its user', () => {
  test('the first step\'s environment: a certificate file\'s copy in the home, a proxy as it is, by Node\'s own support for it where this Node has one, and no other variable of the session', async () => {
    const [dir, home] = [mkTmp('cloud-network-'), mkTmp('cloud-network-home-')];
    const certificate = path.join(dir, 'proxy-ca.pem');
    fs.writeFileSync(certificate, 'a made-up certificate\n');
    const outer = {
      NODE_EXTRA_CA_CERTS: certificate, HTTPS_PROXY: 'http://127.0.0.1:9', ELECTRON_GET_USE_PROXY: '1', WORKKIT_CASE_OUTER: 'outer', NODE_USE_ENV_PROXY: '0',
    };
    const [made, first, older] = await underEnv(outer, () => ['24.0.0', '22.21.0', '22.20.9'].map((version) => machine().stepEnv({ name: 'runner', home }, version, NODE_DIR, dir)));
    const copy = made.NODE_EXTRA_CA_CERTS;
    assert.ok(String(copy).startsWith(`${home}${path.sep}`),`the variable names a file in the home, got: ${copy}`);
    assert.strictEqual(fs.readFileSync(copy, 'utf8'), 'a made-up certificate\n', 'the file\'s copy');
    assert.strictEqual(made.HTTPS_PROXY, 'http://127.0.0.1:9', 'the proxy');
    const waysOf = (env) => [env.NODE_USE_ENV_PROXY, env.ELECTRON_GET_USE_PROXY];
    assert.deepStrictEqual([made, first, older].map(waysOf), [['1', ''], ['1', ''], ['0', '1']], 'Node\'s own way to it, and as the machine has it on an older one');
    assert.strictEqual(Object.hasOwn(made, 'WORKKIT_CASE_OUTER'), false, 'nothing else of the session\'s own');
  });

  test('javaHomes: each Java a package put on the machine, under the name GitHub\'s runner gives its version; a second name of one, and a folder with no java in it, are none', () => {
    const jvms = mkTmp('cloud-jvms-');
    for (const name of ['java-21-openjdk-amd64', 'temurin-17-jdk-amd64', 'java-1.21.0-openjdk-amd64']) writeAt(jvms, `${name}/bin/java`, '');
    fs.mkdirSync(path.join(jvms, 'java-11-openjdk-amd64'));
    assert.deepStrictEqual(machine().javaHomes(jvms), {
      JAVA_HOME_17_X64: path.join(jvms, 'temurin-17-jdk-amd64'), JAVA_HOME_21_X64: path.join(jvms, 'java-21-openjdk-amd64'),
    });
    assert.deepStrictEqual(machine().javaHomes(path.join(jvms, 'not-there')), {}, 'a machine with none');
  });

  test('handTo gives the home\'s files and links away, and nothing a link in it leads to outside', { skip: NO_GROUP }, () => {
    const dir = mkTmp('cloud-hand-');
    writeAt(dir, 'home/work/own.txt', 'own\n');
    writeAt(dir, 'outside/kept.txt', 'kept\n');
    fs.symlinkSync(path.join(dir, 'outside'), path.join(dir, 'home', 'out'));
    const groupOf = (rel) => fs.lstatSync(path.join(dir, rel)).gid;
    const outside = ['outside', 'outside/kept.txt'];
    const before = outside.map(groupOf);
    const gid = otherGroup();
    machine().handTo({ home: path.join(dir, 'home'), uid: process.getuid(), gid });
    assert.deepStrictEqual(['home', 'home/work', 'home/work/own.txt', 'home/out'].map(groupOf), [gid, gid, gid, gid], 'the home, a folder, a file and the link itself');
    assert.deepStrictEqual(outside.map(groupOf), before, 'what the link leads to');
  });
});

// Node's list in nodejs.org's order, by date: a patch of an older version is above a newer one's.
const INDEX = [
  { version: 'v27.1.0', date: '2026-12-16', lts: false },
  { version: 'v22.21.1', date: '2026-12-10', lts: 'Jod' },
  { version: 'v24.13.0', date: '2026-12-09', lts: 'Krypton' },
  { version: 'v26.3.0', date: '2026-12-02', lts: 'Case' },
  { version: 'v26.2.0', date: '2026-11-18', lts: 'Case' },
  { version: 'v22.9.0', date: '2024-09-17', lts: false },
  { version: 'v22.1.0', date: '2024-05-02', lts: false },
];

/** npm's registry on this computer, holding a Linux Node of `version`: this Node, saying so in WORKKIT_CASE_NODE. */
const registry = async (t, version) => {
  const dir = mkTmp('cloud-registry-');
  const bin = path.join(dir, 'package', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  stubToolJs(bin, 'node', `process.env.WORKKIT_CASE_NODE = ${JSON.stringify(version)};\n${handOverJs(process.execPath)}`);
  writeAt(dir, 'package/package.json', JSON.stringify({ name: 'node-linux-x64', version }));
  const packed = spawnSync('tar', ['-czf', 'node.tgz', 'package'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(packed.status, 0, `the package is packed, got: ${packed.stderr}`);
  const tgz = fs.readFileSync(path.join(dir, 'node.tgz'));
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    if (req.url.endsWith('.tgz')) {
      res.end(tgz);
      return;
    }
    const held = {
      name: 'node-linux-x64',
      version,
      dist: {
        tarball: `http://127.0.0.1:${server.address().port}/node-linux-x64/-/node-linux-x64-${version}.tgz`,
        integrity: `sha512-${createHash('sha512').update(tgz).digest('base64')}`,
        shasum: createHash('sha1').update(tgz).digest('hex'),
      },
    };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url.endsWith(`/${version}`) ? held : { name: held.name, 'dist-tags': { latest: version }, versions: { [version]: held } }));
  }).listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${server.address().port}/`, asked: () => asked.filter((url) => url.startsWith('/node-')) };
};

describe('cloud session: its Node', () => {
  test('nodeFor: lts/*, lts/jod, 22 and 22.1.0 each name the newest version of the list that fits', () => {
    const wanted = {
      'lts/*': '26.3.0', 'lts/jod': '22.21.1', 22: '22.21.1', '22.1.0': '22.1.0',
    };
    for (const [version, exact] of Object.entries(wanted)) assert.strictEqual(machine().nodeFor(version, INDEX), exact, version);
  });

  test('the Node that runs the session asks npm\'s registry for nothing; another one comes from there, and the tests run on it', { skip: NO_SESSION }, async (t) => {
    const OTHER = '99.1.0';
    const npm = await registry(t, OTHER);
    const ranOn = async (node) => {
      const w = mkSent((code) => {
        writeAt(code, 'pkg/package.json', manifest({ test: 'node says.js' }));
        // A Node release keeps npm in lib/ beside its bin/, where a program may start it by path.
        writeAt(code, 'pkg/says.js', [
          "const fs = require('fs');",
          "const path = require('path');",
          `const { onPath } = require(${JSON.stringify(RUN_JS)});`,
          "const npm = path.join(path.dirname(fs.realpathSync(onPath('node'))), '..', 'lib', 'node_modules', 'npm', 'bin');",
          "const leads = (tool) => fs.existsSync(path.join(npm, `${tool}-cli.js`)) && fs.realpathSync(onPath(tool)) === fs.realpathSync(path.join(npm, `${tool}-cli.js`));",
          "console.log(`the case's node: ${process.env.WORKKIT_CASE_NODE ?? 'this one'}`);",
          "console.log(`its own tools: ${['npm', 'npx'].filter(leads)}`);",
          '',
        ].join('\n'));
      }, { node });
      writeAt(w.home, '.npmrc', `registry=${npm.url}\n`);
      const { said } = await session(w, { env: { NPM_CONFIG_REGISTRY: npm.url } });
      return `${answered(w, 'output')}${said}`;
    };
    const own = await ranOn(process.versions.node);
    assert.ok(own.includes('the case\'s node: this one'), `the tests ran on this Node, got: ${own}`);
    assert.deepStrictEqual(npm.asked(), [], 'and nothing was downloaded for them');
    const other = await ranOn(OTHER);
    assert.ok(other.includes(`the case's node: ${OTHER}`), `the tests ran on the one asked for, got: ${other}, asked: ${npm.asked()}`);
    assert.ok(other.split('\n').includes('its own tools: npm,npx'), `npm and npx are in its lib folder, and PATH's lead there, got: ${other}`);
  });
});
