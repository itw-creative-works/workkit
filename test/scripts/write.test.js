// Tests for workflow/lib/write.js: writeWhole's mode for the new file, and editJson,
// a JSON file changed whole through a temp file beside its target, on real files in
// a scratch folder. writeWhole's failed-write cleanup is the records and login
// suites' own cases, through their writers.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { skipWithoutModes, skipWithoutFileLink } = require('../lib/platform');

const WRITE = path.join(__dirname, '..', '..', 'workflow', 'lib', 'write.js');

const addB = (value) => ({ ...value, b: [2] });
const EDITED = '{\n  "a": 1,\n  "b": [\n    2\n  ]\n}\n';

describe('lib/write: writeWhole', () => {
  test('a mode given: the file lands at it, even over a temp file a killed write left at a wider mode', { skip: skipWithoutModes('a file mode cannot be read back') }, () => {
    const { writeWhole } = require(WRITE);
    const dir = mkTmp('wk-write-mode-');
    const file = path.join(dir, 'login.json');
    const stale = `${file}.tmp.${process.pid}`;
    fs.writeFileSync(stale, 'stale\n');
    fs.chmodSync(stale, 0o644);
    writeWhole(file, '{}\n', { mode: 0o600 });
    assert.strictEqual((fs.statSync(file).mode & 0o777).toString(8), '600', 'owner read and write only');
  });

  test('a mode given: the file lands at exactly it under a umask that would narrow it', { skip: skipWithoutModes('a file mode cannot be read back') }, () => {
    const { writeWhole } = require(WRITE);
    const dir = mkTmp('wk-write-umask-');
    const file = path.join(dir, 'checks.yml');
    const saved = process.umask(0o077);
    try {
      writeWhole(file, 'name: checks\n', { mode: 0o644 });
    } finally {
      process.umask(saved);
    }
    assert.strictEqual((fs.statSync(file).mode & 0o777).toString(8), '644', 'everyone reads it, as the mode says, though the umask took the group and others away');
  });
});

describe('lib/write: editJson', () => {
  test('the file is written as two-space JSON with one newline at the end, its mode kept', { skip: skipWithoutModes('a file mode cannot be read back') }, () => {
    const { editJson } = require(WRITE);
    const dir = mkTmp('wk-edit-json-');
    const file = path.join(dir, 'settings.json');
    fs.writeFileSync(file, '{"a":1}');
    fs.chmodSync(file, 0o640);
    assert.strictEqual(editJson(file, addB), true, 'the edit reports it wrote');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), EDITED, 'the changed value, whole');
    assert.strictEqual((fs.statSync(file).mode & 0o777).toString(8), '640', 'the mode it had');
    assert.deepStrictEqual(fs.readdirSync(dir), ['settings.json'], 'no temp file left beside it');
  });

  test('a linked file is written through its link to the target, and the link stays a link', { skip: skipWithoutFileLink() }, () => {
    const { editJson } = require(WRITE);
    const dir = mkTmp('wk-edit-json-');
    const real = path.join(dir, 'real');
    fs.mkdirSync(real);
    const target = path.join(real, 'settings.json');
    fs.writeFileSync(target, '{ "a": 1 }\n');
    const link = path.join(dir, 'settings.json');
    fs.symlinkSync(target, link, 'file');
    assert.strictEqual(editJson(link, addB), true, 'the edit reports it wrote');
    assert.strictEqual(fs.lstatSync(link).isSymbolicLink(), true, 'the address is still a link');
    assert.strictEqual(fs.readlinkSync(link), target, 'to the same target');
    assert.strictEqual(fs.readFileSync(target, 'utf8'), EDITED, 'the target holds the change');
    assert.deepStrictEqual([fs.readdirSync(dir).sort(), fs.readdirSync(real)], [['real', 'settings.json'], ['settings.json']], 'no temp file in either folder');
  });

  test('a write that fails leaves the file as it was, no temp file, and answers false', { skip: skipWithoutModes('a read-only folder does not stop the write') }, () => {
    const { editJson } = require(WRITE);
    const dir = mkTmp('wk-edit-json-');
    const file = path.join(dir, 'settings.json');
    const before = '{"a":1}';
    fs.writeFileSync(file, before);
    fs.chmodSync(dir, 0o555);
    try {
      assert.strictEqual(editJson(file, addB), false, 'the edit reports it did not write');
    } finally {
      fs.chmodSync(dir, 0o755);
    }
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'the file as it was');
    assert.deepStrictEqual(fs.readdirSync(dir), ['settings.json'], 'no temp file left beside it');
  });

  for (const [name, text] of [['blank', '\n'], ['null', 'null\n']]) {
    test(`a file that holds nothing (${name}) is edited from {}`, () => {
      const { editJson } = require(WRITE);
      const file = path.join(mkTmp('wk-edit-json-'), 'settings.json');
      fs.writeFileSync(file, text);
      assert.strictEqual(editJson(file, (value) => ({ ...value, held: Object.keys(value) })), true, 'the edit reports it wrote');
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { held: [] }, 'the change applied to {}');
    });
  }

  test('create: a missing file is made, holding what the change returned from {}', () => {
    const { editJson } = require(WRITE);
    const dir = mkTmp('wk-edit-json-');
    const file = path.join(dir, '.repos.json');
    assert.strictEqual(editJson(file, (value) => ({ ...value, repos: { '/w/a': 'enabled' } }), { create: true }), true, 'the edit reports it wrote');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{\n  "repos": {\n    "/w/a": "enabled"\n  }\n}\n', 'the change applied to {}');
  });

  test('create: an edit of a missing file that fails leaves no file behind', () => {
    const { editJson } = require(WRITE);
    const dir = mkTmp('wk-edit-json-');
    const file = path.join(dir, '.repos.json');
    const refuse = () => { throw new Error('the change refused'); };
    assert.strictEqual(editJson(file, refuse, { create: true }), false, 'the edit reports it did not write');
    assert.deepStrictEqual(fs.readdirSync(dir), [], 'the {} it began from is taken away again, and no temp file is left');
  });
});
