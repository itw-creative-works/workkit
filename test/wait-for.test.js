// Tests for a `t.waitFor` from the door (workkit-core/test) ending with its wait:
// a look still in flight when the wait times out starts no other, so the suite's
// process ends by itself, while a wait that passes and Node's callback form keep working.

const assert = require('node:assert/strict');
const { describe, test } = require('./lib/harness');
const { linesOf, failuresOf } = require('./lib/run-lists');
const { SUITE, HARNESS, MEET, mkWorld } = require('./lib/runner-world');

// Far above the scratch suites' 50 ms wait: only a process that stays open reaches it.
const FAR = { env: { WORKKIT_SUITE_TIMEOUT: '20000' } };

// `never(t, opened)` is a wait on an async look that never passes. Its first look
// fails at once; its second is held until the wait has settled, then fails too.
// `opened` is called as each look starts.
const NEVER = `
const { before, beforeEach, waitTimedOut } = require(${JSON.stringify(HARNESS)});
const never = (t, opened = () => {}) => {
  let looks = 0;
  let release;
  const settled = new Promise((resolve) => { release = resolve; });
  const wait = t.waitFor(async () => {
    looks += 1;
    opened();
    if (looks > 1) await settled;
    assert.fail('the payment never cleared');
  }, { interval: 1, timeout: 50 });
  return wait.finally(release);
};`;

// Each scratch suite, by its path, failed its one case `named` on the look's own
// message, and no file was held to the far limit.
const assertFailsAlone = (suites) => {
  const w = mkWorld();
  w.write(Object.fromEntries(Object.entries(suites).map(([rel, { body }]) => [rel, SUITE(`${NEVER}\n${body}`)])));
  const { code, output } = w.run([], FAR);
  assert.strictEqual(code, 1, `exit 1, got: ${output}`);
  const failures = failuresOf(output).split('\n').filter((line) => line.trim());
  for (const [rel, { named }] of Object.entries(suites)) {
    const own = failures.filter((line) => line.includes(rel));
    assert.strictEqual(own.length, 1, `${rel}: one failure, got: ${output}`);
    assert.ok(own[0].includes(named), `${rel}: it names ${named}, got: ${own[0]}`);
    assert.ok(own[0].includes('the payment never cleared'), `${rel}: it holds the look's message, got: ${own[0]}`);
  }
  assert.doesNotMatch(output, /timed out after/, `no file ran to its limit, got: ${output}`);
};

describe('t.waitFor from the door', () => {
  test('a case whose look is in flight when its wait times out fails on the look, and the run ends by itself', () => {
    assertFailsAlone({
      'test/case.test.js': { named: 'pays', body: "test('pays', async (t) => { await never(t); });" },
    });
  });

  test('so does the same wait in a subtest, in a beforeEach and in a top-level before', () => {
    assertFailsAlone({
      'test/subtest.test.js': { named: 'pays › by card', body: "test('pays', async (t) => { await t.test('by card', async (sub) => { await never(sub); }); });" },
      'test/each.test.js': { named: 'pays', body: "beforeEach(async (t) => { await never(t); });\ntest('pays', () => {});" },
      'test/before.test.js': { named: 'pays', body: "before(async (t) => { await never(t); });\ntest('pays', () => {});" },
    });
  });

  // Alone in its file, so no other case or hook of the door's has readied the context.
  test('so does the same wait in a file whose only case is test.only', () => {
    assertFailsAlone({
      'test/only.test.js': { named: 'pays', body: "test.only('pays', async (t) => { await never(t); });" },
    });
  });

  test('a negative wait on an async look passes, the run ends by itself, and no look starts after the wait settled', () => {
    const w = mkWorld();
    w.write({
      'test/negative.test.js': SUITE(`${MEET}${NEVER}
test('never pays', async (t) => {
  let over = false;
  await assert.rejects(never(t, () => { if (over) mark('late.txt', 'a look\\n'); }), waitTimedOut);
  over = true;
});`),
    });
    const { code, output } = w.run([], FAR);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(w.read('late.txt'), null, 'no look started once the wait had settled');
  });

  test('an async look that fails twice and then passes resolves the wait to its value', () => {
    const w = mkWorld();
    w.write({
      'test/passes.test.js': SUITE(`
test('pays on the third look', async (t) => {
  let looks = 0;
  const paid = await t.waitFor(async () => {
    looks += 1;
    assert.ok(looks > 2, 'not paid yet');
    return { status: 'paid', looks };
  }, { timeout: SPAWN_TIMEOUT });
  assert.deepStrictEqual(paid, { status: 'paid', looks: 3 });
});`),
    });
    const { code, output } = w.run([]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(linesOf(output).some((line) => line.startsWith('1 passed, 0 failed')), `the case passed, got: ${output}`);
  });

  test('a callback-form case and hooks each hold what follows them until their callback', () => {
    const w = mkWorld();
    w.write({
      'test/callback.test.js': SUITE(`${MEET}
const { before, after, beforeEach, afterEach } = require(${JSON.stringify(HARNESS)});
const step = (name) => (t, done) => {
  mark('steps.txt', name + ' starts\\n');
  setImmediate(() => { mark('steps.txt', name + ' calls back\\n'); done(); });
};
before(step('before'));
beforeEach(step('beforeEach'));
afterEach(step('afterEach'));
after(step('after'));
test('pays', step('case'));`),
    });
    const { code, output } = w.run([]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual((w.read('steps.txt') ?? '').trim().split('\n'), [
      'before starts', 'before calls back',
      'beforeEach starts', 'beforeEach calls back',
      'case starts', 'case calls back',
      'afterEach starts', 'afterEach calls back',
      'after starts', 'after calls back',
    ], `each step ended through its callback before the next began, got: ${output}`);
  });
});
