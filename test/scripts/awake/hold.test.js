// Tests for workflow/awake/hold.js, the one function everything that needs the computer awake asks: what an ask
// writes and answers, the ask turned off and on a system with none, the ask of a program in any language
// through `awake.js hold --json`, and the hold a long-running program looks after by itself (keepHeld).
// The manager it starts is manager.test.js's; the machine folder of each case is test/lib/awake-world.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, after, run, start, waitTimedOut, SPAWN_TIMEOUT, CASE_TIMEOUT,
} = require('../../lib/harness');
const {
  gitPath, jsPath, stubToolJs, handOverJs,
} = require('../../lib/platform');
const { ended } = require('../../lib/supervise');
const {
  LOOK_MS, skipWithoutKeeper, mkWorld, noneLeft, idle, ask, named, recordOf, idsIn, managerOf, runOf, looked, kept, endHard,
} = require('../../lib/awake-world');

const HOLD_JS = require.resolve('../../../workflow/awake/hold');
const AWAKE_JS = path.join(path.dirname(HOLD_JS), 'awake.js');
const HELD = { held: true, isSupported: true, why: null };

const skip = skipWithoutKeeper();

after((t) => noneLeft(t));

describe('holdAwake: what an ask writes and answers', { skip }, () => {
  test('case 20: the same ask twice is one hold with its first time; the same id from another program is a new one', async (t) => {
    const w = mkWorld(t);
    const [first, second] = [idle(t), idle(t)];
    const hold = { id: 'chat', what: 'Chat' };
    assert.deepStrictEqual(await ask(w, hold, first), HELD);
    const asked = recordOf(w, 'chat');
    assert.deepStrictEqual({ id: asked.id, what: asked.what, owner: asked.owner }, { ...hold, owner: runOf(w, first.pid) });
    await kept(t, w);
    assert.deepStrictEqual(await ask(w, hold, first), HELD);
    assert.deepStrictEqual([idsIn(w), recordOf(w, 'chat')], [['chat'], asked]);
    assert.deepStrictEqual(await ask(w, hold, second), HELD);
    const taken = recordOf(w, 'chat');
    assert.deepStrictEqual([idsIn(w), taken.owner], [['chat'], runOf(w, second.pid)]);
    assert.ok(taken.since > asked.since, 'asked anew');
  });

  test('case 22: a user folder it cannot write: held is false, why names the folder, and nothing throws', async (t) => {
    const w = mkWorld(t);
    const file = path.join(w.dir, 'a-file');
    fs.writeFileSync(file, '');
    const userDir = path.join(file, '.workkit');
    const { why, ...answer } = await ask({ ...w, env: { ...w.env, WORKKIT_USER_DIR: userDir } }, { id: 'chat', what: 'Chat' }, idle(t));
    assert.deepStrictEqual(answer, { held: false, isSupported: true });
    assert.ok(gitPath(String(why)).includes(gitPath(userDir)), `why names the folder, got: ${why}`);
  });

  test('case 23: awake.js hold --json: the hold belongs to the program that started it, and the answer is printed as JSON, exit 0', async (t) => {
    const w = mkWorld(t);
    const res = run(process.execPath, [AWAKE_JS, 'hold', '--json', JSON.stringify({ holds: [{ id: 'chat', what: 'Chat', screen: true }] })], { env: w.env });
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.deepStrictEqual(JSON.parse(res.stdout), HELD);
    assert.strictEqual(recordOf(w, 'chat').owner, runOf(w, process.pid));
    await kept(t, w, { screen: true });
  });

  test('the first node on PATH a program that starts the real one and waits: the hold belongs to the chat that asked, and stands once that program has ended', async (t) => {
    const w = mkWorld(t);
    // This test's own process is the chat: Claude Code keeps a session file for it, and none for the stand-in.
    named(w, process.pid, 'Fix the login page');
    stubToolJs(w.bin, 'node', handOverJs(process.execPath));
    const res = run('node', [AWAKE_JS, 'hold', '--json', JSON.stringify({ holds: [{ id: 'chat', what: 'Chat' }] })], { env: w.env });
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.deepStrictEqual(JSON.parse(res.stdout), HELD);
    assert.strictEqual(recordOf(w, 'chat')?.owner, runOf(w, process.pid));
    await kept(t, w);
    await looked(t, w);
    assert.deepStrictEqual(idsIn(w), ['chat']);
  });
});

describe('holdAwake: where nothing is held', () => {
  // The platform is set before the module loads, so it stands however the module reads it.
  const asLinux = "Object.defineProperty(process, 'platform', { value: 'linux' });";
  for (const [where, before, vars] of [['WORKKIT_AWAKE=off', '', { WORKKIT_AWAKE: 'off' }], ['Linux', asLinux, {}]]) {
    test(`case 21: ${where}: the ask answers that nothing is held and gives no reason, with no file written and no manager started`, async (t) => {
      const w = mkWorld(t, vars);
      const script = `${before}\nrequire(${jsPath(HOLD_JS)}).holdAwake([{ id: 'chat', what: 'Chat' }]).then((answer) => process.stdout.write(JSON.stringify(answer)));`;
      const res = run(process.execPath, ['-e', script], { env: w.env });
      assert.deepStrictEqual(JSON.parse(res.stdout), { held: false, isSupported: false, why: null }, `stderr: ${res.stderr}`);
      await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(w.awake)), { interval: 10, timeout: 3 * LOOK_MS }), waitTimedOut,
        'no hold, no record and no lock of a manager');
    });
  }
});

describe('keepHeld: the hold of a program that runs long', { skip }, () => {
  test('case 50: the manager ended hard with nobody else asking: a new one holds it by itself; let go, it leaves the list and the program ends', async (t) => {
    const w = mkWorld(t);
    const go = path.join(w.dir, 'go');
    // It says what its own hold's file holds once let go, since the manager takes the hold of an ended program off too.
    const program = start(process.execPath, ['-e', [
      "const fs = require('fs');",
      `require(${jsPath(HOLD_JS)}).keepHeld({ what: 'My backup' }).then(({ letGo, ...answer }) => {`,
      '  const looks = setInterval(async () => {',
      `    if (!fs.existsSync(${jsPath(go)})) return;`,
      '    clearInterval(looks);',
      '    await letGo();',
      `    const left = fs.statSync(${jsPath(w.holds)} + '/run-' + process.pid + '.json', { throwIfNoEntry: false })?.size ?? 0;`,
      '    console.log(JSON.stringify({ answer, left }));',
      '  }, 20);',
      '});',
    ].join('\n')], { env: w.env, timeout: CASE_TIMEOUT });
    t.after(() => program.end('SIGKILL'));
    const id = `run-${program.pid}`;
    const { pid } = await kept(t, w);
    assert.deepStrictEqual([idsIn(w), recordOf(w, id).owner], [[id], runOf(w, program.pid)], 'the hold is named for its program');
    await endHard(t, w, pid);
    const next = await kept(t, w);
    await looked(t, w);
    assert.deepStrictEqual([idsIn(w), managerOf(w)], [[id], next.pid]);
    fs.writeFileSync(go, '');
    await t.waitFor(() => assert.ok(ended(program.child), 'the program ended by itself'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual((await program.done).status, 0, `stderr: ${program.stderr()}`);
    assert.deepStrictEqual(JSON.parse(program.stdout()), { answer: HELD, left: 0 });
    await t.waitFor(() => assert.strictEqual(managerOf(w), null), { timeout: SPAWN_TIMEOUT });
  });
});
