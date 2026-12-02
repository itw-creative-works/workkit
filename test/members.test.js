// Tests for a run of the kit's runner (packages/core/test/run.js) at a root whose package.json
// lists `workspaces`: after its own suites it runs each member's own `npm test` (under a filter,
// with the filter) in a pool, each block held and printed in folder order, then the members
// --alone names one at a time, live; a member that does not run the kit's runner fails by name.

const path = require('path');
const {
  describe, test, expect, until, pidIn, alive, endTree,
} = require('./lib/harness');
const { IS_WINDOWS, RUN_JS } = require('./lib/platform');
const { TOTALS_LINE, linesOf, totalsOf } = require('./lib/run-lists');
const { TOTALS, skipWithoutNpm } = require('./lib/core-repo');
const { coreBin } = require('./lib/workkit-bin');
const { recordArgvJs, readArgv } = require('./lib/argv-log');
const {
  RUNNER, SUITE, MEET, meetCase, stamped, mkWorld,
} = require('./lib/runner-world');

// The root package.json declaring `workspaces`, none when undefined.
const ROOT = (workspaces) => ({
  'package.json': { name: 'root', private: true, ...(workspaces ? { workspaces } : {}) },
});

// The root's own suite.
const ROOT_SUITE = { 'test/root.test.js': SUITE("test('the root case', () => {});") };

// One case of a suite's text: `name`, its body `body`.
const CASE = (name, body = '') => `test(${JSON.stringify(name)}, () => { ${body} });`;

/**
 * The member `name` at `folder`: its package.json with `script` as its test script
 * (none when null) and one suite holding `cases`, else one case `the <name> case`,
 * passing unless `fails`.
 */
const member = (name, {
  folder = `packages/${name}`, script = 'workkit test', fails = false, cases,
} = {}) => ({
  [`${folder}/package.json`]: { name, private: true, ...(script === null ? {} : { scripts: { test: script } }) },
  [`${folder}/test/${name}.test.js`]: SUITE((cases || [CASE(`the ${name} case`, fails ? `throw new Error('${name} breaks');` : '')]).join('\n')),
});

// The root's mark.js, which appends its argument as one line to the root's order.txt.
const MARK_JS = { 'mark.js': "require('fs').appendFileSync(require('path').join(__dirname, 'order.txt'), `${process.argv[2]}\\n`);\n" };

/** The member `name` whose script marks `start-<name>` and `end-<name>` in order.txt around its runner. */
const markingMember = (name, { folder } = {}) => member(name, {
  folder, script: `node ../../mark.js start-${name} && workkit test && node ../../mark.js end-${name}`,
});

// Member a's first step, before its runner: it prints `a-ready`, marks packages/a/printed,
// then waits for packages/a/go, so a case sees whether the root shows a's output as it comes.
const READY_A = {
  ...member('a', { script: 'node steps/ready.js && workkit test' }),
  'packages/a/steps/ready.js': `${MEET}
console.log('a-ready');
mark('printed');
waitFor('go').then((seen) => { process.exitCode = seen ? 0 : 1; });
`,
};

// The member `name` whose one case writes its process's pid to `pidFile`, then holds until ended.
const holding = (name, pidFile) => member(name, {
  cases: [`test('holds the member', () => new Promise(() => {
  require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
  setInterval(() => {}, 1000);
}));`],
});

