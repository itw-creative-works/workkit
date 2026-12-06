// Tests for workflow/lib/regex.js: escapeRegex, the one escape a text takes before it is built into a pattern.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { escapeRegex } = require('../../workflow/lib/regex');

describe('regex.js: escapeRegex', () => {
  test('every metacharacter is escaped, plain text is left as it is, and the pattern matches the text alone', () => {
    assert.strictEqual(escapeRegex('a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o'), 'a\\.b\\*c\\+d\\?e\\^f\\$g\\{h\\}i\\(j\\)k\\|l\\[m\\]n\\\\o', 'each metacharacter behind a backslash');
    assert.strictEqual(escapeRegex('reading the roster'), 'reading the roster', 'no metacharacter, no change');
    const pattern = new RegExp(`^${escapeRegex('v1.2 (beta)*')}$`);
    assert.match('v1.2 (beta)*', pattern, 'the text itself matches');
    assert.doesNotMatch('v1x2 beta', pattern, 'a dot is no longer any character, a group no longer a group');
  });
});
