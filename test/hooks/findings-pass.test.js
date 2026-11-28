// Tests for filingWord(prompt) in hooks/mods/findings-pass.js: whether the owner's message orders a filing, the word
// "file" as an order (after a number or a lead word, or opening its part of the message), never as a noun or under a
// no; and findingsPassFresh(text, nowMs) in hooks/mods/markers.js, the pass's freshness by the clock handed in.
// The prompt step that writes the pass is test/mods/user-prompt-submit.test.ts.

const { describe, test, expect } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const orders = (prompt) => expect(mods('findings-pass').filingWord(prompt), `"${prompt}" orders a filing`).toBe(true);
const ordersNot = (prompt) => expect(mods('findings-pass').filingWord(prompt), `"${prompt}" orders no filing`).toBe(false);

describe('findings-pass: filingWord, an order', () => {
  test('"8-10 file" and "8, 9 file" match: file right after a number', () => {
    orders('8-10 file');
    orders('8, 9 file');
  });

  test('"file it", "file them as one issue", "file as one issue", "file 9" and a bare "file" match', () => {
    orders('file it');
    orders('file them as one issue');
    orders('file as one issue');
    orders('file 9');
    orders('file');
  });

  test('"ok file those", "yes file", "lets file them", "drop 8, file 9" and "8 drop and file 9" match', () => {
    orders('ok file those');
    orders('yes file');
    orders('lets file them');
    orders('drop 8, file 9');
    orders('8 drop and file 9');
  });

  test('"no, file it", "not sure, file 9", "don\'t file 9, file 8" and "Looks good. File it." match: a comma or a sentence end ends a no\'s reach', () => {
    orders('no, file it');
    orders('not sure, file 9');
    orders("don't file 9, file 8");
    orders('Looks good. File it.');
  });

  test('"No - file it", "Great -- file them" and "Findings: file it" match: a hyphen with a space on each side or a colon cuts a part into pieces', () => {
    orders('No - file it');
    orders('Great -- file them');
    orders('Findings: file it');
  });

  test('"Yes - file the findings" and "ok: file the notes" match: a lead word still counts across a piece\'s end', () => {
    orders('Yes - file the findings');
    orders('ok: file the notes');
  });

  test('"FILE IT" matches: letter case does not matter', () => {
    orders('FILE IT');
  });
});

describe('findings-pass: filingWord, a noun or a no', () => {
  test('"which file changed?", "open the file", "the settings file is wrong" and "path to file" do not match', () => {
    ordersNot('which file changed?');
    ordersNot('open the file');
    ordersNot('the settings file is wrong');
    ordersNot('path to file');
  });

  test('"open the file it created", "check the file that failed", "which file this is" and "the file 3 is broken" do not match', () => {
    ordersNot('open the file it created');
    ordersNot('check the file that failed');
    ordersNot('which file this is');
    ordersNot('the file 3 is broken');
  });

  test('"File sizes look wrong", "open file 9 and read it", "the other file it made", "settings file it reads" and "path/to/file it" do not match', () => {
    ordersNot('File sizes look wrong');
    ordersNot('open file 9 and read it');
    ordersNot('the other file it made');
    ordersNot('settings file it reads');
    ordersNot('path/to/file it');
  });

  test('"make it multi-file" and "open src:file" do not match: a hyphen or a colon inside a word cuts nothing', () => {
    ordersNot('make it multi-file');
    ordersNot('open src:file');
  });

  test('"note: file sizes look wrong" does not match: a noun that opens a piece is no order', () => {
    ordersNot('note: file sizes look wrong');
  });

  test('"File: hooks/mods/x.js is too big", "File - sizes look wrong" and "file -- see below" do not match, "No - file" does: a bare "file" counts only at its part\'s end', () => {
    ordersNot('File: hooks/mods/x.js is too big');
    ordersNot('File - sizes look wrong');
    ordersNot('file -- see below');
    orders('No - file');
  });

  test('"dont file these", "do not file 9", "never file findings" and "dont just file it" do not match', () => {
    ordersNot('dont file these');
    ordersNot('do not file 9');
    ordersNot('never file findings');
    ordersNot('dont just file it');
  });

  test('"can\'t file it", "I won\'t file them", "cannot file it" and "shouldnt file it" do not match', () => {
    ordersNot("can't file it");
    ordersNot("I won't file them");
    ordersNot('cannot file it');
    ordersNot('shouldnt file it');
  });

  test('"don’t file these" with a curly apostrophe does not match', () => {
    ordersNot('don’t file these');
  });
});

describe('findings-pass: findingsPassFresh', () => {
  const NOW = Date.UTC(2026, 10, 28, 12, 0, 0);
  const fresh = (text) => mods('markers').findingsPassFresh(text, NOW);
  const minutes = (n) => String(NOW + n * 60 * 1000);

  test('a pass one minute old is fresh; 31 minutes old, empty, not a number, or a minute ahead of now is not', () => {
    expect(fresh(minutes(-1)), 'a pass one minute old').toBe(true);
    expect(fresh(minutes(-31)), 'a pass 31 minutes old').toBe(false);
    expect(fresh(''), 'an empty pass').toBe(false);
    expect(fresh('soon'), 'a pass that is not a number').toBe(false);
    expect(fresh(minutes(1)), 'a pass a minute ahead of now').toBe(false);
  });
});
