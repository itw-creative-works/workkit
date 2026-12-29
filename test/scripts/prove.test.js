// Tests for `workkit prove`: the root suite run on exactly the staged tree, in a
// throwaway copy under the home's `.cache/workkit/proof`, recording the index's
// tree on green (docs/project-state.md § The proof), and ending a suite that
// freezes. Each case is a real repo with its own home and TMPDIR, on a machine
// whose npm names the kit's wrapper.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, run, pidIn, mkTmp, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, SYSTEM_PATH, RUN_JS, jsPath, joinPath, which, stubToolJs, handOverJs, basePathWithout, skipWithoutCaughtSignal, skipWithoutModes,
  skipWithoutFileLink,
} = require('../lib/platform');
const { followingRemoval } = require('../lib/link-follow');
const { recordArgvJs, readArgv, fmtCalls } = require('../lib/argv-log');
const { mkRepo, writeAt, OPT_IN_SHAPES } = require('../lib/git-repo');
const { treeOf } = require('../lib/red-snapshot');
const {
  suiteMarkerPath, suiteLogPath, reviewMarkerPath, kitIndexTree, plantRecord,
} = require('../lib/suite-record');
const {
  skipWithoutWrapper, wiredNpmEnv, assertRecord,
} = require('../lib/script-shell');
const { runCli } = require('./workkit-cli/helpers');
const { gateOn } = require('../lib/real-gate');
const {
  homeOf, cacheBase, proofBase, runFolders, proofEmptied, stuckRun, cleanup, unlockRuns, plantRun, homeBlocked,
} = require('../lib/workflow-home');
const {
  CHECK_MINUTES, skipOnWindows, checkSettings, reap, realOf, STAYS,
} = require('../lib/supervise');
const { workkitStart } = require('../lib/supervise-world');

const CLI = path.join(__dirname, '..', '..', 'workflow', 'workkit.js');
const KIT_PLATFORM = path.join(__dirname, '..', '..', 'workflow', 'lib', 'platform.js');

// The fixture's suite: every file under test/ required in turn, so an untracked
// test file is part of the run the way a real suite's discovery makes it.
const RUNNER = [
  "const fs = require('fs'), path = require('path');",
  "for (const f of fs.readdirSync(path.join(__dirname, 'test'))) require(path.join(__dirname, 'test', f));",
  '',
].join('\n');
const TEST_OF = (value) => `require('assert').strictEqual(require('../app'), ${value});\n`;

/**
 * A committed repo whose root `test` script runs `run.js` over `test/`: `app.js`
 * exports 1 and `test/app.test.js` asserts 1; node_modules is ignored. A node's
 * world (`forNode`), so the TMPDIR checks read the folder a run wrote to everywhere.
 */
const mkWorld = (extra = {}) => mkRepo('prove-', {
  'package.json': `${JSON.stringify({ name: 'fixture', version: '1.0.0', scripts: { test: 'node run.js' } })}\n`,
  '.gitignore': 'node_modules/\n',
  'run.js': RUNNER,
  'app.js': 'module.exports = 1;\n',
  'test/app.test.js': TEST_OF(1),
  ...extra,
}, undefined, { forNode: true });

// Passing work staged: app.js at 2, its test asserting 2.
const stagePassing = (w) => {
  w.write('app.js', 'module.exports = 2;\n');
  w.write('test/app.test.js', TEST_OF(2));
  w.git('add', 'app.js', 'test/app.test.js');
};

// Held work the commit leaves out: an unstaged edit breaking the staged test,
// and an untracked test that fails.
const holdBreaking = (w) => {
  w.write('app.js', 'module.exports = 3;\n');
  w.write('test/held.test.js', "throw new Error('held work');\n");
};

// The fixture's suite run straight in the working folder.
const folderRun = (w) => run(process.execPath, ['run.js'], { cwd: w.repo }).status;

const prove = (w, env = {}) => runCli(w, ['prove'], { cwd: w.repo, env: { ...wiredNpmEnv(w), ...env } });

// A fixture test that writes, to the file WORKKIT_CASE_PROVE_SEEN names, the root of the
// tree it runs in and the entries of the folder WORKKIT_CASE_PROVE_TMP names.
const WHERE = [
  "const fs = require('fs'), path = require('path');",
  'fs.writeFileSync(process.env.WORKKIT_CASE_PROVE_SEEN, JSON.stringify({',
  "  root: fs.realpathSync(path.join(__dirname, '..')),",
  '  tmp: fs.readdirSync(process.env.WORKKIT_CASE_PROVE_TMP),',
  '}));',
  '',
].join('\n');

/** A world whose suite reports where it ran, and the env that names the report and the TMPDIR to list. */
const seeingWorld = () => {
  const w = mkWorld({ 'test/where.test.js': WHERE });
  const seen = path.join(w.dir, 'seen.json');
  return { w, seen, env: { WORKKIT_CASE_PROVE_SEEN: seen, WORKKIT_CASE_PROVE_TMP: w.tmp } };
};

/** The record a green run left for the world's repo, or undefined. */
const recorded = (w) => {
  const marker = suiteMarkerPath(w.workflowHome, w.repo);
  return fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : undefined;
};

