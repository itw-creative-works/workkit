// Tests for workflow/ship/releases.js, the ship's release wait: the caller check (callerLine),
// the refusal of a version the CHANGELOG has no section for, the wait's bound and poll gap read
// in ms from WORKKIT_RELEASE_TIMEOUT and WORKKIT_RELEASE_POLL_INTERVAL, and the run it names when CI never
// releases. Each case calls the export in a node of its own (shipCall) in a ship world
// (test/lib/ship-world.js), whose fake gh answers the release views; the run case lists its run
// through commitGh. The cloud case runs the whole ship program, since the session's kind is read there.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { joinPath, NODE_DIR, SYSTEM_PATH } = require('../lib/platform');
const { fmtCalls, isCall } = require('../lib/argv-log');
const { commitGh } = require('../lib/git-repo');
const {
  CALLER, mkShipWorld, ship, shipCall, releaseAllOf, ghCallsOf, orderOf, dirty, noting,
} = require('../lib/ship-world');
const { CALLER: WITH_RELEASE, OLDER_CALLER, kitCallerOn } = require('../lib/checks-template');
const { KIT_FILE } = require('../../workflow/lib/repo');

const NOT_COMMITTED = `${CALLER} has a release job on disk but not in the last commit; commit the caller and push it, then run the ship again`;

// The one CI run commitGh lists.
const RUN_URL = 'https://github.com/o/r/actions/runs/42';
const RUNS = [{
  databaseId: 42, name: 'checks', workflowName: 'checks', event: 'push', status: 'completed', conclusion: 'success', url: RUN_URL,
}];

/** `callerLine` of the world's repo, `carried` whether a work commit will carry the disk's caller. */
const callerLineOf = (w, carried) => shipCall(w.env, w.repo, 'releases.js', `({ callerLine }) => callerLine(process.cwd(), ${carried})`).answer;

/** The bare `gh release view <tag>` calls the wait made, release-taken's `--json` reads left out. */
const viewsOf = (w, tag) => ghCallsOf(w, 'release', 'view').filter((c) => c[2] === tag && !c.includes('--json'));

describe('releases: the caller check', () => {
  test('a release job at HEAD passes, whatever the disk holds and whether or not a work commit carries it', () => {
    const shapes = [
      ['the caller as committed', () => {}],
      ['the disk\'s caller with no release job', (w) => w.write(CALLER, OLDER_CALLER)],
      ['the caller deleted on disk', (w) => fs.rmSync(path.join(w.repo, CALLER))],
    ];
    for (const [shape, change] of shapes) {
      const w = mkShipWorld();
      change(w);
      for (const carried of [false, true]) {
        assert.strictEqual(callerLineOf(w, carried), null, `${shape}, carried ${carried}: no line`);
      }
    }
  });

  test('a release job on disk, not at HEAD, and no work commit to carry it: the not-committed line', () => {
    const shapes = [
      ['HEAD\'s caller with no release job, an edit adding one', { [CALLER]: OLDER_CALLER }],
      ['no caller at HEAD, an untracked one with a release job', { [CALLER]: null }],
    ];
    for (const [shape, files] of shapes) {
      const w = mkShipWorld({ files });
      w.write(CALLER, WITH_RELEASE);
      assert.strictEqual(callerLineOf(w, false), NOT_COMMITTED, `${shape}: the not-committed line`);
    }
  });

  test('a release job on disk, not at HEAD, and the work commit to come carrying it: no line', () => {
    const w = mkShipWorld({ files: { [CALLER]: OLDER_CALLER } });
    w.write(CALLER, WITH_RELEASE);
    assert.strictEqual(callerLineOf(w, true), null, 'the work commit carries the release job, so HEAD will hold it');
  });
});

