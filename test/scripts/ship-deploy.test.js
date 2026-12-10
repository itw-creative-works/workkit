// Tests for workflow/ship/deploy.js through the ship program (`workkit ship deploy`): after
// every stage before it, a real `npm run` of the world's deploy (or release) script from the
// repo root, between the beforeDeploy and afterDeploy hooks. Each script runs mark.js, which
// appends its name to the order file the hooks append to.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  MESSAGE, mkShipWorld, runShip, orderOf, dirty, noting,
} = require('../lib/ship-world');

const MARKS = ['deploy', 'release', 'beforeDeploy', 'afterDeploy', 'later', 'afterShip'];

/** `ship deploy` in a world whose package.json `scripts` are mark.js calls (name to its arguments), the hooks `hooks`. */
const deployShip = (scripts, hooks = noting('beforeDeploy', 'afterDeploy', 'afterShip')) => {
  const w = mkShipWorld({
    scripts: Object.fromEntries(Object.entries(scripts).map(([name, args]) => [name, `node mark.js ${args}`])),
    hooks,
  });
  dirty(w);
  return { w, ...runShip(w, 'deploy', [], { input: MESSAGE }) };
};

describe('ship deploy: which script', () => {
  test('scripts.deploy wins over scripts.release: deploy runs between its hooks, its output passed through; exit 0', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy', release: 'release' });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.ok(all.includes('marked deploy'), `the script's output shows, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['beforeDeploy', 'deploy', 'afterDeploy', 'afterShip'], 'the deploy script alone, between its hooks');
  });

  test('only scripts.release: release runs between the deploy hooks; exit 0', () => {
    const { w, code, all } = deployShip({ release: 'release' });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['beforeDeploy', 'release', 'afterDeploy', 'afterShip'], 'the release script, between the hooks');
  });

  test('neither script: the deploy writes nothing and fires neither hook; exit 0', () => {
    const { w, code, all } = deployShip({});
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['afterShip'], 'no script and no deploy hook ran');
  });
});

describe('ship deploy: failures', () => {
  test('the script failing: exit 1, no afterDeploy and no afterShip', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy 3' });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['beforeDeploy', 'deploy'], 'the script ran, no hook after it');
  });

  test('a beforeDeploy hook exiting 1: the script never runs, its line, exit 1', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy' }, (g) => ({ beforeDeploy: ['exit 1'], afterDeploy: [g.note('afterDeploy')] }));
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: a beforeDeploy hook failed; nothing was \S/m, 'the before-hook line');
    assert.deepStrictEqual(orderOf(w, ...MARKS), [], 'neither the script nor an afterDeploy hook ran');
  });

  test('the deploy passing and an afterDeploy hook failing: the deploy stands, its line, exit 1, the later hooks never run', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy' }, (g) => ({ afterDeploy: ['exit 4', g.note('later')], afterShip: [g.note('afterShip')] }));
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: .+ stands; an afterDeploy hook failed$/m, 'the after-hook line');
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['deploy'], 'the deploy ran; the hook after the failure and afterShip did not');
  });
});
