// Tests for the door, packages/core/test/index.js: Node's own `describe` and `mock` handed out
// untouched, the hooks the door's, `test` and `it` behind the case timeout with the door's
// todo and only forms and Node's skip, `needs` and `noDisplay` as skip values, `waitTimedOut` reading a wait's rejection,
// every concern's export behind the one require, a suite on that require run by file and under the runner,
// and a bad `suiteTimeout` call failing a suite run by file.

const fs = require('fs');
const path = require('path');
const nodeTest = require('node:test');
const assert = require('node:assert/strict');
const { stripVTControlCharacters } = require('util');
const door = require('./lib/harness');
const { IS_WINDOWS, NO_EXEC_BIT, stubToolJs } = require('./lib/platform');
const { aloneEnv } = require('./lib/alone-env');
const { savedEnv } = require('./lib/under-env');
const { listsOf, marksOf } = require('./lib/run-lists');

const { describe, test, mkTmp, run, needs } = door;

const CORE_TEST = path.join(__dirname, '..', 'packages', 'core', 'test');
const KIT_LIB = path.join(CORE_TEST, 'lib');
const ENTRY = path.join(CORE_TEST, 'index.js');
const CASES = path.join(KIT_LIB, 'cases.js');
const RUNNER = path.join(CORE_TEST, 'run.js');
const BIN = path.join(CORE_TEST, '..', 'bin', 'workkit.js');
const CONCERNS = ['process', 'scratch', 'seed', 'suites', 'log', 'spawn'];
const NODE_WORDS = ['describe', 'mock'];
const DOOR_HOOKS = ['before', 'after', 'beforeEach', 'afterEach'];
// The own keys of `test` and `it` that are the door's: each hands a case or hook function on.
const DOOR_KEYS = [...DOOR_HOOKS, 'only', 'todo', 'expectFailure'];

// A suite on the one require alone, reaching a scratch folder, the wait's timeout
// and a child run through it, its checks Node's own: three cases that pass.
const ONE_REQUIRE = `
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, run, SPAWN_TIMEOUT } = require('./lib/harness');
describe('the one require', () => {
  test('a scratch folder and a wait', async (t) => {
    const file = path.join(mkTmp('one-'), 'mark');
    fs.writeFileSync(file, 'x');
    await t.waitFor(() => assert.ok(fs.existsSync(file), 'the mark is seen'), { timeout: SPAWN_TIMEOUT });
  });
  test('a child run', () => {
    assert.strictEqual(run(process.execPath, ['-e', 'process.stdout.write("hi")']).stdout, 'hi', 'the child spoke');
  });
  test('a third case', () => {});
});
`;

// Two cases that never end, through `test` and `it` given a 200 ms limit by the wrap's
// seam; the after hook clears what holds them open, so the file exits once both fail.
const NEVER_ENDS = `
const { test, it, after } = require('node:test');
const { withCaseTimeout } = require(${JSON.stringify(CASES)});
const handles = [];
after(() => { for (const handle of handles) clearInterval(handle); });
withCaseTimeout(test, 200)('never ends through test', () => new Promise(() => { handles.push(setInterval(() => {}, 1000)); }));
withCaseTimeout(it, 200)('never ends through it', () => new Promise(() => { handles.push(setInterval(() => {}, 1000)); }));
`;

// A suite whose top level makes `calls` on the door's suiteTimeout, then one case.
const TIMED = (...calls) => `
const { test, suiteTimeout } = require('./lib/harness');
${calls.join('\n')}
test('a timed case', () => {});
`;

// A case through the door that states its own 500 ms limit and runs for a second.
const OWN_LIMIT = `
const { test } = require(${JSON.stringify(ENTRY)});
test('runs a second', { timeout: 500 }, () => require('node:timers/promises').setTimeout(1000));
`;

