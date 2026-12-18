// Tests for safety:test-bar's logic, testBarContext(facts) in
// hooks/mods/test-bar.js: the line it adds for each mechanical miss of the
// test bar in a written test file. The wiring cases (the chain, the opt-in,
// the session's repo) are test/mods/post-tool-use.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

// The hook's answer for `lines` written at `rel`, as one text.
const write = (rel, lines) => textOf(mods('test-bar').testBarContext({ root: '/w/repo', rel, text: `${lines.join('\n')}\n` }));

// `rule` as a whole word of a finding line, never part of a longer rule name.
const ruleWord = (rule) => new RegExp(`(^|[^\\w-])${rule}([^\\w-]|$)`);

// The context holds a `test-bar: <rel>:<line> ...` line naming `rule`; `line`
// is one number, or undefined where the Contract names no line.
const names = (out, rel, line, rule) => {
  const head = line === undefined ? `test-bar: ${rel}:` : `test-bar: ${rel}:${line} `;
  const word = ruleWord(rule);
  const hit = out.split('\n').some((l) => l.startsWith(head) && word.test(l.slice(head.length)));
  assert.ok(hit, `names ${rel}${line === undefined ? '' : `:${line}`} and the ${rule} rule, got: ${out}`);
};

// The lines of the context naming `rule` at any line of any file.
const ruleLines = (out, rule) => {
  const word = ruleWord(rule);
  return out.split('\n').filter((l) => /^test-bar: \S+:\d+ /.test(l) && word.test(l.replace(/^test-bar: \S+:\d+ /, '')));
};

// Every finding line of the context, whatever its rule, as one text.
const findings = (out) => out.split('\n').filter((l) => /^test-bar: \S+:\d+ /.test(l)).join('\n');

// The scratch writer's and the timeout's homes as a repo keeps them: each holds
// the one thing its rule names everywhere else.
const SCRATCH_HOME = [
  "const fs = require('fs');",
  "const os = require('os');",
  "const path = require('path');",
  "const mkTmp = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));",
  'module.exports = { mkTmp };',
];
const PROCESS_HOME = [
  'const SPAWN_TIMEOUT = 60000;',
  'const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });',
  'const until = async (predicate, ms = SPAWN_TIMEOUT) => {',
  '  const end = Date.now() + ms;',
  '  while (Date.now() < end) { if (predicate()) return true; await sleep(100); }',
  '  return predicate();',
  '};',
  'module.exports = { SPAWN_TIMEOUT, until };',
];
// The tree end's TERM-to-KILL grace, the one other wait bound a home writes.
const SPAWN_HOME = [
  "const kill = (child) => child.kill('SIGKILL');",
  'const end = (child) => { setTimeout(() => kill(child), 2000); };',
  'module.exports = { end };',
];
// A suite whose weak case sits inside a template literal spanning lines: a
// fixture's text, never a case of this suite.
const TEMPLATE_CASE = [
  "const fs = require('fs');",
  "const { test, assert } = require('./lib/harness');",
  'const SUITE = `',
  "test('the mark is there', () => {",
  "  assert(fs.existsSync('mark'), 'seen');",
  '});',
  '`;',
  "test('the suite is text', () => assert(SUITE.length > 0, 'a suite'));",
];
// A suite whose one case holds `waits`, the first at line 5.
const waitCase = (...waits) => [
  "const assert = require('node:assert/strict');",
  "const { test, waitTimedOut, SPAWN_TIMEOUT } = require('workkit-core/test');",
  'let seen = false;',
  "test('never shows', async (t) => {",
  ...waits.map((wait) => `  ${wait}`),
  '});',
];

