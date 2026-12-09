// .github/scripts/ci-kit.js, the one step of the kit's workkit-kit action: the kit's
// root, the action folder's third parent, copied to RUNNER_TEMP/workkit-kit. Each case
// runs the real script under this Node, the two variables pointed at scratch folders.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, run, mkTmp } = require('../lib/harness');

const SCRIPT = path.join(__dirname, '..', '..', '.github', 'scripts', 'ci-kit.js');

/** A scratch kit tree (its command and a CI script beside the action folder, unless `kit` is false) and a runner temp. */
const mkWorld = ({ kit = true } = {}) => {
  const dir = mkTmp('ci-kit-');
  const root = path.join(dir, 'kit');
  const action = path.join(root, '.github', 'actions', 'workkit-kit');
  const temp = path.join(dir, 'temp');
  fs.mkdirSync(action, { recursive: true });
  fs.mkdirSync(temp);
  fs.writeFileSync(path.join(action, 'action.yml'), 'name: The workkit kit\n');
  if (kit) {
    fs.mkdirSync(path.join(root, 'workflow'));
    fs.writeFileSync(path.join(root, 'workflow', 'workkit.js'), 'the kit command\n');
    fs.mkdirSync(path.join(root, '.github', 'scripts'));
    fs.writeFileSync(path.join(root, '.github', 'scripts', 'ci-env.js'), 'the env script\n');
  }
  return { root, action, temp };
};

/** ci-kit.js under this env, its two variables left out of the inherited one and set from `over`. */
const ciKit = (over) => {
  const env = { ...process.env };
  delete env.RUNNER_TEMP;
  delete env.GITHUB_ACTION_PATH;
  return run(process.execPath, [SCRIPT], { env: { ...env, ...over } });
};

describe('ci-kit.js: the kit the action came from, copied to RUNNER_TEMP/workkit-kit', () => {
  test('an action folder inside a kit tree: exit 0, the kit\'s files under RUNNER_TEMP/workkit-kit', () => {
    const w = mkWorld();
    const res = ciKit({ GITHUB_ACTION_PATH: w.action, RUNNER_TEMP: w.temp });
    assert.strictEqual(res.status, 0, `exit 0, got: ${res.output}`);
    const copy = path.join(w.temp, 'workkit-kit');
    assert.strictEqual(fs.readFileSync(path.join(copy, 'workflow', 'workkit.js'), 'utf8'), 'the kit command\n', 'the kit\'s command');
    assert.strictEqual(fs.readFileSync(path.join(copy, '.github', 'scripts', 'ci-env.js'), 'utf8'), 'the env script\n', 'a CI script');
  });

  test('an action folder whose third parent holds no workflow/workkit.js: exit 1 on its line, nothing written', () => {
    const w = mkWorld({ kit: false });
    const res = ciKit({ GITHUB_ACTION_PATH: w.action, RUNNER_TEMP: w.temp });
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.output}`);
    assert.strictEqual(res.stderr, `ci-kit: ${w.root} holds no workflow/workkit.js, so it is not the kit\n`, 'its line');
    assert.deepStrictEqual(fs.readdirSync(w.temp), [], 'the runner temp left empty');
  });

  test('no RUNNER_TEMP: exit 1 on its line, nothing written', () => {
    const w = mkWorld();
    const res = ciKit({ GITHUB_ACTION_PATH: w.action });
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.output}`);
    assert.strictEqual(res.stderr, 'ci-kit: RUNNER_TEMP names no folder\n', 'its line');
    assert.deepStrictEqual(fs.readdirSync(w.root).toSorted(), ['.github', 'workflow'], 'the kit tree holds only its own');
  });

  test('no GITHUB_ACTION_PATH: exit 1 on its line, nothing written', () => {
    const w = mkWorld();
    const res = ciKit({ RUNNER_TEMP: w.temp });
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.output}`);
    assert.strictEqual(res.stderr, 'ci-kit: GITHUB_ACTION_PATH names no folder\n', 'its line');
    assert.deepStrictEqual(fs.readdirSync(w.temp), [], 'the runner temp left empty');
  });
});
