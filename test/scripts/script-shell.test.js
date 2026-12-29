// Tests for workflow/script-shell.sh, npm's script shell: a green root `npm test` records the tree it proved, every
// other green test run records its package and the files it was given, a test event runs script-shell.js under npm's own
// node and, under a node below the floor, runs unrecorded, an install-time script in an opted-in repo is followed by the
// git hooks' re-point, and every other script passes straight through.
// The detached run and the checks before it are script-shell-detached.test.js, the deploy events
// script-shell-deploy.test.js; the world all three run npm in is test/lib/script-shell.js.

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const assert = require('node:assert/strict');
const {
  describe, test, run, mkTmp, SPAWN_TIMEOUT, suiteTimeout,
} = require('../lib/harness');
const {
  IS_WINDOWS, NO_RC, shellPath, jsPath, which, joinPath, stubToolJs, handOverJs, linkTool, spawnBash, NODE_DIR, SYSTEM_PATH, RUN_JS, skipWithoutModes,
} = require('../lib/platform');
const {
  reviewMarkerPath, suiteLogPath, suiteMarkerPath, treeHash, plantPkgRecord,
} = require('../lib/suite-record');
const { olderNode, recordingNode } = require('../lib/node-fakes');
const { readArgv } = require('../lib/argv-log');
const {
  KIT_HOOKS, scratchNpmrc, cleanup, git, skipWithoutWrapper, mkRepo, mkWorld, npm, recorded, packaged, assertRecord,
  nodeAt, DUMP_JS, DUMPING, npmCall, asNpm, testCall, linesOfBoth,
} = require('../lib/script-shell');
const { gateOn: gateIn } = require('../lib/real-gate');
const { kitUnder } = require('../lib/kit-under');
const { treeId } = require('../../workflow/lib/tree-hash');
const { relSlashed } = require('../../workflow/lib/platform');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { linesOf } = require('../lib/run-lists');
const { coreBin } = require('../lib/workkit-bin');
const { SUITE, packageOf } = require('../lib/runner-world');
const { copyHooksReach } = require('../lib/hooks-reach');
const { flip, QA_BLOCK, assertBlocks } = require('../hooks/proof-guard/helpers');

// Nearly every case is a real npm run, some of them several: past the runner's 10 minutes on a busy Mac.
suiteTimeout(1_200_000);

const ROOT = path.join(__dirname, '..', '..');
const OPT_IN = OPT_IN_SHAPES.current;
const DECLINED = '{ "enabled": false }\n';
// A prepare script that takes the hooks path for the repo's own hooks, as husky's does.
const HUSKY = 'git config core.hooksPath .husky/_';

// A committed repo whose package.json carries <scripts>; `settings` is its
// .workkit/settings.json text, none when null.
const repoWith = (scripts, settings = OPT_IN) => mkRepo({ scripts },
  settings === null ? {} : { '.workkit/settings.json': settings });

// The file a narrowed run is given here, as mkRepo's extra files: a word that names nothing in the package is no path.
const ONE = { 'only/one.test.js': '' };
// A tree id no repo here has.
const OTHER_TREE = 'f'.repeat(40);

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

/** The starts in <log> that ran workflow/script-shell.js. */
const shellStarts = (log) => readArgv(log).filter((argv) => argv.some((a) => path.basename(a) === 'script-shell.js'));

// A line in the kit's voice, at any indent: a level glyph and a space. Kept as printed.
const KIT_LINE = /^ *[✓·›⚠✖⏳] /;
const kitLines = (text) => linesOf(text).filter((line) => KIT_LINE.test(line));