// The skip and todo forms of the door's `test` and `it`: a skip body throws if it runs,
// and a todo body runs and throws, which Node reports as a todo, never a failure.
const SKIP_TODO = `
const { test, it } = require(${JSON.stringify(ENTRY)});
test.skip('skipped by test.skip', () => { throw new Error('test.skip ran its body'); });
it.skip('skipped by it.skip', () => { throw new Error('it.skip ran its body'); });
test.todo('todo by test.todo', () => { throw new Error('a todo failure'); });
it.todo('todo by it.todo');
`;

// The only forms of the door's `test` and `it` beside a case not marked only that fails if it ran.
const ONLY = `
const { test, it } = require(${JSON.stringify(ENTRY)});
test.only('only by test.only', () => {});
it.only('only by it.only', () => {});
test('not marked only', () => { throw new Error('ran without only'); });
`;

// The door loaded over spies standing in for node:test's `test` and `it`, then one case
// through each of its words: prints what options each spy was handed.
const SPIED = `
const nodeTest = require('node:test');
const calls = [];
const spy = (word) => (...args) => { calls.push({ word, options: args.find((arg) => arg !== null && typeof arg === 'object') }); };
nodeTest.test = spy('test');
nodeTest.it = spy('it');
require('node:module').syncBuiltinESMExports();
const door = require(${JSON.stringify(ENTRY)});
door.test('through test', () => {});
door.it('through it', () => {});
console.log(JSON.stringify(calls));
`;

// A suite whose one describe takes needs() over `tools` as its skip value, and a sibling.
const NEEDING = (...tools) => `
const { describe, test, needs } = require('./lib/harness');
describe('needy', { skip: needs(${tools.map((tool) => JSON.stringify(tool)).join(', ')}) }, () => {
  test('the needing case', () => { throw new Error('the needing case ran'); });
});
`;
const NEEDY = NEEDING('no-such-tool-here');
const PLAIN = `
const { test } = require('./lib/harness');
test('the plain case', () => {});
`;
// A suite whose one describe needs node, a tool every machine running it has.
const PRESENT = `
const { describe, test, needs } = require('./lib/harness');
describe('present', { skip: needs('node') }, () => {
  test('the present case', () => {});
});
`;

// This process's env for a child in a cloud session, CLAUDE_CODE_REMOTE set to `remote`,
// or outside one when `remote` is null, the variable gone; `extra` over it.
const sessionEnv = (remote, extra = {}) => {
  const env = aloneEnv(extra);
  delete env.CLAUDE_CODE_REMOTE;
  return remote === null ? env : { ...env, CLAUDE_CODE_REMOTE: remote };
};

// node with `args` from `cwd`, a run of its own under `env`: its exit and both streams, colours stripped.
const node = (cwd, args, env = aloneEnv()) => {
  const res = run(process.execPath, args, { cwd, env });
  return { code: res.status, output: stripVTControlCharacters(res.output) };
};

// needs(...args) called in a child node under `env`: what it returned, or the name and message it threw.
const needsIn = (env, args) => {
  const probe = `const { needs } = require(${JSON.stringify(ENTRY)});
try { console.log(JSON.stringify({ returned: needs(...${JSON.stringify(args)}) })); }
catch (error) { console.log(JSON.stringify({ threw: error.name, message: error.message })); }`;
  const { code, output } = node(mkTmp('needs-probe-'), ['-e', probe], env);
  assert.strictEqual(code, 0, `the probe ran, got:\n${output}`);
  return JSON.parse(output.trim().split(/\r?\n/).pop());
};

// The suite file `name` of a repo run by node alone under `env`.
const byFile = (root, name, env) => node(root, [path.join('test', name)], env);

// The fixture `source` written to a scratch folder and run by file on Node's TAP reporter, after `flags`.
const tapRun = (source, flags = []) => {
  const dir = mkTmp('door-');
  fs.writeFileSync(path.join(dir, 'fixture.test.js'), source);
  return node(dir, [...flags, '--test-reporter=tap', 'fixture.test.js']);
};