// The index's id as the kit records it, `.workkit/` left out.
const indexTree = (w) => kitIndexTree(w.repo, w.env);

const sha1 = (text) => crypto.createHash('sha1').update(text).digest('hex');

// What a run must leave as it found it: the status, the index's whole tree, the
// worktree list, the run folders and TMPDIR (the throwaway folder is gone), and
// a hash of every path outside .git.
const stateOf = (w) => ({
  status: w.git('status', '--porcelain'),
  index: w.git('write-tree').trim(),
  worktrees: w.git('worktree', 'list', '--porcelain'),
  runs: runFolders(homeOf(w)).join(', '),
  tmp: fs.readdirSync(w.tmp).join(', '),
  files: Object.fromEntries(Object.entries(treeOf(w.repo)).map(([rel, body]) => [rel, sha1(body)])),
});

// The number of worktrees git lists for the world's repo, its own among them.
const worktreeCount = (w) => w.git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length;

// The last line of <text>, its closing newline aside.
const lastOf = (text) => text.replace(/\n$/, '').split('\n').pop();

// The repo root as git spells it, the spelling a prove: line prints.
const topOf = (w) => w.git('rev-parse', '--show-toplevel').trim();

// Whether <fn> threw.
const threw = (fn) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};

// A fixture test that marks it started at WORKKIT_CASE_PROVE_STARTED, then holds the run until WORKKIT_CASE_PROVE_GO exists.
const WAITS = [
  "const fs = require('fs');",
  "fs.writeFileSync(process.env.WORKKIT_CASE_PROVE_STARTED, '');",
  'const t = setInterval(() => { if (fs.existsSync(process.env.WORKKIT_CASE_PROVE_GO)) clearInterval(t); }, 50);',
  `${STAYS}.unref();`,
  '',
].join('\n');

/** The pids from <pid> up to the nearest ancestor whose command line <match> accepts, by `ps`; empty when none does. */
const chainUpTo = (pid, match) => {
  const chain = [];
  for (let at = pid; at > 1;) {
    const res = run('ps', ['-o', 'ppid=,command=', '-p', String(at)]);
    const row = /^\s*(\d+)\s+(.*)$/.exec(res.stdout.trim());
    if (!row) return [];
    chain.push(at);
    if (match(row[2])) return chain;
    at = Number(row[1]);
  }
  return [];
};

/** <signal> to each of <pids> once, never to its group, as endTree sends it; one that is gone by its turn is passed over. */
const signalEach = (pids, signal) => {
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
    } catch (err) {
      if (err.code !== 'ESRCH') throw err;
    }
  }
};

const assertUnchanged = (before, after, label) => {
  assert.strictEqual(after.status, before.status, `${label}: git status --porcelain is unchanged`);
  assert.strictEqual(after.index, before.index, `${label}: the index tree is unchanged`);
  assert.strictEqual(after.worktrees, before.worktrees, `${label}: the worktree list is unchanged, the copy removed`);
  assert.strictEqual(after.runs, before.runs, `${label}: proof/ holds no run folder`);
  assert.strictEqual(after.tmp, before.tmp, `${label}: TMPDIR holds no throwaway folder`);
  assert.deepStrictEqual(after.files, before.files, `${label}: every file in the folder hashes the same`);
};

