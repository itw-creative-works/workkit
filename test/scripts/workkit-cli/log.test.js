// Tests for workflow/workkit.js: `workkit log`, which prints the tail of the
// hook log in the workkit home (WORKKIT_USER_DIR/hooks.log).
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, start, SPAWN_TIMEOUT } = require('../../lib/harness');
const { IS_WINDOWS } = require('../../lib/platform');
const {
  CLI, cleanup, mkWorld, runCli,
} = require('./helpers');

// A world whose hook log holds `count` numbered lines; returns them too.
const withLog = (count) => {
  const world = mkWorld();
  const lines = Array.from({ length: count }, (_, i) => `2026-10-18T00:00:${String(i).padStart(2, '0')}Z\tdocs:checkpoint\tUserPromptSubmit\ts1\t/repo\trun ${i + 1}`);
  fs.mkdirSync(world.workflowHome, { recursive: true });
  fs.writeFileSync(path.join(world.workflowHome, 'hooks.log'), `${lines.join('\n')}\n`);
  return { world, lines };
};

const printed = (out) => out.split('\n').filter(Boolean);

// `workkit log --follow` started by this node, the head of its own group off Windows.
const startFollow = (world, nodeArgs = []) => start(process.execPath, [...nodeArgs, CLI, 'log', '--follow'], {
  cwd: world.root, env: world.env, detached: !IS_WINDOWS,
});

describe('workkit log', () => {
  test('a 60-line log prints its last 40 lines', () => {
    const { world, lines } = withLog(60);
    const { code, out } = runCli(world, ['log']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.deepStrictEqual(printed(out), lines.slice(-40), 'the last 40 lines, in order');
    cleanup(world.root);
  });

  test('-n 5 prints the last 5 lines', () => {
    const { world, lines } = withLog(60);
    const { code, out } = runCli(world, ['log', '-n', '5']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.deepStrictEqual(printed(out), lines.slice(-5), 'the last 5 lines, in order');
    cleanup(world.root);
  });

  test('no log prints one skip line and exits 0', () => {
    const world = mkWorld();
    const { code, said } = runCli(world, ['log']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(printed(said).length, 1, `one line, got: ${JSON.stringify(said)}`);
    assert.doesNotMatch(said, /unknown command/, `the command is known, got: ${said}`);
    assert.ok(!fs.existsSync(path.join(world.workflowHome, 'hooks.log')), 'reading creates no log');
    cleanup(world.root);
  });

  test('--follow prints a line appended after it started, while it is still running', async (t) => {
    const { world, lines } = withLog(3);
    const logFile = path.join(world.workflowHome, 'hooks.log');
    const follow = startFollow(world);
    const said = follow.output;
    let ended = false;
    follow.child.on('exit', () => { ended = true; });
    try {
      await t.waitFor(() => assert.ok(said().includes(lines[2]), `the existing tail printed first, got: ${said()}`), { timeout: SPAWN_TIMEOUT });
      const appended = '2026-10-18T00:01:00Z\tdocs:checkpoint\tUserPromptSubmit\ts1\t/repo\tappended';
      fs.appendFileSync(logFile, `${appended}\n`);
      await t.waitFor(() => assert.ok(said().includes(appended), `the appended line printed, got: ${said()}`), { timeout: SPAWN_TIMEOUT });
      assert.ok(!ended, `and the command was still following when it did: ${said()}`);
    } finally {
      await follow.end('SIGKILL');
    }
    cleanup(world.root);
  });

  test('--follow ends 130 on INT, as a Ctrl-C at its terminal ends it', { skip: IS_WINDOWS && 'Windows has no INT a test can send to a running process' }, async (t) => {
    const { world, lines } = withLog(3);
    const follow = startFollow(world);
    try {
      await t.waitFor(() => assert.ok(follow.output().includes(lines[2]), `it is following, got: ${follow.output()}`), { timeout: SPAWN_TIMEOUT });
      // The whole group, as a terminal's Ctrl-C reaches it; never the end ladder, whose TERM would end it too.
      process.kill(-follow.pid, 'SIGINT');
      const res = await follow.done;
      assert.ok(!res.timedOut, `it ended on the INT, not at the timeout, got: ${follow.output()}`);
      assert.strictEqual(res.status, 130, `the follow catches the INT and ends 130, got status ${res.status}, signal ${res.signal}`);
    } finally {
      await follow.end('SIGKILL');
    }
    cleanup(world.root);
  });

  test('--follow ends 130 on an INT that comes with its first line', { skip: IS_WINDOWS && 'Windows has no INT a test can send to a running process' }, async () => {
    const { world } = withLog(3);
    // The program sends itself the INT inside its first write to stdout, the earliest one there can be.
    const early = path.join(world.root, 'early.js');
    fs.writeFileSync(early, `const fs = require('fs');
const { writeSync } = fs;
fs.writeSync = (fd, ...rest) => {
  const written = writeSync(fd, ...rest);
  if (fd === 1) process.kill(process.pid, 'SIGINT');
  return written;
};
`);
    const follow = startFollow(world, ['--require', early]);
    try {
      const { status, signal } = await follow.done;
      assert.strictEqual(status, 130, `the follow catches the INT and ends 130, got status ${status}, signal ${signal}`);
    } finally {
      await follow.end('SIGKILL');
    }
    cleanup(world.root);
  });
});
