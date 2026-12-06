// Runs alone: it reclaims the fixed ports 18693 and 14300 through the machine's process table.
//
// Tests for tower/start.js: the terminal (the colors a half keeps, FORCE_COLOR on and
// off a terminal, a real Ctrl-C under a pty). Prologue: ./helpers.js.
//

const fs = require('fs');
const { stripVTControlCharacters } = require('util');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, SPAWN_DEADLINE } = require('../../lib/harness');
const {
  cleanup, start, half, HOLD, QUIET_PORTS, RED, CYAN, OFF, COLORED_APP,
  probeStub, ptyRun, skipWithoutExpect,
} = require('./helpers');

describe('tower/start: the terminal', () => {
  test('a colored log keeps its colors, and the filter still judges what is under them', async (t) => {
    // Once the halves paint, escapes sit on the very anchors the filter matches
    // (`^omega: `, `^objc[`), so the filter judges the line under its escapes, or
    // a refusal falls out of the keep net, a forgiven warning rides through, and
    // the tag stops opening the flowing phase.
    const dir = mkTmp('tower-start-');
    const tower = start(dir, HOLD, COLORED_APP, QUIET_PORTS);
    const out = tower.output;
    try {
      // The last line of the run, carrying no keep-net word, so seeing it is
      // proof the colored tag opened the phase.
      await t.waitFor(() => assert.match(out(), /index\.html/, 'the untagged line after the tag came through'), { timeout: SPAWN_DEADLINE });
      const text = out();
      assert.ok(text.includes(`${RED}omega: the monorepo src-to-dist watch is not running${OFF}`), 'the colored refusal survived the quiet phase, escapes and all');
      assert.ok(text.includes(`${RED}Error: the board failed to load${OFF}`), 'and the colored error line with its own');
      assert.doesNotMatch(text, /objc\[/, 'the colored benign warning was still dropped - its prefix is read under the color');
      assert.doesNotMatch(text, /quiet chatter/, 'and the quiet phase is still quiet');
      assert.ok(text.includes(`${CYAN}[web]${OFF} Using existing mkcert certificates`), 'the colored tag line printed as itself');
      const announce = text.split('\n').find((line) => /✓ dashboard at/.test(line));
      assert.match(announce, /^✓ dashboard at https:\/\/localhost:14300$/, `and the announce names the bare URL - the tower composes its own lines uncolored, got: ${announce}`);
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a tower that is not on a terminal hands its halves no FORCE_COLOR', async (t) => {
    // A run piped or redirected (this suite, a log file, a CI job) asked for
    // plain text, so the halves are left to decide for themselves.
    const dir = mkTmp('tower-start-');
    const { app, seen } = probeStub(dir);
    const tower = start(dir, HOLD, app, QUIET_PORTS);
    try {
      await t.waitFor(() => assert.ok(fs.existsSync(seen), 'the half started and reported what it was given'), { timeout: SPAWN_DEADLINE });
      assert.strictEqual(fs.readFileSync(seen, 'utf8'), 'unset', 'which is nothing at all');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a tower on a real terminal hands its halves the colors back', { skip: skipWithoutExpect() }, async (t) => {
    // Only a pty shows this: the half writes to a pipe, so it sees a non-tty
    // and paints nothing unless told to. The tower is the one that knows a
    // terminal is watching.
    const dir = mkTmp('tower-start-');
    const { app, seen } = probeStub(dir);
    const pty = ptyRun(dir, app);
    try {
      await t.waitFor(() => assert.ok(fs.existsSync(seen), 'the half started under the terminal'), { timeout: SPAWN_DEADLINE });
      assert.strictEqual(fs.readFileSync(seen, 'utf8'), '1', 'and was told to color its log');
      // The run ends on the Ctrl-C the script sends; a kill of expect alone leaves the tower running.
      assert.strictEqual((await pty.done).timedOut, false, 'the run came down on the interrupt');
    } finally {
      await pty.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a FORCE_COLOR the caller exported is the caller\'s - a deliberate 0 included', { skip: skipWithoutExpect() }, async (t) => {
    const dir = mkTmp('tower-start-');
    const { app, seen } = probeStub(dir);
    const pty = ptyRun(dir, app, { FORCE_COLOR: '0' });
    try {
      await t.waitFor(() => assert.ok(fs.existsSync(seen), 'the half started under the terminal'), { timeout: SPAWN_DEADLINE });
      assert.strictEqual(fs.readFileSync(seen, 'utf8'), '0', 'with the answer its caller gave, not the one the tower would have');
      assert.strictEqual((await pty.done).timedOut, false, 'the run came down on the interrupt');
    } finally {
      await pty.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a real Ctrl-C ends it silently - no job-control lines under a terminal', { skip: skipWithoutExpect() }, async (t) => {
    // Only a pty shows this: the suite's own runs redirect both streams and
    // never signal, so a shell's "Terminated: 15 … Done …" lines, made for a job
    // another shell killed, never appear here.
    const dir = mkTmp('tower-start-');
    const pty = ptyRun(dir, half(['Dev server: https://localhost:14300']));
    try {
      await t.waitFor(() => assert.notStrictEqual(pty.child.exitCode, null, 'the run came down on the interrupt'), { timeout: SPAWN_DEADLINE });
      // A terminal gets the tower's own lines painted, so they are read under the paint.
      const text = stripVTControlCharacters(pty.output());
      assert.match(text, /✓ dashboard at/, `the terminal saw the one line it should, got: ${JSON.stringify(text)}`);
      assert.doesNotMatch(text, /Terminated/, 'and no job-control obituary for the halves');
      assert.doesNotMatch(text, /\bDone\b/, 'nor for their filters');
    } finally {
      await pty.end('SIGKILL');
      cleanup(dir);
    }
  });
});