// What the wrapper's run reaches in the kit, by its path from the kit root: the engine, whose Node half runs the test event;
// the hooks' rules it reads (the hold's, the records', the CHANGELOG check's); the runner, whose path rules read what a run
// was given; and the default settings. What the hooks load outside themselves comes beside them (copyHooksReach).
const WRAPPER_PARTS = ['workflow', 'hooks', 'packages/core/test', 'defaults/settings.json'];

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
// The line a green run under --filter prints in place of its record.
const FILTER_LINE = 'script-shell: the run passed, but --filter left cases out, so no record was written';
// The line a green run prints in place of its record when <word> names no file of its package.
const UNFOLLOWED_LINE = (word) => `script-shell: the run passed, but the kit cannot follow the cd in this package's test script, so it cannot read ${word}, and no record was written; run the package's tests whole`;
const UNREAD_LINE = (word) => `script-shell: the run passed, but ${word} is no file or folder of this package and no flag the kit knows, so no record was written; run it again with files or folders alone`;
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

    test('a git that cannot list the files once it hashed the tree: the suite runs, then exit 1, no record, and one line saying that they could not be watched', () => {
      const world = mkWorld();
      const [bin, mark] = ['refusing-git', 'started'].map((name) => path.join(world.root, name));
      fs.mkdirSync(bin);
      stubToolJs(bin, 'git', [
        "if (process.argv.includes('ls-files')) {",
        "  process.stderr.write('git: ls-files refused\\n');",
        '  process.exitCode = 128;',
        `} else {\n${handOverJs(which('git'))}\n}`,
      ].join('\n'));
      const repo = mkRepo({ scripts: { test: ': > "$WORKKIT_CASE_MARK"' } });
      const res = npm(world, repo, ['test'], world.wrapper, { PATH: joinPath(bin, NODE_DIR, SYSTEM_PATH), WORKKIT_CASE_MARK: shellPath(mark) });
      assert.ok(fs.existsSync(mark), `the suite ran, got: ${res.out} ${res.err}`);
      assert.strictEqual(res.code, 1, `a green run nobody could watch is not green, got: ${res.code} ${res.out} ${res.err}`);
      const lines = linesOfBoth(res);
      const why = lines.filter((line) => line.includes('no record was written'));
      assert.strictEqual(why.length, 1, `one line says why, got: ${why.join('\n')}`);
      assert.match(why[0], /^script-shell: the suite passed, but the files of .+ could not be watched, so no record was written$/);
      assert.deepStrictEqual(lines.filter((line) => /^\s+at /.test(line)), [], 'no stack');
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
          { 'dump.js': DUMP_JS, ...ONE, ...(settings ? { '.workkit/settings.json': settings } : {}) });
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
    test('case 4: a narrowed root run (npm test -- test/a.test.js) green: the package record\'s one line is the tree, `.`, a tab and the file; no suite record', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } }, { 'test/a.test.js': '', 'test/b.test.js': '' });
      const tree = treeHash(repo);
      const res = testCall(world, repo, 'test/a.test.js');
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.err}`);
      assert.deepStrictEqual(packaged(world, repo), [`${tree} .\ttest/a.test.js`], 'the tree it ran on, the root package, the file it was given');
      assert.strictEqual(recorded(world, repo), undefined, 'a narrowed run never touches the suite record');
      cleanup(world.root); cleanup(repo);
    });

    test('case 3: files whose names hold a space and a \', given through npm: the record names each as it is spelled', () => {
      const world = mkWorld();
      const files = ['test/a b.test.js', "test/it's.test.js"];
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } }, Object.fromEntries(files.map((file) => [file, ''])));
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test', '--', ...files]);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.err}`);
      const lines = packaged(world, repo) || [];
      assert.strictEqual(lines.length, 1, `one line, got: ${JSON.stringify(lines)}`);
      const [head, ...paths] = lines[0].split('\t');
      assert.deepStrictEqual([head, ...paths.sort()], [`${tree} .`, ...files], 'the root package, then both names');
      cleanup(world.root); cleanup(repo);
    });

    test('case 31: npm test -- test/a.test.js where the script is cd functions && node --test: the record names functions/test/a.test.js, never the root\'s own test/a.test.js', () => {
      const world = mkWorld();
      const suite = "require('node:test').test('a', () => {});\n";
      const repo = mkRepo({ scripts: { test: 'cd functions && node --test' } }, { 'functions/test/a.test.js': suite, 'test/a.test.js': suite });
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test', '--', 'test/a.test.js']);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
      assert.deepStrictEqual(packaged(world, repo), [`${tree} .\tfunctions/test/a.test.js`], 'the file that ran, by its path from the package');
      cleanup(world.root); cleanup(repo);
    });

    for (const word of ['test/a.test.js', '--test-reporter=tap']) {
      test(`case 34: npm test -- ${word} where the script's cd holds a variable: exit 0, no package record, one line naming the cd`, () => {
        const world = mkWorld();
        const repo = mkRepo({ scripts: { test: 'cd "$PWD" && echo ran' } }, { 'test/a.test.js': '' });
        const res = npm(world, repo, ['test', '--', word]);
        assert.strictEqual(res.code, 0, `exit 0, got: ${res.out} ${res.err}`);
        assert.strictEqual(packaged(world, repo), undefined, 'a run whose files are not known proves none');
        assert.deepStrictEqual(linesOfBoth(res).filter((line) => line.includes('no record was written')), [UNFOLLOWED_LINE(word)], 'the one line says why');
        cleanup(world.root); cleanup(repo);
      });
    }

    test('case 6: a green run given -t x: exit 0, no package record, one line naming -t', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo ran' } });
      const res = testCall(world, repo, '-t x');
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'a run whose files are not known proves none');
      assert.deepStrictEqual(linesOfBoth(res).filter((line) => line.includes('no record was written')), [UNREAD_LINE('-t')], 'the one line says why');
      cleanup(world.root); cleanup(repo);
    });

    test('case 19: a package record that is there and cannot be read: the green run leaves it as it was and says that it could not be written', {
      skip: skipWithoutModes('a mode-000 file is still readable'),
    }, () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo ran' } }, ONE);
      const marker = plantPkgRecord(world.workflowHome, repo, ['packages/other'], OTHER_TREE);
      fs.chmodSync(marker, 0o000);
      const res = testCall(world, repo, 'only/one.test.js');
      // A record written anew carries a mode of its own, so the text is read under one set here.
      fs.chmodSync(marker, 0o600);
      assert.deepStrictEqual(packaged(world, repo), [`${OTHER_TREE} packages/other`], `the other package keeps its proof, got: ${res.out} ${res.err}`);
      assert.match(`${res.out}\n${res.err}`, /^script-shell: .*could not be written/m, 'the run says its record is missing');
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
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(3)"' } }, ONE);
      const res = npm(world, repo, ['test', '--', 'only/one.test.js']);
      assert.strictEqual(res.code, 3, `the script's code comes back, got: ${res.code} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'a red run proves nothing');
      assert.strictEqual(recorded(world, repo), undefined, 'and no suite record either');
      cleanup(world.root); cleanup(repo);
    });

    test('a narrowed run that edits a committed file writes no package record and says so', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo edited > app.js' } }, ONE);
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
        ...ONE, 'packages/foo/package.json': { name: 'foo', scripts: { test: 'exit 0' } },
      });
      const tree = treeHash(repo);
      assert.strictEqual(npm(world, repo, ['test', '--', 'only/one.test.js']).code, 0, 'the narrowed root run is green');
      assert.strictEqual(npm(world, path.join(repo, 'packages', 'foo'), ['test']).code, 0, 'the nested run is green');
      assert.deepStrictEqual(packaged(world, repo), [`${tree} .\tonly/one.test.js`, `${tree} packages/foo`], 'one line per package, each on the tree');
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
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } }, ONE);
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
      const repo = mkRepo({ scripts: { test: 'node -e "process.exit(0)"' } }, ONE);
      const res = npm(world, repo, ['test', '--', 'only/one.test.js'], world.wrapper, { CI: 'false' });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'CI=false writes no package record');
      assert.ok(linesOfBoth(res).includes(CI_RUN_LINE), `the run line, got: ${res.out} ${res.err}`);
      cleanup(world.root); cleanup(repo);
    });

    test('a green run with CI=true that edits a committed file: only the CI line prints, never the tree-changed one', () => {
      for (const [label, args, line] of [['root', ['test'], CI_SUITE_LINE], ['narrowed', ['test', '--', 'only/one.test.js'], CI_RUN_LINE]]) {
        const world = mkWorld();
        const repo = mkRepo({ scripts: { test: 'echo edited > app.js' } }, ONE);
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

  describe('script-shell: a file that held another text while the run went', () => {
    // A test script's program that writes <text> to <file>, the file's own text when none is given, waits until the run
    // has read that text <reads> times, and then writes the own text back where <back> says so. With no such read in
    // time it exits 1, so no case passes on a run that never looked.
    const editing = ({ file, text = null, reads, back = false }) => ({
      'edit.js': [
        "const fs = require('fs');",
        `const own = fs.readFileSync('${file}', 'utf8');`,
        `const text = ${text === null ? 'own' : JSON.stringify(text)};`,
        "const id = require('crypto').createHash('sha1').update(`blob ${text.length}\\0${text}`).digest('hex');",
        'const log = process.env.WORKKIT_CASE_READS;',
        "const done = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\\n').filter((line) => line === id).length : 0);",
        `const wanted = done() + ${reads};`,
        `fs.writeFileSync('${file}', text);`,
        'const from = Date.now();',
        'const wait = setInterval(() => {',
        '  const isRead = done() >= wanted;',
        `  if (!isRead && Date.now() - from < ${SPAWN_TIMEOUT / 3}) return;`,
        '  clearInterval(wait);',
        '  process.exitCode = isRead ? 0 : 1;',
        // The run may look at the file itself once git has answered, so the text stays as long again as the reads took.
        ...(back ? [`  setTimeout(() => fs.writeFileSync('${file}', own), isRead ? Date.now() - from : 0);`] : []),
        '}, 20);',
      ].join('\n'),
    });
    const EDITS = { scripts: { test: 'node edit.js' } };
    // Another text is read a second time before it counts, so both reads are waited for.
    const PUT_BACK = editing({ file: 'app.js', text: 'broken\n', reads: 2, back: true });

    // A world and the env of its runs: a look every 50 ms, through a git that writes down in the case's log the id of
    // each text it has read (hash-object), and hands every other call on.
    const mkLooking = () => {
      const world = mkWorld();
      const bin = path.join(world.root, 'reading-git');
      const reads = path.join(world.root, 'reads');
      fs.mkdirSync(bin);
      stubToolJs(bin, 'git', [
        "if (process.argv.includes('hash-object')) {",
        `  const res = require(${JSON.stringify(RUN_JS)}).spawnSync(${jsPath(which('git'))}, process.argv.slice(2), { stdio: ['inherit', 'pipe', 'inherit'] });`,
        `  require('fs').appendFileSync(${jsPath(reads)}, res.stdout);`,
        '  process.stdout.write(res.stdout);',
        '  process.exitCode = res.status;',
        `} else {\n${handOverJs(which('git'))}\n}`,
      ].join('\n'));
      return {
        world,
        env: { PATH: joinPath(bin, NODE_DIR, SYSTEM_PATH), WORKKIT_CASE_READS: reads, WORKKIT_CODE_LOOK_INTERVAL: '50' },
      };
    };

    // Why a green run wrote no record, each line that says so.
    const whyNot = (res) => linesOfBoth(res).filter((line) => line.includes('no record was written'));

    test('case 53: a root npm test that changes app.js and puts it back once it was read: exit 0, no suite record, one line naming app.js, and the commit gate refuses the tree', async () => {
      const { world, env } = mkLooking();
      const repo = mkRepo(EDITS, PUT_BACK);
      fs.writeFileSync(path.join(repo, 'app.js'), 'const x = 2;\n');
      git(repo, 'add', 'app.js');
      // The review marker check 2 reads, so check 5 is what answers.
      const review = reviewMarkerPath(world.workflowHome, repo);
      fs.mkdirSync(path.dirname(review), { recursive: true });
      fs.writeFileSync(review, '');
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test'], world.wrapper, env);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.out} ${res.err}`);
      assert.strictEqual(treeHash(repo), tree, 'the tree is the one the run began on');
      assert.strictEqual(recorded(world, repo), undefined, 'some tests may have run on the other text');
      assert.deepStrictEqual(whyNot(res), ['script-shell: the suite passed, but app.js held another text for a while during the run, so no record was written; run npm test again'], 'the one line names the file');
      const verdict = await gateOn(world, repo);
      assert.ok(verdict.deny?.includes('Run `npm test` at the repo root'), `the commit is denied for want of a record, got: ${verdict.deny} ${verdict.context}`);
      cleanup(world.root); cleanup(repo);
    });

    test('case 54: npm test -- test/a.test.js that does the same: exit 0, no line in the package record, one line naming app.js, and the move to status:qa is refused', async () => {
      const { world, env } = mkLooking();
      const repo = mkRepo(EDITS, { ...PUT_BACK, 'test/a.test.js': '' });
      fs.writeFileSync(path.join(repo, 'test', 'a.test.js'), '// touched\n');
      const res = testCall(world, repo, 'test/a.test.js', env);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.out} ${res.err}`);
      assert.strictEqual(packaged(world, repo), undefined, 'the file may have run on the other text');
      assert.deepStrictEqual(whyNot(res), ['script-shell: the run passed, but app.js held another text for a while during it, so no record was written; run it again'], 'the one line names the file');
      const verdict = await flip(repo, { ...process.env, WORKKIT_USER_DIR: shellPath(world.workflowHome), PATH: joinPath(NODE_DIR, process.env.PATH) });
      assertBlocks(verdict, QA_BLOCK(1, 'the repo root: test/a.test.js'), 'the touched file has no green run');
      cleanup(world.root); cleanup(repo);
    });

    test('case 55: a root npm test that writes package.json again with its own text: once it was read, the record is written as ever', () => {
      const { world, env } = mkLooking();
      const repo = mkRepo(EDITS, editing({ file: 'package.json', reads: 1 }));
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test'], world.wrapper, env);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.out} ${res.err}`);
      assertRecord(recorded(world, repo), tree, 'the record holds the tree');
      assert.deepStrictEqual(whyNot(res), [], 'no line says otherwise');
      cleanup(world.root); cleanup(repo);
    });

    test('case 56: a root npm test that changes app.js and leaves it so: the line on the changed tree alone, though the change was read', () => {
      const { world, env } = mkLooking();
      const repo = mkRepo(EDITS, editing({ file: 'app.js', text: 'broken\n', reads: 2 }));
      const res = npm(world, repo, ['test'], world.wrapper, env);
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.code} ${res.out} ${res.err}`);
      assert.strictEqual(recorded(world, repo), undefined, 'the tree it ended on is not the tree it proved');
      assert.deepStrictEqual(whyNot(res), ['script-shell: the suite passed, but the tree changed during the run, so no record was written; run npm test again'], 'the one line says that the tree changed');
      cleanup(world.root); cleanup(repo);
    });

    // The second is the record's lock's, which is taken only once the whole run is over.
    for (const name of ['WORKKIT_CODE_LOOK_INTERVAL', 'WORKKIT_LOCK_TIMEOUT']) {
      test(`case 57: ${name}=abc, a root run and a narrowed one: the refusal line, no stack, exit 1, the script never started`, () => {
        const world = mkWorld();
        const mark = path.join(world.root, 'started');
        const repo = mkRepo({ scripts: { test: 'echo started > "$WORKKIT_CASE_MARK"' } }, ONE);
        const env = { WORKKIT_CASE_MARK: shellPath(mark), [name]: 'abc' };
        for (const [label, res] of [
          ['a root run', npm(world, repo, ['test'], world.wrapper, env)],
          ['a narrowed one', testCall(world, repo, 'only/one.test.js', env)],
        ]) {
          const lines = linesOfBoth(res);
          assert.strictEqual(res.code, 1, `${label}: exit 1, got: ${res.code} ${res.out} ${res.err}`);
          assert.deepStrictEqual(lines.filter((line) => line.includes(name)), [`${name} must be a positive whole number of milliseconds, got abc`], `${label}: the refusal line once`);
          assert.deepStrictEqual(lines.filter((line) => /^\s+at /.test(line)), [], `${label}: no stack`);
          assert.strictEqual(fs.existsSync(mark), false, `${label}: the script never started`);
        }
        cleanup(world.root); cleanup(repo);
      });
    }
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
      const pkg = (name) => packageOf(name, { [name]: SUITE(`test('the ${name} case', () => {});`) });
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
