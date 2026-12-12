// Tests for `modCase(folder)` from the door: a host suite's one case that runs
// `claude plugin test <folder>`, passing on exit 0, failing with the failed tests'
// names and the exit code, its output past its timeout, or a claude found that does
// not start; skipped with no claude on PATH; a missing folder fails the suite.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('./lib/harness');
const {
  joinPath, basePathWithout, which, stubToolJs, NODE_DIR, IS_WINDOWS,
} = require('./lib/platform');
const { messageOf, marksOf, totalsOf } = require('./lib/run-lists');
const { MOD_FILES, mkWorld, claudeStub } = require('./lib/runner-world');

const DOOR = path.join(__dirname, 'lib', 'harness.js');

// A scratch plugin repo whose host suite, test/mods.test.js, calls modCase on the repo itself.
const pluginWorld = () => {
  const w = mkWorld();
  w.write({
    ...MOD_FILES,
    'test/mods.test.js': `const { modCase } = require(${JSON.stringify(DOOR)});\nmodCase(${JSON.stringify(w.root)});\n`,
  });
  return { ...w, name: `claude plugin test (${path.basename(w.root)})` };
};

// A PATH whose one claude is what `make` puts at the path it is given, beside node's own folder.
const pathWithClaude = (make) => {
  const tmp = mkTmp('mod-case-broken-');
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  make(path.join(bin, 'claude'));
  return joinPath(bin, basePathWithout(tmp, 'claude'), NODE_DIR);
};
// A PATH whose one claude is a file holding `lines` with `mode`.
const pathWithClaudeFile = (lines, mode) => pathWithClaude((file) => fs.writeFileSync(file, `${lines.join('\n')}\n`, { mode }));

describe('modCase: the tool\'s exit decides the case', () => {
  test('a claude that prints 2 pass and 0 fail and exits 0: one passed case named for the folder, the tool started with plugin test <folder>', () => {
    const w = pluginWorld();
    const claude = claudeStub({ lines: [' 2 pass', ' 0 fail'] });
    const { code, output } = w.run([], { bins: [claude.bin] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), [`✓ ${w.name}`], `the one case, got: ${output}`);
    assert.match(totalsOf(output), /^1 passed, 0 failed/, `one case counted, got: ${output}`);
    const args = claude.args();
    assert.deepStrictEqual(args && args.slice(0, 2), ['plugin', 'test'], `started with plugin test, got: ${JSON.stringify(args)}`);
    assert.strictEqual(fs.realpathSync(args[2]), fs.realpathSync(w.root), 'the folder handed to it');
  });

  test('a claude that prints (fail) alpha [3ms] and exits 1: the case fails, its message naming alpha', () => {
    const w = pluginWorld();
    const claude = claudeStub({ lines: ['(fail) alpha [3ms]', ' 0 pass', ' 1 fail'], code: 1 });
    const { code, output } = w.run([], { bins: [claude.bin] });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), [`✗ ${w.name}`], `the one case failed, got: ${output}`);
    assert.ok(messageOf(output, w.name).includes('alpha'), `the message names the failed test, got: ${output}`);
  });

  test('a claude that exits 3 with no (fail) line: the case fails, its message holding the exit code 3', () => {
    const w = pluginWorld();
    const claude = claudeStub({ lines: ['broke before any test ran'], code: 3 });
    const { code, output } = w.run([], { bins: [claude.bin] });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), [`✗ ${w.name}`], `the one case failed, got: ${output}`);
    assert.ok(messageOf(output, w.name).includes('exited with code 3'), `the message holds the exit code, got: ${output}`);
  });

  // The tool is ended before the suite's own timeout, at half of 12000 ms, so its output reaches the case's message.
  test('a claude that prints a line and never ends, under WORKKIT_SUITE_TIMEOUT=12000: the case fails, its message holding timed out after 6000ms and that line', (t) => {
    const w = pluginWorld();
    const claude = claudeStub({ lines: ['still testing alpha'], hang: true });
    t.after(claude.release);
    const { code, output } = w.run([], { bins: [claude.bin], env: { WORKKIT_SUITE_TIMEOUT: '12000' } });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), [`✗ ${w.name}`], `the one case failed, got: ${output}`);
    const message = messageOf(output, w.name);
    assert.ok(message.includes('timed out after 6000ms'), `the message says it timed out after 6000ms, got: ${output}`);
    assert.ok(message.includes('still testing alpha'), `the message holds the tool's line, got: ${output}`);
  });
});

