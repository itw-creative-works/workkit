// Tests for workflow/script-shell.sh, npm's script shell: a green root `npm test`
// records the tree it proved, every other green test run records its package,
// a test event runs script-shell.js under npm's own node and, under a node below
// the floor, runs unrecorded, an install-time script in an opted-in repo is
// followed by the git hooks' re-point, and every other script passes straight through.
// The detached run and the checks before it are script-shell-detached.test.js;
// the world both run npm in is test/lib/script-shell.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, run, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  IS_WINDOWS, NO_RC, shellPath, which, joinPath, stubToolJs, handOverJs, linkTool, spawnBash, NODE_DIR, SYSTEM_PATH,
} = require('../lib/platform');
const { reviewMarkerPath, suiteLogPath, suiteMarkerPath, treeHash } = require('../lib/suite-record');
const { recordingNode } = require('../lib/node-fakes');
const { readArgv } = require('../lib/argv-log');
const {
  scratchNpmrc, cleanup, git, skipWithoutWrapper, mkRepo, mkWorld, npm, recorded, packaged, assertRecord,
} = require('../lib/script-shell');
const { gateOn: gateIn } = require('../lib/real-gate');
const { kitUnder } = require('../lib/kit-under');
const { treeId } = require('../../workflow/lib/tree-hash');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { linesOf } = require('../lib/run-lists');
const { coreBin } = require('../lib/workkit-bin');
const { SUITE } = require('../lib/runner-world');

const ROOT = path.join(__dirname, '..', '..');
const KIT_HOOKS = path.join(ROOT, 'workflow', 'githooks');

const OPT_IN = OPT_IN_SHAPES.current;
const DECLINED = '{ "enabled": false }\n';
// A prepare script that takes the hooks path for the repo's own hooks, as husky's does.
const HUSKY = 'git config core.hooksPath .husky/_';

// A committed repo whose package.json carries <scripts>; `settings` is its
// .workkit/settings.json text, none when null.
const repoWith = (scripts, settings = OPT_IN) => mkRepo({ scripts },
  settings === null ? {} : { '.workkit/settings.json': settings });

const hooksPathOf = (repo) => git(repo, 'config', '--local', '--get', 'core.hooksPath');
const isOurs = (value) => value !== '' && fs.existsSync(value) && fs.realpathSync(value) === fs.realpathSync(KIT_HOOKS);

// `npm install` in <repo> as the owner's terminal runs it: no Claude session; <env> over the world's.
const install = (world, repo, env = {}) => npm(world, repo, ['install', '--no-audit', '--no-fund'], world.wrapper, { CLAUDECODE: undefined, ...env });

// A folder holding an npm that runs on this suite's node by its absolute path,
// so a run's PATH may hold another node, or a stand-in, without npm starting it.
const npmOnOwnNode = (world) => {
  const bin = path.join(world.root, 'npm-bin');
  fs.mkdirSync(bin);
  const cli = IS_WINDOWS ? path.join(NODE_DIR, 'node_modules', 'npm', 'bin', 'npm-cli.js') : fs.realpathSync(which('npm', NODE_DIR));
  stubToolJs(bin, 'npm', handOverJs(process.execPath, [cli]));
  return bin;
};

