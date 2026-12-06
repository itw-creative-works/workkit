// Tests for `workkit setup --cloud`: the links a cloud session can take, and
// the identity step it has no use for. Each run is a scratch kit on a scratch
// machine, node real, npm and gh argv recorders on PATH.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../../lib/harness');
const { stubToolJs } = require('../../lib/platform');
const { IDENTITY_NA } = require('../../lib/identity');
const {
  cleanup, recordCall, mkWorld, runCli, signInEnv, mkSetupKit,
} = require('./helpers');

/**
 * Run `workkit setup --cloud` the way a cloud session does: CLAUDE_CODE_REMOTE
 * true, stdin closed. The machine's ~/.local/bin exists unless `localBin` is
 * false. `fn` reads the result; the world and the kit are removed after it.
 */
const cloudSetup = ({ localBin = true } = {}, fn) => {
  const world = mkWorld({ pluginInstalled: true });
  // npm answers an unset key as null, the way the real one does.
  stubToolJs(world.bin, 'npm', [
    recordCall(path.join(world.root, 'npm-argv.log')),
    "if (process.argv[2] === 'config' && process.argv[3] === 'get') process.stdout.write('null\\n');",
  ].join('\n'));
  if (localBin) fs.mkdirSync(world.localBin, { recursive: true });
  const { kit, script } = mkSetupKit();
  try {
    const res = runCli(world, ['setup', '--cloud'], { script, env: signInEnv(world, { extra: { CLAUDE_CODE_REMOTE: 'true' } }) });
    fn({ world, kit, ...res });
  } finally {
    cleanup(world.root); cleanup(kit);
  }
};

describe('workkit setup --cloud', () => {
  test('the identity step is one not-applicable line and no warning, exit 0', () => {
    cloudSetup({}, ({ code, out, said }) => {
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.ok(out.includes(IDENTITY_NA), `the not-applicable line prints, got: ${said}`);
      assert.ok(!said.includes('not signed in'), `and no sign-in warning, got: ${said}`);
    });
  });

  test('case 3: a machine with no ~/.local/bin gets the folder, the workkit command link and the gh shim link', () => {
    cloudSetup({ localBin: false }, ({ world, kit, said }) => {
      assert.ok(fs.existsSync(world.localBin), `~/.local/bin is made, got: ${said}`);
      const target = (name) => {
        const link = path.join(world.localBin, name);
        assert.ok(fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink(), `${name} is a link in ~/.local/bin, got: ${said}`);
        return fs.realpathSync(link);
      };
      assert.strictEqual(target('workkit'), fs.realpathSync(path.join(kit, 'workflow', 'workkit.js')), 'the workkit command resolves to the kit\'s');
      assert.strictEqual(target('gh'), fs.realpathSync(path.join(kit, 'workflow', 'identity', 'gh')), 'the gh shim resolves to the kit\'s');
    });
  });
});
