// Tests for standards.js installing the kit's git hooks, in the heal and alone
// (`--git-hooks`): core.hooksPath set to the engine link's githooks (the kit's
// own folder where the link is missing), a repo's own hooks folder saved to
// workkit.hooksPath for ours to chain to, and `workkit doctor` reporting which.
// The shared prologue is ./helpers.js; doctor's world is ../workkit-cli/helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../../lib/harness');
const {
  WORKFLOW_DIR, makeRepo, makeGhStub, ghCalls, runScript, linkedClaudeHome,
} = require('./helpers');
const { gitPath, joinPath, NODE_DIR } = require('../../lib/platform');
const { relSlashed } = require('../../../workflow/lib/platform');
const { mkWorld, runCli, withNpm } = require('../workkit-cli/helpers');

const HOOKS = path.join(__dirname, '..', '..', '..', 'workflow', 'githooks');

// `workkit doctor` from `cwd` in `world`, this suite's node on its PATH after the
// world's stubs, so a global gh or claude beside it never answers: what it said.
const doctor = (world, cwd) => runCli(world, ['doctor'], {
  cwd, env: { ...withNpm(world).env, PATH: joinPath(world.env.PATH, NODE_DIR) },
}).said;

/** One local git config value of `repo`, or null when unset. */
const configOf = (repo, key) => {
  const res = spawnSync('git', ['config', '--local', '--get', key], { cwd: repo, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
};

const isOurs = (value) => value !== null && fs.existsSync(value) && fs.realpathSync(value) === fs.realpathSync(HOOKS);

// The heal over `repo`, its exit asserted: a heal that cannot install says so in its code.
// `claudeHome` is the machine's ~/.claude, a missing one by default.
const heal = (repo, claudeHome) => {
  const stub = makeGhStub();
  const res = runScript(repo, { pathPrefix: stub.binDir, claudeHome });
  assert.strictEqual(res.code, 0, `the heal runs clean, got ${res.code}: ${res.output}`);
  return res.output;
};

// The kit's own hooks folder, and the engine link's spelling of it, in git's spelling.
const KIT_HOOKS = gitPath(fs.realpathSync(HOOKS));
const viaLink = ({ link }) => gitPath(path.join(link, 'githooks'));

describe('standards.js: the git hooks', () => {
  test('a repo with no core.hooksPath on a machine with no engine link gets the kit\'s own folder, and nothing saved', () => {
    const repo = makeRepo();
    heal(repo);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), KIT_HOOKS, 'core.hooksPath is the kit\'s workflow/githooks');
    assert.strictEqual(configOf(repo, 'workkit.hooksPath'), null, 'there was no folder of its own to save');
  });

  test('with ~/.claude/workkit linked at the kit, the heal names the link\'s githooks, so a plugin update keeps it', () => {
    const home = linkedClaudeHome();
    const repo = makeRepo();
    const said = heal(repo, home.claude);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), viaLink(home), 'core.hooksPath is the engine link\'s spelling');
    assert.ok(said.includes(`git hooks: set core.hooksPath → ${viaLink(home)}`), `the line names the link's path, got: ${said}`);
  });

  test('a repo on the kit\'s real folder is repointed to the link\'s spelling with nothing saved; a second run changes nothing', () => {
    const home = linkedClaudeHome();
    const repo = makeRepo();
    spawnSync('git', ['config', '--local', 'core.hooksPath', KIT_HOOKS], { cwd: repo });
    const first = heal(repo, home.claude);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), viaLink(home), 'repointed to the engine link\'s spelling');
    assert.strictEqual(configOf(repo, 'workkit.hooksPath'), null, 'the same kit under another spelling is never saved as the repo\'s own');
    assert.ok(first.includes(`git hooks: repointed core.hooksPath → ${viaLink(home)}`), `the line's verb is repointed, got: ${first}`);
    const second = heal(repo, home.claude);
    assert.ok(second.includes(`git hooks: installed (${viaLink(home)})`), `the second run reads installed, got: ${second}`);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), viaLink(home), 'the second run leaves the path as the first left it');
    assert.strictEqual(configOf(repo, 'workkit.hooksPath'), null, 'and still saves nothing');
  });

  test('a repo on .husky/_ keeps it in workkit.hooksPath and gets ours; a second run changes nothing', () => {
    const repo = makeRepo();
    spawnSync('git', ['config', '--local', 'core.hooksPath', '.husky/_'], { cwd: repo });
    heal(repo);
    assert.strictEqual(configOf(repo, 'workkit.hooksPath'), '.husky/_', 'the repo\'s own folder is saved for ours to chain to');
    assert.ok(isOurs(configOf(repo, 'core.hooksPath')), `core.hooksPath is the kit's githooks, got: ${configOf(repo, 'core.hooksPath')}`);
    const first = [configOf(repo, 'core.hooksPath'), configOf(repo, 'workkit.hooksPath')];
    heal(repo);
    assert.deepStrictEqual([configOf(repo, 'core.hooksPath'), configOf(repo, 'workkit.hooksPath')], first, 'the second run leaves both keys as the first left them, ours never saved over theirs');
  });

  test('a core.hooksPath naming a kit folder that no longer exists is repointed to ours, nothing saved', () => {
    const gone = gitPath(path.join(mkTmp('wf-std-'), 'gone-kit', 'workflow', 'githooks'));
    const unlinked = gitPath(path.join(mkTmp('wf-std-'), '.claude', 'workkit', 'githooks'));
    for (const [what, value] of [['a removed kit folder', gone], ['the link spelling with no link', unlinked]]) {
      const repo = makeRepo();
      spawnSync('git', ['config', '--local', 'core.hooksPath', value], { cwd: repo });
      const said = heal(repo);
      assert.strictEqual(configOf(repo, 'core.hooksPath'), KIT_HOOKS, `${what}: core.hooksPath is ours`);
      assert.strictEqual(configOf(repo, 'workkit.hooksPath'), null, `${what}: a kit's folder is never saved as the repo's own`);
      assert.ok(said.includes(`git hooks: repointed core.hooksPath → ${KIT_HOOKS}`), `${what}: the line's verb is repointed, got: ${said}`);
    }
  });
});

