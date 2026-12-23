//
// Tests for tower/start.js: the two seams (a JSON list started with no shell, any
// other value refused), the two halves' lifecycle (one interrupt or either
// ending ends both, a half's last line read before it is ended) and a held port,
// replaced not collided with. Prologue: ./helpers.js.
//

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, endTree, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const { RUN_JS, stubToolJs, pathWith } = require('../../lib/platform');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');
const { STAYS } = require('../../lib/supervise');
const {
  cleanup, alive, pidIn, pidOnSight, start, standIn, nodeCmd, half, HOLD, nodeHalf, STARTING,
  skipOnWindowsTerm,
} = require('./helpers');

// A half that puts a child between itself and the holder, the way npm and omega
// put children between the wrapper and the real server; the child records its pid.
const grandchild = (pidFile) => nodeCmd(
  `require(${JSON.stringify(RUN_JS)}).spawn(process.execPath, ['-e', ${JSON.stringify(
    "require('fs').writeFileSync(process.argv[1], String(process.pid)); setTimeout(() => {}, 30000);")}, process.argv[1]], { stdio: 'inherit' });`,
  pidFile);

// A half that leaves a child holding its output for <life> ms, records the
// child's pid, and exits 0 at once.
const leaver = (pidFile, life) => nodeCmd([
  `const kid = require(${JSON.stringify(RUN_JS)}).spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${life})'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] });`,
  "require('fs').writeFileSync(process.argv[1], String(kid.pid));",
  'kid.unref();',
].join('\n'), pidFile);

// The arguments a recording half was handed, or null until its record is finished.
const argvIn = (file) => readArgv(file)[0] ?? null;

// The pids recorded so far by the grandchild stubs writing <files>.
const recorded = (files) => files.map(pidIn).filter(Boolean);

