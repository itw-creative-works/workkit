// Tests for `--filter=<text>` on the kit's runner (packages/core/test/run.js): it
// runs only the cases whose full name (the describe path and the case's own name)
// holds the text as typed, in the suites the run would run anyway.

const fs = require('fs');
const path = require('path');
const { stripVTControlCharacters } = require('util');
const {
  describe, test, expect, mkTmp, pidIn, alive, endTree,
} = require('./lib/harness');
const {
  linesOf, listsOf, marksOf, totalsOf,
} = require('./lib/run-lists');
const { HARNESS, SUITE, mkWorld } = require('./lib/runner-world');

// alpha and beta under describe('outer'), gamma outside it.
const OUTER = SUITE(`
describe('outer', () => {
  test('alpha', () => {});
  test('beta', () => {});
});
test('gamma', () => {});
`);

// The world holding `files`, run with `args`.
const runWith = (files, args, opts) => {
  const w = mkWorld();
  w.write(files);
  return w.run(args, opts);
};

describe('run.js: --filter matches a case\'s full name', () => {
  test('--filter=alpha runs only alpha, under [outer], and the totals read 1 passed', () => {
    const { code, output } = runWith({ 'test/x.test.js': OUTER }, ['--filter=alpha']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `alpha alone, got: ${output}`).toEqual(['✓ alpha']);
    const lines = linesOf(output);
    expect(lines.indexOf('[outer]') >= 0 && lines.indexOf('[outer]') < lines.findIndex((line) => line.trim() === '✓ alpha'), `alpha under [outer], got: ${output}`).toBe(true);
    expect(totalsOf(output).startsWith('1 passed, 0 failed'), `1 passed, got: ${output}`).toBe(true);
  });

  test('--filter=outer runs alpha and beta, never gamma', () => {
    const { code, output } = runWith({ 'test/x.test.js': OUTER }, ['--filter=outer']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `the describe's two, got: ${output}`).toEqual(['✓ alpha', '✓ beta']);
  });

  test('--filter="outer alpha" runs alpha alone', () => {
    const { code, output } = runWith({ 'test/x.test.js': OUTER }, ['--filter=outer alpha']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `alpha alone, got: ${output}`).toEqual(['✓ alpha']);
  });

  test('--filter=Alpha matches nothing, since case counts: exit 1 with No case matches Alpha', () => {
    const { code, output } = runWith({ 'test/x.test.js': OUTER }, ['--filter=Alpha']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.trim() === 'No case matches Alpha'), `the no-match line, got: ${output}`).toBe(true);
  });

  test('--filter=a.b runs the case a.b and not axb: no character is a pattern', () => {
    const { code, output } = runWith({
      'test/x.test.js': SUITE("test('a.b', () => {});\ntest('axb', () => {});"),
    }, ['--filter=a.b']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `a.b alone, got: ${output}`).toEqual(['✓ a.b']);
  });

  test('--filter=root over alpha and beta matches nothing: Node\'s file-level <root> never counts as a name', () => {
    const { code, output } = runWith({
      'test/x.test.js': SUITE("test('alpha', () => {});\ntest('beta', () => {});"),
    }, ['--filter=root']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.trim() === 'No case matches root'), `the no-match line, got: ${output}`).toBe(true);
    expect(marksOf(output), `no case ran, got: ${output}`).toEqual([]);
  });

  test('--filter=root runs a case whose own name holds root, and only it', () => {
    const { code, output } = runWith({
      'test/x.test.js': SUITE("test('the root cause', () => {});\ntest('alpha', () => {});"),
    }, ['--filter=root']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `the root cause alone, got: ${output}`).toEqual(['✓ the root cause']);
  });
});

