// Tests for workflow/lib/bounded.js: a program run to its end or to its bound,
// its streams kept apart and together, the whole tree ended at the bound, and a
// command that cannot start. Each program is a small node stand-in. Then the
// rule every millisecond variable is read by, msOf, and the gh bound through it.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, alive, pidIn, SPAWN_TIMEOUT,
} = require('../lib/harness');
const { jsPath } = require('../lib/platform');
const { bounded, msOf, ghTimeout } = require('../../workflow/lib/bounded');
const { ACCEPTED, REFUSED } = require('../lib/ms-values');
const { STAYS } = require('../lib/supervise');

// The stand-in's module, named apart from the import shape so run-home's check never reads it as this file's own.
const CP = 'child_process';

/** A node stand-in at `<dir>/<name>.js` holding `lines`. */
const program = (dir, name, lines) => {
  const file = path.join(dir, `${name}.js`);
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
};

describe('bounded', () => {
  test('a program that ends: its code, each stream alone, both together, not timed out', async () => {
    const dir = mkTmp('lib-bounded-');
    const file = program(dir, 'ends', [
      "process.stdout.write('the out line\\n');",
      "process.stderr.write('the err line\\n');",
      'process.exitCode = 3;',
    ]);
    const res = await bounded(process.execPath, [file], { bound: 60000 });
    assert.strictEqual(res.status, 3, `its own code, got: ${JSON.stringify(res)}`);
    assert.strictEqual(res.stdout, 'the out line\n', 'stdout alone');
    assert.strictEqual(res.stderr, 'the err line\n', 'stderr alone');
    assert.strictEqual(res.output.includes('the out line\n') && res.output.includes('the err line\n'), true, `output holds both, got: ${JSON.stringify(res.output)}`);
    assert.strictEqual(res.timedOut, false, 'not timed out');
  });

  test('a program that outlives the bound, with a child that would too: 124, timed out, and the whole tree ended', async (t) => {
    const dir = mkTmp('lib-bounded-');
    const parentPid = path.join(dir, 'parent.pid');
    const childPid = path.join(dir, 'child.pid');
    const child = program(dir, 'child', [
      `require('fs').writeFileSync(${jsPath(childPid)}, String(process.pid));`,
      `${STAYS};`,
    ]);
    const parent = program(dir, 'parent', [
      `require('fs').writeFileSync(${jsPath(parentPid)}, String(process.pid));`,
      `require(${JSON.stringify(CP)}).spawn(process.execPath, [${jsPath(child)}], { stdio: 'ignore' });`,
      `${STAYS};`,
    ]);
    const res = await bounded(process.execPath, [parent], { bound: 3000 });
    assert.strictEqual(res.status, 124, `the bound's code, got: ${JSON.stringify(res)}`);
    assert.strictEqual(res.timedOut, true, 'timed out');
    const pids = [pidIn(parentPid), pidIn(childPid)];
    assert.strictEqual(pids.every((pid) => pid > 0), true, `both started before the bound, got: ${pids}`);
    await t.waitFor(() => assert.ok(pids.every((pid) => !alive(pid)), `the program and its child are both gone: ${pids.filter(alive)}`), { timeout: SPAWN_TIMEOUT });
  });

  test('no usable bound: a TypeError naming the value, before anything is started', async () => {
    const dir = mkTmp('lib-bounded-');
    const marker = path.join(dir, 'started');
    const file = program(dir, 'marks', [`require('fs').writeFileSync(${jsPath(marker)}, '');`]);
    for (const [what, options, shown] of [
      ['left out', {}, 'undefined'],
      ['0', { bound: 0 }, '0'],
      ['negative', { bound: -5 }, '-5'],
      ['NaN', { bound: NaN }, 'NaN'],
      ['a string', { bound: '1000' }, '1000'],
    ]) {
      await assert.rejects(
        async () => bounded(process.execPath, [file], options),
        { name: 'TypeError', message: `bounded: bound must be a positive number of milliseconds, got ${shown}` },
        `${what}: a TypeError naming the value`,
      );
    }
    assert.strictEqual(fs.existsSync(marker), false, 'the program never ran');
  });

  test('a command that does not exist: 127, and the command named with the reason in stderr and output', async () => {
    const command = 'lib-bounded-no-such-command';
    const res = await bounded(command, [], { bound: 60000 });
    assert.strictEqual(res.status, 127, `127, got: ${JSON.stringify(res)}`);
    assert.strictEqual(res.stderr.startsWith(`${command}: `) && res.stderr.trim().length > `${command}:`.length, true, `stderr names the command and the reason, got: ${JSON.stringify(res.stderr)}`);
    assert.strictEqual(res.output.includes(res.stderr.trim()), true, `and output holds the same line, got: ${JSON.stringify(res.output)}`);
  });
});

describe('msOf', () => {
  test('WORKKIT_X unset answers the fallback 5000; 1000, 1_800_000 and 2147483647 answer 1000, 1800000 and 2147483647', () => {
    assert.strictEqual(msOf({}, 'WORKKIT_X', 5000), 5000, 'unset');
    for (const [value, ms] of ACCEPTED) {
      assert.strictEqual(msOf({ WORKKIT_X: value }, 'WORKKIT_X', 5000), ms, JSON.stringify(value));
    }
  });

  test('WORKKIT_X of 10s, 1.5, 0, 010, 0_10, 1e6, -5, 1__0, _10, 2147483648, abc and empty each throws the line naming it and the value, never the default', () => {
    for (const [value, shown] of REFUSED) {
      assert.throws(
        () => msOf({ WORKKIT_X: value }, 'WORKKIT_X', 5000),
        { message: `WORKKIT_X must be a positive whole number of milliseconds, got ${shown}` },
        JSON.stringify(value),
      );
    }
  });

  test('case 44: ghTimeout with a fallback of 5000 beside one with none: 5000 and 10000 unset, 700 for both as set, and 0 and abc refused by both', () => {
    const both = (env) => [() => ghTimeout(env, 5000), () => ghTimeout(env)];
    const answers = (env) => both(env).map((read) => read());
    assert.deepStrictEqual(answers({}), [5000, 10000], 'unset');
    assert.deepStrictEqual(answers({ WORKKIT_GH_TIMEOUT: '700' }), [700, 700], '700');
    for (const value of ['0', 'abc']) {
      for (const read of both({ WORKKIT_GH_TIMEOUT: value })) {
        assert.throws(read, { message: `WORKKIT_GH_TIMEOUT must be a positive whole number of milliseconds, got ${value}` }, value);
      }
    }
  });
});
