// Tests for workflow/lib/temp.js's leftTemps and leftTempsIn, on a scratch folder: which temps of one
// file, and of a whole folder, each lists as a killed write's. That no other file spells the temp name is test/scripts/one-home.test.js's.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { finishedPid } = require('./workflow-standards/helpers');
const { leftTemps, leftTempsIn } = require('../../workflow/lib/temp');

// A scratch folder holding each of `names`, made in the order given; answers the
// path leftTemps is asked about, `<folder>/f`, and the folder.
const folderWith = (names) => {
  const dir = mkTmp('lib-temp-');
  for (const name of names) fs.writeFileSync(path.join(dir, name), 'half\n');
  return { file: path.join(dir, 'f'), dir };
};

describe('lib/temp: leftTemps', () => {
  test('a live writer\'s temp is kept; a finished child\'s is listed', () => {
    const gone = finishedPid();
    const { file, dir } = folderWith([`f.tmp.${process.pid}`, `f.tmp.${gone}`]);
    assert.deepStrictEqual(leftTemps(file), [path.join(dir, `f.tmp.${gone}`)]);
  });

  test('pid 0 and a pid past the largest a process can have name no live writer: both listed', () => {
    const { file, dir } = folderWith(['f.tmp.0', 'f.tmp.2147483648']);
    assert.deepStrictEqual(leftTemps(file), [path.join(dir, 'f.tmp.0'), path.join(dir, 'f.tmp.2147483648')]);
  });

  test('a suffix that is not all digits, and every other name, is ignored', () => {
    const { file } = folderWith(['f.tmp.abc', 'f.tmp.12x', 'f.tmp.', 'f.tmp.-1', 'f', 'f.bak', 'g.tmp.0', 'xf.tmp.0']);
    assert.deepStrictEqual(leftTemps(file), []);
  });

  test('the temps are listed in name order, whatever order they were made in', () => {
    const { file, dir } = folderWith(['f.tmp.4294967296', 'f.tmp.0', 'f.tmp.2147483648']);
    assert.deepStrictEqual(leftTemps(file), ['f.tmp.0', 'f.tmp.2147483648', 'f.tmp.4294967296'].map((name) => path.join(dir, name)));
  });
});

describe('lib/temp: leftTempsIn', () => {
  test('every file\'s temp whose process is gone is listed; a live writer\'s and every other name are not', () => {
    const { dir } = folderWith(['f.tmp.0', 'g.json.tmp.0', `g.json.tmp.${process.pid}`, 'f', 'f.tmp.abc', '.tmp.0x']);
    assert.deepStrictEqual(leftTempsIn(dir).sort(), ['f.tmp.0', 'g.json.tmp.0'].map((name) => path.join(dir, name)));
  });
});