describe('run.js: what a filtered run prints and exits', () => {
  test('two suites and a filter matching in one: the other prints no heading and is no failure, exit 0', () => {
    const { code, output } = runWith({
      'test/x.test.js': OUTER,
      'test/y.test.js': SUITE("test('delta', () => {});"),
    }, ['--filter=alpha']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(linesOf(output).includes('▶ test/y.test.js'), `no heading for y, got: ${output}`).toBe(false);
    expect(totalsOf(output).startsWith('1 passed, 0 failed'), `no failure counted, got: ${output}`).toBe(true);
  });

  test('a filter matching no case in the run: exit 1 with No case matches <text>', () => {
    const { code, output } = runWith({ 'test/x.test.js': OUTER }, ['--filter=zeta']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.trim() === 'No case matches zeta'), `the no-match line, got: ${output}`).toBe(true);
  });

  test('--filter= and --filter given twice: exit 1 with their line, and no suite runs', () => {
    for (const [args, line] of [
      [['--filter='], '--filter needs a text'],
      [['--filter=a', '--filter=b'], '--filter is given once'],
    ]) {
      const { code, output } = runWith({ 'test/x.test.js': OUTER }, args);
      expect(code, `${args.join(' ')}: exit 1, got: ${output}`).toBe(1);
      expect(linesOf(output).some((l) => l.trim().endsWith(line)), `${args.join(' ')}: "${line}", got: ${output}`).toBe(true);
      expect(output.includes('▶'), `${args.join(' ')}: no suite ran, got: ${output}`).toBe(false);
    }
  });

  test('a bare --filter reads as the empty text: exit 1 with --filter needs a text, and no suite runs', () => {
    const { code, output } = runWith({ 'test/x.test.js': OUTER }, ['--filter']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((l) => l.trim().endsWith('--filter needs a text')), `the line, got: ${output}`).toBe(true);
    expect(output.includes('▶'), `no suite ran, got: ${output}`).toBe(false);
  });

  test('test/x.test.js --filter=alpha runs only the matching cases of x.test.js', () => {
    const { code, output } = runWith({
      'test/x.test.js': OUTER,
      'test/y.test.js': SUITE("test('alpha in y', () => {});"),
    }, ['test/x.test.js', '--filter=alpha']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `x's alpha alone, got: ${output}`).toEqual(['✓ alpha']);
  });

  test('a matched case that fails: exit 1, its mark and its failure print as in any run', () => {
    const { code, output } = runWith({
      'test/x.test.js': SUITE(`
describe('outer', () => {
  test('alpha', () => { throw new Error('alpha breaks'); });
  test('beta', () => {});
});
`),
    }, ['--filter=alpha']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(marksOf(output), `alpha's failure mark, got: ${output}`).toEqual(['✗ alpha']);
    expect(listsOf(output).some((line) => line.includes('test/x.test.js › outer › alpha: alpha breaks')), `the failure list names it, got: ${output}`).toBe(true);
  });

  test('a filtered run prints filter: <text> before the first suite heading', () => {
    const { output } = runWith({ 'test/x.test.js': OUTER }, ['--filter=alpha']);
    const lines = linesOf(output);
    const at = lines.findIndex((line) => line.trim() === 'filter: alpha');
    expect(at >= 0 && at < lines.findIndex((line) => line.startsWith('▶ ')), `the filter line first, got: ${output}`).toBe(true);
  });

  test('a filtered run under WORKKIT_TEST_SUMMARY adds the counts of the cases that ran', () => {
    const file = path.join(mkTmp('runner-filter-summary-'), 'summary');
    const { output } = runWith({
      'test/x.test.js': SUITE(`
describe('outer', () => {
  test('alpha', () => {});
  test('beta', () => { throw new Error('beta breaks'); });
});
test('gamma', () => {});
`),
    }, ['--filter=outer'], { env: { WORKKIT_TEST_SUMMARY: file } });
    const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : null;
    expect(lines, `alpha's pass and beta's failure alone, got: ${stripVTControlCharacters(output)}`).toEqual(['{"passed":1,"failed":1}']);
  });

  test('--other is read as a path: No suite matches --other, exit 1', () => {
    const { code, output } = runWith({ 'test/x.test.js': OUTER }, ['--other']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.endsWith('No suite matches --other')), `the line, got: ${output}`).toBe(true);
  });
});

// A suite on the door whose hooks write `mark(line)`, one line each, to the marker at the scratch root.
const MARKER = 'marker';
const HOOKED = (inner) => SUITE(`
const { before, after } = require(${JSON.stringify(HARNESS)});
const MARK = require('path').join(__dirname, '..', ${JSON.stringify(MARKER)});
const mark = (line) => require('fs').appendFileSync(MARK, line + '\\n');
${inner}`);

