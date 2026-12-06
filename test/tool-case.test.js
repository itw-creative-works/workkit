// Tests for `toolCase(name, command, args, options)` from the door: one case that
// runs any tool's own run, each a real `workkit test` in a scratch repo. It passes
// on the tool's exit 0, fails with how the tool ended and its output, ends the
// tool's whole tree before the suite deadline, and skips without starting it.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, run, alive, SPAWN_DEADLINE,
} = require('./lib/harness');
const { RUN_JS, which, nodeHomeEnv } = require('./lib/platform');
const { aloneEnv } = require('./lib/alone-env');
const {
  linesOf, messageOf, marksOf, totalsOf,
} = require('./lib/run-lists');
const { HARNESS, SUITE, mkWorld } = require('./lib/runner-world');

// A host suite on the door whose last line is `call`.
const hostSuite = (call) => SUITE(`const { toolCase, modCase } = require(${JSON.stringify(HARNESS)});\n${call}`);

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

  // The tool prints both pids, and keeps them in a file too, so t.after ends any survivor.
  test('under TEST_DEADLINE=4 a tool that starts a child and never exits: the case fails in time, naming the seconds given and the output, and both are gone', async (t) => {
    let pids = '';
    const w = toolWorld((root, script) => {
      pids = path.join(root, 'pids');
      return {
        tool: [
          `const child = require(${JSON.stringify(RUN_JS)}).spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });`,
          `require('fs').writeFileSync(${JSON.stringify(pids)}, \`\${process.pid} \${child.pid}\`);`,
          'process.stdout.write(`pids ${process.pid} ${child.pid}\\n`);',
          'setInterval(() => {}, 1000);',
          '',
        ].join('\n'),
        call: `toolCase('hung tool', process.execPath, [${script}]);`,
      };
    });
    t.after(() => {
      if (!fs.existsSync(pids)) return;
      for (const pid of fs.readFileSync(pids, 'utf8').split(' ').map(Number)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    });
    const { code, output } = w.run(['test/tool.test.js'], { env: { TEST_DEADLINE: '4' } });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✗ hung tool'], `the case itself failed, before the suite deadline, got: ${output}`);
    const message = messageOf(output, 'hung tool');
    // The tool is ended at half a deadline under 40 seconds: given 2 of the 4.
    assert.match(message, /\b2 ?s(?:econds)?\b/, `the seconds the tool was given, got: ${output}`);
    const printed = message.match(/pids (\d+) (\d+)/);
    assert.notStrictEqual(printed, null, `the tool's output, its pids, got: ${output}`);
    const [toolPid, childPid] = [Number(printed[1]), Number(printed[2])];
    await t.waitFor(() => assert.deepStrictEqual([alive(toolPid), alive(childPid)], [false, false], 'neither the tool nor its child is running'), { timeout: SPAWN_DEADLINE });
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

describe('toolCase: a bad TEST_DEADLINE', () => {
  // The runner refuses the value before any suite, so each host suite starts alone under node.
  test('TEST_DEADLINE=abc: the suite fails at the toolCase call with the line modCase gives, and the tool never starts', () => {
    let mark = '';
    const w = toolWorld((root, script) => {
      mark = path.join(root, 'started');
      return { tool: marking(mark), call: `toolCase('t', process.execPath, [${script}]);` };
    });
    w.write({ 'test/mod.test.js': hostSuite(`modCase(${JSON.stringify(w.root)});`) });
    const errorLine = (suite) => {
      const res = run(process.execPath, [path.join(w.root, suite)], { cwd: w.root, env: nodeHomeEnv(w.home, aloneEnv({ TEST_DEADLINE: 'abc' })) });
      assert.strictEqual(res.status, 1, `${suite} exits 1, got: ${res.output}`);
      return linesOf(res.stderr).find((line) => /^\w*Error: /.test(line)) || null;
    };
    const fromMod = errorLine('test/mod.test.js');
    assert.notStrictEqual(fromMod, null, 'modCase throws an error line');
    assert.strictEqual(errorLine('test/tool.test.js'), fromMod, 'the same line from toolCase');
    assert.strictEqual(fs.existsSync(mark), false, 'the tool never started');
  });
});