describe('workkit prove', { skip: skipWithoutWrapper() }, () => {
  describe('workkit prove: the staged tree, never the folder', () => {
    test('held work breaking a test in the folder, passing work staged: green, the index tree recorded, check 5 passes', async () => {
      const w = mkWorld();
      stagePassing(w);
      holdBreaking(w);
      assert.notStrictEqual(folderRun(w), 0, 'the folder itself is red, so only a run on the staged tree is green');
      const index = indexTree(w);
      const res = prove(w);
      assert.strictEqual(res.code, 0, `the staged tree is green, got: ${res.said}`);
      assertRecord(recorded(w), index, 'the record holds the index tree');

      const review = reviewMarkerPath(w.workflowHome, w.repo);
      fs.mkdirSync(path.dirname(review), { recursive: true });
      fs.writeFileSync(review, '');
      const out = await gateOn(w.repo, wiredNpmEnv(w));
      assert.strictEqual(out.deny, null, 'the commit of the staged tree passes the gate');
      assert.ok(out.context.includes('suite proved'), `check 5 stands down on the record, got: ${out.context}`);
      cleanup(w.dir);
    });

    test('a record on the index tree, then a settings edit staged: the gate still reads the commit as proved', async () => {
      const w = mkWorld();
      stagePassing(w);
      plantRecord(w.workflowHome, w.repo, indexTree(w));
      const review = reviewMarkerPath(w.workflowHome, w.repo);
      fs.mkdirSync(path.dirname(review), { recursive: true });
      fs.writeFileSync(review, '');
      w.write('.workkit/settings.json', OPT_IN_SHAPES.extraKey);
      w.git('add', '.workkit/settings.json');
      const out = await gateOn(w.repo, wiredNpmEnv(w));
      assert.strictEqual(out.deny, null, 'the commit passes the gate');
      assert.ok(out.context.includes('suite proved'), `check 5 stands down on the record, got: ${out.context}`);
      cleanup(w.dir);
    });

    test('another git holding the index lock: green, the index tree recorded, since the real index is never written', () => {
      const w = mkWorld();
      stagePassing(w);
      const index = indexTree(w);
      const lock = path.join(w.repo, '.git', 'index.lock');
      fs.writeFileSync(lock, '');
      const res = prove(w);
      assert.strictEqual(res.code, 0, `a held index lock blocks no read, got: ${res.said}`);
      assertRecord(recorded(w), index, 'the record holds the index tree');
      assert.ok(fs.existsSync(lock), 'the other git\'s lock stands');
      cleanup(w.dir);
    });

    test('staged work with a failing test: red, no record, non-zero exit', () => {
      const w = mkWorld();
      w.write('app.js', 'module.exports = 2;\n');
      w.git('add', 'app.js');
      w.write('app.js', 'module.exports = 1;\n');
      assert.strictEqual(folderRun(w), 0, 'the folder itself is green, so only a run on the staged tree is red');
      const res = prove(w);
      assert.notStrictEqual(res.code, 0, `the staged tree is red, got exit ${res.code}: ${res.said}`);
      assert.ok(res.said.includes('2 !== 1'), `the suite's own failure reaches the caller, got: ${res.said}`);
      assert.strictEqual(recorded(w), undefined, 'a red run records nothing');
      cleanup(w.dir);
    });

    test('the status, the index tree and every file in the folder are the same before and after a run', () => {
      const green = mkWorld();
      green.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
      stagePassing(green);
      holdBreaking(green);
      const greenBefore = stateOf(green);
      assert.strictEqual(prove(green).code, 0, 'the green run');
      assertUnchanged(greenBefore, stateOf(green), 'green');
      cleanup(green.dir);

      const red = mkWorld();
      red.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
      red.write('app.js', 'module.exports = 2;\n');
      red.git('add', 'app.js');
      red.write('test/held.test.js', "throw new Error('held work');\n");
      const redBefore = stateOf(red);
      assert.notStrictEqual(prove(red).code, 0, 'the red run');
      assertUnchanged(redBefore, stateOf(red), 'red');
      cleanup(red.dir);
    });

    test('a test in the copy requiring a package from the gitignored node_modules runs green', () => {
      const w = mkWorld({ 'test/dep.test.js': "require('assert').strictEqual(require('tiny'), 5);\n" });
      w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
      stagePassing(w);
      const index = indexTree(w);
      const res = prove(w);
      assert.strictEqual(res.code, 0, `the copy reaches node_modules, got: ${res.said}`);
      assertRecord(recorded(w), index, 'the record holds the index tree');
      assert.strictEqual(fs.readFileSync(path.join(w.repo, 'node_modules', 'tiny', 'index.js'), 'utf8'), 'module.exports = 5;\n', 'the live node_modules is intact');
      cleanup(w.dir);
    });

    test('a node_modules in an ignored folder reaches the proved copy as a regular file with the live content', () => {
      const check = [
        "const fs = require('fs'), path = require('path');",
        "const root = fs.realpathSync(path.join(__dirname, '..'));",
        "const file = path.join(root, 'cache', 'app', 'node_modules', 'x', 'index.js');",
        "require('assert').strictEqual(fs.realpathSync(file), file, 'the copy\\'s own file, through no link');",
        "require('assert').strictEqual(fs.readFileSync(file, 'utf8'), 'module.exports = 9;\\n');",
        '',
      ].join('\n');
      const w = mkWorld({ '.gitignore': 'node_modules/\ncache/\n', 'test/cache.test.js': check });
      w.write('cache/app/package.json', `${JSON.stringify({ name: 'app' })}\n`);
      w.write('cache/app/node_modules/x/index.js', 'module.exports = 9;\n');
      assert.strictEqual(folderRun(w), 0, 'the check passes in the folder itself');
      stagePassing(w);
      const res = prove(w);
      assert.strictEqual(res.code, 0, `the copy holds the ignored folder's module as it is, got: ${res.said}`);
      cleanup(w.dir);
    });
  });

  describe('workkit prove: the run folder', () => {
    /** The suite's report: its tree's root as `[proof, <id>, copy]` under the home's `.cache/workkit`, and the TMPDIR entries. */
    const seenBy = (w, seen) => {
      const report = JSON.parse(fs.readFileSync(seen, 'utf8'));
      const cache = cacheBase(fs.realpathSync(homeOf(w)));
      return { parts: path.relative(cache, report.root).split(path.sep), tmp: report.tmp };
    };

    test('the suite runs in <HOME>/.cache/workkit/proof/<id>/copy, no prove.* in TMPDIR, the run folder and the worktree are gone at the exit, and proof/ is empty soon after', async (t) => {
      const { w, seen, env } = seeingWorld();
      stagePassing(w);
      const res = prove(w, env);
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      const { parts, tmp } = seenBy(w, seen);
      assert.strictEqual(parts.length, 3, `the copy is proof/<six characters>/copy under the home's .cache/workkit, got: ${parts.join('/')}`);
      assert.strictEqual(parts[0], 'proof', `the copy is proof/<six characters>/copy under the home's .cache/workkit, got: ${parts.join('/')}`);
      assert.match(parts[1], /^[^/\\]{6}$/, `the copy is proof/<six characters>/copy under the home's .cache/workkit, got: ${parts.join('/')}`);
      assert.strictEqual(parts[2], 'copy', `the copy is proof/<six characters>/copy under the home's .cache/workkit, got: ${parts.join('/')}`);
      assert.ok(!tmp.some((name) => name.startsWith('prove.')), `no prove.* in TMPDIR while the suite ran: ${tmp.join(', ')}`);
      assert.deepStrictEqual(runFolders(homeOf(w)), [], 'the run folder is gone');
      assert.strictEqual(worktreeCount(w), 1, 'the worktree is gone');
      await proofEmptied(t, homeOf(w));
      cleanup(w.dir);
    });

    test('a run folder under proof/ changed over a day ago is removed by the next run, one changed within the day is left', () => {
      const w = mkWorld();
      plantRun(homeOf(w), 'stale1', 2);
      plantRun(homeOf(w), 'fresh1', 1 / 24);
      stagePassing(w);
      const res = prove(w);
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      assert.deepStrictEqual(runFolders(homeOf(w)), ['fresh1'], 'the stale folder removed, the fresh one and nothing else left');
      cleanup(w.dir);
    });

    test('a suite that took write permission off the copy\'s node_modules, under a removal that follows links: exit 0, the record written, no line of prove\'s but its verdict and prove: exit 0, <run>.gone stays, the live node_modules whole', {
      skip: skipWithoutModes('a folder without write permission still lets its link go'),
    }, async (t) => {
      const lock = "require('fs').chmodSync(require('path').join(__dirname, '..', 'node_modules'), 0o555);\n";
      const w = mkWorld({ 'test/lock.test.js': lock });
      w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
      stagePassing(w);
      const index = indexTree(w);
      let res;
      try {
        res = prove(w, followingRemoval());
        await stuckRun(t, homeOf(w));
      } finally {
        unlockRuns(homeOf(w));
      }
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      assertRecord(recorded(w), index, 'the record holds the index tree');
      const said = res.said.split(/\r?\n/).filter((l) => l.startsWith('prove: '));
      assert.strictEqual(said.length, 2, `the verdict and the exit are all prove says: ${res.said}`);
      assert.match(said[0], /^prove: green: /, 'the verdict');
      assert.strictEqual(said[1], 'prove: exit 0', 'the last line');
      assert.strictEqual(fs.readFileSync(path.join(w.repo, 'node_modules', 'tiny', 'index.js'), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
      cleanup(w.dir);
    });

    test('a green suite whose record cannot be written: exit 1, no record, the run folder gone', () => {
      const { w, seen, env } = seeingWorld();
      stagePassing(w);
      fs.mkdirSync(suiteMarkerPath(w.workflowHome, w.repo), { recursive: true });
      const res = prove(w, env);
      assert.strictEqual(res.code, 1, `the failed record write, got: ${res.said}`);
      assert.strictEqual(seenBy(w, seen).parts[0], 'proof', `the suite ran in a run folder first: ${res.said}`);
      assert.deepStrictEqual(runFolders(homeOf(w)), [], 'the run folder is gone');
      cleanup(w.dir);
    });

    test('a proof/ no run folder can be made in: exit 1 with the could-not-make line, no record', () => {
      const w = mkWorld();
      stagePassing(w);
      fs.mkdirSync(path.dirname(proofBase(homeOf(w))), { recursive: true });
      fs.writeFileSync(proofBase(homeOf(w)), '');
      const res = prove(w);
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.said}`);
      const line = res.said.split('\n').find((l) => l.startsWith('prove: could not make a run folder under ')) || '';
      assert.ok(line.endsWith('.cache/workkit/proof'), `the line names the folder, got: ${res.said}`);
      assert.strictEqual(recorded(w), undefined, 'nothing recorded');
      cleanup(w.dir);
    });
  });

  describe('workkit prove: the run\'s own home', () => {
    /**
     * A world whose suite runs <body> with `real(p)` (p's real path, null when absent) and
     * `git(args, cwd)` in scope, then writes its `seen` to WORKKIT_CASE_PROVE_SEEN; passing work staged.
     */
    const homeWorld = (body) => {
      const w = mkWorld({
        'test/home.test.js': [
          "const fs = require('fs'), os = require('os'), path = require('path');",
          'const real = (p) => (p && fs.existsSync(p) ? fs.realpathSync(p) : null);',
          `const git = (args, cwd) => require(${jsPath(RUN_JS)}).spawnSync('git', args, { cwd, encoding: 'utf8' });`,
          ...body,
          'fs.writeFileSync(process.env.WORKKIT_CASE_PROVE_SEEN, JSON.stringify(seen));',
          '',
        ].join('\n'),
      });
      stagePassing(w);
      const file = path.join(w.dir, 'seen.json');
      return { w, env: { WORKKIT_CASE_PROVE_SEEN: file }, seen: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
    };

    /** That <p> is `proof/<six>/home/<rest>` under the world's cache folder, by its real path. */
    const assertInRunHome = (w, p, rest, label) => {
      const parts = path.relative(cacheBase(fs.realpathSync(homeOf(w))), p || '').split(path.sep);
      const shown = `${label}: proof/<six>/home${rest.map((r) => `/${r}`).join('')} under the caller's cache, got: ${p}`;
      assert.deepStrictEqual([parts[0], ...parts.slice(2)], ['proof', 'home', ...rest], shown);
      assert.match(parts[1], /^[^/\\]{6}$/, shown);
    };

    test('HOME, USERPROFILE and os.homedir() in the suite are one folder proof/<six>/home under the caller\'s cache, never the caller\'s home, gone after', () => {
      const { w, env, seen } = homeWorld([
        'const seen = { raw: process.env.HOME, HOME: real(process.env.HOME), USERPROFILE: real(process.env.USERPROFILE), homedir: real(os.homedir()) };',
      ]);
      const res = prove(w, env);
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      const s = seen();
      assertInRunHome(w, s.HOME, [], 'HOME');
      assert.strictEqual(s.USERPROFILE, s.HOME, 'USERPROFILE is the same folder');
      assert.strictEqual(s.homedir, s.HOME, 'os.homedir() is the same folder');
      assert.notStrictEqual(s.HOME, fs.realpathSync(homeOf(w)), 'not the caller\'s home');
      assert.strictEqual(fs.existsSync(s.raw), false, 'gone after the run');
      cleanup(w.dir);
    });

    test('a suite writing <os.homedir()>/.x/list.json: the file lands in the run\'s home, the caller\'s home holds no .x', () => {
      const { w, env, seen } = homeWorld([
        "const file = path.join(os.homedir(), '.x', 'list.json');",
        'fs.mkdirSync(path.dirname(file), { recursive: true });',
        "fs.writeFileSync(file, '[]\\n');",
        'const seen = { file: real(file) };',
      ]);
      const res = prove(w, env);
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      assertInRunHome(w, seen().file, ['.x', 'list.json'], 'the written file');
      assert.strictEqual(fs.existsSync(path.join(homeOf(w), '.x')), false, 'the caller\'s home holds no .x');
      cleanup(w.dir);
    });

    test('a caller with WORKKIT_USER_DIR and WORKKIT_CLAUDE_HOME set: neither reaches the suite, whose claudeHome() is <run home>/.claude', () => {
      const { w, env, seen } = homeWorld([
        `const claude = require(${jsPath(KIT_PLATFORM)}).claudeHome();`,
        "const seen = { vars: ['WORKKIT_USER_DIR', 'WORKKIT_CLAUDE_HOME'].filter((k) => k in process.env), name: path.basename(claude), parent: real(path.dirname(claude)), home: real(os.homedir()) };",
      ]);
      const callerClaude = path.join(homeOf(w), 'caller-claude');
      fs.mkdirSync(callerClaude);
      const res = prove(w, { ...env, WORKKIT_USER_DIR: w.workflowHome, WORKKIT_CLAUDE_HOME: callerClaude });
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      const s = seen();
      assert.deepStrictEqual(s.vars, [], 'neither kit variable is in the suite\'s env');
      assertInRunHome(w, s.parent, [], 'claudeHome()\'s folder');
      assert.strictEqual(s.name, '.claude', `claudeHome() is <run home>/.claude, got: ${s.parent}/${s.name}`);
      assert.strictEqual(s.parent, s.home, 'claudeHome() sits in the suite\'s own home');
      cleanup(w.dir);
    });

    test('a caller .gitconfig that links to a file elsewhere: git config --global answers its user.email, and a global write leaves the linked file byte for byte', {
      skip: skipWithoutFileLink(),
    }, () => {
      const { w, env, seen } = homeWorld([
        "const email = git(['config', '--global', 'user.email']).stdout.trim();",
        "const set = git(['config', '--global', 'x.y', 'z']).status;",
        "const seen = { email, set, after: git(['config', '--global', 'x.y']).stdout.trim() };",
      ]);
      const target = path.join(w.dir, 'elsewhere', 'gitconfig');
      fs.mkdirSync(path.dirname(target));
      fs.writeFileSync(target, '[user]\n\temail = owner@example.com\n');
      fs.symlinkSync(target, path.join(homeOf(w), '.gitconfig'), 'file');
      const before = fs.readFileSync(target);
      const res = prove(w, env);
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      const s = seen();
      assert.strictEqual(s.email, 'owner@example.com', 'the caller\'s user.email');
      assert.deepStrictEqual([s.set, s.after], [0, 'z'], 'the global write took, in the run\'s own copy');
      assert.ok(fs.readFileSync(target).equals(before), 'the linked file is byte for byte as it was');
      cleanup(w.dir);
    });

    test('a caller with XDG_CONFIG_HOME holding git/config and no .gitconfig: a global write in the run takes, and leaves the XDG file byte for byte', () => {
      const { w, env, seen } = homeWorld([
        "const seen = { set: git(['config', '--global', 'x.y', 'z']).status };",
      ]);
      const xdg = path.join(w.dir, 'xdg');
      fs.mkdirSync(path.join(xdg, 'git'), { recursive: true });
      fs.writeFileSync(path.join(xdg, 'git', 'config'), '[user]\n\temail = owner@example.com\n');
      const before = fs.readFileSync(path.join(xdg, 'git', 'config'));
      const res = prove(w, { ...env, XDG_CONFIG_HOME: xdg });
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      assert.strictEqual(seen().set, 0, 'the global write took');
      assert.ok(fs.readFileSync(path.join(xdg, 'git', 'config')).equals(before), 'the XDG file is byte for byte as it was');
      cleanup(w.dir);
    });

    test('a caller .config/git/ignore naming held.txt, XDG_CONFIG_HOME unset: git check-ignore held.txt in the copy exits 0', () => {
      const { w, env, seen } = homeWorld([
        "const seen = { ignored: git(['check-ignore', 'held.txt'], path.join(__dirname, '..')).status };",
      ]);
      fs.mkdirSync(path.join(homeOf(w), '.config', 'git'), { recursive: true });
      fs.writeFileSync(path.join(homeOf(w), '.config', 'git', 'ignore'), 'held.txt\n');
      const res = prove(w, env);
      assert.strictEqual(res.code, 0, `green, got: ${res.said}`);
      assert.strictEqual(seen().ignored, 0, 'held.txt is ignored in the copy');
      cleanup(w.dir);
    });

    test('a run folder whose home cannot be made (a file in its place): prove stops with could not make a home in <dir>, the suite never started, no record', () => {
      const { w, seen, env } = seeingWorld();
      stagePassing(w);
      const res = prove(w, { ...env, ...homeBlocked(homeOf(w)) });
      assert.notStrictEqual(res.code, 0, `a stop, got: ${res.said}`);
      const line = res.said.split('\n').find((l) => l.startsWith('prove: could not make a home in ')) || '';
      const named = line.slice('prove: could not make a home in '.length);
      assert.strictEqual(line !== '' && realOf(path.dirname(named)) === realOf(proofBase(homeOf(w))), true, `the line names a run folder under proof/, got: ${res.said}`);
      assert.strictEqual(fs.existsSync(seen), false, 'the suite never started');
      assert.strictEqual(recorded(w), undefined, 'nothing recorded');
      cleanup(w.dir);
    });
  });

  describe('workkit prove: the stops before a run', () => {
    // Nothing started: no run folder, no worktree beside the repo's own, no record.
    const assertNothingRun = (w, label) => {
      assert.deepStrictEqual(runFolders(homeOf(w)), [], `${label}: no run folder`);
      assert.strictEqual(worktreeCount(w), 1, `${label}: no worktree added`);
      assert.strictEqual(recorded(w), undefined, `${label}: nothing recorded`);
    };

    test('any argument: the usage line, exit 2', () => {
      const w = mkWorld();
      const res = runCli(w, ['prove', 'now'], { cwd: w.repo, env: wiredNpmEnv(w) });
      assert.strictEqual(res.code, 2, `exit 2, got: ${res.said}`);
      assert.strictEqual(res.err, 'prove: takes no arguments (usage: workkit prove)\n', 'the usage line');
      assertNothingRun(w, 'usage');
      cleanup(w.dir);
    });

    test('outside a git repository, with no test script, with no npm on PATH: its prove: line each, exit 1', () => {
      const w = mkWorld();
      const outside = runCli(w, ['prove'], { cwd: mkTmp('prove-outside-'), env: wiredNpmEnv(w) });
      assert.strictEqual(outside.code, 1, `outside a repo: exit 1, got: ${outside.said}`);
      assert.strictEqual(lastOf(outside.err), 'prove: not inside a git repository', 'outside a repo');

      const bare = mkWorld({ 'package.json': `${JSON.stringify({ name: 'fixture', version: '1.0.0' })}\n` });
      const noScript = prove(bare);
      assert.strictEqual(noScript.code, 1, `no test script: exit 1, got: ${noScript.said}`);
      assert.strictEqual(lastOf(noScript.err), `prove: ${topOf(bare)} declares no test script, so there is no suite to prove`, 'no test script');
      assertNothingRun(bare, 'no test script');

      const noNpm = prove(w, { PATH: basePathWithout(w.dir, 'npm') });
      assert.strictEqual(noNpm.code, 1, `no npm: exit 1, got: ${noNpm.said}`);
      assert.strictEqual(lastOf(noNpm.err), 'prove: npm is not on PATH', 'no npm');
      assertNothingRun(w, 'no npm');
      cleanup(w.dir);
      cleanup(bare.dir);
    });

    test('a proof.homeFiles of this computer that is no list: one line naming it, exit 1, no stack, no run folder left', () => {
      const w = mkWorld();
      stagePassing(w);
      writeAt(w.workflowHome, 'settings.json', '{ "proof": { "homeFiles": ".tool/list.json" } }\n');
      const res = prove(w);
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.said}`);
      assert.strictEqual(res.said.split('\n').filter((l) => l.includes('proof.homeFiles must be')).length, 1, `one line names it, got: ${res.said}`);
      assert.ok(!/^\s+at /m.test(res.said), `no stack, got: ${res.said}`);
      assertNothingRun(w, 'proof.homeFiles');
      cleanup(w.dir);
    });

    test('a logs.dir outside the repo: one line naming it, exit 1, nothing written outside', () => {
      const w = mkWorld({ '.workkit/settings.json': `${JSON.stringify({ enabled: true, logs: { dir: '../x' } })}\n` });
      stagePassing(w);
      const res = prove(w);
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.said}`);
      assert.strictEqual(res.said.split('\n').filter((l) => l.includes('logs.dir') && l.includes('../x')).length, 1, `one line names logs.dir, got: ${res.said}`);
      assert.strictEqual(fs.existsSync(path.join(w.dir, 'x')), false, 'nothing written outside the repo');
      assertNothingRun(w, 'logs.dir');
      cleanup(w.dir);
    });
  });

  describe('workkit prove: a root suite run already live', () => {
    test('a second prove while one runs: the line names the pid and the suite log, exit 1; the first goes on green', async (t) => {
      const w = mkWorld({ 'test/wait.test.js': WAITS });
      stagePassing(w);
      const started = path.join(w.dir, 'started');
      const go = path.join(w.dir, 'go');
      const env = { ...wiredNpmEnv(w), WORKKIT_CASE_PROVE_STARTED: started, WORKKIT_CASE_PROVE_GO: go };
      const first = workkitStart(['prove'], { cwd: w.repo, env });
      try {
        await t.waitFor(() => assert.ok(fs.existsSync(started), `the first suite never started: ${first.output()}`), { timeout: SPAWN_TIMEOUT });
        const second = prove(w, { WORKKIT_CASE_PROVE_STARTED: started, WORKKIT_CASE_PROVE_GO: go });
        assert.strictEqual(second.code, 1, `exit 1, got: ${second.said}`);
        const said = second.err.match(/^prove: a root suite run is already running \(pid (\d+)\); its output is in (.+)$/m);
        assert.strictEqual(Boolean(said) && Number(said[1]) > 0, true, `the line with a pid, got: ${second.err}`);
        assert.strictEqual(realOf(said[2]), realOf(suiteLogPath(w.workflowHome, w.repo)), `the line names the suite log, got: ${second.err}`);
        fs.writeFileSync(go, '');
        const { status } = await first.done;
        assert.strictEqual(status, 0, `the first run is green: ${first.output()}`);
      } finally {
        await first.end('SIGKILL');
      }
      cleanup(w.dir);
    });
  });

  describe('workkit prove: a body that cannot go on', () => {
    // A stop inside the body: its line, exit 1, the worktree and the run folder removed, no record.
    const assertStopped = (w, res, line, label) => {
      assert.strictEqual(res.code, 1, `${label}: exit 1, got: ${res.said}`);
      assert.strictEqual(res.said.split('\n').includes(line), true, `${label}: the line, got: ${res.said}`);
      assert.deepStrictEqual(runFolders(homeOf(w)), [], `${label}: the run folder is gone`);
      assert.strictEqual(worktreeCount(w), 1, `${label}: the worktree is gone`);
      assert.strictEqual(recorded(w), undefined, `${label}: nothing recorded`);
    };

    test('an unmerged path in the index: the could-not-write line, exit 1, nothing left', () => {
      const w = mkWorld();
      w.git('checkout', '-q', '-b', 'other');
      w.write('app.js', 'module.exports = 5;\n');
      w.git('commit', '-q', '-am', 'other');
      w.git('checkout', '-q', 'main');
      w.write('app.js', 'module.exports = 6;\n');
      w.git('commit', '-q', '-am', 'main');
      assert.strictEqual(threw(() => w.git('merge', '-q', 'other')), true, 'the merge stops on a conflict');
      const res = prove(w);
      assertStopped(w, res, "prove: could not write the whole index's tree for the copy (an unmerged path blocks it); resolve it and stage again", 'unmerged');
      cleanup(w.dir);
    });

    test('a repo with no commit: the no-commit line, exit 1, nothing left', () => {
      const w = mkWorld();
      w.git('update-ref', '-d', 'HEAD');
      const res = prove(w);
      assertStopped(w, res, `prove: ${topOf(w)} has no commit to add a worktree of`, 'no commit');
      cleanup(w.dir);
    });

    test('a suite that passes but changes the copy\'s tree: its line, exit 1, no record, nothing left', () => {
      const w = mkWorld({ 'test/make.test.js': "require('fs').writeFileSync(require('path').join(__dirname, '..', 'made.txt'), 'x\\n');\n" });
      stagePassing(w);
      const res = prove(w);
      assertStopped(w, res, "prove: the suite passed, but it changed the copy's tree, so no record was written", 'changed tree');
      cleanup(w.dir);
    });

    test('a body ended by TERM: exit 143, prove: exit 143 last, the worktree and the run folder gone, no record', {
      skip: skipWithoutCaughtSignal(),
    }, async (t) => {
      const hang = `require('fs').writeFileSync(process.env.WORKKIT_CASE_PROVE_PID, String(process.pid));\n${STAYS};\n`;
      const w = mkWorld({ 'test/hang.test.js': hang });
      const pidFile = path.join(w.dir, 'hang.pid');
      const call = workkitStart(['prove'], { cwd: w.repo, env: { ...wiredNpmEnv(w), WORKKIT_CASE_PROVE_PID: pidFile } });
      try {
        await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, `the suite never started: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
        // The body and every process between it and the suite, as an end of the run's tree reaches them.
        const chain = chainUpTo(pidIn(pidFile), (command) => command.includes('prove.js') && command.includes('--body'));
        assert.strictEqual(chain.length > 1, true, `the body is among the suite's ancestors: ${call.output()}`);
        signalEach(chain, 'SIGTERM');
        const { status } = await call.done;
        assert.strictEqual(status, 143, `exit 143: ${call.output()}`);
        assert.strictEqual(lastOf(call.output().replace(/\r/g, '')), 'prove: exit 143', 'the last line');
        assert.deepStrictEqual(runFolders(homeOf(w)), [], 'the run folder is gone');
        assert.strictEqual(worktreeCount(w), 1, 'the worktree is gone');
        assert.strictEqual(recorded(w), undefined, 'nothing recorded');
      } finally {
        await call.end('SIGKILL');
        reap(pidIn(pidFile));
      }
      cleanup(w.dir);
    });
  });

  describe('workkit prove: the hold, asked in process', () => {
    // A proved index tree in a Claude session, asked of workflow/workkit.js under the running node.
    // PATH is `first`, then node and the system tools, so no shim of the session's is a bash script reached by name.
    const heldProve = (first) => {
      const w = mkWorld();
      stagePassing(w);
      holdBreaking(w);
      const tree = indexTree(w);
      plantRecord(w.workflowHome, w.repo, tree);
      const env = { ...wiredNpmEnv(w), CLAUDECODE: '1', PATH: joinPath(first, NODE_DIR, SYSTEM_PATH) };
      return { w, tree, res: run(process.execPath, [CLI, 'prove'], { cwd: w.repo, env }) };
    };

    test('a proved index tree in a Claude session: the hold\'s line, exit 1, the record as it was', () => {
      const { w, tree, res } = heldProve();
      assert.strictEqual(res.status, 1, `refused with exit 1, got: ${res.status} ${res.stdout}${res.stderr}`);
      assert.strictEqual(res.stderr.includes('suite-hold: this tree is already proved'), true, `the hold's line, got: ${res.stderr}`);
      assert.strictEqual(recorded(w), `${tree}\n`, 'the record as it was');
      cleanup(w.dir);
    });

    // run.js starts a bare `bash` as Git Bash's bash.exe, and child_process tries a name with no extension
    // only as bash.com, then bash.exe: neither reaches an extensionless stand-in, so on Windows it would pass unseen.
    test('a proved index tree in a Claude session: no bash started on the way', {
      skip: IS_WINDOWS && 'every start of bash on Windows is bash.exe, which a Node stand-in cannot record',
    }, () => {
      // A bash first on PATH that records each start, then hands it to the real one.
      const bin = mkTmp('prove-bash-');
      const starts = path.join(bin, 'starts.log');
      stubToolJs(bin, 'bash', [recordArgvJs(JSON.stringify(starts)), handOverJs(which('bash', SYSTEM_PATH))].join('\n'));
      const { w, res } = heldProve(bin);
      assert.strictEqual(res.status, 1, `refused with exit 1, got: ${res.status} ${res.stdout}${res.stderr}`);
      assert.strictEqual(fmtCalls(readArgv(starts)), fmtCalls([]), 'no bash was started');
      cleanup(w.dir);
    });
  });

  describe('workkit prove: CI set', () => {
    test('with CI=true: exit 1, the line on stderr, no run folder made, no suite run, no record', () => {
      const { w, seen, env } = seeingWorld();
      stagePassing(w);
      const res = prove(w, { ...env, CI: 'true' });
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.code} ${res.said}`);
      assert.ok(res.err.split(/\r?\n/).includes('prove: CI is set, so no record would be written; run workkit prove again without CI'), `the line on stderr, got stderr: ${res.err} stdout: ${res.out}`);
      assert.deepStrictEqual(runFolders(homeOf(w)), [], 'no run folder, so no copy, was made');
      assert.strictEqual(fs.existsSync(seen), false, 'the suite never ran');
      assert.strictEqual(recorded(w), undefined, 'nothing recorded');
      cleanup(w.dir);
    });
  });

  describe('workkit prove: the supervisor\'s checks', () => {
    test('a suite that freezes: exit 124, no record, the run folder gone', { skip: skipOnWindows() }, () => {
      // A test that writes its pid to the file WORKKIT_CASE_PROVE_PID names and then waits in silence.
      const hang = `require('fs').writeFileSync(process.env.WORKKIT_CASE_PROVE_PID, String(process.pid));\n${STAYS};\n`;
      const w = mkWorld({ '.workkit/settings.json': checkSettings(CHECK_MINUTES, true), 'test/hang.test.js': hang });
      const pidFile = path.join(w.dir, 'hang.pid');
      try {
        const res = prove(w, { WORKKIT_CASE_PROVE_PID: pidFile });
        assert.strictEqual(res.code, 124, `the frozen run's code, got: ${res.said}`);
        assert.strictEqual(recorded(w), undefined, 'a frozen run records nothing');
        assert.deepStrictEqual(runFolders(homeOf(w)), [], 'the run folder is gone');
      } finally {
        reap(pidIn(pidFile));
      }
      cleanup(w.dir);
    });
  });
});