// HOOKED with `opened(wait, line)`, a timer then a server on a free port then the line,
// and `closed`, which closes every server opened and marks after.
const SERVED = (inner) => HOOKED(`
const http = require('http');
const servers = [];
const opened = async (wait, line) => {
  await new Promise((resolve) => setTimeout(resolve, wait));
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  mark(line);
};
const closed = async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  mark('after');
};
${inner}`);

// The Contract's s.test.js, its two hooks on the words `on` prefixes (`test.` for test.before).
const SERVER = (on = '') => SERVED(`
${on}before(() => opened(100, 'before'));
${on}after(closed);
test('alpha', () => {});
`);

// The bound every run here must end within, so no case sits to the suite deadline.
const LIMIT = 20 * 1000;

// A suite whose before, under hook options `options`, starts a silent child through the door's
// start and waits for output that never comes; its after ends the child and marks. Run with
// --filter=zzz; a child the run left alive, cut at the limit or not, is ended at case `t`'s end.
const runSilent = async (t, options) => {
  const w = mkWorld();
  const pidFile = path.join(w.root, 'pid');
  t.after(() => {
    const pid = pidIn(pidFile);
    if (pid > 0 && alive(pid)) endTree(pid, 'SIGKILL');
  });
  return runLimited({
    'test/s.test.js': HOOKED(`
const { start } = require(${JSON.stringify(HARNESS)});
let silent;
before(async () => {
  silent = start(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(silent.pid));
  await new Promise((resolve) => silent.child.stdout.once('data', resolve));
}, ${options});
after(async () => {
  if (silent) await silent.end('SIGKILL');
  mark('after');
});
test('alpha', () => {});
`),
  }, ['--filter=zzz'], w);
};

// The marker's lines in world `w`, none when no hook wrote it.
const marksIn = (w) => (w.read(MARKER) ?? '').split('\n').filter(Boolean);

// The world `w` holding `files`, run with `args` under LIMIT: its exit, its output and the
// marker's lines. A run still going at the limit is ended, and fails the case naming it.
const runLimited = async (files, args, w = mkWorld()) => {
  w.write(files);
  const runner = w.start(args, { deadline: LIMIT });
  const { status, timedOut } = await runner.done;
  const output = runner.output();
  expect(timedOut, `the run passed its ${LIMIT / 1000} second limit and was ended; got: ${output}`).toBe(false);
  return { code: status, output, marker: marksIn(w) };
};

