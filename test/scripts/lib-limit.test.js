// Tests for workflow/lib/limit.js: a limiter of width 2 over jobs the case
// settles by hand, one resolving, one rejecting and one throwing as it starts,
// so no clock is read: at most two run at once, they start in the order asked,
// and a rejection or a throw frees its place. Then a width it refuses.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { limiter } = require('../../workflow/lib/limit');

// Every job's promise callback and every place freed runs before this resolves.
const settled = () => new Promise(setImmediate);

/**
 * Jobs named by `names`, each held until the case calls `release(name, value)` or
 * `fail(name, err)`; `throws` names one that throws as it starts. `started()` is
 * the order they started in, `peak()` the most running at one moment.
 */
const heldJobs = (names, throws) => {
  const live = new Set();
  const order = [];
  const ends = {};
  let peak = 0;
  const jobOf = (name) => () => {
    order.push(name);
    live.add(name);
    peak = Math.max(peak, live.size);
    if (name === throws) {
      live.delete(name);
      throw new Error(`${name} threw`);
    }
    return new Promise((resolve, reject) => {
      ends[name] = { resolve, reject };
    }).finally(() => live.delete(name));
  };
  return {
    jobs: Object.fromEntries(names.map((name) => [name, jobOf(name)])),
    release: (name, value) => ends[name].resolve(value),
    fail: (name, err) => ends[name].reject(err),
    started: () => [...order],
    peak: () => peak,
  };
};

describe('lib/limit: limiter', () => {
  test('width 2 over five jobs: two at once, started in the order asked, each next one only as a place frees, a rejection and a throw freeing theirs', async () => {
    const limited = limiter(2);
    const held = heldJobs(['a', 'b', 'c', 'd', 'e'], 'c');
    const outcomes = ['a', 'b', 'c', 'd', 'e'].map((name) => limited(held.jobs[name]).then((value) => ({ value }), (err) => ({ err: err.message })));
    await settled();
    assert.deepStrictEqual(held.started(), ['a', 'b'], 'the first two asked, no more');
    held.release('a', 'A');
    await settled();
    assert.deepStrictEqual(held.started(), ['a', 'b', 'c', 'd'], 'a\'s place to c, whose throw frees it for d');
    held.fail('b', new Error('b rejected'));
    await settled();
    assert.deepStrictEqual(held.started(), ['a', 'b', 'c', 'd', 'e'], 'b\'s rejection frees its place for e');
    held.release('d', 'D');
    held.release('e', 'E');
    assert.deepStrictEqual(await Promise.all(outcomes), [
      { value: 'A' }, { err: 'b rejected' }, { err: 'c threw' }, { value: 'D' }, { value: 'E' },
    ], 'each settles as its own job did');
    assert.strictEqual(held.peak(), 2, 'never more than two running at once');
    const after = [];
    // Each holds its place for good, so a place leaked earlier leaves the second unstarted.
    const holding = (name) => () => {
      after.push(name);
      return new Promise(() => {});
    };
    limited(holding('one'));
    limited(holding('two'));
    await settled();
    assert.deepStrictEqual(after, ['one', 'two'], 'no place leaked: two jobs asked after them all both start');
  });

  for (const width of [0, -1, 1.5, NaN, '2']) {
    test(`a width of ${String(width)} is refused with a TypeError naming it`, () => {
      assert.throws(() => limiter(width), { name: 'TypeError', message: `limiter: width must be a whole number above 0, got ${String(width)}` });
    });
  }
});
