// Tests for standards.js: a repo carries no standard version, so the heal
// removes a `version` key it finds in .workkit/settings.json and writes nothing
// where there is none. The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W, mkTmp,
} = require('../../lib/harness');
const { mirrorDirOf } = require('../../lib/platform');
const {
  cleanup, makeRepo, makeGhStub, pathWithout, heal, runScript, readFile,
} = require('./helpers');

const settingsOf = (dir) => path.join(dir, W, 'settings.json');

// The settings file dated an hour back, so a rewrite shows in its mtime.
const backdate = (file) => {
  const past = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(file, past, past);
  return fs.statSync(file).mtimeMs;
};

describe('standards.js: the version key is removed, never stamped', () => {
  test('a settings file with version and enabled: the heal leaves enabled and every other key, without version', () => {
    const dir = makeRepo({ settings: '{ "version": 9, "enabled": true, "tests": { "budget": 5 } }\n' });
    const stub = makeGhStub();
    runScript(dir, { pathPrefix: stub.binDir });
    const parsed = JSON.parse(readFile(settingsOf(dir)));
    assert.deepStrictEqual(parsed, { enabled: true, tests: { budget: 5 } }, 'the key is gone, the rest kept');
    cleanup(dir); cleanup(stub.dir);
  });

  test('a settings file with no version key is not written: its bytes and its mtime stand', () => {
    const dir = makeRepo({ settings: '{ "enabled":   true }\n' });
    const stub = makeGhStub();
    const mtime = backdate(settingsOf(dir));
    runScript(dir, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(settingsOf(dir)), '{ "enabled":   true }\n', 'the text is as it was');
    assert.strictEqual(fs.statSync(settingsOf(dir)).mtimeMs, mtime, 'and the file was never rewritten');
    cleanup(dir); cleanup(stub.dir);
  });

  test('no jq on PATH: the version key is removed and the file is otherwise as it was', () => {
    const dir = makeRepo({ settings: '{ "version": 9, "enabled": true, "tests": { "budget": 5 } }\n' });
    const noJq = pathWithout('jq');
    const scratch = mkTmp('wf-std-');
    const res = heal([dir], { PATH: noJq, WORKFLOW_HOME: path.join(scratch, 'wh'), WORKFLOW_CLAUDE_HOME: path.join(scratch, 'ch') });
    const parsed = JSON.parse(readFile(settingsOf(dir)));
    assert.deepStrictEqual(parsed, { enabled: true, tests: { budget: 5 } }, `the key is gone, the rest kept, got: ${res.stdout}${res.stderr}`);
    cleanup(dir); cleanup(mirrorDirOf(noJq)); cleanup(scratch);
  });
});
