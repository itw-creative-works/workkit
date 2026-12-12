// Tests for the host session (workkit-core's `appCases`): a suite lists its in-app
// cases, its drive starts a plain Node child printing event lines, and the kit's
// runner shows each in-app case as one case, plus the session's own `app session`.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, appCases,
} = require('./lib/harness');
const {
  linesOf, marksOf, totalsOf, failuresOf,
} = require('./lib/run-lists');
const { HARNESS, SUITE, mkWorld } = require('./lib/runner-world');

// An event line as any program prints one.
const wire = (event) => `__WORKKIT_TEST__${JSON.stringify(event)}`;
const passed = (id, name) => wire({
  id, name, status: 'passed', durationMs: 1,
});
const A = passed('a', 'alpha');
const B = passed('b', 'beta');
// The passed line for a (alpha) carrying `value`.
const valued = (value) => wire({
  id: 'a', name: 'alpha', status: 'passed', durationMs: 1, value,
});

// What appCases throws for an entry of the wrong shape.
const LIST_SHAPE = /appCases\(\) takes a list of \{ id, name, check\? \}: id and name each a string, check a function$/;

// The case list every host suite hands appCases, as the suite's text spells it.
const CASES = "[{ id: 'a', name: 'alpha' }, { id: 'b', name: 'beta' }]";

// The host suite: cases a (alpha) and b (beta), its drive starting app.js and
// handing each stdout line on; `after` runs once the child is done, and `place`
// sets the appCases call in the suite (the top level when not given).
const HOST = (after = '', place = (call) => call) => SUITE(`
const readline = require('readline');
const path = require('path');
const { appCases, start } = require(${JSON.stringify(HARNESS)});
const drive = async (onLine) => {
  const app = start(process.execPath, [path.join(__dirname, '..', 'app.js')]);
  readline.createInterface({ input: app.child.stdout }).on('line', onLine);
  await app.done;
  ${after}
};
${place(`appCases(${CASES}, drive);`)}
`);

// The kit's runner over the host suite `suite`, with `files` written beside it.
const runHost = (suite, files = {}) => {
  const w = mkWorld();
  w.write({ 'test/x.test.js': suite, ...files });
  return w.run([path.join('test', 'x.test.js')]);
};

// A suite with a plain case beside a host whose drive adds one line to the file
// `drove` at the root each time it is called, then reports a and b.
const MIXED_HOST = SUITE(`
const fs = require('fs');
const path = require('path');
const { appCases } = require(${JSON.stringify(HARNESS)});
test('plain', () => {});
appCases(${CASES}, async (onLine) => {
  fs.appendFileSync(path.join(__dirname, '..', 'drove'), 'drove\\n');
  onLine(${JSON.stringify(A)});
  onLine(${JSON.stringify(B)});
});
`);

// The kit's runner over MIXED_HOST under `--filter=<filter>`, with what `drove` holds after.
const runFiltered = (filter) => {
  const w = mkWorld();
  w.write({ 'test/x.test.js': MIXED_HOST });
  return { ...w.run([`--filter=${filter}`]), drove: w.read('drove') };
};

// The kit's runner over a host of the one case a (alpha), its entry ending in `entry`
// (`, check: ...`, or '' for none), whose drive hands on `lines` in order.
const runOne = (entry, lines) => runHost(SUITE(`
const { appCases } = require(${JSON.stringify(HARNESS)});
appCases([{ id: 'a', name: 'alpha'${entry} }], async (onLine) => {
  for (const line of ${JSON.stringify(lines)}) onLine(line);
});
`));

// The kit's runner over HOST, its child printing `lines` in order.
const runApp = (lines, after, place) => runHost(HOST(after, place), {
  'app.js': `for (const line of ${JSON.stringify(lines)}) console.log(line);\n`,
});

// A host whose child prints the line for a, then waits on its stdin, which the
// drive closes only once the case alpha has settled; the child then prints b's.
const WAITING_HOST = SUITE(`
const readline = require('readline');
const path = require('path');
const { appCases, afterEach, start } = require(${JSON.stringify(HARNESS)});
const alphaSettled = Promise.withResolvers();
afterEach((t) => { if (t.name === 'alpha') alphaSettled.resolve(); });
const drive = async (onLine) => {
  const app = start(process.execPath, [path.join(__dirname, '..', 'app.js')], { stdin: 'open' });
  readline.createInterface({ input: app.child.stdout }).on('line', onLine);
  await alphaSettled.promise;
  app.child.stdin.end();
  await app.done;
};
appCases(${CASES}, drive);
`);
const WAITING_APP = `console.log(${JSON.stringify(A)});
process.stdin.on('end', () => console.log(${JSON.stringify(B)}));
process.stdin.resume();
`;