/** The stand-in `node` recordingNode writes in <dir>, recording each start to <log>, reading as v<older> when given. */
const nodeAt = (dir, log, older) => path.join(recordingNode(dir, { log, older }), 'node');
/** The starts in <log> that ran workflow/script-shell.js. */
const shellStarts = (log) => readArgv(log).filter((argv) => argv.some((a) => path.basename(a) === 'script-shell.js'));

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
  const res = spawnBash([...NO_RC, shellPath(path.join(ROOT, 'workflow', 'script-shell.sh')), '-c', `${call.npm_lifecycle_script}${args}`], {
    cwd: repo, env: { ...call, ...over }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `the wrapper finished: ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

// A line in the kit's voice, at any indent: a level glyph and a space. Kept as printed.
const KIT_LINE = /^ *[✓·›⚠✖⏳] /;
const kitLines = (text) => linesOf(text).filter((line) => KIT_LINE.test(line));

// What the wrapper's run reaches in the kit, by its path from the kit root: the
// engine, whose Node half runs the test event, the hooks' rules it reads (the
// hold's, the records', the CHANGELOG check's) and the default settings.
const WRAPPER_PARTS = ['workflow', 'hooks', 'defaults/settings.json'];

// The wrapper and what it reaches, copied in the kit's layout to <world.root>/kit
// so a case may rewrite it, its workflow/ linked as <world.root>/claude/workkit.
// On Windows the exe reaches it through WORKKIT_CLAUDE_HOME (native, as mkWorld
// passes it); `file` is the copy in node's spelling.
const mkWrapperCopy = (world) => {
  const claude = path.join(world.root, 'claude');
  const kit = path.join(world.root, 'kit');
  for (const part of WRAPPER_PARTS) {
    fs.cpSync(path.join(ROOT, ...part.split('/')), path.join(kit, ...part.split('/')), { recursive: true });
  }
  fs.mkdirSync(claude, { recursive: true });
  fs.symlinkSync(path.join(kit, 'workflow'), path.join(claude, 'workkit'), 'junction');
  const file = path.join(kit, 'workflow', 'script-shell.sh');
  return IS_WINDOWS
    ? { shell: world.wrapper, env: { WORKKIT_CLAUDE_HOME: claude }, file }
    : { shell: shellPath(file), env: {}, file };
};

// The lines a green run with CI set prints in place of its record.
const CI_SUITE_LINE = 'script-shell: the suite passed, but CI is set, so no record was written; run npm test again without CI';
const CI_RUN_LINE = 'script-shell: the run passed, but CI is set, so no record was written; run it again without CI';
// A detached run relays every body line on stdout, so a line is read from both streams.
const linesOfBoth = (res) => linesOf(`${res.out}\n${res.err}`);
// The line a green run under --filter prints in place of its record.
const FILTER_LINE = 'script-shell: the run passed, but --filter left cases out, so no record was written';
const saysCi = (res) => `${res.out}${res.err}`.includes('CI is set');

// The commit gate, through the hooks module, asked about what <repo> has
// staged, on a machine whose npm names the world's script shell.
const gateOn = (world, repo) => gateIn(repo, { ...world.env, NPM_CONFIG_USERCONFIG: scratchNpmrc(world.wrapper) });

describe('script-shell', { skip: skipWithoutWrapper() }, () => {
  describe('script-shell: the root test records the tree it proved', () => {
    test('a green root npm test: exit 0, output streamed, the record holds the tree, no package record', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "console.log(\'streamed-green\')"' } });
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test']);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.err}`);
      assert.ok(res.out.includes('streamed-green'), `the script's output reaches the caller, got: ${res.out}`);
      assertRecord(recorded(world, repo), tree, 'the record holds the working tree it proved');
      assert.strictEqual(packaged(world, repo), undefined, 'the whole root suite never writes the package record');
      cleanup(world.root); cleanup(repo);
    });

    test("a red root npm test: npm's exit code, no record", () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo streamed-red && exit 3' } });
      const res = npm(world, repo, ['test']);
      assert.strictEqual(res.code, 3, `the script's code comes back, got: ${res.code} ${res.err}`);
      assert.ok(res.out.includes('streamed-red'), `the failure output reaches the caller, got: ${res.out}`);
      assert.strictEqual(recorded(world, repo), undefined, 'a red run proves nothing');
      cleanup(world.root); cleanup(repo);
    });

    test('a script that edits a committed file during the run writes no record', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo edited > app.js' } });
      const res = npm(world, repo, ['test']);
      assert.strictEqual(res.code, 0, 'the run itself is green');
      assert.strictEqual(recorded(world, repo), undefined, 'the tree it ended on is not the tree it proved');
      assert.ok(res.out.includes('script-shell: the suite passed, but the tree changed during the run, so no record was written; run npm test again\n'), `one line on the terminal says why, got: ${res.out}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a tree that cannot be hashed after the run: exit 1, the line names the hash, no record', () => {
      const world = mkWorld();
      // A git ahead on PATH refuses `add` once the suite has left its flag, so the
      // hash before the run succeeds and the one after it fails.
      const bin = path.join(world.root, 'git-shim');
      const flag = path.join(world.root, 'break-hash');
      fs.mkdirSync(bin);
      stubToolJs(bin, 'git', [
        `if (require('fs').existsSync(${JSON.stringify(flag)}) && process.argv.slice(2).includes('add')) {`,
        "  process.stderr.write('git: add refused\\n');",
        '  process.exitCode = 1;',
        `} else {\n${handOverJs(which('git'))}\n}`,
      ].join('\n'));
      const repo = mkRepo({ scripts: { test: ': > "$WORKKIT_CASE_FLAG"' } });
      const res = npm(world, repo, ['test'], world.wrapper, { PATH: joinPath(bin, NODE_DIR, SYSTEM_PATH), WORKKIT_CASE_FLAG: shellPath(flag) });
      assert.ok(fs.existsSync(flag), 'the suite ran and left its flag');
      assert.strictEqual(res.code, 1, `a green run with no hash is not green, got: ${res.code} ${res.out} ${res.err}`);
      assert.ok(res.out.includes('script-shell: the suite passed, but the tree of ')
        && res.out.includes(' could not be hashed, so no record was written\n'), `the line names the hash, got: ${res.out}`);
      assert.ok(!res.out.includes('the tree changed during the run'), `never read as a changed tree, got: ${res.out}`);
      assert.strictEqual(recorded(world, repo), undefined, 'no record was written');
      cleanup(world.root); cleanup(repo);
    });

  });

  describe('script-shell: the node a test event runs under', () => {
    test('script-shell.js runs under the node npm_node_execpath names, and under the node on PATH once that is unset; each run records the tree', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: DUMPING } }, { 'dump.js': DUMP_JS });
      const tree = treeHash(repo);
      const onPath = path.join(world.root, 'path-node.log');
      const named = path.join(world.root, 'named-node.log');
      const PATH = joinPath(npmOnOwnNode(world), recordingNode(path.join(world.root, 'path-node'), { log: onPath }), SYSTEM_PATH);
      const call = npmCall(world, repo, { PATH });
      const npmNode = nodeAt(path.join(world.root, 'named-node'), named);
      fs.rmSync(onPath, { force: true });

      const byName = asNpm(repo, call, { npm_node_execpath: npmNode });
      assert.strictEqual(byName.code, 0, `exit 0, got: ${byName.out} ${byName.err}`);
      assert.strictEqual(shellStarts(named).length, 1, `script-shell.js ran under the named node, its starts: ${JSON.stringify(readArgv(named))}`);
      assert.deepStrictEqual(shellStarts(onPath), [], 'and never under the node on PATH');
      assertRecord(recorded(world, repo), tree, 'the run under the named node records the tree');

      fs.rmSync(suiteMarkerPath(world.workflowHome, repo));
      fs.rmSync(named, { force: true });
      const byPath = asNpm(repo, call, { npm_node_execpath: undefined });
      assert.strictEqual(byPath.code, 0, `exit 0, got: ${byPath.out} ${byPath.err}`);
      assert.strictEqual(shellStarts(onPath).length, 1, `script-shell.js ran under the node on PATH, its starts: ${JSON.stringify(readArgv(onPath))}`);
      assert.deepStrictEqual(shellStarts(named), [], 'and never under the one no longer named');
      assertRecord(recorded(world, repo), tree, 'the run under the node on PATH records the tree');
      cleanup(world.root); cleanup(repo);
    });

    test('under a node below the floor, bare, narrowed or supervised: the script runs, its code comes back, no record, and the unrecorded line only in a repo with .workkit/settings.json', () => {
      const world = mkWorld();
      const older = nodeAt(path.join(world.root, 'older-node'), path.join(world.root, 'older.log'), '20.15.1');
      const LINE = 'npm test: this Node is v20.15.1; the kit needs 22.22 or newer, so this run is not recorded';
      const shapes = [
        ['a bare root run', '', {}],
        ['a narrowed run', ' only/one.test.js', {}],
        ['a supervised root run', '', { WORKKIT_SUPERVISED: '1' }],
      ];
      for (const [kind, settings] of [['an opted-in repo', OPT_IN], ['a repo with no settings', null]]) {
        const repo = mkRepo({ scripts: { test: DUMPING } },
          { 'dump.js': DUMP_JS, ...(settings ? { '.workkit/settings.json': settings } : {}) });
        const call = npmCall(world, repo, {});
        for (const [shape, args, env] of shapes) {
          const label = `${kind}, ${shape}`;
          for (const code of ['0', '3']) {
            const res = asNpm(repo, call, { npm_node_execpath: older, WORKKIT_CASE_CODE: code, ...env }, args);
            const said = linesOfBoth(res);
            assert.strictEqual(res.code, Number(code), `${label}, exit ${code}: the script's own code, got: ${res.out} ${res.err}`);
            assert.strictEqual(said.filter((line) => line === 'ran-2').length, 1, `${label}, exit ${code}: the script ran once, got: ${res.out} ${res.err}`);
            assert.strictEqual(said.filter((line) => line === LINE).length, settings ? 1 : 0, `${label}, exit ${code}: the unrecorded line ${settings ? 'once' : 'never'}, got: ${res.out} ${res.err}`);
          }
        }
        assert.strictEqual(recorded(world, repo), undefined, `${kind}: no record was written`);
        assert.strictEqual(packaged(world, repo), undefined, `${kind}: and no package record`);
        cleanup(repo);
      }
      cleanup(world.root);
    });

    test('an install-time script under a node below the floor, in an opted-in repo: it runs once, its code comes back, the floor line once, and the hooks are not put back', () => {
      const world = mkWorld();
      const older = nodeAt(path.join(world.root, 'older-node'), path.join(world.root, 'older.log'), '20.15.1');
      const FLOOR = 'workkit: this Node is v20.15.1; the kit needs 22.22 or newer';
      const prepare = `node dump.js && echo ran-$((1+1)) && ${HUSKY} && node -e "process.exit(Number(process.env.WORKKIT_CASE_CODE || 0))"`;
      const repo = mkRepo({ scripts: { prepare } }, { 'dump.js': DUMP_JS, '.workkit/settings.json': OPT_IN });
      const call = npmCall(world, repo, {}, ['run', 'prepare']);
      git(repo, 'config', '--local', '--unset', 'core.hooksPath');
      const res = asNpm(repo, call, { npm_node_execpath: older, WORKKIT_CASE_CODE: '3' });
      const said = linesOfBoth(res);
      assert.strictEqual(res.code, 3, `the script's own code, got: ${res.out} ${res.err}`);
      assert.strictEqual(said.filter((line) => line === 'ran-2').length, 1, `the script ran once, got: ${res.out} ${res.err}`);
      assert.strictEqual(said.filter((line) => line === FLOOR).length, 1, `the floor line once, got: ${res.out} ${res.err}`);
      assert.strictEqual(hooksPathOf(repo), '.husky/_', 'core.hooksPath is the script\'s, never put back');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: the wrapper is parsed whole before the run', () => {
    test('an in-place rewrite of the wrapper during the run changes nothing: green, the record holds the tree', () => {
      const world = mkWorld();
      const kit = mkWrapperCopy(world);
      const repo = mkRepo({ scripts: {
        test: 'c=$(cat "$WORKKIT_CASE_COPY"); printf \'# a line added while the suite ran\\n%s\\n\' "$c" > "$WORKKIT_CASE_COPY"; echo rewrote',
      } });
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test'], kit.shell, { ...kit.env, WORKKIT_CASE_COPY: shellPath(kit.file) });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.err}`);
      assert.ok(res.out.includes('rewrote'), `the suite ran to its end, got: ${res.out}`);
      assert.strictEqual(fs.readFileSync(kit.file, 'utf8').split('\n')[0], '# a line added while the suite ran', 'the wrapper on disk was rewritten while it ran');
      // The body's lines reach stdout through the log; its closing line is the one expected.
      const shellLines = res.out.split('\n').filter((l) => l.startsWith('script-shell:'));
      assert.ok(!`${res.out}${res.err}`.includes('command not found') && !res.err.includes('script-shell:')
        && shellLines.every((l) => l === 'script-shell: exit 0'), `the running shell read no fragment, got: ${res.out} ${res.err}`);
      assertRecord(recorded(world, repo), tree, 'the record holds the tree it proved');
      cleanup(world.root); cleanup(repo);
    });

    test('a record that cannot be written: exit 1, the line names it, no record', () => {
      const world = mkWorld();
      const kit = mkWrapperCopy(world);
      const repo = mkRepo({ scripts: { test: 'exit 0' } });
      fs.mkdirSync(path.join(world.workflowHome, 'markers'), { recursive: true });
      fs.writeFileSync(path.join(world.workflowHome, 'markers', 'claude-suite-marker'), '');
      const res = npm(world, repo, ['test'], kit.shell, kit.env);
      assert.strictEqual(res.code, 1, `a green run with no record is not green, got: ${res.code} ${res.err}`);
      assert.ok(res.out.includes('script-shell: the suite passed, but the record of ')
        && res.out.includes(' could not be written'), `the script-shell line says why, got: ${res.out}`);
      assert.strictEqual(recorded(world, repo), undefined, 'no record was written');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: every other green test run records its package', () => {
    test('a narrowed root run (npm test -- <file>) green: the package record holds `.` under the tree, no suite record', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } });
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test', '--', 'only/one.test.js']);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.err}`);
      assert.deepStrictEqual(packaged(world, repo), [`${tree} .`], 'the tree it ran on, then the root package');
      assert.strictEqual(recorded(world, repo), undefined, 'a narrowed run never touches the suite record');
      cleanup(world.root); cleanup(repo);
    });

    test('a nested package npm test green, run from its folder: the package record holds its folder', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'exit 0' } }, {
        'packages/foo/package.json': { name: 'foo', scripts: { test: 'echo nested-ran' } },
      });
      const tree = treeHash(repo);
      const res = npm(world, path.join(repo, 'packages', 'foo'), ['test']);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.err}`);
      assert.ok(res.out.includes('nested-ran'), `the nested script ran, got: ${res.out}`);
      assert.deepStrictEqual(packaged(world, repo), [`${tree} packages/foo`], 'the folder relative to the root');
      assert.strictEqual(recorded(world, repo), undefined, 'a nested suite is not the root suite');
      cleanup(world.root); cleanup(repo);
    });

    test('a workspace package run from the root (-w) green: the package record holds its folder', () => {
      const world = mkWorld();
      const repo = mkRepo({ workspaces: ['packages/*'], scripts: { test: 'exit 0' } }, {
        'packages/foo/package.json': { name: 'foo', scripts: { test: 'echo package-ran' } },
      });
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test', '-w', 'foo']);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.err}`);
      assert.ok(res.out.includes('package-ran'), `the workspace package's script ran, got: ${res.out}`);
      assert.deepStrictEqual(packaged(world, repo), [`${tree} packages/foo`], "the workspace package's folder, never the root");
      assert.strictEqual(recorded(world, repo), undefined, "a workspace package's suite is not the root suite");
      cleanup(world.root); cleanup(repo);
    });

    test("a red narrowed run: npm's exit code, no package record", () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(3)"' } });
      const res = npm(world, repo, ['test', '--', 'only/one.test.js']);
      assert.strictEqual(res.code, 3, `the script's code comes back, got: ${res.code} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'a red run proves nothing');
      assert.strictEqual(recorded(world, repo), undefined, 'and no suite record either');
      cleanup(world.root); cleanup(repo);
    });

    test('a narrowed run that edits a committed file writes no package record and says so', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo edited > app.js' } });
      const res = npm(world, repo, ['test', '--', 'only/one.test.js']);
      assert.strictEqual(fs.readFileSync(path.join(repo, 'app.js'), 'utf8').startsWith('edited'), true, 'the script edited the file');
      assert.strictEqual(packaged(world, repo), undefined, 'the tree it ended on is not the tree it ran on');
      assert.strictEqual(res.code, 0, `a green run whose tree changed still exits 0, got: ${res.code} ${res.err}`);
      assert.match(`${res.out}\n${res.err}`, /^script-shell: the run passed, but the tree changed during it, /m, `the package run's line says the tree changed, got: ${res.out} ${res.err}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a second package green on the same tree gets its own line', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } }, {
        'packages/foo/package.json': { name: 'foo', scripts: { test: 'exit 0' } },
      });
      const tree = treeHash(repo);
      assert.strictEqual(npm(world, repo, ['test', '--', 'only/one.test.js']).code, 0, 'the narrowed root run is green');
      assert.strictEqual(npm(world, path.join(repo, 'packages', 'foo'), ['test']).code, 0, 'the nested run is green');
      assert.deepStrictEqual(packaged(world, repo), [`${tree} .`, `${tree} packages/foo`], 'one line per package, each on the tree');
      cleanup(world.root); cleanup(repo);
    });

    test("workspace packages run with -w each record on their own id: an edit in one leaves the other's line proved", () => {
      const world = mkWorld();
      const packageFile = (name, extra = {}) => ({ name, version: '1.0.0', scripts: { test: 'exit 0' }, ...extra });
      const repo = mkRepo({ private: true, workspaces: ['packages/*'], scripts: { test: 'exit 0' } }, {
        'packages/a/package.json': packageFile('a'),
        'packages/a/index.js': 'module.exports = 1;\n',
        'packages/b/package.json': packageFile('b'),
        'packages/b/index.js': 'module.exports = 2;\n',
        'packages/c/package.json': packageFile('c', { dependencies: { a: '1.0.0' } }),
      });
      // Each package's id: the tree less the workspace packages it neither is nor depends on.
      const aId = treeHash(repo, ['packages/b', 'packages/c']);
      assert.strictEqual(npm(world, repo, ['test', '-w', 'a']).code, 0, 'a is green');
      assert.strictEqual(npm(world, repo, ['test', '-w', 'b']).code, 0, 'b is green');
      fs.writeFileSync(path.join(repo, 'packages', 'b', 'index.js'), 'module.exports = 20;\n');
      const bId = treeHash(repo, ['packages/a', 'packages/c']);
      assert.strictEqual(npm(world, repo, ['test', '-w', 'b']).code, 0, 'b is green after its edit');
      assert.deepStrictEqual(packaged(world, repo).sort(), [`${aId} packages/a`, `${bId} packages/b`].sort(), "a's line unchanged, b's on its new id");
      const root = git(repo, 'rev-parse', '--show-toplevel');
      const [proved] = kitUnder(world.env, 'records.js', 'pkgHolds', [[root, treeId(root, 'packages/a'), 'packages/a']]);
      assert.strictEqual(proved, true, 'a is still proved on the tree as it is now');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: a run with CI set writes no record', () => {
    test('a green root npm test with CI=true: exit 0, the suite ran, no suite record, one line says why', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "console.log(\'streamed-green\')"' } });
      const res = npm(world, repo, ['test'], world.wrapper, { CI: 'true' });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.err}`);
      assert.ok(res.out.includes('streamed-green'), `the suite ran as today, got: ${res.out}`);
      assert.strictEqual(recorded(world, repo), undefined, 'a run with CI set records nothing');
      assert.ok(res.out.split(/\r?\n/).includes(CI_SUITE_LINE), `the suite line on stdout, got: ${res.out}`);
      assert.strictEqual(res.err.includes('CI is set'), false, `never on stderr, got: ${res.err}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a green narrowed run with CI=true: exit 0, no package record, one line says why', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } });
      const res = npm(world, repo, ['test', '--', 'only/one.test.js'], world.wrapper, { CI: 'true' });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'a run with CI set writes no package record');
      assert.strictEqual(recorded(world, repo), undefined, 'and no suite record');
      assert.ok(res.out.split(/\r?\n/).includes(CI_RUN_LINE), `the run line on stdout, got: ${res.out}`);
      assert.strictEqual(res.err.includes('CI is set'), false, `never on stderr, got: ${res.err}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a green narrowed run with CI=false: CI is read as set, no package record, the run line', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } });
      const res = npm(world, repo, ['test', '--', 'only/one.test.js'], world.wrapper, { CI: 'false' });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'CI=false writes no package record');
      assert.ok(linesOfBoth(res).includes(CI_RUN_LINE), `the run line, got: ${res.out} ${res.err}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a green run with CI=true that edits a committed file: only the CI line prints, never the tree-changed one', () => {
      for (const [label, args, line] of [['root', ['test'], CI_SUITE_LINE], ['narrowed', ['test', '--', 'only/one.test.js'], CI_RUN_LINE]]) {
        const world = mkWorld();
        const repo = mkRepo({ scripts: { test: 'echo edited > app.js' } });
        const res = npm(world, repo, args, world.wrapper, { CI: 'true' });
        assert.strictEqual(res.code, 0, `${label}: exit 0, got: ${res.code} ${res.err}`);
        assert.ok(linesOfBoth(res).includes(line), `${label}: the CI line, got: ${res.out} ${res.err}`);
        assert.strictEqual(`${res.out}${res.err}`.includes('the tree changed during'), false, `${label}: no tree-changed line, got: ${res.out} ${res.err}`);
        assert.deepStrictEqual({ recorded: recorded(world, repo), packaged: packaged(world, repo) }, { recorded: undefined, packaged: undefined }, `${label}: no record of either kind`);
        cleanup(world.root); cleanup(repo);
      }
    });

    test('CI=1 and CI=false are each read as set: no record, the line', () => {
      for (const value of ['1', 'false']) {
        const world = mkWorld();
        const repo = mkRepo({ scripts: { test: 'exit 0' } });
        const res = npm(world, repo, ['test'], world.wrapper, { CI: value });
        assert.strictEqual(res.code, 0, `CI=${value}: exit 0, got: ${res.code} ${res.err}`);
        assert.strictEqual(recorded(world, repo), undefined, `CI=${value}: no record`);
        assert.ok(linesOfBoth(res).includes(CI_SUITE_LINE), `CI=${value}: the line, got: ${res.out} ${res.err}`);
        cleanup(world.root); cleanup(repo);
      }
    });

    test('CI empty, and CI not set: the record is written as today, no CI line', () => {
      for (const [label, ci] of [['CI empty', { CI: '' }], ['CI not set', { CI: undefined }]]) {
        const world = mkWorld();
        const repo = mkRepo({ scripts: { test: 'exit 0' } });
        const tree = treeHash(repo);
        const res = npm(world, repo, ['test'], world.wrapper, ci);
        assert.strictEqual(res.code, 0, `${label}: exit 0, got: ${res.code} ${res.err}`);
        assertRecord(recorded(world, repo), tree, `${label}: the record holds the tree`);
        assert.strictEqual(saysCi(res), false, `${label}: no CI line, got: ${res.out} ${res.err}`);
        cleanup(world.root); cleanup(repo);
      }
    });

    test("a red root npm test with CI=true: the suite's exit code, no CI line, no record", () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'exit 3' } });
      const res = npm(world, repo, ['test'], world.wrapper, { CI: 'true' });
      assert.strictEqual(res.code, 3, `the script's code comes back, got: ${res.code} ${res.err}`);
      assert.strictEqual(saysCi(res), false, `a red run says nothing of CI, got: ${res.out} ${res.err}`);
      assert.strictEqual(recorded(world, repo), undefined, 'a red run proves nothing');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: a run under --filter writes no record', () => {
    test('a green npm test -- --filter=alpha: exit 0, no record of either kind, one line says why', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo ran' } });
      const res = npm(world, repo, ['test', '--', '--filter=alpha']);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'a filtered run writes no package line');
      assert.strictEqual(recorded(world, repo), undefined, 'and no suite record');
      assert.ok(linesOfBoth(res).includes(FILTER_LINE), `the filter line, got: ${res.out} ${res.err}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a package whose own test script holds another tool\'s --filter=x ahead of workkit test: a plain green npm test writes its package line', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'exit 0' } }, {
        'packages/foo/package.json': { name: 'foo', scripts: { test: 'echo lint --filter=x && workkit test' } },
        'packages/foo/test/foo.test.js': SUITE("test('the foo case', () => {});"),
      });
      const tree = treeHash(repo);
      const res = npm(world, path.join(repo, 'packages', 'foo'), ['test'], world.wrapper, { PATH: joinPath(coreBin(), NODE_DIR, SYSTEM_PATH) });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      assert.ok(res.out.includes('the foo case'), `the runner ran the package's suite, got: ${res.out}`);
      assert.deepStrictEqual(packaged(world, repo), [`${tree} packages/foo`], 'the package line on the tree');
      assert.strictEqual(linesOfBoth(res).includes(FILTER_LINE), false, `no filter line, got: ${res.out} ${res.err}`);
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: a root run over workspace packages', () => {
    // A committed root on `workkit test` with its own suite and packages a and b, each one case `the <name> case`.
    const packagesRepo = () => {
      const pkg = (name) => ({
        [`packages/${name}/package.json`]: { name, private: true, scripts: { test: 'workkit test' } },
        [`packages/${name}/test/${name}.test.js`]: SUITE(`test('the ${name} case', () => {});`),
      });
      return mkRepo({ private: true, workspaces: ['packages/*'], scripts: { test: 'workkit test' } }, {
        'test/root.test.js': SUITE("test('the root case', () => {});"),
        ...pkg('a'),
        ...pkg('b'),
      });
    };

    test('a green filtered root run whose filter matches a package\'s case: that case ran, no suite record and no package line', () => {
      const world = mkWorld();
      const repo = packagesRepo();
      const res = npm(world, repo, ['test', '--', '--filter=a case'], world.wrapper, { PATH: joinPath(coreBin(), NODE_DIR, SYSTEM_PATH) });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      assert.strictEqual(linesOfBoth(res).map((line) => line.trim()).includes('✓ the a case'), true, `a's case ran, got: ${res.out} ${res.err}`);
      assert.strictEqual(recorded(world, repo), undefined, 'a filtered run writes no suite record');
      assert.strictEqual(packaged(world, repo), undefined, 'and no package writes its package line');
      cleanup(world.root); cleanup(repo);
    });

    test('green: the suite record holds the tree, and each package\'s line is on its own id', () => {
      const world = mkWorld();
      const repo = packagesRepo();
      const tree = treeHash(repo);
      // Each package's id: the tree less the package it neither is nor depends on.
      const aId = treeHash(repo, ['packages/b']);
      const bId = treeHash(repo, ['packages/a']);
      const res = npm(world, repo, ['test'], world.wrapper, { PATH: joinPath(coreBin(), NODE_DIR, SYSTEM_PATH) });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      assert.ok(res.out.includes('the a case') && res.out.includes('the b case'), `both packages ran, got: ${res.out}`);
      assertRecord(recorded(world, repo), tree, 'the record holds the tree the root run proved');
      assert.deepStrictEqual((packaged(world, repo) || []).sort(), [`${aId} packages/a`, `${bId} packages/b`].sort(), 'one line per package, each on its own id');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: a package run under a supervisor already', () => {
    test('no sh on PATH: the script shell\'s own line, script-shell: could not start sh, and 127', () => {
      const world = mkWorld();
      const repo = mkRepo({ private: true }, { 'packages/foo/package.json': { name: 'foo', scripts: { test: 'exit 0' } } });
      const bin = path.join(world.root, 'git-only');
      fs.mkdirSync(bin);
      linkTool(bin, which('git'));
      const pkg = path.join(repo, 'packages', 'foo');
      // The slot's log is placed under the home before sh starts, and git alone has no cygpath to read a shell-spelled one.
      const res = run(process.execPath, [path.join(ROOT, 'workflow', 'script-shell.js'), '-c', 'exit 0'], {
        cwd: pkg,
        env: {
          ...world.env,
          PATH: bin,
          WORKKIT_USER_DIR: world.workflowHome,
          WORKKIT_SUPERVISED: '1',
          npm_package_json: path.join(pkg, 'package.json'),
          npm_lifecycle_script: 'exit 0',
        },
      });
      assert.strictEqual(res.status, 127, `a shell's code for a program it cannot start, got: ${res.output}`);
      assert.match(res.output, /^script-shell: could not start sh: /m, `the script shell's line, got: ${res.output}`);
      assert.strictEqual(res.output.includes('detach:'), false, `no detach line, got: ${res.output}`);
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: everything else passes through', () => {
    test('another script: stdout and exit code exactly as plain sh gives them, no record of either kind', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { build: 'echo built && exit 4', test: 'exit 0' } });
      const wrapped = npm(world, repo, ['run', 'build']);
      const plain = npm(world, repo, ['run', 'build'], 'sh');
      assert.strictEqual(wrapped.code, 4, `the script's code comes back, got: ${wrapped.code}`);
      assert.strictEqual(wrapped.out, plain.out, 'the wrapper adds nothing to stdout');
      assert.strictEqual(recorded(world, repo), undefined, 'only the test event records');
      assert.strictEqual(packaged(world, repo), undefined, 'and only the test event writes the package record');
      cleanup(world.root); cleanup(repo);
    });

    test('another script, through a kit with no workflow/lib/*.sh: the same output and code as plain sh, and no node started', () => {
      const world = mkWorld();
      const kit = mkWrapperCopy(world);
      const lib = path.join(world.root, 'kit', 'workflow', 'lib');
      for (const name of fs.readdirSync(lib).filter((n) => n.endsWith('.sh'))) fs.rmSync(path.join(lib, name));
      const starts = path.join(world.root, 'node-starts.log');
      const PATH = joinPath(npmOnOwnNode(world), recordingNode(path.join(world.root, 'stand-in'), { log: starts }), SYSTEM_PATH);
      const repo = mkRepo({ scripts: { build: 'echo built && exit 4', test: 'exit 0' } });
      const wrapped = npm(world, repo, ['run', 'build'], kit.shell, { ...kit.env, PATH });
      const plain = npm(world, repo, ['run', 'build'], 'sh', { PATH });
      assert.strictEqual(wrapped.code, 4, `the script's code comes back, got: ${wrapped.code} ${wrapped.err}`);
      assert.strictEqual(wrapped.out, plain.out, 'the wrapper adds nothing to stdout');
      assert.deepStrictEqual(readArgv(starts), [], 'no node was started');
      cleanup(world.root); cleanup(repo);
    });

    test('a narrowed root run and another script: no suite log', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { build: 'echo built', test: 'echo ran' } });
      assert.strictEqual(npm(world, repo, ['test', '--', 'only/one.test.js']).code, 0, 'the narrowed run is green');
      assert.strictEqual(npm(world, repo, ['run', 'build']).code, 0, 'the other script is green');
      assert.ok(!fs.existsSync(suiteLogPath(world.workflowHome, repo)), 'no suite log under the workflow home');
      assert.ok(!fs.existsSync(path.join(repo, '.workkit', 'logs', 'suite.log')), 'no suite log in the repo');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: an install-time script re-points the git hooks', () => {
    test('a prepare that takes core.hooksPath for husky: after npm install it is ours again, the husky folder saved, the one set line printed', () => {
      const world = mkWorld();
      const repo = repoWith({ prepare: HUSKY });
      const res = install(world, repo);
      assert.strictEqual(res.code, 0, `npm install exits 0, got: ${res.out}${res.err}`);
      assert.ok(isOurs(hooksPathOf(repo)), `core.hooksPath is the kit's githooks, got: ${hooksPathOf(repo)}`);
      assert.strictEqual(git(repo, 'config', '--local', '--get', 'workkit.hooksPath'), '.husky/_', 'the repo\'s own folder is saved for ours to chain to');
      assert.deepStrictEqual(kitLines(res.err), [`✓ git hooks: set core.hooksPath → ${hooksPathOf(repo)}; the repo's own hooks in .husky/_ run after ours`], `the set line on stderr, flush left, got: ${res.err}; stdout: ${res.out}`);
      assert.deepStrictEqual(kitLines(res.out), [], `no line of ours on stdout, got: ${res.out}`);
      cleanup(world.root); cleanup(repo);
    });

    test('an opted-in repo whose hooks are already ours: the install prints nothing of ours and the hooks stay ours', () => {
      const world = mkWorld();
      const mark = path.join(world.root, 'prepared');
      const repo = repoWith({ prepare: 'echo prepared > "$WORKKIT_CASE_MARK"' });
      git(repo, 'config', 'core.hooksPath', KIT_HOOKS);
      const res = install(world, repo, { WORKKIT_CASE_MARK: shellPath(mark) });
      assert.strictEqual(res.code, 0, `npm install exits 0, got: ${res.out}${res.err}`);
      assert.strictEqual(fs.readFileSync(mark, 'utf8'), 'prepared\n', 'the prepare script ran');
      assert.deepStrictEqual(kitLines(`${res.out}\n${res.err}`), [], `no line of ours, got: ${res.out} ${res.err}`);
      assert.strictEqual(hooksPathOf(repo), KIT_HOOKS, 'core.hooksPath left as it was');
      cleanup(world.root); cleanup(repo);
    });

    test('a repo with no .workkit/settings.json: the install runs its prepare and starts no node', () => {
      const world = mkWorld();
      const mark = path.join(world.root, 'prepared');
      const repo = repoWith({ prepare: 'echo prepared > "$WORKKIT_CASE_MARK"' }, null);
      const starts = path.join(world.root, 'node-starts.log');
      const PATH = joinPath(npmOnOwnNode(world), recordingNode(path.join(world.root, 'stand-in'), { log: starts }), SYSTEM_PATH);
      const res = install(world, repo, { PATH, WORKKIT_CASE_MARK: shellPath(mark) });
      assert.strictEqual(res.code, 0, `npm install exits 0, got: ${res.out}${res.err}`);
      assert.strictEqual(fs.readFileSync(mark, 'utf8'), 'prepared\n', 'the prepare script ran');
      assert.deepStrictEqual(readArgv(starts), [], 'no node was started');
      cleanup(world.root); cleanup(repo);
    });

    test('npm run prepare that takes core.hooksPath and exits 3, in an opted-in repo: exit 3, and the hooks are ours again', () => {
      const world = mkWorld();
      const repo = repoWith({ prepare: `${HUSKY} && exit 3` });
      const res = npm(world, repo, ['run', 'prepare'], world.wrapper, { CLAUDECODE: undefined });
      assert.strictEqual(res.code, 3, `the script's own code comes back, got: ${res.code} ${res.out} ${res.err}`);
      assert.ok(isOurs(hooksPathOf(repo)), `core.hooksPath is the kit's githooks, got: ${hooksPathOf(repo)}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a prepare that exits 3 after taking the path: npm install fails, and the hooks are still ours', () => {
      const world = mkWorld();
      const repo = repoWith({ prepare: `${HUSKY} && exit 3` });
      const res = install(world, repo);
      assert.notStrictEqual(res.code, 0, `npm install fails with its script, got: ${res.code}`);
      assert.ok(isOurs(hooksPathOf(repo)), `core.hooksPath is the kit's githooks, got: ${hooksPathOf(repo)}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a repo with no settings, and one that declined: the install leaves core.hooksPath at husky\'s', () => {
      for (const [label, settings] of [['no .workkit/settings.json', null], ['a declined repo', DECLINED]]) {
        const world = mkWorld();
        const repo = repoWith({ prepare: HUSKY }, settings);
        assert.strictEqual(install(world, repo).code, 0, `${label}: npm install exits 0`);
        assert.strictEqual(hooksPathOf(repo), '.husky/_', `${label}: nothing re-pointed`);
        cleanup(world.root); cleanup(repo);
      }
    });

    test('npm run build in an opted-in repo: the script runs, core.hooksPath untouched', () => {
      const world = mkWorld();
      const mark = path.join(world.root, 'built');
      const repo = repoWith({ build: 'echo built > "$WORKKIT_CASE_MARK"' });
      git(repo, 'config', 'core.hooksPath', '.husky/_');
      const res = npm(world, repo, ['run', 'build'], world.wrapper, { WORKKIT_CASE_MARK: shellPath(mark) });
      assert.strictEqual(res.code, 0, `npm run build exits 0, got: ${res.err}`);
      assert.strictEqual(fs.readFileSync(mark, 'utf8'), 'built\n', 'the build script ran');
      assert.strictEqual(hooksPathOf(repo), '.husky/_', 'a script outside install time re-points nothing');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: the commit gate honors the record', () => {
    test('the gate blocks a staged code change, and after a green root run stands down', async () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'exit 0' } });
      fs.writeFileSync(path.join(repo, 'app.js'), 'const x = 2;\n');
      git(repo, 'add', 'app.js');
      // The review marker check 2 reads, so check 5 is what answers.
      const review = reviewMarkerPath(world.workflowHome, repo);
      fs.mkdirSync(path.dirname(review), { recursive: true });
      fs.writeFileSync(review, '');
      const before = await gateOn(world, repo);
      assert.notStrictEqual(before.deny, null, `no green run yet, so the commit is denied, got: ${before.context}`);
      assert.ok(before.deny.includes('Run `npm test` at the repo root'), `naming the fix, got: ${before.deny}`);
      assert.strictEqual(npm(world, repo, ['test']).code, 0, 'the root suite ran green');
      const after = await gateOn(world, repo);
      assert.strictEqual(after.deny, null, 'the record proves the staged tree');
      assert.strictEqual(after.context, 'commit-gate: suite proved: a green root `npm test` recorded this tree.', 'the stand-down line');
      cleanup(world.root); cleanup(repo);
    });

    test('a green root run with CI=true, then a commit of that tree: the gate refuses it for a missing record', async () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'exit 0' } });
      fs.writeFileSync(path.join(repo, 'app.js'), 'const x = 2;\n');
      git(repo, 'add', 'app.js');
      const review = reviewMarkerPath(world.workflowHome, repo);
      fs.mkdirSync(path.dirname(review), { recursive: true });
      fs.writeFileSync(review, '');
      assert.strictEqual(npm(world, repo, ['test'], world.wrapper, { CI: 'true' }).code, 0, 'the root suite ran green');
      const verdict = await gateOn(world, repo);
      assert.notStrictEqual(verdict.deny, null, `no record, so the commit is denied, got: ${verdict.context}`);
      assert.ok(verdict.deny.includes('Run `npm test` at the repo root'), `naming the fix, got: ${verdict.deny}`);
      cleanup(world.root); cleanup(repo);
    });
  });
});
