// Tests for what the test files of one run share, over the real runner (packages/core/test/run.js)
// in a scratch repo: the seed `seeded(build, { share })` builds once per run, and the program
// `sharedProgram` starts once per run, both handed to every suite that asks for the name and
// gone with the run. Each build and each start adds a line to a file of the world, so a case counts them.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
const {
  describe, test, mkTmp, seeded, start, alive, SPAWN_TIMEOUT,
} = require('./lib/harness');
const {
  IS_WINDOWS, RUN_JS, nodeTempEnv, skipWithoutCaughtSignal,
} = require('./lib/platform');
const { marksOf, listsOf, failuresOf } = require('./lib/run-lists');
const { skipWithoutNpm } = require('./lib/core-repo');
const { coreBin } = require('./lib/workkit-bin');
const { STAYS, reap } = require('./lib/supervise');
const {
  RUNNER, HARNESS, SUITE, mkWorld, runEnv,
} = require('./lib/runner-world');

// The world's own module, what its suites load: a line added to a file at the root and that file's lines, a hold
// that blocks its process as a plain build does, whether two suites asked, and the site, the program they share.
const SHARED = `
const fs = require('fs');
const path = require('path');
const { sharedProgram, SPAWN_TIMEOUT } = require(${JSON.stringify(HARNESS)});
const at = (name) => path.join(__dirname, name);
const note = (name, line) => fs.appendFileSync(at(name), \`\${line}\\n\`);
const noted = (name) => (fs.existsSync(at(name)) ? fs.readFileSync(at(name), 'utf8').split('\\n').filter(Boolean) : []);
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const holdUntil = (look, why) => {
  const end = Date.now() + SPAWN_TIMEOUT;
  while (!look()) {
    if (Date.now() > end) throw new Error(why);
    nap(20);
  }
};
const bothAsked = () => new Set(noted('asks.txt')).size > 1;
const portIn = (log) => {
  const said = /^port (\\d+)$/m.exec(fs.readFileSync(log, 'utf8'));
  return said ? Number(said[1]) : 0;
};
const readyOnce = (look) => ({ pid, log }) => {
  const port = portIn(log);
  return port && look() ? { pid, log, port } : undefined;
};
const site = (options, seams) => sharedProgram('site', {
  command: process.execPath,
  args: ['server.js'],
  cwd: __dirname,
  env: { ...process.env, FOO: 'hello' },
  ready: readyOnce(() => true),
  ...options,
}, seams);
const greeting = async ({ port }) => (await fetch(\`http://127.0.0.1:\${port}\`)).text();
module.exports = {
  note, noted, nap, holdUntil, bothAsked, portIn, readyOnce, site, greeting,
};
`;

// The site: a server that starts a process of its own, adds both pids to starts.txt, then prints its port.
const SERVER = `
const http = require('http');
const { spawn } = require(${JSON.stringify(RUN_JS)});
const { note } = require('./shared');
const child = spawn(process.execPath, ['-e', ${JSON.stringify(STAYS)}], { stdio: 'ignore' });
note('starts.txt', \`\${process.pid} \${child.pid}\`);
const server = http.createServer((req, res) => {
  res.setHeader('Connection', 'close');
  res.end(process.env.FOO);
});
server.listen(0, '127.0.0.1', () => console.log(\`port \${server.address().port}\`));
${STAYS};
`;

/**
 * A suite whose each case, `<name> talks to the site`, asks for the site, notes the answer it got in
 * answers.txt and reads the site's greeting.
 * @param {string[]} names each case's name, in its title and in asks.txt
 * @param {object} [more]
 * @param {string} [more.options] the site's options over its own, its seams after them if any, as source
 * @param {string} [more.shared] the world's module, from the suite
 * @param {string} [more.last] what each case runs last, as source
 * @returns {string} the suite's text
 */
