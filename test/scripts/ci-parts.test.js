// Tests for one leg of a repo's check, .github/scripts/ci-test.js handed its part and its system's times: what each part
// runs, with how many workers, and what it leaves in its shared file. Each leg is the real script on a checkout of its own
// of a small repo on the kit's runner (test/lib/ci-leg.js); how the runner itself takes a part is test/runner-part.test.js's.

const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const {
  WATCH_MS, onAccount, says, packageOf,
} = require('../lib/runner-world');
const { skipWithoutNpm } = require('../lib/core-repo');
const {
  MINUTE, saidIn, leg, endsIn,
} = require('../lib/ci-leg');

// The path from a workspace package's folder to the root.
const UP = '../../';
const MANIFEST = { 'package.json': `${JSON.stringify({ name: 'app', private: true, workspaces: ['packages/*'], scripts: { test: 'workkit test' } })}\n` };
// The body of a case that is red where it sees what ci.yml tells ci-test.js alone.
const SEES_NONE = "assert.deepStrictEqual(Object.keys(process.env).filter((name) => name.startsWith('WORKKIT_CI_')), [], 'the leg\\'s own variables');";
// Four test files of the root's own, one of them in the serial tail, and two workspace packages.
const FILES = {
  ...MANIFEST,
  'test/a.test.js': says('a'),
  'test/b.test.js': says('b'),
  'test/c.test.js': says('c'),
  'test/d.serial.test.js': says('d', SEES_NONE),
  ...packageOf('p', { p1: says('p1', '', UP), p2: says('p2', '', UP) }),
  ...packageOf('q', { q1: says('q1', SEES_NONE, UP) }),
};

describe('ci-test.js: one leg of a check', { skip: skipWithoutNpm() }, () => {
  // By hand, the longest first and each to the part with the least so far: a, p and b open the three parts, q goes to b,
  // c to p and d to a, so each part holds 70.
  test('case 6: three parts by the kept times together run every test file and package once, each runs its own, and no test sees the leg\'s two variables', () => {
    const times = {
      'test/a.test.js': 60, 'packages/p': 50, 'test/b.test.js': 40, 'packages/q': 30, 'test/c.test.js': 20, 'test/d.serial.test.js': 10,
    };
    const parts = ['1/3', '2/3', '3/3'].map((part) => leg(FILES, part, { times: { ms: 53 * MINUTE, times } }));
    for (const { code, all } of parts) assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(parts.flatMap(({ ran }) => ran).sort(), ['a', 'b', 'c', 'd', 'p1', 'p2', 'q1'], 'each once');
    assert.deepStrictEqual(parts.map(({ ran }) => ran), [['a', 'd'], ['c', 'p1', 'p2'], ['b', 'q1']], 'each part\'s own');
  });

  // On 3 processors a run of today has two workers and a part of a cloud run six. So a and b meet, and while a watches,
  // c, which stands third, must not start.
  test('case 7: a whole leg with no times kept runs every file on the workers of today, and its shared file holds the time of each', () => {
    const files = {
      ...FILES,
      'test/a.test.js': says('a', `mark('a-ready');
  await t.waitFor(() => assert.ok(seen('b-ready'), 'b never ran beside a'), { timeout: SPAWN_TIMEOUT / 2 });
  await assert.rejects(t.waitFor(() => assert.ok(seen('c-ready')), { interval: 1, timeout: ${WATCH_MS} }), 'c started beside a and b');
  mark('a-over');`),
      'test/b.test.js': says('b', `mark('b-ready');
  await t.waitFor(() => assert.ok(seen('a-over'), 'a never ended beside b'), { timeout: SPAWN_TIMEOUT });`),
      'test/c.test.js': says('c', "mark('c-ready');"),
    };
    const { code, all, ran, ends } = leg(files, '1/1', { env: onAccount(mkTmp('runner-account-'), 3) });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ran, ['a', 'b', 'c', 'd', 'p1', 'p2', 'q1'], 'every file, once');
    const timed = endsIn(ends).filter(({ end, ms }) => end === 'green' && ms > 0).map(({ name }) => name).sort();
    assert.deepStrictEqual(timed, ['packages/p', 'packages/q', 'test/a.test.js', 'test/b.test.js', 'test/c.test.js', 'test/d.serial.test.js', 'test/p1.test.js', 'test/p2.test.js', 'test/q1.test.js']);
  });

  test('case 8: a part with no file of times, no name of one, or one it cannot read: exit 1, one line, and no test starts', () => {
    const shapes = {
      'no file': {}, 'no name': { env: { WORKKIT_CI_TIMES: undefined } }, 'a file cut off': { times: '{ "ms": 3180000, "times": { "test/a' },
    };
    for (const [name, options] of Object.entries(shapes)) {
      const res = leg(FILES, '2/3', options);
      assert.strictEqual(res.code, 1, `${name}: exit 1, got: ${res.all}`);
      assert.deepStrictEqual(res.ran, [], `${name}: nothing ran, got: ${res.all}`);
      assert.strictEqual(saidIn(res).length, 1, `${name}: one line, got: ${res.all}`);
      assert.match(saidIn(res)[0], /^ci-test: /, name);
    }
  });
});
