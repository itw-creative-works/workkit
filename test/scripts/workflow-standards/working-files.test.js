// Tests for standards.js: the local working files it seeds.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W,
} = require('../../lib/harness');
const { cleanup, makeRepo, readFile, runScript } = require('./helpers');

describe('standards.js: local working files', () => {
  test('creates .workkit/capture.md with the capture header', () => {
    const repo = makeRepo();
    runScript(repo);
    const capture = path.join(repo, W, 'capture.md');
    assert.ok(fs.existsSync(capture), 'the capture file is created');
    const text = fs.readFileSync(capture, 'utf8');
    assert.ok(text.includes('Triage drains every entry'), 'header explains the drain');
    cleanup(repo);
  });

  test('never overwrites a capture file that has entries', () => {
    const repo = makeRepo();
    fs.writeFileSync(path.join(repo, W, 'capture.md'), 'my precious note\n');
    const { output: stdout } = runScript(repo);
    assert.strictEqual(fs.readFileSync(path.join(repo, W, 'capture.md'), 'utf8'), 'my precious note\n', 'existing content untouched');
    assert.ok(stdout.includes('already exists'), 'reported as a skip');
    cleanup(repo);
  });

  test('creates .workkit/state/session.md with its three fixed sections, and no .workkit/agents/session.md', () => {
    const repo = makeRepo();
    runScript(repo);
    assert.strictEqual(fs.existsSync(path.join(repo, W, 'agents', 'session.md')), false, 'the add-on folder gets no session file');
    const text = readFile(path.join(repo, W, 'state', 'session.md'));
    assert.ok(text.startsWith('# Session'), `titled Session, got: ${text.slice(0, 20)}`);
    for (const section of ['## Active', '## Queue', '## Notes']) {
      assert.ok(text.includes(section), `${section} present`);
    }
    // Fixed shape: the three sections and nothing else.
    assert.strictEqual((text.match(/^## /gm) || []).length, 3, 'exactly three sections');
    assert.match(text, /priority.*high/i, 'Queue states the order rule');
    assert.match(text, /low/i, 'Queue states the order rule');
    assert.match(text, /promoted/i, 'Notes states the promotion rule');
    cleanup(repo);
  });

  test('never overwrites a session file that has content', () => {
    const repo = makeRepo();
    fs.mkdirSync(path.join(repo, W, 'state'), { recursive: true });
    fs.writeFileSync(path.join(repo, W, 'state', 'session.md'), '# Session\n\n## Active\n#42: mid-flight\n');
    const { output: stdout } = runScript(repo);
    assert.ok(readFile(path.join(repo, W, 'state', 'session.md')).includes('#42: mid-flight'), 'the session in progress is never clobbered');
    assert.ok(stdout.includes(`session: ${W}/state/session.md already exists`), `reported as a skip, got: ${stdout}`);
    cleanup(repo);
  });
});
