// The shared prologue of the workflow:standards logic suites beside this one:
// standardsContext(state, healResult, updateResult) in hooks/mods/standards.js
// fed the engine's real output. The engine's own suites are
// test/scripts/workflow-standards/; the session-start wiring (the daily
// marker, the gate, the pester's every-session rule) is test/mods/session-start.test.ts.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const { WORKKIT_DIR: W, mkTmp, run } = require('../../lib/harness');
const {
  SYSTEM_PATH, NODE_DIR, nodeHomeEnv, basePathWithout, mirrorDirOf, joinPath,
} = require('../../lib/platform');
const { mods, textOf, runResult, standardsState } = require('../../lib/mods-inputs');
const { OPT_IN_SHAPES } = require('../../lib/git-repo');

const WORKFLOW_DIR = path.join(__dirname, '..', '..', '..', 'workflow');

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

// An opted-in repo with an origin, the state a daily heal acts on.
const makeRepo = () => {
  const dir = mkTmp('wf-hook-');
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('git', ['remote', 'add', 'origin', 'https://example.invalid/alice/repo.git'], { cwd: dir });
  // As a clone has it, so the default branch reads without GitHub.
  spawnSync('git', ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], { cwd: dir });
  fs.mkdirSync(path.join(dir, W), { recursive: true });
  fs.writeFileSync(path.join(dir, W, 'settings.json'), OPT_IN_SHAPES.current);
  return dir;
};

// The machine without `gh`, so the heal never touches the network. Built
// once, removed with the suite.
let noGhPath = null;
const pathWithoutGh = () => {
  if (!noGhPath) noGhPath = basePathWithout(mkTmp('wf-hook-'), 'gh');
  return noGhPath;
};
const dropPathWithoutGh = () => {
  if (noGhPath) cleanup(path.dirname(mirrorDirOf(noGhPath)));
  noGhPath = null;
};

/** The engine's heal of `repo` under WORKKIT_QUIET=1, as the process.run result the module receives. */
const heal = (repo) => {
  const home = mkTmp('wf-hook-');
  const res = run(process.execPath, [path.join(WORKFLOW_DIR, 'standards.js'), repo], {
    cwd: repo,
    env: nodeHomeEnv(home, {
      PATH: joinPath(pathWithoutGh(), NODE_DIR),
      WORKKIT_QUIET: '1',
      WORKKIT_USER_DIR: path.join(home, '.workkit'),
      WORKKIT_CLAUDE_HOME: path.join(home, 'claude-home'),
    }),
  });
  cleanup(home);
  return runResult({ exitCode: res.status, stdout: res.stdout || '', stderr: res.stderr || '' });
};

/** What the hook says for this state and these two runs. */
const say = (state, healResult = runResult(), updateResult = runResult()) => textOf(
  mods('standards').standardsContext(standardsState(state), healResult, updateResult),
);

module.exports = {
  WORKFLOW_DIR, BASE_PATH: joinPath(SYSTEM_PATH, NODE_DIR), cleanup, makeRepo, heal, say, dropPathWithoutGh,
};
