// Tests for workflow/ship/end.js (`workkit ship end [<x.y.z>]`), the ship's last
// call: it runs the repo's afterShip hooks, the version given (none on a
// bump-skipped ship) handed to them as WORKKIT_VERSION and its tag. Each hook
// appends what it saw to the world's order file, so what ran is read back.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  enabledWith, mkShipRepo, runShip, lines, OPT_OUTS, versionSeen, withOuterVersion,
} = require('../lib/ship-world');

const USAGE = 'usage: workkit ship end [<x.y.z>]';

/** A ship world with a 1.0.0 release commit, then committed settings declaring the afterShip hooks `hooksOf(g)`. */
const mkEndRepo = (hooksOf = (g) => [versionSeen(g)]) => {
  const g = mkShipRepo();
  g.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.0.0');
  g.write('.workkit/settings.json', enabledWith({ afterShip: hooksOf(g) }));
  g.git('add', '-A');
  g.git('commit', '-q', '-m', 'chore: hooks');
  return g;
};

describe('ship end: the afterShip hooks', () => {
  test('a version given: the hook runs with it and its tag, exit 0', () => {
    const g = mkEndRepo();
    const { code, out, err } = runShip(withOuterVersion(g), 'end', ['1.2.3']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), '1.2.3 v1.2.3 v1.0.0\n', 'the version, its tag, and the release before it');
  });

  test('no version: the hook runs with the version, its tag and the previous tag unset, exit 0', () => {
    const g = mkEndRepo();
    const { code, out, err } = runShip(withOuterVersion(g), 'end');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), '<unset> <unset> <unset>\n', 'all three unset, the outer ones dropped');
  });

  test('an afterShip hook exiting 1: its line, exit 1, the later hooks never run', () => {
    const g = mkEndRepo((w) => ['exit 1', w.note('later')]);
    const { code, out, err } = runShip(g, 'end', ['1.2.3']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).pop(), 'ship-end: an afterShip hook failed', `the line, got: ${err}`);
    assert.strictEqual(g.order(), null, 'the hook after the failure never ran');
  });
});

describe('ship end: refused', () => {
  test('a version that is not x.y.z, or two arguments: the usage line, no hook, exit 2', () => {
    for (const args of [['1.2'], ['latest'], ['1.2.3', '1.2.4']]) {
      const g = mkEndRepo();
      const { code, out, err } = runShip(g, 'end', args);
      assert.strictEqual(code, 2, `exit 2 for ${JSON.stringify(args)}, got: ${out}${err}`);
      assert.ok(lines(err).some((l) => l.endsWith(USAGE)), `the usage line for ${JSON.stringify(args)}, got: ${err}`);
      assert.strictEqual(g.order(), null, `no hook for ${JSON.stringify(args)}`);
    }
  });

  test('a repo with no settings file, and one saying enabled false: the not-participating line naming workkit enable, exit 1', () => {
    for (const [name, optOut] of OPT_OUTS) {
      const g = mkShipRepo();
      optOut(g);
      const root = g.git('rev-parse', '--show-toplevel').trim();
      const { code, out, err } = runShip(g, 'end', ['1.2.3']);
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${out}${err}`);
      const said = lines(err);
      assert.strictEqual(said.length, 1, `${name}: one line, got: ${err}`);
      assert.ok(said[0].startsWith(`ship-end: ${root} is not a participating repo`), `${name}: the not-participating line, got: ${err}`);
      assert.ok(said[0].endsWith('`workkit enable` joins it'), `${name}: naming workkit enable, got: ${err}`);
    }
  });
});
