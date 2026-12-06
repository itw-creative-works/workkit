// Tests for `workkit convert`, the package bin's verb that rewrites a suite in the
// kit harness's shape onto Node's own test functions in place: only a file whose
// runner function holds labels, cases and constants alone is rewritten, every other
// file is left byte for byte with the line that stopped it, and a second run changes nothing.

const fs = require('fs');
const path = require('path');
const { stripVTControlCharacters } = require('util');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('./lib/harness');
const { NODE_DIR, joinPath } = require('./lib/platform');
const { aloneEnv } = require('./lib/alone-env');
const { cleanup, mkWorld, runCli } = require('./scripts/workkit-cli/helpers');

const CORE_BIN = path.join(__dirname, '..', 'packages', 'core', 'bin', 'workkit.js');
const DOOR = path.join(__dirname, '..', 'packages', 'core', 'test', 'index.js');

// A fixture's test/lib/harness.js as a repo keeps it, the door's re-export, so a
// converted fixture runs through the door's own words.
const DOOR_REEXPORT = `module.exports = require(${JSON.stringify(DOOR)});\n`;

const OLD_TAIL = [
  'module.exports = async () => {',
  '  await cases();',
  '  return summary();',
  '};',
  '',
  'if (require.main === module) selfRun(module.exports);',
  '',
];

