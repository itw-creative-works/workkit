// Tests for `toolCase(name, command, args, options)` from the door: one case that
// runs any tool's own run, each a real `workkit test` in a scratch repo. It passes
// on the tool's exit 0, fails with how the tool ended and its output, ends the
// tool's whole tree before the suite's timeout, and skips without starting it.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, run, alive, SPAWN_TIMEOUT,
} = require('./lib/harness');
const { RUN_JS, which, nodeHomeEnv } = require('./lib/platform');
const { aloneEnv } = require('./lib/alone-env');
const {
  linesOf, messageOf, marksOf, totalsOf,
} = require('./lib/run-lists');
const { HARNESS, SUITE, mkWorld } = require('./lib/runner-world');
const { STAYS } = require('./lib/supervise');

// A host suite on the door whose last line is `call`.
const hostSuite = (call) => SUITE(`const { toolCase, modCase, suiteTimeout } = require(${JSON.stringify(HARNESS)});\n${call}`);

// A scratch repo holding the tool `tool.js` and the host suite test/tool.test.js:
// `build(root, script)`, `script` the tool's quoted path, answers `{ tool, call }`.
const toolWorld = (build) => {
  const w = mkWorld();
  const { tool, call } = build(w.root, JSON.stringify(path.join(w.root, 'tool.js')));
  w.write({ 'tool.js': tool, 'test/tool.test.js': hostSuite(call) });
  return w;
};

// A tool that leaves a mark at `file` the moment it starts.
const marking = (file) => `require('fs').writeFileSync(${JSON.stringify(file)}, '');\n`;

