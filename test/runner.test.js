/* eslint-disable no-console */
// Tests for packages/core/test/run.js, the kit's suite runner the workkit bin
// runs: paths narrow a run, suites run whole in a worker pool with the *.serial.test.js
// suites after the wave, a crashed, unloadable, empty, late-failing or old-shape suite
// fails loudly, a suite past its timeout is ended with its process group, a
// suite's block prints one line per case under its describe path, suites are
// found by name anywhere under the start folder, and a suite runs alone by file.

const path = require('path');
const fs = require('fs');
const { stripVTControlCharacters } = require('util');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, suiteName, POOL, mkTmp, SPAWN_TIMEOUT, alive, pidIn, start, endTree,
} = require('./lib/harness');
const {
  joinPath, homeEnv, nodeTempEnv, IS_WINDOWS,
} = require('./lib/platform');
const { aloneEnv } = require('./lib/alone-env');
const {
  TOTALS_LINE, linesOf, listsOf, suiteHeaded, headingsOf, totalsOf, failuresOf,
} = require('./lib/run-lists');
const { treeOf } = require('./lib/red-snapshot');
const { ACCEPTED, REFUSED } = require('./lib/ms-values');
const {
  MEET, stamped, MOD_FILES, claudeStub,
} = require('./lib/runner-world');
const { STAYS, SPINS } = require('./lib/supervise');

const KIT = path.join(__dirname, '..');
const KIT_TEST = path.join(KIT, 'packages', 'core', 'test');
const RUNNER = path.join(KIT_TEST, 'run.js');
const HARNESS = path.join(KIT_TEST, 'lib', 'harness.js');
const CORE_BIN = path.join(KIT, 'packages', 'core', 'bin', 'workkit.js');

// The removed words the old-shape fixture ends on: its self-run call and its summary call.
const SELF_RUN = 'selfRun';
const SUMMARY_CALL = 'summary(';

// Each of `files` (path from `root` to text) written under `root`.
const writeFiles = (root, files) => {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
};

// The suite folder `folder` under `root`, holding `suites` (file name to body):
// its lib/ holds the harness as a repo keeps it, a re-export of the kit's.
const writeSuiteDir = (root, folder, suites) => {
  const dir = path.join(root, folder);
  writeFiles(dir, { 'lib/harness.js': `module.exports = require(${JSON.stringify(HARNESS)});\n`, ...suites });
  return dir;
};

// A throwaway repo, a git work tree unless `git` is false, whose `folder` (test/
// unless named, none when null) holds `suites`, with `files` beside.
// Every git call, the runner's included, sees the scratch `home` alone.
const mkFixture = (suites, {
  folder = 'test', files = {}, git = true,
} = {}) => {
  const root = mkTmp('runner-');
  const home = mkTmp('runner-home-');
  if (git) spawnSync('git', ['init', '-q'], { cwd: root, env: homeEnv(home, { PATH: process.env.PATH }) });
  const dir = folder === null ? null : writeSuiteDir(root, folder, suites);
  writeFiles(root, files);
  return { root, home, dir };
};

// The fixture run from its root (or `cwd` under it) with `args(root)`; `read` lists
// files under the root returned as `files` (null when absent). `env` adds to the
// runner's; with no git, no folder above the root is a work tree either. `prepare`
// gets the root and the scratch home before the run. `stderr` is the runner's alone.
const runSuites = (suites, {
  args = () => [], read = [], folder = 'test', files: extra = {}, git = true, cwd = '', env = {}, prepare = () => {},
} = {}) => {
  const { root, home } = mkFixture(suites, {
    folder, files: extra, git,
  });
  prepare(root, home);
  const ceiling = git ? {} : { GIT_CEILING_DIRECTORIES: path.dirname(root) };
  const res = spawnSync('node', [RUNNER, ...args(root)], {
    cwd: path.join(root, cwd), encoding: 'utf8', env: homeEnv(home, aloneEnv({ ...ceiling, ...env })), timeout: SPAWN_TIMEOUT,
  });
  const files = Object.fromEntries(read.map((name) => {
    const file = path.join(root, name);
    return [name, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null];
  }));
  fs.rmSync(root, { recursive: true, force: true });
  return { code: res.status, output: (res.stdout || '') + (res.stderr || ''), stderr: res.stderr || '', files };
};

// A suite on the door at `harness`, its checks Node's own, its top level `inner`.
const SUITE = (inner, harness = './lib/harness') => `const assert = require('node:assert/strict');
const {
  describe, test, before, after, SPAWN_TIMEOUT, suiteTimeout,
} = require(${JSON.stringify(harness)});
${inner}
`;

// A suite in the old shape: its cases in an exported runner function on the
// removed words, ending on the old self-run line when `runsAlone` is set.
const OLD_SHAPE = (runsAlone) => [
  `const { group, test, assert, summary${runsAlone ? `, ${SELF_RUN}` : ''} } = require('./lib/harness');`,
  'const cases = async () => {',
  "  group('old');",
  "  await test('an old case', () => { assert(true); });",
  '};',
  `module.exports = async () => { await cases(); return ${SUMMARY_CALL}); };`,
  ...(runsAlone ? [`if (require.main === module) ${SELF_RUN}(module.exports);`] : []),
  '',
].join('\n');

// The lines under the suite `name`'s heading, up to the next heading or the totals.
const blockOf = (output, name) => {
  const lines = linesOf(output);
  const at = lines.findIndex((line) => suiteHeaded(line) === name);
  assert.ok(at >= 0, `prints the heading "▶ ${name} (<s>s)", got: ${output}`);
  const end = lines.findIndex((line, i) => i > at && (line.startsWith('▶ ') || TOTALS_LINE.test(line)));
  return lines.slice(at + 1, end < 0 ? undefined : end);
};

// The trimmed lines of a suite's block after the case line `mark`, up to the next case mark.
const afterCase = (block, mark) => {
  const at = block.indexOf(mark);
  assert.ok(at >= 0, `the case line "${mark}", got: ${block.join('\n')}`);
  const rest = block.slice(at + 1);
  const end = rest.findIndex((line) => /^\s*[✓✗⊘] /.test(line));
  return rest.slice(0, end < 0 ? undefined : end).map((line) => line.trim());
};