// Two groups of two awaited cases each.
const TWO_GROUPS = [
  "const { group, test, assert, summary, selfRun } = require('./lib/harness');",
  '',
  'const add = (a, b) => a + b;',
  '',
  'const cases = async () => {',
  "  group('adding');",
  '',
  "  await test('one and two make three', () => {",
  "    assert(add(1, 2) === 3, 'adds');",
  '  });',
  '',
  "  await test('zero changes nothing', () => {",
  "    assert(add(5, 0) === 5, 'zero adds nothing');",
  '  });',
  '',
  "  group('ordering');",
  '',
  "  await test('the order does not matter', () => {",
  "    assert(add(2, 7) === add(7, 2), 'commutes');",
  '  });',
  '',
  "  await test('a negative subtracts', () => {",
  "    assert(add(4, -1) === 3, 'subtracts');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// Every mapped word once, a constant among the cases, the require over three lines.
const MAPPING = [
  'const {',
  '  group, test, assert, assertEq, skip, testUnless, summary, selfRun,',
  "} = require('./lib/harness');",
  '',
  'const ODD = process.pid % 2 === 1;',
  'const double = (n) => n * 2;',
  '',
  'const cases = async () => {',
  "  group('mapping');",
  '',
  '  const base = 4;',
  '',
  "  await test('the asserts map to Node\\'s assert', () => {",
  "    assert(double(base) === 8, 'doubles the base');",
  "    assertEq(double(base), 8, 'eight from four');",
  '  });',
  '',
  "  skip('a skipped case', 'no widget on this machine');",
  '',
  "  await testUnless(ODD, 'odd pids only')('a gated case', () => {",
  "    assertEq(double(1), 2, 'two from one');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// One group of two cases that assert nothing.
const NO_ASSERTION = [
  "const { group, test, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('bare');",
  "  await test('a first case', () => {});",
  "  await test('a second case', () => {});",
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// A case whose line divides after a postfix `++`, an assertEq after it.
const STEP_DIVIDES = [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('steps');",
  "  await test('a step before a division', () => {",
  '    let count = 2;',
  '    let total = 0;',
  "    total = count++ / 2; assertEq(total, 1, 'half the count');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// A statement that is no constant sits between two cases, on line 10.
const BETWEEN = [
  "const { group, test, assert, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('state');",
  '',
  "  await test('first case', () => {",
  "    assert(1 + 1 === 2, 'sums');",
  '  });',
  '',
  "  process.env.FIXTURE_STATE = 'set';",
  '',
  "  await test('second case', () => {",
  "    assert(process.env.FIXTURE_STATE === 'set', 'set between');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

const IN_LOOP = [
  "const { group, test, assert, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('loop');",
  '',
  '  for (const n of [1, 2]) {',
  '    await test(`case ${n}`, () => {',
  "      assert(n > 0, 'positive');",
  '    });',
  '  }',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

const IN_HELPER = [
  "const { group, test, assert, summary, selfRun } = require('./lib/harness');",
  '',
  'const named = async (name) => {',
  '  await test(name, () => {',
  "    assert(name.length > 0, 'named');",
  '  });',
  '};',
  '',
  'const cases = async () => {',
  "  group('helper');",
  '',
  "  await named('first');",
  "  await named('second');",
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

const ON_DOOR = [
  "const assert = require('node:assert/strict');",
  "const { describe, test } = require('./lib/harness');",
  '',
  "describe('already on the door', () => {",
  "  test('a case', () => {",
  '    assert.strictEqual(1 + 1, 2);',
  '  });',
  '});',
  '',
].join('\n');

const ON_NODE_TEST = [
  "const { describe, test } = require('node:test');",
  "const assert = require('node:assert');",
  '',
  "describe('already on node:test', () => {",
  "  test('a case', () => {",
  '    assert.strictEqual(1 + 1, 2);',
  '  });',
  '});',
  '',
].join('\n');

// Two testUnless aliases, one beside the runner and one in it, the outer on a `||`
// condition, each under a comment and between blank lines.
const ALIASED = [
  "const { group, test, assert, testUnless, summary, selfRun } = require('./lib/harness');",
  '',
  "const IS_A = process.env.FIXTURE_A === '1';",
  "const IS_B = process.env.FIXTURE_B === '1';",
  'const ODD = process.pid % 2 === 1;',
  '',
  '// Neither flag may be set for the outer case.',
  "const lockTest = testUnless(IS_A || IS_B, 'needs neither flag');",
  '',
  'const cases = async () => {',
  "  group('aliases');",
  '',
  '  // Only an even pid runs the inner case.',
  "  const runTest = testUnless(ODD, 'odd pids only');",
  '',
  "  await lockTest('a case on the outer alias', () => {",
  "    assert(!IS_A, 'no flag a');",
  '  });',
  '',
  "  await runTest('a case on the inner alias', () => {",
  "    assert(!ODD, 'an even pid');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// A testUnless alias imported from a helper file, beside that helper.
const IMPORTED_ALIAS = [
  "const { group, assert, summary, selfRun } = require('./lib/harness');",
  "const { pidTest } = require('./lib/pid-test');",
  '',
  'const cases = async () => {',
  "  group('an imported alias');",
  '',
  "  await pidTest('a case on a helper alias', () => {",
  "    assert(process.pid > 0, 'a pid');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');
const PID_TEST_HELPER = [
  "const { testUnless } = require('./harness');",
  '',
  "module.exports = { pidTest: testUnless(process.platform === 'win32', 'no pid on Windows') };",
  '',
].join('\n');

// One case gated by testUnless on the constant MISSING, whose value is `missing`.
const GATED = (missing) => [
  "const { group, test, assert, testUnless, summary, selfRun } = require('./lib/harness');",
  '',
  `const MISSING = ${missing};`,
  '',
  'const cases = async () => {',
  "  group('gated');",
  '',
  "  await testUnless(MISSING, 'needs the tool')('the gated case', () => {",
  "    assert(1 + 1 === 2, 'sums');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// One case whose assertEq first argument is a template with a template nested in its
// placeholder, a comma between that inner template's placeholders; `rest` follows it.
const NESTED_TEMPLATE = (rest) => [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('nested');",
  '',
  "  await test('a template nested in a placeholder', () => {",
  "    const rows = ['a', 'b'];",
  `    assertEq(\`\${rows.map((row) => \`\${row},\${row}\`).join('')}\`, ${rest});`,
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');
// No message, and a wanted value the rows never equal.
const NESTED_BARE = NESTED_TEMPLATE("'not the rows'");
const NESTED_WITH_MESSAGE = NESTED_TEMPLATE("'not the rows', 'rows joined'");

// A testUnless alias declared and used in the first group, its condition ODD declared
// there too or at the top; the second group's one case is on the alias or a plain
// test, and no case body reads ODD.
const ALIAS_IN_GROUPS = ({ topLevelOdd, secondOnAlias }) => [
  "const { group, test, assert, testUnless, summary, selfRun } = require('./lib/harness');",
  '',
  ...(topLevelOdd ? ['const ODD = process.pid % 2 === 1;', ''] : []),
  'const cases = async () => {',
  "  group('first');",
  '',
  ...(topLevelOdd ? [] : ['  const ODD = process.pid % 2 === 1;']),
  "  const oddTest = testUnless(ODD, 'odd pids only');",
  '',
  "  await oddTest('a case in the first group', () => {",
  "    assert(1 + 1 === 2, 'sums');",
  '  });',
  '',
  "  group('second');",
  '',
  `  await ${secondOnAlias ? 'oddTest' : 'test'}('a case in the second group', () => {`,
  "    assert(2 + 2 === 4, 'sums again');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');
const ALIAS_ACROSS_GROUPS = ALIAS_IN_GROUPS({ topLevelOdd: false, secondOnAlias: true });
const ALIAS_IN_FIRST_GROUP = ALIAS_IN_GROUPS({ topLevelOdd: false, secondOnAlias: false });
const ALIAS_ON_TOP_CONSTANT = ALIAS_IN_GROUPS({ topLevelOdd: true, secondOnAlias: true });

// A top-level `run` of the file's own, a spawnSync of node, called in both cases.
// The module name stands apart so this file's text holds no import of it.
const CP = 'child_process';
const OWN_RUN_DECL = "const run = (args) => spawnSync(process.execPath, args, { encoding: 'utf8' });";
const OWN_RUN_CALLS = ["run(['-e', 'process.exit(3)'])", "run(['-p', '6 * 7'])"];
const OWN_RUN = [
  `const { spawnSync } = require('${CP}');`,
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  '',
  OWN_RUN_DECL,
  '',
  'const cases = async () => {',
  "  group('an own run');",
  '',
  "  await test('node exits with the code it is told', () => {",
  `    assertEq(${OWN_RUN_CALLS[0]}.status, 3, 'exit 3');`,
  '  });',
  '',
  "  await test('node prints what it evaluates', () => {",
  `    assertEq(${OWN_RUN_CALLS[1]}.stdout.trim(), '42', 'forty-two');`,
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// A case body's own `log`, an array it pushes to; the harness require names no log.
const OWN_LOG_LINES = ['    const log = [];', "    log.push('first');", "    log.push('second');"];
const OWN_LOG = [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('an own log');",
  '',
  "  await test('each step lands in the log in order', () => {",
  ...OWN_LOG_LINES,
  "    assertEq(log.join(','), 'first,second', 'two steps in order');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// A function whose parameter is named run, called from the one case.
const RUN_PARAM_FN = ['function twice(run) {', '  return [run(), run()];', '}'].join('\n');
const RUN_PARAM = [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  '',
  RUN_PARAM_FN,
  '',
  'const cases = async () => {',
  "  group('a run parameter');",
  '',
  "  await test('the function handed in is called twice', () => {",
  '    let n = 0;',
  "    assertEq(twice(() => { n += 1; return n; }).join(','), '1,2', 'called twice');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// run and log taken from the harness and called as the harness words, log on line 7.
const HARNESS_RUN_LOG = [
  "const { group, test, assertEq, run, log, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('harness words');",
  '',
  "  await test('the harness run starts node', () => {",
  "    log('starting node');",
  "    const res = run(process.execPath, ['-e', 'process.exit(0)']);",
  "    assertEq(res.status, 0, 'node exits 0');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// expect taken from the harness and called in a case, a word the door does not carry.
const HARNESS_EXPECT = [
  "const { group, test, expect, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('harness expect');",
  '',
  "  await test('one and one make two', () => {",
  "    expect(1 + 1, 'sums').toBe(2);",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// log taken from the harness, and one case body declaring a log of its own;
// SHADOW_LOG_LINES is that body as converted, its assertEq mapped.
const SHADOW_LOG_LINES = ['    const log = [];', "    log.push('first');", "    assert.strictEqual(log.length, 1, 'one entry');"];
const SHADOWED_LOG = [
  "const { group, test, assertEq, log, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('a shadowed log');",
  '',
  "  await test('a plain case', () => {",
  "    assertEq(1 + 1, 2, 'sums');",
  '  });',
  '',
  "  await test('a case with a log of its own', () => {",
  '    const log = [];',
  "    log.push('first');",
  "    assertEq(log.length, 1, 'one entry');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// A top-level arrow whose parameter is log, with no semicolon; the require names no log.
const LOG_PARAM_LINE = 'const size = (log) => log.length';
const LOG_PARAM = [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  '',
  LOG_PARAM_LINE,
  '',
  'const cases = async () => {',
  "  group('a log parameter');",
  '',
  "  await test('the size of two lines is two', () => {",
  "    assertEq(size(['a', 'b']), 2, 'two lines');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// A top-level function named log, called in two cases; the require names no log.
const LOG_FN = ['const lines = [];', '', 'function log(line) {', '  lines.push(line);', '}'].join('\n');
const LOG_FN_CALLS = ["    log('first');", "    log('second');"];
const LOG_FUNCTION = [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  '',
  LOG_FN,
  '',
  'const cases = async () => {',
  "  group('a log function');",
  '',
  "  await test('the first line lands', () => {",
  LOG_FN_CALLS[0],
  "    assertEq(lines.length, 1, 'one line');",
  '  });',
  '',
  "  await test('the second line lands after it', () => {",
  LOG_FN_CALLS[1],
  "    assertEq(lines.join(','), 'first,second', 'two lines in order');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// log taken from the harness, `head` above the runner, `body` inside its one case.
const LOG_TAKEN = (head, body) => [
  "const { group, test, assertEq, log, summary, selfRun } = require('./lib/harness');",
  '',
  ...head,
  '',
  'const cases = async () => {',
  "  group('a harness log');",
  '',
  "  await test('a case calling the harness log', () => {",
  ...body,
  "    assertEq(1 + 1, 2, 'sums');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');
const LOG_DEFAULT = LOG_TAKEN(['const note = (msg, sink = log) => sink(msg);'], ["    log('step');"]);
const LOG_NAMED_FN = LOG_TAKEN(['const noop = function log() {};'], ["    log('step');", '    noop();']);
const LOG_EXPR_ARROW = LOG_TAKEN([], ['    const first = (log) => log[0]', "    log('step');", "    assertEq(first(['a']), 'a', 'the first');"]);

// A first harness require taking no log, `head` below it, `body` in the one case
// above its log('x') call: log comes from a require in some other form.
const LOG_BY_REQUIRE = (head, body) => [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  ...head,
  '',
  'const cases = async () => {',
  "  group('a log by another require');",
  '',
  "  await test('a case calling log', () => {",
  ...body,
  "    log('x');",
  "    assertEq(1 + 1, 2, 'sums');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');
const LOG_REQUIRE_IN_CASE = LOG_BY_REQUIRE([], ["    const { log } = require('./lib/harness');"]);
const LOG_REQUIRE_NO_SEMI = LOG_BY_REQUIRE(["const { log } = require('./lib/harness')"], []);
const LOG_REQUIRE_LET = LOG_BY_REQUIRE(["let { log } = require('./lib/harness');"], []);
const LOG_REQUIRE_MEMBER = LOG_BY_REQUIRE(["const log = require('./lib/harness').log;"], []);
const LOG_REQUIRE_WHOLE = LOG_BY_REQUIRE(["const h = require('./lib/harness');", 'const { log } = h;'], []);
const LOG_REQUIRE_SPELLED = LOG_BY_REQUIRE(["const h = require('./lib/harness.js');", 'const log = h.log;'], []);
const LOG_REQUIRE_ASSIGNED = LOG_BY_REQUIRE(["let log; ({ log } = require('./lib/harness'));"], []);

// The one harness line typed with no space after const, taking log, called in the case.
const LOG_NO_SPACE = [
  "const{ group, test, assertEq, log, summary, selfRun } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('a harness line with no space');",
  '',
  "  await test('a case calling log', () => {",
  "    log('x');",
  "    assertEq(1 + 1, 2, 'sums');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

// Two require lines reading the harness, the second taking log, called in the case.
const LOG_SECOND_REQUIRE = [
  "const { group, test, assertEq, summary, selfRun } = require('./lib/harness');",
  "const { log } = require('./lib/harness');",
  '',
  'const cases = async () => {',
  "  group('a second require');",
  '',
  "  await test('a case calling the harness log', () => {",
  "    log('x');",
  "    assertEq(1 + 1, 2, 'sums');",
  '  });',
  '};',
  '',
  ...OLD_TAIL,
].join('\n');

const crlf = (text) => text.replace(/\n/g, '\r\n');

// A scratch folder holding `files` (path from it to text); returns the folder.
const mkSuites = (files) => {
  const root = mkTmp('convert-');
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
};

const read = (root, rel) => fs.readFileSync(path.join(root, rel));
const readText = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Every file under `root` as path to bytes, so a run that writes nothing leaves it equal.
const snapshot = (root) => Object.fromEntries(fs.readdirSync(root, { recursive: true })
  .filter((rel) => fs.statSync(path.join(root, rel)).isFile())
  .sort()
  .map((rel) => [rel, fs.readFileSync(path.join(root, rel))]));

// A scratch parent holding `repo/` (the start folder: a convertible suite, a helper,
// a test/ folder) and, beside it, a suite outside the start folder.
const mkRefusals = () => {
  const parent = mkSuites({
    'repo/test/two.test.js': TWO_GROUPS,
    'repo/test/lib/seam.js': "module.exports = { seam: true };\n",
    'outside.test.js': TWO_GROUPS,
  });
  return { parent, repo: path.join(parent, 'repo') };
};

// The four paths no suite matches: a folder with no suite, a non-suite file, a missing file, one outside.
const NO_SUITE_ARGS = ['test/lib', 'test/lib/seam.js', 'test/missing.test.js', '../outside.test.js'];

// `workkit convert` run from `root` with `args`: its exit, every printed line
// (stdout's and stderr's, colours stripped, blanks dropped) and the whole output.
const convert = (root, args) => {
  const res = run(process.execPath, [CORE_BIN, 'convert', ...args], { cwd: root });
  const said = stripVTControlCharacters(res.output);
  return { code: res.status, lines: said.split(/\r?\n/).filter((line) => line.trim()), said };
};

// The names the require line of the converted `text` destructures, sorted.
const requiredNames = (text) => {
  const line = text.match(/const \{([^}]*)\} = require\('\.\/lib\/harness'\)/);
  assert.ok(line, `a destructured require of ./lib/harness, got:\n${text}`);
  return line[1].split(',').map((name) => name.trim()).filter(Boolean).sort();
};

// Each `ok`/`not ok` line of a TAP run as `<indent> <ok|not ok> <name>`.
const tapResults = (output) => output.split(/\r?\n/)
  .map((line) => line.match(/^( *)(ok|not ok) \d+ - (.*)$/))
  .filter(Boolean)
  .map(([, indent, verdict, name]) => `${indent.length} ${verdict} ${name}`);

describe('workkit convert: a convertible suite', () => {
  test('two groups of two awaited cases become two describe blocks of two test calls, on the door\'s names, with no export, summary or selfRun', () => {
    const root = mkSuites({ 'test/two.test.js': TWO_GROUPS, 'test/lib/harness.js': DOOR_REEXPORT });
    const { code, said } = convert(root, ['test/two.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const text = readText(root, 'test/two.test.js');
    assert.deepStrictEqual(requiredNames(text), ['describe', 'test'], `the door's names the file uses, got:\n${text}`);
    assert.ok(!text.includes('module.exports'), `no export, got:\n${text}`);
    assert.ok(!text.includes('summary'), `no summary, got:\n${text}`);
    assert.ok(!text.includes('selfRun'), `no selfRun, got:\n${text}`);
    const ran = run(process.execPath, ['--test-reporter=tap', 'test/two.test.js'], { cwd: root, env: aloneEnv() });
    assert.strictEqual(ran.status, 0, `the converted file runs green on Node's runner, got: ${ran.output}`);
    assert.deepStrictEqual(tapResults(ran.stdout), [
      '4 ok one and two make three',
      '4 ok zero changes nothing',
      '0 ok adding',
      '4 ok the order does not matter',
      '4 ok a negative subtracts',
      '0 ok ordering',
    ], 'two describe blocks, each holding its two cases');
  });

  test('assert, assertEq, skip and testUnless each map as the Spec lists, every message kept', () => {
    const root = mkSuites({ 'test/mapping.test.js': MAPPING });
    const { code, said } = convert(root, ['test/mapping.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const text = readText(root, 'test/mapping.test.js');
    for (const mapped of [
      "assert.ok(double(base) === 8, 'doubles the base')",
      "assert.strictEqual(double(base), 8, 'eight from four')",
      "test('a skipped case', { skip: 'no widget on this machine' })",
      "test('a gated case', { skip: ODD ? 'odd pids only' : false }, () => {",
      "assert.strictEqual(double(1), 2, 'two from one')",
    ]) assert.ok(text.includes(mapped), `holds ${mapped}, got:\n${text}`);
  });

  test('assert and assertEq become Node\'s assert.ok and assert.strictEqual under the node:assert/strict line, and node <file> passes', () => {
    const root = mkSuites({ 'test/mapping.test.js': MAPPING, 'test/lib/harness.js': DOOR_REEXPORT });
    const { code, said } = convert(root, ['test/mapping.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const text = readText(root, 'test/mapping.test.js');
    const lines = text.split('\n');
    const at = lines.indexOf("const assert = require('node:assert/strict');");
    assert.ok(at >= 0, `the node:assert/strict line above the door's require, got:\n${text}`);
    assert.match(lines.slice(at + 1).join('\n'), /require\('\.\/lib\/harness'\)/, `the node:assert/strict line above the door's require, got:\n${text}`);
    const ran = run(process.execPath, ['test/mapping.test.js'], { cwd: root, env: aloneEnv() });
    assert.strictEqual(ran.status, 0, `node <file> passes, got: ${ran.output}`);
  });

  test('a converted file with no assertion gains no assert line', () => {
    const root = mkSuites({ 'test/bare.test.js': NO_ASSERTION });
    const { code, said } = convert(root, ['test/bare.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const text = readText(root, 'test/bare.test.js');
    assert.ok(said.includes('converted test/bare.test.js'), `converted, got: ${said}`);
    assert.doesNotMatch(text, /\bassert\b/, `no assert line, got:\n${text}`);
  });

  test('a division after a postfix ++, on a line with an assertEq, converts whole: no removed word left', () => {
    const root = mkSuites({ 'test/steps.test.js': STEP_DIVIDES });
    const { code, said } = convert(root, ['test/steps.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(readText(root, 'test/steps.test.js'), [
      "const assert = require('node:assert/strict');",
      "const { describe, test } = require('./lib/harness');",
      '',
      "describe('steps', () => {",
      "  test('a step before a division', () => {",
      '    let count = 2;',
      '    let total = 0;',
      "    total = count++ / 2; assert.strictEqual(total, 1, 'half the count');",
      '  });',
      '});',
      '',
    ].join('\n'));
  });

  test('a converted suite passes node --check', () => {
    const root = mkSuites({ 'test/mapping.test.js': MAPPING });
    const { code, said } = convert(root, ['test/mapping.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.notStrictEqual(readText(root, 'test/mapping.test.js'), MAPPING, 'the file was rewritten');
    const checked = run(process.execPath, ['--check', 'test/mapping.test.js'], { cwd: root });
    assert.strictEqual(checked.status, 0, `node --check passes, got: ${checked.output}`);
  });
});

describe('workkit convert: a testUnless condition at run time', () => {
  test('a condition that is an empty string: the converted case runs and passes, never skipped', () => {
    const root = mkSuites({ 'test/gated.test.js': GATED("''"), 'test/lib/harness.js': DOOR_REEXPORT });
    const { code, said } = convert(root, ['test/gated.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const ran = run(process.execPath, ['--test-reporter=tap', 'test/gated.test.js'], { cwd: root, env: aloneEnv() });
    assert.strictEqual(ran.status, 0, `the converted file runs green, got: ${ran.output}`);
    assert.deepStrictEqual(tapResults(ran.stdout), ['4 ok the gated case', '0 ok gated'], `the case ran, got: ${ran.stdout}`);
    assert.deepStrictEqual(ran.stdout.split(/\r?\n/).filter((line) => /^# (pass|skipped) /.test(line)), ['# pass 1', '# skipped 0'], 'one pass, none skipped');
  });

  test('a true condition: the converted case is skipped with its reason', () => {
    const root = mkSuites({ 'test/gated.test.js': GATED("'no tool here'"), 'test/lib/harness.js': DOOR_REEXPORT });
    const { code, said } = convert(root, ['test/gated.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const ran = run(process.execPath, ['--test-reporter=tap', 'test/gated.test.js'], { cwd: root, env: aloneEnv() });
    assert.strictEqual(ran.status, 0, `a skip is no failure, got: ${ran.output}`);
    assert.deepStrictEqual(tapResults(ran.stdout), ['4 ok the gated case # SKIP needs the tool', '0 ok gated'], `skipped with the reason, got: ${ran.stdout}`);
    assert.deepStrictEqual(ran.stdout.split(/\r?\n/).filter((line) => /^# (pass|skipped) /.test(line)), ['# pass 0', '# skipped 1'], 'none passed, one skipped');
  });

  test('a template nested in a placeholder: left and listed naming the nested template, or converted to an assertion that runs', () => {
    const root = mkSuites({ 'test/nested.test.js': NESTED_BARE, 'test/lib/harness.js': DOOR_REEXPORT });
    const { code, lines, said } = convert(root, ['test/nested.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    if (readText(root, 'test/nested.test.js') === NESTED_BARE) {
      const left = lines.find((line) => /^left test\/nested\.test\.js:\d+ \S/.test(line));
      assert.ok(left, `listed as left with its line, got: ${said}`);
      assert.match(left, /nested/i, `the why names a nested template, got: ${left}`);
      assert.match(left, /template/i, `the why names a nested template, got: ${left}`);
      return;
    }
    assert.match(said, /^converted test\/nested\.test\.js \(/m, `listed as converted, got: ${said}`);
    const ran = run(process.execPath, ['--test-reporter=tap', 'test/nested.test.js'], { cwd: root, env: aloneEnv() });
    assert.strictEqual(ran.status, 1, `the wanted value never matches, so the assertion fails the run, got: ${ran.output}\n${readText(root, 'test/nested.test.js')}`);
  });

  test('a nested template in an assertEq with a message: the suite is left byte for byte and listed', () => {
    const root = mkSuites({ 'test/nested.test.js': NESTED_WITH_MESSAGE });
    const { code, said } = convert(root, ['test/nested.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(readText(root, 'test/nested.test.js'), NESTED_WITH_MESSAGE, 'left as it was');
    assert.match(said, /^left test\/nested\.test\.js:\d+ \S/m, `listed as left with its line and why, got: ${said}`);
  });
});

describe('workkit convert: a file it leaves', () => {
  test('a statement between two cases that is no constant: the file is left byte for byte and listed at its line with why', () => {
    const root = mkSuites({ 'test/between.test.js': BETWEEN });
    const before = read(root, 'test/between.test.js');
    const { code, said } = convert(root, ['test/between.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(read(root, 'test/between.test.js').equals(before), `left byte for byte, got:\n${readText(root, 'test/between.test.js')}`);
    assert.match(said, /^left test\/between\.test\.js:10 \S/m, `a "left test/between.test.js:10 <why>" line, got: ${said}`);
  });

  test('cases in a loop or in a helper function: each file is left byte for byte and listed', () => {
    const root = mkSuites({ 'test/helper.test.js': IN_HELPER, 'test/loop.test.js': IN_LOOP });
    const { code, said } = convert(root, ['test/helper.test.js', 'test/loop.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    for (const [rel, text] of [['test/helper.test.js', IN_HELPER], ['test/loop.test.js', IN_LOOP]]) {
      assert.strictEqual(readText(root, rel), text, `${rel} left as it was`);
      const listed = new RegExp(`^left ${rel.replace(/\./g, '\\.')}:\\d+ \\S`, 'm');
      assert.match(said, listed, `${rel} listed as left with its line and why, got: ${said}`);
    }
  });

  test('a file already on Node\'s functions, through the door or node:test: left untouched and never listed as converted', () => {
    const root = mkSuites({ 'test/door.test.js': ON_DOOR, 'test/node.test.js': ON_NODE_TEST });
    const { code, said } = convert(root, ['test/door.test.js', 'test/node.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(readText(root, 'test/door.test.js'), ON_DOOR, 'the door suite untouched');
    assert.strictEqual(readText(root, 'test/node.test.js'), ON_NODE_TEST, 'the node:test suite untouched');
    assert.doesNotMatch(said, /^converted /m, `nothing listed as converted, got: ${said}`);
  });
});

describe('workkit convert: runs and lines', () => {
  test('run twice: the second run changes no file', () => {
    const root = mkSuites({ 'test/mapping.test.js': MAPPING, 'test/two.test.js': TWO_GROUPS });
    const args = ['test/mapping.test.js', 'test/two.test.js'];
    const first = convert(root, args);
    assert.ok(first.lines.includes('converted test/two.test.js (4 cases)'), `the first run converts, got: ${first.said}`);
    const once = args.map((rel) => read(root, rel));
    const second = convert(root, args);
    assert.strictEqual(second.code, 0, `the second run exits 0, got: ${second.said}`);
    args.forEach((rel, i) => assert.ok(read(root, rel).equals(once[i]), `${rel} unchanged by the second run, got:\n${readText(root, rel)}`));
  });

  test('no path converts every suite the runner finds, and nothing under node_modules', () => {
    const root = mkSuites({
      'test/a.test.js': TWO_GROUPS,
      'test/deep/b.test.js': TWO_GROUPS,
      'node_modules/pkg/c.test.js': TWO_GROUPS,
    });
    const { code, lines, said } = convert(root, []);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual([...lines].sort(), [
      'converted test/a.test.js (4 cases)',
      'converted test/deep/b.test.js (4 cases)',
    ], 'one line per suite found, none for node_modules');
    assert.strictEqual(readText(root, 'node_modules/pkg/c.test.js'), TWO_GROUPS, 'the node_modules file untouched');
  });

  test('one line per file, converted with its case count or left with its line, and exit 0 though a file was left', () => {
    const root = mkSuites({ 'test/between.test.js': BETWEEN, 'test/two.test.js': TWO_GROUPS });
    const { code, lines, said } = convert(root, ['test/between.test.js', 'test/two.test.js']);
    assert.strictEqual(code, 0, `exit 0 whatever it left, got: ${said}`);
    assert.strictEqual(lines.length, 2, `one line per file, got: ${said}`);
    assert.ok(lines.includes('converted test/two.test.js (4 cases)'), `the converted line, got: ${said}`);
    assert.match(said, /^left test\/between\.test\.js:10 \S/m, `the left line, got: ${said}`);
  });

  test('a suite of one case: its converted line counts 1 case', () => {
    const root = mkSuites({ 'test/one.test.js': GATED("''") });
    const { code, lines, said } = convert(root, ['test/one.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/one.test.js (1 case)'), `the singular count, got: ${said}`);
  });
});

describe('workkit convert: testUnless aliases', () => {
  test('a testUnless alias in the file, beside the runner or in it: each call maps to test with its skip, the alias line is gone, its comment stays and no blank run is left', () => {
    const root = mkSuites({ 'test/aliased.test.js': ALIASED });
    const { code, lines, said } = convert(root, ['test/aliased.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/aliased.test.js (2 cases)'), `converted with its two cases, got: ${said}`);
    const text = readText(root, 'test/aliased.test.js');
    for (const mapped of [
      [
        'const ODD = process.pid % 2 === 1;',
        '',
        '// Neither flag may be set for the outer case.',
        '',
        "describe('aliases', () => {",
        '',
      ].join('\n'),
      [
        '  // Only an even pid runs the inner case.',
        '',
        "  test('a case on the outer alias', { skip: (IS_A || IS_B) ? 'needs neither flag' : false }, () => {",
        '',
      ].join('\n'),
      "test('a case on the inner alias', { skip: ODD ? 'odd pids only' : false }, () => {",
    ]) assert.ok(text.includes(mapped), `holds ${JSON.stringify(mapped)}, got:\n${text}`);
    for (const gone of ['lockTest', 'runTest', 'testUnless']) assert.ok(!text.includes(gone), `no ${gone} left, got:\n${text}`);
  });

  test('a testUnless alias imported from a helper file: the suite is left byte for byte and listed', () => {
    const root = mkSuites({ 'test/imported.test.js': IMPORTED_ALIAS, 'test/lib/pid-test.js': PID_TEST_HELPER });
    const { code, said } = convert(root, ['test/imported.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(readText(root, 'test/imported.test.js'), IMPORTED_ALIAS, 'the suite left as it was');
    assert.strictEqual(readText(root, 'test/lib/pid-test.js'), PID_TEST_HELPER, 'the helper untouched');
    assert.match(said, /^left test\/imported\.test\.js:\d+ \S/m, `listed as left with its line and why, got: ${said}`);
  });

  test('a testUnless alias on a first-group constant, used in the second group: the suite is left byte for byte and listed naming the constant', () => {
    const root = mkSuites({ 'test/across.test.js': ALIAS_ACROSS_GROUPS });
    const before = read(root, 'test/across.test.js');
    const { code, lines, said } = convert(root, ['test/across.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(read(root, 'test/across.test.js').equals(before), `left byte for byte, got:\n${readText(root, 'test/across.test.js')}`);
    const left = lines.find((line) => /^left test\/across\.test\.js:\d+ \S/.test(line));
    assert.ok(left, `listed as left with its line and why, got: ${said}`);
    assert.match(left, /\bODD\b/, `the why names ODD, got: ${left}`);
  });

  test('a testUnless alias on a first-group constant, used only in the first group: it converts', () => {
    const root = mkSuites({ 'test/first.test.js': ALIAS_IN_FIRST_GROUP });
    const { code, lines, said } = convert(root, ['test/first.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/first.test.js (2 cases)'), `converted with its two cases, got: ${said}`);
    const text = readText(root, 'test/first.test.js');
    for (const mapped of [
      "test('a case in the first group', { skip: ODD ? 'odd pids only' : false }, () => {",
      "test('a case in the second group', () => {",
    ]) assert.ok(text.includes(mapped), `holds ${mapped}, got:\n${text}`);
  });

  test('a testUnless alias on a top-level constant, used in two groups: it converts', () => {
    const root = mkSuites({ 'test/top.test.js': ALIAS_ON_TOP_CONSTANT });
    const { code, lines, said } = convert(root, ['test/top.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/top.test.js (2 cases)'), `converted with its two cases, got: ${said}`);
    const text = readText(root, 'test/top.test.js');
    for (const mapped of [
      "test('a case in the first group', { skip: ODD ? 'odd pids only' : false }, () => {",
      "test('a case in the second group', { skip: ODD ? 'odd pids only' : false }, () => {",
    ]) assert.ok(text.includes(mapped), `holds ${mapped}, got:\n${text}`);
  });
});

describe('workkit convert: a suite\'s own log or run', () => {
  test('a top-level run of the file\'s own, not taken from the harness: converted, its line and each call unchanged, no door run required', () => {
    const root = mkSuites({ 'test/own-run.test.js': OWN_RUN });
    const { code, lines, said } = convert(root, ['test/own-run.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/own-run.test.js (2 cases)'), `converted with its two cases, got: ${said}`);
    const text = readText(root, 'test/own-run.test.js');
    for (const kept of [`\n${OWN_RUN_DECL}\n`, ...OWN_RUN_CALLS]) assert.ok(text.includes(kept), `holds ${kept}, got:\n${text}`);
    assert.deepStrictEqual(requiredNames(text), ['describe', 'test'], `the door's run never shadows the file's own, got:\n${text}`);
  });

  test('a const log inside a case body, pushed to after it: converted, those lines unchanged', () => {
    const root = mkSuites({ 'test/own-log.test.js': OWN_LOG });
    const { code, lines, said } = convert(root, ['test/own-log.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/own-log.test.js (1 case)'), `converted, got: ${said}`);
    const text = readText(root, 'test/own-log.test.js');
    assert.ok(text.includes(`\n${OWN_LOG_LINES.join('\n')}\n`), `the log lines as written, got:\n${text}`);
    assert.ok(text.includes("assert.strictEqual(log.join(','), 'first,second', 'two steps in order');"), `the assertEq on the log mapped, got:\n${text}`);
  });

  test('a function parameter named run: converted, the function unchanged', () => {
    const root = mkSuites({ 'test/run-param.test.js': RUN_PARAM });
    const { code, lines, said } = convert(root, ['test/run-param.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/run-param.test.js (1 case)'), `converted, got: ${said}`);
    const text = readText(root, 'test/run-param.test.js');
    assert.ok(text.includes(`\n${RUN_PARAM_FN}\n`), `the function as written, got:\n${text}`);
  });

  test('run and log taken from the harness and used as its words: the same line and the same bytes as before the rule', () => {
    const root = mkSuites({ 'test/words.test.js': HARNESS_RUN_LOG });
    const { code, lines, said } = convert(root, ['test/words.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(lines, ['left test/words.test.js:7 uses log, which has no mapped form here'], 'the harness log still has no mapped form');
    assert.strictEqual(readText(root, 'test/words.test.js'), HARNESS_RUN_LOG, 'left byte for byte');
  });

  test('expect taken from the harness and called in a case: left at the call, byte for byte, never a line where expect is undefined', () => {
    const root = mkSuites({ 'test/expect.test.js': HARNESS_EXPECT });
    const { code, lines, said } = convert(root, ['test/expect.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(lines, ['left test/expect.test.js:7 uses expect, which has no mapped form here'], 'the harness expect has no mapped form');
    assert.strictEqual(readText(root, 'test/expect.test.js'), HARNESS_EXPECT, 'left byte for byte');
  });

  test('log taken from the harness and shadowed by a const log in one case body: converted, the harness words mapped, the shadowing lines unchanged', () => {
    const root = mkSuites({ 'test/shadowed.test.js': SHADOWED_LOG });
    const { code, lines, said } = convert(root, ['test/shadowed.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/shadowed.test.js (2 cases)'), `converted with its two cases, got: ${said}`);
    const text = readText(root, 'test/shadowed.test.js');
    assert.deepStrictEqual(requiredNames(text), ['describe', 'test'], `the harness log dropped from the require, got:\n${text}`);
    assert.ok(text.includes("assert.strictEqual(1 + 1, 2, 'sums');"), `the plain case's assertEq mapped, got:\n${text}`);
    assert.ok(text.includes(`\n${SHADOW_LOG_LINES.join('\n')}\n`), `the shadowing lines as written, got:\n${text}`);
  });

  test('the converted own-run suite, run by workkit test: its two cases pass', () => {
    const root = mkSuites({ 'test/own-run.test.js': OWN_RUN, 'test/lib/harness.js': DOOR_REEXPORT });
    const converted = convert(root, ['test/own-run.test.js']);
    assert.ok(converted.lines.includes('converted test/own-run.test.js (2 cases)'), `converted, got: ${converted.said}`);
    const ran = run(process.execPath, [CORE_BIN, 'test', 'test/own-run.test.js'], { cwd: root, env: aloneEnv() });
    const said = stripVTControlCharacters(ran.output);
    assert.strictEqual(ran.status, 0, `the run is green, got: ${said}`);
    assert.match(said, /^2 passed, 0 failed \(/m, `both cases passed, got: ${said}`);
  });

  test('a top-level arrow with a log parameter and no semicolon, no log from the harness: converted, the line unchanged, and workkit test passes it', () => {
    const root = mkSuites({ 'test/log-param.test.js': LOG_PARAM, 'test/lib/harness.js': DOOR_REEXPORT });
    const { code, lines, said } = convert(root, ['test/log-param.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/log-param.test.js (1 case)'), `converted, got: ${said}`);
    const text = readText(root, 'test/log-param.test.js');
    assert.ok(text.includes(`\n${LOG_PARAM_LINE}\n`), `the arrow as written, got:\n${text}`);
    const ran = run(process.execPath, [CORE_BIN, 'test', 'test/log-param.test.js'], { cwd: root, env: aloneEnv() });
    const out = stripVTControlCharacters(ran.output);
    assert.strictEqual(ran.status, 0, `the run is green, got: ${out}`);
    assert.match(out, /^1 passed, 0 failed \(/m, `the case passed, got: ${out}`);
  });

  test('a top-level function named log called in two cases, no log from the harness: converted, the function and its calls unchanged', () => {
    const root = mkSuites({ 'test/log-fn.test.js': LOG_FUNCTION });
    const { code, lines, said } = convert(root, ['test/log-fn.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/log-fn.test.js (2 cases)'), `converted with its two cases, got: ${said}`);
    const text = readText(root, 'test/log-fn.test.js');
    for (const kept of [`\n${LOG_FN}\n`, ...LOG_FN_CALLS.map((call) => `\n${call}\n`)]) {
      assert.ok(text.includes(kept), `holds ${JSON.stringify(kept)}, got:\n${text}`);
    }
  });

  test('log from the harness, called in a case, beside a helper whose default value names log: left at the helper, byte for byte', () => {
    const root = mkSuites({ 'test/default.test.js': LOG_DEFAULT });
    const { code, lines, said } = convert(root, ['test/default.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(lines, ['left test/default.test.js:3 uses log, which has no mapped form here']);
    assert.strictEqual(readText(root, 'test/default.test.js'), LOG_DEFAULT, 'left byte for byte');
  });

  test('log from the harness, called in a case, beside a function expression named log: left at it, byte for byte', () => {
    const root = mkSuites({ 'test/named-fn.test.js': LOG_NAMED_FN });
    const { code, lines, said } = convert(root, ['test/named-fn.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(lines, ['left test/named-fn.test.js:3 uses log, which has no mapped form here']);
    assert.strictEqual(readText(root, 'test/named-fn.test.js'), LOG_NAMED_FN, 'left byte for byte');
  });

  test('log from the harness, an expression-bodied arrow with a log parameter and a harness log call on the next line: left at the arrow, byte for byte', () => {
    const root = mkSuites({ 'test/expr-arrow.test.js': LOG_EXPR_ARROW });
    const { code, lines, said } = convert(root, ['test/expr-arrow.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(lines, ['left test/expr-arrow.test.js:8 uses log, which has no mapped form here']);
    assert.strictEqual(readText(root, 'test/expr-arrow.test.js'), LOG_EXPR_ARROW, 'left byte for byte');
  });

  test('two require lines reading the harness, the second taking log, and a log call in a case: left, byte for byte', () => {
    const root = mkSuites({ 'test/two-requires.test.js': LOG_SECOND_REQUIRE });
    const { code, lines, said } = convert(root, ['test/two-requires.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(lines, ['left test/two-requires.test.js:2 uses log, which has no mapped form here']);
    assert.strictEqual(readText(root, 'test/two-requires.test.js'), LOG_SECOND_REQUIRE, 'left byte for byte');
  });

  for (const [form, rel, text, line] of [
    ['a destructured harness require of log inside a case body', 'test/in-case.test.js', LOG_REQUIRE_IN_CASE, 7],
    ['a second top-level harness require of log with no semicolon', 'test/no-semi.test.js', LOG_REQUIRE_NO_SEMI, 2],
    ['a second top-level harness require of log on let', 'test/let.test.js', LOG_REQUIRE_LET, 2],
    ['a top-level log read as .log off the harness require', 'test/member.test.js', LOG_REQUIRE_MEMBER, 2],
    ['the harness module bound whole, then log destructured off it', 'test/whole.test.js', LOG_REQUIRE_WHOLE, 3],
    ['the one harness line typed const{ with no space, taking log', 'test/no-space.test.js', LOG_NO_SPACE, 7],
    ['the harness bound whole as ./lib/harness.js, then log read off it', 'test/spelled.test.js', LOG_REQUIRE_SPELLED, 3],
    ['log declared, then assigned from a destructured harness require', 'test/assigned.test.js', LOG_REQUIRE_ASSIGNED, 2],
  ]) {
    test(`${form}, and a log call in a case: left, byte for byte`, () => {
      const root = mkSuites({ [rel]: text });
      const { code, lines, said } = convert(root, [rel]);
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.deepStrictEqual(lines, [`left ${rel}:${line} uses log, which has no mapped form here`]);
      assert.strictEqual(readText(root, rel), text, 'left byte for byte');
    });
  }
});

describe('workkit convert: CRLF line ends', () => {
  test('a CRLF suite converts with CRLF on every line', () => {
    const root = mkSuites({ 'test/two.test.js': crlf(TWO_GROUPS) });
    const { code, lines, said } = convert(root, ['test/two.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/two.test.js (4 cases)'), `converted, got: ${said}`);
    const text = readText(root, 'test/two.test.js');
    assert.ok(text.includes("describe('adding', "), `rewritten onto describe, got:\n${JSON.stringify(text)}`);
    assert.doesNotMatch(text, /(^|[^\r])\n/, `no bare LF, got:\n${JSON.stringify(text)}`);
  });

  test('a CRLF suite that is left keeps its exact bytes', () => {
    const root = mkSuites({ 'test/between.test.js': crlf(BETWEEN) });
    const before = read(root, 'test/between.test.js');
    const { code, said } = convert(root, ['test/between.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(read(root, 'test/between.test.js').equals(before), `left byte for byte, got:\n${JSON.stringify(readText(root, 'test/between.test.js'))}`);
    assert.match(said, /^left test\/between\.test\.js:10 \S/m, `listed at line 10, got: ${said}`);
  });
});

describe('workkit convert: paths', () => {
  test('a path written with \\ is read as written with /', () => {
    const root = mkSuites({ 'test/two.test.js': TWO_GROUPS });
    const { code, lines, said } = convert(root, ['test\\two.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(lines.includes('converted test/two.test.js (4 cases)'), `converted, got: ${said}`);
    assert.notStrictEqual(readText(root, 'test/two.test.js'), TWO_GROUPS, 'the file was rewritten');
  });

  test('a folder holding each old-shape suite under it converts them all, and no suite outside it', () => {
    const root = mkSuites({
      'test/hooks/a.test.js': TWO_GROUPS,
      'test/hooks/deep/b.test.js': TWO_GROUPS,
      'test/other.test.js': TWO_GROUPS,
    });
    const { code, lines, said } = convert(root, ['test/hooks']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual([...lines].sort(), [
      'converted test/hooks/a.test.js (4 cases)',
      'converted test/hooks/deep/b.test.js (4 cases)',
    ], 'one line per suite under the folder');
    assert.strictEqual(readText(root, 'test/other.test.js'), TWO_GROUPS, 'the suite outside it untouched');
  });

  test('a folder with no suite, a non-suite file, a missing file and a file outside the start folder: each is No suite matches <arg>, exit 1, nothing written', () => {
    for (const arg of NO_SUITE_ARGS) {
      const { parent, repo } = mkRefusals();
      const before = snapshot(parent);
      const { code, lines, said } = convert(repo, [arg]);
      assert.strictEqual(code, 1, `${arg}: exit 1, got: ${said}`);
      assert.ok(lines.includes(`No suite matches ${arg}`), `${arg}: the refusal line, got: ${said}`);
      assert.deepStrictEqual(snapshot(parent), before, `${arg}: no file changed`);
    }
  });

  test('a good path before a refused one: the refusal stands and the good file is not written either', () => {
    for (const arg of NO_SUITE_ARGS) {
      const { parent, repo } = mkRefusals();
      const before = snapshot(parent);
      const { code, lines, said } = convert(repo, ['test/two.test.js', arg]);
      assert.strictEqual(code, 1, `${arg}: exit 1, got: ${said}`);
      assert.ok(lines.includes(`No suite matches ${arg}`), `${arg}: the refusal line, got: ${said}`);
      assert.deepStrictEqual(snapshot(parent), before, `${arg}: no file changed, test/two.test.js included`);
    }
  });
});

describe('workkit convert: the global command', () => {
  test('workflow/workkit.js convert <file> in a repo converts it as the package bin does', () => {
    const world = mkWorld({ claude: false });
    const repo = mkSuites({ 'test/two.test.js': TWO_GROUPS });
    run('git', ['init', '-q'], { cwd: repo });
    const { code, said } = runCli(world, ['convert', 'test/two.test.js'], { cwd: repo, env: { PATH: joinPath(NODE_DIR, world.env.PATH) } });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(stripVTControlCharacters(said).split(/\r?\n/).includes('converted test/two.test.js (4 cases)'), `the converted line, got: ${said}`);
    const twin = mkSuites({ 'test/two.test.js': TWO_GROUPS });
    assert.strictEqual(convert(twin, ['test/two.test.js']).code, 0, 'the package bin converts the twin');
    assert.strictEqual(readText(repo, 'test/two.test.js'), readText(twin, 'test/two.test.js'), 'the same file the package bin writes');
    cleanup(world.root);
  });

  test('from a nested folder of a repo: a path written from the repo root is found and converted', () => {
    const world = mkWorld({ claude: false });
    const repo = mkSuites({ 'test/two.test.js': TWO_GROUPS, 'packages/foo/index.js': 'module.exports = {};\n' });
    run('git', ['init', '-q'], { cwd: repo });
    const { code, said } = runCli(world, ['convert', 'test/two.test.js'], {
      cwd: path.join(repo, 'packages', 'foo'), env: { PATH: joinPath(NODE_DIR, world.env.PATH) },
    });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(stripVTControlCharacters(said).split(/\r?\n/).includes('converted test/two.test.js (4 cases)'), `the converted line, got: ${said}`);
    assert.ok(readText(repo, 'test/two.test.js').includes("describe('adding', "), `the root's suite rewritten, got:\n${readText(repo, 'test/two.test.js')}`);
    cleanup(world.root);
  });
});
