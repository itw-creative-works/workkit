// Tests for the memory limit of a suite (packages/core/test/run.js and lib/suite-memory.js): one that
// passes WORKKIT_SUITE_MEMORY, with all it started and all it printed, is ended and fails by name, and
// the run goes on. Every fixture that takes memory lets go of it by itself after HOLD_MS, so a run
// that never ends one passes instead. A suite that does nothing takes about 120 MB, its worker with it.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, alive, pidIn, endTree, SPAWN_TIMEOUT,
} = require('./lib/harness');
const {
  IS_WINDOWS, EMPTY_PATH, RUN_JS, jsPath, stubToolJs, spawnSync,
} = require('./lib/platform');
const {
  TOTALS_LINE, linesOf, suiteHeaded, failuresOf, marksOf,
} = require('./lib/run-lists');
const {
  SUITE, MEET, WORKERS, computer, mkWorld, runWith,
} = require('./lib/runner-world');
const { STAYS } = require('./lib/supervise');

const SUITE_MEMORY = path.join(__dirname, '..', 'packages', 'core', 'test', 'lib', 'suite-memory.js');
const MB = 1024 * 1024;

// The skip value of a case about the look's `ps`.
const NO_PS = IS_WINDOWS && 'on Windows a look asks no ps: it reads the process table through PowerShell';

// How long a fixture holds its memory at most: many of the runner's looks, and well inside a run's own timeout.
const HOLD_MS = 30_000;

/** The text of a loop that holds `mb` megabytes, written again and again so they stay resident, for HOLD_MS; it needs a `sleep`. */
const holds = (mb) => `const held = Buffer.alloc(${mb * MB}, 1);
for (const until = Date.now() + ${HOLD_MS}; Date.now() < until; await sleep(250)) held.fill(1);`;

// 300 MB held by the suite's own case, and by a program its case starts and waits for.
const HOLDERS = {
  'the suite itself': holds(300),
  'a child of the suite': `const program = "const { setTimeout: sleep } = require('node:timers/promises');\\n(async () => {" + ${JSON.stringify(holds(300))} + '})();';
const holder = spawn(process.execPath, ['-e', program], { stdio: 'ignore' });
mark('holder.pid', String(holder.pid));
await new Promise((resolve) => { holder.on('exit', resolve); });`,
};

/** A suite that writes its worker down as `greedy`; its one case prints one line and runs `body` beside a child that stays. */
const greedy = (body) => SUITE(`${MEET}${WORKERS}
const { spawn } = require(${JSON.stringify(RUN_JS)});
markWorker('greedy');
test('takes memory', async () => {
  console.log('about to take it');
  const child = spawn(process.execPath, ['-e', '${STAYS}'], { stdio: 'ignore' });
  mark('child.pid', String(child.pid));
  ${body}
  child.kill();
});`);

/**
 * A suite that writes its worker down as `greedy` and prints `mb` MB in lines of 1 KB, each led by its
 * number and none ahead of its reader; then it stays, for less long than a look may take.
 */
const prints = (mb) => SUITE(`${MEET}${WORKERS}
markWorker('greedy');
test('prints', async () => {
  for (let kb = 0; kb < ${mb * 1024}; kb += 1) {
    if (!process.stdout.write((kb + ' ').padEnd(1023, 'x') + '\\n')) await new Promise((resolve) => { process.stdout.once('drain', resolve); });
  }
  await sleep(${HOLD_MS / 2});
});`);

/** A folder for the front of a run's PATH, its `ps` the JavaScript `source`. */
const psBin = (source) => {
  const bin = mkTmp('runner-ps-');
  stubToolJs(bin, 'ps', source);
  return bin;
};

/** The run failed `suite` alone, for its memory past `limit` MB; the text its failure quotes comes back. */
const assertEnded = ({ code, output }, suite, limit) => {
  assert.strictEqual(code, 1, `exit 1, got: ${output}`);
  const lines = failuresOf(output).split('\n').filter((line) => line.includes('.test.js'));
  assert.strictEqual(lines.length, 1, `one failure, got: ${output}`);
  const [, named, max, seen, said] = lines[0].match(/run (\S+): took more than (\d+) MB of memory \((\d+) MB seen\); last output: (.*)$/)
    ?? assert.fail(`the memory failure's line, got: ${lines[0]}`);
  assert.deepStrictEqual([named, Number(max)], [suite, limit], `it names the suite and its limit, got: ${lines[0]}`);
  assert.ok(Number(seen) > limit, `it saw more than the limit, got: ${lines[0]}`);
  return said;
};

