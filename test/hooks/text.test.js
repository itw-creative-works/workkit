// Tests for hooks/mods/text.js's wordsOf(text): the whitespace word split a batch's name and
// description, the CHANGELOG lint's word cap, the version stamp's folders and the tower's port list read;
// and its goneError(message): the engine's refusal of a path that is not there, which entriesIn reads.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

describe('text: wordsOf', () => {
  test('spaces and a tab around and between the words: each run with no whitespace, in order', () => {
    assert.deepStrictEqual(mods('text').wordsOf('  batch  names and\tids '), ['batch', 'names', 'and', 'ids']);
  });

  test('blank text, empty or only spaces: no words', () => {
    assert.deepStrictEqual(mods('text').wordsOf(''), [], 'empty');
    assert.deepStrictEqual(mods('text').wordsOf('   '), [], 'only spaces');
  });
});

describe('text: goneError', () => {
  test('one row per message: ENOENT and ENOTDIR after a colon are gone, any other refusal is not', () => {
    const table = [
      ['a session\'s list of a folder not there', 'workkit: $.fs.list(/w/x) failed: ENOENT', true],
      ['a session\'s list of a file', 'workkit: $.fs.list(/w/x) failed: ENOTDIR', true],
      ['the testing kit\'s list, the cause\'s text after its code', 'probe: $.fs.list: ENOENT: no such file or directory, \'/w/x\'', true],
      ['a folder it cannot read', 'workkit: $.fs.list(/w/x) failed: EACCES', false],
      ['a code that only starts with ENOENT', 'workkit: $.fs.read(/w/x) failed: ENOENTRY', false],
      ['a path naming ENOENT', 'workkit: $.fs.read(/w/ENOENT) failed: EACCES', false],
    ];
    for (const [row, message, gone] of table) assert.strictEqual(mods('text').goneError(message), gone, row);
  });
});
