// Tests for workflow/workkit/repos.js (`workkit repos`): the opted-in repos on this
// machine's roster, one absolute path per line in roster order. Each case starts
// the command through workflow/workkit.js under a scratch home holding the roster;
// it fires no hook and writes nothing, and a roster that cannot be read is one
// stderr line and exit 1.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run, WORKKIT_DIR,
} = require('../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, nodeHomeEnv,
} = require('../lib/platform');
const { mkOriginRepo } = require('../lib/git-repo');

const KIT = path.join(__dirname, '..', '..');
const CLI = path.join(KIT, 'workflow', 'workkit.js');
const HOOK_MARKS = 'hook-marks.txt';

/** A scratch machine: its home, its roster file's path, and the env the command runs under. */
const mkWorld = () => {
  const dir = fs.realpathSync.native(mkTmp('repos-'));
  const machine = path.join(dir, 'home', '.workkit');
  fs.mkdirSync(machine, { recursive: true });
  const env = nodeHomeEnv(path.join(dir, 'home'), { PATH: joinPath(NODE_DIR, SYSTEM_PATH), WORKKIT_USER_DIR: machine });
  return { dir, env, roster: path.join(machine, '.repos.json') };
};

/** A folder in the world whose own settings turn workkit on, `settings` laid over `{ enabled: true }`. */
const optedIn = (w, name, settings = {}) => {
  const dir = path.join(w.dir, name);
  fs.mkdirSync(path.join(dir, WORKKIT_DIR), { recursive: true });
  fs.writeFileSync(path.join(dir, WORKKIT_DIR, 'settings.json'), `${JSON.stringify({ enabled: true, ...settings })}\n`);
  return dir;
};

/** The roster: `repos` maps a root to its state, a string is written as it is. */
const writeRoster = (w, repos) => fs.writeFileSync(w.roster, typeof repos === 'string' ? repos : `${JSON.stringify({ repos })}\n`);

/** `workkit repos` from `cwd`. */
const repos = (w, cwd) => {
  const res = run(process.execPath, [CLI, 'repos'], { cwd, env: w.env, input: '' });
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

/** Every path under `dir`, `.git` left out, with each file's text. */
const treeOf = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).map(String)
  .filter((p) => !p.split(path.sep).includes('.git'))
  .map((p) => [p, fs.statSync(path.join(dir, p)).isFile() ? fs.readFileSync(path.join(dir, p), 'utf8') : null]));

describe('workkit repos', () => {
  test('each opted-in roster path on its own line in roster order, a declined one left out; no hook fires and nothing is written, exit 0', () => {
    const w = mkWorld();
    const { EVENTS } = require(path.join(KIT, 'workflow', 'lib', 'hooks.js'));
    const hooks = Object.fromEntries([...EVENTS, 'beforeRepos', 'afterRepos'].map((event) => [event, [{ command: `echo ${event} >> ${HOOK_MARKS}` }]]));
    const here = mkOriginRepo(optedIn(w, 'here', { hooks }), 'https://github.com/acme/here.git');
    const [alpha, gamma, beta] = ['alpha', 'gamma', 'beta'].map((name) => optedIn(w, name));
    writeRoster(w, { [alpha]: 'enabled', [gamma]: 'declined', [beta]: 'enabled' });
    const roster = fs.readFileSync(w.roster, 'utf8');
    const before = treeOf(here);
    const { code, out, err } = repos(w, here);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, `${alpha}\n${beta}\n`, 'the two opted-in paths, in roster order');
    assert.strictEqual(fs.existsSync(path.join(here, HOOK_MARKS)), false, `no hook fired, got: ${err}`);
    assert.deepStrictEqual(treeOf(here), before, 'the repo it ran in is as it was');
    assert.strictEqual(fs.readFileSync(w.roster, 'utf8'), roster, 'the roster is as it was');
  });

  test('a roster with no repo: nothing printed, exit 0', () => {
    const w = mkWorld();
    writeRoster(w, {});
    const { code, out, err } = repos(w, w.dir);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, '', 'no path');
  });

  test('a roster that cannot be read: one line on stderr, nothing on stdout, exit 1', () => {
    const w = mkWorld();
    writeRoster(w, `{"repos": {"${optedIn(w, 'alpha').replace(/\\/g, '\\\\')}": "enabled"`);
    const { code, out, err } = repos(w, w.dir);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'no path');
    assert.strictEqual(err.split('\n').filter(Boolean).length, 1, `one line, got: ${err}`);
  });
});