describe('modCase: the folder', () => {
  test('a host suite calling modCase on a folder that does not exist, a claude on the PATH: the run fails naming that folder', () => {
    const w = mkWorld();
    const missing = path.join(w.root, 'no-such-dir');
    w.write({ 'test/mods.test.js': `const { modCase } = require(${JSON.stringify(DOOR)});\nmodCase(${JSON.stringify(missing)});\n` });
    const claude = claudeStub({ lines: [' 1 pass', ' 0 fail'] });
    const { code, output } = w.run([], { bins: [claude.bin] });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(output.includes(missing), 'the output names the missing folder');
    assert.strictEqual(claude.started(), false, 'claude never started');
  });
});

describe('modCase: finding claude', () => {
  test('a PATH with no claude: the case is skipped with no claude binary on PATH, and the run exits 0', () => {
    const w = pluginWorld();
    // node's own folder beside the built PATH, so the runner's node is the real one on either platform.
    const PATH = joinPath(basePathWithout(mkTmp('mod-case-noclaude-'), 'claude'), NODE_DIR);
    assert.strictEqual(which('claude', PATH), null, 'the fixture PATH holds no claude');
    const { code, output } = w.run([], { env: { PATH } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(marksOf(output)[0], `⊘ ${w.name}: no claude binary on PATH`, `the case's skip line, got: ${output}`);
    assert.match(totalsOf(output), /^0 passed, 0 failed, 1 case skipped/, `one case skipped, none passed or failed, got: ${output}`);
  });

  // On Windows a raw start finds only claude.exe, so this .cmd is the npm-installed claude it never found.
  test('a claude on PATH only as a script (a claude.cmd on Windows): the case passes', () => {
    const w = pluginWorld();
    const tmp = mkTmp('mod-case-script-');
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin);
    if (IS_WINDOWS) {
      fs.writeFileSync(path.join(bin, 'claude.cmd'), ['@echo off', 'echo 2 pass', 'echo 0 fail', 'exit /b 0', ''].join('\r\n'));
    } else {
      stubToolJs(bin, 'claude', "process.stdout.write(' 2 pass\\n 0 fail\\n');");
    }
    const { code, output } = w.run([], { env: { PATH: joinPath(bin, basePathWithout(tmp, 'claude'), NODE_DIR) } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), [`✓ ${w.name}`], `the one case passed, got: ${output}`);
  });

  test(
    'a claude on PATH that is a file without the execute bit: the case fails, its message starting claude did not start:',
    { skip: IS_WINDOWS && 'Windows starts a file by its extension, not an execute bit' },
    () => {
      const w = pluginWorld();
      const PATH = pathWithClaude((file) => fs.chmodSync(stubToolJs(path.dirname(file), 'claude', 'process.exit(0);'), 0o644));
      const { code, output } = w.run([], { env: { PATH } });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.deepStrictEqual(marksOf(output), [`✗ ${w.name}`], `the one case failed, got: ${output}`);
      assert.match(messageOf(output, w.name), /^: claude did not start:/, `the message, got: ${output}`);
    },
  );

  test(
    'an executable claude on PATH whose #! line names a program that does not exist: the case fails, its message starting claude did not start:',
    { skip: IS_WINDOWS && 'Windows reads no #! line' },
    () => {
      const w = pluginWorld();
      const PATH = pathWithClaudeFile([`#!${path.join(mkTmp('mod-case-noprog-'), 'no-such-program')}`, 'process.exit(0);'], 0o755);
      const { code, output } = w.run([], { env: { PATH } });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.deepStrictEqual(marksOf(output), [`✗ ${w.name}`], `the one case failed, got: ${output}`);
      assert.match(messageOf(output, w.name), /^: claude did not start:/, `the message, got: ${output}`);
    },
  );

  test(
    'a claude on PATH that is a link to a file that does not exist: the case fails, its message starting claude did not start:',
    { skip: IS_WINDOWS && 'a link on Windows needs a privilege the run may not have' },
    () => {
      const w = pluginWorld();
      const PATH = pathWithClaude((file) => fs.symlinkSync(path.join(mkTmp('mod-case-nolink-'), 'no-such-file'), file));
      const { code, output } = w.run([], { env: { PATH } });
      assert.strictEqual(code, 1, `exit 1, got: ${output}`);
      assert.deepStrictEqual(marksOf(output), [`✗ ${w.name}`], `the one case failed, got: ${output}`);
      assert.match(messageOf(output, w.name), /^: claude did not start:/, `the message, got: ${output}`);
    },
  );
});
