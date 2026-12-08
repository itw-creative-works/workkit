// Tests for hooks/mods/text.js's wordsOf(text): the whitespace word split a batch's name and
// description, the CHANGELOG lint's word cap, the version stamp's folders and the tower's port list read.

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
