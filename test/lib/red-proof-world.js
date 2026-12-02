// The red-proof world: a scratch repo with a home and a TMPDIR of its own, the
// command `workkit proof red` run in it, and the checks that its place is gone
// or put back. Consumers: the red-proof suite and the red-proof --head suite.

const fs = require('fs');
const path = require('path');
const { expect, SPAWN_DEADLINE } = require('./harness');
const { spawnSync } = require('./platform');
const { mkRepo } = require('./git-repo');
const { homeOf, runFolders } = require('./workflow-home');

const SCRIPT = path.join(__dirname, '..', '..', 'workflow', 'proof', 'red.js');

// Every world is a node's (`forNode`): its runs read the home natively and its
// tmp/ as their temp folder under every name, so the TMPDIR checks read the
// folder a run wrote to on every platform.
const FOR_NODE = { forNode: true };

const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

const TEST_OF = (value) => [
  "const x = require('../src/x');",
  `if (x !== ${value}) throw new Error('x is ' + x);`,
  '',
].join('\n');

// TEST_OF with a first line printing the folder the command ran in, for the --live cases.
const LIVE_TEST_OF = (value) => `console.log('cwd', require('fs').realpathSync(process.cwd()));\n${TEST_OF(value)}`;

/**
 * A scratch world: a repo holding `src/x.js` (exports 1), `src/y.js` (exports
 * 10), `src/w.js` (exports 100), `src/helper.js`, a `.gitignore` for
 * node_modules and `tests/x.test.js` asserting 1, all committed; a home and a
 * TMPDIR of its own beside it.
 */
const mkWorld = () => mkRepo('red-proof-', {
  'src/x.js': 'module.exports = 1;\n',
  'src/y.js': 'module.exports = 10;\n',
  'src/w.js': 'module.exports = 100;\n',
  'src/helper.js': 'module.exports = 0;\n',
  '.gitignore': 'node_modules/\n',
  'tests/x.test.js': TEST_OF(1),
}, undefined, FOR_NODE);

// The command under the node running this suite, as `workkit proof red` starts it under one at the floor.
const runScript = (w, args, cwd = w.repo, env = w.env) => {
  const res = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd, env, encoding: 'utf8', timeout: SPAWN_DEADLINE,
  });
  expect(res.status !== null, `the script finished (no timeout): ${res.error || ''}`).toBeTruthy();
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

const lines = (out) => out.split('\n').filter(Boolean);

/** The value after `<tag> ` on the stdout line that starts with it. */
const field = (out, tag) => (lines(out).find((l) => l.startsWith(`${tag} `)) || '').slice(tag.length + 1);

/** The worktree is gone: one `git worktree list` line, no run folder left, nothing in TMPDIR. */
const assertNoWorktree = (w) => {
  expect(lines(w.git('worktree', 'list')).length, 'git worktree list is back to one entry').toBe(1);
  expect(runFolders(homeOf(w)).join(', '), 'no run folder left under proof/').toBe('');
  const left = fs.readdirSync(w.tmp);
  expect(left.length, `nothing left in TMPDIR: ${left}`).toBe(0);
};

// The live state a --live run must hand back: the named file's bytes, the
// working status and the worktree list.
const liveState = (w, rel) => ({
  bytes: fs.readFileSync(path.join(w.repo, rel)),
  status: w.git('status', '--short'),
  worktrees: w.git('worktree', 'list'),
});

const assertRestored = (w, rel, before) => {
  expect(fs.existsSync(path.join(w.repo, rel)), `${rel} is back in the live tree`).toBeTruthy();
  expect(fs.readFileSync(path.join(w.repo, rel)).equals(before.bytes), `${rel} is back byte for byte`).toBeTruthy();
  expect(w.git('status', '--short'), 'git status --short is unchanged').toBe(before.status);
  expect(w.git('worktree', 'list'), 'git worktree list is unchanged').toBe(before.worktrees);
};

module.exports = {
  SCRIPT, FOR_NODE, mkWorld, runScript, TEST_OF, LIVE_TEST_OF, lines, field, cleanup, assertNoWorktree, liveState, assertRestored,
};
