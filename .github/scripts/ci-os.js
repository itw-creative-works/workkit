#!/usr/bin/env node
// .github/scripts/ci-os.js [repo]: the runners ci.yml's suite fans out on, one `os=<JSON array>` line
// appended to the file GITHUB_OUTPUT names: ubuntu-latest, and windows-latest beside it when the repo's
// own .workkit/settings.json (repoOwnSettings) says ci.windows true. A value that is not true, false,
// null or absent fails the step, so a typo never quietly drops the Windows leg.

const path = require('path');
const { repoOwnSettings } = require('../../workflow/lib/settings');
const { isPlain } = require('../../hooks/mods/settings.js');
const { sayAs } = require('../../workflow/lib/say');
const { appendTo } = require('../../workflow/lib/step-value');

const say = sayAs('ci-os');

/**
 * The runners the repo's settings ask for, or a line saying why they cannot be read.
 * @param {string} root - the repo root
 * @returns {{os: string[]}|{fault: string}}
 */
const runnersOf = (root) => {
  const read = repoOwnSettings(root);
  if (read.fault) return read;
  const { ci } = read.settings;
  if (ci === undefined || ci === null) return { os: ['ubuntu-latest'] };
  if (!isPlain(ci)) return { fault: 'ci in .workkit/settings.json is not an object' };
  const { windows } = ci;
  if (windows === true) return { os: ['ubuntu-latest', 'windows-latest'] };
  if (windows === false || windows === undefined || windows === null) return { os: ['ubuntu-latest'] };
  return { fault: `ci.windows in .workkit/settings.json is true or false, got: ${JSON.stringify(windows)}` };
};

const main = (argv) => {
  const found = runnersOf(path.resolve(argv[0] || '.'));
  if (found.fault) {
    say(found.fault);
    return 1;
  }
  return appendTo('ci-os', 'GITHUB_OUTPUT', `os=${JSON.stringify(found.os)}\n`);
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
