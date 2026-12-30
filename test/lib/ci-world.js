// A GitHub runner as the kit's CI scripts see one: a scratch repo, a home and a folder to start from, a script of
// .github/scripts/ run for real there under this Node, and a file GitHub hands it to append to.
// Consumers: test/scripts/ci-scripts.test.js and test/lib/ci-leg.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { mkTmp, WORKKIT_DIR, SPAWN_TIMEOUT } = require('./harness');
const {
  NODE_DIR, joinPath, homeEnv, basePathWithout, spawnSync,
} = require('./platform');

const SCRIPTS = path.join(__dirname, '..', '..', '.github', 'scripts');
const SETTINGS = `${WORKKIT_DIR}/settings.json`;

// A GitHub Actions runner as it tells itself.
const RUNNER = { CI: 'true', GITHUB_ACTIONS: 'true' };

/** A scratch world: a repo folder, a home, a folder to start from, a bin for stubs. */
const mkWorld = (files = {}) => {
  const dir = mkTmp('ci-scripts-');
  const w = {
    dir,
    repo: path.join(dir, 'repo'),
    home: path.join(dir, 'home'),
    away: path.join(dir, 'away'),
    bin: path.join(dir, 'bin'),
  };
  for (const d of [w.repo, w.home, w.away, w.bin]) fs.mkdirSync(d, { recursive: true });
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(w.repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(w.repo, rel), body);
  }
  w.read = (rel) => {
    const file = path.join(w.repo, rel);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  return w;
};

// A Linux runner carries xvfb-run in /usr/bin, so every case starts from a PATH
// without it, built once, and the xvfb cases put their stub first.
let mirror = null;
const basePath = () => {
  if (!mirror) mirror = joinPath(basePathWithout(mkTmp('ci-scripts-'), 'xvfb-run'), NODE_DIR);
  return mirror;
};

/** `node .github/scripts/<name> <args>` (default the repo) from `cwd` (default a folder outside the repo); `all` is stdout then stderr. */
const run = (w, name, {
  PATH = basePath(), env = {}, args = [w.repo], cwd = w.away,
} = {}) => {
  const res = spawnSync(process.execPath, [path.join(SCRIPTS, name), ...args], {
    cwd,
    env: homeEnv(w.home, { ...env, PATH, NPM_CONFIG_UPDATE_NOTIFIER: 'false' }),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `${name} finished (no timeout): ${res.error || ''}`);
  const out = res.stdout || '';
  const err = res.stderr || '';
  return { code: res.status, out, err, all: out + err };
};

/** A scratch file holding `seed`, as the runner's GITHUB_ENV or GITHUB_OUTPUT file; `read()` is its text and `appended()` what came after the seed. */
const runnerFile = (w, name, seed = 'seed=1\n') => {
  const file = path.join(w.dir, name);
  fs.writeFileSync(file, seed);
  const read = () => fs.readFileSync(file, 'utf8');
  return { file, seed, read, appended: () => read().slice(seed.length) };
};

module.exports = {
  SCRIPTS, SETTINGS, RUNNER, mkWorld, basePath, run, runnerFile,
};