const talks = (names, { options = '{}', shared = '../shared', last = '' } = {}) => SUITE(`
const { note, bothAsked, readyOnce, site, greeting } = require('${shared}');
for (const name of ${JSON.stringify(names)}) {
  test(\`\${name} talks to the site\`, async () => {
    note('asks.txt', name);
    const answer = await site(${options});
    note('answers.txt', JSON.stringify(answer));
    assert.strictEqual(await greeting(answer), 'hello', 'what the site answers');
    ${last}
  });
}`);

/**
 * A fresh world of `files` beside the shared module and the site, with a temp folder of its own, `tmp`.
 * `lines(rel)` is a file's lines, `starts()` the pids of each start of the site, `[site, child]`, and `answers()`
 * what each case was answered. `run` is the runner to its end, and `byNode()` the suite test/x.test.js by `node <file>`, each
 * with the other cases going on beside it. Whatever a red case left running is ended after it.
 */
const mkShared = (t, files) => {
  const w = mkWorld();
  w.write({ 'shared.js': SHARED, 'server.js': SERVER, ...files });
  const lines = (rel) => (w.read(rel) || '').split('\n').filter(Boolean);
  const starts = () => lines('starts.txt').map((line) => line.split(' ').map(Number));
  t.after(() => reap(...starts().flat().filter(alive)));
  const tmp = mkTmp('runner-shared-tmp-');
  const ended = async (runner) => {
    t.after(() => runner.end('SIGKILL'));
    const { status } = await runner.done;
    return { code: status, output: runner.output() };
  };
  return {
    ...w,
    tmp,
    lines,
    starts,
    answers: () => lines('answers.txt').map((line) => JSON.parse(line)),
    run: (args, opts) => ended(w.start(args, opts)),
    byNode: () => ended(start(process.execPath, [path.join('test', 'x.test.js')], { cwd: w.root, env: runEnv(w.home, nodeTempEnv(tmp)) })),
  };
};

/** Waits until every start of the site is gone with the process it started, and `w`'s temp folder is empty. */
const nothingLeft = async (t, w) => {
  await t.waitFor(() => assert.deepStrictEqual(w.starts().flat().filter(alive), [], 'still running after the run'), { timeout: SPAWN_TIMEOUT });
  await t.waitFor(() => assert.deepStrictEqual(fs.readdirSync(w.tmp), [], 'left in the temp folder after the run'), { timeout: SPAWN_TIMEOUT });
};

// Both kinds of build, each with the word that makes one async.
const KINDS = [['a plain build', ''], ['an async build', 'async']];

/**
 * The suite `<name>` of two cases over the shared seed `world`, each taking a copy, checking that it holds
 * the whole seed and nothing else, then changing it.
 * @param {string} name the suite's name in its cases and in asks.txt
 * @param {string} async `async` for an async build, whose copy is waited on; '' for a plain one
 * @param {string} half what the build runs once its first file, named by the count of builds, is written, as source
 * @returns {string} the suite's text
 */
const copies = (name, async, half) => SUITE(`
const fs = require('fs');
const path = require('path');
const { mkTmp, seeded } = require(${JSON.stringify(HARNESS)});
const { note, noted, nap, holdUntil, bothAsked } = require('../shared');
const copy = seeded(${async} (dir) => {
  note('builds.txt', 'built');
  fs.writeFileSync(path.join(dir, \`build-\${noted('builds.txt').length}\`), '');
  ${half}
  ${async && 'await new Promise((done) => { setImmediate(done); });'}
  fs.writeFileSync(path.join(dir, 'last'), 'whole');
}, { share: 'world' });
for (const turn of ['first', 'second']) {
  test(\`${name} takes its \${turn} copy\`, async () => {
    const dir = mkTmp('copy-');
    note('asks.txt', '${name}');
    ${async && 'await'} copy(dir);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), [\`build-\${noted('builds.txt').length}\`, 'last'], 'the files of the one whole build');
    assert.strictEqual(fs.readFileSync(path.join(dir, 'last'), 'utf8'), 'whole', 'no other copy changed the seed');
    fs.writeFileSync(path.join(dir, 'last'), 'changed by ${name}');
  });
}`);

