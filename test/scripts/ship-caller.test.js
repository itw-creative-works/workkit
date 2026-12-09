// Tests for workflow/ship/caller.js's read of a checks.yml text, called in this
// process: hasReleaseJob, whether its top-level jobs hold `release`.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { CALLER, OLDER_CALLER } = require('../lib/checks-template');

const { hasReleaseJob } = require(path.join(__dirname, '..', '..', 'workflow', 'ship', 'caller.js'));

const workflow = (jobs) => ['name: checks', 'on:', '  pull_request:', 'jobs:', ...jobs, ''].join('\n');

describe('hasReleaseJob', () => {
  test('case 9: the template, a quoted "release": job and the template with carriage returns hold it; an older caller and a release key under another job do not', () => {
    const table = [
      ['the template as rendered', CALLER, true],
      ['a quoted "release": job', CALLER.replace('\n  release:\n', '\n  "release":\n'), true],
      ['the template with carriage returns', CALLER.replace(/\n/g, '\r\n'), true],
      ['an older caller, no release job', OLDER_CALLER, false],
      ['a release key under the checks job', workflow([
        '  checks:',
        '    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main',
        '    release:',
        '      if: false',
      ]), false],
    ];
    for (const [what, text, holds] of table) assert.strictEqual(hasReleaseJob(text), holds, what);
  });

  test('case 23: a `release :` job key, a space before its colon, holds it', () => {
    assert.strictEqual(hasReleaseJob(CALLER.replace('\n  release:\n', '\n  release :\n')), true);
  });

  test('case 24: a quoted `"release" :` job key, a space before its colon, holds it', () => {
    assert.strictEqual(hasReleaseJob(CALLER.replace('\n  release:\n', '\n  "release" :\n')), true);
  });
});