// The top-level result lines of a TAP run, the duration-free part of each.
const results = (output) => output.split(/\r?\n/).filter((l) => /^(not )?ok \d+ - /.test(l));

// A scratch git repo whose test/ holds the door's re-export and `suites`, file name to source.
const mkRepo = (suites) => {
  const root = mkTmp('door-repo-');
  run('git', ['init', '-q'], { cwd: root });
  fs.mkdirSync(path.join(root, 'test', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(root, 'test', 'lib', 'harness.js'), `module.exports = require(${JSON.stringify(ENTRY)});\n`);
  for (const [name, source] of Object.entries(suites)) fs.writeFileSync(path.join(root, 'test', name), source);
  return root;
};

describe('harness: Node\'s own words', () => {
  test('describe and mock from the door are node:test\'s own; before, after, beforeEach and afterEach are the door\'s', () => {
    for (const word of NODE_WORDS) assert.strictEqual(door[word], nodeTest[word], `${word} is node:test's own`);
    for (const word of DOOR_HOOKS) {
      assert.strictEqual(typeof door[word], 'function', `${word} is a function`);
      assert.notStrictEqual(door[word], nodeTest[word], `${word} is the door's, not node:test's`);
    }
  });

  test('a case through the seam that states no timeout and never ends fails as timed out at the seam\'s limit, through test and it', () => {
    const { code, output } = tapRun(NEVER_ENDS);
    assert.strictEqual(code, 1, `the file fails, got:\n${output}`);
    assert.deepStrictEqual(results(output), ['not ok 1 - never ends through test', 'not ok 2 - never ends through it']);
    assert.strictEqual(output.split(/\r?\n/).filter((l) => l.includes('test timed out after 200ms')).length, 2, `both name the timeout, got:\n${output}`);
  });

  test('a case through the door that states { timeout: 500 } and runs a second fails at 500 ms, not at the default', () => {
    const { code, output } = tapRun(OWN_LIMIT);
    assert.strictEqual(code, 1, `the file fails, got:\n${output}`);
    assert.deepStrictEqual(results(output), ['not ok 1 - runs a second']);
    assert.ok(output.includes('test timed out after 500ms'), 'the failure names its own limit');
  });

  test('test.skip, it.skip, test.todo and it.todo through the door skip and mark todo as Node does, the run green', () => {
    const { code, output } = tapRun(SKIP_TODO);
    assert.strictEqual(code, 0, `the file passes, got:\n${output}`);
    assert.deepStrictEqual(results(output), [
      'ok 1 - skipped by test.skip # SKIP',
      'ok 2 - skipped by it.skip # SKIP',
      'not ok 3 - todo by test.todo # TODO',
      'ok 4 - todo by it.todo # TODO',
    ]);
    assert.doesNotMatch(output, /\.skip ran its body/, 'no skipped body ran');
  });

  test('test.only and it.only through the door, under --test-only, run alone', () => {
    const { code, output } = tapRun(ONLY, ['--test-only']);
    assert.strictEqual(code, 0, `the file passes, got:\n${output}`);
    assert.deepStrictEqual(results(output), ['ok 1 - only by test.only', 'ok 2 - only by it.only']);
    assert.ok(!output.includes('ran without only'), 'the case not marked only never ran');
  });

  test('a case through the door\'s test and it that states no timeout hands Node 120000 ms, the door\'s CASE_TIMEOUT', () => {
    const dir = mkTmp('door-spied-');
    fs.writeFileSync(path.join(dir, 'spied.js'), SPIED);
    const { code, output } = node(dir, ['spied.js']);
    assert.strictEqual(code, 0, `the probe ran, got:\n${output}`);
    assert.deepStrictEqual(JSON.parse(output.trim().split(/\r?\n/).pop()), [
      { word: 'test', options: { timeout: 120000 } },
      { word: 'it', options: { timeout: 120000 } },
    ]);
    assert.strictEqual(door.CASE_TIMEOUT, 120000, 'the default is the door\'s CASE_TIMEOUT');
  });

  // A getter of Node's may build a new object per read, so the descriptors are compared, not the reads.
  test('the door\'s test and it carry every own key of node:test\'s: the four hooks, only, todo and expectFailure the door\'s, each other Node\'s own getter or value', () => {
    for (const word of ['test', 'it']) {
      assert.deepStrictEqual(Object.keys(door[word]).sort(), Object.keys(nodeTest[word]).sort(), `${word}: the same own keys`);
      for (const key of Object.keys(nodeTest[word])) {
        const node = Object.getOwnPropertyDescriptor(nodeTest[word], key);
        const carried = Object.getOwnPropertyDescriptor(door[word], key);
        if (DOOR_KEYS.includes(key)) {
          assert.strictEqual(typeof door[word][key], 'function', `${word}.${key}: a function`);
          assert.notStrictEqual(door[word][key], nodeTest[word][key], `${word}.${key}: the door's, not node:test's`);
        } else if (node.get) assert.strictEqual(carried.get, node.get, `${word}.${key}: Node's own getter`);
        else assert.strictEqual(carried.value, node.value, `${word}.${key}: Node's own value`);
      }
    }
    assert.strictEqual(typeof door.test.mock.fn, 'function', 'test.mock.fn through the door');
  });
});

describe('harness: the one entry', () => {
  test('the entry exposes every export of process, scratch, seed, suites, log and spawn', () => {
    const entry = new Set(Object.keys(door));
    const missing = CONCERNS
      .flatMap((name) => Object.keys(require(path.join(KIT_LIB, `${name}.js`))).sort().map((key) => `${name}.${key}`))
      .filter((named) => !entry.has(named.slice(named.indexOf('.') + 1)));
    assert.deepStrictEqual(missing, [], 'every concern export reachable through the one require');
  });

  test('a suite on the one require alone runs by file and under the runner with the same totals', () => {
    const root = mkRepo({ 'one.test.js': ONE_REQUIRE });
    const alone = node(root, ['--test-reporter=tap', path.join('test', 'one.test.js')]);
    assert.strictEqual(alone.code, 0, `by file exits 0, got:\n${alone.output}`);
    assert.match(alone.output, /^# pass 3$/m, 'by file, three passes');
    assert.match(alone.output, /^# fail 0$/m, 'by file, no failure');
    const pooled = node(root, [RUNNER]);
    assert.strictEqual(pooled.code, 0, `under the runner exits 0, got:\n${pooled.output}`);
    assert.deepStrictEqual(marksOf(pooled.output).map((mark) => mark[0]), ['✓', '✓', '✓'], `under the runner, the same three, got:\n${pooled.output}`);
    assert.ok(pooled.output.includes('3 passed, 0 failed'), 'the runner\'s totals agree');
  });
});

describe('harness: suiteTimeout by file', () => {
  test('a suite calling suiteTimeout(0) run by file exits 1 with the value\'s line', () => {
    const root = mkRepo({ 'zero.test.js': TIMED('suiteTimeout(0);') });
    const { code, output } = byFile(root, 'zero.test.js');
    assert.strictEqual(code, 1, `exit 1, got:\n${output}`);
    assert.ok(output.includes('suiteTimeout must be a positive whole number of milliseconds, got 0'), `the value's line, got:\n${output}`);
  });

  test('a suite calling suiteTimeout(30_000) twice run by file exits 1 with the once line', () => {
    const root = mkRepo({ 'twice.test.js': TIMED('suiteTimeout(30_000);', 'suiteTimeout(30_000);') });
    const { code, output } = byFile(root, 'twice.test.js');
    assert.strictEqual(code, 1, `exit 1, got:\n${output}`);
    assert.ok(output.includes('suiteTimeout() is called once'), `the once line, got:\n${output}`);
  });
});

describe('harness: noDisplay', () => {
  const NO_DISPLAY = 'no display to open a window in: DISPLAY and WAYLAND_DISPLAY are unset';

  test('linux with neither DISPLAY nor WAYLAND_DISPLAY set answers the reason', () => {
    assert.strictEqual(door.noDisplay({ platform: 'linux', env: {} }), NO_DISPLAY);
  });

  test('linux with DISPLAY set answers false', () => {
    assert.strictEqual(door.noDisplay({ platform: 'linux', env: { DISPLAY: ':0' } }), false);
  });

  test('linux with WAYLAND_DISPLAY set answers false', () => {
    assert.strictEqual(door.noDisplay({ platform: 'linux', env: { WAYLAND_DISPLAY: 'wayland-0' } }), false);
  });

  test('linux with DISPLAY empty and no WAYLAND_DISPLAY answers the reason', () => {
    assert.strictEqual(door.noDisplay({ platform: 'linux', env: { DISPLAY: '' } }), NO_DISPLAY);
  });

  test('darwin and win32 with neither variable set answer false', () => {
    for (const platform of ['darwin', 'win32']) {
      assert.strictEqual(door.noDisplay({ platform, env: {} }), false, platform);
    }
  });

  test('with no argument it reads this process', () => {
    const restore = savedEnv(['DISPLAY', 'WAYLAND_DISPLAY']);
    try {
      process.env.DISPLAY = ':0';
      delete process.env.WAYLAND_DISPLAY;
      assert.strictEqual(door.noDisplay(), false);
      delete process.env.DISPLAY;
      assert.strictEqual(door.noDisplay(), process.platform === 'linux' ? NO_DISPLAY : false);
    } finally {
      restore();
    }
  });
});

describe('harness: waitTimedOut', () => {
  test('a t.waitFor whose asserting condition never holds rejects as timed out', async (t) => {
    await assert.rejects(t.waitFor(() => assert.ok(false, 'never holds'), { interval: 1, timeout: 100 }), (err) => door.waitTimedOut(err), 'an assertion that never held');
  });

  test('a t.waitFor whose condition threw another error at every look does not', async (t) => {
    const missing = path.join(mkTmp('timed-out-'), 'never-written');
    await assert.rejects(t.waitFor(() => fs.readFileSync(missing), { interval: 1, timeout: 100 }), (err) => !door.waitTimedOut(err), 'a missing file is a broken check, never a timed-out wait');
  });
});

describe('harness: needs', () => {
  test('needs(\'node\') is false', () => {
    assert.strictEqual(needs('node'), false);
  });

  test('outside a cloud session, a suite whose describe needs a missing tool fails by file: exit 1, the error naming the tool as not installed, its case never run', () => {
    const root = mkRepo({ 'needy.test.js': NEEDY });
    const { code, output } = byFile(root, 'needy.test.js', sessionEnv(null));
    assert.strictEqual(code, 1, `exit 1, got:\n${output}`);
    assert.ok(output.split(/\r?\n/).includes('Error: needs no-such-tool-here, not installed'), `the error line, got:\n${output}`);
    assert.ok(!output.includes('the needing case ran'), 'the needing case never ran');
  });

  test('outside a cloud session, the kit runner lists that suite as load <suite> with the message, exit 1, no pass counted', () => {
    const root = mkRepo({ 'needy.test.js': NEEDY });
    const { code, output } = node(root, [BIN, 'test'], sessionEnv(null));
    assert.strictEqual(code, 1, `exit 1, got:\n${output}`);
    assert.match(output, /^0 passed, 1 failed/m, 'no pass, the one failure');
    assert.ok(listsOf(output).includes('  - load test/needy.test.js: needs no-such-tool-here, not installed'), `the load failure with the message, got:\n${output}`);
  });

  test('CLAUDE_CODE_REMOTE set to 1, false or empty is no cloud session: the suite fails by file as outside one', () => {
    const root = mkRepo({ 'needy.test.js': NEEDY });
    for (const remote of ['1', 'false', '']) {
      const { code, output } = byFile(root, 'needy.test.js', sessionEnv(remote));
      assert.strictEqual(code, 1, `CLAUDE_CODE_REMOTE=${JSON.stringify(remote)}: exit 1, got:\n${output}`);
      assert.ok(output.split(/\r?\n/).includes('Error: needs no-such-tool-here, not installed'), `CLAUDE_CODE_REMOTE=${JSON.stringify(remote)}: the error line, got:\n${output}`);
    }
  });

  test('two missing tools, one given twice, beside a present one: the error and the skip reason list both once, in the order given', () => {
    const args = ['no-such-tool-b', 'node', 'no-such-tool-a', 'no-such-tool-b'];
    assert.deepStrictEqual(needsIn(sessionEnv(null), args), { threw: 'Error', message: 'needs no-such-tool-b, no-such-tool-a, not installed' }, 'outside a cloud session');
    assert.deepStrictEqual(needsIn(sessionEnv('true'), args), { returned: 'needs no-such-tool-b, no-such-tool-a' }, 'in a cloud session');
  });

  test('needs with no argument or a non-string one throws its TypeError', () => {
    for (const args of [[], [42], ['node', 42]]) {
      assert.throws(() => door.needs(...args), TypeError, `needs(${args.map((a) => JSON.stringify(a)).join(', ')})`);
    }
  });

  test('a file of the tool\'s name on PATH without the executable bit is not the command', { skip: IS_WINDOWS && NO_EXEC_BIT }, () => {
    const bin = mkTmp('needs-bin-');
    stubToolJs(bin, 'wk-tool-a', 'process.exit(0);');
    fs.chmodSync(stubToolJs(bin, 'hugo', 'process.exit(0);'), 0o644);
    assert.deepStrictEqual(needsIn(sessionEnv('true', { PATH: bin }), ['wk-tool-a', 'hugo']), { returned: 'needs hugo' }, 'the stub found, the file without the bit missing');
  });

  test('in a cloud session, a describe skipped with needs(\'no-such-tool-here\') skips with that reason by file and in a real run\'s skips, its sibling run', () => {
    const root = mkRepo({ 'needy.test.js': NEEDY, 'plain.test.js': PLAIN });
    const alone = node(root, ['--test-reporter=tap', path.join('test', 'needy.test.js')], sessionEnv('true'));
    assert.strictEqual(alone.code, 0, `by file, a skip exits 0, got:\n${alone.output}`);
    assert.deepStrictEqual(results(alone.output), ['ok 1 - needy # SKIP needs no-such-tool-here'], 'by file, the describe skipped with the reason');
    const { code, output } = node(root, [BIN, 'test'], sessionEnv('true'));
    assert.strictEqual(code, 0, `a skip keeps the run green, got:\n${output}`);
    assert.match(output, /^1 passed, 0 failed/m, 'the totals count the sibling\'s one case');
    const listed = listsOf(output).filter((l) => l.includes('test/needy.test.js') && l.includes('needs no-such-tool-here'));
    assert.strictEqual(listed.length, 1, `one skip line after the totals names the suite and the reason, got:\n${output}`);
    assert.ok(!output.includes('the needing case ran'), 'the skipped describe\'s case never ran');
  });

  test('a describe that needs a present tool runs its case by file, in and outside a cloud session', () => {
    const root = mkRepo({ 'present.test.js': PRESENT });
    for (const remote of [null, 'true']) {
      const { code, output } = node(root, ['--test-reporter=tap', path.join('test', 'present.test.js')], sessionEnv(remote));
      assert.strictEqual(code, 0, `CLAUDE_CODE_REMOTE=${remote}: exit 0, got:\n${output}`);
      assert.deepStrictEqual(results(output), ['ok 1 - present'], `CLAUDE_CODE_REMOTE=${remote}: the describe ran, not skipped`);
      assert.match(output, /^ {4}ok 1 - the present case$/m, `CLAUDE_CODE_REMOTE=${remote}: its case passed`);
    }
  });
});