// Half way, a build waits until the other suite asked, then a moment more, in which one that does not wait would build or copy too.
const HELD = "holdUntil(bothAsked, 'the other suite never asked'); nap(200);";

/** A build's half way step that runs `end` in the run's first build, once the other suite waits for it, and nothing in the next. */
const firstEnds = (end) => `if (noted('builds.txt').length === 1) { ${HELD} ${end} }`;

// How many cases go at once: each is a run in a world of its own that mostly waits, for another suite or for a program to be gone.
const AT_ONCE = { concurrency: 3 };

describe('seeded with a share: one seed for the suites of a run', AT_ONCE, () => {
  for (const [kind, async] of KINDS) {
    test(`${kind}: two suites at once and one after them share the name: built once, each copy whole and its own, nothing left after the run`, async (t) => {
      const w = mkShared(t, {
        'test/a.test.js': copies('a', async, HELD),
        'test/b.test.js': copies('b', async, HELD),
        'test/c.serial.test.js': copies('c', async, HELD),
      });
      const { code, output } = await w.run(['--pool=2'], { env: nodeTempEnv(w.tmp) });
      assert.strictEqual(code, 0, `exit 0, got: ${output}`);
      assert.strictEqual(marksOf(output).length, 6, `the six cases ran, got: ${output}`);
      assert.deepStrictEqual(w.lines('builds.txt'), ['built'], 'one build');
      assert.deepStrictEqual(fs.readdirSync(w.tmp), [], 'left in the temp folder after the run');
    });

    test(`${kind} that throws the first time: the case that asked fails with its error, the suite that waited builds it, and every later case gets that one`, async (t) => {
      const half = firstEnds("throw new Error('the build broke');");
      const w = mkShared(t, { 'test/a.test.js': copies('a', async, half), 'test/b.test.js': copies('b', async, half) });
      const { code, output } = await w.run(['--pool=2']);
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.deepStrictEqual(marksOf(output).map((mark) => mark[0]).sort(), ['✓', '✓', '✓', '✗'], `one case failed, got: ${output}`);
      assert.match(failuresOf(output), /takes its first copy: the build broke/, `the build's error, got: ${output}`);
      assert.strictEqual(w.lines('builds.txt').length, 2, 'the broken build and the next one');
    });

    test(`${kind} whose process is killed half way: the suite that waited builds it and takes both its copies`, async (t) => {
      const half = firstEnds("process.kill(process.pid, 'SIGKILL');");
      const w = mkShared(t, { 'test/a.test.js': copies('a', async, half), 'test/b.test.js': copies('b', async, half) });
      const { code, output } = await w.run(['--pool=2']);
      assert.strictEqual(code, 1, `exit 1 for the killed suite, got: ${output}`);
      assert.strictEqual(marksOf(output).filter((mark) => mark.startsWith('✓')).length, 2, `the other suite's two cases passed, got: ${output}`);
      assert.strictEqual(listsOf(output).filter((line) => /- run test\/[ab]\.test\.js/.test(line)).length, 1, `one suite was killed, got: ${output}`);
      assert.strictEqual(w.lines('builds.txt').length, 2, 'the killed build and the next one');
    });
  }

  // The mark in the lock's folder names the builder. The killed one's is given this suite's own process id, which
  // runs, and a start this suite does not have, as another program's that got the id next.
  test('a builder killed half way whose process id another program has by now: the suite that waited builds it', { skip: IS_WINDOWS && 'the package reads no process\'s start on Windows' }, async (t) => {
    const half = firstEnds(`{
      const lock = path.dirname(dir);
      const mark = fs.readdirSync(lock).find((name) => name.startsWith(\`maker-\${process.pid}\`));
      const start = mark.slice(\`maker-\${process.pid}\`.length);
      fs.renameSync(path.join(lock, mark), path.join(lock, \`maker-${process.pid}\${start && \`\${start}_other\`}\`));
      process.kill(process.pid, 'SIGKILL');
    }`);
    const w = mkShared(t, { 'test/a.test.js': copies('a', '', half), 'test/b.test.js': copies('b', '', half) });
    const { code, output } = await w.run(['--pool=2']);
    assert.strictEqual(code, 1, `exit 1 for the killed suite, got: ${output}`);
    assert.strictEqual(marksOf(output).filter((mark) => mark.startsWith('✓')).length, 2, `the other suite's two cases passed, got: ${output}`);
    assert.strictEqual(w.lines('builds.txt').length, 2, 'the killed build and the next one');
  });

  // The build goes on until b has given up, so the run need not sit out a's own timeout.
  test('a build that outlasts the suite that waits for it: that suite fails by itself before the runner ends it, naming the seed and the process that builds it', async (t) => {
    const w = mkShared(t, {
      'test/a.test.js': copies('a', '', "note('builder.txt', process.pid); holdUntil(() => noted('given-up.txt').length > 0, 'b never gave up');"),
      'test/b.test.js': SUITE(`
const { seeded, mkTmp } = require(${JSON.stringify(HARNESS)});
const { note, noted, holdUntil } = require('../shared');
test('b waits', () => {
  holdUntil(() => noted('builder.txt').length > 0, 'a never built');
  try {
    seeded(() => {}, { share: 'world' })(mkTmp('copy-'));
  } finally {
    note('given-up.txt', 'b');
  }
});`),
    });
    const { code, output } = await w.run(['--pool=2'], { env: { WORKKIT_SUITE_TIMEOUT: '12000' } });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const [builder] = w.lines('builder.txt');
    assert.match(failuresOf(output), new RegExp(`b waits: .*'world'.*process ${builder}`), `what b waited for, got: ${output}`);
  });

  test('an async build with no share throws, so no case gets a half built copy', async () => {
    let built;
    const copy = seeded(async (dir) => {
      built = sleep(1).then(() => fs.writeFileSync(path.join(dir, 'late'), ''));
      await built;
    });
    assert.throws(() => copy(mkTmp('copy-')), /share/);
    await built;
  });

  test('two suites asking one name in two shapes, and a second name: each shape and each name is built once, and each copy is the one asked for', async (t) => {
    const asks = (name) => SUITE(`
const fs = require('fs');
const path = require('path');
const { mkTmp, seeded } = require(${JSON.stringify(HARNESS)});
const { note } = require('../shared');
const build = (what) => (dir, { size }) => {
  note('builds.txt', \`\${what} \${size}\`);
  fs.writeFileSync(path.join(dir, 'which'), \`\${what} \${size}\`);
};
const copyOf = { app: seeded(build('app'), { share: 'app' }), docs: seeded(build('docs'), { share: 'docs' }) };
test('${name} takes three copies', () => {
  for (const [what, size] of [['app', 1], ['app', 2], ['docs', 1]]) {
    const dir = mkTmp('copy-');
    copyOf[what](dir, { size });
    assert.strictEqual(fs.readFileSync(path.join(dir, 'which'), 'utf8'), \`\${what} \${size}\`);
  }
});`);
    const w = mkShared(t, { 'test/a.test.js': asks('a'), 'test/b.test.js': asks('b') });
    const { code, output } = await w.run(['--pool=2']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(w.lines('builds.txt').sort(), ['app 1', 'app 2', 'docs 1'], 'each built once');
  });
});

describe('sharedProgram: one program for the suites of a run', AT_ONCE, () => {
  // The first of two suites gets its answer only once the other asked too, so the other finds the site started and not ready.
  test('two suites at once and one after them ask for the site: one start, one answer for all three, and after the run the site, the process it started and the run\'s folder are gone', async (t) => {
    const options = '{ ready: readyOnce(bothAsked) }';
    const w = mkShared(t, {
      'test/a.test.js': talks(['a'], { options }),
      'test/b.test.js': talks(['b'], { options }),
      'test/c.serial.test.js': talks(['c'], { options }),
    });
    const { code, output } = await w.run(['--pool=2'], { env: nodeTempEnv(w.tmp) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(w.starts().length, 1, `one start, got: ${w.lines('starts.txt')}`);
    const [answer] = w.answers();
    assert.deepStrictEqual(w.answers(), [answer, answer, answer], 'the one answer');
    assert.strictEqual(answer.pid, w.starts()[0][0], 'ready was handed the site\'s own process id');
    await nothingLeft(t, w);
  });

  // One suite at a time, so b asks once the suite that started the site, and the process that suite started, are gone.
  test('the start Windows takes, through a process that is gone at once: one start for two suites, one after the other, and nothing is left after the run', async (t) => {
    const options = "{}, { platform: 'win32' }";
    const w = mkShared(t, { 'test/a.test.js': talks(['a'], { options }), 'test/b.test.js': talks(['b'], { options }) });
    const { code, output } = await w.run(['--pool=1'], { env: nodeTempEnv(w.tmp) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(w.starts().length, 1, `one start, got: ${w.lines('starts.txt')}`);
    await nothingLeft(t, w);
  });

  test('a site that dies in the middle of the run: the next to ask fails with its end and the end of its log, and the one after that, and the next suite, get one started anew', async (t) => {
    const w = mkShared(t, {
      'test/a.test.js': SUITE(`
const { note, site, greeting } = require('../shared');
test('a finds it gone', async (t) => {
  const first = await site();
  process.kill(first.pid);
  await t.waitFor(() => assert.rejects(site(), /after it was ready[^]*port \\d+/), { timeout: SPAWN_TIMEOUT });
  const next = await site();
  note('answers.txt', JSON.stringify(next));
  assert.notStrictEqual(next.pid, first.pid, 'another start');
  assert.strictEqual(await greeting(next), 'hello', 'what it answers');
});`),
      'test/b.test.js': talks(['b']),
    });
    const { code, output } = await w.run(['--pool=1'], { env: nodeTempEnv(w.tmp) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(w.starts().length, 2, `two starts, got: ${w.lines('starts.txt')}`);
    const [answer] = w.answers();
    assert.deepStrictEqual(w.answers(), [answer, answer], 'both got the second start');
    await nothingLeft(t, w);
  });

  test('a command and an argument no program can be started with: each caller fails at once, long before the timeout', async (t) => {
    const w = mkShared(t, {
      'test/a.test.js': SUITE(`
const { site } = require('../shared');
for (const [title, options] of [['no name', { command: '' }], ['a zero byte', { args: ['a\\0b'] }]]) {
  test(title, () => assert.rejects(site({ timeout: ${2 * SPAWN_TIMEOUT}, ...options }), /did not start/));
}`),
    });
    const { code, output } = await w.run([]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
  });

  for (const signal of ['SIGTERM', 'SIGKILL']) {
    test(`the runner ended by ${signal} while a suite uses the site: the site, the process it started and the run's folder are gone`, async (t) => {
      const w = mkShared(t, { 'test/a.test.js': talks(['a'], { last: `await new Promise(() => { ${STAYS}; });` }) });
      const runner = w.start([], { env: nodeTempEnv(w.tmp) });
      try {
        await t.waitFor(() => assert.strictEqual(w.answers().length, 1, `the suite has the site, got: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(w.starts().flat().filter(alive).length, 2, 'the site and the process it started run');
        runner.child.kill(signal);
        await nothingLeft(t, w);
      } finally {
        await runner.end('SIGKILL');
      }
    });
  }

  // One package at a time, so a's run, whose suite started the site, has ended before b asks for it.
  test('two packages of a root run ask for the site, one after the other: one start, one answer, and it is gone after the run', { skip: skipWithoutNpm() }, async (t) => {
    const pkg = (name) => ({
      [`packages/${name}/package.json`]: { name, private: true, scripts: { test: 'workkit test' } },
      [`packages/${name}/test/${name}.test.js`]: talks([name], { shared: '../../../shared' }),
    });
    const w = mkShared(t, { 'package.json': { name: 'root', private: true, workspaces: ['packages/*'] }, ...pkg('a'), ...pkg('b') });
    const { code, output } = await w.run(['--pool=1'], { bins: [coreBin()] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(w.starts().length, 1, `one start, got: ${w.lines('starts.txt')}`);
    const [answer] = w.answers();
    assert.deepStrictEqual(w.answers(), [answer, answer], 'the one answer');
    await nothingLeft(t, w);
    await t.waitFor(() => assert.strictEqual(fs.existsSync(answer.log), false, 'the site\'s log is gone with the run\'s folder'), { timeout: SPAWN_TIMEOUT });
  });

  test('a run a suite starts has a site of its own under the same name, and the suite\'s own still answers once that run ended', async (t) => {
    const w = mkShared(t, {
      'test/outer.test.js': talks(['outer'], {
        last: `
    const { spawnSync } = require(${JSON.stringify(RUN_JS)});
    const inner = spawnSync(process.execPath, [${JSON.stringify(RUNNER)}], { cwd: require('path').join(__dirname, '..', 'inner'), encoding: 'utf8' });
    assert.strictEqual(inner.status, 0, \`the inner run: \${inner.stdout}\${inner.stderr}\`);
    assert.strictEqual(await greeting(answer), 'hello', 'the outer site after the inner run');`,
      }),
      'inner/package.json': { name: 'inner', private: true },
      'inner/test/inner.test.js': talks(['inner'], { shared: '../../shared' }),
    });
    const { code, output } = await w.run([], { env: nodeTempEnv(w.tmp) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(w.starts().length, 2, `a start per run, got: ${w.lines('starts.txt')}`);
    assert.deepStrictEqual(w.answers().map(({ pid }) => pid), w.starts().map(([site]) => site), 'each suite got the site of its own run');
    await nothingLeft(t, w);
  });

  test('a suite run by node <file>, twice: its two cases share one site, each run starts its own, and at its exit the site and all it left are gone', async (t) => {
    const w = mkShared(t, { 'test/x.test.js': talks(['one', 'two']) });
    for (const count of [1, 2]) {
      const { code, output } = await w.byNode();
      assert.strictEqual(code, 0, `run ${count} exits 0, got: ${output}`);
      assert.strictEqual(w.starts().length, count, `a start per run, got: ${w.lines('starts.txt')}`);
      await nothingLeft(t, w);
    }
    const [[first], [second]] = w.starts();
    assert.deepStrictEqual(w.answers().map(({ pid }) => pid), [first, first, second, second], 'one site for both cases of a run');
  });

  test('a suite run by node <file> whose ready fails: it asks again, gets a site started anew, and nothing is left at its exit', async (t) => {
    const w = mkShared(t, {
      'test/x.test.js': SUITE(`
const { site, greeting } = require('../shared');
test('x asks twice', async () => {
  await assert.rejects(site({ ready: () => { throw new Error('not the site we want'); } }), /not the site we want/);
  assert.strictEqual(await greeting(await site()), 'hello', 'what the site answers');
});`),
    });
    const { code, output } = await w.byNode();
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    await nothingLeft(t, w);
  });

  // Many programs take a second SIGINT as the word to drop what they still save.
  test('a suite run by node <file> with two programs that take a moment to end: each gets one SIGINT', { skip: skipWithoutCaughtSignal() }, async (t) => {
    const w = mkShared(t, {
      'slow.js': `
const { note } = require('./shared');
process.on('SIGINT', () => { note('ints.txt', process.argv[2]); setTimeout(() => process.exit(), 500); });
console.log('up');
${STAYS};
`,
      'test/x.test.js': SUITE(`
const fs = require('fs');
const { sharedProgram } = require(${JSON.stringify(HARNESS)});
const { note } = require('../shared');
for (const name of ['one', 'two']) {
  test(name, async () => {
    const ready = ({ pid, log }) => (fs.readFileSync(log, 'utf8').includes('up') ? pid : undefined);
    const pid = await sharedProgram(name, { command: process.execPath, args: ['slow.js', name], ready });
    note('starts.txt', pid);
  });
}`),
    });
    const { code, output } = await w.byNode();
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    await nothingLeft(t, w);
    assert.deepStrictEqual(w.lines('ints.txt').sort(), ['one', 'two'], 'the signals each got');
  });

  // The suite allows twice the time this case gives the whole run, so a caller left waiting for an ended site fails here.
  test('a site that ends before it is ready: the case that asked fails with the end of its log, and the next suite starts it again', async (t) => {
    const options = `{ args: ['taken.js'], timeout: ${2 * SPAWN_TIMEOUT} }`;
    const w = mkShared(t, {
      'taken.js': `
const { note, noted } = require('./shared');
note('tries.txt', 'try');
if (noted('tries.txt').length > 1) require('./server');
else console.error('every port is taken');
`,
      'test/a.test.js': talks(['a'], { options }),
      'test/b.test.js': talks(['b'], { options }),
    });
    const { code, output } = await w.run(['--pool=1'], { env: nodeTempEnv(w.tmp) });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✗ a talks to the site', '✓ b talks to the site'], `a failed and b did not, got: ${output}`);
    assert.match(failuresOf(output), /every port is taken/, `the end of its log, got: ${output}`);
    assert.strictEqual(w.lines('tries.txt').length, 2, 'started once for each suite');
    await nothingLeft(t, w);
  });

  // The suite allows twice the time this case gives the whole run, so a rejection taken for no answer yet fails here.
  test('an async ready: one that rejects fails the case that asked with its reason and the end of the log, and the next suite, whose ready fetches the site first, gets what that answered', async (t) => {
    const w = mkShared(t, {
      'test/a.test.js': talks(['a'], {
        options: `{ timeout: ${2 * SPAWN_TIMEOUT}, ready: async (program) => { if (readyOnce(() => true)(program)) throw new Error('not the site we want'); } }`,
      }),
      'test/b.test.js': talks(['b'], {
        options: `{ ready: async (program) => {
      const answer = readyOnce(() => true)(program);
      return answer && { ...answer, said: await greeting(answer) };
    } }`,
      }),
    });
    const { code, output } = await w.run(['--pool=1'], { env: nodeTempEnv(w.tmp) });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✗ a talks to the site', '✓ b talks to the site'], `a failed and b did not, got: ${output}`);
    assert.match(failuresOf(output), /not the site we want/, `why ready rejected, got: ${output}`);
    assert.match(failuresOf(output), /port \d+/, `the end of its log, got: ${output}`);
    assert.deepStrictEqual(w.answers().map(({ said }) => said), ['hello'], 'what the awaited ready answered');
    assert.strictEqual(w.starts().length, 2, 'started once for each suite');
    await nothingLeft(t, w);
  });

  // A loaded computer can end a short wait before the site printed a line, so a asks again with a longer one until its failure holds the log.
  test('a site that is not ready within the timeout it is given: the case that asked fails with the end of its log, and the next suite starts it again and gets its answer, 0', async (t) => {
    const w = mkShared(t, {
      'test/a.test.js': SUITE(`
const { site } = require('../shared');
test('a asks for the site', async () => {
  let error;
  for (const timeout of [500, 5000, 20000]) {
    error = await site({ timeout, ready: () => undefined }).then(() => assert.fail('never ready, and answered'), (err) => err);
    if (/port \\d+/.test(error.message)) break;
  }
  throw error;
});`),
      'test/b.test.js': SUITE(`
const { portIn, site } = require('../shared');
test('b asks for the site', async () => {
  assert.strictEqual(await site({ ready: ({ log }) => (portIn(log) ? 0 : undefined) }), 0, 'what ready answered');
});`),
    });
    const { code, output } = await w.run(['--pool=1'], { env: nodeTempEnv(w.tmp) });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✗ a asks for the site', '✓ b asks for the site'], `a failed and b did not, got: ${output}`);
    assert.match(failuresOf(output), /port \d+/, `the end of its log, got: ${output}`);
    assert.ok(w.starts().length > 1, `started again for b, got: ${w.lines('starts.txt')}`);
    await nothingLeft(t, w);
  });
});
