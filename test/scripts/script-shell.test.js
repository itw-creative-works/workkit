// Tests for workflow/script-shell.sh, npm's script shell: a green root `npm test` records the tree it proved, every
// other green test run records its package, a test event runs script-shell.js under npm's own node and, under a node
// below the floor, runs unrecorded, an install-time script in an opted-in repo is followed by the git hooks' re-point,
// a deploy event, npm run of the repo's deploy script or an npx call of the command it runs, is judged before its script
// runs and takes the owner's yes at the run's first event, an event that fails giving it back, and every other script
// passes straight through.
// The detached run and the checks before it are script-shell-detached.test.js;
// the world both run npm in is test/lib/script-shell.js.

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const assert = require('node:assert/strict');
const {
  describe, test, run, start, alive, pidIn, mkTmp, SPAWN_TIMEOUT, suiteTimeout,
} = require('../lib/harness');
const {
  IS_WINDOWS, BASH, NO_RC, shellPath, jsPath, which, joinPath, stubToolJs, handOverJs, linkTool, spawnBash, NODE_DIR, SYSTEM_PATH, skipWithoutModes,
} = require('../lib/platform');
const { reviewMarkerPath, suiteLogPath, suiteMarkerPath, treeHash } = require('../lib/suite-record');
const { olderNode, recordingNode } = require('../lib/node-fakes');
const { readArgv } = require('../lib/argv-log');
const {
  scratchNpmrc, cleanup, git, skipWithoutWrapper, mkRepo, mkWorld, npm, npx, recorded, packaged, assertRecord,
} = require('../lib/script-shell');
const { gateOn: gateIn } = require('../lib/real-gate');
const { kitUnder } = require('../lib/kit-under');
const { treeId } = require('../../workflow/lib/tree-hash');
const { relSlashed } = require('../../workflow/lib/platform');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { linesOf } = require('../lib/run-lists');
const { coreBin } = require('../lib/workkit-bin');
const { SUITE } = require('../lib/runner-world');
const {
  SESSION_ID, passFile, plantPass, heldLines, recordLines, usedLine, keptLine, recordOf, lockPass, NOT_WRITTEN, OPENS,
} = require('../lib/ship-pass');
const { silent, ended, reap, deadPid } = require('../lib/supervise');
const { said } = require('../lib/mods-inputs');
const { copyHooksReach } = require('../lib/hooks-reach');