// The world holding `files`, the runner started with `args`, the package's bin and `bins` on PATH.
const runWith = (files, args = [], { env = {}, cwd = '', bins = [] } = {}) => {
  const w = mkWorld();
  w.write(files);
  return { ...w.run(args, { cwd, env, bins: [coreBin(), ...bins] }), read: w.read, root: w.root };
};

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
// The member rows above the root's own totals line, in print order: `✓ a`, `⊘ b: ...`, `✗ c (exit 1)`.
const rowsOf = (output) => {
  const lines = trimmed(output);
  return lines.slice(0, lines.findLastIndex((line) => TOTALS_LINE.test(line))).filter((line) => /^[✓✗⊘] \w+(?:$|: | \(exit )/.test(line));
};
// A start-<name> or end-<name> mark's place in the root's order.txt, -1 when it is not there.
const markAt = (read, mark) => (read('order.txt') || '').split('\n').indexOf(mark);

const GREEN = '\u001b[32m';

describe('run.js: workspace members', { skip: skipWithoutNpm() }, () => {
  describe('a bare root run runs each member after its own suites', () => {
    test('members a and b on workkit test: the root suite, then a, then b, each under its heading, both rows ✓, 3 passed with 1 suite, 2 members, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'), ...member('b'),
      });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(ordered(output, ['▶ test/root.test.js', '▶ a: npm test', '▶ test/a.test.js', '▶ b: npm test', '▶ test/b.test.js']), `the root, then a, then b, each under its heading, got: ${output}`).toBe(true);
      expect(has(output, '✓ a') && has(output, '✓ b'), `both rows read ✓, got: ${output}`).toBe(true);
      expect(TOTALS(3, 1, { members: 2 }).test(totalsOf(output)), `the totals line, got: ${output}`).toBe(true);
    });

    test('b holding a failing case: its row reads ✗ b (exit 1), the totals count its failure, exit 1, and a still ran', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'), ...member('b', { fails: true }),
      });
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, '✗ b (exit 1)'), `b's row, got: ${output}`).toBe(true);
      expect(has(output, '✓ a'), `a ran and passed, got: ${output}`).toBe(true);
      expect(TOTALS(2, 1, { failed: 1, members: 2 }).test(totalsOf(output)), `the totals count b's failure, got: ${output}`).toBe(true);
    });

    test('a failing a: b still runs', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a', { fails: true }), ...member('b'),
      });
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, '✗ a (exit 1)'), `a's row, got: ${output}`).toBe(true);
      expect(output.includes('the b case') && has(output, '✓ b'), `b ran after it, got: ${output}`).toBe(true);
    });

    test('a member whose test script is another runner that exits 0: its row names it and the exit is 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        'packages/c/package.json': { name: 'c', private: true, scripts: { test: 'node --test' } },
        'packages/c/c.test.js': "const { test } = require('node:test');\ntest('the c case', () => {});\n",
      });
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, "✗ c: its test script did not run workkit's runner"), `c's row, with no code, got: ${output}`).toBe(true);
    });

    test('a member whose first step exits 3 before workkit test: its row names it with the code', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...member('c', { script: 'node fail.js && workkit test' }),
        'packages/c/fail.js': 'process.exit(3);\n',
      });
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, "✗ c: its test script did not run workkit's runner (exit 3)"), `c's row with its code, got: ${output}`).toBe(true);
    });

    test('a member whose script is node pre.js && workkit test: the first step ran and the member passes', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...member('a', { script: 'node pre.js && workkit test' }),
        'packages/a/pre.js': "require('fs').writeFileSync(require('path').join(__dirname, 'pre.done'), 'ran');\n",
      });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(read('packages/a/pre.done'), 'the first step ran').toBe('ran');
      expect(has(output, '✓ a'), `the member passes, got: ${output}`).toBe(true);
    });

    test('a member with no test script is not started and has no row', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'), ...member('c', { script: null, fails: true }),
      });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(trimmed(output).some((line) => line.startsWith('▶ c') || /^[✓✗] c\b/.test(line)), `no heading or row for c, got: ${output}`).toBe(false);
      expect(TOTALS(2, 1, { members: 1 }).test(totalsOf(output)), `one member counted, got: ${output}`).toBe(true);
    });

    test('workspaces naming a literal folder: that folder is a member', () => {
      const { code, output } = runWith({
        ...ROOT(['tools/cli']), ...ROOT_SUITE, ...member('cli', { folder: 'tools/cli' }),
      });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '▶ cli: npm test') && has(output, '✓ cli'), `cli ran as a member, got: ${output}`).toBe(true);
    });

    test('two members under --pool=1: the second starts only after the first has ended', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...markingMember('a'), ...markingMember('b'), ...MARK_JS,
      }, ['--pool=1']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(read('order.txt'), `a's whole span, then b's, got: ${output}`).toBe('start-a\nend-a\nstart-b\nend-b\n');
    });

    test('a root with no suite of its own and one member: the member runs, and the run does not end with No test file found', () => {
      const { code, output } = runWith({ ...ROOT(['packages/*']), ...member('a') });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(output.includes('the a case') && has(output, '✓ a'), `the member ran, got: ${output}`).toBe(true);
      expect(output.includes('No test file found'), `no start failure, got: ${output}`).toBe(false);
    });

    test('a bare run: the member starts with no filter appended, and its row and the totals read as ever', () => {
      const { code, output, root } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...member('a', { script: 'workkit test && node argv.js' }),
        'packages/a/argv.js': `${recordArgvJs("require('path').join(__dirname, 'argv.log')")}\n`,
      });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(readArgv(path.join(root, 'packages', 'a', 'argv.log')), `npm appended nothing to the member's script, got: ${output}`).toEqual([[]]);
      expect(has(output, '✓ a'), `a's row, got: ${output}`).toBe(true);
      expect(TOTALS(2, 1, { members: 1 }).test(totalsOf(output)), `the totals line, got: ${output}`).toBe(true);
    });
  });

  describe('a filtered root run hands its filter to each member', () => {
    const ALPHA_BETA = {
      ...ROOT(['packages/*']), ...member('a', { cases: [CASE('alpha one')] }), ...member('b', { cases: [CASE('beta two')] }),
    };

    test('--filter=alpha over members a (alpha one) and b (beta two): ✓ a, ⊘ b: no case matches, 1 passed 0 failed, exit 0, and no No case matches line from the root', () => {
      const { code, output } = runWith(ALPHA_BETA, ['--filter=alpha']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '✓ alpha one'), `a's case ran, got: ${output}`).toBe(true);
      expect(has(output, '✓ a') && has(output, '⊘ b: no case matches'), `the rows, got: ${output}`).toBe(true);
      expect(totalsOf(output).startsWith('1 passed, 0 failed'), `the totals line, got: ${output}`).toBe(true);
      expect(count(output, 'No case matches alpha'), `b's own line alone, none from the root, got: ${output}`).toBe(1);
    });

    test('--filter=nothing-here over the same members: both rows ⊘, the root prints No case matches nothing-here, exit 1', () => {
      const { code, output } = runWith(ALPHA_BETA, ['--filter=nothing-here']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, '⊘ a: no case matches') && has(output, '⊘ b: no case matches'), `both rows, got: ${output}`).toBe(true);
      expect(count(output, 'No case matches nothing-here'), `each member's own line and the root's, got: ${output}`).toBe(3);
    });

    test('a root suite with a matching case and members with none: the root case runs, each member row reads ⊘, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), 'test/root.test.js': SUITE(CASE('gamma three')), ...member('a'), ...member('b'),
      }, ['--filter=gamma']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '✓ gamma three'), `the root case ran, got: ${output}`).toBe(true);
      expect(has(output, '⊘ a: no case matches') && has(output, '⊘ b: no case matches'), `both rows, got: ${output}`).toBe(true);
    });

    test('a member whose matching case fails: its row reads ✗ a (exit 1), the totals count the failure, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...member('a', { cases: [CASE('alpha one', "throw new Error('alpha breaks');"), CASE('beta two')] }),
      }, ['--filter=alpha']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, '✗ a (exit 1)'), `a's row, got: ${output}`).toBe(true);
      expect(totalsOf(output).startsWith('0 passed, 1 failed'), `the totals count it, got: ${output}`).toBe(true);
    });

    test('a member whose only matching case is skipped: its row reads ✓ a and no No case matches line prints', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...member('a', { cases: ["test('alpha one', { skip: 'not here' }, () => {});", CASE('beta two')] }),
      }, ['--filter=alpha']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '✓ a'), `a's row, got: ${output}`).toBe(true);
      expect(count(output, 'No case matches alpha'), `a skipped match is a match, got: ${output}`).toBe(0);
    });

    test('a member with a test script and no test file: its row reads ✗ b (exit 1), exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...member('a', { cases: [CASE('alpha one')] }),
        'packages/b/package.json': { name: 'b', private: true, scripts: { test: 'workkit test' } },
      }, ['--filter=alpha']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, '✗ b (exit 1)'), `b's row, got: ${output}`).toBe(true);
    });

    test('a member whose test script is another runner that exits 0: its row names it with no code, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...member('a', { cases: [CASE('alpha one')] }),
        'packages/c/package.json': { name: 'c', private: true, scripts: { test: 'node other.js' } },
        'packages/c/other.js': "console.log('the other runner ran');\n",
      }, ['--filter=alpha']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, "✗ c: its test script did not run workkit's runner"), `c's row, got: ${output}`).toBe(true);
    });

    test('a member whose script is node pre.js && workkit test: the first step ran and only the matching case ran', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']),
        ...member('a', { script: 'node pre.js && workkit test', cases: [CASE('alpha one'), CASE('beta two')] }),
        'packages/a/pre.js': "require('fs').writeFileSync(require('path').join(__dirname, 'pre.done'), 'ran');\n",
      }, ['--filter=alpha']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(read('packages/a/pre.done'), 'the first step ran').toBe('ran');
      expect(has(output, '✓ alpha one'), `the matching case ran, got: ${output}`).toBe(true);
      expect(output.includes('beta two'), `the other case never ran, got: ${output}`).toBe(false);
    });

    test('a filter holding a space, a double quote, an ampersand and a percent sign: exactly the member case holding it runs', () => {
      const text = 'say "hi" & 50% off';
      const misses = ['say "hi" & 50% on', 'say hi & 50% off'];
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...member('a', { cases: [CASE(`we ${text}`), ...misses.map((name) => CASE(name))] }),
      }, [`--filter=${text}`]);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, `✓ we ${text}`), `the case holding the text ran, got: ${output}`).toBe(true);
      expect(misses.filter((name) => output.includes(name)), `no near miss ran, got: ${output}`).toEqual([]);
    });

    // The inner run starts in a folder with its own package.json, which the member's run never reads.
    test('a member suite that starts a run of its own matching nothing: that run writes no no-match line, so the member\'s row reads ✓ a', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...member('a', {
          cases: [`const { spawnSync } = require(${JSON.stringify(RUN_JS)});
test('alpha starts a run of its own', () => {
  expect(process.env.WORKKIT_TEST_NO_MATCH, 'the member run names no no-match file to a run its suite starts').toBe(undefined);
  const res = spawnSync(process.execPath, [${JSON.stringify(RUNNER)}, '--filter=nothing-here'], { cwd: require('path').join(__dirname, '..', 'inner'), encoding: 'utf8' });
  expect((res.stdout || '') + (res.stderr || ''), 'the inner run matched nothing').toContain('No case matches nothing-here');
});`],
        }),
        'packages/a/inner/package.json': { name: 'inner', private: true },
        'packages/a/inner/x.test.js': SUITE(CASE('zeta')),
      }, ['--filter=alpha']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '✓ alpha starts a run of its own'), `the member's case ran, got: ${output}`).toBe(true);
      expect(has(output, '✓ a'), `a's row, got: ${output}`).toBe(true);
    });

    // `||`, since cmd.exe, npm's script shell on Windows, takes no `;`; the first run always exits 1.
    test('a member whose script starts the runner twice, one run matching no case and one failing a case: its row reads ✗ a (exit 1) with its counts, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        'test/root.test.js': SUITE(CASE('alpha root')),
        ...member('a', { script: 'workkit test --filter=nothing-here || workkit test', cases: [CASE('alpha one', "throw new Error('alpha breaks');")] }),
      }, ['--filter=alpha']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, '✗ a (exit 1)'), `a's row, got: ${output}`).toBe(true);
      expect(totalsOf(output).startsWith('1 passed, 1 failed'), `the totals count a's failure, got: ${output}`).toBe(true);
    });
  });

  describe('--pool and members', () => {
    test('member a on workkit test --pool=1 with two suites: a bare root run runs them one at a time, and the row reads ✓ a', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        'packages/a/package.json': { name: 'a', private: true, scripts: { test: 'workkit test --pool=1' } },
        'packages/a/test/x.test.js': stamped('x'),
        'packages/a/test/y.test.js': stamped('y'),
      });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(read('packages/a/stamps.txt'), `one span, then the other, got: ${output}`).toBe('start x\nend x\nstart y\nend y\n');
      expect(has(output, '✓ a'), `a's row, got: ${output}`).toBe(true);
    });

    test('a root run under --pool=1 alone: member a starts, and npm appended nothing to its script', () => {
      const { code, output, root } = runWith({
        ...ROOT(['packages/*']),
        ...ROOT_SUITE,
        ...member('a', { script: 'workkit test && node argv.js' }),
        'packages/a/argv.js': `${recordArgvJs("require('path').join(__dirname, 'argv.log')")}\n`,
      }, ['--pool=1']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(readArgv(path.join(root, 'packages', 'a', 'argv.log')), `the root handed a no --pool, got: ${output}`).toEqual([[]]);
    });
  });

  describe('members run in a pool, each block held', () => {
    test('--pool=2 over members a and b whose cases each wait for the other: both pass, exit 0, so they ran at once', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...member('a', { cases: [MEET, meetCase('a', 'b', '../../')] }),
        ...member('b', { cases: [MEET, meetCase('b', 'a', '../../')] }),
      }, ['--pool=2']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '✓ a meets b') && has(output, '✓ b meets a'), `both cases met, got: ${output}`).toBe(true);
    });

    test('--pool=2, a sleeping 1 second before a line and b printing at once: a\'s heading and line, then b\'s, no line of b\'s inside a\'s block', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']),
        ...member('a', { cases: [MEET, CASE('a sleeps, then prints', "return sleep(1000).then(() => console.log('a line'));")] }),
        ...member('b', { cases: [CASE('b prints', "console.log('b line');")] }),
      }, ['--pool=2']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(ordered(output, ['▶ a: npm test', 'a line', '▶ b: npm test', 'b line']), `a's block, then b's, got: ${output}`).toBe(true);
      const aBlock = trimmed(output).slice(at(output, '▶ a: npm test'), at(output, '▶ b: npm test'));
      expect(aBlock.filter((line) => line === 'b line' || line.includes('b.test.js') || line.startsWith('✓ b')), `no line of b's inside a's block, got: ${output}`).toEqual([]);
    });

    test('--pool=2, member a printing a-ready and then waiting for a file: a-ready stays out of the root\'s output until the file is written and a ends', async () => {
      const w = mkWorld();
      w.write({ ...ROOT(['packages/*']), ...READY_A });
      const runner = w.start(['--pool=2'], { bins: [coreBin()] });
      try {
        expect(await until(() => w.read('packages/a/printed') !== null), `a printed a-ready, got: ${runner.output()}`).toBe(true);
        expect(await until(() => runner.output().includes('a-ready'), 2000), `a-ready showed while a ran, got: ${runner.output()}`).toBe(false);
        w.write({ 'packages/a/go': '' });
        const { status } = await runner.done;
        expect(status, `exit 0, got: ${runner.output()}`).toBe(0);
        expect(has(runner.output(), 'a-ready'), `a-ready in a's block once a ended, got: ${runner.output()}`).toBe(true);
      } finally {
        await runner.end('SIGKILL');
      }
    });

    test('--pool=2, member a writing to stderr: the line is in the root\'s stdout under ▶ a: npm test, and not in its stderr', async () => {
      const w = mkWorld();
      w.write({
        ...ROOT(['packages/*']),
        ...member('a', { script: 'node warn.js && workkit test' }),
        'packages/a/warn.js': "console.error('to stderr');\n",
      });
      const runner = w.start(['--pool=2'], { bins: [coreBin()] });
      const { status } = await runner.done;
      const stdout = runner.stdout();
      expect(status, `exit 0, got: ${runner.output()}`).toBe(0);
      expect(ordered(stdout, ['▶ a: npm test', 'to stderr']), `the line under a's heading on stdout, got: ${stdout}`).toBe(true);
      expect(runner.stderr().includes('to stderr'), `nothing of a's on the root's stderr, got: ${runner.stderr()}`).toBe(false);
    });

    test('--pool=2 over a failing a, b and c: rows ✗ a (exit 1), ✓ b, ✓ c, the totals count a\'s failure over 3 members, exit 1', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a', { fails: true }), ...member('b'), ...member('c'),
      }, ['--pool=2']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(rowsOf(output), `the rows in folder order, got: ${output}`).toEqual(['✗ a (exit 1)', '✓ b', '✓ c']);
      expect(TOTALS(3, 1, { failed: 1, members: 3 }).test(totalsOf(output)), `the totals line, got: ${output}`).toBe(true);
    });

    test('--pool=2 --filter=alpha over a (alpha one) and b (beta two): rows ✓ a and ⊘ b: no case matches, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...member('a', { cases: [CASE('alpha one')] }), ...member('b', { cases: [CASE('beta two')] }),
      }, ['--pool=2', '--filter=alpha']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(rowsOf(output), `the rows, got: ${output}`).toEqual(['✓ a', '⊘ b: no case matches']);
    });

    test('FORCE_COLOR=1 at the root, member a on NO_COLOR=1 workkit test, --pool=2: a\'s ✓ mark in the root\'s output is green', { skip: IS_WINDOWS && 'a Windows npm may not read a leading assignment' }, () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...member('a', { script: 'NO_COLOR=1 workkit test' }),
      }, ['--pool=2'], { env: { FORCE_COLOR: '1', NO_COLOR: undefined, NODE_DISABLE_COLORS: undefined } });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      const mark = output.split(/\r?\n/)[at(output, '✓ the a case')] || '';
      expect(mark.trimStart().startsWith(`${GREEN}✓`), `a's case mark painted green by the root, got: ${JSON.stringify(mark)}`).toBe(true);
    });

    test('member a whose script leaves a node holding its output for 30 seconds, --pool=2: the row ✓ a and the totals print while that node still lives', async () => {
      const w = mkWorld();
      const holderPid = path.join(w.root, 'holder.pid');
      w.write({
        ...ROOT(['packages/*']),
        ...member('a', { script: 'workkit test && node hold.js' }),
        'packages/a/hold.js': `const child = require(${JSON.stringify(RUN_JS)}).spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { detached: true, stdio: 'inherit' });
require('fs').writeFileSync(${JSON.stringify(holderPid)}, String(child.pid));
child.unref();
`,
      });
      const runner = w.start(['--pool=2'], { bins: [coreBin()] });
      try {
        const reported = () => has(runner.output(), '✓ a') && TOTALS_LINE.test(totalsOf(runner.output()));
        expect(await until(reported), `the row and the totals, got: ${runner.output()}`).toBe(true);
        expect(alive(pidIn(holderPid)), `the holder still lived once the run reported, got: ${runner.output()}`).toBe(true);
      } finally {
        const pid = pidIn(holderPid);
        if (pid > 0 && alive(pid)) endTree(pid, 'SIGKILL');
        await runner.end('SIGKILL');
      }
    });
  });

  describe('--alone runs the members it names one at a time, after the pool', () => {
    test('--pool=2 --alone=b over a, b and c: b starts after a and c end, its heading after c\'s block, rows ✓ a, ✓ c, ✓ b', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']), ...markingMember('a'), ...markingMember('b'), ...markingMember('c'), ...MARK_JS,
      }, ['--pool=2', '--alone=b']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      const startB = markAt(read, 'start-b');
      expect(startB > markAt(read, 'end-a') && startB > markAt(read, 'end-c'), `b after a and c, got: ${read('order.txt')}`).toBe(true);
      expect(ordered(output, ['▶ c: npm test', '✓ the c case', '▶ b: npm test']), `b's heading after c's block, got: ${output}`).toBe(true);
      expect(rowsOf(output), `the pooled rows, then the run-alone one, got: ${output}`).toEqual(['✓ a', '✓ c', '✓ b']);
    });

    test('--alone=a,b over a, b and c: c\'s span, then a\'s, then b\'s, none overlapping', () => {
      const { code, output, read } = runWith({
        ...ROOT(['packages/*']), ...markingMember('a'), ...markingMember('b'), ...markingMember('c'), ...MARK_JS,
      }, ['--alone=a,b']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(read('order.txt'), `c, then a, then b, got: ${output}`).toBe('start-c\nend-c\nstart-a\nend-a\nstart-b\nend-b\n');
    });

    test('--alone=a, member a printing a-ready and then waiting for a file the test writes once it sees the line: exit 0, so it showed while a ran', async () => {
      const w = mkWorld();
      w.write({ ...ROOT(['packages/*']), ...READY_A });
      const runner = w.start(['--alone=a'], { bins: [coreBin()] });
      try {
        const shown = await until(() => runner.output().includes('a-ready'));
        w.write({ 'packages/a/go': '' });
        const { status } = await runner.done;
        expect(shown, `a-ready showed while a ran, got: ${runner.output()}`).toBe(true);
        expect(status, `exit 0, got: ${runner.output()}`).toBe(0);
      } finally {
        await runner.end('SIGKILL');
      }
    });

    test('member bee in packages/b beside a, under --pool=2: --alone=bee and --alone=packages/b each start b only after a ends', () => {
      for (const name of ['bee', 'packages/b']) {
        const { code, output, read } = runWith({
          ...ROOT(['packages/*']), ...markingMember('a'), ...markingMember('bee', { folder: 'packages/b' }), ...MARK_JS,
        }, ['--pool=2', `--alone=${name}`]);
        expect(code, `${name}: exit 0, got: ${output}`).toBe(0);
        expect(markAt(read, 'start-bee') > markAt(read, 'end-a'), `${name}: b after a, got: ${read('order.txt')}`).toBe(true);
      }
    });

    test('--alone=c, member c with no test script beside a: a passes, c has no heading and no row, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...member('a'), ...member('c', { script: null, fails: true }),
      }, ['--alone=c']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(rowsOf(output), `a's row alone, got: ${output}`).toEqual(['✓ a']);
      expect(trimmed(output).some((line) => line.startsWith('▶ c')), `no heading for c, got: ${output}`).toBe(false);
    });
  });

  describe('a misused --alone stops the run before any suite', () => {
    const AB = { ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'), ...member('b') };

    test('--alone=nope over a and b: exit 1 with No member matches nope, and no suite heading prints', () => {
      const { code, output } = runWith(AB, ['--alone=nope']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, 'No member matches nope'), `the line, got: ${output}`).toBe(true);
      expect(output.includes('▶'), `no suite ran, got: ${output}`).toBe(false);
    });

    test('--alone=a,nope,zed: exit 1 naming nope, the first name that matches no member', () => {
      const { code, output } = runWith(AB, ['--alone=a,nope,zed']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, 'No member matches nope') && !has(output, 'No member matches zed'), `nope's line alone, got: ${output}`).toBe(true);
    });

    test('--alone=, a bare --alone, --alone=a,,b, and --alone=a,,b test/root.test.js: each exits 1 with --alone needs a member name, and nothing runs', () => {
      for (const args of [['--alone='], ['--alone'], ['--alone=a,,b'], ['--alone=a,,b', 'test/root.test.js']]) {
        const arg = args.join(' ');
        const { code, output } = runWith(AB, args);
        expect(code, `${arg}: exit 1, got: ${output}`).toBe(1);
        expect(has(output, '--alone needs a member name'), `${arg}: the line, got: ${output}`).toBe(true);
        expect(output.includes('▶'), `${arg}: nothing ran, got: ${output}`).toBe(false);
      }
    });

    test('--alone=a --alone=b: exit 1 with --alone is given once, and nothing runs', () => {
      const { code, output } = runWith(AB, ['--alone=a', '--alone=b']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, '--alone is given once'), `the line, got: ${output}`).toBe(true);
      expect(output.includes('▶'), `nothing ran, got: ${output}`).toBe(false);
    });

    test('a root with no workspaces and one suite, --alone=a: exit 1 with No member matches a', () => {
      const { code, output } = runWith({ ...ROOT(), ...ROOT_SUITE }, ['--alone=a']);
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(has(output, 'No member matches a'), `the line, got: ${output}`).toBe(true);
    });
  });

  describe('runs that start no member', () => {
    test('npm test -- test/root.test.js at the root: no member starts', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'),
      }, ['test/root.test.js']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '▶ a: npm test') || output.includes('the a case'), `a never started, got: ${output}`).toBe(false);
    });

    test('--alone=nope test/root.test.js over a and b: the root suite passes, no member starts, exit 0', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'), ...member('b'),
      }, ['--alone=nope', 'test/root.test.js']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '✓ the root case'), `the root suite ran, got: ${output}`).toBe(true);
      expect(trimmed(output).some((line) => line.startsWith('▶ a') || line.startsWith('▶ b')), `no member started, got: ${output}`).toBe(false);
    });

    test('a run started in a member\'s folder runs only that member\'s suites', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'), ...member('b'),
      }, [], { cwd: 'packages/a' });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(output.includes('the a case'), `a's suite ran, got: ${output}`).toBe(true);
      expect(output.includes('the root case') || output.includes('the b case'), `nothing outside a ran, got: ${output}`).toBe(false);
    });

    test('workspaces ["packages/**"]: exit 1 naming the pattern, and nothing runs', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/**']), ...ROOT_SUITE, ...member('a'),
      });
      expect(code, `exit 1, got: ${output}`).toBe(1);
      expect(output.includes('packages/**'), `names the pattern, got: ${output}`).toBe(true);
      expect(output.includes('the root case') || output.includes('the a case'), `nothing ran, got: ${output}`).toBe(false);
    });

    test('a member whose package.json does not parse: exit 1 naming that file, and nothing runs', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'), 'packages/b/package.json': '{bad',
      });
      expect(code, `exit 1, got: ${output}`).toBe(1);
      const named = trimmed(output).find((line) => line.endsWith('does not parse as JSON, so no member was started.')) || '';
      expect(named.includes(path.join('packages', 'b', 'package.json')), `names the file, got: ${output}`).toBe(true);
      expect(output.includes('the root case') || output.includes('the a case'), `nothing ran, got: ${output}`).toBe(false);
    });

    test('no workspaces: a folder with its own package.json and test script is not started, and the totals name no member', () => {
      const { code, output } = runWith({ ...ROOT(), ...ROOT_SUITE, ...member('a') });
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(output.includes('the a case'), `a never started, got: ${output}`).toBe(false);
      expect(TOTALS(1, 1).test(totalsOf(output)), `a totals line with no member count, got: ${output}`).toBe(true);
    });

    test('--filter with a suite path at the root: no member starts', () => {
      const { code, output } = runWith({
        ...ROOT(['packages/*']), ...ROOT_SUITE, ...member('a'),
      }, ['test/root.test.js', '--filter=case']);
      expect(code, `exit 0, got: ${output}`).toBe(0);
      expect(has(output, '▶ a: npm test') || has(output, '✓ the a case'), `a never started, got: ${output}`).toBe(false);
    });
  });

  // Off Windows a signal to the root reaches the member's tree only through the
  // runner; the member's case writes its pid while it runs, so the signal lands mid-member.
  test('SIGTERM to the root while a member\'s case runs: no member row, no totals line, exit 143', { skip: IS_WINDOWS && 'a Windows runner shares its console, not a process group' }, async () => {
    const w = mkWorld();
    const pidFile = path.join(w.root, 'member.pid');
    w.write({ ...ROOT(['packages/*']), ...ROOT_SUITE, ...holding('a', pidFile) });
    const runner = w.start([], { bins: [coreBin()] });
    try {
      expect(await until(() => pidIn(pidFile) > 0), 'the member\'s case wrote its pid').toBe(true);
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      const output = runner.output();
      const pid = pidIn(pidFile);
      expect(await until(() => !alive(pid)), `the member's case process ${pid} outlived the root`).toBe(true);
      expect(status, `the root's exit, got: ${output}`).toBe(143);
      expect(trimmed(output).some((line) => line === '✓ a' || line.startsWith('✗ a')), `no row for a, got: ${output}`).toBe(false);
      expect(trimmed(output).some((line) => TOTALS_LINE.test(line)), `no totals line, got: ${output}`).toBe(false);
    } finally {
      await runner.end('SIGKILL');
      // A pid of 0 would signal this process group, so only a written pid is ended.
      const pid = pidIn(pidFile);
      if (pid > 0 && alive(pid)) endTree(pid, 'SIGKILL');
    }
  });

  test('SIGTERM to the root once pooled members a and b both hold their cases: both end, no row, no totals line, exit 143', { skip: IS_WINDOWS && 'a Windows runner shares its console, not a process group' }, async () => {
    const w = mkWorld();
    const pidFiles = ['a', 'b'].map((name) => path.join(w.root, `${name}.pid`));
    w.write({ ...ROOT(['packages/*']), ...holding('a', pidFiles[0]), ...holding('b', pidFiles[1]) });
    const runner = w.start(['--pool=2'], { bins: [coreBin()] });
    try {
      expect(await until(() => pidFiles.every((file) => pidIn(file) > 0)), `both members' cases wrote their pids, got: ${runner.output()}`).toBe(true);
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      const output = runner.output();
      for (const file of pidFiles) {
        const pid = pidIn(file);
        expect(await until(() => !alive(pid)), `the member's case process ${pid} outlived the root`).toBe(true);
      }
      expect(status, `the root's exit, got: ${output}`).toBe(143);
      expect(trimmed(output).filter((line) => ['a', 'b'].some((name) => line === `✓ ${name}` || line.startsWith(`✗ ${name} `))), `no member row, got: ${output}`).toEqual([]);
      expect(trimmed(output).some((line) => TOTALS_LINE.test(line)), `no totals line, got: ${output}`).toBe(false);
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
