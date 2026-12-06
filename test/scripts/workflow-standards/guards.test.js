// Tests for standards.js: its guards (a non-git directory is skipped).
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const { cleanup, runScript } = require('./helpers');

describe('standards.js: guards', () => {
  test('a non-git directory is skipped cleanly', () => {
    const dir = mkTmp('wf-std-');
    const { code, output: stdout } = runScript(dir);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(stdout.includes('not a git repo'), `says why, got: ${stdout}`);
    assert.ok(!fs.existsSync(path.join(dir, '.github')), 'creates nothing');
    cleanup(dir);
  });
});