// Every case is a real npm run, the deploy's with real pushes inside it: past the runner's 10 minutes on a busy Mac.
suiteTimeout(1_200_000);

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
// hold's, the records', the CHANGELOG check's) and the default settings; what the
// hooks load outside themselves comes beside them (copyHooksReach).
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
  copyHooksReach(kit);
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

    test('case 17: under a node below the floor, started with GIT_INDEX_FILE and GIT_DIR as a git hook hands them on: the script gets neither', () => {
      const world = mkWorld();
      const older = nodeAt(path.join(world.root, 'older-node'), path.join(world.root, 'older.log'), '20.15.1');
      const repo = mkRepo({ scripts: { test: DUMPING } }, { 'dump.js': DUMP_JS });
      const call = npmCall(world, repo, {});
      const res = asNpm(repo, call, { npm_node_execpath: older, GIT_INDEX_FILE: path.join(repo, '.git', 'index'), GIT_DIR: path.join(repo, '.git') });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      const seen = JSON.parse(fs.readFileSync(call.WORKKIT_CASE_DUMP, 'utf8'));
      assert.strictEqual(seen.npm_node_execpath, older, 'the dump is this run\'s');
      assert.deepStrictEqual([seen.GIT_INDEX_FILE, seen.GIT_DIR], [undefined, undefined], 'what the script was handed');
      cleanup(repo); cleanup(world.root);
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

    test('a throw under a node below the floor that only warns on an unhandled rejection, as Node 14 does: the run ends 1 naming it, its script not run', {
      skip: IS_WINDOWS && 'Windows removes no folder a process stands in',
    }, () => {
      // Its folder removed under it, the run cannot read where it stands: a throw before the script starts.
      const gone = mkTmp('script-shell-gone-');
      const older = olderNode('14.17.0', mkTmp('script-shell-older-'));
      const res = spawnBash([...NO_RC, '-c', 'cd "$1" && rmdir "$1" && exec "$2" -r "$3" "$4" -c "echo ran-it"', 'bash',
        shellPath(gone), shellPath(process.execPath), older, path.join(ROOT, 'workflow', 'script-shell.js')], {
        encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '--unhandled-rejections=warn' }, timeout: SPAWN_TIMEOUT,
      });
      assert.strictEqual(res.status, 1, `exit 1, got ${res.status}: ${res.stdout} ${res.stderr}`);
      assert.ok(res.stderr.includes('script-shell: ') && res.stderr.includes('ENOENT'), `one line naming the throw, got: ${res.stderr}`);
      assert.ok(!res.stdout.includes('ran-it'), `the script never ran, got: ${res.stdout}`);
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

    test('a test event loads no part of the deploy\'s judge or the owner passes: no deploy-event.js, githooks/judge.js, ship/deploy.js, ship-guard.js or owner-pass.js', () => {
      const world = mkWorld();
      const loaded = path.join(world.root, 'loaded.json');
      const recorder = path.join(world.root, 'recorder.js');
      // A load hook sees every module, a require()d one and an imported one alike; require.cache lists no import.
      fs.writeFileSync(recorder, [
        'const seen = [];',
        "require('node:module').registerHooks({ load: (url, context, next) => { seen.push(url); return next(url, context); } });",
        `process.on('exit', () => require('fs').writeFileSync(${jsPath(loaded)}, JSON.stringify(seen)));`,
      ].join('\n'));
      const res = run(process.execPath, ['--require', recorder, path.join(ROOT, 'workflow', 'script-shell.js'), '-c', 'exit 0'], { cwd: world.root, env: world.env });
      assert.strictEqual(res.status, 0, `the event ran plain, got: ${res.output}`);
      const kept = ['workflow/deploy-event.js', 'workflow/githooks/judge.js', 'workflow/ship/deploy.js', 'hooks/mods/ship-guard.js', 'hooks/mods/owner-pass.js'];
      const names = JSON.parse(fs.readFileSync(loaded, 'utf8')).filter((url) => url.startsWith('file:')).map((url) => relSlashed(ROOT, fileURLToPath(url)));
      assert.ok(names.includes('hooks/mods/markers.js'), `the record holds the modules the event did load, got: ${names.join(', ')}`);
      assert.deepStrictEqual(names.filter((name) => kept.includes(name)), [], 'none of the judge, nor the owner passes, was loaded');
      cleanup(world.root);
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

  describe('script-shell: npm run deploy under the owner\'s yes to a deploy', () => {
    const SESSION = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: SESSION_ID };
    // A push of HEAD to a branch of the world's remote, as a deploy script spells one.
    const pushTo = (branch) => `git push -q "$WORKKIT_CASE_REMOTE" HEAD:refs/heads/${branch}`;
    // The outermost of the runs a script stands in, as its own source reads it: null in none.
    const OUTER_RUN = "((process.env.WORKKIT_RUN ?? '').split(' ')[0] || null)";
    // A script's look at its run: one JSON line per call, the npm event, the outermost run it sees and the ship
    // pass's text at that moment, appended to WORKKIT_CASE_PEEK.
    const PEEK_JS = [
      "const fs = require('fs');",
      "const pass = fs.existsSync(process.env.WORKKIT_CASE_PASS) ? fs.readFileSync(process.env.WORKKIT_CASE_PASS, 'utf8') : null;",
      `fs.appendFileSync(process.env.WORKKIT_CASE_PEEK, \`\${JSON.stringify({ event: process.env.npm_lifecycle_event, run: ${OUTER_RUN}, pass })}\\n\`);`,
    ].join('\n');
    const BLOCKED = 'ship-guard: BLOCKED this deploy: the owner has not asked for it.';
    // The end of the line a deploy run is refused with under a node nodeAt makes v20.15.1.
    const UNJUDGED = 'this Node is v20.15.1; the kit needs 22.22 or newer, so this deploy cannot be judged and does not run';
    // Whether a script printed `line` on its own line: npm's `> echo <line>` header before each event is no such line.
    const printed = (res, line) => linesOf(res.out).includes(line);

    /**
     * An opted-in repo whose git hooks are the kit's, its package's `scripts` and `files` (peek.js among them), its
     * package.json's other fields `pkg`, a bare remote, and a session whose ship pass holds `held`, no pass file for null: `runs(script, over)`
     * is that session's `npm run <script>`, from the folder `over.cwd` of the repo, with the arguments `over.args` and
     * the env `over.env` laid over the session's; `branches()` the remote's branches; `grants()` and `records()` the
     * pass's lines; `peeks()` each line peek.js wrote.
     */
    const deployWorld = (scripts, held, files = {}, pkg = {}) => {
      const world = mkWorld();
      const repo = mkRepo({ scripts, ...pkg }, { '.workkit/settings.json': OPT_IN, 'peek.js': `${PEEK_JS}\n`, ...files });
      git(repo, 'config', 'core.hooksPath', KIT_HOOKS);
      const remote = path.join(world.root, 'remote.git');
      git(repo, 'init', '-q', '--bare', remote);
      if (held !== null) plantPass(world, ...held);
      const peek = path.join(world.root, 'peek.jsonl');
      const env = {
        ...SESSION, WORKKIT_CASE_REMOTE: shellPath(remote), WORKKIT_CASE_PASS: passFile(world), WORKKIT_CASE_PEEK: peek,
      };
      return {
        world,
        repo,
        env,
        runs: (script, { cwd = '.', args = [], env: over = {} } = {}) => npm(world, path.join(repo, cwd), ['run', script, ...args], world.wrapper, { ...env, ...over }),
        branches: () => linesOf(git(repo, '--git-dir', remote, 'for-each-ref', '--format=%(refname:lstrip=2)')).filter(Boolean),
        grants: () => heldLines(world),
        records: () => recordLines(world),
        peeks: () => (fs.existsSync(peek) ? linesOf(fs.readFileSync(peek, 'utf8')).filter(Boolean).map((line) => JSON.parse(line)) : []),
        done: () => { cleanup(world.root); cleanup(repo); },
      };
    };

    // `sitetool`, a program of the repo's own: it peeks (PEEK_JS) and prints its words, then pushes HEAD to the branch its
    // first word names. Under --dry-run, or with WORKKIT_CASE_DUMP naming a file for its env or WORKKIT_CASE_CODE an exit
    // code, it does that and pushes nothing.
    const toolJs = (remote) => [
      PEEK_JS,
      `const { spawnSync } = require(${jsPath(path.join(ROOT, 'workflow', 'lib', 'run.js'))});`,
      'const { WORKKIT_CASE_DUMP: dump, WORKKIT_CASE_CODE: code } = process.env;',
      'const words = process.argv.slice(2);',
      "console.log(`sitetool ran ${words.join(' ')}`);",
      'if (dump) fs.writeFileSync(dump, JSON.stringify(process.env));',
      "if (dump || code || words.includes('--dry-run')) process.exitCode = Number(code || 0);",
      `else process.exitCode = spawnSync('git', ['push', '-q', ${jsPath(remote)}, \`HEAD:refs/heads/\${words[0]}\`], { stdio: 'inherit' }).status;`,
    ].join('\n');

    /**
     * deployWorld with `sitetool` in its node_modules/.bin and `deploy` its one script: `npx(args, over)` and
     * `exec(args, over)` are that session's `npx <args>` and `npm exec -- <args>`, `over` laid over its env.
     */
    const toolWorld = (held, deploy = 'sitetool deploy') => {
      const w = deployWorld({ deploy }, held);
      const bin = path.join(w.repo, 'node_modules', '.bin');
      fs.mkdirSync(bin, { recursive: true });
      stubToolJs(bin, 'sitetool', toolJs(path.join(w.world.root, 'remote.git')));
      const under = (program, args, over) => program(w.world, w.repo, args, w.world.wrapper, { ...w.env, ...over });
      return { ...w, npx: (args, over) => under(npx, args, over), exec: (args, over) => under(npm, ['exec', '--', ...args], over) };
    };

    test('cases 9 and 11: the deploy\'s two pushes land and its end at 0 uses the grant up; the same push outside the deploy is refused', () => {
      const w = deployWorld({ deploy: `${pushTo('live')} && ${pushTo('pages')}`, sync: pushTo('live') }, ['deploy']);
      const outside = w.runs('sync');
      assert.notStrictEqual(outside.code, 0, `the push outside the deploy ends non-zero, got: ${outside.out} ${outside.err}`);
      assert.deepStrictEqual([w.branches(), heldLines(w.world)], [[], ['deploy']], 'nothing was pushed, the grant kept');
      const res = w.runs('deploy');
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      assert.deepStrictEqual(w.branches(), ['live', 'pages'], 'both pushes landed');
      assert.deepStrictEqual(heldLines(w.world), [], 'the deploy used up');
      w.done();
    });

    test('cases 9 and 10: a push made by an npm script the deploy starts lands, and a held push is left held', () => {
      const w = deployWorld({ deploy: 'npm run site', site: pushTo('live') }, ['push', 'deploy']);
      const res = w.runs('deploy');
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      assert.deepStrictEqual(w.branches(), ['live'], 'the nested script\'s push landed');
      assert.deepStrictEqual(heldLines(w.world), ['push'], 'push is still held, the deploy used up');
      w.done();
    });

    test('case 11: a deploy that ends 3 holds deploy again, the script\'s own code back', () => {
      const w = deployWorld({ deploy: 'echo deployed && exit 3' }, ['deploy']);
      assert.strictEqual(w.runs('deploy').code, 3, 'the script\'s own code');
      assert.deepStrictEqual(heldLines(w.world), ['deploy'], 'a failed deploy keeps the grant');
      w.done();
    });

    test('case 19: a run with a predeploy and a postdeploy, under npm\'s own --dry-run and under --dry-run after --: each ends 0, every event run, and deploy stays held', () => {
      for (const args of [['--dry-run'], ['--', '--dry-run']]) {
        const w = deployWorld({ predeploy: 'echo pre-ran', deploy: 'echo deploy-ran', postdeploy: 'echo post-ran' }, ['deploy']);
        const res = w.runs('deploy', { args });
        assert.strictEqual(res.code, 0, `${args.join(' ')}: the dry run is green, got: ${res.out} ${res.err}`);
        // npm hands the words after -- to the main event alone, so its echo prints them too.
        const main = args[0] === '--' ? 'deploy-ran --dry-run' : 'deploy-ran';
        for (const event of ['pre-ran', main, 'post-ran']) assert.ok(printed(res, event), `${args.join(' ')}: ${event}, got: ${res.out}`);
        assert.deepStrictEqual(w.grants(), ['deploy'], `${args.join(' ')}: the grant held`);
        w.done();
      }
    });

    // A repo whose root names `deploy` and whose workspaces under packages/ each run their own deploy `scripts`.
    const workspaces = (each) => {
      const files = Object.fromEntries(Object.entries(each).map(([name, scripts]) => [`packages/${name}/package.json`, { name, scripts }]));
      return deployWorld({ deploy: 'echo root-deploy' }, ['deploy'], files, { workspaces: ['packages/*'] });
    };
    // A workspace event that notes its own name and the run it is part of.
    const notes = (name, code = 0) => `node ../../peek.js && echo ${name}-ran && exit ${code}`;

    test('case 9: npm run deploy --workspaces pushes from every workspace on one grant, and uses it up at its end', () => {
      const w = workspaces({ one: { deploy: pushTo('one') }, two: { deploy: pushTo('two') } });
      const res = w.runs('deploy', { args: ['--workspaces'] });
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      assert.deepStrictEqual(w.branches(), ['one', 'two'], 'each workspace\'s push landed');
      assert.deepStrictEqual(heldLines(w.world), [], 'the deploy used up');
      w.done();
    });

    test('case 16: a --workspaces deploy whose second of three ends 1: npm ends non-zero, deploy held again and the run kept; the rerun all at 0 takes it', () => {
      const w = workspaces({ one: { deploy: notes('one') }, two: { deploy: notes('two', 1) }, three: { deploy: notes('three') } });
      const res = w.runs('deploy', { args: ['--workspaces'] });
      assert.notStrictEqual(res.code, 0, `npm ends non-zero, got: ${res.out} ${res.err}`);
      assert.ok(printed(res, 'three-ran'), `the third workspace still ran, got: ${res.out}`);
      const [first] = w.peeks().map((p) => p.run);
      assert.ok(first, `the run's id, got: ${JSON.stringify(w.peeks())}`);
      assert.deepStrictEqual([w.grants(), w.records()], [['deploy'], [keptLine(first, 'deploy')]], 'deploy held, the run kept, no used record');

      fs.writeFileSync(path.join(w.repo, 'packages', 'two', 'package.json'), JSON.stringify({ name: 'two', scripts: { deploy: notes('two') } }));
      const rerun = w.runs('deploy', { args: ['--workspaces'] });
      assert.strictEqual(rerun.code, 0, `the rerun exits 0, got: ${rerun.out} ${rerun.err}`);
      const second = w.peeks().at(-1).run;
      assert.notStrictEqual(second, first, 'the rerun is a run of its own');
      assert.deepStrictEqual(w.grants(), [], 'the rerun took deploy');
      assert.ok(w.records().includes(usedLine(second, 'deploy')), `the rerun's used record, got: ${w.records()}`);
      w.done();
    });

    test('case 17: the first workspace\'s deploy ends 2 and the second\'s 0: deploy stays held, and the second took nothing', () => {
      const w = workspaces({ one: { deploy: notes('one', 2) }, two: { deploy: notes('two') } });
      const res = w.runs('deploy', { args: ['--workspaces'] });
      assert.notStrictEqual(res.code, 0, `npm ends non-zero, got: ${res.out} ${res.err}`);
      assert.ok(printed(res, 'two-ran'), `the second workspace ran, got: ${res.out}`);
      const [run] = w.peeks().map((p) => p.run);
      assert.deepStrictEqual([w.grants(), w.records()], [['deploy'], [keptLine(run, 'deploy')]], 'deploy held, no used record');
      w.done();
    });

    test('case 18: a later workspace\'s predeploy that ends 1, after an earlier workspace\'s events all ended 0: deploy is held again', () => {
      const w = workspaces({
        one: { predeploy: 'echo one-pre', deploy: 'echo one-ran', postdeploy: 'echo one-post' },
        two: { predeploy: 'exit 1', deploy: 'echo two-ran' },
      });
      const res = w.runs('deploy', { args: ['--workspaces'] });
      assert.notStrictEqual(res.code, 0, `npm ends non-zero, got: ${res.out} ${res.err}`);
      assert.ok(printed(res, 'one-post'), `the first workspace ran to its end, got: ${res.out}`);
      assert.deepStrictEqual(w.grants(), ['deploy'], 'deploy held again');
      w.done();
    });

    test('a commit the deploy makes, as a release script\'s npm version does, lands under deploy alone, and its push after it', () => {
      const note = 'echo note > NOTES.md && git add NOTES.md && git -c user.name=t -c user.email=t@t commit -q -m "docs: add the deploy note"';
      const w = deployWorld({ deploy: `${note} && ${pushTo('live')}` }, ['deploy']);
      const res = w.runs('deploy');
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      assert.strictEqual(git(w.repo, 'log', '-1', '--format=%s'), 'docs: add the deploy note', 'the commit landed');
      assert.deepStrictEqual(w.branches(), ['live'], 'the push after it landed');
      assert.deepStrictEqual(heldLines(w.world), [], 'the deploy used up');
      w.done();
    });

    test('case 9: a push in predeploy or postdeploy is the deploy\'s, and a postdeploy that fails gives the grant back', () => {
      const w = deployWorld({ predeploy: pushTo('pre'), deploy: 'echo deployed', postdeploy: pushTo('post') }, ['deploy']);
      const res = w.runs('deploy');
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      assert.deepStrictEqual(w.branches(), ['post', 'pre'], 'both pushes landed');
      assert.deepStrictEqual(heldLines(w.world), [], 'the deploy used up');
      w.done();

      const failed = deployWorld({ deploy: 'echo deployed', postdeploy: 'exit 4' }, ['deploy']);
      assert.strictEqual(failed.runs('deploy').code, 4, 'the postdeploy\'s own code');
      assert.deepStrictEqual(heldLines(failed.world), ['deploy'], 'a deploy whose postdeploy failed keeps the grant');
      failed.done();
    });

    test('case 11: under --ignore-scripts npm runs no postdeploy, so the deploy\'s own end at 0 uses the grant up', () => {
      const w = deployWorld({ deploy: 'echo deployed', postdeploy: 'echo post' }, ['deploy']);
      const res = w.runs('deploy', { args: ['--ignore-scripts'] });
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      assert.ok(!res.out.includes('post'), `npm ran no postdeploy, got: ${res.out}`);
      assert.deepStrictEqual(heldLines(w.world), [], 'the deploy used up');
      w.done();
    });

    test('cases 11 and 65: in a repo whose root names deploy, a package\'s own deploy uses the grant up at 0; run inside the root\'s deploy, it leaves the grant to that one, whichever of the two fails', () => {
      const site = { 'packages/site/package.json': { name: 'site', scripts: { deploy: 'echo site-deployed' } } };
      const alone = deployWorld({ deploy: 'echo root-deployed' }, ['deploy'], site);
      assert.strictEqual(alone.runs('deploy', { cwd: 'packages/site' }).code, 0, 'the package\'s deploy is green');
      assert.deepStrictEqual(heldLines(alone.world), [], 'the deploy used up');
      alone.done();

      const nested = deployWorld({ deploy: 'cd packages/site && npm run deploy && exit 3' }, ['deploy'], site);
      const res = nested.runs('deploy');
      assert.strictEqual(res.code, 3, `the root deploy's own code, got: ${res.out} ${res.err}`);
      assert.ok(res.out.includes('site-deployed'), `the package's deploy ran, got: ${res.out}`);
      assert.deepStrictEqual(heldLines(nested.world), ['deploy'], 'the failed root deploy keeps the grant');
      nested.done();

      const broken = { 'packages/site/package.json': { name: 'site', scripts: { deploy: 'echo site-broke && exit 3' } } };
      const over = deployWorld({ deploy: 'cd packages/site && npm run deploy || echo went-on' }, ['deploy'], broken);
      const passed = over.runs('deploy');
      assert.strictEqual(passed.code, 0, `the root deploy goes on past it and ends 0, got: ${passed.out} ${passed.err}`);
      assert.ok(printed(passed, 'site-broke') && printed(passed, 'went-on'), `the package's deploy ran and failed, got: ${passed.out}`);
      assert.deepStrictEqual(heldLines(over.world), [], 'the root deploy that ended well used the grant up');
      over.done();
    });

    test('case 62: a push he ordered lets no deploy out: under push, ship:no-deploy or an agent:ok grant, a pre-push hook that runs the repo\'s deploy and goes on after it has the deploy refused and the push goes; under ship both go', () => {
      const words = [[() => 'push', false], [() => 'ship:no-deploy', false], [(root) => `agent:ok ${root}`, false], [() => 'ship', true]];
      for (const [word, deploys] of words) {
        const w = deployWorld({ deploy: 'node peek.js' }, []);
        plantPass(w.world, word(git(w.repo, 'rev-parse', '--show-toplevel')));
        const own = path.join(w.repo, '.git', 'hooks');
        fs.mkdirSync(own, { recursive: true });
        stubToolJs(own, 'pre-push', `require(${jsPath(path.join(ROOT, 'workflow', 'lib', 'run.js'))}).spawnSync('npm', ${JSON.stringify([`--script-shell=${w.world.wrapper}`, 'run', 'deploy'])}, { stdio: ['ignore', 'inherit', 'inherit'] });`);
        const res = run('git', ['push', '-q', path.join(w.world.root, 'remote.git'), 'HEAD:refs/heads/live'], { cwd: w.repo, env: { ...w.world.env, ...w.env } });
        const label = word('<root>');
        assert.deepStrictEqual([res.status, w.branches()], [0, ['live']], `${label}: the push goes, got: ${res.output}`);
        assert.deepStrictEqual([w.peeks().length, res.stderr.includes(BLOCKED)], deploys ? [1, false] : [0, true], `${label}: the deploy ${deploys ? 'runs' : 'is refused'}, got: ${res.output}`);
        w.done();
      }
    });

    // An npx call's words reach the script shell on its command line alone: npm_lifecycle_script holds the program.
    for (const [what, world, args, words, ran] of [
      ['npm run deploy', () => deployWorld({ deploy: DUMPING }, ['deploy'], { 'dump.js': DUMP_JS }), ['run', 'deploy'], '', 'ran-2'],
      ['case 24: npx of the repo\'s deploy command', () => toolWorld(['deploy']), ['exec', '--', 'sitetool', 'deploy'], ' deploy', 'sitetool ran deploy'],
    ]) {
      test(`${what}: a green one starts a node of the wrapper's only in a session and an opted-in repo, and elsewhere leaves the pass as it was`, () => {
        const w = world();
        const call = npmCall(w.world, w.repo, w.env, args);
        const log = path.join(w.world.root, 'wrapper-node.log');
        const npm_node_execpath = nodeAt(path.join(w.world.root, 'wrapper-node'), log);
        const starts = (over = {}) => {
          fs.rmSync(log, { force: true });
          const res = asNpm(w.repo, call, { npm_node_execpath, ...over }, words);
          assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
          assert.ok(printed(res, ran), `the script ran, got: ${res.out}`);
          return readArgv(log).length;
        };
        assert.strictEqual(starts({ CLAUDECODE: undefined, CLAUDE_CODE_SESSION_ID: undefined }), 0, 'outside a session');
        const settings = path.join(w.repo, '.workkit', 'settings.json');
        const optIn = fs.readFileSync(settings, 'utf8');
        fs.rmSync(settings);
        assert.strictEqual(starts(), 0, 'in a repo that did not opt in');
        assert.strictEqual(fs.readFileSync(passFile(w.world), 'utf8'), 'deploy', 'neither touched the pass');
        fs.writeFileSync(settings, optIn);
        assert.notStrictEqual(starts(), 0, 'in the opted-in repo the grant\'s end runs on npm\'s node');
        assert.deepStrictEqual(heldLines(w.world), [], 'the deploy used up');
        w.done();
      });
    }

    test('a deploy that Ctrl-C ends: the script is gone, npm ends non-zero, the grant is kept', {
      skip: IS_WINDOWS && 'Windows delivers no INT to one process group',
    }, async (t) => {
      const pidFile = path.join(mkTmp('script-shell-deploy-'), 'pid');
      const w = deployWorld({ deploy: 'node waits.js' }, ['deploy'], { 'waits.js': silent(pidFile) });
      // npm leads a process group, as a terminal's foreground job does, and Ctrl-C reaches the whole group.
      const { child, output, end } = start(
        BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', `--script-shell=${w.world.wrapper}`, 'run', 'deploy'],
        { cwd: w.repo, env: { ...w.world.env, ...w.env }, detached: true },
      );
      let script;
      try {
        await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, `the deploy never wrote its pid; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        script = pidIn(pidFile);
        process.kill(-child.pid, 'SIGINT');
        await t.waitFor(() => assert.ok(!alive(script), `the deploy (pid ${script}) outlived the INT`), { timeout: SPAWN_TIMEOUT });
        await t.waitFor(() => assert.ok(ended(child), `npm never ended after the INT; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        assert.notStrictEqual(child.exitCode, 0, `npm ends non-zero; npm said: ${output()}`);
        assert.deepStrictEqual(heldLines(w.world), ['deploy'], 'the grant is kept');
      } finally {
        reap(script);
        await end('SIGKILL');
      }
      w.done();
    });

    test('case 33: in a session of an opted-in repo with no deploy held, npm run deploy exits 1 before its predeploy runs, naming the refusal and what opens it; with deploy held it runs', () => {
      const scripts = { predeploy: 'echo pre-ran', deploy: 'echo deploy-ran' };
      const refused = deployWorld(scripts, []);
      const res = refused.runs('deploy');
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.out} ${res.err}`);
      assert.ok(!printed(res, 'pre-ran'), `the predeploy never ran, got: ${res.out}`);
      assert.ok(res.err.includes(BLOCKED) && res.err.includes(OPENS('deploy')), `the refusal and what opens it, got: ${res.err}`);
      refused.done();

      const held = deployWorld(scripts, ['deploy']);
      const ran = held.runs('deploy');
      assert.strictEqual(ran.code, 0, `with deploy held it runs, got: ${ran.out} ${ran.err}`);
      assert.ok(printed(ran, 'pre-ran') && printed(ran, 'deploy-ran'), `every event ran, got: ${ran.out}`);
      held.done();
    });

    test('case 33: outside a Claude session, or in a repo not opted in, npm run deploy runs and the pass is not written', () => {
      const shapes = [
        ['no Claude session, WORKKIT_HOOKS_OFF=1 too', { CLAUDECODE: undefined, WORKKIT_HOOKS_OFF: '1' }, false],
        ['a repo not opted in', {}, true],
      ];
      for (const [label, env, optOut] of shapes) {
        const w = deployWorld({ predeploy: 'echo pre-ran', deploy: 'echo deploy-ran' }, ['deploy']);
        if (optOut) fs.rmSync(path.join(w.repo, '.workkit', 'settings.json'));
        const res = w.runs('deploy', { env });
        assert.strictEqual(res.code, 0, `${label}: exit 0, got: ${res.out} ${res.err}`);
        assert.ok(printed(res, 'pre-ran') && printed(res, 'deploy-ran'), `${label}: every event ran, got: ${res.out}`);
        assert.strictEqual(fs.readFileSync(passFile(w.world), 'utf8'), 'deploy', `${label}: the pass as it was`);
        w.done();
      }
    });

    test('case 33: in a session of an opted-in repo no pass file, or no session id to read one by, holds nothing: npm run deploy exits 1 before its predeploy runs, and no pass is made', () => {
      const scripts = { predeploy: 'echo pre-ran', deploy: 'echo deploy-ran' };
      for (const [label, held, env] of [['no pass file', null, {}], ['no session id', ['deploy'], { CLAUDE_CODE_SESSION_ID: undefined }]]) {
        const w = deployWorld(scripts, held);
        const res = w.runs('deploy', { env });
        assert.strictEqual(res.code, 1, `${label}: exit 1, got: ${res.out} ${res.err}`);
        assert.ok(!printed(res, 'pre-ran') && !printed(res, 'deploy-ran'), `${label}: no event ran, got: ${res.out}`);
        // With no session id no word of his in chat can reach the check, so the refusal sends him to his own terminal.
        const [told, untold] = held === null ? [OPENS('deploy'), 'his own terminal'] : ['his own terminal', OPENS('deploy')];
        assert.ok(res.err.includes(BLOCKED) && res.err.includes(told) && !res.err.includes(untold), `${label}: the refusal and where the deploy can run, got: ${res.err}`);
        assert.strictEqual(fs.existsSync(passFile(w.world)), held !== null, `${label}: no pass made where there was none`);
        w.done();
      }
    });

    test('case 33: WORKKIT_HOOKS_OFF=1 in a Claude session of an opted-in repo stands the deploy check aside no more: with no pass file the deploy is refused before its predeploy runs; with deploy held it runs and takes the grant', () => {
      const scripts = { predeploy: 'echo pre-ran', deploy: 'echo deploy-ran' };
      const OFF = { env: { WORKKIT_HOOKS_OFF: '1' } };
      const refused = deployWorld(scripts, null);
      const res = refused.runs('deploy', OFF);
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.out} ${res.err}`);
      assert.ok(!printed(res, 'pre-ran') && !printed(res, 'deploy-ran'), `no event ran, got: ${res.out}`);
      assert.ok(res.err.includes(BLOCKED) && res.err.includes(OPENS('deploy')), `the refusal and what opens it, got: ${res.err}`);
      assert.strictEqual(fs.existsSync(passFile(refused.world)), false, 'no pass made');
      refused.done();

      const held = deployWorld(scripts, ['deploy']);
      const ran = held.runs('deploy', OFF);
      assert.strictEqual(ran.code, 0, `with deploy held it runs, got: ${ran.out} ${ran.err}`);
      assert.ok(printed(ran, 'pre-ran') && printed(ran, 'deploy-ran'), `every event ran, got: ${ran.out}`);
      assert.deepStrictEqual([held.grants(), held.records().length], [[], 1], `the grant taken, its run recorded, got: ${held.records()}`);
      held.done();
    });

    test('case 35: the owner\'s ship alone held: npm run deploy runs, its push passes, and the pass holds ship and the run\'s kept record, so a failure gives nothing back', () => {
      const w = deployWorld({ deploy: `echo deploy-ran && ${pushTo('live')}` }, ['ship']);
      const res = w.runs('deploy');
      assert.strictEqual(res.code, 0, `the deploy runs, got: ${res.out} ${res.err}`);
      assert.ok(printed(res, 'deploy-ran'), `the script ran, got: ${res.out}`);
      assert.deepStrictEqual(w.branches(), ['live'], 'the deploy\'s push landed');
      assert.deepStrictEqual(w.grants(), ['ship'], 'ship still held');
      assert.deepStrictEqual(w.records().map((line) => recordOf(line).kind), ['kept'], `the run's kept record, got: ${w.records()}`);
      w.done();
    });

    test('case 35: an agent:ok ship\'s line alone, a ship with a no to its deploy, or a ship that ended in this repo: npm run deploy is refused before its script runs, the pass as it was', () => {
      for (const held of [(root) => [`agent:ok ${root}`], () => ['ship:no-deploy'], (root) => ['ship', `shipped ${root}`]]) {
        const w = deployWorld({ deploy: 'echo deploy-ran' }, []);
        const lines = held(git(w.repo, 'rev-parse', '--show-toplevel'));
        plantPass(w.world, ...lines);
        const res = w.runs('deploy');
        assert.notStrictEqual(res.code, 0, `${lines}: the deploy is refused, got: ${res.out} ${res.err}`);
        assert.ok(!printed(res, 'deploy-ran') && res.err.includes(BLOCKED), `${lines}: the script never ran, got: ${res.out} ${res.err}`);
        assert.strictEqual(fs.readFileSync(passFile(w.world), 'utf8'), lines.join('\n'), `${lines}: the pass as it was`);
        w.done();
      }
    });

    test('case 37: under a node below the floor, in a session of an opted-in repo, WORKKIT_HOOKS_OFF=1 too, a deploy event exits 1 with the floor line, its script not run', () => {
      for (const over of [{}, { WORKKIT_HOOKS_OFF: '1' }]) {
        const w = deployWorld({ deploy: DUMPING }, ['deploy'], { 'dump.js': DUMP_JS });
        const call = npmCall(w.world, w.repo, w.env, ['run', 'deploy']);
        const older = nodeAt(path.join(w.world.root, 'older-node'), path.join(w.world.root, 'older.log'), '20.15.1');
        const res = asNpm(w.repo, call, { npm_node_execpath: older, ...over });
        const label = JSON.stringify(over);
        assert.strictEqual(res.code, 1, `${label}: exit 1, got: ${res.out} ${res.err}`);
        assert.ok(linesOfBoth(res).some((line) => line.endsWith(UNJUDGED)), `${label}: the floor line, got: ${res.out} ${res.err}`);
        assert.ok(!res.out.includes('ran-2'), `${label}: the script never ran, got: ${res.out}`);
        assert.strictEqual(fs.readFileSync(passFile(w.world), 'utf8'), 'deploy', `${label}: the pass as it was`);
        w.done();
      }
    });

    test('case 20: the run\'s first event turns deploy into its used record before its script runs; its later events and a nested npm script\'s push pass on that line', () => {
      const w = deployWorld({
        predeploy: 'node peek.js', deploy: 'npm run site', site: `node peek.js && ${pushTo('live')}`, postdeploy: `node peek.js && ${pushTo('post')}`,
      }, ['deploy']);
      const res = w.runs('deploy');
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      const [pre, ...later] = w.peeks();
      assert.ok(pre?.run, `the predeploy saw the run's id, got: ${JSON.stringify(w.peeks())}`);
      assert.deepStrictEqual(linesOf(pre.pass ?? '').filter(Boolean), [usedLine(pre.run, 'deploy')], 'the pass as the predeploy saw it');
      assert.deepStrictEqual(later.map((p) => [p.event, p.run]), [['site', pre.run], ['postdeploy', pre.run]], 'the nested script and the postdeploy are the run\'s');
      assert.deepStrictEqual(w.branches(), ['live', 'post'], 'both pushes landed');
      assert.deepStrictEqual([w.grants(), w.records()], [[], [usedLine(pre.run, 'deploy')]], 'the grant taken by the run');
      w.done();
    });

    test('case 30: in a repo whose root has release and no deploy, npm run release is a deploy run: its script sees its run and its push passes on the grant it took', () => {
      const w = deployWorld({ release: `node peek.js && ${pushTo('live')}` }, ['deploy']);
      const res = w.runs('release');
      assert.strictEqual(res.code, 0, `the release exits 0, got: ${res.out} ${res.err}`);
      const [{ run: id }] = w.peeks();
      assert.ok(id, `the script saw the run's id, got: ${JSON.stringify(w.peeks())}`);
      assert.deepStrictEqual(w.branches(), ['live'], 'its push landed');
      assert.deepStrictEqual([w.grants(), w.records()], [[], [usedLine(id, 'deploy')]], 'the grant taken by the run');
      w.done();
    });

    test('case 30: in that repo npm run deploy in a workspace is no deploy run: its script runs, takes nothing, and its push is refused', () => {
      const site = { 'packages/site/package.json': { name: 'site', scripts: { deploy: `node ../../peek.js && ${pushTo('site')}` } } };
      const w = deployWorld({ release: 'echo released' }, ['deploy'], site, { workspaces: ['packages/*'] });
      const res = w.runs('deploy', { cwd: 'packages/site' });
      assert.notStrictEqual(res.code, 0, `its push is refused, got: ${res.out} ${res.err}`);
      assert.strictEqual(w.peeks().length, 1, 'its script ran');
      assert.deepStrictEqual([w.branches(), w.grants(), w.records()], [[], ['deploy'], []], 'nothing pushed, nothing taken');
      w.done();
    });

    test('case 31: in a repo whose root has deploy and release, npm run release alone is no deploy run and its push under deploy alone is refused; the release the deploy runs is the deploy\'s, its push passing on the deploy\'s run', () => {
      const scripts = { deploy: 'node peek.js && npm run release', release: `node peek.js && ${pushTo('live')}` };
      const alone = deployWorld(scripts, ['deploy']);
      const res = alone.runs('release');
      assert.notStrictEqual(res.code, 0, `its push is refused, got: ${res.out} ${res.err}`);
      assert.strictEqual(alone.peeks().length, 1, 'its script ran');
      assert.deepStrictEqual([alone.branches(), alone.grants(), alone.records()], [[], ['deploy'], []], 'nothing pushed, nothing taken');
      alone.done();

      const nested = deployWorld(scripts, ['deploy']);
      const ran = nested.runs('deploy');
      assert.strictEqual(ran.code, 0, `the deploy and the release it runs exit 0, got: ${ran.out} ${ran.err}`);
      const [deploy, release] = nested.peeks();
      assert.ok(deploy?.run, `the deploy saw its run's id, got: ${JSON.stringify(nested.peeks())}`);
      assert.deepStrictEqual([release?.event, release?.run], ['release', deploy.run], 'the release sees the deploy\'s run');
      assert.deepStrictEqual(nested.branches(), ['live'], 'the release\'s push landed');
      assert.deepStrictEqual([nested.grants(), nested.records()], [[], [usedLine(deploy.run, 'deploy')]], 'the grant taken by the deploy\'s run alone');
      nested.done();
    });

    test('case 37: under a node below the floor, an event no judge rules on runs plain: a release in a repo whose root names deploy', () => {
      const w = deployWorld({ deploy: 'echo deployed', release: DUMPING }, ['deploy'], { 'dump.js': DUMP_JS });
      const call = npmCall(w.world, w.repo, w.env, ['run', 'release']);
      const older = nodeAt(path.join(w.world.root, 'older-node'), path.join(w.world.root, 'older.log'), '20.15.1');
      const res = asNpm(w.repo, call, { npm_node_execpath: older });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      assert.ok(res.out.includes('ran-2'), `the script ran, got: ${res.out}`);
      assert.ok(!linesOfBoth(res).some((line) => line.includes('cannot be judged')), `no floor refusal, got: ${res.out} ${res.err}`);
      w.done();
    });

    test('case 37: under a node below the floor, a workspace\'s deploy in a repo whose root names release runs plain', () => {
      const site = { 'packages/site/package.json': { name: 'site', scripts: { deploy: DUMPING } }, 'packages/site/dump.js': DUMP_JS };
      const w = deployWorld({ release: 'echo released' }, ['deploy'], site, { workspaces: ['packages/*'] });
      const at = path.join(w.repo, 'packages', 'site');
      const call = npmCall(w.world, at, w.env, ['run', 'deploy']);
      const older = nodeAt(path.join(w.world.root, 'older-node'), path.join(w.world.root, 'older.log'), '20.15.1');
      const res = asNpm(at, call, { npm_node_execpath: older });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      assert.ok(res.out.includes('ran-2'), `the script ran, got: ${res.out}`);
      assert.ok(!linesOfBoth(res).some((line) => line.includes('cannot be judged')), `no floor refusal, got: ${res.out} ${res.err}`);
      w.done();
    });

    test('case 33: in a session, a repo whose settings say enabled false and whose root package.json does not parse: a deploy event runs plain', () => {
      // dump.js sits under its own package.json: node will not start a file whose nearest one does not parse.
      const files = { 'tools/package.json': '{}\n', 'tools/dump.js': DUMP_JS, '.workkit/settings.json': '{ "enabled": false }\n' };
      const w = deployWorld({ deploy: 'node tools/dump.js && echo ran-$((1+1))' }, ['deploy'], files);
      const call = npmCall(w.world, w.repo, w.env, ['run', 'deploy']);
      fs.writeFileSync(path.join(w.repo, 'package.json'), '{ "scripts": ');
      const res = asNpm(w.repo, call);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      assert.ok(res.out.includes('ran-2'), `the script ran, got: ${res.out}`);
      assert.ok(!linesOfBoth(res).some((line) => line.includes('does not parse')), `no refusal, got: ${res.out} ${res.err}`);
      assert.strictEqual(fs.readFileSync(passFile(w.world), 'utf8'), 'deploy', 'the pass as it was');
      w.done();
    });

    test('a deploy whose grant cannot be written is refused in the guard\'s words before its script runs', { skip: skipWithoutModes('a pass file that cannot be written') }, () => {
      const w = deployWorld({ deploy: 'echo deploy-ran' }, ['deploy']);
      const unlock = lockPass(w.world);
      try {
        const res = w.runs('deploy');
        assert.strictEqual(res.code, 1, `exit 1, got: ${res.out} ${res.err}`);
        assert.ok(!printed(res, 'deploy-ran'), `the script never ran, got: ${res.out}`);
        const line = linesOf(res.err).find((each) => each.startsWith('ship-guard: BLOCKED this deploy: it passed every check, but '));
        assert.ok(line, `the guard's refusal, got: ${res.err}`);
        assert.match(line, NOT_WRITTEN, `it says the pass could not be written, got: ${line}`);
      } finally {
        unlock();
      }
      w.done();
    });

    // The owner's next message, as the hooks module's pass program writes it: a message that says nothing.
    const ownerMessage = (w) => {
      const request = JSON.stringify({ session: SESSION_ID, home: w.world.workflowHome, said: { ...said(), guessed: [] } });
      const res = run(process.execPath, [path.join(ROOT, 'workflow', 'identity', 'pass-write.js'), request], { env: { ...w.world.env, WORKKIT_USER_DIR: w.world.workflowHome } });
      assert.strictEqual(res.status, 0, `the pass program wrote the passes, got: ${res.output}`);
    };
    // A deploy script that writes its run's id and a line end to WORKKIT_CASE_WAITING, then waits for WORKKIT_CASE_OPEN.
    const GATE_JS = [
      "const fs = require('fs');",
      `fs.writeFileSync(process.env.WORKKIT_CASE_WAITING, \`\${${OUTER_RUN}}\\n\`);`,
      `const end = Date.now() + ${SPAWN_TIMEOUT};`,
      `while (!fs.existsSync(process.env.WORKKIT_CASE_OPEN) && Date.now() < end) require(${jsPath(path.join(ROOT, 'workflow', 'lib', 'pause.js'))}).pause(20);`,
    ].join('\n');

    test('case 23: a deploy run still going across an owner message keeps its record and its next pushes pass; once it ended 0, its record goes at the next message', async (t) => {
      const w = deployWorld({ deploy: `node gate.js && ${pushTo('live')}`, postdeploy: pushTo('post') }, ['deploy'], { 'gate.js': `${GATE_JS}\n` });
      const waiting = path.join(w.world.root, 'waiting');
      const open = path.join(w.world.root, 'open');
      const deploying = start(BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', `--script-shell=${w.world.wrapper}`, 'run', 'deploy'], {
        cwd: w.repo, env: { ...w.world.env, ...w.env, WORKKIT_CASE_WAITING: waiting, WORKKIT_CASE_OPEN: open },
      });
      t.after(() => deploying.end('SIGKILL'));
      await t.waitFor(() => assert.ok(fs.existsSync(waiting) && fs.readFileSync(waiting, 'utf8').endsWith('\n'), `the deploy never reached its gate; npm said: ${deploying.output()}`), { timeout: SPAWN_TIMEOUT });
      const runId = fs.readFileSync(waiting, 'utf8').trim();
      ownerMessage(w);
      assert.deepStrictEqual(w.records(), [usedLine(runId, 'deploy')], 'the record kept across the message');
      fs.writeFileSync(open, '');
      const done = await deploying.done;
      assert.strictEqual(done.status, 0, `the deploy ends 0; npm said: ${deploying.output()}`);
      assert.deepStrictEqual(w.branches(), ['live', 'post'], 'its pushes after the message landed');
      ownerMessage(w);
      assert.deepStrictEqual(w.records(), [], 'the record went at the message after the run ended');
      w.done();
    });

    // A deploy script that writes what it sees of its run to WORKKIT_CASE_PROBE: its id, whether runAlive reads it alive,
    // and on Windows what script-shell.exe (WORKKIT_CASE_EXE) hands down and prints for npm's process and for none.
    const PROBE_JS = [
      "const fs = require('fs');",
      `const { spawnSync } = require(${jsPath(path.join(ROOT, 'workflow', 'lib', 'run.js'))});`,
      `const { runAlive } = require(${jsPath(path.join(ROOT, 'workflow', 'lib', 'run-id.js'))});`,
      'const exe = process.env.WORKKIT_CASE_EXE;',
      "const started = (pid) => (exe ? spawnSync(exe, ['--started', String(pid)], { encoding: 'utf8' }).stdout : null);",
      `const run = ${OUTER_RUN};`,
      'fs.writeFileSync(process.env.WORKKIT_CASE_PROBE, JSON.stringify({',
      '  run, alive: runAlive(run, spawnSync), pid: process.env.WORKKIT_NPM_PID ?? null, start: process.env.WORKKIT_NPM_START ?? null,',
      `  started: started(process.env.WORKKIT_NPM_PID), none: started(${deadPid()}),`,
      '}));',
    ].join('\n');

    test('case 26: the id a deploy event forms is the one runAlive checks; on Windows it is npm\'s WORKKIT_NPM_PID and WORKKIT_NPM_START, the start script-shell.exe --started prints for it, and nothing for no process', () => {
      const w = deployWorld({ deploy: 'node probe.js' }, ['deploy'], { 'probe.js': `${PROBE_JS}\n` });
      const probe = path.join(w.world.root, 'probe.json');
      const exe = IS_WINDOWS ? { WORKKIT_CASE_EXE: path.join(w.world.workflowHome, 'script-shell.exe') } : {};
      const res = w.runs('deploy', { env: { WORKKIT_CASE_PROBE: probe, ...exe } });
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      const seen = JSON.parse(fs.readFileSync(probe, 'utf8'));
      assert.ok(seen.run, `the event's id, got: ${JSON.stringify(seen)}`);
      assert.strictEqual(seen.alive, true, `runAlive reads the event's id alive while npm runs, got: ${JSON.stringify(seen)}`);
      if (IS_WINDOWS) {
        assert.ok(seen.pid && seen.start, `the exe hands both down, got: ${JSON.stringify(seen)}`);
        assert.strictEqual(seen.run, `${seen.pid}-${seen.start}`, 'the id is npm\'s process id and start');
        assert.strictEqual(seen.started.trimEnd(), seen.start, '--started prints the same start for npm\'s process');
        assert.strictEqual(seen.none, '', '--started prints nothing for no process');
      }
      w.done();
    });

    test('case 27: a run whose start cannot be read: its id is npm\'s process id alone, its record that id, and the deploy says on its own line that the start was not read', {
      skip: process.platform !== 'darwin' && 'a start is read from ps on macOS alone; /proc on Linux and script-shell.exe on Windows have no stand-in that fails',
    }, () => {
      const w = deployWorld({ deploy: 'node peek.js' }, ['deploy']);
      const bin = path.join(w.world.root, 'failing-ps');
      fs.mkdirSync(bin);
      stubToolJs(bin, 'ps', "process.stderr.write('ps: refused\\n'); process.exitCode = 1;");
      const res = w.runs('deploy', { env: { PATH: joinPath(bin, NODE_DIR, SYSTEM_PATH) } });
      assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
      const [{ run: id }] = w.peeks();
      assert.match(String(id), /^\d+$/, 'the id is a process id alone');
      assert.deepStrictEqual([w.grants(), w.records()], [[], [usedLine(id, 'deploy')]], 'the grant taken under that id');
      assert.ok(linesOfBoth(res).some((line) => /\bstart\b/.test(line) && /\bnot\b.*\bread\b/.test(line)), `a line says the start was not read, got: ${res.out} ${res.err}`);
      w.done();
    });

    describe('an npx call of the command the repo\'s deploy script runs', () => {
      test('case 19: under deploy alone, npx with a flag and npm exec each end 0, their push landed and the word used up', () => {
        for (const [what, run] of [['npx', (w) => w.npx(['sitetool', 'deploy', '--target=web'])], ['npm exec', (w) => w.exec(['sitetool', 'deploy'])]]) {
          const w = toolWorld(['deploy']);
          const res = run(w);
          assert.strictEqual(res.code, 0, `${what}: exit 0, got: ${res.out} ${res.err}`);
          assert.deepStrictEqual([w.branches(), w.grants()], [['deploy'], []], `${what}: the push landed, the deploy used up`);
          w.done();
        }
      });

      test('case 20: with nothing held, or no pass file, it exits 1 before the program starts, naming the script and its command, then what opens a deploy; no pass is made', () => {
        const WHY = 'script-shell: this call is the repo\'s deploy, since its `deploy` script runs `sitetool deploy`';
        for (const held of [[], null]) {
          const w = toolWorld(held);
          const res = w.npx(['sitetool', 'deploy']);
          const label = held === null ? 'no pass file' : 'nothing held';
          assert.deepStrictEqual([res.code, w.peeks(), w.branches()], [1, [], []], `${label}: exit 1, the program never started, got: ${res.out} ${res.err}`);
          const lines = linesOf(res.err);
          assert.ok(lines.includes(WHY) && lines.indexOf(WHY) < lines.indexOf(OPENS('deploy')), `${label}: why it is the deploy, then what opens one, got: ${res.err}`);
          assert.strictEqual(fs.existsSync(passFile(w.world)), held !== null, `${label}: no pass made where there was none`);
          w.done();
        }
      });

      test('case 21: another word of the program is no deploy run: under deploy alone its push is refused and deploy stays held, and with nothing held it runs, its own exit code back', () => {
        const held = toolWorld(['deploy']);
        const refused = held.npx(['sitetool', 'dev']);
        assert.notStrictEqual(refused.code, 0, `its push is refused, got: ${refused.out} ${refused.err}`);
        assert.strictEqual(held.peeks().length, 1, 'it ran');
        assert.deepStrictEqual([held.branches(), held.grants(), held.records()], [[], ['deploy'], []], 'nothing pushed, nothing taken');
        held.done();

        const none = toolWorld([]);
        const ran = none.npx(['sitetool', 'dev'], { WORKKIT_CASE_CODE: '7' });
        assert.deepStrictEqual([ran.code, printed(ran, 'sitetool ran dev')], [7, true], `it ran, its own code back, got: ${ran.out} ${ran.err}`);
        none.done();
      });

      test('case 22: npm run deploy whose script is that npx call is one run: the program sees its id, the word taken once before it starts, and one that exits 3 leaves one deploy held', () => {
        const green = toolWorld(['deploy'], 'npx sitetool deploy');
        const res = green.runs('deploy');
        assert.strictEqual(res.code, 0, `the deploy exits 0, got: ${res.out} ${res.err}`);
        const [seen, ...more] = green.peeks();
        assert.ok(seen?.run && more.length === 0, `the program ran once, in the run, got: ${JSON.stringify(green.peeks())}`);
        assert.deepStrictEqual(linesOf(seen.pass ?? '').filter(Boolean), [usedLine(seen.run, 'deploy')], 'the pass as the program saw it');
        assert.deepStrictEqual([green.branches(), green.grants(), green.records()], [['deploy'], [], [usedLine(seen.run, 'deploy')]], 'its push landed, one use of the word');
        green.done();

        const failed = toolWorld(['deploy'], 'npx sitetool deploy');
        const code = failed.runs('deploy', { env: { WORKKIT_CASE_CODE: '3' } }).code;
        assert.deepStrictEqual([code, failed.grants()], [3, ['deploy']], 'the program\'s own code, one deploy held');
        failed.done();
      });

      test('case 23: one that exits 3 brings its code back and deploy is held again; a --dry-run typed after the command leaves deploy held', () => {
        for (const [args, env, wanted] of [[['sitetool', 'deploy'], { WORKKIT_CASE_CODE: '3' }, 3], [['sitetool', 'deploy', '--dry-run'], {}, 0]]) {
          const w = toolWorld(['deploy']);
          const res = w.npx(args, env);
          const [seen] = w.peeks();
          assert.strictEqual(res.code, wanted, `${args.join(' ')}: exit ${wanted}, got: ${res.out} ${res.err}`);
          assert.ok(seen?.run, `${args.join(' ')}: it ran as a deploy run, got: ${JSON.stringify(w.peeks())}`);
          assert.deepStrictEqual([w.grants(), w.records()], [['deploy'], [keptLine(seen.run, 'deploy')]], `${args.join(' ')}: deploy held, its run kept`);
          w.done();
        }
      });

      test('the run\'s own end decides for a call inside it: a failed one the script passes over uses the word up; npx\'s own --dry-run does too, since the program runs for real', () => {
        const over = toolWorld(['deploy'], 'npx sitetool deploy || true');
        const res = over.runs('deploy', { env: { WORKKIT_CASE_CODE: '3' } });
        assert.deepStrictEqual([res.code, over.grants()], [0, []], `the deploy ended 0, got: ${res.out} ${res.err}`);
        over.done();

        const dry = toolWorld(['deploy']);
        const ran = dry.npx(['--dry-run', 'sitetool', 'deploy']);
        assert.deepStrictEqual([ran.code, dry.branches(), dry.grants()], [0, ['deploy'], []], `its push landed, got: ${ran.out} ${ran.err}`);
        dry.done();
      });

      test('case 25: under a node below the floor, with deploy held, it exits 1 with the floor line, the program not run, while another word of the program runs, its code back', () => {
        const w = toolWorld(['deploy']);
        const call = npmCall(w.world, w.repo, w.env, ['exec', '--', 'sitetool', 'deploy']);
        const older = { npm_node_execpath: nodeAt(path.join(w.world.root, 'older-node'), path.join(w.world.root, 'older.log'), '20.15.1') };
        const res = asNpm(w.repo, call, older, ' deploy');
        assert.deepStrictEqual([res.code, printed(res, 'sitetool ran deploy')], [1, false], `exit 1, the program not run, got: ${res.out} ${res.err}`);
        assert.ok(linesOfBoth(res).some((line) => line.endsWith(UNJUDGED)), `the floor line, got: ${res.out} ${res.err}`);
        const dev = asNpm(w.repo, call, { ...older, WORKKIT_CASE_CODE: '7' }, ' dev');
        assert.deepStrictEqual([dev.code, printed(dev, 'sitetool ran dev')], [7, true], `the other word ran, got: ${dev.out} ${dev.err}`);
        assert.strictEqual(fs.readFileSync(passFile(w.world), 'utf8'), 'deploy', 'the pass as it was');
        w.done();
      });

      test('case 26: under a node that cannot load the rule every npx call runs plain, that one too, while npm run deploy is refused', () => {
        const w = toolWorld(['deploy']);
        const dir = path.join(w.world.root, 'blind-node');
        const preload = path.join(w.world.root, 'blind.js');
        // A Node too old to parse the rules' files, whichever way they are loaded.
        fs.writeFileSync(preload, [
          `require(${jsPath(olderNode('16.20.0', dir))});`,
          "const load = (url, context, next) => { if (url.includes('/hooks/mods/')) throw new SyntaxError('Unexpected token'); return next(url, context); };",
          "require('node:module').registerHooks({ load });",
        ].join('\n'));
        const blind = { npm_node_execpath: path.join(recordingNode(dir, { preload }), 'node') };
        const npxCall = npmCall(w.world, w.repo, w.env, ['exec', '--', 'sitetool', 'deploy']);
        for (const word of ['deploy', 'dev']) {
          const res = asNpm(w.repo, npxCall, { ...blind, WORKKIT_CASE_CODE: '7' }, ` ${word}`);
          assert.deepStrictEqual([res.code, printed(res, `sitetool ran ${word}`)], [7, true], `npx sitetool ${word} ran, its code back, got: ${res.out} ${res.err}`);
        }
        const refused = asNpm(w.repo, npmCall(w.world, w.repo, w.env, ['run', 'deploy']), blind);
        assert.deepStrictEqual([refused.code, printed(refused, 'sitetool ran deploy')], [1, false], `npm run deploy is refused, got: ${refused.out} ${refused.err}`);
        assert.strictEqual(fs.readFileSync(passFile(w.world), 'utf8'), 'deploy', 'the pass as it was');
        w.done();
      });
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