describe('run.js: suite paths narrow the run', () => {
  // Three suites with distinct case names and counts, so the output and the
  // totals both say which ran.
  const three = {
    'alpha.test.js': SUITE("test('alpha case', () => {});"),
    'beta.test.js': SUITE(`
test('beta case one', () => {});
test('beta case two', () => {});
`),
    'gamma.test.js': SUITE(`
for (const n of [1, 2, 3, 4]) test(\`gamma case \${n}\`, () => {});
`),
  };

  // One path relative to the repo root, one absolute: the two forms the runner takes.
  test('two paths run only those two suites and the totals count only them', () => {
    const { code, output } = runSuites(three, { args: (root) => ['test/alpha.test.js', path.join(root, 'test', 'beta.test.js')] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    for (const ran of ['alpha case', 'beta case one', 'beta case two']) {
      assert.ok(output.includes(ran), `ran "${ran}", got: ${output}`);
    }
    assert.ok(!output.includes('gamma'), `the unnamed suite never ran, got: ${output}`);
    assert.ok(output.includes('3 passed, 0 failed'), `totals count only the two, got: ${output}`);
    assert.ok(output.includes('2 suites)'), `names two suites, got: ${output}`);
  });

  test('a path written with a backslash, test\\alpha.test.js, runs only that suite', () => {
    const { code, output } = runSuites(three, { args: () => ['test\\alpha.test.js'] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(output.includes('alpha case') && !output.includes('beta case') && !output.includes('gamma'), `only alpha ran, got: ${output}`);
    assert.ok(output.includes('1 suite)'), `names one suite, got: ${output}`);
  });

  test('of a.test.js, b.serial.test.js and c.serial.test.js, the path test/b.serial.test.js runs that suite alone, exit 0', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE("test('case of a', () => {});"),
      'b.serial.test.js': SUITE("test('case of b', () => {});"),
      'c.serial.test.js': SUITE("test('case of c', () => {});"),
    }, { args: () => ['test/b.serial.test.js'] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(output.includes('case of b'), true, `b ran, got: ${output}`);
    assert.strictEqual(output.includes('case of a') || output.includes('case of c'), false, `a and c never ran, got: ${output}`);
  });

  // A tail suite sorts first, so its span lands after the wave's only when held until the wave ends;
  // one started beside the wave starts inside the wave's watch, failing the wave.
  test('a narrowed run naming a.serial.test.js and a wave suite runs the serial one after the wave', () => {
    const { code, output, files } = runSuites({
      'a.serial.test.js': stamped('a'),
      'wave.test.js': stamped('wave', ['a']),
    }, { args: () => ['test/a.serial.test.js', 'test/wave.test.js'], read: ['stamps.txt'] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(files['stamps.txt'], 'start wave\nend wave\nstart a\nend a\n', `the wave's span, then the serial one's, got: ${output}`);
  });

  // _fixtures/x.test.js is a file, but under a folder no suite is read from.
  test('a path naming an unread file or no file exits 1 with "No suite matches <arg>" and runs nothing', () => {
    const unread = { '_fixtures/x.test.js': SUITE("test('fixture case', () => {});", HARNESS) };
    for (const arg of ['_fixtures/x.test.js', 'test/missing.test.js']) {
      const { code, output } = runSuites(three, { files: unread, args: () => ['test/alpha.test.js', arg] });
      assert.strictEqual(code, 1, `${arg}: exit 1, got: ${output}`);
      assert.ok(linesOf(output).some((line) => line.endsWith(`No suite matches ${arg}`)), `${arg}: the line naming it, got: ${output}`);
      assert.ok(!output.includes('alpha case') && !output.includes('fixture case'), `${arg}: no suite ran, the named good one included, got: ${output}`);
    }
  });

  test('a folder with no suite exits 1 with the No test file found line', () => {
    const { code, output } = runSuites({});
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(linesOf(output).some((line) => line.endsWith('No test file found (*.test.js, *.test.mjs, *.test.cjs)')), `the start failure, got: ${output}`);
  });

  test('no arguments runs every suite as before', () => {
    const { code, output } = runSuites(three);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    for (const ran of ['alpha case', 'beta case two', 'gamma case 4']) {
      assert.ok(output.includes(ran), `ran "${ran}", got: ${output}`);
    }
    assert.ok(output.includes('7 passed, 0 failed'), `totals count all three, got: ${output}`);
    assert.ok(output.includes('3 suites)'), `names three suites, got: ${output}`);
  });

  // The sleeper sorts last, so only its time can put it first on the line. It waits for the quick
  // worker (its suite process's parent, the one the runner times) to end, then holds again for as
  // long as the run had gone by then: WORKKIT_CASE_RUN_BEGAN, set before the run starts, is before either fork.
  test('the run names its slowest suites, the slowest first, and each heading holds its own suite\'s time', () => {
    const { code, output } = runSuites({
      'a-quick.test.js': SUITE(`${MEET}
mark('quick.pid', String(process.ppid));
test('quick case', () => {});
`),
      'z-sleeper.test.js': SUITE(`${MEET}
const { alive, pidIn } = require('./lib/harness');
test('sleeper case', async (t) => {
  await t.waitFor(() => {
    const pid = pidIn(path.join(root, 'quick.pid'));
    assert.ok(pid > 0 && !alive(pid), 'the quick suite never ended');
  }, { timeout: SPAWN_TIMEOUT });
  const began = Number(process.env.WORKKIT_CASE_RUN_BEGAN);
  assert.ok(began > 0, 'WORKKIT_CASE_RUN_BEGAN never reached the suite');
  await sleep(Date.now() - began);
});
`),
    }, { env: { WORKKIT_CASE_RUN_BEGAN: String(Date.now()) } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const line = linesOf(output).find((l) => l.startsWith('slowest: '));
    assert.match(line, /^slowest: test\/z-sleeper\.test\.js \d+\.\ds, test\/a-quick\.test\.js \d+\.\ds$/, `names both suites, the sleeper first, got: ${output}`);
    const secondsIn = (suite) => Number(linesOf(output).find((l) => suiteHeaded(l) === suite)?.match(/\((.+)s\)$/)[1]);
    assert.ok(secondsIn('test/z-sleeper.test.js') > secondsIn('test/a-quick.test.js'), `the sleeper's heading holds the longer time, got: ${output}`);
  });
});

// Every suite runs in its own worker process: the fixtures below declare
// nothing, and the ones meeting across processes prove they ran at once.
describe('run.js: suites run in parallel workers', () => {
  test('two suites printing at once never interleave, each block whole under its header', { skip: POOL < 2 && `a pool of ${POOL} cannot run two suites at once` }, () => {
    const { code, output } = runSuites({
      'left.test.js': SUITE(`${MEET}
test('left meets right', async (t) => {
  console.log('left 1');
  mark('left-ready');
  await t.waitFor(() => assert.ok(seen('right-ready'), 'right never ran alongside left'), { timeout: SPAWN_TIMEOUT });
  await t.waitFor(() => assert.ok(seen('right-2'), 'right never printed its second line'), { timeout: SPAWN_TIMEOUT });
  console.log('left 2');
  mark('left-2');
  await t.waitFor(() => assert.ok(seen('right-3'), 'right never printed its third line'), { timeout: SPAWN_TIMEOUT });
  console.log('left 3');
});
`),
      'right.test.js': SUITE(`${MEET}
test('right meets left', async (t) => {
  console.log('right 1');
  mark('right-ready');
  await t.waitFor(() => assert.ok(seen('left-ready'), 'left never ran alongside right'), { timeout: SPAWN_TIMEOUT });
  console.log('right 2');
  mark('right-2');
  await t.waitFor(() => assert.ok(seen('left-2'), 'left never printed its second line'), { timeout: SPAWN_TIMEOUT });
  console.log('right 3');
  mark('right-3');
});
`),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const blocks = {
      'test/left.test.js': ['    left 1', '    left 2', '    left 3', '  ✓ left meets right'],
      'test/right.test.js': ['    right 1', '    right 2', '    right 3', '  ✓ right meets left'],
    };
    for (const [suite, block] of Object.entries(blocks)) {
      assert.deepStrictEqual(blockOf(output, suite).slice(0, block.length), block, `the block under ${suite}'s heading is whole, got: ${output}`);
    }
  });

  // Slow holds until the case has read fast's whole block, so the block printed while slow still ran.
  test('a fast suite that sorts second prints its whole block while a slow one still runs, and the slow one\'s prints whole after it', async (t) => {
    const { root } = mkFixture({
      'a-slow.test.js': SUITE(`${MEET}
test('slow outlasts fast', async (t) => {
  console.log('slow started');
  await t.waitFor(() => assert.ok(seen('go'), 'slow was never let go'), { timeout: SPAWN_TIMEOUT });
  console.log('slow finished');
});
`),
      'b-fast.test.js': SUITE("test('fast ends first', () => { console.log('fast finished'); });"),
    });
    const runner = start(process.execPath, [RUNNER, '--pool=2'], { cwd: root, env: aloneEnv() });
    const whole = (suite, block) => assert.deepStrictEqual(blockOf(runner.output(), suite).slice(0, block.length), block, `${suite}'s block is whole, got: ${runner.output()}`);
    try {
      await t.waitFor(() => whole('test/b-fast.test.js', ['    fast finished', '  ✓ fast ends first']), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(runner.output().includes('slow started'), false, `nothing of slow's before it ends, got: ${runner.output()}`);
      fs.writeFileSync(path.join(root, 'go'), '');
      const { status } = await runner.done;
      assert.strictEqual(status, 0, `exit 0, got: ${runner.output()}`);
      assert.deepStrictEqual(headingsOf(runner.output()), ['test/b-fast.test.js', 'test/a-slow.test.js'], `fast's block, then slow's, got: ${runner.output()}`);
      whole('test/a-slow.test.js', ['    slow started', '    slow finished', '  ✓ slow outlasts fast']);
    } finally {
      await runner.end('SIGKILL');
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // a watches its span for b and c, and b for c, so a tail suite started beside one fails it.
  test('of a.test.js, b.serial.test.js and c.serial.test.js: b and c start only after a has ended, and c only after b has ended', () => {
    const { code, output, files } = runSuites({
      'a.test.js': stamped('a', ['b', 'c']),
      'b.serial.test.js': stamped('b', ['c']),
      'c.serial.test.js': stamped('c'),
    }, { read: ['stamps.txt'] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(files['stamps.txt'], 'start a\nend a\nstart b\nend b\nstart c\nend c\n', `three closed spans in order, got: ${output}`);
  });

  test('a worker that exits without reporting fails the run as "run <suite>"', () => {
    const { code, output } = runSuites({
      'crash.test.js': SUITE(`
test('before the crash', () => {});
after(() => {
  console.error('about to die');
  process.exit(3);
});
`),
      'steady.test.js': SUITE("test('steady case', () => {});"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(output.includes('steady case'), `the other suite still ran, got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    assert.ok(failures.includes('run test/crash.test.js'), `names the suite as "run test/crash.test.js", got: ${failures}`);
    assert.match(failures, /\b3\b/, `gives the exit code, got: ${failures}`);
    assert.ok(failures.includes('about to die'), `quotes the last thing it wrote, got: ${failures}`);
  });

  // Each suite prints an error it never threw, then exits 3: the exit is the failure, never the print.
  test('a suite that prints an error and then exits 3, after a case, after an async case or at load, fails as run <suite>, exited with code 3', () => {
    const logged = "test('logs', () => { console.error(new Error('handled and logged')); });";
    const exits = 'after(() => { process.exit(3); });';
    const { code, output } = runSuites({
      'logged.test.js': SUITE(`${logged}\n${exits}`),
      'async.test.js': SUITE(`${logged}\ntest('waits', async () => { await require('node:timers/promises').setTimeout(0); });\n${exits}`),
      'printed.test.js': SUITE("console.error('Error: printed not thrown');\nprocess.exit(3);\ntest('never reached', () => {});"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    for (const suite of ['test/logged.test.js', 'test/async.test.js', 'test/printed.test.js']) {
      const line = failures.split('\n').find((l) => l.includes(`run ${suite}`));
      assert.ok(line.includes('exited with code 3'), `${suite}: named run with its exit, got: ${failures}`);
      assert.doesNotMatch(line, new RegExp(`run ${suite}: (?:Error: )?(?:handled and logged|printed not thrown)`), `${suite}: the print is not the failure's message`);
      assert.ok(!failures.includes(`load ${suite}`), `${suite}: never named load`);
    }
  });

  // A clean exit with cases still owed is a death, never a pass. An exit before Node
  // reports any case leaves the same events as a file with no case, so it reads as one.
  // The async case's turn lets Node report the case before it; the held case waits until the exit.
  test('a suite that calls process.exit(0) mid-run fails the run: as run <suite> once an async case has passed, from a case or from an after hook beside a case still held, and as one whole-suite failure right after a quick pass', () => {
    const turn = "test('waits', async () => { await require('node:timers/promises').setTimeout(0); });";
    const held = "test('held', (t) => t.waitFor(() => assert.fail('held until the exit'), { timeout: SPAWN_TIMEOUT }));";
    const shapes = {
      'mid.test.js': SUITE(`test('first', () => {});\n${turn}\ntest('exits', () => { process.exit(0); });\ntest('never', () => { throw new Error('must not run'); });`),
      'hook.test.js': SUITE(`${turn}
describe('both', { concurrency: true }, () => {
  ${held}
  describe('quick', () => {
    after(() => { process.exit(0); });
    test('quick case', () => {});
  });
});`),
      'quick.test.js': SUITE("test('first', () => {});\ntest('exits', () => { process.exit(0); });"),
    };
    for (const [file, body] of Object.entries(shapes)) {
      const suite = `test/${file}`;
      const { code, output } = runSuites({ [file]: body });
      assert.strictEqual(code, 1, `${suite}: exit 1, got: ${output}`);
      const failures = failuresOf(output);
      assert.ok(failures, `${suite}: a Failures: list, got: ${output}`);
      if (file === 'quick.test.js') {
        const named = failures.split('\n').filter((l) => l.includes(suite));
        assert.strictEqual(named.length, 1, `${suite}: named once, got: ${failures}`);
        assert.ok(!named[0].includes(`${suite} ›`), `${suite}: a whole-suite failure, no case's`);
        continue;
      }
      const line = failures.split('\n').find((l) => l.includes(`run ${suite}`));
      assert.match(line, /exited|without a result/, `${suite}: named run, got: ${failures}`);
      assert.ok(!failures.includes(`empty ${suite}`), `${suite}: never named empty`);
      if (file === 'mid.test.js') assert.ok(blockOf(output, suite).includes('  ✓ first'), `${suite}: the first case still passed`);
    }
  });

  test('a failure whose message holds two lines lists the first on its line and the rest indented under it', () => {
    const { code, output } = runSuites({
      'two.test.js': SUITE("test('two lines', () => { throw new Error('first line\\nsecond line'); });"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    const lines = failures.split('\n');
    const at = lines.findIndex((line) => line.includes('test/two.test.js › two lines: first line'));
    assert.ok(at >= 0, `names the failure with its first line, got: ${failures}`);
    assert.strictEqual(lines[at + 1], '    second line', `the second line is indented under it, got: ${failures}`);
  });

  // The totals line splits the run: a suite's own block prints above it, the
  // end-of-run skip and Failures lists below it.
  test('a two-line load error and a two-line skip reason print their second line indented, inline and in the end-of-run list', () => {
    const { code, output } = runSuites({
      'broken.test.js': "throw new Error('load first line\\nload second line');\n",
      'parked.test.js': SUITE("test('parked', { skip: 'skip first line\\nskip second line' }, () => {});"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const lines = linesOf(output);
    const totals = lines.findIndex((line) => TOTALS_LINE.test(line));
    assert.ok(totals >= 0, `a totals line, got: ${output}`);
    for (const second of ['load second line', 'skip second line']) {
      const indented = (line) => new RegExp(`^\\s+${second}$`).test(line);
      assert.ok(lines.slice(0, totals).some(indented), `"${second}" indented in the suite's block, got: ${output}`);
      assert.ok(lines.slice(totals).some(indented), `"${second}" indented in the end-of-run list, got: ${output}`);
      assert.doesNotMatch(stripVTControlCharacters(output), new RegExp(`^${second}`, 'm'), `"${second}" never at column zero, got: ${output}`);
    }
  });

  // The grandchild holds the worker's pipes open for 20 s; the run ends while
  // it still lives, so the runner did not wait on them.
  test('a detached child holding a worker\'s pipes does not hold the run', () => {
    const { code, output, files } = runSuites({
      'spawner.test.js': SUITE(`
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: true, stdio: 'inherit', cwd: require('os').tmpdir() });
child.unref();
fs.writeFileSync(path.join(__dirname, '..', 'sleeper.pid'), String(child.pid));
test('leaves a sleeper behind', () => {});
`),
    }, { read: ['sleeper.pid'] });
    const pid = Number(files['sleeper.pid']);
    // A pid of 0 would signal this process group, so only a written pid is probed and killed.
    const sleeperAlive = pid > 0 && alive(pid);
    if (pid > 0) endTree(pid);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(sleeperAlive, `the run ended while the sleeper still held its pipes: ${output}`);
  });

  // SIGKILL leaves the runner no way to pass the end on, so each worker must
  // notice its parent is gone and end rather than finish its suite, even
  // between synchronous cases, as the real suites' are.
  test('a runner killed alone takes its workers with it', async (t) => {
    const { root } = mkFixture({
      'waiter.test.js': SUITE(`
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
// Without these each case's mark would die on EPIPE once the runner is gone,
// ending the worker whether or not it noticed the disconnect.
process.stdout.on('error', () => {});
process.stderr.on('error', () => {});
fs.writeFileSync(path.join(__dirname, '..', 'worker.pid'), String(process.pid));
for (let n = 1; n <= 10; n++) {
  test(\`blocks a second \${n}\`, () => { execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 1000)']); });
}
`),
    });
    const pidFile = path.join(root, 'worker.pid');
    const runner = start(process.execPath, [RUNNER], { cwd: root, env: aloneEnv() });
    try {
      await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, 'the worker wrote its pid'), { timeout: SPAWN_TIMEOUT });
      const pid = pidIn(pidFile);
      assert.notStrictEqual(pid, runner.pid, 'the suite ran in a worker, not in the runner itself');
      t.after(() => { if (alive(pid)) endTree(pid); });
      runner.child.kill('SIGKILL');
      await t.waitFor(() => assert.ok(!alive(pid), `worker ${pid} outlived its runner`), { timeout: SPAWN_TIMEOUT });
    } finally {
      await runner.end('SIGKILL');
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // Off Windows a worker leads its own group, which a signal to the runner's
  // never reaches, and a worker spinning in a synchronous loop never hears its
  // disconnect: only the runner can end it and the child its suite started.
  test('a runner ended by SIGTERM ends each worker and its suite\'s child, and exits 143', { skip: IS_WINDOWS && 'a Windows worker shares the runner\'s console, not a process group' }, async (t) => {
    const { root } = mkFixture({
      'spinner.test.js': SUITE(`
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const child = spawn(process.execPath, ['-e', '${STAYS}'], { stdio: 'ignore' });
fs.writeFileSync(path.join(__dirname, '..', 'child.pid'), String(child.pid));
fs.writeFileSync(path.join(__dirname, '..', 'worker.pid'), String(process.pid));
${SPINS} {}
`),
    });
    const pidOf = (name) => pidIn(path.join(root, name));
    const runner = start(process.execPath, [RUNNER], { cwd: root, env: aloneEnv() });
    try {
      await t.waitFor(() => assert.ok(pidOf('worker.pid') > 0, 'the worker wrote its pid'), { timeout: SPAWN_TIMEOUT });
      // A pid of 0 would signal this process group, so only written pids are probed and ended.
      const pids = [pidOf('worker.pid'), pidOf('child.pid')];
      assert.ok(pids[1] > 0, 'the suite wrote its child\'s pid');
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      t.after(() => { for (const pid of pids.filter(alive)) endTree(pid); });
      await t.waitFor(() => assert.ok(pids.every((pid) => !alive(pid)), `outlived their runner: ${pids.filter(alive).join(', ')}`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(status, 143, 'the runner\'s exit code');
    } finally {
      await runner.end('SIGKILL');
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // The worker ignores INT and TERM and never ends itself on its parent's exit,
  // so it goes only by the runner's KILL; the TERM lands while the ladder climbs.
  test('a second signal while the runner is stopping KILLs each worker at once, and the runner exits by that signal', { skip: IS_WINDOWS && 'a Windows worker shares the runner\'s console, not a process group' }, async (t) => {
    const { root } = mkFixture({
      'stubborn.test.js': SUITE(`
const fs = require('fs');
const path = require('path');
for (const event of ['SIGINT', 'SIGTERM', 'disconnect']) process.removeAllListeners(event);
process.on('SIGINT', () => fs.writeFileSync(path.join(__dirname, '..', 'interrupted'), ''));
process.on('SIGTERM', () => {});
test('holds its worker', () => new Promise(() => {
  // Written from the running case, so the test's first signal lands past start-up.
  fs.writeFileSync(path.join(__dirname, '..', 'worker.pid'), String(process.pid));
  ${STAYS};
}));
`),
    });
    const pidFile = path.join(root, 'worker.pid');
    const runner = start(process.execPath, [RUNNER], { cwd: root, env: aloneEnv() });
    try {
      await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, 'the worker wrote its pid'), { timeout: SPAWN_TIMEOUT });
      // A pid of 0 would signal this process group, so only a written pid is probed and ended.
      const pid = pidIn(pidFile);
      runner.child.kill('SIGINT');
      await t.waitFor(() => assert.ok(fs.existsSync(path.join(root, 'interrupted')), 'the runner\'s ladder sent the worker SIGINT'), { timeout: SPAWN_TIMEOUT });
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      t.after(() => { if (alive(pid)) endTree(pid, 'SIGKILL'); });
      await t.waitFor(() => assert.ok(!alive(pid), `worker ${pid} outlived its runner`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(status, 143, 'the runner exits by the second signal');
    } finally {
      await runner.end('SIGKILL');
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // The worker ends on the first SIGINT and leaves the live set, while the child
  // it started in its group ignores INT and TERM, so the group outlives the worker.
  test('a second signal KILLs the group of a worker that already exited on the first, and the runner exits by that signal', { skip: IS_WINDOWS && 'a Windows worker shares the runner\'s console, not a process group' }, async (t) => {
    const { root } = mkFixture({
      'leaver.test.js': SUITE(`
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const out = (name) => path.join(__dirname, '..', name);
const script = [
  \`process.on('SIGINT', () => require('fs').writeFileSync(\${JSON.stringify(out('interrupted'))}, ''));\`,
  "process.on('SIGTERM', () => {});",
  \`require('fs').writeFileSync(\${JSON.stringify(out('child.pid'))}, String(process.pid));\`,
  '${STAYS};',
].join('\\n');
spawn(process.execPath, ['-e', script], { stdio: 'ignore' });
fs.writeFileSync(out('worker.pid'), String(process.pid));
test('holds its worker', () => new Promise(() => { ${STAYS}; }));
`),
    });
    const pidOf = (name) => pidIn(path.join(root, name));
    const runner = start(process.execPath, [RUNNER], { cwd: root, env: aloneEnv() });
    try {
      await t.waitFor(() => assert.ok(pidOf('worker.pid') > 0 && pidOf('child.pid') > 0, 'the worker and its child wrote their pids'), { timeout: SPAWN_TIMEOUT });
      // A pid of 0 would signal this process group, so only written pids are probed and ended.
      const [worker, child] = [pidOf('worker.pid'), pidOf('child.pid')];
      runner.child.kill('SIGINT');
      await t.waitFor(() => assert.ok(fs.existsSync(path.join(root, 'interrupted')), 'the runner\'s ladder sent the child SIGINT'), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.ok(!alive(worker), `worker ${worker} ended on SIGINT`), { timeout: SPAWN_TIMEOUT });
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      t.after(() => { if (alive(child)) endTree(child, 'SIGKILL'); });
      await t.waitFor(() => assert.ok(!alive(child), `child ${child} outlived its runner`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(status, 143, 'the runner exits by the second signal');
    } finally {
      await runner.end('SIGKILL');
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // The worker ends on the ladder's SIGINT while the child in its group ignores
  // it, so the worker's end reaches the runner while its signal is still ending the run.
  test('a worker that ends while the signal\'s ladder still climbs: no block for its suite, no totals line, exit 143', { skip: IS_WINDOWS && 'a Windows worker shares the runner\'s console, not a process group' }, async (t) => {
    const { root } = mkFixture({
      'leaver.test.js': SUITE(`
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const out = (name) => path.join(__dirname, '..', name);
const script = [
  "process.on('SIGINT', () => {});",
  \`require('fs').writeFileSync(\${JSON.stringify(out('child.pid'))}, String(process.pid));\`,
  '${STAYS};',
].join('\\n');
spawn(process.execPath, ['-e', script], { stdio: 'ignore' });
test('holds its worker', () => new Promise(() => {
  fs.writeFileSync(out('worker.pid'), String(process.pid));
  ${STAYS};
}));
`),
    });
    const pidOf = (name) => pidIn(path.join(root, name));
    const runner = start(process.execPath, [RUNNER], { cwd: root, env: aloneEnv() });
    try {
      await t.waitFor(() => assert.ok(pidOf('worker.pid') > 0 && pidOf('child.pid') > 0, 'the worker and its child wrote their pids'), { timeout: SPAWN_TIMEOUT });
      runner.child.kill('SIGTERM');
      const { status } = await runner.done;
      const output = runner.output();
      assert.strictEqual(status, 143, `the runner's exit, got: ${output}`);
      assert.strictEqual(linesOf(output).some((line) => line.startsWith('▶ test/leaver.test.js')), false, `no block for the suite, got: ${output}`);
      assert.strictEqual(totalsOf(output), '', `no totals line, got: ${output}`);
    } finally {
      await runner.end('SIGKILL');
      // A pid of 0 would signal this process group, so only a written pid is ended.
      const child = pidOf('child.pid');
      if (child > 0 && alive(child)) endTree(child, 'SIGKILL');
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // Known counts across three workers, one failing case among them.
  const COUNTED = {
    'alpha.test.js': SUITE("test('alpha case', () => {});"),
    'beta.test.js': SUITE(`
test('beta case one', () => {});
test('beta case two', () => {});
test('beta case three', () => { throw new Error('beta breaks'); });
`),
    'gamma.test.js': SUITE(`
for (const n of [1, 2, 3, 4]) test(\`gamma case \${n}\`, () => {});
`),
  };
  const TOTALS = /^7 passed, 1 failed \(\d+(?:\.\d+)?s, 3 suites\)$/m;

  test('the totals line sums every worker in its usual shape and a failure exits 1', () => {
    const { code, output } = runSuites(COUNTED);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(stripVTControlCharacters(output), TOTALS, `"7 passed, 1 failed (Ns, 3 suites)", got: ${output}`);
    assert.ok(stripVTControlCharacters(output).includes('test/beta.test.js › beta case three: beta breaks'), `lists the failure, got: ${output}`);
  });

  test('a failing case c in test/hooks/x.test.js: the heading and the failure list name the suite by its path from the start folder', () => {
    const { code, output } = runSuites({
      'hooks/x.test.js': SUITE("test('c', () => { throw new Error('c breaks'); });", '../lib/harness'),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(headingsOf(output), ['test/hooks/x.test.js'], `the heading, got: ${output}`);
    assert.ok(listsOf(output).some((line) => line.includes('test/hooks/x.test.js › c: c breaks')), `the failure list, got: ${output}`);
  });
});

// A suite file runs under its own suiteTimeout(<ms>), else WORKKIT_SUITE_TIMEOUT, else SUITE_TIMEOUT.
describe('run.js: a per-file timeout', () => {
  // A suite that runs `inner`, prints, then holds its worker open for good.
  const HANGS = (inner = '') => SUITE(`${inner}
console.error('still waiting');
test('never ends', () => new Promise(() => { ${STAYS}; }));
`);

  // A case that waits `ms` and passes.
  const WAITS = (ms) => `test('waits ${ms} ms', async () => { await require('node:timers/promises').setTimeout(${ms}); });`;

  // A suite whose own lines are `lines`, the first of them at line 2, then one case.
  const CALLING = (lines) => [
    "const { test, suiteTimeout } = require('./lib/harness');",
    ...lines,
    "test('calling case', () => {});",
    '',
  ].join('\n');

  // The failure-list line naming `suite` as timed out, or undefined.
  const timedOutLine = (output, suite) => failuresOf(output).split('\n').find((line) => line.includes(suite) && line.includes('timed out after'));

  // A run whose one suite, test/x.test.js, holds `lines`: it stops before any suite, printing `said`.
  const refused = (lines, said) => {
    const { code, output } = runSuites({ 'x.test.js': CALLING(lines) });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 1, `${lines.join(' ')}: exit 1, got: ${output}`);
    assert.ok(plain.includes(said), `${lines.join(' ')}: the line "${said}", got: ${output}`);
    assert.ok(!plain.includes('▶') && !plain.includes('calling case'), `${lines.join(' ')}: no suite ran, got: ${output}`);
  };

  // The tail runs one suite at a time, so the later file runs only once the hung one has ended.
  test('a suite that never exits under WORKKIT_SUITE_TIMEOUT=2_000 is one timed-out failure and the next file still runs', () => {
    const { code, output } = runSuites({
      'a-hang.serial.test.js': HANGS(),
      'b-after.serial.test.js': SUITE("test('after case', () => {});"),
    }, { env: { WORKKIT_SUITE_TIMEOUT: '2_000' } });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(plain.includes('after case'), `the file after it ran, got: ${output}`);
    assert.match(plain, /^1 passed, 1 failed \(/m, `the hung file is one failure, got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    const timedOut = failures.split('\n').find((line) => line.includes('timed out after 2000ms without a result'));
    assert.ok(timedOut && timedOut.includes('run test/a-hang.serial.test.js'), `names run test/a-hang.serial.test.js as timed out after 2000ms, got: ${failures}`);
    assert.ok(failures.includes('still waiting'), `quotes the last thing it wrote, got: ${failures}`);
  });

  test('under WORKKIT_SUITE_TIMEOUT=2000 a 4000 ms case passes in a suite calling suiteTimeout(8_000), and a suite with no call is one timed-out failure', () => {
    const { code, output } = runSuites({
      'own.test.js': SUITE(`suiteTimeout(8_000);\n${WAITS(4000)}`),
      'run-wide.test.js': SUITE(WAITS(4000)),
    }, { env: { WORKKIT_SUITE_TIMEOUT: '2000' } });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(blockOf(output, 'test/own.test.js').map((line) => line.trim()).includes('✓ waits 4000 ms'), `the file's own timeout let its case pass, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^1 passed, 1 failed \(/m, `one pass, one failure, got: ${output}`);
    const timedOut = timedOutLine(output, 'run test/run-wide.test.js');
    assert.ok(timedOut && timedOut.includes('timed out after 2000ms without a result'), `run test/run-wide.test.js timed out after 2000ms, got: ${output}`);
    assert.strictEqual(timedOutLine(output, 'test/own.test.js'), undefined, `test/own.test.js never timed out, got: ${output}`);
  });

  test('with no WORKKIT_SUITE_TIMEOUT a suite calling suiteTimeout(2000) whose case never ends is one timed-out failure, and the suite beside it passes', () => {
    const { code, output } = runSuites({
      'hang.test.js': HANGS('suiteTimeout(2000);'),
      'beside.test.js': SUITE("test('beside case', () => {});"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(blockOf(output, 'test/beside.test.js').map((line) => line.trim()).includes('✓ beside case'), `the other file's case passed, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^1 passed, 1 failed \(/m, `one pass, one failure, got: ${output}`);
    const timedOut = timedOutLine(output, 'run test/hang.test.js');
    assert.ok(timedOut && timedOut.includes('timed out after 2000ms without a result'), `run test/hang.test.js timed out after 2000ms, got: ${output}`);
  });

  test('a suiteTimeout(2000) only in a comment and a string is no call: a 3000 ms case passes under the default', () => {
    const { code, output } = runSuites({
      'quoted.test.js': SUITE(`// suiteTimeout(2000);
const said = 'suiteTimeout(2000);';
${WAITS(3000)}`),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^1 passed, 0 failed \(/m, `the case passed, got: ${output}`);
  });

  test('suiteTimeout(0), suiteTimeout(2_147_483_648), suiteTimeout(010) and suiteTimeout(0_10): each run stops before any suite, naming the file, the line and the literal', () => {
    for (const literal of ['0', '2_147_483_648', '010', '0_10']) {
      refused([`suiteTimeout(${literal});`], `test/x.test.js:2: suiteTimeout must be a positive whole number of milliseconds, got ${literal}`);
    }
  });

  test('suiteTimeout of a name, a string, 1.5, 1e6 or nothing: each run stops before any suite, naming the file and the line', () => {
    const calls = [
      [['const LIMIT = 30_000;', 'suiteTimeout(LIMIT);'], 3],
      [["suiteTimeout('30000');"], 2],
      [['suiteTimeout(1.5);'], 2],
      [['suiteTimeout(1e6);'], 2],
      [['suiteTimeout();'], 2],
    ];
    for (const [lines, at] of calls) refused(lines, `test/x.test.js:${at}: suiteTimeout() takes one whole-number literal`);
  });

  test('suiteTimeout(30_000) called twice: the run stops before any suite, naming the second call\'s line', () => {
    refused(['suiteTimeout(30_000);', 'suiteTimeout(30_000);'], 'test/x.test.js:3: suiteTimeout() is called once');
  });

  // The child holds no pipe of the worker's, so only an end of the worker's group ends it.
  test('a timed-out suite\'s own child process is ended with it', async (t) => {
    const { code, output, files } = runSuites({
      'hang.test.js': HANGS(`
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const child = spawn(process.execPath, ['-e', '${STAYS}'], { stdio: 'ignore' });
fs.writeFileSync(path.join(__dirname, '..', 'child.pid'), String(child.pid));
`),
    }, { env: { WORKKIT_SUITE_TIMEOUT: '2000' }, read: ['child.pid'] });
    const pid = Number(files['child.pid']);
    // A pid of 0 would signal this process group, so only a written pid is probed and killed.
    assert.ok(pid > 0, `the suite wrote its child's pid, got: ${output}`);
    t.after(() => { if (alive(pid)) endTree(pid); });
    await t.waitFor(() => assert.ok(!alive(pid), `child ${pid} outlived its timed-out suite`), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
  });

  // A timeout timer left running would hold the run past the spawn timeout.
  test('a suite that ends inside its timeout reports its own result', () => {
    const { code, output } = runSuites({
      'steady.test.js': SUITE(`
test('passes after a pause', async () => { await require('node:timers/promises').setTimeout(300); });
test('breaks', () => { throw new Error('steady breaks'); });
`),
    }, { env: { WORKKIT_SUITE_TIMEOUT: '120000' } });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(plain, /^1 passed, 1 failed \(/m, `"1 passed, 1 failed", got: ${output}`);
    assert.ok(plain.includes('test/steady.test.js › breaks: steady breaks'), `lists its own failure, got: ${output}`);
  });

  // The table msOf's cases pin too (test/lib/ms-values.js), so the two copies of the rule agree.
  // The suite's own timeout holds, so a run-wide 1000 that is taken cannot end it first.
  test('a WORKKIT_SUITE_TIMEOUT of 1000, 1_800_000 or 2147483647 is taken: the run starts and its suite passes', () => {
    for (const [value] of ACCEPTED) {
      const { code, output } = runSuites({
        'alpha.test.js': SUITE("suiteTimeout(30_000);\ntest('alpha case', () => {});"),
      }, { env: { WORKKIT_SUITE_TIMEOUT: value } });
      assert.strictEqual(code, 0, `${value}: exit 0, got: ${output}`);
      assert.match(stripVTControlCharacters(output), /^1 passed, 0 failed \(/m, `${value}: the suite ran, got: ${output}`);
    }
  });

  test('a WORKKIT_SUITE_TIMEOUT of 10s, 1.5, 0, 010, 0_10, 1e6, -5, 1__0, _10, 2147483648, abc or empty fails the run at the start naming it, and runs no suite', () => {
    for (const [value, shown] of REFUSED) {
      const { code, output } = runSuites({
        'alpha.test.js': SUITE("test('alpha case', () => {});"),
      }, { env: { WORKKIT_SUITE_TIMEOUT: value } });
      const plain = stripVTControlCharacters(output);
      assert.strictEqual(code, 1, `${value}: exit 1, got: ${output}`);
      assert.ok(plain.includes(`WORKKIT_SUITE_TIMEOUT must be a positive whole number of milliseconds, got ${shown}`), `${value}: the start failure line, got: ${output}`);
      assert.ok(!plain.includes('▶') && !plain.includes('alpha case'), `${value}: no suite ran, got: ${output}`);
    }
  });

  test('WORKKIT_SUITE_TIMEOUT=abc stops the run at the start even when every suite calls suiteTimeout(30_000)', () => {
    const { code, output } = runSuites({
      'alpha.test.js': SUITE("suiteTimeout(30_000);\ntest('alpha case', () => {});"),
      'beta.test.js': SUITE("suiteTimeout(30_000);\ntest('beta case', () => {});"),
    }, { env: { WORKKIT_SUITE_TIMEOUT: 'abc' } });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(plain.includes('WORKKIT_SUITE_TIMEOUT must be a positive whole number of milliseconds, got abc'), `the start failure line, got: ${output}`);
    assert.ok(!plain.includes('▶'), `no suite ran, got: ${output}`);
  });

  test('TEST_DEADLINE=abc is read nowhere: a passing suite\'s run exits 0', () => {
    const { code, output } = runSuites({
      'alpha.test.js': SUITE("test('alpha case', () => {});"),
    }, { env: { TEST_DEADLINE: 'abc' } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^1 passed, 0 failed \(/m, `the case passed, got: ${output}`);
  });
});

// WORKKIT_TEST_SUMMARY names a file the runner adds one counts line to as it ends.
describe('run.js: the summary file', () => {
  // The fixture run with WORKKIT_TEST_SUMMARY naming a scratch file outside its
  // root, which holds `held` first when given; `lines` is the file's after.
  const runSummed = (suites, { held, env = {}, ...opts } = {}) => {
    const file = path.join(mkTmp('runner-summary-'), 'summary');
    if (held !== undefined) fs.writeFileSync(file, held);
    const res = runSuites(suites, { ...opts, env: { ...env, WORKKIT_TEST_SUMMARY: file } });
    const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : null;
    return { ...res, lines };
  };

  // The counts line a run's totals line reads as.
  const countsOf = (output) => {
    const totals = totalsOf(output);
    assert.ok(totals, `a totals line, got: ${output}`);
    const [, passed, failed] = totals.match(/^(\d+) passed, (\d+) failed/);
    return `{"passed":${passed},"failed":${failed}}`;
  };

  test('with the variable unset, a run writes no file in its folder, its home or its TMPDIR', () => {
    const { root, home } = mkFixture({ 'alpha.test.js': SUITE("test('alpha case', () => {});") });
    const tmp = mkTmp('runner-tmpdir-');
    const env = homeEnv(home, aloneEnv(nodeTempEnv(tmp)));
    const before = [root, home, tmp].map((dir) => treeOf(dir));
    const res = spawnSync('node', [RUNNER], { cwd: root, encoding: 'utf8', env, timeout: SPAWN_TIMEOUT });
    const output = (res.stdout || '') + (res.stderr || '');
    assert.strictEqual(res.status, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([root, home, tmp].map((dir) => treeOf(dir)), before, 'no file added under the root, the home or TMPDIR');
  });

  test('a file holding one line already: the run adds one line of its totals and keeps the first', () => {
    const held = '{"passed":7,"failed":3}';
    const { code, output, lines } = runSummed({
      'mixed.test.js': SUITE(`
test('one passes', () => {});
test('two passes', () => {});
test('three breaks', () => { throw new Error('three breaks'); });
`),
    }, { held: `${held}\n` });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(lines, [held, countsOf(output)], `two lines, got: ${output}`);
  });

  // The inner runner starts in a folder with its own package.json, which the outer run never reads.
  test('a suite that starts a runner of its own: the file holds one line, the outer run\'s', () => {
    const { code, output, lines } = runSummed({
      'outer.test.js': SUITE(`
const { spawnSync } = require('child_process');
const path = require('path');
test('starts a runner of its own', () => {
  const res = spawnSync(process.execPath, [${JSON.stringify(RUNNER)}], { cwd: path.join(__dirname, '..', 'inner'), encoding: 'utf8' });
  const said = (res.stdout || '') + (res.stderr || '');
  assert.strictEqual(res.status, 0, 'the inner run passed: ' + said);
  assert.strictEqual(said.includes('inner case 3'), true, 'the inner run ran its cases: ' + said);
});
`),
    }, {
      files: {
        'inner/package.json': '{ "name": "inner", "private": true }\n',
        'inner/x.test.js': SUITE("for (const n of [1, 2, 3]) test(`inner case ${n}`, () => {});", HARNESS),
      },
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(lines, [countsOf(output)], `one line, the outer run's, got: ${output}`);
  });

  test('a run stopped before any suite ran by a WORKKIT_SUITE_TIMEOUT of abc, 0, 1.5 or 2147483648, by a WORKKIT_SUITE_MEMORY of abc, or by a suite calling suiteTimeout(0): the file holds one line with both counts 0', () => {
    const stops = [
      ['WORKKIT_SUITE_MEMORY=abc', '', { WORKKIT_SUITE_MEMORY: 'abc' }],
      ...['abc', '0', '1.5', '2147483648'].map((value) => [`WORKKIT_SUITE_TIMEOUT=${value}`, '', { WORKKIT_SUITE_TIMEOUT: value }]),
      ['suiteTimeout(0)', 'suiteTimeout(0);\n', {}],
    ];
    for (const [stop, head, env] of stops) {
      const { code, output, lines } = runSummed({
        'alpha.test.js': SUITE(`${head}test('alpha case', () => {});`),
      }, { env });
      assert.strictEqual(code, 1, `${stop}: exit 1, got: ${output}`);
      assert.ok(!output.includes('alpha case'), `${stop}: no suite ran, got: ${output}`);
      assert.deepStrictEqual(lines, ['{"passed":0,"failed":0}'], `${stop}: one zero line, got: ${output}`);
    }
  });
});

// Every suite runs on Node's runner and prints one line per case, under a
// heading per describe path; a suite that cannot run whole is one failure.
describe('run.js: a suite\'s block and its failures', () => {
  // A test('a') running `body`, inside describe('inner'), inside describe('outer').
  const NESTED = (body) => SUITE(`
describe('outer', () => {
  describe('inner', () => {
    test('a', () => { ${body} });
  });
});`);
  // A blank line before a heading, or closing the block, is the runner's own
  // spacing, so it is dropped; any other blank is read.
  const readBlock = (block) => block.filter((line, i) => line !== '' || !(block[i + 1] === undefined || block[i + 1].startsWith('[')));

  test('a passing suite prints no skip note and no Failures block', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
describe('all good', () => {
  test('one', () => {});
  test('two', () => {});
});`),
    });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(plain, /^2 passed, 0 failed \(/m, `"2 passed, 0 failed", got: ${output}`);
    assert.ok(!plain.includes('skipped'), 'no skip note when nothing skipped');
    assert.ok(!plain.includes('Failures:'), 'no Failures: block');
  });

  test('a passing test a inside describe outer and inner prints the heading [outer › inner] and ✓ a under it', () => {
    const { code, output } = runSuites({ 'a.test.js': NESTED('') });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const block = blockOf(output, 'test/a.test.js');
    assert.deepStrictEqual(block.filter((line) => line.startsWith('[')), ['[outer › inner]'], `the one heading, got: ${output}`);
    const after = block.slice(block.indexOf('[outer › inner]') + 1).filter(Boolean);
    assert.strictEqual(after[0], '  ✓ a', `the case line under the heading, got: ${output}`);
  });

  test('that test failing prints ✗ a, its message, then a frame naming the suite file, and the list names it by its whole path', () => {
    const { code, output } = runSuites({ 'a.test.js': NESTED("throw new Error('the widget broke');") });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const block = blockOf(output, 'test/a.test.js');
    const at = block.indexOf('  ✗ a');
    assert.ok(at >= 0, `the case line, got: ${output}`);
    assert.strictEqual((block[at + 1] || '').trim(), 'the widget broke', `the message under it, got: ${output}`);
    assert.ok(block.slice(at + 2).some((line) => /a\.test\.js:\d+:\d+/.test(line)), `then the suite file's frame, got: ${output}`);
    assert.ok(listsOf(output).some((line) => line.includes('test/a.test.js › outer › inner › a: the widget broke')), `the failure list, got: ${output}`);
  });

  test('a case failing assert.strictEqual(1, 2, \'the answer\') prints the answer and 1 !== 2 under it', () => {
    const { code, output } = runSuites({ 'a.test.js': SUITE("test('a', () => { assert.strictEqual(1, 2, 'the answer'); });") });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const under = afterCase(blockOf(output, 'test/a.test.js'), '  ✗ a');
    assert.ok(under.includes('the answer') && under.includes('1 !== 2'), `the message and Node's diff, got: ${output}`);
  });

  test('a case whose t.waitFor times out on assert.ok(false, \'no pid was written\'): the timeout, the assertion\'s message, then the frame of the assert.ok line', () => {
    const suite = SUITE(`test('waits for a pid', async (t) => {
  await t.waitFor(
    () => assert.ok(false, 'no pid was written'),
    { timeout: 100 },
  );
});`);
    const line = suite.split('\n').findIndex((text) => text.includes('assert.ok(false')) + 1;
    const { code, output } = runSuites({ 'a.test.js': suite });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const under = afterCase(blockOf(output, 'test/a.test.js'), '  ✗ waits for a pid');
    const at = ['waitFor() timed out', 'no pid was written'].map((text) => under.indexOf(text));
    const frame = under.findIndex((text) => text.includes(`a.test.js:${line}:`));
    assert.ok(at[0] >= 0 && at[0] < at[1] && at[1] < frame, `the timeout, the message, then the frame at line ${line}, got: ${output}`);
    assert.deepStrictEqual(['waitFor() timed out', 'no pid was written'].map((text) => under.filter((l) => l === text).length), [1, 1], `each message once, got: ${output}`);
    assert.ok(listsOf(output).some((l) => l.includes('test/a.test.js › waits for a pid: waitFor() timed out: no pid was written')), `the failure list, got: ${output}`);
  });

  test('a case throwing an Error with no cause prints its message once', () => {
    const { code, output } = runSuites({ 'a.test.js': SUITE("test('a', () => { throw new Error('plain'); });") });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const under = afterCase(blockOf(output, 'test/a.test.js'), '  ✗ a');
    assert.strictEqual(under.filter((text) => text === 'plain').length, 1, `plain once, got: ${output}`);
  });

  test('a case skipped with a reason and a todo case each print a ⊘ line with the reason and sit in the skip list by full name', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
describe('outer', () => {
  test('runs', () => {});
  test('gated', { skip: 'no board' }, () => { throw new Error('must not run'); });
  test.todo('later');
});`),
    });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(plain, /^1 passed, 0 failed, 2 cases skipped \(/m, `"1 passed, 0 failed, 2 cases skipped", got: ${output}`);
    const block = blockOf(output, 'test/a.test.js');
    for (const line of ['  ⊘ gated: no board', '  ⊘ later: todo']) {
      assert.ok(block.includes(line), `the block holds "${line}", got: ${output}`);
    }
    for (const name of ['test/a.test.js › outer › gated: no board', 'test/a.test.js › outer › later: todo']) {
      assert.ok(listsOf(output).some((line) => line.includes(name)), `the skip list names "${name}", got: ${output}`);
    }
    assert.ok(!plain.includes('must not run'), 'the skipped case never ran');
  });

  test('a top-level test with no describe prints its line with no heading, and a list names it <suite> › name', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
test('a', () => {});
test('b', () => { throw new Error('b broke'); });`),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const block = blockOf(output, 'test/a.test.js');
    assert.ok(block.includes('  ✓ a'), `the case line, got: ${output}`);
    assert.doesNotMatch(block.join('\n'), /^\[/m, `no heading, got: ${output}`);
    assert.ok(listsOf(output).some((line) => line.includes('test/a.test.js › b: b broke')), `the failure list, got: ${output}`);
  });

  test('a heading prints each time the describe path changes, and a top-level case after a headed one gets a blank line and no heading', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
describe('outer', () => {
  test('x', () => {});
  describe('inner', () => { test('a', () => {}); });
  test('y', () => {});
});
test('z', () => {});`),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const read = readBlock(blockOf(output, 'test/a.test.js'));
    assert.deepStrictEqual(read, ['[outer]', '  ✓ x', '[outer › inner]', '  ✓ a', '[outer]', '  ✓ y', '', '  ✓ z'], `the block, got: ${output}`);
  });

  test('a test holding a subtest heads it [parent], then ✓ kid, a blank line, ✓ parent, and counts 2 passed', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE("test('parent', async (t) => { await t.test('kid', () => {}); });"),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const read = readBlock(blockOf(output, 'test/a.test.js'));
    assert.deepStrictEqual(read, ['[parent]', '  ✓ kid', '', '  ✓ parent'], `the block, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^2 passed, 0 failed \(/m, `"2 passed, 0 failed", got: ${output}`);
  });

  // Node fails the parent too, for the subtest's sake; that is no second failure.
  test('a test holding one failing subtest counts one failure, the subtest\'s, and the failure list names it once', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE("test('parent', async (t) => { await t.test('kid', () => { throw new Error('kid broke'); }); });"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^0 passed, 1 failed \(/m, 'the totals');
    const named = listsOf(output).filter((line) => line.includes('test/a.test.js ›'));
    assert.strictEqual(named.length, 1, `one failure line, got: ${output}`);
    assert.ok(named[0].includes('test/a.test.js › parent › kid: kid broke'), 'it names the subtest under its parent');
  });

  test('a test holding two subtests, one failing, counts one failure and the passing subtest as passed', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
test('parent', async (t) => {
  await t.test('kid one', () => {});
  await t.test('kid two', () => { throw new Error('kid two broke'); });
});`),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^1 passed, 1 failed \(/m, 'the totals');
    const named = listsOf(output).filter((line) => line.includes('test/a.test.js ›'));
    assert.strictEqual(named.length, 1, `one failure line, got: ${output}`);
    assert.ok(named[0].includes('kid two broke'), 'it names the failing subtest');
  });

  test('a case\'s t.diagnostic(\'note\') prints in the block under that case\'s line, and Node\'s own totals lines do not print', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
test('a', (t) => { t.diagnostic('note'); });
test('b', () => {});`),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(blockOf(output, 'test/a.test.js').filter(Boolean), ['  ✓ a', '    note', '  ✓ b'], `the block, got: ${output}`);
    const nodeTotals = linesOf(output).filter((line) => /^\W*(?:tests|pass) \d+$/.test(line.trim()));
    assert.deepStrictEqual(nodeTotals, [], `no tests or pass line of Node's, got: ${output}`);
  });

  test('a describe whose before hook throws prints the hook\'s message in the block and in the failure list', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
describe('hooked', () => {
  before(() => { throw new Error('before blew'); });
  test('a', () => {});
});`),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(blockOf(output, 'test/a.test.js').some((line) => line.includes('before blew')), `the block, got: ${output}`);
    assert.ok(listsOf(output).some((line) => line.includes('test/a.test.js') && line.includes('before blew')), `the failure list, got: ${output}`);
  });

  test('a suite whose only case is skipped with a reason does not fail', () => {
    const { code, output } = runSuites({ 'a.test.js': SUITE("test('gated', { skip: 'no board' }, () => {});") });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^0 passed, 0 failed, 1 case skipped \(/m, `the one skip, got: ${output}`);
  });

  test('a suite file that registers no case exits 1 and is listed as empty <suite>, registered no test', () => {
    const { code, output } = runSuites({ 'empty.test.js': SUITE('') });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^0 passed, 1 failed \(/m, 'the totals');
    const listed = listsOf(output).find((line) => line.includes('empty test/empty.test.js'));
    assert.ok(listed.includes('registered no test'), `the failure list names "empty test/empty.test.js", got: ${output}`);
  });

  test('a suite in the old shape, one ending on the old self-run line and one only exporting its runner, is listed as a failure and counts no pass', () => {
    const { code, output } = runSuites({
      'old-self-run.test.js': OLD_SHAPE(true),
      'old-export.test.js': OLD_SHAPE(false),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^0 passed, 2 failed \(/m, 'the totals');
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    for (const name of ['test/old-self-run.test.js', 'test/old-export.test.js']) {
      assert.ok(failures.includes(name), `the failure list names ${name}`);
    }
    assert.ok(!stripVTControlCharacters(output).includes('✓ an old case'), 'no old case ran');
  });

  test('a suite that throws at load, or will not parse, is one failure named load with its message', () => {
    const { code, output } = runSuites({
      'throws.test.js': SUITE(`
throw new Error('broke before any test');
test('never reached', () => {});`),
      'unparsed.test.js': 'const value = {\n',
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    const load = failures.split('\n').find((line) => line.includes('load test/throws.test.js'));
    assert.ok(load.includes('broke before any test'), `names "load test/throws.test.js" with the message, got: ${failures}`);
    assert.ok(failures.includes('load test/unparsed.test.js'), 'names the unparsed file as load');
  });

  test('a load error thrown as a class whose name does not end in Error is load <suite> with its message', () => {
    const { code, output } = runSuites({
      'foo.test.js': SUITE(`
class FooFailure extends Error { constructor(m) { super(m); this.name = 'FooFailure'; } }
throw new FooFailure('custom');
test('never reached', () => {});`),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    const load = failures.split('\n').find((line) => line.includes('load test/foo.test.js'));
    assert.match(load, /load test\/foo\.test\.js: .*custom/, `names "load test/foo.test.js" with the message, got: ${failures}`);
  });

  // Each throw comes from a timer that fires once its case has ended.
  test('a suite whose cases pass and that then fails late, by a timer\'s throw or an unhandled rejection, is named run <suite> with the message', () => {
    const { code, output } = runSuites({
      'timer.test.js': SUITE("test('passes', () => { setTimeout(() => { throw new Error('a timer blew late'); }); });"),
      'rejects.test.js': SUITE("test('passes', () => { setTimeout(() => { Promise.reject(new Error('a promise rejected late')); }); });"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^2 passed, 2 failed \(/m, 'the totals');
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    for (const [suite, message] of [['test/timer.test.js', 'a timer blew late'], ['test/rejects.test.js', 'a promise rejected late']]) {
      const block = blockOf(output, suite);
      assert.ok(block.includes('  ✓ passes'), `${suite}: its case passed`);
      assert.ok(block.some((line) => line.includes(message)), `${suite}: the message in its block, got: ${output}`);
      const line = failures.split('\n').find((l) => l.includes(`run ${suite}`));
      assert.ok(line.includes(message), `${suite}: named run with the message, got: ${failures}`);
      assert.ok(!failures.includes(`load ${suite}`), `${suite}: never named load`);
    }
  });

  test('a late error of two lines lists run <suite>: late one, with no Error: prefix, and late two indented under it', () => {
    const { code, output } = runSuites({
      'late.test.js': SUITE("test('passes', () => { setTimeout(() => { throw new Error('late one\\nlate two'); }); });"),
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    const lines = failures.split('\n');
    const at = lines.findIndex((line) => line.includes('run test/late.test.js'));
    assert.match(lines[at], /run test\/late\.test\.js: late one$/, `the failure line, got: ${failures}`);
    assert.strictEqual(lines[at + 1], '    late two', `the second line is indented under it, got: ${failures}`);
  });

  test('a suite\'s stdout and stderr print under its header at the case indent', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
test('talks', () => {
  console.log('said on stdout');
  console.error('said on stderr');
});`),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const lines = linesOf(output);
    const header = lines.findIndex((line) => suiteHeaded(line) === 'test/a.test.js');
    assert.ok(header >= 0, `prints the header, got: ${output}`);
    for (const said of ['said on stdout', 'said on stderr']) {
      assert.ok(lines.indexOf(`    ${said}`) > header, `"${said}" prints under the header at the case indent, got: ${output}`);
    }
  });

  // Node's own summary block, printed by a test, read as the suite's own text.
  test('a suite whose test prints node\'s whole tap block prints every line of it at the case indent', () => {
    const block = ['# tests 1', '# suites 0', '# pass 1', '# fail 0', '# cancelled 0', '# skipped 0', '# todo 0', '# duration_ms 1'];
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
test('prints a block', () => {
  console.log(${JSON.stringify(block.join('\n'))});
});`),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const lines = linesOf(output);
    for (const line of block) {
      assert.ok(lines.includes(`    ${line}`), `"${line}" at the case indent, got: ${output}`);
    }
    assert.doesNotMatch(stripVTControlCharacters(output), /^# tests/m, `no line starts with "# tests", got: ${output}`);
  });

  test('a todo test that throws is a case skip named todo, never a failure', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
test('works', () => {});
test.todo('pending case', () => { throw new Error('not built yet'); });`),
    });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(plain, /^1 passed, 0 failed, 1 case skipped \(/m, `"1 passed, 0 failed, 1 case skipped", got: ${output}`);
    assert.ok(plain.includes('test/a.test.js › pending case: todo'), `lists the todo, got: ${output}`);
  });

  test('a describe body that throws is one failure named by the describe', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
describe('the broken group', () => {
  throw new Error('group exploded');
});`),
    });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(plain, /^0 passed, 1 failed \(/m, `"0 passed, 1 failed", got: ${output}`);
    const failures = failuresOf(output);
    assert.ok(failures, `a Failures: list, got: ${output}`);
    const broke = failures.split('\n').find((line) => line.includes('test/a.test.js › the broken group'));
    assert.ok(broke && broke.includes('group exploded'), `names the describe with the message, got: ${failures}`);
  });

  test('a todo describe is no skip itself; its passing test is one case skip named todo', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
describe('the pending group', { todo: true }, () => {
  test('inner case', () => {});
});`),
    });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(plain, /^0 passed, 0 failed, 1 case skipped \(/m, `"0 passed, 0 failed, 1 case skipped", got: ${output}`);
    assert.ok(plain.includes('test/a.test.js › the pending group › inner case: todo'), `lists the inner test as todo, got: ${output}`);
    assert.ok(!listsOf(output).some((line) => line.includes('› the pending group:')), `no skip named by the describe, got: ${output}`);
  });

  test('a describe skipped with a reason prints one ⊘ line carrying it, and the totals count none of its cases as passed or failed', () => {
    const { code, output } = runSuites({
      'a.test.js': SUITE(`
describe('the parked group', { skip: 'no board' }, () => {
  test('parked one', () => { throw new Error('must not run'); });
  test('parked two', () => { throw new Error('must not run'); });
});`),
    });
    const plain = stripVTControlCharacters(output);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.match(plain, /^0 passed, 0 failed, 1 case skipped \(/m, `"0 passed, 0 failed, 1 case skipped", got: ${output}`);
    const skipped = blockOf(output, 'test/a.test.js').filter((line) => line.includes('⊘'));
    assert.strictEqual(skipped.length, 1, `one ⊘ line in the block, got: ${output}`);
    assert.ok(skipped[0].includes('no board'), `it carries the reason, got: ${output}`);
    assert.ok(!plain.includes('parked one') && !plain.includes('parked two'), `its tests are named nowhere, got: ${output}`);
  });

  // Node's runner runs nothing when started inside one of its own test files,
  // unless the runner drops the mark Node leaves in the environment.
  test('a case that starts a second workkit test in another scratch folder sees that run run its files and report them', () => {
    const inner = mkFixture({ 'inner.test.js': SUITE("test('the inner case', () => {});") });
    const { code, output, files } = runSuites({
      'outer.test.js': SUITE(`
const { spawnSync } = require('child_process');
test('starts a second run', () => {
  const res = spawnSync(process.execPath, [${JSON.stringify(CORE_BIN)}, 'test'], { cwd: ${JSON.stringify(inner.root)}, encoding: 'utf8' });
  require('fs').writeFileSync(require('path').join(__dirname, '..', 'nested.out'), String(res.stdout) + String(res.stderr));
  assert.strictEqual(res.status, 0, 'the nested run exits 0');
});`),
    }, { read: ['nested.out'] });
    fs.rmSync(inner.root, { recursive: true, force: true });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const nested = linesOf(files['nested.out'] || '');
    assert.deepStrictEqual(headingsOf(files['nested.out'] || ''), ['test/inner.test.js'], `the nested run's heading, got: ${files['nested.out']}`);
    assert.ok(nested.includes('  ✓ the inner case'), 'the nested case ran');
    assert.match(stripVTControlCharacters(files['nested.out'] || ''), /^1 passed, 0 failed \(/m, `the nested totals, got: ${files['nested.out']}`);
  });
});

// A suite is any *.test.js, *.test.mjs or *.test.cjs under the start folder,
// named by the path from it, but where a rule says it is never read.
describe('run.js: finding suites', () => {
  test('src/checks/a.test.js, scripts/b.test.mjs and test/c.test.cjs in a folder with no other setup all run', () => {
    const { code, output } = runSuites({}, {
      folder: null,
      git: false,
      files: {
        'src/checks/a.test.js': SUITE("test('the src case', () => {});", HARNESS),
        'scripts/b.test.mjs': "import { test } from 'node:test';\ntest('the mjs case', () => {});\n",
        'test/c.test.cjs': "const { test } = require('node:test');\ntest('the cjs case', () => {});\n",
      },
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(headingsOf(output).sort(), ['scripts/b.test.mjs', 'src/checks/a.test.js', 'test/c.test.cjs'], `the three ran, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^3 passed, 0 failed \(\d+(?:\.\d+)?s, 3 suites\)$/m, `all three counted, got: ${output}`);
  });

  test('a suite under node_modules/, _fixtures/ or .cache/, and one named _draft.test.js, never run', () => {
    const never = SUITE("test('never read', () => { throw new Error('must not run'); });", HARNESS);
    const { code, output } = runSuites({
      'ok.test.js': SUITE("test('ok case', () => {});"),
    }, {
      files: {
        'node_modules/x.test.js': never, '_fixtures/x.test.js': never, '.cache/x.test.js': never, 'test/_draft.test.js': never,
      },
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(!output.includes('never read'), `none of the four ran, got: ${output}`);
    assert.match(stripVTControlCharacters(output), /^1 passed, 0 failed \(\d+(?:\.\d+)?s, 1 suite\)$/m, `the one suite counted, got: ${output}`);
  });

  test('a sub-folder holding its own package.json: its suite never runs from the parent, and runs when the runner starts in it', () => {
    const files = {
      'sub/package.json': '{ "name": "sub", "private": true }\n',
      'sub/x.test.js': SUITE("test('the nested case', () => {});", HARNESS),
    };
    const ok = { 'ok.test.js': SUITE("test('ok case', () => {});") };
    const parent = runSuites(ok, { files });
    assert.strictEqual(parent.code, 0, `from the parent: exit 0, got: ${parent.output}`);
    assert.ok(parent.output.includes('ok case') && !parent.output.includes('the nested case'), `from the parent: only its own suite, got: ${parent.output}`);
    const inside = runSuites(ok, { files, cwd: 'sub' });
    assert.strictEqual(inside.code, 0, `from sub/: exit 0, got: ${inside.output}`);
    assert.deepStrictEqual(headingsOf(inside.output), ['x.test.js'], `from sub/: the nested suite, named from sub/, got: ${inside.output}`);
    assert.ok(!inside.output.includes('ok case'), `from sub/: nothing above it, got: ${inside.output}`);
  });

  test('dist/x.test.js never runs in a git work tree whose .gitignore names dist/, and runs outside any work tree', () => {
    const files = {
      '.gitignore': 'dist/\n',
      'dist/x.test.js': SUITE("test('the built case', () => {});", HARNESS),
    };
    const ok = { 'ok.test.js': SUITE("test('ok case', () => {});") };
    const tracked = runSuites(ok, { files });
    assert.strictEqual(tracked.code, 0, `in git: exit 0, got: ${tracked.output}`);
    assert.ok(tracked.output.includes('ok case') && !tracked.output.includes('the built case'), `in git: the ignored suite never ran, got: ${tracked.output}`);
    const loose = runSuites(ok, { files, git: false });
    assert.strictEqual(loose.code, 0, `outside git: exit 0, got: ${loose.output}`);
    assert.ok(loose.output.includes('ok case') && loose.output.includes('the built case'), `outside git: both ran, got: ${loose.output}`);
  });

  // git's own wording for the broken index is read from git itself, in the C locale the runner reads it in.
  test('a work tree whose git index is junk stops the run naming git\'s message, and dist/x.test.js never runs', () => {
    let said = '';
    const { code, output } = runSuites({ 'ok.test.js': SUITE("test('ok case', () => {});") }, {
      files: { '.gitignore': 'dist/\n', 'dist/x.test.js': SUITE("test('the built case', () => {});", HARNESS) },
      prepare: (root, home) => {
        fs.writeFileSync(path.join(root, '.git', 'index'), 'junk junk junk junk junk junk\n');
        const git = spawnSync('git', ['check-ignore', '-q', '.'], { cwd: root, encoding: 'utf8', env: homeEnv(home, { PATH: process.env.PATH, LC_ALL: 'C' }) });
        said = (git.stderr || '').trim().split(/\r?\n/).pop().replace(/^fatal: /, '');
      },
    });
    assert.notStrictEqual(said, '', 'git itself refused the junk index');
    assert.ok(code !== 0 && code !== null, `a non-zero exit, got ${code}: ${output}`);
    assert.ok(output.includes(said), `names git's message "${said}", got: ${output}`);
    assert.ok(!output.includes('the built case') && !output.includes('ok case'), `no suite ran, got: ${output}`);
  });

  test('a start folder inside a git-ignored folder, one level or two down, holds no suite: No test file found and no stack', () => {
    const files = {
      '.gitignore': 'ignoredroot/\n',
      'ignoredroot/test/a.test.js': SUITE("test('the one-level case', () => {});", HARNESS),
      'ignoredroot/sub/test/a.test.js': SUITE("test('the two-level case', () => {});", HARNESS),
    };
    for (const cwd of ['ignoredroot', 'ignoredroot/sub']) {
      const { code, output } = runSuites({}, { folder: null, files, cwd });
      assert.strictEqual(code, 1, `${cwd}: exit 1, got: ${output}`);
      assert.ok(linesOf(output).some((line) => line.endsWith('No test file found (*.test.js, *.test.mjs, *.test.cjs)')), `${cwd}: the start failure, got: ${output}`);
      assert.ok(!linesOf(output).some((line) => line.trimStart().startsWith('at ')), `${cwd}: no stack line, got: ${output}`);
      assert.ok(!output.includes('level case'), `${cwd}: no suite ran, got: ${output}`);
    }
  });

  test('suiteName over a Windows root and file is the path from the root with forward slashes', () => {
    assert.strictEqual(suiteName('C:\\repo', 'C:\\repo\\test\\hooks\\x.test.js', path.win32), 'test/hooks/x.test.js');
  });

  test('test/lib/x.test.js runs', () => {
    const { code, output } = runSuites({ 'lib/x.test.js': SUITE("test('the lib case', () => {});", './harness') });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(headingsOf(output).includes('test/lib/x.test.js') && output.includes('the lib case'), `the lib suite ran, got: ${output}`);
  });

  test('suites under tests/ run', () => {
    const { code, output } = runSuites({
      'legacy.test.js': SUITE("test('the tests/ case', () => {});"),
    }, { folder: 'tests' });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(headingsOf(output).includes('tests/legacy.test.js') && output.includes('the tests/ case'), `the suite under tests/ ran, got: ${output}`);
  });
});

// A plugin's test/mods/*.test.ts runs only through a host suite's modCase, so a repo with none runs Node suites alone.
describe('run.js: a plugin repo with no host suite', () => {
  test('test/mods/a.test.ts, a claude on PATH and no host suite: a bare run never starts claude', () => {
    const claude = claudeStub({ lines: [' 1 pass', ' 0 fail'] });
    const { code, output } = runSuites({ 'node.test.js': SUITE("test('the node case', () => {});") }, {
      files: MOD_FILES, env: { PATH: joinPath(claude.bin, process.env.PATH) },
    });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(claude.started(), false, `claude was never started, got: ${output}`);
  });

  test('the path test/mods/a.test.ts: exit 1 with No suite matches test/mods/a.test.ts', () => {
    const { code, output } = runSuites({ 'node.test.js': SUITE("test('the node case', () => {});") }, {
      files: MOD_FILES, args: () => ['test/mods/a.test.ts'],
    });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.strictEqual(linesOf(output).some((line) => line.endsWith('No suite matches test/mods/a.test.ts')), true, `the line naming it, got: ${output}`);
  });
});

describe('run.js: a suite runs alone by file', () => {
  const alone = (body) => {
    const { root } = mkFixture({ 'a.test.js': body }, { git: false });
    const res = spawnSync(process.execPath, [path.join('test', 'a.test.js')], {
      cwd: root, encoding: 'utf8', env: aloneEnv(), timeout: SPAWN_TIMEOUT,
    });
    fs.rmSync(root, { recursive: true, force: true });
    return { code: res.status, output: stripVTControlCharacters((res.stdout || '') + (res.stderr || '')) };
  };

  test('a suite run as node <file> runs its cases, exits 0 when all pass and 1 when one fails', () => {
    const passing = alone(SUITE("test('first case', () => {});\ntest('second case', () => {});"));
    assert.strictEqual(passing.code, 0, `all pass: exit 0, got: ${passing.output}`);
    for (const name of ['first case', 'second case']) assert.ok(passing.output.includes(name), `all pass: ${name} ran`);
    const failing = alone(SUITE("test('fine case', () => {});\ntest('broken case', () => { throw new Error('the case broke'); });"));
    assert.strictEqual(failing.code, 1, `one fails: exit 1, got: ${failing.output}`);
    assert.ok(failing.output.includes('the case broke'), 'one fails: its message printed');
  });
});