describe('standards.js --git-hooks <repo>: the git hooks step alone', () => {
  // The mode over `repo` in a caller's voice (no WORKKIT_LOG_STDERR) with a recording gh
  // on PATH: its code, its streams, and what gh was asked.
  const gitHooks = (repo) => {
    const stub = makeGhStub();
    const res = runScript(repo, { args: ['--git-hooks'], pathPrefix: stub.binDir, env: { WORKKIT_LOG_STDERR: '' } });
    return { ...res, calls: ghCalls(stub) };
  };

  test('hooks not set: exit 0, ours set, the one set line on stdout with no indent, and no other step ran', () => {
    const repo = makeRepo();
    const res = gitHooks(repo);
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.output}`);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), KIT_HOOKS, 'core.hooksPath is the kit\'s workflow/githooks');
    assert.strictEqual(res.stdout, `✓ git hooks: set core.hooksPath → ${KIT_HOOKS}\n`, `the set line alone, on stdout, got: ${res.output}`);
    assert.strictEqual(res.stderr, '', 'nothing on stderr');
    assert.strictEqual(res.calls.length, 0, `the labels and claims steps never ran, gh calls: ${JSON.stringify(res.calls)}`);
    assert.strictEqual(fs.existsSync(path.join(repo, '.gitignore')), false, 'the ignore lines step never ran');
  });

  test('a repo on .husky/_: its folder saved to workkit.hooksPath and named on the line, ours set', () => {
    const repo = makeRepo();
    spawnSync('git', ['config', '--local', 'core.hooksPath', '.husky/_'], { cwd: repo });
    const res = gitHooks(repo);
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.output}`);
    assert.strictEqual(configOf(repo, 'workkit.hooksPath'), '.husky/_', 'the repo\'s own folder is saved for ours to chain to');
    assert.strictEqual(configOf(repo, 'core.hooksPath'), KIT_HOOKS, 'core.hooksPath is ours');
    assert.strictEqual(res.stdout, `✓ git hooks: set core.hooksPath → ${KIT_HOOKS}; the repo's own hooks in .husky/_ run after ours\n`, `the line names the saved folder, got: ${res.output}`);
    assert.strictEqual(res.stderr, '', 'nothing on stderr');
  });

  test('a kit-like folder (a removed kit\'s githooks) is repointed to ours, nothing saved', () => {
    const repo = makeRepo();
    const gone = gitPath(path.join(mkTmp('wf-std-'), 'gone-kit', 'workflow', 'githooks'));
    spawnSync('git', ['config', '--local', 'core.hooksPath', gone], { cwd: repo });
    const res = gitHooks(repo);
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.output}`);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), KIT_HOOKS, 'core.hooksPath is ours');
    assert.strictEqual(configOf(repo, 'workkit.hooksPath'), null, 'a kit\'s folder is never saved as the repo\'s own');
    assert.strictEqual(res.stdout, `✓ git hooks: repointed core.hooksPath → ${KIT_HOOKS}\n`, `the line's verb is repointed, got: ${res.output}`);
    assert.strictEqual(res.stderr, '', 'nothing on stderr');
  });

  test('a git config that cannot be written: the warning naming the fix, exit 1, nothing set', () => {
    const repo = makeRepo();
    // git refuses every config write while another writer's lock file stands.
    fs.writeFileSync(path.join(repo, '.git', 'config.lock'), '');
    const res = gitHooks(repo);
    const root = gitPath(fs.realpathSync(repo));
    assert.strictEqual(res.code, 1, `the flagged step exits 1, got: ${res.output}`);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), null, 'nothing was set');
    // git's own refusal line rides along on stderr above the step's.
    assert.strictEqual(res.stderr.split('\n').includes(`⚠ git hooks: could not set core.hooksPath in ${root}; run \`git -C ${root} config core.hooksPath ${KIT_HOOKS}\``), true, `the warning on stderr, flush left, naming the command that sets them, got: ${res.output}`);
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
  });
});