describe('toolCase: the tool\'s end decides the case', () => {
  test('a tool that prints hello and exits 0: the run reports one passed case named t', () => {
    const w = toolWorld((root, script) => ({
      tool: "process.stdout.write('hello\\n');\n",
      call: `toolCase('t', process.execPath, [${script}]);`,
    }));
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ t'], `the one case, got: ${output}`);
    assert.match(totalsOf(output), /^1 passed, 0 failed/, `one case counted, got: ${output}`);
  });

  test('a tool that prints boom and exits 3: the case fails, its failure holding exited with code 3 and boom', () => {
    const w = toolWorld((root, script) => ({
      tool: "process.stdout.write('boom\\n');\nprocess.exitCode = 3;\n",
      call: `toolCase('boom tool', process.execPath, [${script}]);`,
    }));
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✗ boom tool'], `the one case failed, got: ${output}`);
    const message = messageOf(output, 'boom tool');
    assert.ok(message.includes('exited with code 3'), `how the tool ended, got: ${output}`);
    assert.ok(message.includes('boom'), `the tool's output, got: ${output}`);
  });

  // The tool is ended at 6000 ms, half the file's own 12000, never at half the run-wide 4000.
  test('under WORKKIT_SUITE_TIMEOUT=4000 a host suite calling suiteTimeout(12_000): a tool that exits 0 after 3000 ms passes', () => {
    const w = toolWorld((root, script) => ({
      tool: 'setTimeout(() => process.exit(0), 3000);\n',
      call: `suiteTimeout(12_000);\ntoolCase('slow tool', process.execPath, [${script}]);`,
    }));
    const { code, output } = w.run(['test/tool.test.js'], { env: { WORKKIT_SUITE_TIMEOUT: '4000' } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ slow tool'], `the case passed, got: ${output}`);
  });

  // The tool prints both pids, and keeps them in a file too, so t.after ends any survivor.
  test('with no WORKKIT_SUITE_TIMEOUT a host suite calling suiteTimeout(4000) and a tool that starts a child and never exits: the case fails in time with timed out after 2000ms and the output, and both are gone', async (t) => {
    let pids = '';
    const w = toolWorld((root, script) => {
      pids = path.join(root, 'pids');
      return {
        tool: [
          `const child = require(${JSON.stringify(RUN_JS)}).spawn(process.execPath, ['-e', '${STAYS};'], { stdio: 'ignore' });`,
          `require('fs').writeFileSync(${JSON.stringify(pids)}, \`\${process.pid} \${child.pid}\`);`,
          'process.stdout.write(`pids ${process.pid} ${child.pid}\\n`);',
          `${STAYS};`,
          '',
        ].join('\n'),
        call: `suiteTimeout(4000);\ntoolCase('hung tool', process.execPath, [${script}]);`,
      };
    });
    t.after(() => {
      if (!fs.existsSync(pids)) return;
      for (const pid of fs.readFileSync(pids, 'utf8').split(' ').map(Number)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    });
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✗ hung tool'], `the case itself failed, before the suite's timeout, got: ${output}`);
    const message = messageOf(output, 'hung tool');
    // The tool is ended at half a timeout under 40000 ms: given 2000 of the 4000.
    assert.ok(message.includes('timed out after 2000ms'), `the milliseconds the tool was given, got: ${output}`);
    const printed = message.match(/pids (\d+) (\d+)/);
    assert.notStrictEqual(printed, null, `the tool's output, its pids, got: ${output}`);
    const [toolPid, childPid] = [Number(printed[1]), Number(printed[2])];
    await t.waitFor(() => assert.deepStrictEqual([alive(toolPid), alive(childPid)], [false, false], 'neither the tool nor its child is running'), { timeout: SPAWN_TIMEOUT });
  });

  // The host suite calling toolCase, then suiteTimeout(30_000), and the tool's start mark.
  const lateWorld = () => {
    let mark = '';
    const w = toolWorld((root, script) => {
      mark = path.join(root, 'started');
      return { tool: marking(mark), call: `toolCase('t', process.execPath, [${script}]);\nsuiteTimeout(30_000);` };
    });
    return { w, mark };
  };

  test('a host suite calling toolCase, then suiteTimeout(30_000), under the runner: the file fails as load with the read-but-never-ran line, and the tool never starts', () => {
    const { w, mark } = lateWorld();
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const load = linesOf(output).find((line) => line.includes('load test/tool.test.js'));
    assert.ok(load && load.includes('suiteTimeout(30000) was read by the runner but never ran before the first toolCase or modCase'), `load test/tool.test.js with the read-but-never-ran line, got: ${output}`);
    assert.strictEqual(fs.existsSync(mark), false, 'the tool never started');
  });

  test('the same host suite run alone with node: it fails with the order\'s line, and the tool never starts', () => {
    const { w, mark } = lateWorld();
    const res = run(process.execPath, [path.join(w.root, 'test/tool.test.js')], { cwd: w.root, env: nodeHomeEnv(w.home, aloneEnv()) });
    assert.notStrictEqual(res.status, 0, `a failed exit, got: ${res.output}`);
    assert.ok(res.output.includes('suiteTimeout() comes before the first toolCase or modCase'), `the order's line, got: ${res.output}`);
    assert.strictEqual(fs.existsSync(mark), false, 'the tool never started');
  });
});

describe('toolCase: a tool that does not run', () => {
  test('options.skip set to no display: the case is skipped with that reason, and the tool never starts', () => {
    let mark = '';
    const w = toolWorld((root, script) => {
      mark = path.join(root, 'started');
      return { tool: marking(mark), call: `toolCase('skipped tool', process.execPath, [${script}], { skip: 'no display' });` };
    });
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(marksOf(output)[0], '⊘ skipped tool: no display', `the case's skip line, got: ${output}`);
    assert.match(totalsOf(output), /^0 passed, 0 failed, 1 case skipped/, `one case skipped, none passed or failed, got: ${output}`);
    assert.strictEqual(fs.existsSync(mark), false, 'the tool never started');
  });

  test('a timeout option: toolCase throws naming the options it takes, the file fails as load, and the tool never starts', () => {
    let mark = '';
    const w = toolWorld((root, script) => {
      mark = path.join(root, 'started');
      return { tool: marking(mark), call: `toolCase('t', process.execPath, [${script}], { timeout: 5000 });` };
    });
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const load = linesOf(output).find((line) => line.includes('load test/tool.test.js'));
    assert.ok(load && load.includes('toolCase() takes cwd, env and skip, not timeout'), `load test/tool.test.js with the options line, got: ${output}`);
    assert.strictEqual(fs.existsSync(mark), false, 'the tool never started');
  });

  test('a command on no PATH: the case fails with <command> did not start', () => {
    const missing = 'workkit-no-such-tool';
    assert.strictEqual(which(missing), null, `the PATH holds no ${missing}`);
    const w = toolWorld(() => ({ tool: '', call: `toolCase('absent tool', ${JSON.stringify(missing)}, []);` }));
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✗ absent tool'], `the one case failed, got: ${output}`);
    assert.ok(messageOf(output, 'absent tool').includes(`${missing} did not start`), `the reason, got: ${output}`);
  });
});

describe('suiteTimeout: a call the runner cannot read', () => {
  const UNREAD = 'the runner reads it';

  // The call through a name the static read never sees, beside a passing case.
  const unreadWorld = () => toolWorld(() => ({
    tool: '',
    call: `const h = require(${JSON.stringify(HARNESS)});\nh.suiteTimeout(5000);\ntest('passing case', () => {});`,
  }));

  test('h.suiteTimeout(5000) under the runner: the file fails as load, naming how the call must be written', () => {
    const w = unreadWorld();
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const load = linesOf(output).find((line) => line.includes('load test/tool.test.js'));
    assert.ok(load && load.includes(`suiteTimeout() must be called by its own name at the top level, where ${UNREAD}`), `load test/tool.test.js with the line, got: ${output}`);
  });

  // WORKKIT_CASE_NEVER_SET is unset, so the call the runner read never runs before toolCase takes its timeout.
  test('if (process.env.WORKKIT_CASE_NEVER_SET) suiteTimeout(5000) before a toolCase: the file fails naming the read call that never ran, and the tool never starts', () => {
    let mark = '';
    const w = toolWorld((root, script) => {
      mark = path.join(root, 'started');
      return { tool: marking(mark), call: `if (process.env.WORKKIT_CASE_NEVER_SET) suiteTimeout(5000);\ntoolCase('t', process.execPath, [${script}]);` };
    });
    const { code, output } = w.run(['test/tool.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(linesOf(output).join('\n').includes('suiteTimeout(5000) was read by the runner but never ran before the first toolCase or modCase'), `the unrun call's line, got: ${output}`);
    assert.strictEqual(fs.existsSync(mark), false, 'the tool never started');
  });

  test('h.suiteTimeout(5000) run alone with node: no throw for that reason, the case passes', () => {
    const w = unreadWorld();
    const res = run(process.execPath, [path.join(w.root, 'test/tool.test.js')], { cwd: w.root, env: nodeHomeEnv(w.home, aloneEnv()) });
    assert.strictEqual(res.status, 0, `exit 0, got: ${res.output}`);
    assert.ok(!res.output.includes(UNREAD), `no unread-call line, got: ${res.output}`);
  });
});

describe('toolCase: a bad WORKKIT_SUITE_TIMEOUT', () => {
  // The runner refuses the value before any suite, so each host suite starts alone under node.
  test('WORKKIT_SUITE_TIMEOUT=abc: the suite fails at the toolCase call with the line modCase gives, and the tool never starts', () => {
    let mark = '';
    const w = toolWorld((root, script) => {
      mark = path.join(root, 'started');
      return { tool: marking(mark), call: `toolCase('t', process.execPath, [${script}]);` };
    });
    w.write({ 'test/mod.test.js': hostSuite(`modCase(${JSON.stringify(w.root)});`) });
    const errorLine = (suite) => {
      const res = run(process.execPath, [path.join(w.root, suite)], { cwd: w.root, env: nodeHomeEnv(w.home, aloneEnv({ WORKKIT_SUITE_TIMEOUT: 'abc' })) });
      assert.strictEqual(res.status, 1, `${suite} exits 1, got: ${res.output}`);
      return linesOf(res.stderr).find((line) => /^\w*Error: /.test(line)) || null;
    };
    const fromMod = errorLine('test/mod.test.js');
    assert.notStrictEqual(fromMod, null, 'modCase throws an error line');
    assert.strictEqual(errorLine('test/tool.test.js'), fromMod, 'the same line from toolCase');
    assert.strictEqual(fs.existsSync(mark), false, 'the tool never started');
  });
});
