//
// Tests for the tower dashboard's chrome.js: the strip above the body.
// The shared prologue (the lib loader, the DOM double, the fixtures) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, mkState, ROSTER } = require('./helpers');

describe('tower/app: chrome - the strip above the body', () => {
  let chrome;
  before(async () => { ({ chrome } = await loadLibs()); });

  const CHROME = { ...mkState({ repos: ROSTER }), pending: false, stamp: 'read 10:00:00' };

  test('the frame draws Refresh and the region the status goes in, and no other control at all', () => {
    const frame = chrome.chromeMarkup();
    assert.ok(frame.includes('id="tower-refresh"'), 'Refresh is in the frame');
    assert.ok(frame.includes('data-tower-status'), 'with an empty region the status is written into');
    assert.ok(!frame.includes('spinner-border') && !frame.includes('read 10:00:00'), 'and nothing that changes on a read');
    // The repo selection lives in the sidebar, whose nav carries it from page
    // to page.
    assert.ok(!frame.includes('tower-repo') && !frame.includes('<select'), 'the repo dropdown is gone');
    // The token is typed on Settings, so nothing left in this strip varies.
    assert.doesNotMatch(frame, /token/i, 'and so is the Token button');
  });

  test('the frame takes no state, which is why the runtime writes it once', () => {
    // A frame rewritten on every poll closes a control left open across a read;
    // nothing on it varies, so page.js writes it once, before the loop.
    assert.strictEqual(chrome.chromeMarkup.length, 0, 'it is called with nothing');
    assert.strictEqual(chrome.chromeMarkup(), chrome.chromeMarkup(CHROME), 'and a state handed to it anyway changes nothing');
    assert.strictEqual(chrome.chromeKey, undefined, 'the key is gone with the button it keyed on');
  });

  test('the status says whether a read is in flight and when the last one landed', () => {
    assert.ok(chrome.statusMarkup({ pending: true, stamp: 'read 10:00:00' }, []).includes('spinner-border'), 'the spinner while it reads');
    const idle = chrome.statusMarkup({ pending: false, stamp: 'read 10:00:00' }, []);
    assert.ok(!idle.includes('spinner-border'), 'and none when it is done');
    assert.ok(idle.includes('read 10:00:00'), 'with the stamp itself');
    assert.ok(chrome.statusMarkup({ pending: false, stamp: '' }, []).includes('reading…'), 'before the first answer it says so rather than drawing blank');
  });

  test('an unavailable feed is named in the chip and its reason is text', () => {
    const one = chrome.statusMarkup(CHROME, [{ name: 'board', reason: 'gh is not logged in' }]);
    assert.ok(one.includes('>1 feed unavailable<'), 'one feed, singular');
    assert.ok(one.includes('title="board: gh is not logged in"'), 'and the reason in the tooltip');
    const two = chrome.statusMarkup(CHROME, [{ name: 'board', reason: 'a' }, { name: 'health', reason: 'b' }]);
    assert.ok(two.includes('>2 feeds unavailable<'), 'two, plural');
    assert.ok(!chrome.statusMarkup(CHROME, []).includes('omega-chip'), 'and a healthy read draws no chip');
    assert.ok(!chrome.statusMarkup(CHROME, [{ name: 'x', reason: '<img src=x>' }]).includes('<img'), 'a hostile reason is escaped');
  });
});