/** The runner in the world `w` on `args` to its end, with the other cases going on beside it: its exit and its output. */
const ends = async (t, w, args = [], opts = {}) => {
  const runner = w.start(args, opts);
  t.after(() => runner.end('SIGKILL'));
  const { status } = await runner.done;
  return { code: status, output: runner.output() };
};

// Nearly all a case does is wait for the runner's first look, 2 s in, so three wait at once, 900 MB between them at most.
describe('run.js: a suite past WORKKIT_SUITE_MEMORY', { concurrency: 3 }, () => {
  // The tail runs one suite at a time, so the later one runs only once the greedy one has ended.
  for (const [who, body] of Object.entries(HOLDERS)) {
    test(`300 MB held by ${who} under a limit of 150: that suite is the one failure, all it started is gone, and the suite after it passes`, async (t) => {
      const w = mkWorld();
      w.write({
        'test/a-greedy.serial.test.js': greedy(body),
        'test/b-after.serial.test.js': SUITE("test('after it', () => {});"),
      });
      const started = () => ['child.pid', 'holder.pid'].map((name) => pidIn(path.join(w.root, name))).filter((pid) => pid > 0);
      t.after(() => { for (const pid of started().filter(alive)) endTree(pid, 'SIGKILL'); });
      const ran = await ends(t, w, [], { env: { WORKKIT_SUITE_MEMORY: '150' } });
      const said = assertEnded(ran, 'test/a-greedy.serial.test.js', 150);
      assert.ok(said.includes('about to take it'), `its last output, got: ${said}`);
      assert.deepStrictEqual(marksOf(ran.output).filter((mark) => mark.startsWith('✓')), ['✓ after it'], `the suite after it passed, got: ${ran.output}`);
      assert.ok(started().length > 0, 'the suite wrote down what it started');
      await t.waitFor(() => assert.deepStrictEqual(started().filter(alive), [], 'nothing the suite started is left'), { timeout: SPAWN_TIMEOUT });
    });
  }

  // This run's `ps` never answers in time, so no look counts and what the runner holds is all there is to go by.
  test('a suite whose output alone passes a limit of 40: it is ended with no look at its processes, and its block is the last 1 MB, under a line that says how much is left out', async (t) => {
    const w = mkWorld();
    w.write({ 'test/a.test.js': prints(50) });
    const pids = path.join(w.root, 'ps.pids');
    t.after(() => { for (const pid of (w.read('ps.pids') || '').split('\n').map(Number).filter(alive)) endTree(pid, 'SIGKILL'); });
    const { code, output } = await ends(t, w, [], {
      env: { WORKKIT_SUITE_MEMORY: '40' },
      bins: [psBin(`require('fs').appendFileSync(${jsPath(pids)}, process.pid + '\\n');\nsetTimeout(() => process.exit(1), ${HOLD_MS});`)],
    });
    assertEnded({ code, output: output.slice(-8000) }, 'test/a.test.js', 40);
    const lines = linesOf(output);
    const at = lines.findIndex((line) => suiteHeaded(line) === 'test/a.test.js');
    const left = Number(lines[at + 1].match(/^\.\.\. the first (\d+) MB of this output are left out$/)?.[1]);
    assert.ok(left >= 39, `it says 39 MB or more went, got: ${lines[at + 1].slice(0, 200)}`);
    const block = lines.slice(at + 2, lines.findIndex((line) => TOTALS_LINE.test(line)));
    const bytes = Buffer.byteLength(block.join('\n'));
    assert.ok(bytes >= MB && bytes < 1.5 * MB, `about 1 MB is left, got: ${bytes} bytes`);
    const first = Number(block.find((line) => /^\s*\d+ x/.test(line)).trim().split(' ')[0]);
    assert.ok(first >= 38 * 1024, `it is the end of what was printed, got the line of KB ${first} first`);
  });

  // This run's `ps` gives the worker's group 100 MB whatever it has, so neither that nor the 60 MB it printed is over the limit alone.
  test('100 MB of memory and 60 MB of output under a limit of 150: the two count together, and the suite is ended', { skip: NO_PS }, async (t) => {
    const w = mkWorld();
    w.write({ 'test/a.test.js': prints(60) });
    const ps = `const pid = require('fs').readFileSync(${jsPath(path.join(w.root, 'greedy.pid'))}, 'utf8');
const of = { pid, pgid: pid, rss: ${100 * 1024} };
console.log(process.argv.at(-1).split(',').map((column) => of[column.replace('=', '')]).join(' '));`;
    const { code, output } = await ends(t, w, [], { env: { WORKKIT_SUITE_MEMORY: '150' }, bins: [psBin(ps)] });
    assertEnded({ code, output: output.slice(-8000) }, 'test/a.test.js', 150);
  });

  test('no ps on the PATH, or one that fails: the looks count for nothing, and a suite that outlasts the first one passes', { skip: NO_PS }, async (t) => {
    // The first look comes 2 s after the suite's worker starts, before its case does.
    const outlasts = { 'test/a.test.js': SUITE(`${MEET}\ntest('outlasts a look', async () => { await sleep(2500); });`) };
    await Promise.all([['no ps', { env: { PATH: EMPTY_PATH } }], ['a ps that fails', { bins: [psBin('process.exit(1);')] }]].map(async ([what, opts]) => {
      const w = mkWorld();
      w.write(outlasts);
      const { code, output } = await ends(t, w, [], opts);
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${output}`);
      assert.deepStrictEqual(marksOf(output), ['✓ outlasts a look'], `${what}: the suite passed, got: ${output}`);
    }));
  });

  // The two that stay under it wait for the greedy one's worker to end, so the look that found it past the limit
  // saw them too. The limit is over half of this computer's memory, which only the variable may name.
  test('two suites under a limit of 250 that are over it together, beside one past it: both pass, on a computer of 400 MB', async (t) => {
    const under = (name) => SUITE(`${MEET}${WORKERS}
test('${name} stays under', async (t) => {
  const held = Buffer.alloc(${60 * MB}, 1);
  await workerEnds(t, 'greedy');
  assert.strictEqual(held.length, ${60 * MB});
});`);
    const w = mkWorld();
    w.write({
      'test/a.test.js': under('a'),
      'test/b.test.js': under('b'),
      'test/greedy.test.js': greedy(HOLDERS['the suite itself']),
    });
    const { code, output } = await ends(t, w, ['--pool=3'], { env: { WORKKIT_SUITE_MEMORY: '250', ...computer({ memory: 400 * MB }) } });
    assertEnded({ code, output }, 'test/greedy.test.js', 250);
    assert.deepStrictEqual(marksOf(output).filter((mark) => mark.startsWith('✓')).sort(), ['✓ a stays under', '✓ b stays under'], `both passed, got: ${output}`);
  });

  test('with no WORKKIT_SUITE_MEMORY on a computer of 512 MB: the limit is half of its memory, 256', async (t) => {
    const w = mkWorld();
    w.write({ 'test/a.test.js': greedy(HOLDERS['the suite itself']) });
    const { code, output } = await ends(t, w, [], {
      env: { WORKKIT_SUITE_MEMORY: undefined, ...computer({ memory: 512 * MB }) },
    });
    assertEnded({ code, output }, 'test/a.test.js', 256);
  });

  test('suiteMemoryOf with no WORKKIT_SUITE_MEMORY on a computer of 64 GB: the limit is 8192', () => {
    const res = spawnSync(process.execPath, ['-p', `JSON.stringify(require(${jsPath(SUITE_MEMORY)}).suiteMemoryOf())`], {
      encoding: 'utf8', timeout: SPAWN_TIMEOUT, env: { ...process.env, WORKKIT_SUITE_MEMORY: undefined, ...computer({ memory: 64 * 1024 * MB }) },
    });
    assert.deepStrictEqual(JSON.parse(res.stdout), { limit: 8192, error: null }, `the limit, got: ${res.stdout}${res.stderr}`);
  });
});

describe('run.js: a bad WORKKIT_SUITE_MEMORY', () => {
  test('0, -5, 1.5, 1e3, 150MB and abc: each ends the run before any suite, naming its value', () => {
    for (const value of ['0', '-5', '1.5', '1e3', '150MB', 'abc']) {
      const { code, output } = runWith({ 'test/x.test.js': SUITE("test('the x case', () => {});") }, [], { env: { WORKKIT_SUITE_MEMORY: value } });
      assert.strictEqual(code, 1, `${value}: exit 1, got: ${output}`);
      assert.ok(linesOf(output).some((line) => line.endsWith(`WORKKIT_SUITE_MEMORY must be a positive whole number of megabytes, got ${value}`)), `${value}: the line naming it, got: ${output}`);
      assert.strictEqual(output.includes('▶') || output.includes('the x case'), false, `${value}: no suite ran, got: ${output}`);
    }
  });
});
