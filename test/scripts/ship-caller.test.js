// Tests for workflow/ship/caller.js's two reads of a checks.yml text, called in
// this process: carriesCaller, whether its `checks` job calls the kit's ci.yml at
// any ref (or, in the kit's own repo, by local path), and hasReleaseJob, whether its
// top-level jobs hold `release`.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  OLD_CHECKS, CALLER, OLDER_CALLER, kitCallerOn,
} = require('../lib/checks-template');

const { carriesCaller, hasReleaseJob } = require(path.join(__dirname, '..', '..', 'workflow', 'ship', 'caller.js'));

const workflow = (jobs) => ['name: checks', 'on:', '  pull_request:', 'jobs:', ...jobs, ''].join('\n');

describe('carriesCaller', () => {
  test('case 7: the template as rendered and an older version of the caller both carry it', () => {
    assert.strictEqual(carriesCaller(CALLER), true, 'the template as rendered');
    assert.strictEqual(carriesCaller(OLDER_CALLER), true, 'an older version: other comments, no release job, ci.yml at another ref');
  });

  test('case 8: the old copy, another job calling ci.yml, a checks job calling another workflow, and a checks job with steps of its own carry no caller', () => {
    const table = [
      ['the old copy, its job `test`', OLD_CHECKS],
      ['a job named test calling the kit\'s ci.yml', workflow(['  test:', '    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main'])],
      ['a checks job calling the kit\'s changelog.yml', workflow(['  checks:', '    uses: itw-creative-works/workkit/.github/workflows/changelog.yml@main'])],
      ['a checks job calling another owner\'s ci.yml', workflow(['  checks:', '    uses: acme/kit/.github/workflows/ci.yml@main'])],
      ['a checks job whose step calls the kit\'s ci.yml', workflow([
        '  checks:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: itw-creative-works/workkit/.github/workflows/ci.yml@main',
      ])],
    ];
    for (const [what, text] of table) assert.strictEqual(carriesCaller(text), false, what);
  });

  test('case 25: a quoted `"checks" :` job key, a space before its colon, carries it', () => {
    assert.strictEqual(carriesCaller(CALLER.replace('\n  checks:\n', '\n  "checks" :\n')), true);
  });

  test('the kit\'s own form, ci.yml by local path, carries it in the kit\'s repo alone; either form does there', () => {
    const kit = kitCallerOn('main');
    assert.strictEqual(carriesCaller(kit, true), true, 'the kit\'s repo, its own form');
    assert.strictEqual(carriesCaller(CALLER, true), true, 'the kit\'s repo, the form every other repo runs');
    assert.strictEqual(carriesCaller(kit), false, 'any other repo: its own ./.github/workflows/ci.yml is no kit caller');
    assert.strictEqual(carriesCaller(workflow(['  checks:', '    uses: ./.github/workflows/changelog.yml']), true), false, 'the kit\'s repo, a checks job calling another local workflow');
  });
});

describe('hasReleaseJob', () => {
  test('case 9: the template, a quoted "release": job and the template with carriage returns hold it; the old copy and a release key under another job do not', () => {
    const table = [
      ['the template as rendered', CALLER, true],
      ['a quoted "release": job', CALLER.replace('\n  release:\n', '\n  "release":\n'), true],
      ['the template with carriage returns', CALLER.replace(/\n/g, '\r\n'), true],
      ['the old copy', OLD_CHECKS, false],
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