describe('test-bar: each mechanical miss names its line and rule', () => {
  test('fs.mkdtempSync outside tests/lib/scratch.js: the mkTmp rule', () => {
    const rel = 'tests/thing.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const { test } = require('workkit-core/test');",
      "const dir = fs.mkdtempSync('thing-');",
      "test('reads it', () => expect(fs.readdirSync(dir).length, 'empty').toBe(0));",
    ]);
    names(out, rel, 3, 'mkTmp');
  });

  test('a mkdtempSync( inside a quoted fixture string: no mkTmp line', () => {
    const rel = 'tests/thing.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const body = \"const dir = fs.mkdtempSync('thing-');\";",
      "test('holds the call', () => expect(body.length, 'the fixture text').toBe(37));",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'mkTmp'), [], 'quoted text is a fixture, never a call');
  });

  test('os.tmpdir() inside a template literal\'s ${...}: the mkTmp rule', () => {
    const rel = 'tests/thing.test.js';
    const out = write(rel, [
      "const os = require('os');",
      'const d = `${os.tmpdir()}/x`;',
    ]);
    names(out, rel, 2, 'mkTmp');
  });

  test('tests/lib/scratch.js itself, the one writer of a scratch folder: nothing added', () => {
    assert.strictEqual(write('tests/lib/scratch.js', SCRATCH_HOME), '', 'the mkTmp rule exempts its own home');
  });

  test('a literal /tmp/ path and a literal port: the serial rule on each line', () => {
    const rel = 'tests/server.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const LOG = '/tmp/server-test.log';",
      "const { get } = require('./lib/client');",
      "const URL = 'http://localhost:8080/health';",
      "test('answers', async () => expect((await get(URL, LOG)).status, 'ok').toBe(200));",
    ]);
    names(out, rel, 2, 'serial');
    names(out, rel, 4, 'serial');
  });

  test('the same /tmp/ path and port in a suite named *.serial.test.js: no serial line', () => {
    const out = write('tests/server.serial.test.js', [
      "const { test } = require('workkit-core/test');",
      "const LOG = '/tmp/server-test.log';",
      "const { get } = require('./lib/client');",
      "const URL = 'http://localhost:8080/health';",
      "test('answers', async () => expect((await get(URL, LOG)).status, 'ok').toBe(200));",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'serial'), [], 'the suite\'s name already says it runs alone');
  });

  test('a /tmp/ path and port in *.serial.spec.ts, which the runner never runs alone: the serial rule on each line', () => {
    const rel = 'tests/server.serial.spec.ts';
    const out = write(rel, [
      "import { test } from 'workkit-core/test';",
      "const LOG = '/tmp/server-test.log';",
      "import { get } from './lib/client';",
      "const URL = 'http://localhost:8080/health';",
      "test('answers', async () => expect((await get(URL, LOG)).status, 'ok').toBe(200));",
    ]);
    names(out, rel, 2, 'serial');
    names(out, rel, 4, 'serial');
  });

  test('a .serial suite with a literal port and a fixed delay: the timeout rule still on its line', () => {
    const rel = 'tests/server.serial.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const { get } = require('./lib/client');",
      "test('answers', async () => {",
      '  await new Promise((resolve) => { setTimeout(resolve, 500); });',
      "  expect((await get('http://localhost:8080/health')).status, 'ok').toBe(200);",
      '});',
    ]);
    names(out, rel, 4, 'timeout');
  });

  test('a case whose only assertion is existsSync: the worth rule', () => {
    const rel = 'tests/install.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const assert = require('assert');",
      "const { test } = require('./lib/harness');",
      "test('the script is there', () => { assert.ok(fs.existsSync('scripts/run.sh')); });",
    ]);
    names(out, rel, 4, 'worth');
  });

  test('a case with a skip option whose only assertion is existsSync: named on its own line, not its neighbour', () => {
    const rel = 'tests/skip.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const { test } = require('workkit-core/test');",
      "test('the real one', () => { expect(1 + 1).toBe(2); });",
      "test('the file is there', { skip: process.platform === 'win32' && 'no pids' }, () => { expect(fs.existsSync('scripts/run.sh')).toBe(true); });",
    ]);
    names(out, rel, 4, 'worth');
    assert.doesNotMatch(out, /^test-bar: tests\/skip\.test\.js:3 /m, `the real case is not named, got: ${out}`);
  });

  test('a case whose only assertion is expect(true).toBe(true): the worth rule', () => {
    const rel = 'tests/always.test.js';
    const out = write(rel, [
      "const { describe, test } = require('workkit-core/test');",
      "describe('the thing', () => {",
      "  test('it holds', () => { expect(true).toBe(true); });",
      '});',
    ]);
    names(out, rel, 3, 'worth');
  });

  test('a describe holding an existsSync-only case and a case with a real expect beside one: only the first is named', () => {
    const rel = 'tests/list.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const { describe, test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "describe('the list', () => {",
      "  test('the list is there', () => { expect(fs.existsSync('list.txt')).toBe(true); });",
      "  test('parses the list', () => {",
      "    expect(fs.existsSync('list.txt')).toBe(true);",
      "    expect(parse('a\\nb'), 'two items').toEqual(['a', 'b']);",
      '  });',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:5 worth`], 'the case with a real assertion is not named');
  });

  test('a weak case followed by a test.skip( case holding a real expect: the weak case named on its own line', () => {
    const rel = 'tests/skipped.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('weak first', () => { expect(true).toBe(true); });",
      "test.skip('real after', () => { expect(parse('a'), 'one item').toEqual(['a']); });",
    ]);
    assert.strictEqual(findings(out), `test-bar: ${rel}:3 worth`, 'the test.skip( line starts a new case');
  });

  test('a weak case followed by a test.only( case holding a real expect: the weak case named on its own line', () => {
    const rel = 'tests/only.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('weak first', () => { expect(true).toBe(true); });",
      "test.only('real after', () => { expect(parse('a'), 'one item').toEqual(['a']); });",
    ]);
    assert.strictEqual(findings(out), `test-bar: ${rel}:3 worth`, 'the test.only( line starts a new case');
  });

  test('a weak case followed by an it.skip( case holding a real expect: the weak case named on its own line', () => {
    const rel = 'tests/it-skip.test.js';
    const out = write(rel, [
      "const { test, it } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('weak first', () => { expect(true).toBe(true); });",
      "it.skip('real after', () => { expect(parse('a'), 'one item').toEqual(['a']); });",
    ]);
    assert.strictEqual(findings(out), `test-bar: ${rel}:3 worth`, 'the it.skip( line starts a new case');
  });

  test('a weak case followed by a describe.skip( or describe.only( group holding a real expect: the weak case named on its own line', () => {
    const skipRel = 'tests/group-skip.test.js';
    const skipOut = write(skipRel, [
      "const { describe, test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('weak first', () => { expect(true).toBe(true); });",
      "describe.skip('later', () => {",
      "  expect(parse('a'), 'one item').toEqual(['a']);",
      '});',
    ]);
    assert.strictEqual(findings(skipOut), `test-bar: ${skipRel}:3 worth`, 'the describe.skip( line ends the open case');
    const onlyRel = 'tests/group-only.test.js';
    const onlyOut = write(onlyRel, [
      "const { describe, test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('weak first', () => { expect(true).toBe(true); });",
      "describe.only('later', () => {",
      "  expect(parse('a'), 'one item').toEqual(['a']);",
      '});',
    ]);
    assert.strictEqual(findings(onlyOut), `test-bar: ${onlyRel}:3 worth`, 'the describe.only( line ends the open case');
  });

  test('a test.todo( line with no function after a weak case: the weak case named, the todo line not', () => {
    const rel = 'tests/todo.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "test('weak first', () => { expect(true).toBe(true); });",
      "test.todo('later');",
    ]);
    assert.strictEqual(findings(out), `test-bar: ${rel}:2 worth`, 'a todo is no weak case');
  });

  test('a weak case followed by an after( hook holding a real expect, in one describe: the weak case named', () => {
    const rel = 'tests/after.test.js';
    const out = write(rel, [
      "const { describe, test, after } = require('workkit-core/test');",
      "const { real } = require('./lib/real');",
      "describe('the thing', () => {",
      "  test('weak first', () => { expect(true).toBe(true); });",
      '  after(() => { expect(real()).toBe(3); });',
      '});',
    ]);
    assert.strictEqual(findings(out), `test-bar: ${rel}:4 worth`, 'the hook\'s expect counts to no case');
  });

  test('a weak case followed by an afterEach( hook holding a real expect: the weak case named', () => {
    const rel = 'tests/after-each.test.js';
    const out = write(rel, [
      "const { describe, test, afterEach } = require('workkit-core/test');",
      "const { value } = require('./lib/value');",
      "describe('the thing', () => {",
      "  test('weak first', () => { expect(true).toBe(true); });",
      '  afterEach(() => { expect(value()).toBe(1); });',
      '});',
    ]);
    assert.strictEqual(findings(out), `test-bar: ${rel}:4 worth`, 'the hook\'s expect counts to no case');
  });

  test('a weak case beside a template literal holding one: only the real case is named, at its own line', () => {
    const rel = 'tests/fixture.test.js';
    const out = write(rel, [
      ...TEMPLATE_CASE,
      "test('the script is there', () => { assert(fs.existsSync('scripts/run.sh'), 'there'); });",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:9 worth`], 'the fixture\'s case is text');
  });

  test('a readFileSync under the source tree followed by assert.match: the source-regex rule', () => {
    const rel = 'tests/hooks/thing.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const assert = require('assert');",
      "const src = fs.readFileSync('hooks/mods/thing.js', 'utf8');",
      'assert.match(src, /export function thing/);',
    ]);
    const hit = out.split('\n').some((l) => /^test-bar: tests\/hooks\/thing\.test\.js:[34] /.test(l) && ruleWord('source-regex').test(l));
    assert.ok(hit, `names the readFileSync or the assert.match line and the source-regex rule, got: ${out}`);
  });

  test('a readFileSync under the source tree reaching expect(...).toMatch inside a describe: the source-regex rule', () => {
    const rel = 'tests/hooks/thing.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const { describe, test } = require('workkit-core/test');",
      "const src = fs.readFileSync('hooks/mods/thing.js', 'utf8');",
      "describe('the thing', () => {",
      "  test('exports it', () => { expect(src).toMatch(/export function thing/); });",
      '});',
    ]);
    const hit = out.split('\n').some((l) => /^test-bar: tests\/hooks\/thing\.test\.js:[35] /.test(l) && ruleWord('source-regex').test(l));
    assert.ok(hit, `names the readFileSync or the toMatch line and the source-regex rule, got: ${out}`);
  });

  test('await sleep(300): one timeout finding, at that line', () => {
    const rel = 'tests/timing.test.js';
    const out = write(rel, [
      "const { test, assert } = require('./lib/harness');",
      'const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });',
      "test('it settles', async () => {",
      '  await sleep(300);',
      "  assert(true, 'settled');",
      '});',
    ]);
    names(out, rel, 4, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a setTimeout at 500 ms, under the old 1000 ms bar: the timeout rule', () => {
    const rel = 'tests/timing.test.js';
    const out = write(rel, [
      "const { test, assert } = require('./lib/harness');",
      "test('it settles', async () => {",
      '  await new Promise((resolve) => { setTimeout(resolve, 500); });',
      "  assert(true, 'settled');",
      '});',
    ]);
    names(out, rel, 3, 'timeout');
  });

  test('a spawn timeout: 15000 is a timeout finding, timeout: SPAWN_TIMEOUT is not', () => {
    const rel = 'tests/spawn.test.js';
    const out = write(rel, [
      "const { spawnSync } = require('child_process');",
      "const { test } = require('workkit-core/test');",
      "const { SPAWN_TIMEOUT } = require('./lib/process');",
      "test('exits clean', () => expect(spawnSync('node', ['a.js'], { encoding: 'utf8', timeout: 15000 }).status, 'ok').toBe(0));",
      "test('exits clean too', () => expect(spawnSync('node', ['b.js'], { encoding: 'utf8', timeout: SPAWN_TIMEOUT }).status, 'ok').toBe(0));",
    ]);
    names(out, rel, 4, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `the shared timeout is not named, got: ${out}`);
  });

  test('an Atomics.wait of 1100 ms: the timeout rule', () => {
    const rel = 'tests/block.test.js';
    const out = write(rel, [
      "const { test, assert } = require('./lib/harness');",
      'const arr = new Int32Array(new SharedArrayBuffer(4));',
      "test('it blocks', () => {",
      '  Atomics.wait(arr, 0, 0, 1100);',
      "  assert(true, 'woke');",
      '});',
    ]);
    names(out, rel, 4, 'timeout');
  });

  test('the promise timers of node:timers/promises, the delay first: a timeout finding on each line', () => {
    const rel = 'tests/timers.test.js';
    const out = write(rel, [
      "const { setTimeout, setInterval } = require('node:timers/promises');",
      "test('it ticks', async () => {",
      '  await setTimeout(50);',
      "  const value = await setTimeout(1_000, 'done');",
      '  for await (const tick of setInterval(20, value)) break;',
      "  assert(true, 'ticked');",
      '});',
    ]);
    names(out, rel, 3, 'timeout');
    names(out, rel, 4, 'timeout');
    names(out, rel, 5, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 3, `three timeout findings, got: ${out}`);
  });

  test('a number in a timer callback, an extra timer argument or a wait value, the delay a name: no timeout finding', () => {
    const rel = 'tests/timers.test.js';
    const out = write(rel, [
      "const { test, assert } = require('./lib/harness');",
      "const { SPAWN_TIMEOUT } = require('./lib/process');",
      'const arr = new Int32Array(new SharedArrayBuffer(4));',
      "test('it settles', async () => {",
      '  await new Promise((resolve) => { setTimeout(() => resolve(1, 5), SPAWN_TIMEOUT); });',
      '  await new Promise((resolve) => { setTimeout(resolve, SPAWN_TIMEOUT, 5); });',
      '  Atomics.wait(arr, 0, 5);',
      "  assert(true, 'settled');",
      '});',
    ]);
    assert.strictEqual(ruleLines(out, 'timeout').length, 0, `no timeout finding, got: ${out}`);
  });

  test('await sleep(300) on a line after a fixture template closed: one timeout finding, at that line', () => {
    const rel = 'tests/runner.test.js';
    const out = write(rel, [
      "const { test, assert } = require('./lib/harness');",
      'const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });',
      'const SUITE = (body) => body;',
      'const program = SUITE(`',
      '  await sleep(200);',
      '`);',
      "test('it settles', async () => {",
      '  await sleep(300);',
      "  assert(program.length > 0, 'settled');",
      '});',
    ]);
    names(out, rel, 8, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `only the wait after the template, got: ${out}`);
  });

  test('a setTimeout at 500 ms on a line holding quoted words on both sides: still the timeout rule', () => {
    const rel = 'tests/timing.test.js';
    const out = write(rel, [
      "const { test, assert } = require('./lib/harness');",
      "test('waits', async () => { await new Promise((resolve) => { setTimeout(resolve, 500); }); assert(true, 'quoted'); });",
    ]);
    names(out, rel, 2, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a setTimeout at 500 ms after a comment holding one unclosed backtick: one timeout finding, at that line', () => {
    const rel = 'tests/fixture.test.js';
    const out = write(rel, [
      "const { test, assert } = require('./lib/harness');",
      '// see `node x.js <file>',
      '// for the fixture it reads',
      "test('waits', async () => {",
      '  await new Promise((resolve) => { setTimeout(resolve, 500); });',
      "  assert(true, 'waited');",
      '});',
    ]);
    names(out, rel, 5, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('await sleep(300) after a regex literal holding one backtick: one timeout finding, at that line', () => {
    const rel = 'tests/rule.test.js';
    const out = write(rel, [
      "test('states the rule', async () => {",
      "  assert(/never write to `?x/.test(c), 'ok');",
      '  await sleep(300);',
      '});',
    ]);
    names(out, rel, 3, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('await sleep(300) after an arrow returning a regex literal holding one backtick: one timeout finding, at that line', () => {
    const rel = 'tests/rule.test.js';
    const out = write(rel, [
      "test('states the rule', async () => {",
      '  const hit = lines.filter((l) => /never `x/.test(l));',
      '  await sleep(300);',
      '});',
    ]);
    names(out, rel, 3, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a setTimeout at 500 ms after a trailing comment holding one backtick: one timeout finding, at that line', () => {
    const rel = 'tests/fixture.test.js';
    const out = write(rel, [
      "test('waits', async () => {",
      '  run(); // see `node x.js <file>',
      '  await new Promise((resolve) => { setTimeout(resolve, 500); });',
      '});',
    ]);
    names(out, rel, 3, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a negative wait whose options hold no interval: the interval rule at that line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase("await assert.rejects(t.waitFor(() => assert.ok(seen), { timeout: 300 }), waitTimedOut, 'nothing came');"));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
  });

  test('a negative wait with no options at all: the interval rule at that line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase("await assert.rejects(t.waitFor(() => assert.ok(seen)), waitTimedOut, 'nothing came');"));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
  });

  test('a negative wait whose t.waitFor( starts on the line after its rejects(: the interval rule at the rejects( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'await assert.rejects(',
      '  t.waitFor(() => assert.ok(seen), { timeout: 300 }),',
      "  waitTimedOut, 'nothing came');",
    ));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
  });

  test('a negative wait whose options object runs over three lines holding only a timeout: the interval rule at the rejects( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'await assert.rejects(t.waitFor(() => assert.ok(seen), {',
      '  timeout: SPAWN_TIMEOUT,',
      "}), waitTimedOut, 'nothing came');",
    ));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
  });

  test('a waitFor( whose options close on a line led by a * operator, then setTimeout(fn, 300): the timeout rule at the setTimeout( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'await t.waitFor(fn, { timeout: BASE',
      '  * 2 });',
      'setTimeout(fn, 300);',
    ));
    names(out, rel, 7, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a block comment over two lines holding an unbalanced ( inside a waitFor( options object over several lines, then setTimeout(fn, 300): the timeout rule at the setTimeout( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'await t.waitFor(fn, {',
      '  /* a ( here',
      '     opens nothing */',
      '  timeout: 300,',
      '});',
      'setTimeout(fn, 300);',
    ));
    names(out, rel, 10, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a line closing a block comment opened on an earlier line, then await sleep(5000): the timeout rule at that line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      '/* the wait below',
      'end */ await sleep(5000);',
    ));
    names(out, rel, 6, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a negative wait whose options quote a timeout key and hold a quoted interval key only inside a nested call: the interval rule at that line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase("await assert.rejects(t.waitFor(fn, { 'timeout': 300, signal: quiet({ 'interval': 1 }) }), waitTimedOut);"));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
  });

  test('a negative wait with no interval, then a later statement on its line holding a quoted interval key: the interval rule at that line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase("await assert.rejects(t.waitFor(fn,{ 'timeout': 300 }), e); const o = {'interval': 1};"));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
  });

  test('a comment line holding an unbalanced ) inside a negative wait\'s options over several lines, no interval: the interval rule at the rejects( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'await assert.rejects(t.waitFor(() => assert.ok(seen), {',
      '  // a ) here closes nothing',
      '  timeout: 300,',
      '}), waitTimedOut);',
    ));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'the timeout is the wait\'s own');
  });

  test('a negative wait whose options over several lines hold an interval key only inside a nested call: the interval rule at the rejects( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'await assert.rejects(t.waitFor(() => assert.ok(seen), {',
      '  signal: quiet({ interval: 1 }),',
      '  timeout: SPAWN_TIMEOUT,',
      "}), waitTimedOut, 'nothing came');",
    ));
    names(out, rel, 5, 'interval');
    assert.strictEqual(ruleLines(out, 'interval').length, 1, `one interval finding, got: ${out}`);
  });

  test('a case timeout of 5 * 1000, literals alone: the timeout rule at that line', () => {
    const rel = 'tests/limit.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      'const fn = () => {};',
      "test('x', { timeout: 5 * 1000 }, fn);",
    ]);
    names(out, rel, 3, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a case timeout of 120000 given to test(: the timeout rule at that line', () => {
    const rel = 'tests/limit.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      'const fn = () => {};',
      "test('x', { timeout: 120000 }, fn);",
    ]);
    names(out, rel, 3, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a timeout: 300 inside an arrow function passed to assert.throws(: the timeout rule at that line', () => {
    const rel = 'tests/run.test.js';
    const out = write(rel, [
      "const assert = require('node:assert/strict');",
      "const { run } = require('../scripts/run');",
      'assert.throws(() => { const o = { timeout: 300 }; run(o); });',
    ]);
    names(out, rel, 3, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a timeout: 300 inside an async arrow function passed to assert.rejects( over four lines: the timeout rule at the timeout: line', () => {
    const rel = 'tests/spawn.test.js';
    const out = write(rel, [
      "const assert = require('node:assert/strict');",
      "const { spawnIt } = require('../scripts/spawn');",
      "const cmd = 'node';",
      'await assert.rejects(async () => {',
      '  const opts = { timeout: 300 };',
      '  await spawnIt(cmd, opts);',
      '}, /x/);',
    ]);
    names(out, rel, 5, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a matcher timeout: 5000 given to expect(...).toBeVisible(: the timeout rule at that line, a matcher\'s wait is a real one', () => {
    const rel = 'tests/page.test.js';
    const out = write(rel, [
      "const { test, expect } = require('@playwright/test');",
      "test('shows', async ({ page }) => {",
      "  await expect(page.locator('x')).toBeVisible({ timeout: 5000 });",
      '});',
    ]);
    names(out, rel, 3, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a run({ timeout: 300 }) nested in the arguments of expect(opts).toEqual(: the timeout rule at that line, the nested call keeps its own', () => {
    const rel = 'tests/options.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const { run, opts } = require('../scripts/run');",
      "test('runs with the options', () => {",
      '  expect(opts).toEqual(run({ timeout: 300 }));',
      '});',
    ]);
    names(out, rel, 4, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a case whose one assertion is assert.ok( over three lines holding fs.existsSync(made): the worth rule at the assert.ok( line', () => {
    const rel = 'tests/make.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { make } = require('../scripts/make');",
      "test('makes it', () => {",
      '  const made = make();',
      '  assert.ok(',
      '    fs.existsSync(made),',
      "    'made');",
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:7 worth`], 'the whole call is an existence check');
  });

  test('a case whose only assertion is expect(mode).toBe(0o755): the worth rule, the matcher\'s argument judged with the expect(', () => {
    const rel = 'tests/mode.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const { modeOf } = require('../scripts/mode');",
      "test('makes it runnable', () => {",
      "  const mode = modeOf('scripts/run.sh');",
      '  expect(mode).toBe(0o755);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:5 worth`], 'a mode check through its matcher call');
  });

  test('a case that saves, then asserts the file mode is 0o600: no worth line', () => {
    const out = write('tests/tokens.test.js', [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { client, tokenPath } = require('../scripts/client');",
      "test('saves the tokens private', () => {",
      "  client.saveTokens({ token: 't' });",
      '  assert.equal(fs.statSync(tokenPath).mode & 0o777, 0o600);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [], 'the mode is what the save promised');
  });

  test('a case that loosens a mode, saves, then asserts the mode: no worth line', () => {
    const out = write('tests/tokens.test.js', [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { client, tokenPath } = require('../scripts/client');",
      "test('tightens a loose file on the next save', () => {",
      '  fs.chmodSync(tokenPath, 0o644);',
      "  client.saveTokens({ token: 't' });",
      '  assert.equal(fs.statSync(tokenPath).mode & 0o777, 0o600);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [], 'the mode is what the save promised');
  });

  test('a case that saves, then only checks access with no mode or with F_OK: the worth rule at the check', () => {
    const fixture = (check) => [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { client, tokenPath } = require('../scripts/client');",
      "test('saves the tokens', () => {",
      "  client.saveTokens({ token: 't' });",
      `  ${check}`,
      '});',
    ];
    const rel = 'tests/access.test.js';
    const bare = write(rel, fixture('assert.doesNotThrow(() => fs.accessSync(tokenPath));'));
    assert.deepStrictEqual(ruleLines(bare, 'worth'), [`test-bar: ${rel}:7 worth`], 'an accessSync with no mode is an existence check');
    const exists = write(rel, fixture('assert.doesNotThrow(() => fs.accessSync(tokenPath, fs.constants.F_OK));'));
    assert.deepStrictEqual(ruleLines(exists, 'worth'), [`test-bar: ${rel}:7 worth`], 'F_OK is the existence mode');
  });

  test('a case that writes a file, then only asserts it exists: the worth rule at the assertion', () => {
    const rel = 'tests/written.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { made } = require('../scripts/made');",
      "test('writes it', () => {",
      '  const p = made();',
      "  fs.writeFileSync(p, 'x');",
      '  assert.ok(fs.existsSync(p));',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:8 worth`], 'an existence check stays weak after an act');
  });

  test('a case whose only assertion is a mode check, its save in a beforeEach( hook: the worth rule at the assertion', () => {
    const rel = 'tests/tokens.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const { describe, test, beforeEach } = require('workkit-core/test');",
      "const { client, tokenPath } = require('../scripts/client');",
      "describe('the store', () => {",
      "  beforeEach(() => { client.saveTokens({ token: 't' }); });",
      "  test('keeps the tokens private', () => {",
      '    assert.equal(fs.statSync(tokenPath).mode & 0o777, 0o600);',
      '  });',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:8 worth`], 'a hook\'s act counts to no case');
  });

  test('a mode assertion holding a save call on its own line: the worth rule at the assertion', () => {
    const rel = 'tests/tokens.test.js';
    const out = write(rel, [
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { modeAfter, save } = require('../scripts/store');",
      "test('saves it private', () => {",
      '  assert.equal(modeAfter(save()), 0o600);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:5 worth`], 'an act counts only on a line before the assertion');
  });

  test('an assert.match( whose readFileSync( of a source path sits on its next line: the source-regex rule at the readFileSync( line', () => {
    const rel = 'test/a.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const path = require('path');",
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "test('exports it', () => {",
      '  assert.match(',
      "    fs.readFileSync(path.join(__dirname, '../hooks/a.js'), 'utf8'),",
      '    /x/);',
      '});',
    ]);
    names(out, rel, 7, 'source-regex');
  });

  test('a readFileSync( whose source path sits on its next line, then assert.match: the source-regex rule at the readFileSync( line', () => {
    const rel = 'test/a.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const path = require('path');",
      "const assert = require('node:assert/strict');",
      "const ROOT = path.join(__dirname, '..');",
      'const src = fs.readFileSync(',
      "  path.join(ROOT, 'a.js'), 'utf8');",
      'assert.match(src, /x/);',
    ]);
    names(out, rel, 5, 'source-regex');
  });

  test('an expect(fs.readFileSync( of a source path with .toMatch( chained on its next line: the source-regex rule at the read\'s line', () => {
    const rel = 'test/a.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const path = require('path');",
      "const ROOT = path.join(__dirname, '..');",
      "expect(fs.readFileSync(path.join(ROOT, 'a.js'), 'utf8'))",
      '  .toMatch(/x/);',
    ]);
    names(out, rel, 4, 'source-regex');
  });

  test('an expect(readFileSync( whose call closes on its next line with .toMatch(: the source-regex rule at the read\'s line', () => {
    const rel = 'test/a.test.js';
    const out = write(rel, [
      "const { readFileSync } = require('fs');",
      "const path = require('path');",
      "const ROOT = path.join(__dirname, '..');",
      "expect(readFileSync(path.join(ROOT, 'a.js'),",
      "  'utf8')).toMatch(/x/);",
    ]);
    names(out, rel, 4, 'source-regex');
  });

  test('a source read held as src, then expect(src) with .toMatch( chained on its next line: the source-regex rule at the const src line', () => {
    const rel = 'test/a.test.js';
    const out = write(rel, [
      "const fs = require('fs');",
      "const path = require('path');",
      "const ROOT = path.join(__dirname, '..');",
      "const src = fs.readFileSync(path.join(ROOT, 'a.js'), 'utf8');",
      'expect(src)',
      '  .toMatch(/x/);',
    ]);
    names(out, rel, 4, 'source-regex');
  });

  test('a source read after the close of an assert.match( over three lines, on its last line: no source-regex finding', () => {
    const out = write('test/a.test.js', [
      "const fs = require('fs');",
      "const path = require('path');",
      "const assert = require('node:assert/strict');",
      "const ROOT = path.join(__dirname, '..');",
      "const src2 = 'x';",
      'assert.match(',
      '  src2,',
      "  /x/); const s = fs.readFileSync(path.join(ROOT, 'a.js'), 'utf8');",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'source-regex'), [], 'a check reaches only a read inside its own call, nothing after its close');
  });

  test('a .listen( whose literal port 3000 sits on its next line, in a suite not named serial: the serial rule at the .listen( line', () => {
    const rel = 'tests/server.test.js';
    const out = write(rel, [
      "const http = require('http');",
      "const { test } = require('workkit-core/test');",
      'const server = http.createServer();',
      'server.listen(',
      '  3000,',
      '  () => {});',
    ]);
    names(out, rel, 4, 'serial');
    assert.strictEqual(ruleLines(out, 'serial').length, 1, `one serial finding, got: ${out}`);
  });

  test('a *.test.* write under tests/lib/: the helper-test rule', () => {
    const rel = 'tests/lib/scratch.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const { mkTmp } = require('./scratch');",
      "test('makes a folder', () => expect(typeof mkTmp('x-'), 'a path').toBe('string'));",
    ]);
    names(out, rel, undefined, 'helper-test');
  });
});

describe('test-bar: silent where the bar holds or the file is not a test', () => {
  test('a test file with none of the misses: nothing added', () => {
    const out = write('tests/parse.test.js', [
      "const fs = require('fs');",
      "const path = require('path');",
      "const { describe, test } = require('workkit-core/test');",
      "const { mkTmp } = require('./lib/scratch');",
      "const { parse } = require('../scripts/parse');",
      "describe('parse', () => {",
      "  test('parses the written list', async () => {",
      "    const file = path.join(mkTmp('parse-'), 'list.txt');",
      "    fs.writeFileSync(file, 'a\\nb\\n');",
      "    expect(parse(fs.readFileSync(file, 'utf8')), 'two items').toEqual(['a', 'b']);",
      '  });',
      '});',
    ]);
    assert.strictEqual(out, '', 'the bar holds');
  });

  test('a case with no assertion followed by a beforeEach( hook whose expect is an existsSync: no worth line', () => {
    const out = write('tests/before-each.test.js', [
      "const fs = require('fs');",
      "const { describe, test, beforeEach } = require('workkit-core/test');",
      "const { run } = require('../scripts/run');",
      "describe('the thing', () => {",
      "  test('runs it', () => { run(); });",
      "  beforeEach(() => { expect(fs.existsSync('y')).toBe(true); });",
      '});',
    ]);
    assert.strictEqual(findings(out), '', 'the hook\'s expect counts to no case');
  });

  test('a before( hook holding expect(true).toBe(true) above a real case: no line for the hook, none for the case', () => {
    const out = write('tests/before.test.js', [
      "const { describe, test, before } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "describe('the list', () => {",
      '  before(() => { expect(true).toBe(true); });',
      "  test('parses', () => { expect(parse('a'), 'one item').toEqual(['a']); });",
      '});',
    ]);
    assert.strictEqual(findings(out), '', 'a hook is no case, and the case under it is real');
  });

  test('a short timeout passed to t.waitFor, the sanctioned negative form: no timeout finding', () => {
    const out = write('tests/quiet.test.js', [
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      'let seen = false;',
      "test('never shows', async (t) => {",
      "  await assert.rejects(t.waitFor(() => assert.ok(seen), { interval: 1, timeout: 300 }), (err) => err.cause instanceof assert.AssertionError, 'nothing came');",
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'the bound is the case');
  });

  test('a negative wait passing interval: 1 beside its short bound: no interval finding, no timeout finding', () => {
    const out = write('tests/quiet.test.js', waitCase("await assert.rejects(t.waitFor(() => assert.ok(seen), { interval: 1, timeout: 300 }), waitTimedOut, 'nothing came');"));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'the wait names its interval');
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'the bound is the case');
  });

  test('a negative wait whose body runs over three lines, interval: 1 on its closing line: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'await assert.rejects(t.waitFor(() => {',
      '  assert.ok(seen);',
      "}, { interval: 1, timeout: 300 }), waitTimedOut, 'nothing came');",
    ));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'the wait names its interval on its closing line');
  });

  test('a negative wait whose options object runs over three lines holding interval: 1: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'await assert.rejects(t.waitFor(() => assert.ok(seen), {',
      '  interval: 1, timeout: SPAWN_TIMEOUT,',
      "}), waitTimedOut, 'nothing came');",
    ));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'the options over several lines name their interval');
  });

  test('a positive wait and an either-end wait, each over three lines with no interval: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'await t.waitFor(() => assert.ok(seen), {',
      '  timeout: SPAWN_TIMEOUT,',
      '});',
      'await t.waitFor(() => assert.ok(seen), {',
      '  timeout: SPAWN_TIMEOUT,',
      '}).catch((err) => { if (!waitTimedOut(err)) throw err; });',
    ));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'neither is the first argument of a rejects(');
  });

  test('a negative wait over two lines whose options are a name: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'await assert.rejects(',
      "  t.waitFor(() => assert.ok(seen), QUIET), waitTimedOut, 'nothing came');",
    ));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'a name the rule cannot read');
  });

  test('a negative wait whose options quote their interval key: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase("await assert.rejects(t.waitFor(() => assert.ok(seen), { 'interval': 1, timeout: 300 }), waitTimedOut, 'nothing came');"));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'a quoted interval key is an interval key');
  });

  test('a negative wait whose options spread a name, { ...QUIET }: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase("await assert.rejects(t.waitFor(() => assert.ok(seen), { ...QUIET }), waitTimedOut, 'nothing came');"));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'a spread name the rule cannot read');
  });

  test('a rejects( handed a function that calls t.waitFor( on its next line: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'await assert.rejects(async () => {',
      '  await t.waitFor(() => assert.ok(seen), { timeout: SPAWN_TIMEOUT });',
      "}, waitTimedOut, 'nothing came');",
    ));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'the waitFor( is no first argument of the rejects(');
  });

  test('a negative wait with no interval inside a quoted fixture string: no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase('const FIXTURE = "await assert.rejects(t.waitFor(() => assert.ok(seen), { timeout: 300 }), waitTimedOut, \'nothing came\');";'));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'a fixture\'s text, not this test\'s wait');
  });

  test('a line calling waitFor( that also holds setTimeout(fn, 300): the timeout rule on that line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, [
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      'let seen = false;',
      "test('shows late', async (t) => {",
      '  const fn = () => { seen = true; }; setTimeout(fn, 300); await t.waitFor(() => assert.ok(seen), { timeout: 2000 });',
      '});',
    ]);
    names(out, rel, 5, 'timeout');
  });

  test('a run timeout: 300 on a line that then calls waitFor(: the timeout rule on that line, the waitFor\'s own options exempt alone', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, [
      "const assert = require('node:assert/strict');",
      "const { test, run, SPAWN_TIMEOUT } = require('workkit-core/test');",
      "const cmd = 'true';",
      "test('runs, then shows', async (t) => {",
      '  const res = run(cmd, { timeout: 300 }); await t.waitFor(() => assert.strictEqual(res.status, 0), { timeout: SPAWN_TIMEOUT });',
      '});',
    ]);
    names(out, rel, 5, 'timeout');
  });

  test('a negative wait whose options object runs over four lines holding interval: 1 and timeout: 300: no timeout finding, no interval finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'await assert.rejects(t.waitFor(() => assert.ok(seen), {',
      '  interval: 1,',
      '  timeout: 300,',
      '}), waitTimedOut);',
    ));
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'the bound is the wait\'s own, on a later line');
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'the options over several lines name their interval');
  });

  test('a comment line naming waitFor(fn, above a code line { timeout: 300 }: the timeout rule at the code line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      '// waitFor(fn,',
      '{ timeout: 300 }',
    ));
    names(out, rel, 6, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a comment line holding an unbalanced } inside a negative wait\'s options over several lines, interval: 1 after it: no interval finding, no timeout finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'await assert.rejects(t.waitFor(() => assert.ok(seen), {',
      '  // a } and a ) here close nothing',
      '  interval: 1,',
      '  timeout: 300,',
      '}), waitTimedOut);',
    ));
    assert.deepStrictEqual(ruleLines(out, 'interval'), [], 'the comment closes no call, so the interval key is read');
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'the comment closes no call, so the timeout is the wait\'s own');
  });

  test('await sleep( with its 300 on the next line: the timeout rule at the sleep( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'await sleep(',
      '  300);',
    ));
    names(out, rel, 5, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a run whose options run over three lines, and a waitFor( whose condition over three lines holds a setTimeout(fn, 300): the timeout rule at each bound\'s line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'const res = run(cmd, {',
      '  timeout: 300,',
      '});',
      'await t.waitFor(() => {',
      '  setTimeout(poke, 300);',
      '  assert.ok(seen);',
      '}, { interval: 1, timeout: SPAWN_TIMEOUT });',
    ));
    names(out, rel, 6, 'timeout');
    names(out, rel, 9, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 2, `two timeout findings, got: ${out}`);
  });

  test('a callback setTimeout over three lines whose delay, 300, sits on its closing line: the timeout rule at the setTimeout( line', () => {
    const rel = 'tests/quiet.test.js';
    const out = write(rel, waitCase(
      'setTimeout(() => {',
      '  done();',
      '}, 300);',
    ));
    names(out, rel, 5, 'timeout');
    assert.strictEqual(ruleLines(out, 'timeout').length, 1, `one timeout finding, got: ${out}`);
  });

  test('a callback setTimeout over three lines whose delay is a named constant: no timeout finding', () => {
    const out = write('tests/quiet.test.js', waitCase(
      'setTimeout(() => {',
      '  done();',
      '}, SPAWN_TIMEOUT);',
    ));
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a name is no literal bound');
  });

  test('a zero setTimeout, a number on a comment line, a shell sleep in a string: no timeout finding', () => {
    const out = write('tests/stub.test.js', [
      "const { test, assert } = require('./lib/harness');",
      "const STUB = 'exec sleep 30';",
      '// await sleep(5000);',
      "test('yields once', async () => {",
      '  const fn = () => {};',
      '  setTimeout(fn, 0);',
      "  assert(STUB.length > 0, 'a stub');",
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'none of the three is a wait bound');
  });

  test('a child program\'s setTimeout inside a string: no timeout finding', () => {
    const out = write('tests/child.test.js', [
      "const { execFileSync } = require('child_process');",
      "const { test } = require('workkit-core/test');",
      "test('the child exits quiet', () => {",
      '  expect(execFileSync(process.execPath, [\'-e\', "setTimeout(() => {}, 2000)"]).length, \'no output\').toBe(0);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'the child\'s wait, not this test\'s');
  });

  test('a wait inside a template literal spanning lines: no timeout finding', () => {
    const out = write('tests/runner.test.js', [
      "const { test, assert } = require('./lib/harness');",
      'const SUITE = (body) => body;',
      'const program = SUITE(`',
      "  const { sleep } = require('./lib/process');",
      '  await sleep(200);',
      '`);',
      "test('the program is text', () => assert(program.length > 0, 'a program'));",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'the fixture program\'s wait, not this test\'s');
  });

  test('a wait inside a string in an array literal: no timeout finding', () => {
    const out = write('tests/fixture.test.js', [
      "const { test } = require('workkit-core/test');",
      'const program = [',
      "  '  await sleep(300);',",
      '];',
      "test('the program is text', () => expect(program.length, 'one line').toBe(1));",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a fixture line, not this test\'s wait');
  });

  test('the timeout\'s own home, in the kit or a consumer repo: no timeout finding', () => {
    assert.deepStrictEqual(ruleLines(write('packages/core/test/lib/process.js', PROCESS_HOME), 'timeout'), [], 'the kit\'s process.js is exempt');
    assert.deepStrictEqual(ruleLines(write('tests/lib/process.js', PROCESS_HOME), 'timeout'), [], 'and a consumer repo\'s');
  });

  test('the grace in the kit\'s spawn.js: no timeout finding; the same line at test/lib/spawn.js still named', () => {
    assert.deepStrictEqual(ruleLines(write('packages/core/test/lib/spawn.js', SPAWN_HOME), 'timeout'), [], 'the kit\'s spawn.js is a timeout home');
    names(write('test/lib/spawn.js', SPAWN_HOME), 'test/lib/spawn.js', 2, 'timeout');
  });

  test('the helpers\' homes under test/lib/: scratch.js and process.js exempt, a test file there named', () => {
    assert.deepStrictEqual(ruleLines(write('test/lib/scratch.js', SCRATCH_HOME), 'mkTmp'), [], 'test/lib/scratch.js is the scratch writer\'s home');
    assert.deepStrictEqual(ruleLines(write('test/lib/process.js', PROCESS_HOME), 'timeout'), [], 'test/lib/process.js is the timeout\'s home');
    const rel = 'test/lib/x.test.js';
    names(write(rel, [
      "const { test } = require('workkit-core/test');",
      "test('adds', () => expect(1 + 1, 'two').toBe(2));",
    ]), rel, undefined, 'helper-test');
  });

  test('a readFileSync of a fixture under test/ followed by assert.match: no source-regex finding', () => {
    const out = write('test/x.test.js', [
      "const fs = require('fs');",
      "const assert = require('assert');",
      "const text = fs.readFileSync('test/fixtures/a.md', 'utf8');",
      'assert.match(text, /# Title/);',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'source-regex'), [], 'a fixture under the suite folder is not source');
  });

  test('a readFileSync( of a source path whose line then logs a quoted assert.match(src, ...): no source-regex finding', () => {
    const out = write('test/a.test.js', [
      "const fs = require('fs');",
      "const path = require('path');",
      "const ROOT = path.join(__dirname, '..');",
      "const src = fs.readFileSync(path.join(ROOT, 'a.js'), 'utf8'); log('assert.match(src, /x/)');",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'source-regex'), [], 'a regex check inside a string is no check');
  });

  test('a readFileSync( of a source path whose line ends in a comment naming assert.match(src, ...): no source-regex finding', () => {
    const out = write('test/a.test.js', [
      "const fs = require('fs');",
      "const path = require('path');",
      "const ROOT = path.join(__dirname, '..');",
      "const src = fs.readFileSync(path.join(ROOT, 'a.js'), 'utf8'); // assert.match(src, /x/)",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'source-regex'), [], 'a regex check inside a comment is no check');
  });

  test('a readFileSync( of a source path, then a later line logging a quoted expect(src).toMatch(: no source-regex finding', () => {
    const out = write('test/a.test.js', [
      "const fs = require('fs');",
      "const path = require('path');",
      "const ROOT = path.join(__dirname, '..');",
      "const src = fs.readFileSync(path.join(ROOT, 'a.js'), 'utf8');",
      "log('expect(src).toMatch(/x/)');",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'source-regex'), [], 'a regex check under the held name inside a string is no check');
  });

  test('a case timeout of 7 * SPAWN_TIMEOUT, a name scaling the shared limit: no timeout finding', () => {
    const out = write('tests/limit.test.js', [
      "const { test, SPAWN_TIMEOUT } = require('workkit-core/test');",
      'const fn = () => {};',
      "test('x', { timeout: 7 * SPAWN_TIMEOUT }, fn);",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a value holding a name is no literal bound');
  });

  test('a timeout: -1, a negative value: no timeout finding', () => {
    const out = write('tests/limit.test.js', [
      "const { test } = require('workkit-core/test');",
      "const { run } = require('../scripts/run');",
      "test('runs unbounded', () => expect(run({ timeout: -1 }).status, 'ok').toBe(0));",
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a negative value bounds no wait');
  });

  test('a # comment line naming sleep(300) and tmpdir() in a Python test file: no finding', () => {
    const out = write('test/x.test.py', [
      'import os',
      '# sleep(300)',
      '    # tmpdir()',
      'def test_reads():',
      "    assert os.path.basename('a/b') == 'b'",
    ]);
    assert.strictEqual(findings(out), '', 'a # line is a comment outside JavaScript');
  });

  test('a timeout: 120000 inside an assert.deepStrictEqual( over three lines: no timeout finding', () => {
    const out = write('tests/options.test.js', [
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('reads the options', () => {",
      "  const got = parse('test');",
      '  assert.deepStrictEqual(got, [',
      "    { word: 'test', options: { timeout: 120000 } },",
      '  ]);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a value the case compares, never a wait bound');
  });

  test('a timeout: 120000 inside expect(opts).toEqual( on one line: no timeout finding', () => {
    const out = write('tests/options.test.js', [
      "const { test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('reads the options', () => {",
      "  const opts = parse('test');",
      '  expect(opts).toEqual({ timeout: 120000 });',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a value a compare matcher compares, never a wait bound');
  });

  test('a timeout: 120000 inside expect(opts).toStrictEqual( over three lines: no timeout finding', () => {
    const out = write('tests/options.test.js', [
      "const { test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('reads the options', () => {",
      "  const opts = parse('test');",
      '  expect(opts).toStrictEqual({',
      '    timeout: 120000,',
      '  });',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a value a compare matcher compares, read across lines');
  });

  test('a timeout: 120000 inside a .toEqual( chained on the line after expect(opts) closes: no timeout finding', () => {
    const out = write('tests/options.test.js', [
      "const { test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('reads the options', () => {",
      "  const opts = parse('test');",
      '  expect(opts)',
      '    .toEqual({ timeout: 120000 });',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a matcher chained on the next line compares the same');
  });

  test('a timeout: 300 inside expect.objectContaining( nested in expect(a).toEqual(: no timeout finding', () => {
    const out = write('tests/options.test.js', [
      "const { test } = require('workkit-core/test');",
      "const { parse } = require('../scripts/parse');",
      "test('reads the options', () => {",
      "  const a = parse('test');",
      '  expect(a).toEqual(expect.objectContaining({ timeout: 300 }));',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'an asymmetric matcher is compared, never a call keeping its own bound');
  });

  test('a timeout: 300 inside expect(spy).toHaveBeenCalledWith(: no timeout finding', () => {
    const out = write('tests/options.test.js', [
      "const { test } = require('workkit-core/test');",
      "const { spyOn } = require('../scripts/spy');",
      "test('passes the options', () => {",
      '  const spy = spyOn();',
      '  expect(spy).toHaveBeenCalledWith({ timeout: 300 });',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'timeout'), [], 'a call matcher compares its arguments, never a wait bound');
  });

  test('a case whose one assertion is expect(mode) with .toBe(0o755) chained on its next line: the worth rule at the expect( line', () => {
    const rel = 'tests/mode.test.js';
    const out = write(rel, [
      "const { test } = require('workkit-core/test');",
      "const { modeOf } = require('../scripts/mode');",
      "test('makes it runnable', () => {",
      "  const mode = modeOf('scripts/run.sh');",
      '  expect(mode)',
      '    .toBe(0o755);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [`test-bar: ${rel}:5 worth`], 'a mode check through a matcher chained on the next line');
  });

  test('a case whose one assertion is assert.ok( over three lines holding count === 3: no worth finding', () => {
    const out = write('tests/make.test.js', [
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { make } = require('../scripts/make');",
      "test('makes three', () => {",
      '  const count = make().length;',
      '  assert.ok(',
      '    count === 3,',
      "    'three');",
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [], 'the whole call checks a real value');
  });

  test('a case whose one assertion is assert.equal( over two lines, an existsSync after its close on the same line: no worth finding', () => {
    const out = write('tests/make.test.js', [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const { test } = require('workkit-core/test');",
      "const { make } = require('../scripts/make');",
      "test('makes three', () => {",
      '  const { count, a } = make();',
      '  assert.equal(',
      '    count, 3); const ok = fs.existsSync(a);',
      '});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'worth'), [], 'the call checks a real value; the existsSync after its close is no part of it');
  });

  test('a .listen( whose port 0 sits on its next line: no serial finding', () => {
    const out = write('tests/server.test.js', [
      "const http = require('http');",
      "const { test } = require('workkit-core/test');",
      'const server = http.createServer();',
      'server.listen(',
      '  0,',
      '  () => {});',
    ]);
    assert.deepStrictEqual(ruleLines(out, 'serial'), [], 'port 0 is the system\'s pick, never a shared port');
  });

  test('a source file named with the word test, read then matched: the source-regex rule fires', () => {
    const out = write('test/x.test.js', [
      "const fs = require('fs');",
      "const assert = require('assert');",
      "const src = fs.readFileSync('hooks/mods/test-bar.js', 'utf8');",
      'assert.match(src, /function sourceRegexFindings/);',
    ]);
    assert.ok(ruleLines(out, 'source-regex').length > 0, `the word test in a file name is not the suite folder, got: ${out}`);
  });

  test('a source file write, misses and all: the hook does not run', () => {
    const out = write('scripts/make.js', [
      "const fs = require('fs');",
      "const os = require('os');",
      "const dir = fs.mkdtempSync(`${os.tmpdir()}/make-`);",
      "fs.writeFileSync('/tmp/make.log', dir);",
      'setTimeout(() => process.exit(0), 5000);',
    ]);
    assert.strictEqual(out, '', 'only a test path is read');
  });
});
