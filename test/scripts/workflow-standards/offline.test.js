// Tests for standards.js: offline and unauthenticated, and run from anywhere.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W, mkTmp,
} = require('../../lib/harness');
const {
  NODE_DIR, systemPathWith, joinPath, nodeHomeEnv, mirrorDirOf,
} = require('../../lib/platform');
const { isCall } = require('../../lib/argv-log');
const { linesOf } = require('../../lib/run-lists');
const {
  WORKFLOW_DIR, IGNORE_GLOB, cleanup, makeRepo, makeGhStub, readFile, ghCalls, pathWithout, heal,
  runScript, claudeHomeWith,
} = require('./helpers');

// The run's warning lines, each trimmed of its indent.
const warnings = (output) => linesOf(output).filter((line) => line.includes('⚠')).map((line) => line.trim());

describe('standards.js: offline and unauthenticated', () => {
  test('no gh on PATH: clean exit, local heals still applied', () => {
    const repo = makeRepo();
    // Hand-built PATH, like the jq test below: `command -v gh` searches every
    // PATH entry, and a machine that keeps gh in /usr/bin (a CI runner does)
    // would otherwise reach the authentication check instead of this one.
    const noGh = pathWithout('gh');
    // A scratch home holding its own ~/.claude, so the heal's engine link lands there.
    const { home, claude } = claudeHomeWith();
    const res = heal([repo], nodeHomeEnv(home, {
      PATH: noGh, WORKKIT_USER_DIR: path.join(mkTmp('wf-std-'), 'workflow-home'), WORKKIT_CLAUDE_HOME: claude,
    }));
    const code = res.status;
    const stdout = (res.stdout || '') + (res.stderr || '');
    assert.strictEqual(code, 0, 'exit 0');
    assert.deepStrictEqual(warnings(stdout), ['⚠ labels: gh is not on this machine; skipped'], `warns only why the label step was skipped, got: ${stdout}`);
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'templates still installed');
    assert.match(readFile(path.join(repo, '.gitignore')), IGNORE_GLOB, 'gitignore still healed');
    assert.strictEqual(fs.realpathSync(path.join(claude, 'workkit')), fs.realpathSync(WORKFLOW_DIR), 'the engine link is the case\'s own, in its scratch claude home');
    cleanup(repo); cleanup(mirrorDirOf(noGh)); cleanup(home);
  });

  test('no jq on PATH: the label step still runs, local heals run, the hook layer check is whole, and no line names jq', () => {
    const repo = makeRepo();
    const noJq = pathWithout('jq');
    // The mirror keeps this machine's gh, so the stub goes ahead of it.
    const stub = makeGhStub();
    const res = heal([repo], {
      PATH: joinPath(stub.binDir, noJq),
      WORKKIT_USER_DIR: path.join(mkTmp('wf-std-'), 'workflow-home'),
      WORKKIT_CLAUDE_HOME: path.join(mkTmp('wf-std-'), 'claude-home'),
    });
    const stdout = (res.stdout || '') + (res.stderr || '');
    assert.strictEqual(res.status, 0, `exit 0, got: ${stdout}`);
    assert.strictEqual(ghCalls(stub).some((c) => isCall(c, 'label', 'list')), true, `the label step read the labels, got: ${stdout}`);
    assert.strictEqual(stdout.includes('hook layer needs'), false, `the hook layer asks for no tool this machine lacks, got: ${stdout}`);
    assert.deepStrictEqual(linesOf(stdout).filter((line) => /\bjq\b/.test(line)), [], `no line about jq, got: ${stdout}`);
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'templates still installed');
    assert.ok(fs.existsSync(path.join(repo, W, 'capture.md')), 'the capture file is still created');
    assert.match(readFile(path.join(repo, '.gitignore')), IGNORE_GLOB, 'gitignore still healed');
    cleanup(repo); cleanup(mirrorDirOf(noJq)); cleanup(stub.dir);
  });

  test('gh present but unauthenticated: skipped without any label call', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ authed: false });
    const { code, output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.deepStrictEqual(warnings(stdout), ['⚠ labels: gh not authenticated; skipped'], `warns only why the label step was skipped, got: ${stdout}`);
    assert.ok(!ghCalls(stub).some((c) => isCall(c, 'label')), 'never reaches the label API');
    cleanup(repo); cleanup(stub.dir);
  });

  test('no origin remote: labels skipped, exit 0', () => {
    const repo = makeRepo({ remote: false });
    const stub = makeGhStub();
    const { code, output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(stdout.includes('no origin remote'), `says why, got: ${stdout}`);
    assert.ok(!ghCalls(stub).some((c) => isCall(c, 'label', 'list')), 'never queries labels');
    cleanup(repo); cleanup(stub.dir);
  });

  test('no origin remote under WORKKIT_QUIET=1, as the session-start heal runs: a local-only repo is a quiet skip, no warning, exit 0', () => {
    const repo = makeRepo({ remote: false });
    const stub = makeGhStub();
    const { code, output: stdout } = runScript(repo, { pathPrefix: stub.binDir, env: { WORKKIT_QUIET: '1' } });
    assert.strictEqual(code, 0, `exit 0, got: ${stdout}`);
    assert.deepStrictEqual(warnings(stdout), [], `no warning, got: ${stdout}`);
    cleanup(repo); cleanup(stub.dir);
  });
});

describe('standards.js: runs from anywhere', () => {
  test('defaults to the current directory when given no argument', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const res = heal([], nodeHomeEnv(mkTmp('wf-std-'), {
      ...process.env, PATH: systemPathWith(stub.binDir, NODE_DIR),
      // The two user-level seeds, so nothing reaches a ~/.workkit or ~/.claude/workkit.
      WORKKIT_USER_DIR: path.join(mkTmp('wf-std-'), 'wh'), WORKKIT_CLAUDE_HOME: path.join(mkTmp('wf-std-'), 'ch'),
      // A program that starts node in a folder hands on its own PWD, which names another; the folder is the cwd.
      PWD: mkTmp('wf-std-'),
    }), { cwd: repo });
    assert.strictEqual(res.status, 0, `exit 0, got: ${res.stdout}${res.stderr}`);
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'dump.md')), `healed the cwd repo, got: ${res.output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a subdirectory resolves to the repo root', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const nested = path.join(repo, 'src', 'deep');
    fs.mkdirSync(nested, { recursive: true });
    runScript(nested, { pathPrefix: stub.binDir });
    assert.ok(fs.existsSync(path.join(repo, '.gitignore')), 'root .gitignore healed, not the subdir');
    assert.ok(!fs.existsSync(path.join(nested, '.gitignore')), 'nothing written in the subdirectory');
    cleanup(repo); cleanup(stub.dir);
  });
});
