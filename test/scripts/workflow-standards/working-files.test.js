// Tests for standards.js: the local working files it seeds.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W,
} = require('../../lib/harness');
const { cleanup, makeRepo, runScript } = require('./helpers');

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

  test('a fresh repo seeds no session.md: none in .workkit/state/, none in .workkit/agents/, and no work folder', () => {
    const repo = makeRepo();
    runScript(repo);
    const state = path.join(repo, W, 'state');
    assert.strictEqual(fs.existsSync(path.join(state, 'session.md')), false, 'no flat session.md: a work folder seeds its own');
    assert.strictEqual(fs.existsSync(path.join(repo, W, 'agents', 'session.md')), false, 'the add-on folder gets no session file');
    const folders = fs.existsSync(state) ? fs.readdirSync(state).filter((name) => fs.existsSync(path.join(state, name, 'session.md'))) : [];
    assert.deepStrictEqual(folders, [], 'code names no work folder');
    cleanup(repo);
  });
});
