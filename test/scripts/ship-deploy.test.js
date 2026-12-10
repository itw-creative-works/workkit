// Tests for workflow/ship/deploy.js (`workkit ship deploy`): a real `npm run`
// of the fixture repo's deploy (or release) script from the repo root, between the
// repo's beforeDeploy and afterDeploy hooks. Each script runs mark.js, which appends its name to
// the order file the hooks append to, so what ran and in which order is read back.

const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../lib/harness');
const {
  enabledWith, mkShipRepo, runShip, lines, versionSeen,
} = require('../lib/ship-world');

// Appends its first argument to the order file, prints that it did, exits its second.
const MARK = [
  "const fs = require('fs');",
  'fs.appendFileSync(process.env.SHIP_ORDER, `${process.argv[2]}\\n`);',
  'console.log(`marked ${process.argv[2]}`);',
  'process.exit(Number(process.argv[3] || 0));',
].join('\n');

/**
 * A repo whose package.json declares `scripts` (name to mark.js arguments) and
 * `version` when given, and whose committed settings declare the hooks `hooksOf(g)`
 * (an event to its commands), one afterDeploy hook noting `hook` by default.
 */
const mkDeployRepo = (scripts, hooksOf = (g) => ({ afterDeploy: [g.note('hook')] }), version = undefined) => {
  const pkg = {
    name: 'fixture', version, private: true, scripts: Object.fromEntries(Object.entries(scripts).map(([name, args]) => [name, `node mark.js ${args}`])),
  };
  const g = mkShipRepo({ 'package.json': `${JSON.stringify(pkg)}\n`, 'mark.js': `${MARK}\n` });
  g.write('.workkit/settings.json', enabledWith(hooksOf(g)));
  g.git('add', '-A');
  g.git('commit', '-q', '-m', 'hooks');
  g.env.SHIP_ORDER = g.orderPath;
  return g;
};

describe('ship deploy: which script', () => {
  test('scripts.deploy wins over scripts.release: deploy runs, its output passed through, then the hooks; exit 0', () => {
    const g = mkDeployRepo({ deploy: 'deploy', release: 'release' });
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.ok(lines(out).includes('marked deploy'), `the script's stdout reaches stdout, got: ${out}`);
    assert.strictEqual(g.order(), 'deploy\nhook\n', 'the deploy script alone, then the afterDeploy hook');
  });

  test('from a subfolder: the root package.json\'s deploy runs at the root, then the hooks; exit 0', () => {
    const g = mkDeployRepo({ deploy: 'deploy' });
    const { code, out, err } = runShip(g, 'deploy', [], { cwd: g.sub });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), 'deploy\nhook\n', 'the root\'s deploy script, then the afterDeploy hook');
  });

  test('only scripts.release: release runs, then the hooks; exit 0', () => {
    const g = mkDeployRepo({ release: 'release' });
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), 'release\nhook\n', 'the release script, then the afterDeploy hook');
  });

  test('neither script: its line, exit 0, no hook', () => {
    const g = mkDeployRepo({ test: 'test' });
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.ok(lines(err).includes('ship-deploy: no deploy or release script'), `the no-script line, got: ${err}`);
    assert.strictEqual(g.order(), null, 'no script and no hook ran');
  });
});

describe('ship deploy: failures', () => {
  test('the script failing: its exit line, exit 1, no hook', () => {
    const g = mkDeployRepo({ deploy: 'deploy 3' });
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.ok(lines(err).includes('ship-deploy: npm run deploy exited 3'), `the failure line, got: ${err}`);
    assert.strictEqual(g.order(), 'deploy\n', 'the script ran, no hook after it');
  });

  test('the deploy passing and an afterDeploy hook failing: its line, exit 1, the later hooks never run', () => {
    const g = mkDeployRepo({ deploy: 'deploy' }, (w) => ({ afterDeploy: ['exit 4', w.note('later')] }));
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.ok(lines(err).includes('ship-deploy: the deploy ran; an afterDeploy hook failed'), `the deployed-but line, got: ${err}`);
    assert.strictEqual(g.order(), 'deploy\n', 'the deploy ran, the hook after the failure did not');
  });
});

describe('ship deploy: the beforeDeploy hooks, and the version the hooks see', () => {
  test('a beforeDeploy hook exiting 1: the script never runs, its line, exit 1', () => {
    const g = mkDeployRepo({ deploy: 'deploy' }, (w) => ({ beforeDeploy: ['exit 1'], afterDeploy: [w.note('after')] }));
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).pop(), 'ship-deploy: a beforeDeploy hook failed, so nothing was deployed', `the line, got: ${err}`);
    assert.strictEqual(g.order(), null, 'neither the script nor an afterDeploy hook ran');
  });

  test('neither script: no beforeDeploy hook runs', () => {
    const g = mkDeployRepo({ test: 'test' }, (w) => ({ beforeDeploy: [w.note('before')] }));
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), null, 'no hook ran');
  });

  test('a repo at 2.0.0: the beforeDeploy hook runs before the script and the afterDeploy hook after it, each seeing WORKKIT_VERSION=2.0.0', () => {
    const seen = (w, when) => w.note(`"${when} $WORKKIT_VERSION"`);
    const g = mkDeployRepo({ deploy: 'deploy' }, (w) => ({ beforeDeploy: [seen(w, 'before')], afterDeploy: [seen(w, 'after')] }), '2.0.0');
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), 'before 2.0.0\ndeploy\nafter 2.0.0\n', 'before, the script, after, each with the version');
  });

  test('a repo at "next" over a 1.0.0 release commit: the beforeDeploy hook runs with no version, tag or previous tag, no stack trace; exit 0', () => {
    const g = mkDeployRepo({ deploy: 'deploy' }, (w) => ({ beforeDeploy: [versionSeen(w)] }), 'next');
    g.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.0.0');
    const { code, out, err } = runShip(g, 'deploy');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), '<unset> <unset> <unset>\ndeploy\n', 'the hook saw none of the three, then the script ran');
    assert.doesNotMatch(err, /\n\s+at /, `no stack trace, got: ${err}`);
  });
});
