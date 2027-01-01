// Tests for hooks/mods/awake.js, the pure rules of what keeps the computer awake: what a hold may say
// (holdFault), when one is over (overWhy), what the holds ask for together (wantOf) and whether a hold on
// the list still stands (stands). Every case is plain data in, plain data out.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const NOW = Date.UTC(2026, 11, 31, 21, 0);
const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A hold nothing is wrong with, <over> laid on it. */
const hold = (over = {}) => ({ id: 'chat-1.a_b', what: 'Claude chat in shop', ...over });

/** The same as the manager reads it from its file: whose it is, and asked five hours ago. */
const record = (over = {}) => ({ ...hold(over), owner: '4242-Thu_Dec_31_16:00:00_2026', since: NOW - 300 * MINUTE });

describe('awake: what a hold may say', () => {
  test('case 1: a hold with no words, an id that is no file name, a quiet rule with no minutes, or an end that is no time: the fault names that field', () => {
    const { holdFault } = mods('awake');
    const full = { until: NOW, quiet: { paths: ['/w/a.jsonl'], minutes: 120 }, screen: true, strict: true };
    for (const right of [hold(), hold(full)]) assert.strictEqual(holdFault(right), null, `nothing is wrong with ${JSON.stringify(right)}`);
    const wrong = [
      ['what', { what: undefined }], ['id', { id: 'chat/1' }],
      ['quiet', { quiet: { paths: ['/w/a.jsonl'] } }], ['until', { until: 'at nine' }],
    ];
    for (const [field, over] of wrong) assert.match(String(holdFault(hold(over))), new RegExp(`\\b${field}\\b`), JSON.stringify(over));
  });
});

describe('awake: when a hold is over', () => {
  test('case 2: its time passed, its program ended, or nothing written for longer than its minutes, each in its words; one second inside them it stands', () => {
    const { overWhy } = mods('awake');
    const quiet = { paths: ['/w/a.jsonl'], minutes: 120 };
    const why = (over, { isOwnerAlive = true, lastChange = NOW } = {}) => overWhy(record(over), { now: NOW, isOwnerAlive, lastChange });
    assert.strictEqual(why({ until: NOW - SECOND }), 'its time passed');
    assert.strictEqual(why({}, { isOwnerAlive: false }), 'its program ended');
    assert.strictEqual(why({ quiet }, { lastChange: NOW - 120 * MINUTE - SECOND }), 'nothing written for 120 minutes');
    assert.strictEqual(why({ quiet }, { lastChange: NOW - 120 * MINUTE + SECOND }), null, 'one second inside its minutes');
  });
});

describe('awake: what the holds ask for together', () => {
  test('case 3: one asks for the screen and another is strict: both; no hold: null', () => {
    const { wantOf } = mods('awake');
    assert.deepStrictEqual(wantOf([record({ screen: true }), record(), record({ strict: true })]), { screen: true, strict: true });
    assert.strictEqual(wantOf([]), null);
  });
});

describe('awake: whether a hold on the list still stands', () => {
  test('case 4: the same hold and a sign of life 29 seconds old stands; one 31 seconds old, another end, or an emptied file does not', () => {
    const { stands } = mods('awake');
    const asked = hold({ until: NOW + 60 * MINUTE });
    const text = JSON.stringify(record({ until: asked.until }));
    const at = (over = {}) => stands({
      text, hold: asked, beatMs: NOW - 29 * SECOND, now: NOW, ...over,
    });
    assert.strictEqual(at(), true);
    assert.strictEqual(at({ beatMs: NOW - 31 * SECOND }), false, 'a sign of life 31 seconds old');
    assert.strictEqual(at({ hold: hold({ until: asked.until + MINUTE }) }), false, 'another end');
    assert.strictEqual(at({ text: '' }), false, 'an emptied file, a hold let go');
  });
});
