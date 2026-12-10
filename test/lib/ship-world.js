// The ship commands' world: a committed repo whose `.workkit/settings.json`
// turns workkit on and declares hooks, and `node workflow/ship/<name>.js` run
// under a scratch home with only node and the system tools on PATH. Consumers:
// test/scripts/ship-cut, ship-deploy, ship-commit, ship-push, ship-close, ship-end and
// githooks, ship-commit, ship-push, ship-close and ship-end its `OPT_OUTS` too;
// ship-commit, ship-push and ship-end its `versionSeen` and `withOuterVersion`, ship-deploy its
// `versionSeen`; ship-hooks,
// publish-plan, release and ci-scripts its `enabledWith`, ship-hooks its `lines`.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { SPAWN_DEADLINE } = require('./harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, shellPath, spawnSync,
} = require('./platform');
const { mkRepo } = require('./git-repo');

const SHIP = path.join(__dirname, '..', '..', 'workflow', 'ship');

/** The settings text turning workkit on, `hooks` mapping an event to its commands. */
const enabledWith = (hooks = {}) => `${JSON.stringify({
  enabled: true,
  hooks: Object.fromEntries(Object.entries(hooks).map(([event, commands]) => [event, commands.map((command) => ({ command }))])),
})}\n`;

/**
 * A committed repo holding `files` (settings included, when given) and an
 * empty-but-tracked `sub/` folder. `orderPath` is a file outside the repo every
 * actor appends its name to; `note(name)` is the bash that appends it, and
 * `order()` reads the file back, null when nothing wrote it.
 */
const mkShipRepo = (files) => {
  const g = mkRepo('ship-world-', { 'sub/.keep': '', ...files });
  const orderFile = path.join(g.dir, 'order.txt');
  return {
    ...g,
    sub: path.join(g.repo, 'sub'),
    orderPath: orderFile,
    note: (name) => `echo ${name} >> "${shellPath(orderFile)}"`,
    order: () => (fs.existsSync(orderFile) ? fs.readFileSync(orderFile, 'utf8') : null),
  };
};

/**
 * `node workflow/ship/<name>.js <args>` from `cwd` under the repo's scratch
 * home, PATH being `binDirs`, node (npm beside it) and the system tools, `input` on its stdin.
 */
const runShip = (g, name, args = [], { cwd = g.repo, binDirs = [], input = '' } = {}) => {
  const res = spawnSync(process.execPath, [path.join(SHIP, `${name}.js`), ...args], {
    cwd,
    env: {
      ...g.env,
      PATH: joinPath(...binDirs, NODE_DIR, SYSTEM_PATH),
      NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    },
    input,
    encoding: 'utf8',
    timeout: SPAWN_DEADLINE,
  });
  assert.notStrictEqual(res.status, null, `ship ${name} finished (no timeout, no signal): ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

const lines = (text) => text.split('\n').filter(Boolean);

/** A hook noting the three version variables to the world's order file, `<unset>` for each unset. */
const versionSeen = (g) => g.note('"${WORKKIT_VERSION-<unset>} ${WORKKIT_TAG-<unset>} ${WORKKIT_PREVIOUS_TAG-<unset>}"');

/** The same world run with an outer value for each version variable, which no hook should see. */
const withOuterVersion = (g) => ({
  ...g, env: { ...g.env, WORKKIT_VERSION: '9.9.9', WORKKIT_TAG: 'v9.9.9', WORKKIT_PREVIOUS_TAG: 'v9.9.8' },
});

// The two repos that have not opted in, each a step committing it onto a ship
// world: no `.workkit/settings.json`, and one saying `"enabled": false`.
const OPT_OUTS = [
  ['no .workkit/settings.json', (g) => g.git('rm', '-q', '.workkit/settings.json')],
  ['"enabled": false', (g) => {
    g.write('.workkit/settings.json', '{\n  "enabled": false\n}\n');
    g.git('add', '.workkit/settings.json');
  }],
].map(([name, step]) => [name, (g) => {
  step(g);
  g.git('commit', '-q', '-m', 'chore: opt out');
}]);

module.exports = {
  enabledWith, mkShipRepo, runShip, lines, OPT_OUTS, versionSeen, withOuterVersion,
};
