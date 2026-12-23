// Tests for hooks/mods/text.js's wordsOf(text): the whitespace word split a batch's name and
// description, the CHANGELOG lint's word cap, the version stamp's folders and the tower's port list read;
// its goneError(message): the engine's refusal of a path that is not there, which entriesIn reads; the
// owner readers' pattern parts, anyOf(words) and wholeWord(source); and andList(words, last), the spoken list.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

describe('text: anyOf and wholeWord', () => {
  test('anyOf: the longest word wins whatever the order given, and a space in a word matches any run of whitespace', () => {
    const { anyOf } = mods('text');
    assert.strictEqual(new RegExp(`^(?:${anyOf(['commit', 'commit and push'])})`).exec('commit and push it')?.[0], 'commit and push', 'the longer of two words sharing a start');
    for (const typed of ['go ahead', 'go   ahead', 'go\n\tahead']) {
      assert.ok(new RegExp(`^(?:${anyOf(['go ahead'])})$`).test(typed), `${JSON.stringify(typed)} is "go ahead"`);
    }
  });

  test('wholeWord: the word with no letter, digit, - or / on either side is matched; joined to any of them it is not', () => {
    const word = new RegExp(mods('text').wholeWord(mods('text').anyOf(['commit', 'push'])));
    for (const text of ['commit', 'ok, commit it', '(push)', 'then push.']) assert.ok(word.test(text), `${JSON.stringify(text)} holds the word`);
    for (const text of ['committed', 'precommit', 'pre-commit', 'commit-msg', 'the commit/ship step', 'a/push', 'push2', '2push']) {
      assert.ok(!word.test(text), `${JSON.stringify(text)} holds no whole word`);
    }
  });
});

describe('text: andList', () => {
  test('one word is itself, two are joined by "and", three or more take commas and "and" before the last', () => {
    const { andList } = mods('text');
    const table = [[['a'], 'a'], [['a', 'b'], 'a and b'], [['a', 'b', 'c'], 'a, b and c'], [['a', 'b', 'c', 'd'], 'a, b, c and d']];
    for (const [words, spoken] of table) assert.strictEqual(andList(words), spoken, JSON.stringify(words));
  });

  test('a choice\'s list takes "or" before the last in place of "and"', () => {
    const { andList } = mods('text');
    assert.deepStrictEqual([andList(['a'], 'or'), andList(['a', 'b'], 'or'), andList(['a', 'b', 'c'], 'or')], ['a', 'a or b', 'a, b or c']);
  });
});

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
