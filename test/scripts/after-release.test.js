// Tests for scripts/after-release.js, the kit repo's own afterRelease hook: it heals each
// opted-in repo on this machine's roster but the one that shipped, in roster order, through
// the shipping checkout's own workflow/workkit.js, and reports one `after-release: <path>: <state>`
// line per repo and a closing line naming the version. It runs as the hook runner starts it,
// from the shipping repo's root with the context variables set, under a scratch home whose
// roster lists the repos; every heal is the real one, its `gh` the standards suites' stand-in.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, nodeHomeEnv, gitPath, spawnSync: kitSpawnSync,
} = require('../lib/platform');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { mkRosterHome } = require('../lib/roster');
const { linesOf } = require('../lib/run-lists');
const { makeGhStub, heal } = require('./workflow-standards/helpers');

const KIT = path.join(__dirname, '..', '..');
const SCRIPT = path.join(KIT, 'scripts', 'after-release.js');
const CALLER = '.github/workflows/workkit-checks.yml';
const VERSION = '1.2.3';
// The one file the heal writes in `behind`, left uncommitted; the count's spelling either way.
const HEALED_ONE = /^healed, 1 file(\(s\))? changed, uncommitted: they ride its next ship$/;

/** `git <args>` in `repo` under `env`, its stdout; a non-zero exit throws. */
const gitIn = (repo, env, ...args) => {
  const res = kitSpawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout;
};

