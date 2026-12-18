// Runs alone: it reclaims the fixed ports 18693 and 14300 through the machine's process table.
//
// Tests for tower/start.js: the log filter (the quiet default, the refusals it never
// swallows, the phase boundary, the doors to the whole wall). Prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test, mkTmp, SPAWN_TIMEOUT } = require('../../lib/harness');
const {
  cleanup, start, HOLD, QUIET_PORTS, NOISY_APP, FAILURE_SHAPES, FAILING_APP,
  REFUSING_APP, REFUSING_API, ANNOUNCED_APP, ANNOUNCING_APP, BENIGN_APP, STARTING, WEB_APP,
  PHASED_APP, CHATTY_API, BUMPED_APP,
} = require('./helpers');

describe('tower/start: the log filter', () => {
  test('the default run is quiet: the log wall is dropped, the problems and one URL line survive', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, NOISY_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      await t.waitFor(() => assert.match(out(), /✓ dashboard at/, 'the dashboard was announced'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.match(out(), /the board failed to load/, 'the error line came through'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.match(out(), /WARN missing key/, 'the warning came through too'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.match(text, /✓ dashboard at https:\/\/localhost:14300/, 'at the URL the app itself named');
      assert.strictEqual(text.match(/✓ dashboard at/g).length, 1, 'once, not once per URL the app printed');
      // The prefix is the whole test, deliberately: omega's benign notes ride in
      // beside its refusals. A note is one line; a swallowed refusal is a blank
      // terminal.
      assert.match(text, /omega: no cloudflare account id configured/, 'and so did the line omega says as itself');
      assert.doesNotMatch(text, /compiled 42 files/, 'but not the build timings - the wall is still dropped');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('the shapes a failure really arrives in all survive the filter', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, FAILING_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      await t.waitFor(() => assert.match(out(), /ELIFECYCLE/, 'the app half was read to its last line'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      FAILURE_SHAPES.forEach((line) => {
        assert.ok(text.includes(line), `"${line}" came through`);
      });
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a refused boot reaches the terminal - the framework\'s own words, and the half that ended', async (t) => {
    // omega's refusal carries none of the keep net's words; dropped, it leaves a
    // terminal showing only "starting the dashboard…" while both halves end.
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, REFUSING_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      await t.waitFor(() => assert.match(out(), /ended before the dashboard/, 'the run said a half ended before the dashboard came up'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.match(text, /omega: the monorepo src-to-dist watch is not running/, "the framework naming a problem came through");
      assert.match(text, /omega: dist is not built/, 'and the remedy it printed with it');
      assert.match(text, /the app half ended before the dashboard/, 'the line names which half ended');
      assert.match(text, /--verbose/, 'and points at the run that shows everything');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('the half named is the one that ended - the API side says so too', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, REFUSING_API, HOLD, QUIET_PORTS);
    const out = tower.output;
    try {
      await t.waitFor(() => assert.match(out(), /ended before the dashboard/, 'the run explained itself'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.match(text, /the API half ended before the dashboard/, 'and named the half that actually ended');
      assert.match(text, /omega: linked packages are read-only/, 'with its refusal above it');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a run that got its dashboard explains nothing when it ends', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, ANNOUNCED_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      await t.waitFor(() => assert.notStrictEqual(tower.child.exitCode, null, 'the run ended when its app half did'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.match(text, /✓ dashboard at https:\/\/localhost:14300/, 'the dashboard had been announced');
      assert.doesNotMatch(text, /ended before the dashboard/, 'so its ending is ordinary shutdown, not a refusal to explain');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a signal to the script is a shutdown, not a boot that never happened', async (t) => {
    // A TERM to the starter's own pid ends both halves, so the check that names
    // a half ending before the announce must not read a run that had its
    // dashboard as one that never came up.
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, ANNOUNCING_APP, QUIET_PORTS);
    const out = tower.output;
    const closed = new Promise((resolve) => { tower.child.on('close', resolve); });
    try {
      await t.waitFor(() => assert.match(out(), /✓ dashboard at/, 'the dashboard was announced'), { timeout: SPAWN_TIMEOUT });
      tower.child.kill('SIGTERM');
      await closed;
      const text = out();
      assert.doesNotMatch(text, /ended before the dashboard/, 'the interrupted run explained nothing - it got its dashboard');
      assert.doesNotMatch(text, /API half/, 'and named no half, least of all the wrong one');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('the known-benign lines are dropped, and a summary with real failures is not', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, BENIGN_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      // stdout and stderr are two pipes with no order between them, so each
      // stream's last line is waited for: then every line above it has been
      // through the filter. The error is also the keep net's own regression here.
      await t.waitFor(() => assert.match(out(), /the board failed to load/, 'the error line still came through'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.match(out(), /4 passed, 10 failed, 1 warned, 20 skipped/, 'ten of them too - the zero it exempts is a whole number'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.doesNotMatch(text, /GNotificationCenterDelegate/, 'the duplicate-library warning did not');
      assert.doesNotMatch(text, /objc\[/, 'nor any of it');
      assert.doesNotMatch(text, /6 passed, 0 failed, 1 warned, 20 skipped/, 'nor the check summary of a run where nothing failed');
      assert.match(text, /4 passed, 2 failed, 1 warned, 20 skipped/, 'a summary with real failures is still read out');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('it says it is starting before anything else - in a verbose run too', async (t) => {
    // The quiet phase is otherwise a blank terminal: omega builds for a while
    // before it names a URL, and every line of that is filtered.
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, NOISY_APP, QUIET_PORTS);
    const out = tower.output;
    const loud = start(dir, HOLD, NOISY_APP, QUIET_PORTS, { args: ['--verbose'] });
    const loudOut = loud.output;
    try {
      await t.waitFor(() => assert.ok(out().includes('\n'), 'the quiet run printed'), { timeout: SPAWN_TIMEOUT });
      assert.match(out().split('\n')[0], STARTING, `and its very first line says so, got: ${out().split('\n')[0]}`);
      await t.waitFor(() => assert.ok(loudOut().includes('\n'), 'the verbose run printed'), { timeout: SPAWN_TIMEOUT });
      assert.match(loudOut().split('\n')[0], STARTING, `the same first line - one story, both modes, got: ${loudOut().split('\n')[0]}`);
    } finally {
      await tower.end('SIGKILL');
      await loud.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('the web target\'s own tag is the phase boundary - the manage cycle before it is not', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, WEB_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      // The last line of the run, carrying no keep-net word at all, so seeing
      // it is itself proof the switch happened.
      await t.waitFor(() => assert.match(out(), /watching for changes/, 'the app half was read to its last line'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.doesNotMatch(text, /\[11ty\]/, "the manage cycle's own bracketed line stayed hidden");
      assert.doesNotMatch(text, /some manage step/, 'and did not open the phase for the line after it');
      assert.match(text, /\[web\] Using existing mkcert certificates/, 'the first tagged line came through - no keep-net word in it');
      assert.match(text, /✓ dashboard at https:\/\/localhost:14300/, 'the dashboard was still announced');
      assert.strictEqual(text.match(/✓ dashboard at/g).length, 1, 'once');
      assert.match(text, /\[web\] Dev server: https:\/\/localhost:14300/, "and the app's own URL line printed beside it, not instead of it");
      assert.doesNotMatch(text, /objc\[/, 'the drop list outlives the boundary - the objc warning is gone');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('an app that never tags a line still switches at the URL it names', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, PHASED_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      // The last line of the run, and one that carries no keep-net word at all,
      // so seeing it is itself proof the switch happened.
      await t.waitFor(() => assert.match(out(), /app\.css/, 'the app half was read to its last line'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.doesNotMatch(text, /copying 12 assets/, 'the pre-announce chatter stayed hidden');
      assert.match(text, /omega: some build step/, 'the line beside it did not - what omega says as itself is kept in either phase (#170)');
      assert.match(text, /GET \/index\.html 200 in 12ms/, 'the post-announce request came through');
      assert.match(text, /GET \/assets\/app\.css 200 in 3ms/, 'and the one after it');
      assert.doesNotMatch(text, /objc\[/, 'the drop list outlives the boundary - the objc warning is gone');
      assert.doesNotMatch(text, /6 passed, 0 failed, 1 warned, 20 skipped/, 'and so is the passing check summary');
      assert.match(text, /✓ dashboard at https:\/\/localhost:14300/, 'the dashboard was announced');
      assert.strictEqual(text.match(/✓ dashboard at/g).length, 1, 'once');
      // A trigger line is judged in the phase it opens, so the URL line prints
      // as itself too, the announce beside it naming the dashboard in the
      // wrapper's own voice.
      assert.match(text, /Dev server: https:\/\/localhost:14300/, "the app's own URL line came through as well");
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('the API half owns no port, so it never switches - chatter stays hidden for its whole life', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, CHATTY_API, HOLD, QUIET_PORTS);
    const out = tower.output;
    try {
      await t.waitFor(() => assert.match(out(), /sweep token is missing/, 'its problem line came through'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.doesNotMatch(text, /board sweep done/, 'its ordinary chatter did not');
      assert.doesNotMatch(text, /✓ dashboard at/, 'and a URL in ITS output announces nothing - it owns no dashboard');
      assert.doesNotMatch(text, /api: listening on/, 'so that line is just chatter too');
      assert.doesNotMatch(text, /\[web\] hello/, 'nor does the app half\'s tag open a phase over here');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('an app on a bumped port is still announced - and says it was bumped', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, BUMPED_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      await t.waitFor(() => assert.match(out(), /✓ dashboard at/, 'the dashboard was announced'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.match(text, /✓ dashboard at https:\/\/localhost:14301/, 'at the port it actually took, not the one it was asked for');
      assert.strictEqual(text.match(/✓ dashboard at/g).length, 1, 'once');
      assert.match(text, /bumped to 14301/, 'and the line explaining the move survived too');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('--verbose passes the whole wall through, as before', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, NOISY_APP, QUIET_PORTS, { args: ['--verbose'] });
    const out = tower.output;
    try {
      // The last line of each stream, stdout's and stderr's, the way the quiet
      // case above polls for them: the two pipes keep no order between them.
      await t.waitFor(() => assert.match(out(), /the board failed to load/, 'the app half was read to its last line'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.match(out(), /WARN missing key/, 'and to its last stdout line'), { timeout: SPAWN_TIMEOUT });
      const text = out();
      assert.match(text, /compiled 42 files/, 'the build timings are back');
      assert.match(text, /cloudflare/, 'and the framework chatter with them');
      assert.match(text, /Dev server: https:\/\/localhost:14300/, "the app's own URL line stands unrewritten");
      assert.doesNotMatch(text, /✓ dashboard at/, 'so the wrapper adds no second one');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('WORKKIT_TOWER_VERBOSE=1 is the same door, for callers that pass no arguments', async (t) => {
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, NOISY_APP, QUIET_PORTS,
      { env: { WORKKIT_TOWER_VERBOSE: '1' } });
    const out = tower.output;
    try {
      await t.waitFor(() => assert.match(out(), /compiled 42 files/, 'the env var opens the wall too'), { timeout: SPAWN_TIMEOUT });
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });
});