describe('run.js: the door\'s after waits for every started before, so a suite with no case left runs its top-level hooks in order and ends', () => {
  test('--filter=zzz over the server suite: exit 1 with No case matches zzz within the limit, and the marker reads before then after', async () => {
    const { code, output, marker } = await runLimited({ 'test/s.test.js': SERVER() }, ['--filter=zzz']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.trim() === 'No case matches zzz'), `the no-match line, got: ${output}`).toBe(true);
    expect(marker, `both hooks in order, got: ${output}`).toEqual(['before', 'after']);
  });

  test('--filter=alpha over the server suite: alpha passes, exit 0, and the marker reads before then after', async () => {
    const { code, output, marker } = await runLimited({ 'test/s.test.js': SERVER() }, ['--filter=alpha']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `alpha passes, got: ${output}`).toEqual(['✓ alpha']);
    expect(marker, `both hooks in order, got: ${output}`).toEqual(['before', 'after']);
  });

  test('a bare run of the server suite: alpha passes, and the marker reads before then after', async () => {
    const { output, marker } = await runLimited({ 'test/s.test.js': SERVER() }, []);
    expect(marksOf(output), `alpha passes, got: ${output}`).toEqual(['✓ alpha']);
    expect(marker, `both hooks in order, got: ${output}`).toEqual(['before', 'after']);
  });

  test('--filter=beta over the server suite and a hookless one: exit 0 within the limit, beta alone, and the marker reads before then after', async () => {
    const { code, output, marker } = await runLimited({
      'test/s.test.js': SERVER(),
      'test/t.test.js': SUITE("test('beta', () => {});"),
    }, ['--filter=beta']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(marksOf(output), `beta alone, got: ${output}`).toEqual(['✓ beta']);
    expect(output.includes('alpha'), `no case of s.test.js named, got: ${output}`).toBe(false);
    expect(marker, `both hooks in order, got: ${output}`).toEqual(['before', 'after']);
  });

  test('--filter=zzz over the server suite on test.before and test.after: it ends within the limit, and the marker reads before then after', async () => {
    const { output, marker } = await runLimited({ 'test/s.test.js': SERVER('test.') }, ['--filter=zzz']);
    expect(marker, `both hooks in order, got: ${output}`).toEqual(['before', 'after']);
  });

  // Node starts both befores at once, so the first registered, waiting longer, marks last.
  test('--filter=zzz over two top-level server befores, the first registered waiting longer, and one after: it ends within the limit, and the marker reads two, one, after', async () => {
    const { output, marker } = await runLimited({
      'test/s.test.js': SERVED(`
before(() => opened(300, 'one'));
before(() => opened(100, 'two'));
after(closed);
test('alpha', () => {});
`),
    }, ['--filter=zzz']);
    expect(marker, `every before, then the after, got: ${output}`).toEqual(['two', 'one', 'after']);
  });

  test('--filter=zzz over a before in Node\'s callback form, done called after a timer: the marker reads before then after', async () => {
    const { output, marker } = await runLimited({
      'test/s.test.js': HOOKED(`
before((ctx, done) => {
  setTimeout(() => { mark('before'); done(); }, 100);
});
after(() => mark('after'));
test('alpha', () => {});
`),
    }, ['--filter=zzz']);
    expect(marker, `both hooks in order, got: ${output}`).toEqual(['before', 'after']);
  });

  test('--filter=zzz over a before that rejects after a timer: it ends within the limit, and the marker reads after', async () => {
    const { output, marker } = await runLimited({
      'test/s.test.js': HOOKED(`
before(async () => {
  await new Promise((resolve) => setTimeout(resolve, 100));
  throw new Error('before breaks');
});
after(() => mark('after'));
test('alpha', () => {});
`),
    }, ['--filter=zzz']);
    expect(marker, `the after ran, got: ${output}`).toEqual(['after']);
  });

  test('--filter=zzz over a server opened at load and closed in a top-level after, no before: exit 1 with No case matches zzz within the limit', async () => {
    const { code, output } = await runLimited({
      'test/s.test.js': HOOKED(`
const server = require('http').createServer().listen(0, '127.0.0.1');
after(() => new Promise((resolve) => server.close(resolve)));
test('alpha', () => {});
`),
    }, ['--filter=zzz']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.trim() === 'No case matches zzz'), `the no-match line, got: ${output}`).toBe(true);
  });

  test('a top-level before has run by the next line, so a value it sets is read at load: alpha passes bare and under --filter=alpha', async () => {
    const files = {
      'test/s.test.js': HOOKED(`
let root;
before(() => { root = 'x'; });
const seen = root;
test('alpha', () => { expect(seen).toBe('x'); });
`),
    };
    for (const args of [[], ['--filter=alpha']]) {
      const { code, output } = await runLimited(files, args);
      expect(code, `${args.join(' ') || 'bare'}: exit 0, got: ${output}`).toBe(0);
      expect(marksOf(output), `${args.join(' ') || 'bare'}: alpha passes, got: ${output}`).toEqual(['✓ alpha']);
    }
  });

  test('a bare run over a top-level after that throws: exit 1 with Node\'s suite-level failure line, and no line names hook-order.js', async () => {
    const { code, output } = await runLimited({
      'test/s.test.js': HOOKED(`
after(() => { throw new Error('plain after throws'); });
test('alpha', () => {});
`),
    }, []);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(listsOf(output).some((line) => line.trim() === '- run test/s.test.js: plain after throws'), `the suite-level failure, got: ${output}`).toBe(true);
    expect(output.includes('hook-order.js'), `no line names hook-order.js, got: ${output}`).toBe(false);
  });

  test('--filter=zzz over a before with { timeout: 300 } waiting on a silent child: it ends within the limit, and the after marks', async (t) => {
    const { output, marker } = await runSilent(t, '{ timeout: 300 }');
    expect(marker, `the after ran, got: ${output}`).toEqual(['after']);
  });

  test('--filter=zzz over a before with { signal } aborted after 300 ms, waiting on a silent child: it ends within the limit, and the after marks', async (t) => {
    const { output, marker } = await runSilent(t, '{ signal: AbortSignal.timeout(300) }');
    expect(marker, `the after ran, got: ${output}`).toEqual(['after']);
  });
});
