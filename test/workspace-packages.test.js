// Tests for a run of the kit's runner (packages/core/test/run.js) at a root whose package.json
// lists `workspaces`: after its own suites it runs each workspace package's own `npm test`
// (under a filter, with the filter) in a pool, each block held and printed in folder order;
// a package that does not run the kit's runner fails by name.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, pidIn, alive, endTree, SPAWN_TIMEOUT, waitTimedOut,
} = require('./lib/harness');
const { IS_WINDOWS, RUN_JS } = require('./lib/platform');
const {
  TOTALS_LINE, linesOf, headingsOf, totalsOf,
} = require('./lib/run-lists');
const { TOTALS, skipWithoutNpm } = require('./lib/core-repo');
const { coreBin } = require('./lib/workkit-bin');
const { recordArgvJs, readArgv } = require('./lib/argv-log');
const {
  RUNNER, SUITE, MEET, meetCase, stamped, mkWorld, runWith: runWorld,
} = require('./lib/runner-world');
const { STAYS } = require('./lib/supervise');

// The root package.json declaring `workspaces`, none when undefined.
const ROOT = (workspaces) => ({
  'package.json': { name: 'root', private: true, ...(workspaces ? { workspaces } : {}) },
});

// The root's own suite.
const ROOT_SUITE = { 'test/root.test.js': SUITE("test('the root case', () => {});") };

// One case of a suite's text: `name`, its body `body`.
const CASE = (name, body = '') => `test(${JSON.stringify(name)}, () => { ${body} });`;

/**
 * The package `name` at `folder`: its package.json with `script` as its test script
 * (none when null) and one suite holding `cases`, else one case `the <name> case`,
 * passing unless `fails`.
 */
const pkg = (name, {
  folder = `packages/${name}`, script = 'workkit test', fails = false, cases,
} = {}) => ({
  [`${folder}/package.json`]: { name, private: true, ...(script === null ? {} : { scripts: { test: script } }) },
  [`${folder}/test/${name}.test.js`]: SUITE((cases || [CASE(`the ${name} case`, fails ? `throw new Error('${name} breaks');` : '')]).join('\n')),
});

// The root's mark.js, which appends its argument as one line to the root's order.txt.
const MARK_JS = { 'mark.js': "require('fs').appendFileSync(require('path').join(__dirname, 'order.txt'), `${process.argv[2]}\\n`);\n" };

/** The package `name` whose script marks `start-<name>` and `end-<name>` in order.txt around its runner. */
const markingPackage = (name) => pkg(name, {
  script: `node ../../mark.js start-${name} && workkit test && node ../../mark.js end-${name}`,
});

// Package a's first step, before its runner: it prints `a-ready`, marks packages/a/printed,
// then waits for packages/a/go, so a case sees whether the root shows a's output as it comes.
// The step is a plain program, no case, so it looks for the file itself, failing at the shared timeout.
const READY_A = {
  ...pkg('a', { script: 'node steps/ready.js && workkit test' }),
  'packages/a/steps/ready.js': `${MEET}
console.log('a-ready');
mark('printed');
const look = async () => {
  const end = Date.now() + ${SPAWN_TIMEOUT};
  while (!seen('go')) {
    if (Date.now() > end) { process.exitCode = 1; return; }
    await sleep(50);
  }
};
look();
`,
};

// The package `name` whose one case writes its process's pid to `pidFile`, then holds until ended.
const holding = (name, pidFile) => pkg(name, {
  cases: [`test('holds the package', () => new Promise(() => {
  require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
  ${STAYS};
}));`],
});

// The world holding `files`, the runner started with `args`, the package's bin and `bins` on PATH.
const runWith = (files, args, { bins = [], ...opts } = {}) => runWorld(files, args, { ...opts, bins: [coreBin(), ...bins] });