describe('releases: the wait', () => {
  test('a tag CI made on origin alone: the wait fetches the tags, so the hooks can read WORKKIT_PREVIOUS_TAG as a revision, exit 0', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterRelease: [`git rev-parse -q --verify "$WORKKIT_PREVIOUS_TAG^{commit}" >/dev/null && ${g.note('previous-tag-here')}`] }) });
    w.git('tag', 'v1.1.0', 'HEAD');
    w.git('push', '-q', 'origin', 'v1.1.0');
    w.git('tag', '-d', 'v1.1.0');
    dirty(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'previous-tag-here'), ['previous-tag-here'], `the afterRelease hook read v1.1.0 here, got: ${all}`);
  });

  test('a version whose CHANGELOG has no section, its own or an earlier one CI owes: its line, 1, no hook', () => {
    const own = mkShipWorld({ released: ['1.1.0', '1.2.0'] });
    const refused = releaseAllOf(own, '1.2.0');
    assert.strictEqual(refused.code, 1, `1, got: ${refused.err}`);
    assert.match(refused.err, /^ship: CHANGELOG\.md has no \[1\.2\.0\] section with entries, so v1\.2\.0 was not released$/m, `the no-section line, got: ${refused.err}`);
    assert.deepStrictEqual(viewsOf(own, 'v1.2.0'), [], 'no release view');
    assert.deepStrictEqual(refused.seen, [], 'no hook');

    const changelog = fs.readFileSync(path.join(own.repo, 'CHANGELOG.md'), 'utf8').replace('## [1.1.0]', '## [1.2.0]');
    const earlier = mkShipWorld({ released: ['1.0.0', '1.1.0', '1.2.0'], files: { 'CHANGELOG.md': changelog }, never: ['v1.1.0'] });
    const owed = releaseAllOf(earlier, '1.2.0');
    assert.strictEqual(owed.code, 1, `1, got: ${owed.err}`);
    assert.match(owed.err, /^ship: CHANGELOG\.md has no \[1\.1\.0\] section with entries, so v1\.1\.0 was not released$/m, `the earlier version's no-section line, got: ${owed.err}`);
    assert.deepStrictEqual(owed.seen, [], 'no hook');
  });

  test('the kit\'s checkout, HEAD holding the kit\'s file and its caller: the caller check passes, and the run is asked of gh run list --workflow workkit-checks.yml', () => {
    const w = mkShipWorld({ files: { [CALLER]: kitCallerOn('main'), [KIT_FILE]: '\n' } });
    assert.strictEqual(callerLineOf(w, false), null, 'the kit\'s caller carries the release job');
    const gh = commitGh({ runs: RUNS });
    const { code, err } = releaseAllOf(w, '1.1.0', { PATH: joinPath(gh.binDir, NODE_DIR, SYSTEM_PATH), WORKKIT_RELEASE_TIMEOUT: '1' });
    assert.strictEqual(code, 1, `1, got: ${err}`);
    assert.ok(err.split('\n').includes(`ship: no release v1.1.0 after 1ms; check the release job: ${RUN_URL}`), `the wait line naming the run, got: ${err}`);
    const asked = gh.calls().filter((c) => isCall(c, 'run', 'list')).map((c) => c[c.indexOf('--workflow') + 1]);
    assert.deepStrictEqual(asked, ['workkit-checks.yml'], `the run list names the caller's file, got: ${fmtCalls(gh.calls())}`);
  });

  // A wait read in seconds would outlast the run's own bound, so the line coming back at all is the proof.
  test('WORKKIT_RELEASE_TIMEOUT=1000 and a release that never appears: the wait gives up and names 1000ms, 1', () => {
    const w = mkShipWorld({ never: ['v1.1.0'] });
    const { code, err } = releaseAllOf(w, '1.1.0', { WORKKIT_RELEASE_TIMEOUT: '1000' });
    assert.strictEqual(code, 1, `1, got: ${err}`);
    assert.match(err, /^ship: no release v1\.1\.0 after 1000ms; check the release job: \S+$/m, `the wait line in ms, got: ${err}`);
  });

  test('the release stage under WORKKIT_RELEASE_POLL_INTERVAL=1.5, or WORKKIT_RELEASE_TIMEOUT=soon: it stops before asking gh, the refusal line on its stderr, 1, no hook', () => {
    for (const [name, value] of [['WORKKIT_RELEASE_POLL_INTERVAL', '1.5'], ['WORKKIT_RELEASE_TIMEOUT', 'soon']]) {
      const w = mkShipWorld({ late: { 'v1.1.0': 1 } });
      const { code, seen, err } = releaseAllOf(w, '1.1.0', { [name]: value });
      assert.strictEqual(code, 1, `${name}=${value}: 1, got: ${err}`);
      assert.strictEqual(err, `ship: ${name} must be a positive whole number of milliseconds, got ${value}\n`, `${name}=${value}: the refusal line alone`);
      assert.deepStrictEqual(w.ghCalls(), [], `${name}=${value}: gh never asked`);
      assert.deepStrictEqual(seen, [], `${name}=${value}: no hook`);
    }
  });

  // The ship's body runs detached, both its streams in the log the call relays on stdout, so the line is read off either.
  test('a ship reaching its release stage under WORKKIT_RELEASE_POLL_INTERVAL=1.5: the refusal line reaches the caller, exit 1, the release never waited for and no afterRelease hook', () => {
    const w = mkShipWorld({ late: { 'v1.2.0': 1 }, hooks: noting('afterRelease') });
    dirty(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5'], { env: { WORKKIT_RELEASE_POLL_INTERVAL: '1.5' } });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.ok(all.split('\n').includes('ship: WORKKIT_RELEASE_POLL_INTERVAL must be a positive whole number of milliseconds, got 1.5'), `the refusal line, got: ${all}`);
    assert.deepStrictEqual(viewsOf(w, 'v1.2.0'), [], 'gh never asked for the release');
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), [], 'no hook');
  });

  test('a version whose release commit carries Release: none, under a bad wait value: nothing to wait for, so 0, gh never asked', () => {
    const w = mkShipWorld();
    w.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.1.5', '-m', 'Release: none');
    const { code, seen, err } = releaseAllOf(w, '1.1.5', { WORKKIT_RELEASE_TIMEOUT: 'soon' });
    assert.strictEqual(code, 0, `0, got: ${err}`);
    assert.strictEqual(err.includes('WORKKIT_RELEASE_TIMEOUT'), false, `the value never read, got: ${err}`);
    assert.deepStrictEqual(w.ghCalls(), [], 'gh never asked');
    assert.deepStrictEqual(seen, [], 'no hook');
  });

  // The gap is the subject: a second at least, and short of the ten the default would wait.
  test('WORKKIT_RELEASE_POLL_INTERVAL=1_000 and a release on the second view: asked again a second later, not ten, waited for, 0', () => {
    const w = mkShipWorld({ late: { 'v1.1.0': 1 } });
    const { code, seen, err } = releaseAllOf(w, '1.1.0', { WORKKIT_RELEASE_POLL_INTERVAL: '1_000' });
    assert.strictEqual(code, 0, `0, got: ${err}`);
    assert.strictEqual(viewsOf(w, 'v1.1.0').length, 2, 'one miss, then the release');
    const [first, second] = w.viewedAt();
    assert.ok(second - first >= 1000 && second - first < 10000, `a second between the two asks, got ${second - first} ms`);
    assert.deepStrictEqual(seen, ['1.1.0'], 'the hooks ran for v1.1.0');
  });

  test('a cloud session\'s ship waits for the release and runs the afterRelease hooks as a machine does, exit 0', () => {
    // Two misses: release-taken's `--json` read before the release commit spends the first.
    const w = mkShipWorld({ late: { 'v1.2.0': 2 }, hooks: noting('afterRelease') });
    dirty(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5'], { env: { CLAUDE_CODE_REMOTE: 'true' } });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(viewsOf(w, 'v1.2.0').length, 2, 'one miss, then the release');
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), ['afterRelease'], 'the afterRelease hook ran once');
  });
});
