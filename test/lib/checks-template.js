// The workflow texts the heal and ship suites hand the code under test: the
// caller as rendered today, in the kit's own repo and as an older kit rendered it,
// and a caller with a job of the repo's own put in.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {  } = require('./harness');

const TEMPLATE = path.join(__dirname, '..', '..', 'workflow', 'templates', 'github-workflows', 'workkit-checks.yml');

// Where a repo holds the caller.
const CALLER_FILE = '.github/workflows/workkit-checks.yml';

// The caller as the heal renders it on a repo whose default branch is `branch`.
const callerOn = (branch) => fs.readFileSync(TEMPLATE, 'utf8').replace('__DEFAULT_BRANCH__', branch);

// The caller on a repo whose default branch is main.
const CALLER = callerOn('main');

// The caller as the heal renders it in the kit's own repo on `branch`: ci.yml and release.yml by local path.
const kitCallerOn = (branch) => [
  ['itw-creative-works/workkit/.github/workflows/ci.yml@main', './.github/workflows/ci.yml'],
  ['itw-creative-works/workkit/.github/workflows/release.yml@main', './.github/workflows/release.yml'],
].reduce((text, [from, to]) => {
  const line = `    uses: ${from}\n`;
  assert.ok(text.includes(line), `the template carries ${line.trim()}, got: ${text}`);
  return text.replace(line, `    uses: ${to}\n`);
}, callerOn(branch));

// The caller as an older kit rendered it: other comment lines, no release job, ci.yml at another ref.
const OLDER_CALLER = [
  '# Checks: the test gate, run by the workkit kit\'s reusable workflow.',
  'name: checks',
  '',
  'on:',
  '  pull_request:',
  '  push:',
  '    branches: [main]',
  '',
  'jobs:',
  '  checks:',
  '    uses: itw-creative-works/workkit/.github/workflows/ci.yml@v0.90.0',
  '    secrets: inherit',
  '',
].join('\n');

// A workflow text with a job of the repo's own appended: `build` on ubuntu-latest, running `steps` (lines).
const withJob = (text, steps) => `${text}${['  build:', '    runs-on: ubuntu-latest', '    steps:', ...steps].join('\n')}\n`;

module.exports = {
  TEMPLATE, CALLER_FILE, withJob, CALLER, callerOn, kitCallerOn, OLDER_CALLER,
};
