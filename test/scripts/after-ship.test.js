// Tests for scripts/after-ship.js, the kit repo's own afterShip hook: on a versioned ship it
// reads the diff from the previous tag to HEAD and runs `workkit setup` when the machine's
// install changed, else `workkit publish` when the dashboard did; with no version it does
// nothing. It runs as the hook runner starts it, from a scratch repo's root with the context
// variables set, a recording `workkit` first on PATH, so no real setup or publish ever runs.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_DEADLINE,
} = require('../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, spawnSync, stubToolJs,
} = require('../lib/platform');
const { recordArgvJs, readArgv } = require('../lib/argv-log');
const { mkRepo } = require('../lib/git-repo');

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'after-ship.js');

// The kit's own entry files the script reads, each with no require, and one file in each watched folder.
const KIT_FILES = {
  'workflow/workkit.js': '\n',
  'workkit.cmd': '\n',
  'workflow/home.js': '\n',
  'workflow/publish.js': '\n',
  'workflow/standards.js': '\n',
  'hooks/guard.js': '\n',
  'tower/app/index.html': '<p>tower</p>\n',
  'README.md': '# kit\n',
};

/**
 * A kit-shaped repo tagged v1.0.0, then one commit changing `changed` (paths from the root);
 * `workkit` a recording stand-in on its own bin folder.
 */
const mkKitRepo = (changed) => {
  const g = mkRepo('after-ship-', KIT_FILES);
  g.git('tag', 'v1.0.0');
  for (const rel of changed) g.write(rel, `${fs.readFileSync(path.join(g.repo, rel), 'utf8')}changed\n`);
  g.git('add', '-A');
  g.git('commit', '-q', '-m', 'chore(release): 1.1.0');
  const bin = mkTmp('after-ship-bin-');
  const log = path.join(bin, 'workkit.log');
  stubToolJs(bin, 'workkit', recordArgvJs(JSON.stringify(log)));
  return { ...g, bin, calls: () => readArgv(log) };
};

/** The script run as the hook runner runs it: from the repo root, `vars` the context variables. */
const afterShip = (g, vars) => {
  const res = spawnSync(process.execPath, [SCRIPT], {
    cwd: g.repo,
    env: {
      ...g.env, PATH: joinPath(g.bin, NODE_DIR, SYSTEM_PATH), WORKKIT_EVENT: 'afterShip', WORKKIT_REPO: g.repo, ...vars,
    },
    encoding: 'utf8',
    timeout: SPAWN_DEADLINE,
  });
  assert.notStrictEqual(res.status, null, `the script finished: ${res.error || ''}`);
  return { code: res.status, all: `${res.stdout || ''}${res.stderr || ''}` };
};

const VERSIONED = { WORKKIT_VERSION: '1.1.0', WORKKIT_TAG: 'v1.1.0', WORKKIT_PREVIOUS_TAG: 'v1.0.0' };

describe('after-ship: the kit\'s afterShip hook', () => {
  test('a versioned ship whose diff touched hooks/: workkit setup runs, once, and no publish', () => {
    const g = mkKitRepo(['hooks/guard.js', 'tower/app/index.html']);
    const { code, all } = afterShip(g, VERSIONED);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(g.calls(), [['setup']], 'workkit setup alone');
  });

  test('a versioned ship whose diff touched only tower/app/: workkit publish runs, once', () => {
    const g = mkKitRepo(['tower/app/index.html']);
    const { code, all } = afterShip(g, VERSIONED);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(g.calls(), [['publish']], 'workkit publish alone');
  });

  test('a ship with no version: nothing runs, exit 0', () => {
    const g = mkKitRepo(['hooks/guard.js', 'tower/app/index.html']);
    const { code, all } = afterShip(g, {});
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(g.calls(), [], 'no workkit call');
  });
});
