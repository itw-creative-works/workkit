// Tests for forkedFrom(transcript, at) in workflow/work/fork.js: the session id a chat's transcript was forked from,
// told by its first row with a uuid while the file was at most an hour old at `at`, else null. What a start does with the
// answer: test/scripts/work/feed.test.js.

const fs = require('fs');
const path = require('path');
const { constants } = require('buffer');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const { forkedFrom } = require('../../../workflow/work/fork');
const { chatRow, writeTranscript } = require('./helpers');

const A = 'sessA';
const HOUR = 3600e3;

/** A transcript made now in a folder of its own, one line per row. */
const transcriptOf = (...rows) => writeTranscript(mkTmp('wk-fork-'), 'sessB', rows);

describe('work fork: the chat a transcript was forked from', () => {
  test('a transcript made now whose first message was copied from A: A; the same file two hours later, a row just written to it: null', async () => {
    const file = transcriptOf(chatRow('u1', 'build the harness hooks', A), chatRow('u2', 'go on'));
    assert.strictEqual(await forkedFrom(file, Date.now()), A, 'made now');
    // Its last write is new, as a resumed chat's is: only the time it was made tells it is old.
    const later = Date.now() + 2 * HOUR;
    fs.utimesSync(file, new Date(later), new Date(later));
    assert.strictEqual(await forkedFrom(file, later), null, 'made two hours before');
  });

  test('a first message of the chat\'s own, and later rows that quote forkedFrom in their text or were copied from another chat: null', async () => {
    const file = transcriptOf(
      chatRow('u1', 'build the harness hooks'),
      chatRow('u2', 'a copied row carries "forkedFrom":{"sessionId":"x"}'),
      { ...chatRow('u3', 'the row it read'), toolUseResult: { forkedFrom: { sessionId: 'x' } } },
      chatRow('u4', 'go on', 'x'),
    );
    assert.strictEqual(await forkedFrom(file, Date.now()), null);
  });

  test('rows with no uuid and a line that does not parse, then a copied row of 2 MB: A', async () => {
    const file = transcriptOf(
      { type: 'queue-operation', operation: 'enqueue', sessionId: 'sessB' },
      { type: 'custom-title', customTitle: 'the harness hooks', sessionId: 'sessB' },
      '{"type":"user","uuid":"u0","mess',
      chatRow('u1', 'x'.repeat(2 * 1024 * 1024), A),
      chatRow('u2', 'go on'),
    );
    assert.strictEqual(await forkedFrom(file, Date.now()), A);
  });

  test('a copied first message in a file longer than any string Node holds: A, so the read ended at that row', async () => {
    const file = transcriptOf(chatRow('u1', 'build the harness hooks', A));
    fs.truncateSync(file, constants.MAX_STRING_LENGTH + 1);
    assert.strictEqual(await forkedFrom(file, Date.now()), A);
  });

  test('no path, no file, an empty file, and one with no message row yet: null', async () => {
    for (const [what, file] of [
      ['no path', null],
      ['an empty path', ''],
      ['no file', path.join(mkTmp('wk-fork-'), 'gone.jsonl')],
      ['an empty file', transcriptOf()],
      ['no message row', transcriptOf({ type: 'custom-title', customTitle: 'the harness hooks', sessionId: 'sessB' })],
    ]) assert.strictEqual(await forkedFrom(file, Date.now()), null, what);
  });
});