/** An opted-in repo at `dir` on main, its origin's HEAD set as a clone has it, `README.md` committed. */
const initRepo = (dir, env) => {
  fs.mkdirSync(path.join(dir, '.workkit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${path.basename(dir)}\n`);
  for (const args of [
    ['init', '-q', '-b', 'main'], ['config', 'user.email', 'test@example.com'], ['config', 'user.name', 'Test'],
    ['config', 'core.autocrlf', 'false'], ['remote', 'add', 'origin', `https://github.com/acme/${path.basename(dir)}.git`],
    ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], ['add', '-A'], ['commit', '-q', '-m', 'chore: init'],
  ]) gitIn(dir, env, ...args);
};

// `ship` the repo that shipped, opted in and never healed; `tidy` healed and committed, so a heal
// changes nothing; `behind` the same with its CI caller's removal committed, which a heal writes back;
// `refuses` the same as tidy, its own settings declaring a beforeHeal hook that fails.
const seed = seeded((dir) => {
  const scratch = mkTmp('after-release-build-');
  const stub = makeGhStub();
  const env = nodeHomeEnv(path.join(scratch, 'home'), {
    PATH: joinPath(stub.binDir, NODE_DIR, SYSTEM_PATH),
    WORKKIT_USER_DIR: path.join(scratch, 'home', '.workkit'),
    WORKKIT_CLAUDE_HOME: path.join(scratch, 'home', '.claude'),
  });
  const [ship, tidy, behind, refuses] = ['ship', 'tidy', 'behind', 'refuses'].map((name) => path.join(dir, name));
  initRepo(ship, env);
  initRepo(tidy, env);
  const healed = heal([tidy], env, { cwd: tidy });
  if (healed.status !== 0) throw new Error(`the seed's heal of tidy: ${healed.stdout}${healed.stderr}`);
  gitIn(tidy, env, 'add', '-A');
  gitIn(tidy, env, 'commit', '-q', '-m', 'chore: heal');
  fs.cpSync(tidy, behind, { recursive: true });
  gitIn(behind, env, 'rm', '-q', CALLER);
  gitIn(behind, env, 'commit', '-q', '-m', 'chore: drop the caller');
  fs.cpSync(tidy, refuses, { recursive: true });
  const hooks = { beforeHeal: [{ command: 'echo the beforeHeal hook refused; exit 3' }] };
  fs.writeFileSync(path.join(refuses, '.workkit', 'settings.json'), `${JSON.stringify({ enabled: true, hooks }, null, 2)}\n`);
  gitIn(refuses, env, 'commit', '-q', '-am', 'chore: a refusing beforeHeal');
});

/**
 * A copied world: its repos by name, a home whose roster lists `names` in order (`cut` drops the
 * roster's closing braces, so it does not parse; `isAdmin` his right on each at GitHub), and the env the hook runner gives the script.
 */
const mkWorld = (names, { cut = false, isAdmin = true } = {}) => {
  const dir = fs.realpathSync.native(mkTmp('after-release-'));
  seed(dir);
  const repos = Object.fromEntries(['ship', 'tidy', 'behind', 'refuses'].map((name) => [name, path.join(dir, name)]));
  const home = mkRosterHome(names.map((name) => [repos[name], 'enabled']));
  const roster = path.join(home, '.workkit', '.repos.json');
  if (cut) fs.writeFileSync(roster, fs.readFileSync(roster, 'utf8').trim().slice(0, -2));
  const stub = makeGhStub({ repoRead: true, isAdmin });
  const env = nodeHomeEnv(home, {
    PATH: joinPath(stub.binDir, NODE_DIR, SYSTEM_PATH),
    WORKKIT_USER_DIR: path.join(home, '.workkit'),
    WORKKIT_CLAUDE_HOME: path.join(home, '.claude'),
    WORKKIT_EVENT: 'afterRelease',
    WORKKIT_REPO: repos.ship,
    WORKKIT_VERSION: VERSION,
    WORKKIT_TAG: `v${VERSION}`,
    WORKKIT_PREVIOUS_TAG: 'v1.2.2',
  });
  const status = (name) => gitIn(repos[name], env, 'status', '--porcelain', '--untracked-files=all');
  const head = (name) => gitIn(repos[name], env, 'rev-parse', 'HEAD').trim();
  return {
    repos, env, status, head,
  };
};

/** The script as the hook runner starts it, from the shipping repo's root, stdout and stderr one stream in the order written. */
const afterRelease = (w) => {
  const file = path.join(mkTmp('after-release-out-'), 'out.txt');
  const fd = fs.openSync(file, 'w');
  const res = kitSpawnSync(process.execPath, [SCRIPT], {
    cwd: w.repos.ship, env: w.env, stdio: ['ignore', fd, fd], timeout: SPAWN_TIMEOUT,
  });
  fs.closeSync(fd);
  const all = fs.readFileSync(file, 'utf8');
  assert.notStrictEqual(res.status, null, `the script finished: ${res.error || ''}\n${all}`);
  return { code: res.status, all, lines: linesOf(all).filter((line) => line.trim()) };
};

/** The line's state when it is `name`'s per-repo line, else null. */
const stateOf = (w, name, line) => {
  const head = `after-release: ${gitPath(w.repos[name])}: `;
  return line.startsWith(head) ? line.slice(head.length) : null;
};

/** Each per-repo line as `[name, state]`, in the order printed. */
const repoLines = (w, lines) => lines.flatMap((line) => Object.keys(w.repos)
  .filter((name) => stateOf(w, name, line) !== null)
  .map((name) => [name, stateOf(w, name, line)]));

describe('after-release: the kit\'s afterRelease hook', () => {
  test('the shipping repo and two opted-in repos: one line each in roster order, current then healed and left uncommitted, none for the shipping repo, the closing line names the version, exit 0', () => {
    const w = mkWorld(['ship', 'tidy', 'behind']);
    const shipBefore = w.status('ship');
    const behindHead = w.head('behind');
    const { code, all, lines } = afterRelease(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const states = repoLines(w, lines);
    assert.deepStrictEqual(states.map(([name]) => name), ['tidy', 'behind'], `one line per other repo, in roster order, got: ${all}`);
    assert.strictEqual(states[0][1], 'current', `tidy is current, got: ${all}`);
    assert.match(states[1][1], HEALED_ONE, `behind was healed, got: ${all}`);
    assert.strictEqual(w.status('behind'), `?? ${CALLER}\n`, 'the heal wrote the caller back, uncommitted');
    assert.strictEqual(w.head('behind'), behindHead, 'nothing was committed');
    assert.strictEqual(w.status('tidy'), '', 'tidy is as it was');
    assert.strictEqual(w.status('ship'), shipBefore, 'the shipping repo was not healed');
    assert.ok(lines.at(-1).includes(VERSION), `the closing line names ${VERSION}, got: ${all}`);
  });

  test('a heal that exits non-zero: needs attention with the heal\'s last output under it, the next repo still healed, the closing line counts it, exit 0', () => {
    const w = mkWorld(['refuses', 'behind']);
    const { code, all, lines } = afterRelease(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(repoLines(w, lines).map(([name]) => name), ['refuses', 'behind'], `both repos tried, in roster order, got: ${all}`);
    const [[, attention], [, healed]] = repoLines(w, lines);
    assert.strictEqual(attention, 'needs attention (heal exit 1)', `the heal's code, got: ${all}`);
    assert.match(healed, HEALED_ONE, `behind still healed, got: ${all}`);
    const under = lines.slice(
      lines.findIndex((line) => stateOf(w, 'refuses', line) !== null) + 1,
      lines.findIndex((line) => stateOf(w, 'behind', line) !== null),
    );
    assert.ok(under.length > 0 && under.length <= 5, `at most the heal's last 5 lines under its line, got: ${all}`);
    assert.ok(under.some((line) => line.includes('exited 3')), `the heal's last lines, its hook's failure among them, under its line, got: ${all}`);
    assert.ok(lines.at(-1).includes('0 current, 1 healed, 1 needs attention'), `the closing line's counts, got: ${all}`);
    assert.strictEqual(w.status('behind'), `?? ${CALLER}\n`, 'behind\'s caller written back');
  });

  test('a repo whose caller is already hand-edited and uncommitted: the heal\'s rewrite of it counts, healed with 1 file changed, exit 0', () => {
    const w = mkWorld(['tidy']);
    const caller = path.join(w.repos.tidy, CALLER);
    const committed = fs.readFileSync(caller, 'utf8');
    const edited = committed.replace(/^# workkit checks: /m, '# checks: ');
    assert.notStrictEqual(edited, committed, `the caller's header to edit, got: ${committed}`);
    fs.writeFileSync(caller, edited);
    assert.strictEqual(w.status('tidy'), ` M ${CALLER}\n`, 'the caller is dirty before the hook runs');
    const { code, all, lines } = afterRelease(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const states = repoLines(w, lines);
    assert.deepStrictEqual(states.map(([name]) => name), ['tidy'], `one line for tidy, got: ${all}`);
    assert.match(states[0][1], HEALED_ONE, `the rewrite of the dirty caller counts, got: ${all}`);
    assert.strictEqual(fs.readFileSync(caller, 'utf8'), committed, 'the heal wrote the caller back as the kit renders it');
  });

  test('a repo he is no admin of: the heal, which no person asked for, writes no caller there', () => {
    const w = mkWorld(['behind'], { isAdmin: false });
    const { code, all, lines } = afterRelease(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(repoLines(w, lines), [['behind', 'current']], `behind is left as it was, got: ${all}`);
    assert.strictEqual(w.status('behind'), '', 'no caller was written');
  });

  test('no WORKKIT_VERSION: one after-release line, no heal, exit 1', () => {
    const w = mkWorld(['behind']);
    delete w.env.WORKKIT_VERSION;
    const { code, all, lines } = afterRelease(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(lines.length, 1, `one line, got: ${all}`);
    assert.ok(lines[0].startsWith('after-release:'), `the line is the script's, got: ${all}`);
    assert.ok(lines[0].includes('WORKKIT_VERSION'), `the line names the variable, got: ${all}`);
    assert.strictEqual(w.status('behind'), '', 'no heal ran in the repo the roster names');
  });

  test('a roster that does not parse: one after-release line, no heal, exit 1', () => {
    const w = mkWorld(['behind'], { cut: true });
    const { code, all, lines } = afterRelease(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(lines.length, 1, `one line, got: ${all}`);
    assert.ok(lines[0].startsWith('after-release:'), `the line is the script's, got: ${all}`);
    assert.strictEqual(w.status('behind'), '', 'no heal ran in the repo the roster names');
  });

  test('a roster holding only the shipping repo: the closing line alone, nothing healed, exit 0', () => {
    const w = mkWorld(['ship']);
    const before = w.status('ship');
    const { code, all, lines } = afterRelease(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(lines.length, 1, `one line, got: ${all}`);
    assert.ok(lines[0].includes(VERSION), `the closing line names ${VERSION}, got: ${all}`);
    assert.strictEqual(w.status('ship'), before, 'the shipping repo was not healed');
  });
});