describe('workkit doctor: the git hooks', () => {
  test('doctor names the installed hooks in a healed repo and warns in one never healed', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const healed = makeRepo();
    spawnSync('git', ['config', '--local', 'core.hooksPath', '.husky/_'], { cwd: healed });
    heal(healed);
    const installed = doctor(world, healed);
    const shown = /git hooks: installed \(([^)\n]+)\)/.exec(installed);
    assert.notStrictEqual(shown, null, `the installed line, got: ${installed}`);
    assert.ok(isOurs(shown[1]), `naming the kit's githooks folder, got: ${shown[1]}`);

    const bare = makeRepo();
    const missing = doctor(world, bare);
    assert.match(missing, /git hooks: not installed; run `?workkit setup`?/, `the warning, got: ${missing}`);
  });

  test('doctor reads the engine link\'s spelling as installed, and a husky folder holding both hooks as not', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const home = linkedClaudeHome();
    const linked = makeRepo();
    heal(linked, home.claude);
    const installed = doctor(world, linked);
    assert.ok(installed.includes(`git hooks: installed (${viaLink(home)})`), `the installed line names the link's path, got: ${installed}`);

    const husky = makeRepo();
    for (const hook of ['pre-commit', 'commit-msg']) {
      fs.mkdirSync(path.join(husky, '.husky', '_'), { recursive: true });
      fs.writeFileSync(path.join(husky, '.husky', '_', hook), '#!/usr/bin/env node\n', { mode: 0o755 });
    }
    spawnSync('git', ['config', '--local', 'core.hooksPath', '.husky/_'], { cwd: husky });
    const theirs = doctor(world, husky);
    assert.match(theirs, /git hooks: not installed; run `?workkit setup`?/, `the repo's own folder is not ours, got: ${theirs}`);
  });

  test('a core.hooksPath written ~/.claude/workkit/githooks is read expanded: the heal finds it installed and leaves it, doctor agrees', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const claude = path.join(world.home, '.claude');
    fs.mkdirSync(claude, { recursive: true });
    fs.symlinkSync(path.resolve(WORKFLOW_DIR), path.join(claude, 'workkit'), 'junction');
    const repo = makeRepo();
    const tilde = '~/.claude/workkit/githooks';
    spawnSync('git', ['config', '--local', 'core.hooksPath', tilde], { cwd: repo });
    const res = runScript(repo, { pathPrefix: makeGhStub().binDir, claudeHome: claude, env: { HOME: world.env.HOME } });
    assert.strictEqual(res.code, 0, `the heal runs clean, got ${res.code}: ${res.output}`);
    assert.ok(res.output.includes('git hooks: installed ('), `the heal reads the tilde spelling as installed, got: ${res.output}`);
    assert.strictEqual(configOf(repo, 'core.hooksPath'), tilde, 'the heal leaves the tilde spelling as it was');
    assert.strictEqual(configOf(repo, 'workkit.hooksPath'), null, 'and saves nothing');
    const said = doctor(world, repo);
    assert.ok(said.includes('git hooks: installed ('), `doctor reads the tilde spelling as installed, got: ${said}`);
  });

  test('doctor run from a subfolder of a healed repo names the installed hooks', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const repo = makeRepo();
    heal(repo);
    const sub = path.join(repo, 'lib', 'deep');
    fs.mkdirSync(sub, { recursive: true });
    const said = doctor(world, sub);
    assert.ok(said.includes(`git hooks: installed (${KIT_HOOKS})`), `the installed line from the subfolder, got: ${said}`);

    // git reads a relative core.hooksPath from the repo's root, so doctor must too.
    const relative = relSlashed(fs.realpathSync(repo), fs.realpathSync(HOOKS));
    spawnSync('git', ['config', '--local', 'core.hooksPath', relative], { cwd: repo });
    const fromSub = doctor(world, sub);
    assert.match(fromSub, /git hooks: installed \(/, `a root-relative spelling of the kit's folder reads installed from the subfolder, got: ${fromSub}`);
  });
});