// A host with a 300 ms limit whose drive reports a, then holds until the case
// beta has settled, so it outlasts that limit and ends right after it.
const LIMITED_HOST = SUITE(`
const { appCases, afterEach } = require(${JSON.stringify(HARNESS)});
const betaSettled = Promise.withResolvers();
afterEach((t) => { if (t.name === 'beta') betaSettled.resolve(); });
appCases(${CASES}, async (onLine) => {
  onLine(${JSON.stringify(A)});
  await betaSettled.promise;
}, { timeout: 300 });
`);

describe('appCases: each in-app case is one case of the run', () => {
  test('a passed line for a and b: a case by each name, both passed, and app session passes', () => {
    const { code, output } = runApp(['booting', A, B]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✓ beta', '✓ app session'], `got: ${output}`);
    assert.strictEqual(totalsOf(output).startsWith('3 passed, 0 failed'), true, `got: ${output}`);
  });

  test('a failed line for b with a message: b fails, and the failure list names b with it', () => {
    const failed = wire({
      id: 'b', name: 'beta', status: 'failed', durationMs: 3, error: { message: 'the widget broke', stack: 'Error: the widget broke\n    at page.js:4:2' },
    });
    const { code, output } = runApp([A, failed]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(marksOf(output).includes('✗ beta'), `got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › beta: the widget broke'), `got: ${output}`);
  });

  test('a skipped line for b with a reason: b is skipped, and the skip list names it with the reason', () => {
    const skipped = wire({
      id: 'b', name: 'beta', status: 'skipped', durationMs: 0, reason: 'no board here',
    });
    const { code, output } = runApp([A, skipped]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(marksOf(output).includes('⊘ beta: no board here'), `got: ${output}`);
    assert.strictEqual(linesOf(output).some((line) => line.includes('test/x.test.js › beta: no board here')), true, `the skip list, got: ${output}`);
  });

  test('the child ends with no line for b: b fails with no event reported for b', () => {
    const { code, output } = runApp([A]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(marksOf(output).includes('✗ beta'), `got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › beta: no event reported for b'), `got: ${output}`);
  });

  test('ordinary lines among the event lines change nothing', () => {
    const { code, output } = runApp(['starting the app', A, '', '{"id":"b","name":"beta","status":"failed","durationMs":1}', B, 'done']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✓ beta', '✓ app session'], `got: ${output}`);
  });

  test('a passed line for b before the one for a: both pass, in the list\'s order', () => {
    const { code, output } = runApp([B, A]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✓ beta', '✓ app session'], `got: ${output}`);
  });
});

describe('appCases: the app session case names each fault', () => {
  test('two lines for a: app session fails naming a reported twice', () => {
    const { code, output } = runApp([A, A, B]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(marksOf(output).includes('✗ app session'), `got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › app session'), `got: ${output}`);
    assert.ok(failuresOf(output).includes('a reported twice'), `got: ${output}`);
  });

  test('a line for an id the list does not hold: app session fails naming event for an unknown id', () => {
    const { code, output } = runApp([A, passed('z', 'zeta'), B]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(marksOf(output).includes('✗ app session'), `got: ${output}`);
    assert.ok(failuresOf(output).includes('event for an unknown id z'), `got: ${output}`);
  });

  test('a prefixed line that is no valid event: app session fails naming it, and the other cases still settle', () => {
    const { code, output } = runApp([A, '__WORKKIT_TEST__{"id":"b",', B]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✓ beta', '✗ app session'], `got: ${output}`);
    assert.ok(failuresOf(output).includes('not a valid event line: __WORKKIT_TEST__{"id":"b",'), `got: ${output}`);
  });
});

describe('appCases: a drive that rejects', () => {
  test('drive rejects before b reported: b fails with that error, and a keeps its pass', () => {
    const { code, output } = runApp([A], "throw new Error('the app crashed');");
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(marksOf(output).includes('✓ alpha'), `got: ${output}`);
    assert.ok(marksOf(output).includes('✗ beta'), `got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › beta: the app crashed'), `got: ${output}`);
  });

  test('drive rejects after every case reported: each case keeps its result, and app session fails with that error', () => {
    const { code, output } = runApp([A, B], "throw new Error('the app crashed');");
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✓ beta', '✗ app session'], `got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › app session: the app crashed'), `got: ${output}`);
  });
});

describe('appCases: when and where a case settles', () => {
  test('the child prints the line for a and then waits: a settles while drive is still running', () => {
    const { code, output } = runHost(WAITING_HOST, { 'app.js': WAITING_APP });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✓ beta', '✓ app session'], `got: ${output}`);
  });

  test('options.timeout and a drive that outlasts it with no line for b: b fails by that limit, not the default one', () => {
    const { code, output } = runHost(LIMITED_HOST);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✗ beta', '✓ app session'], `got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › beta: test timed out after 300ms'), `got: ${output}`);
  });

  test('appCases inside a describe: its cases and app session sit under that describe\'s name', () => {
    const failed = wire({
      id: 'b', name: 'beta', status: 'failed', durationMs: 3, error: { message: 'the widget broke' },
    });
    const { code, output } = runApp([A, A, failed], '', (call) => `describe('popup', () => { ${call} });`);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › popup › beta: the widget broke'), `got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › popup › app session: a reported twice'), `got: ${output}`);
  });
});

describe('appCases: drive starts with the first case a run selects', () => {
  test('a filter selecting only the plain case, or no case at all: drive is never called', () => {
    const plain = runFiltered('plain');
    assert.strictEqual(plain.code, 0, `exit 0, got: ${plain.output}`);
    assert.deepStrictEqual(marksOf(plain.output), ['✓ plain'], `got: ${plain.output}`);
    assert.strictEqual(plain.drove, null, `drive was called, got: ${plain.output}`);
    const none = runFiltered('nothing-matches');
    assert.ok(none.output.includes('No case matches nothing-matches'), `got: ${none.output}`);
    assert.strictEqual(none.drove, null, `drive was called, got: ${none.output}`);
  });

  test('a filter selecting one case of the host: drive is called once, and that case settles by its line', () => {
    const { code, output, drove } = runFiltered('beta');
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ beta'], `got: ${output}`);
    assert.strictEqual(drove, 'drove\n', `got: ${output}`);
  });
});

describe('appCases: a case\'s value, checked in Node', () => {
  test('a check deep-equal to { n: 2 } and a passed line for a carrying { n: 2 }: a passes', () => {
    const { code, output } = runOne(', check: (v) => assert.deepStrictEqual(v, { n: 2 })', [valued({ n: 2 })]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha', '✓ app session'], `got: ${output}`);
  });

  test('the same check and a passed line carrying { n: 3 }: a fails, and its failure holds Node\'s diff of n', () => {
    const { code, output } = runOne(', check: (v) => assert.deepStrictEqual(v, { n: 2 })', [valued({ n: 3 })]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(marksOf(output).includes('✗ alpha'), `got: ${output}`);
    assert.match(output, /^ *\+ +n: 3$/m, `the diff's actual n, got: ${output}`);
    assert.match(output, /^ *- +n: 2$/m, `the diff's expected n, got: ${output}`);
  });

  test('a check returning a promise rejected with late: a fails with late', () => {
    const { code, output } = runOne(", check: () => Promise.reject(new Error('late'))", [valued({ n: 2 })]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › alpha: late'), `got: ${output}`);
  });

  test('a check and a passed line with no value: a fails with no value reported for a', () => {
    const { code, output } = runOne(', check: () => {}', [passed('a', 'alpha')]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › alpha: no value reported for a'), `got: ${output}`);
  });

  test('no check and a passed line carrying a value: a fails, the value checked by nobody', () => {
    const { code, output } = runOne('', [valued({ n: 2 })]);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(failuresOf(output).includes('test/x.test.js › alpha: a reported a value, and its case has no check'), `got: ${output}`);
  });

  test('a check and a failed line, or a skipped one: a fails with the line\'s message, or skips with its reason, and the check never runs', () => {
    const entry = ", check: () => { throw new Error('the check ran'); }";
    const failed = runOne(entry, [wire({
      id: 'a', name: 'alpha', status: 'failed', durationMs: 3, error: { message: 'the widget broke' },
    })]);
    assert.strictEqual(failed.code, 1, `exit 1, got: ${failed.output}`);
    assert.ok(failuresOf(failed.output).includes('test/x.test.js › alpha: the widget broke'), `got: ${failed.output}`);
    const skipped = runOne(entry, [wire({
      id: 'a', name: 'alpha', status: 'skipped', durationMs: 0, reason: 'no board here',
    })]);
    assert.strictEqual(skipped.code, 0, `exit 0, got: ${skipped.output}`);
    assert.ok(marksOf(skipped.output).includes('⊘ alpha: no board here'), `got: ${skipped.output}`);
    assert.ok(!`${failed.output}${skipped.output}`.includes('the check ran'), `the check never ran, got: ${failed.output}${skipped.output}`);
  });
});

describe('appCases: a case list it cannot run throws at the call', () => {
  test('an id listed twice, or an entry with no string id and name, throws naming the fault', () => {
    const drive = async () => {};
    assert.throws(() => appCases([{ id: 'a', name: 'alpha' }, { id: 'a', name: 'again' }], drive), /appCases\(\) lists the id a twice/);
    for (const cases of [[{ id: 'a' }], [{ name: 'alpha' }], [{ id: 1, name: 'alpha' }]]) {
      assert.throws(() => appCases(cases, drive), LIST_SHAPE, `for: ${JSON.stringify(cases)}`);
    }
  });

  test('an entry whose check is not a function throws naming the list\'s shape', () => {
    assert.throws(() => appCases([{ id: 'a', name: 'alpha', check: 'deep-equal' }], async () => {}), LIST_SHAPE);
  });

  test('a deadline option throws naming the one option appCases takes', () => {
    assert.throws(() => appCases([{ id: 'a', name: 'alpha' }], async () => {}, { deadline: 5000 }), { message: 'appCases() takes timeout, not deadline' });
  });
});