describe('tower/start: the two seams', () => {
  test('a JSON list in each seam starts that program with exactly its arguments, and no shell starts', async (t) => {
    // Words a shell would split, expand, glob or refuse; a bash or sh started
    // by name records itself.
    const words = ['two words', '$HOME', '*', "it's"];
    const dir = mkTmp('tower-start-');
    const bin = mkTmp('tower-start-bin-');
    const shells = path.join(bin, 'shells.log');
    for (const name of ['bash', 'sh']) stubToolJs(bin, name, recordArgvJs(JSON.stringify(shells)));
    const said = { API: path.join(dir, 'api.argv'), app: path.join(dir, 'app.argv') };
    const recorder = (file) => nodeCmd(`${recordArgvJs('process.argv[1]')} setTimeout(() => {}, 30000);`, file, ...words);
    const tower = start(dir, recorder(said.API), recorder(said.app), '', { env: { PATH: pathWith(bin) } });
    try {
      await t.waitFor(() => assert.ok(argvIn(said.API) && argvIn(said.app), `both halves started: ${tower.output()}`), { timeout: SPAWN_TIMEOUT });
      for (const [which, file] of Object.entries(said)) {
        assert.deepStrictEqual(readArgv(file), [words], `the ${which} half was started once, with its arguments as listed`);
      }
      assert.deepStrictEqual(readArgv(shells), [], 'no shell was started');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a value that is not a JSON list of strings, in either seam, is one line naming it and exit 1', async () => {
    for (const name of ['WORKKIT_TOWER_API_CMD', 'WORKKIT_TOWER_APP_CMD']) {
      for (const value of ['node start.js', '"node"', '{"program":"node"}', '["node",3]']) {
        const dir = mkTmp('tower-start-');
        const tower = start(dir, HOLD, HOLD, '', { env: { [name]: value } });
        try {
          const { status } = await tower.done;
          assert.strictEqual(status, 1, `${name}=${value}: exit 1`);
          assert.ok(tower.output().includes(`tower: ${name} is not a JSON list of strings`), `${name}=${value}: the line`);
        } finally {
          await tower.end('SIGKILL');
          cleanup(dir);
        }
      }
    }
  });
});

describe('tower/start: one command, both processes', () => {
  test('both halves start, and one interrupt ends both', { skip: skipOnWindowsTerm() }, async (t) => {
    const dir = mkTmp('tower-start-');
    const apiPid = path.join(dir, 'api.pid');
    const appPid = path.join(dir, 'app.pid');
    const tower = start(dir, nodeHalf(apiPid), nodeHalf(appPid));
    try {
      await t.waitFor(() => assert.ok(pidIn(apiPid) > 0 && pidIn(appPid) > 0, 'both commands were started'), { timeout: SPAWN_TIMEOUT });
      const pids = [pidIn(apiPid), pidIn(appPid)];
      assert.ok(pids.every(alive), 'and both are running');

      tower.child.kill('SIGTERM');
      await t.waitFor(() => assert.ok(pids.every((pid) => !alive(pid)), 'one interrupt took both down'), { timeout: SPAWN_TIMEOUT });
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('either half ending takes the other with it - nothing lingers half-up', async (t) => {
    const dir = mkTmp('tower-start-');
    const appPid = path.join(dir, 'app.pid');
    const tower = start(dir, half([], { hold: 300 }), nodeHalf(appPid));
    try {
      await t.waitFor(() => assert.ok(pidIn(appPid) > 0, 'the surviving half started'), { timeout: SPAWN_TIMEOUT });
      const pid = pidIn(appPid);
      await t.waitFor(() => assert.ok(!alive(pid), 'and ended when its sibling did'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.notStrictEqual(tower.child.exitCode, null, 'the wrapper itself ended too'), { timeout: SPAWN_TIMEOUT });
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a half that exits leaving a background child behind still ends the other', async (t) => {
    // The half's end is its own exit, not the close of its output, which lives
    // until every writer of it has closed; this stub's leftover child holds it,
    // and the other half stays up, both past the wait.
    const dir = mkTmp('tower-start-');
    const appPid = path.join(dir, 'app.pid');
    const leftPid = path.join(dir, 'left.pid');
    const tower = start(dir, leaver(leftPid, 120000), nodeHalf(appPid, 120000));
    try {
      await t.waitFor(() => assert.ok(pidIn(appPid) > 0, 'the surviving half started'), { timeout: SPAWN_TIMEOUT });
      const pid = pidIn(appPid);
      await t.waitFor(() => assert.ok(!alive(pid), 'and ended when its sibling exited'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.notStrictEqual(tower.child.exitCode, null, 'the wrapper itself ended too'), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual((await tower.done).timedOut, false, 'on its own, never by the run\'s timeout');
    } finally {
      await tower.end('SIGKILL');
      recorded([leftPid]).forEach((left) => endTree(left, 'SIGKILL'));
      cleanup(dir);
    }
  });

  test('a half that prints its last line and exits at once has that line shown', async () => {
    // The line has no newline, as a half that dies mid-line leaves it.
    const dir = mkTmp('tower-start-');
    const last = 'omega: the last line before the end';
    const tower = start(dir, HOLD, nodeCmd(`process.stdout.write(${JSON.stringify(last)});`));
    try {
      const { timedOut } = await tower.done;
      assert.strictEqual(timedOut, false, 'the run ended when its half did');
      assert.ok(tower.output().includes(last), `the half's last line was shown: ${tower.output()}`);
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('ending a half ends its whole tree - a grandchild server dies with it', { skip: skipOnWindowsTerm() }, async (t) => {
    const dir = mkTmp('tower-start-');
    const kidPid = path.join(dir, 'kid.pid');
    const tower = start(dir, HOLD, grandchild(kidPid));
    try {
      await t.waitFor(() => assert.ok(pidIn(kidPid) > 0, 'the grandchild started'), { timeout: SPAWN_TIMEOUT });
      const pid = pidIn(kidPid);
      tower.child.kill('SIGTERM');
      await t.waitFor(() => assert.ok(!alive(pid), 'and died with the tree, not orphaned'), { timeout: SPAWN_TIMEOUT });
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a signal the instant a grandchild appears ends every tree promptly, ten times over', { skip: skipOnWindowsTerm() }, async (t) => {
    // The signal goes the moment the app's grandchild records itself, while the
    // starter may still be starting a half: by the time the wrapper has
    // exited, every tree must already be gone. Both halves carry a grandchild,
    // so the case holds whichever half spawns first.
    for (let round = 1; round <= 10; round += 1) {
      const dir = mkTmp('tower-start-');
      const kids = [path.join(dir, 'api-kid.pid'), path.join(dir, 'app-kid.pid')];
      const tower = start(dir, grandchild(kids[0]), grandchild(kids[1]));
      try {
        const pid = await pidOnSight(t, kids[1]);
        tower.child.kill('SIGTERM');
        assert.ok(pid > 0, `round ${round}: the app's grandchild started`);
        await t.waitFor(() => assert.ok(tower.child.exitCode !== null || tower.child.signalCode !== null, `round ${round}: the wrapper never exited`), { timeout: SPAWN_TIMEOUT });
        assert.ok(recorded(kids).every((kid) => !alive(kid)), `round ${round}: every grandchild was gone when the wrapper exited, none orphaned`);
      } finally {
        await tower.end('SIGKILL');
        recorded(kids).forEach((kid) => endTree(kid, 'SIGKILL'));
        cleanup(dir);
      }
    }
  });

  test('a previous instance on a tower port is replaced, not collided with', async (t) => {
    // A stand-in for a leftover server: a child of this test listening on an
    // ephemeral port, handed to the wrapper as the tower's port.
    const listener = standIn(
      `const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>console.log(s.address().port));${STAYS};`);
    t.after(() => listener.end('SIGKILL'));
    await t.waitFor(() => assert.ok(listener.stdout().trim().length > 0, 'the stand-in took a port'), { timeout: SPAWN_TIMEOUT });
    const port = listener.stdout();

    const dir = mkTmp('tower-start-');
    const tower = start(dir, half([], { hold: 500 }), half([], { hold: 500 }), port.trim());
    try {
      await t.waitFor(() => assert.ok(listener.child.exitCode !== null || listener.child.signalCode !== null, 'the wrapper ended it before starting its own'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.notStrictEqual(tower.child.exitCode, null, 'and the run itself completed'), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(tower.child.exitCode, 0, 'cleanly');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a listener that ignores the polite signal is escalated, not collided with', async (t) => {
    // A TERM-resistant listener must not ride out the 5s deadline and leave the
    // fresh server dying EADDRINUSE with nothing explaining why.
    const listener = standIn(
      `process.on('SIGTERM',()=>{});const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>console.log(s.address().port));${STAYS};`);
    t.after(() => listener.end('SIGKILL'));
    await t.waitFor(() => assert.ok(listener.stdout().trim().length > 0, 'the stubborn stand-in took a port'), { timeout: SPAWN_TIMEOUT });
    const port = listener.stdout();

    const dir = mkTmp('tower-start-');
    const tower = start(dir, half([], { hold: 500 }), half([], { hold: 500 }), port.trim());
    try {
      await t.waitFor(() => assert.ok(listener.child.exitCode !== null || listener.child.signalCode !== null, 'the wrapper ended it anyway - the escalation exists'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.notStrictEqual(tower.child.exitCode, null, 'and the run completed'), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(tower.child.exitCode, 0, 'cleanly, on the freed port');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });

  test('a signal during startup is a clean exit with no error line',
    { skip: skipOnWindowsTerm() }, async (t) => {
      // The signal goes on the tower's first line, while it may still be starting
      // its halves, with no port to reclaim: the run ends cleanly and leaves no
      // half running.
      const dir = mkTmp('tower-start-');
      const halves = [path.join(dir, 'api.pid'), path.join(dir, 'app.pid')];
      const tower = start(dir, nodeHalf(halves[0]), nodeHalf(halves[1]), '');
      const out = tower.output;
      let signalled = false;
      tower.child.stdout.on('data', () => {
        if (!signalled && out().split('\n').some((line) => STARTING.test(line))) { signalled = true; tower.child.kill('SIGTERM'); }
      });
      let closed = false;
      tower.child.on('close', () => { closed = true; });
      try {
        await t.waitFor(() => assert.ok(signalled, 'the tower said it was starting'), { timeout: SPAWN_TIMEOUT });
        await t.waitFor(() => assert.ok(tower.child.exitCode !== null || tower.child.signalCode !== null, 'the wrapper ended on the signal'), { timeout: SPAWN_TIMEOUT });
        await t.waitFor(() => assert.ok(closed, 'the wrapper\'s output closed'), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(`${tower.child.exitCode}/${tower.child.signalCode}`, '0/null', 'with status 0, its own exit rather than the signal\'s');
        const errors = out().split('\n').filter((line) => line.trim() && !STARTING.test(line));
        assert.deepStrictEqual(errors, [], 'and it printed no error line, only that it was starting');
        assert.ok(recorded(halves).every((pid) => !alive(pid)), 'and left no half running');
      } finally {
        await tower.end('SIGKILL');
        cleanup(dir);
      }
    });
});
