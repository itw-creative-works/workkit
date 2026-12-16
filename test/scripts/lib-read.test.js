// Tests for workflow/lib/read.js's folder listings on scratch folders: namesIn and filesUnder list nothing for a
// folder that is not there or is no folder, and throw for one that cannot be read, the one listing rule.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { skipWithoutModes } = require('../lib/platform');
const { namesIn, filesUnder } = require('../../workflow/lib/read');

// A scratch folder holding `b`, `a` and the folder `sub` with `c` in it.
const filled = () => {
  const dir = mkTmp('lib-read-');
  for (const name of ['b', 'a']) fs.writeFileSync(path.join(dir, name), `${name}\n`);
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'c'), 'c\n');
  return dir;
};

// Runs `fn` with `dir` unreadable, its mode put back after.
const unreadable = (dir, fn) => {
  fs.chmodSync(dir, 0o000);
  try {
    return fn();
  } finally {
    fs.chmodSync(dir, 0o755);
  }
};

describe('lib/read: namesIn', () => {
  test('a folder\'s names in name order; a folder not there, and a file, list nothing', () => {
    const dir = filled();
    assert.deepStrictEqual(namesIn(dir), ['a', 'b', 'sub']);
    assert.deepStrictEqual(namesIn(path.join(dir, 'gone')), [], 'not there');
    assert.deepStrictEqual(namesIn(path.join(dir, 'a')), [], 'a file');
  });

  test('a folder that cannot be read throws its read error', { skip: skipWithoutModes('a folder without read permission still lists') }, () => {
    const dir = filled();
    unreadable(dir, () => assert.throws(() => namesIn(dir), { code: 'EACCES' }));
  });
});

describe('lib/read: filesUnder', () => {
  test('every file under a folder in name order; a root not there lists nothing', () => {
    const dir = filled();
    assert.deepStrictEqual(filesUnder(dir), ['a', 'b', path.join('sub', 'c')].map((rel) => path.join(dir, rel)));
    assert.deepStrictEqual(filesUnder(path.join(dir, 'gone')), [], 'not there');
  });

  test('a folder under the root that cannot be read throws its read error', { skip: skipWithoutModes('a folder without read permission still lists') }, () => {
    const dir = filled();
    unreadable(path.join(dir, 'sub'), () => assert.throws(() => filesUnder(dir), { code: 'EACCES' }));
  });
});