const trimmed = (output) => linesOf(output).map((line) => line.trim());
const at = (output, text) => trimmed(output).indexOf(text);
const has = (output, text) => at(output, text) >= 0;
// How many lines read exactly `text`.
const count = (output, text) => trimmed(output).filter((line) => line === text).length;
// Whether each of `lines` printed, each after the one before it.
const ordered = (output, lines) => {
  const order = lines.map((line) => at(output, line));
  return order.every((i, n) => i >= 0 && (n === 0 || i > order[n - 1]));
};
// The package rows above the root's own totals line, in print order: `✓ a`, `⊘ b: ...`, `✗ c (exit 1)`.
const rowsOf = (output) => {
  const lines = trimmed(output);
  return lines.slice(0, lines.findLastIndex((line) => TOTALS_LINE.test(line))).filter((line) => /^[✓✗⊘] \w+(?:$|: | \(exit )/.test(line));
};

const GREEN = '\u001b[32m';

describe('run.js: workspace packages', { skip: skipWithoutNpm() }, () => {
  describe('a bare root run runs each package after its own suites', () => {
    test('packages a and b on workkit test: the root suite, then a, then b, each under its heading, both rows ✓, 3 passed with 1 suite, 2 packages, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a'), ...pkg('b'),
      });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.deepStrictEqual(headingsOf(output), ['test/root.test.js', '▶ a: npm test', 'test/a.test.js', '▶ b: npm test', 'test/b.test.js'], `the root, then a, then b, each under its heading, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `a's row reads ✓, got: ${output}`);
      assert.strictEqual(has(output, '✓ b'), true, `b's row reads ✓, got: ${output}`);
      assert.match(totalsOf(output), TOTALS(3, 1, { packages: 2 }), `the totals line, got: ${output}`);
    });

    test('b holding a failing case: its row reads ✗ b (exit 1), the totals count its failure, exit 1, and a still ran', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a'), ...pkg('b', { fails: true }),
      });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, '✗ b (exit 1)'), true, `b's row, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `a ran and passed, got: ${output}`);
      assert.match(totalsOf(output), TOTALS(2, 1, { failed: 1, packages: 2 }), `the totals count b's failure, got: ${output}`);
    });

    test('a failing a: b still runs', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a', { fails: true }), ...pkg('b'),
      });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, '✗ a (exit 1)'), true, `a's row, got: ${output}`);
      assert.strictEqual(output.includes('the b case'), true, `b's case ran after it, got: ${output}`);
      assert.strictEqual(has(output, '✓ b'), true, `b's row reads ✓, got: ${output}`);
    });

    test('a package whose test script is another runner that exits 0: its row names it and the exit is 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        'packages/c/package.json': { name: 'c', private: true, scripts: { test: 'node --test' } },
        'packages/c/c.test.js': "const { test } = require('node:test');\ntest('the c case', () => {});\n",
      });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, "✗ c: its test script did not run workkit's runner"), true, `c's row, with no code, got: ${output}`);
    });

    test('a package whose first step exits 3 before workkit test: its row names it with the code', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...pkg('c', { script: 'node fail.js && workkit test' }),
        'packages/c/fail.js': 'process.exit(3);\n',
      });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, "✗ c: its test script did not run workkit's runner (exit 3)"), true, `c's row with its code, got: ${output}`);
    });

    test('a package whose script is node pre.js && workkit test: the first step ran and the package passes', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...pkg('a', { script: 'node pre.js && workkit test' }),
        'packages/a/pre.js': "require('fs').writeFileSync(require('path').join(__dirname, 'pre.done'), 'ran');\n",
      });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(read('packages/a/pre.done'), 'ran', 'the first step ran');
      assert.strictEqual(has(output, '✓ a'), true, `the package passes, got: ${output}`);
    });

    test('a package with no test script is not started and has no row', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a'), ...pkg('c', { script: null, fails: true }),
      });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(trimmed(output).some((line) => line.startsWith('▶ c') || /^[✓✗] c\b/.test(line)), false, `no heading or row for c, got: ${output}`);
      assert.match(totalsOf(output), TOTALS(2, 1, { packages: 1 }), `one package counted, got: ${output}`);
    });

    test('workspaces naming a literal folder: that folder is a package', () => {
      const { code, output } = runWith({
        ...ROOT(['tools/cli']), ...ROOT_SUITE, ...pkg('cli', { folder: 'tools/cli' }),
      });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '▶ cli: npm test'), true, `cli's package heading, got: ${output}`);
      assert.strictEqual(has(output, '✓ cli'), true, `cli's row reads ✓, got: ${output}`);
    });

    test('two packages under --pool=1: the second starts only after the first has ended', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...markingPackage('a'), ...markingPackage('b'), ...MARK_JS,
      }, ['--pool=1']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(read('order.txt'), 'start-a\nend-a\nstart-b\nend-b\n', `a's whole span, then b's, got: ${output}`);
    });

    test('a root with no suite of its own and one package: the package runs, and the run does not end with No test file found', () => {
      const { code, output } = runWith({ ...ROOT(['packages/*']), ...pkg('a') });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(output.includes('the a case'), true, `the package's case ran, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `the package's row reads ✓, got: ${output}`);
      assert.strictEqual(output.includes('No test file found'), false, `no start failure, got: ${output}`);
    });

    test('a bare run: the package starts with no filter appended, and its row and the totals read as ever', () => {
      const { code, output, root } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...pkg('a', { script: 'workkit test && node argv.js' }),
        'packages/a/argv.js': `${recordArgvJs("require('path').join(__dirname, 'argv.log')")}\n`,
      });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.deepStrictEqual(readArgv(path.join(root, 'packages', 'a', 'argv.log')), [[]], `npm appended nothing to the package's script, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `a's row, got: ${output}`);
      assert.match(totalsOf(output), TOTALS(2, 1, { packages: 1 }), `the totals line, got: ${output}`);
    });
  });

  describe('a filtered root run hands its filter to each package', () => {
    const ALPHA_BETA = {
      ...ROOT(['packages/*']), ...pkg('a', { cases: [CASE('alpha one')] }), ...pkg('b', { cases: [CASE('beta two')] }),
    };

    test('--filter=alpha over packages a (alpha one) and b (beta two): ✓ a, ⊘ b: no case matches, 1 passed 0 failed, exit 0, and no No case matches line from the root', () => {
      const { code, output } = runWith(ALPHA_BETA, ['--filter=alpha']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '✓ alpha one'), true, `a's case ran, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `a's row, got: ${output}`);
      assert.strictEqual(has(output, '⊘ b: no case matches'), true, `b's row, got: ${output}`);
      assert.strictEqual(totalsOf(output).startsWith('1 passed, 0 failed'), true, `the totals line, got: ${output}`);
      assert.strictEqual(count(output, 'No case matches alpha'), 1, `b's own line alone, none from the root, got: ${output}`);
    });

    test('--filter=nothing-here over the same packages: both rows ⊘, the root prints No case matches nothing-here, exit 1', () => {
      const { code, output } = runWith(ALPHA_BETA, ['--filter=nothing-here']);
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, '⊘ a: no case matches'), true, `a's row, got: ${output}`);
      assert.strictEqual(has(output, '⊘ b: no case matches'), true, `b's row, got: ${output}`);
      assert.strictEqual(count(output, 'No case matches nothing-here'), 3, `each package's own line and the root's, got: ${output}`);
    });

    test('a root suite with a matching case and packages with none: the root case runs, each package row reads ⊘, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), 'test/root.test.js': SUITE(CASE('gamma three')), ...pkg('a'), ...pkg('b'),
      }, ['--filter=gamma']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '✓ gamma three'), true, `the root case ran, got: ${output}`);
      assert.strictEqual(has(output, '⊘ a: no case matches'), true, `a's row, got: ${output}`);
      assert.strictEqual(has(output, '⊘ b: no case matches'), true, `b's row, got: ${output}`);
    });

    test('a package whose matching case fails: its row reads ✗ a (exit 1), the totals count the failure, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...pkg('a', { cases: [CASE('alpha one', "throw new Error('alpha breaks');"), CASE('beta two')] }),
      }, ['--filter=alpha']);
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, '✗ a (exit 1)'), true, `a's row, got: ${output}`);
      assert.strictEqual(totalsOf(output).startsWith('0 passed, 1 failed'), true, `the totals count it, got: ${output}`);
    });

    test('a package whose only matching case is skipped: its row reads ✓ a and no No case matches line prints', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...pkg('a', { cases: ["test('alpha one', { skip: 'not here' }, () => {});", CASE('beta two')] }),
      }, ['--filter=alpha']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `a's row, got: ${output}`);
      assert.strictEqual(count(output, 'No case matches alpha'), 0, `a skipped match is a match, got: ${output}`);
    });

    test('a package with a test script and no test file: its row reads ✗ b (exit 1), exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...pkg('a', { cases: [CASE('alpha one')] }),
        'packages/b/package.json': { name: 'b', private: true, scripts: { test: 'workkit test' } },
      }, ['--filter=alpha']);
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, '✗ b (exit 1)'), true, `b's row, got: ${output}`);
    });

    test('a package whose test script is another runner that exits 0: its row names it with no code, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...pkg('a', { cases: [CASE('alpha one')] }),
        'packages/c/package.json': { name: 'c', private: true, scripts: { test: 'node other.js' } },
        'packages/c/other.js': "console.log('the other runner ran');\n",
      }, ['--filter=alpha']);
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, "✗ c: its test script did not run workkit's runner"), true, `c's row, got: ${output}`);
    });

    test('a package whose script is node pre.js && workkit test: the first step ran and only the matching case ran', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']),
        ...pkg('a', { script: 'node pre.js && workkit test', cases: [CASE('alpha one'), CASE('beta two')] }),
        'packages/a/pre.js': "require('fs').writeFileSync(require('path').join(__dirname, 'pre.done'), 'ran');\n",
      }, ['--filter=alpha']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(read('packages/a/pre.done'), 'ran', 'the first step ran');
      assert.strictEqual(has(output, '✓ alpha one'), true, `the matching case ran, got: ${output}`);
      assert.strictEqual(output.includes('beta two'), false, `the other case never ran, got: ${output}`);
    });

    test('a filter holding a space, a double quote, an ampersand and a percent sign: exactly the package case holding it runs', () => {
      const text = 'say "hi" & 50% off';
      const misses = ['say "hi" & 50% on', 'say hi & 50% off'];
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...pkg('a', { cases: [CASE(`we ${text}`), ...misses.map((name) => CASE(name))] }),
      }, [`--filter=${text}`]);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, `✓ we ${text}`), true, `the case holding the text ran, got: ${output}`);
      assert.deepStrictEqual(misses.filter((name) => output.includes(name)), [], `no near miss ran, got: ${output}`);
    });

    // The inner run starts in a folder with its own package.json, which the package's run never reads.
    test('a package suite that starts a run of its own matching nothing: that run writes no no-match line, so the package\'s row reads ✓ a', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...pkg('a', {
          cases: [`const { spawnSync } = require(${JSON.stringify(RUN_JS)});
test('alpha starts a run of its own', () => {
  assert.strictEqual(process.env.WORKKIT_TEST_NO_MATCH, undefined, 'the package run names no no-match file to a run its suite starts');
  const res = spawnSync(process.execPath, [${JSON.stringify(RUNNER)}, '--filter=nothing-here'], { cwd: require('path').join(__dirname, '..', 'inner'), encoding: 'utf8' });
  assert.ok(((res.stdout || '') + (res.stderr || '')).includes('No case matches nothing-here'), 'the inner run matched nothing');
});`],
        }),
        'packages/a/inner/package.json': { name: 'inner', private: true },
        'packages/a/inner/x.test.js': SUITE(CASE('zeta')),
      }, ['--filter=alpha']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '✓ alpha starts a run of its own'), true, `the package's case ran, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `a's row, got: ${output}`);
    });

    // `||`, since cmd.exe, npm's script shell on Windows, takes no `;`; the first run always exits 1.
    test('a package whose script starts the runner twice, one run matching no case and one failing a case: its row reads ✗ a (exit 1) with its counts, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        'test/root.test.js': SUITE(CASE('alpha root')),
        ...pkg('a', { script: 'workkit test --filter=nothing-here || workkit test', cases: [CASE('alpha one', "throw new Error('alpha breaks');")] }),
      }, ['--filter=alpha']);
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(has(output, '✗ a (exit 1)'), true, `a's row, got: ${output}`);
      assert.strictEqual(totalsOf(output).startsWith('1 passed, 1 failed'), true, `the totals count a's failure, got: ${output}`);
    });
  });

  describe('--pool and packages', () => {
    test('package a on workkit test --pool=1 with two suites: a bare root run runs them one at a time, and the row reads ✓ a', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        'packages/a/package.json': { name: 'a', private: true, scripts: { test: 'workkit test --pool=1' } },
        'packages/a/test/x.test.js': stamped('x', ['y']),
        'packages/a/test/y.test.js': stamped('y'),
      });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(read('packages/a/stamps.txt'), 'start x\nend x\nstart y\nend y\n', `one span, then the other, got: ${output}`);
      assert.strictEqual(has(output, '✓ a'), true, `a's row, got: ${output}`);
    });

    test('a root run under --pool=1 alone: package a starts, and npm appended nothing to its script', () => {
      const { code, output, root } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...pkg('a', { script: 'workkit test && node argv.js' }),
        'packages/a/argv.js': `${recordArgvJs("require('path').join(__dirname, 'argv.log')")}\n`,
      }, ['--pool=1']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.deepStrictEqual(readArgv(path.join(root, 'packages', 'a', 'argv.log')), [[]], `the root handed a no --pool, got: ${output}`);
    });
  });

  describe('packages run in a pool, each block held', () => {
    test('--pool=2 over packages a and b whose cases each wait for the other: both pass, exit 0, so they ran at once', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...pkg('a', { cases: [MEET, meetCase('a', 'b', '../../')] }),
        ...pkg('b', { cases: [MEET, meetCase('b', 'a', '../../')] }),
      }, ['--pool=2']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '✓ a meets b'), true, `a's case met b, got: ${output}`);
      assert.strictEqual(has(output, '✓ b meets a'), true, `b's case met a, got: ${output}`);
    });

    // b's script marks order.txt once its runner has ended, so a prints only after b's whole run.
    test('--pool=2, a printing its line only once b has ended and b printing at once: a\'s heading and line, then b\'s, no line of b\'s inside a\'s block', () => {
      const waits = `test('a waits for b, then prints', async (t) => {
  await t.waitFor(() => assert.ok(seen('../../order.txt'), 'b never ended'), { timeout: SPAWN_TIMEOUT });
  console.log('a line');
});`;
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...MARK_JS,
        ...pkg('a', { cases: [MEET, waits] }),
        ...pkg('b', { script: 'workkit test && node ../../mark.js end-b', cases: [CASE('b prints', "console.log('b line');")] }),
      }, ['--pool=2']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(ordered(output, ['▶ a: npm test', 'a line', '▶ b: npm test', 'b line']), true, `a's block, then b's, got: ${output}`);
      const aBlock = trimmed(output).slice(at(output, '▶ a: npm test'), at(output, '▶ b: npm test'));
      assert.deepStrictEqual(aBlock.filter((line) => line === 'b line' || line.includes('b.test.js') || line.startsWith('✓ b')), [], `no line of b's inside a's block, got: ${output}`);
      assert.deepStrictEqual(rowsOf(output), ['✓ a', '✓ b'], `the rows by name, though b ended first, got: ${output}`);
    });

    test('--pool=2, package a printing a-ready and then waiting for a file: a-ready stays out of the root\'s output until the file is written and a ends', async (t) => {
      const w = mkWorld();
      w.write({ ...ROOT(['packages/*']), ...READY_A });
      const runner = w.start(['--pool=2'], { bins: [coreBin()] });
      try {
        await t.waitFor(() => assert.notStrictEqual(w.read('packages/a/printed'), null, `a printed a-ready, got: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
        await assert.rejects(t.waitFor(() => assert.ok(runner.output().includes('a-ready')), { interval: 1, timeout: 2000 }), waitTimedOut, `a-ready showed while a ran, got: ${runner.output()}`);
        w.write({ 'packages/a/go': '' });
        const { status } = await runner.done;
        assert.strictEqual(status, 0, `exit 0, got: ${runner.output()}`);
        assert.strictEqual(has(runner.output(), 'a-ready'), true, `a-ready in a's block once a ended, got: ${runner.output()}`);
      } finally {
        await runner.end('SIGKILL');
      }
    });

    test('--pool=2, package a writing to stderr: the line is in the root\'s stdout under ▶ a: npm test, and not in its stderr', async () => {
      const w = mkWorld();
      w.write({
        ...ROOT(['packages/*']),
        ...pkg('a', { script: 'node warn.js && workkit test' }),
        'packages/a/warn.js': "console.error('to stderr');\n",
      });
      const runner = w.start(['--pool=2'], { bins: [coreBin()] });
      const { status } = await runner.done;
      const stdout = runner.stdout();
      assert.strictEqual(status, 0, `exit 0, got: ${runner.output()}`);
      assert.strictEqual(ordered(stdout, ['▶ a: npm test', 'to stderr']), true, `the line under a's heading on stdout, got: ${stdout}`);
      assert.strictEqual(runner.stderr().includes('to stderr'), false, `nothing of a's on the root's stderr, got: ${runner.stderr()}`);
    });

    test('--pool=2 over a failing a, b and c: rows ✗ a (exit 1), ✓ b, ✓ c, the totals count a\'s failure over 3 packages, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a', { fails: true }), ...pkg('b'), ...pkg('c'),
      }, ['--pool=2']);
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.deepStrictEqual(rowsOf(output), ['✗ a (exit 1)', '✓ b', '✓ c'], `the rows in folder order, got: ${output}`);
      assert.match(totalsOf(output), TOTALS(3, 1, { failed: 1, packages: 3 }), `the totals line, got: ${output}`);
    });

    test('--pool=2 --filter=alpha over a (alpha one) and b (beta two): rows ✓ a and ⊘ b: no case matches, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...pkg('a', { cases: [CASE('alpha one')] }), ...pkg('b', { cases: [CASE('beta two')] }),
      }, ['--pool=2', '--filter=alpha']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.deepStrictEqual(rowsOf(output), ['✓ a', '⊘ b: no case matches'], `the rows, got: ${output}`);
    });

    test('FORCE_COLOR=1 at the root, package a on NO_COLOR=1 workkit test, --pool=2: a\'s ✓ mark in the root\'s output is green', { skip: IS_WINDOWS && 'a Windows npm may not read a leading assignment' }, () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...pkg('a', { script: 'NO_COLOR=1 workkit test' }),
      }, ['--pool=2'], { env: { FORCE_COLOR: '1', NO_COLOR: undefined, NODE_DISABLE_COLORS: undefined } });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      const mark = output.split(/\r?\n/)[at(output, '✓ the a case')] || '';
      assert.strictEqual(mark.trimStart().startsWith(`${GREEN}✓`), true, `a's case mark painted green by the root, got: ${JSON.stringify(mark)}`);
    });

    test('package a whose script leaves a node holding its output for 30 seconds, --pool=2: the row ✓ a and the totals print while that node still lives', async (t) => {
      const w = mkWorld();
      const holderPid = path.join(w.root, 'holder.pid');
      w.write({
        ...ROOT(['packages/*']),
        ...pkg('a', { script: 'workkit test && node hold.js' }),
        'packages/a/hold.js': `const child = require(${JSON.stringify(RUN_JS)}).spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { detached: true, stdio: 'inherit' });
require('fs').writeFileSync(${JSON.stringify(holderPid)}, String(child.pid));
child.unref();
`,
      });
      const runner = w.start(['--pool=2'], { bins: [coreBin()] });
      try {
        const reported = () => has(runner.output(), '✓ a') && TOTALS_LINE.test(totalsOf(runner.output()));
        await t.waitFor(() => assert.ok(reported(), `the row and the totals, got: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(alive(pidIn(holderPid)), true, `the holder still lived once the run reported, got: ${runner.output()}`);
      } finally {
        const pid = pidIn(holderPid);
        if (pid > 0 && alive(pid)) endTree(pid, 'SIGKILL');
        await runner.end('SIGKILL');
      }
    });
  });

  describe('runs that start no package', () => {
    test('npm test -- test/root.test.js at the root: no package starts', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a'),
      }, ['test/root.test.js']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '▶ a: npm test'), false, `no heading for a, got: ${output}`);
      assert.strictEqual(output.includes('the a case'), false, `a's case never ran, got: ${output}`);
    });

    test('a run started in a package\'s folder runs only that package\'s suites', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a'), ...pkg('b'),
      }, [], { cwd: 'packages/a' });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(output.includes('the a case'), true, `a's suite ran, got: ${output}`);
      assert.strictEqual(output.includes('the root case'), false, `the root case never ran, got: ${output}`);
      assert.strictEqual(output.includes('the b case'), false, `b's case never ran, got: ${output}`);
    });

    test('workspaces ["packages/**"]: exit 1 naming the pattern, and nothing runs', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/**']), ...ROOT_SUITE, ...pkg('a'),
      });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.strictEqual(output.includes('packages/**'), true, `names the pattern, got: ${output}`);
      assert.strictEqual(output.includes('the root case'), false, `the root case never ran, got: ${output}`);
      assert.strictEqual(output.includes('the a case'), false, `a's case never ran, got: ${output}`);
    });

    test('a package whose package.json does not parse: exit 1 naming that file, and nothing runs', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a'), 'packages/b/package.json': '{bad',
      });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      const named = trimmed(output).find((line) => line.endsWith('does not parse as JSON, so no package was started.')) || '';
      assert.strictEqual(named.includes(path.join('packages', 'b', 'package.json')), true, `names the file, got: ${output}`);
      assert.strictEqual(output.includes('the root case'), false, `the root case never ran, got: ${output}`);
      assert.strictEqual(output.includes('the a case'), false, `a's case never ran, got: ${output}`);
    });

    test('no workspaces: a folder with its own package.json and test script is not started, and the totals name no package', () => {
      const { code, output } = runWith({ ...ROOT(), ...ROOT_SUITE, ...pkg('a') });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(output.includes('the a case'), false, `a never started, got: ${output}`);
      assert.match(totalsOf(output), TOTALS(1, 1), `a totals line with no package count, got: ${output}`);
    });

    test('--filter with a suite path at the root: no package starts', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...pkg('a'),
      }, ['test/root.test.js', '--filter=case']);
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(has(output, '▶ a: npm test'), false, `no heading for a, got: ${output}`);
      assert.strictEqual(has(output, '✓ the a case'), false, `a's case never ran, got: ${output}`);
    });
  });

  // Off Windows a signal to the root reaches the package's tree only through the
  // runner; the package's case writes its pid while it runs, so the signal lands mid-package.
  test('SIGTERM to the root while a package\'s case runs: no package row, no totals line, exit 143', { skip: IS_WINDOWS && 'a Windows runner shares its console, not a process group' }, async (t) => {
    const w = mkWorld();
    const pidFile = path.join(w.root, 'package.pid');
    w.write({ ...ROOT(['packages/*']), ...ROOT_SUITE, ...holding('a', pidFile) });
    const runner = w.start([], { bins: [coreBin()] });
    try {
      await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, 'the package\'s case wrote its pid'), { timeout: SPAWN_TIMEOUT });
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      const output = runner.output();
      const pid = pidIn(pidFile);
      await t.waitFor(() => assert.ok(!alive(pid), `the package's case process ${pid} outlived the root`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(status, 143, `the root's exit, got: ${output}`);
      assert.strictEqual(trimmed(output).some((line) => line === '✓ a' || line.startsWith('✗ a')), false, `no row for a, got: ${output}`);
      assert.strictEqual(trimmed(output).some((line) => TOTALS_LINE.test(line)), false, `no totals line, got: ${output}`);
    } finally {
      await runner.end('SIGKILL');
      // A pid of 0 would signal this process group, so only a written pid is ended.
      const pid = pidIn(pidFile);
      if (pid > 0 && alive(pid)) endTree(pid, 'SIGKILL');
    }
  });

  test('SIGTERM to the root once packages a and b both hold their cases: both end, no row, no totals line, exit 143', { skip: IS_WINDOWS && 'a Windows runner shares its console, not a process group' }, async (t) => {
    const w = mkWorld();
    const pidFiles = ['a', 'b'].map((name) => path.join(w.root, `${name}.pid`));
    w.write({ ...ROOT(['packages/*']), ...holding('a', pidFiles[0]), ...holding('b', pidFiles[1]) });
    const runner = w.start(['--pool=2'], { bins: [coreBin()] });
    try {
      await t.waitFor(() => assert.ok(pidFiles.every((file) => pidIn(file) > 0), `both packages' cases wrote their pids, got: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      const output = runner.output();
      for (const file of pidFiles) {
        const pid = pidIn(file);
        await t.waitFor(() => assert.ok(!alive(pid), `the package's case process ${pid} outlived the root`), { timeout: SPAWN_TIMEOUT });
      }
      assert.strictEqual(status, 143, `the root's exit, got: ${output}`);
      assert.deepStrictEqual(trimmed(output).filter((line) => ['a', 'b'].some((name) => line === `✓ ${name}` || line.startsWith(`✗ ${name} `))), [], `no package row, got: ${output}`);
      assert.strictEqual(trimmed(output).some((line) => TOTALS_LINE.test(line)), false, `no totals line, got: ${output}`);
    } finally {
      await runner.end('SIGKILL');
      // A pid of 0 would signal this process group, so only a written pid is ended.
      for (const file of pidFiles) {
        const pid = pidIn(file);
        if (pid > 0 && alive(pid)) endTree(pid, 'SIGKILL');
      }
    }
  });
});
