// Runs alone: it checks for and removes the kit's live workflow/workflow link.
// Tests for standards.js: the engine's address (the ~/.claude/workkit link).
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_TIMEOUT, start,
} = require('../../lib/harness');
const {
  IS_WINDOWS, SYSTEM_PATH, NODE_DIR, gitPath, joinPath, execFileSync,
} = require('../../lib/platform');
const {
  WORKFLOW_DIR, SCRIPT, cleanup, makeRepo, seededEnv, heal, runScript, claudeHomeWith, copyKitSiblings, finishedPid,
} = require('./helpers');
const { mkPluginCopy } = require('../../lib/plugin-copy');
const { mkOriginRepo } = require('../../lib/git-repo');

// The heal's env with this suite's node on PATH, a scratch machine folder and <claude> as the claude home.
const healEnv = (claude) => ({
  ...process.env,
  PATH: joinPath(SYSTEM_PATH, NODE_DIR),
  WORKKIT_USER_DIR: path.join(mkTmp('wf-std-'), 'wh'),
  WORKKIT_CLAUDE_HOME: claude,
});

describe("standards.js: the engine's address", () => {
  // ~/.claude/workkit → the engine. The step runs on a real heal from a
  // canonical checkout: this suite's SCRIPT is that checkout, and every claude
  // home below is a temp directory, so the machine's own address is untouched.
  const ENGINE = path.resolve(WORKFLOW_DIR);

  test('links ~/.claude/workkit at the engine it is running from', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const { output } = runScript(repo, { claudeHome: claude });
    const link = path.join(claude, 'workkit');
    assert.strictEqual(fs.realpathSync(link), fs.realpathSync(ENGINE), 'the address points at this engine');
    assert.ok(fs.lstatSync(link).isSymbolicLink(), 'and it is a symlink, not a copy');
    assert.ok(output.includes('engine: linked'), `says so once, got: ${output}`);
    cleanup(repo); cleanup(claude);
  });

  test('an address already correct is silent: the step is idempotent', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    runScript(repo, { claudeHome: claude });
    const { output } = runScript(repo, { claudeHome: claude });
    assert.ok(!output.includes('engine:'), `a correct address says nothing, got: ${output}`);
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(ENGINE), 'and stays put');
    cleanup(repo); cleanup(claude);
  });

  test('an address pointing somewhere else is repaired', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const stale = mkTmp('wf-std-');
    fs.symlinkSync(stale, path.join(claude, 'workkit'));
    const { output } = runScript(repo, { claudeHome: claude });
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(ENGINE), 'repointed at this engine');
    assert.ok(output.includes('engine: repointed'), `and says so, got: ${output}`);
    cleanup(repo); cleanup(claude); cleanup(stale);
  });

  test('a temp link a killed write of the address left, its process gone, is removed with a line', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const temp = path.join(claude, `workkit.tmp.${finishedPid()}`);
    fs.symlinkSync(ENGINE, temp, 'junction');
    const { output } = runScript(repo, { claudeHome: claude });
    assert.strictEqual(fs.lstatSync(temp, { throwIfNoEntry: false }), undefined, `the temp link removed, got: ${output}`);
    assert.ok(output.includes(`engine: removed ${gitPath(temp)}, a temp file an interrupted write left`), `and said, got: ${output}`);
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(ENGINE), 'the address linked beside it');
    cleanup(repo); cleanup(claude);
  });

  // The address is one path for the machine, so sessions opening at once all
  // write it, and it must never be missing: a maker that unlinks and then creates
  // leaves a gap a reading session falls into. Only repetition sees that, and
  // three is the smallest race with a loser reading while another one writes.
  test('sessions writing the address at once never leave it missing', async () => {
    const { claude } = claudeHomeWith();
    const address = path.join(claude, 'workkit');
    const env = seededEnv(healEnv(claude));
    for (let round = 1; round <= 20; round++) {
      fs.rmSync(address, { recursive: true, force: true });
      // eslint-disable-next-line no-await-in-loop
      await Promise.all([0, 1, 2].map(() => start(process.execPath, [SCRIPT, '--engine-link'], { env }).done));
      const made = fs.lstatSync(address, { throwIfNoEntry: false });
      assert.ok(!!made && made.isSymbolicLink(), `round ${round}: the address is a symlink, not gone`);
      assert.strictEqual(fs.realpathSync(address), fs.realpathSync(ENGINE), `round ${round}: and it resolves to this engine`);
    }
    const stray = path.join(ENGINE, 'workflow');
    const strayed = fs.existsSync(stray);
    if (strayed) fs.rmSync(stray, { recursive: true, force: true });
    assert.ok(!strayed, 'and no round wrote a link inside the engine folder');
    cleanup(claude);
  });

  // Windows refuses a link to a user without symlink rights, and the heal names
  // the fix. The runner holds the rights, so a deny on the claude home is that
  // refusal here.
  test('a link Windows refuses: nothing is left at the address, and the line names Developer Mode', {
    skip: !IS_WINDOWS && 'only Windows refuses a link for want of Developer Mode, and the heal reads the platform it runs on',
  }, () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const icacls = path.join(process.env.SystemRoot, 'System32', 'icacls.exe');
    const everyone = '*S-1-1-0';
    execFileSync(icacls, [claude, '/deny', `${everyone}:(WD,AD)`], { timeout: SPAWN_TIMEOUT });
    let res;
    try {
      res = runScript(repo, { claudeHome: claude });
    } finally {
      execFileSync(icacls, [claude, '/remove:d', everyone], { timeout: SPAWN_TIMEOUT });
    }
    assert.strictEqual(res.code, 0, `the heal carries on: ${res.output}`);
    assert.strictEqual(fs.lstatSync(path.join(claude, 'workkit'), { throwIfNoEntry: false }), undefined, 'no link and no copy at the address');
    const line = res.output.split('\n').find((l) => l.includes('engine:'));
    assert.ok(!!line && line.includes('turn on Developer Mode or run as administrator'), `one engine line names the fix, got: ${res.output}`);
    cleanup(repo); cleanup(claude);
  });

  test('a REAL directory at the address is never replaced', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const real = path.join(claude, 'workkit');
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, 'keep.txt'), 'mine\n');
    const { output } = runScript(repo, { claudeHome: claude });
    assert.ok(fs.statSync(real).isDirectory() && !fs.lstatSync(real).isSymbolicLink(), 'the directory survives');
    assert.strictEqual(fs.readFileSync(path.join(real, 'keep.txt'), 'utf8'), 'mine\n', 'with its contents');
    assert.ok(output.includes('is a real file or directory'), `and the human is told, got: ${output}`);
    cleanup(repo); cleanup(claude);
  });

  test('no ~/.claude on the machine: nothing is created', () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const claude = path.join(home, '.claude');
    const { output } = runScript(repo, { claudeHome: claude });
    assert.ok(!fs.existsSync(claude), 'the engine creates no agent directory of its own');
    assert.ok(!output.includes('engine:'), `and says nothing about it, got: ${output}`);
    cleanup(repo); cleanup(home);
  });

  // The address belongs to the machine's real engine, and only a real heal from
  // it may write one: a probe or a fixture copy that repointed it would steal the
  // engine from under every other session.
  test('a probe never touches the address: --state and --announce', () => {
    for (const args of [['--state'], ['--announce']]) {
      const repo = makeRepo();
      const { claude } = claudeHomeWith();
      const { output } = runScript(repo, { args, claudeHome: claude });
      assert.ok(!fs.existsSync(path.join(claude, 'workkit')), `${args[0]} asked a question and wrote nothing`);
      assert.ok(!output.includes('engine:'), `and said nothing about the address, got: ${output}`);
      cleanup(repo); cleanup(claude);
    }
  });

  // The machine-side install (`workkit setup|update`) needs the address without
  // a heal of anything, and must not own a second copy of the step.
  test('--engine-link writes the address and heals nothing', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const { output } = runScript(repo, { args: ['--engine-link'], claudeHome: claude });
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(ENGINE), 'the address points at this engine');
    assert.ok(!output.includes('standards:'), `and nothing else ran, got: ${output}`);
    cleanup(repo); cleanup(claude);
  });

  test('a probe leaves an EXISTING address alone', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const other = mkTmp('wf-std-');
    fs.symlinkSync(other, path.join(claude, 'workkit'));
    runScript(repo, { args: ['--state'], claudeHome: claude });
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(other), 'the address a probe found is the address it leaves');
    cleanup(repo); cleanup(claude); cleanup(other);
  });

  test('a repo that has not said yes never repoints it', () => {
    const repo = makeRepo({ settings: null });
    const { claude } = claudeHomeWith();
    runScript(repo, { claudeHome: claude, workflowHome: path.join(mkTmp('wf-std-'), 'wh') });
    assert.ok(!fs.existsSync(path.join(claude, 'workkit')), 'an undecided repo is offered, and nothing else happens');
    cleanup(repo); cleanup(claude);
  });

  test('a NON-canonical copy of the engine leaves the address alone, silently', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    // A copy in a temp directory: no git repo above it, which is what a
    // fixture, an archive, or a partial checkout looks like.
    const copyRoot = mkTmp('wf-std-');
    const copy = path.join(copyRoot, 'workflow');
    fs.mkdirSync(copy, { recursive: true });
    fs.cpSync(WORKFLOW_DIR, copy, { recursive: true });
    copyKitSiblings(copyRoot);
    const res = heal([repo], healEnv(claude), { engine: path.join(copy, 'standards.js') });
    assert.strictEqual(res.status, 0, `the heal itself still runs: ${res.stderr}`);
    assert.ok(!fs.existsSync(path.join(claude, 'workkit')), 'a copy is not the machine engine and takes no address');
    assert.ok(!(res.stdout + res.stderr).includes('engine:'), `and says nothing: it is a skip, not a fault, got: ${res.stderr}`);
    cleanup(repo); cleanup(claude); cleanup(copyRoot);
  });

  test('a git checkout of the kit under some OTHER origin, a fork, takes the address too', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    // A git repo this time, so its workflow/workkit.js makes it the kit whatever its origin names.
    const copyRoot = mkTmp('wf-std-');
    const copy = path.join(copyRoot, 'workflow');
    fs.mkdirSync(copy, { recursive: true });
    fs.cpSync(WORKFLOW_DIR, copy, { recursive: true });
    copyKitSiblings(copyRoot);
    mkOriginRepo(copyRoot, 'https://github.com/someone/not-the-kit.git');
    const res = heal([repo], healEnv(claude), { engine: path.join(copy, 'standards.js') });
    assert.strictEqual(res.status, 0, `the heal itself still runs: ${res.stderr}`);
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(copy), 'the kit\'s file, not the origin, makes a checkout the machine engine');
    cleanup(repo); cleanup(claude); cleanup(copyRoot);
  });

  test('a copy whose origin IS the kit takes the address', () => {
    const repo = makeRepo();
    const { claude } = claudeHomeWith();
    const copyRoot = mkTmp('wf-std-');
    const copy = path.join(copyRoot, 'workflow');
    fs.mkdirSync(copy, { recursive: true });
    fs.cpSync(WORKFLOW_DIR, copy, { recursive: true });
    copyKitSiblings(copyRoot);
    mkOriginRepo(copyRoot, 'git@github.com:ITW-Creative-Works/workkit.git');
    runScript(repo, { claudeHome: claude });   // prime it with THIS engine first
    const res = heal([repo], healEnv(claude), { engine: path.join(copy, 'standards.js') });
    assert.strictEqual(res.status, 0, `the heal runs: ${res.stderr}`);
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(copy), 'a second real checkout is still a real checkout: the address follows the one that ran');
    cleanup(repo); cleanup(claude); cleanup(copyRoot);
  });

  // A plugin install is a copy with no git under it: Claude's plugin cache,
  // `<claude home>/plugins/cache/<marketplace>/<plugin>/<version>/`, whose
  // manifest names the kit. That place, not an origin, makes it the engine.
  const engineLinkFrom = (copy, claude) => heal(['--engine-link'], healEnv(claude), { engine: path.join(copy, 'standards.js') });

  test('a copy in the plugin cache takes the address', () => {
    const { claude } = claudeHomeWith();
    const copy = mkPluginCopy(path.join(claude, 'plugins', 'cache', 'workkit', 'workkit', '0.0.0'));
    const res = engineLinkFrom(copy, claude);
    assert.strictEqual(res.status, 0, `the step runs: ${res.stderr}`);
    const link = path.join(claude, 'workkit');
    assert.ok(fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink(), `the address is a symlink, got: ${res.stderr}`);
    assert.strictEqual(fs.realpathSync(link), fs.realpathSync(copy), 'and it resolves to the cached engine');
    assert.ok(res.stderr.includes('engine: linked'), `and says so, got: ${res.stderr}`);
    cleanup(claude);
  });

  // A claude home that is itself a symlink (a dotfiles-managed ~/.claude):
  // the engine's own path is physical, the home's is not, and both name one place.
  test('a copy in the cache of a symlinked claude home takes the address', () => {
    const { claude: real } = claudeHomeWith();
    const claude = path.join(mkTmp('wf-std-'), '.claude');
    fs.symlinkSync(real, claude);
    const copy = mkPluginCopy(path.join(real, 'plugins', 'cache', 'workkit', 'workkit', '0.0.0'));
    const res = engineLinkFrom(copy, claude);
    assert.strictEqual(res.status, 0, `the step runs: ${res.stderr}`);
    const link = path.join(claude, 'workkit');
    assert.ok(fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink(), `the address is a symlink, got: ${res.stderr}`);
    assert.strictEqual(fs.realpathSync(link), fs.realpathSync(copy), 'and it resolves to the cached engine');
    cleanup(real); cleanup(path.dirname(claude));
  });

  // A clone is the machine engine its owner chose; a plugin install beside it
  // must not take the address from under it.
  test('a clone keeps the address over a cache copy', () => {
    const { claude } = claudeHomeWith();
    const cloneRoot = mkTmp('wf-std-');
    const clone = path.join(cloneRoot, 'workflow');
    fs.cpSync(WORKFLOW_DIR, clone, { recursive: true });
    mkOriginRepo(cloneRoot, 'https://github.com/owner/workkit.git');
    fs.symlinkSync(clone, path.join(claude, 'workkit'));
    const copy = mkPluginCopy(path.join(claude, 'plugins', 'cache', 'workkit', 'workkit', '0.0.0'));
    const res = engineLinkFrom(copy, claude);
    assert.strictEqual(res.status, 0, `the step runs: ${res.stderr}`);
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(clone), 'the address still resolves to the clone');
    assert.ok(!(res.stdout + res.stderr).includes('engine:'), `and nothing is said about it, got: ${res.stderr}`);
    cleanup(claude); cleanup(cloneRoot);
  });

  test('the same copy outside the plugin cache leaves the address alone, silently', () => {
    const { claude } = claudeHomeWith();
    const copy = mkPluginCopy(path.join(mkTmp('wf-std-'), 'workkit', 'workkit', '0.0.0'));
    const res = engineLinkFrom(copy, claude);
    assert.strictEqual(res.status, 0, `the step runs: ${res.stderr}`);
    assert.ok(!fs.existsSync(path.join(claude, 'workkit')), 'a manifest alone does not make a copy the machine engine');
    assert.ok(!(res.stdout + res.stderr).includes('engine:'), `and says nothing: a skip, not a fault, got: ${res.stderr}`);
    cleanup(claude);
  });

  // The session-start hook asks the engine itself, with no repo: yes or no on stdout.
  const inCacheFrom = (workflowDir, claude) => heal(['--in-cache'], {
    ...process.env,
    WORKKIT_USER_DIR: path.join(mkTmp('wf-std-'), 'wh'),
    WORKKIT_CLAUDE_HOME: claude,
  }, { engine: path.join(workflowDir, 'standards.js'), cwd: mkTmp('wf-std-') });

  test('--in-cache: a copy in the plugin cache answers yes, this checkout no', () => {
    const { claude } = claudeHomeWith();
    const copy = mkPluginCopy(path.join(claude, 'plugins', 'cache', 'workkit', 'workkit', '0.0.0'));
    const cached = inCacheFrom(copy, claude);
    assert.strictEqual(cached.status, 0, `the cached copy answers: ${cached.stderr}`);
    assert.strictEqual(cached.stdout, 'yes\n', 'the cached copy is the cache');
    const here = inCacheFrom(ENGINE, claude);
    assert.strictEqual(here.status, 0, `this checkout answers: ${here.stderr}`);
    assert.strictEqual(here.stdout, 'no\n', 'this checkout is not');
    cleanup(claude);
  });

  test('a copy that is the workflow/ folder alone sets a repo\'s git hooks: --git-hooks exits 0, core.hooksPath its githooks', () => {
    const repo = makeRepo();
    const copy = mkPluginCopy(path.join(mkTmp('wf-std-'), 'workkit', 'workkit', '0.0.0'));
    const scratch = mkTmp('wf-std-');
    const res = heal(['--git-hooks', repo], {
      ...process.env,
      WORKKIT_USER_DIR: path.join(scratch, 'wh'),
      WORKKIT_CLAUDE_HOME: path.join(scratch, 'claude'),
    }, { engine: path.join(copy, 'standards.js') });
    assert.strictEqual(res.status, 0, `the step runs: ${res.stderr}`);
    const hooksPath = spawnSync('git', ['config', '--local', '--get', 'core.hooksPath'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
    assert.strictEqual(hooksPath, gitPath(path.join(fs.realpathSync(copy), 'githooks')), 'core.hooksPath is the copy\'s own githooks');
    cleanup(repo);
  });
});
