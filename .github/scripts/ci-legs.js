#!/usr/bin/env node
// .github/scripts/ci-legs.js [repo]: the legs ci.yml's suite runs in, `legs=<JSON array of { os, part }>`, no `part` for a
// whole system, and `split=<JSON array of the systems in parts>`, appended to GITHUB_OUTPUT. The systems: ubuntu-latest, and
// windows-latest where the repo's own .workkit/settings.json says ci.windows true; a value of another shape fails the step, so
// a typo never drops the Windows legs. Each gets a part for every 20 minutes its last check took (ci-times.js).

const path = require('path');
const { repoOwnSettings } = require('../../workflow/lib/settings');
const { isPlain } = require('../../hooks/mods/settings.js');
const { isFile } = require('../../workflow/lib/lock');
const { sayAs } = require('../../workflow/lib/say');
const { appendTo } = require('../../workflow/lib/step-value');
const { partCount } = require('../../packages/core/test/lib/suite-times.js');
const { timesFile, readTimes } = require('./ci-times');

// Each machine installs the repo again, so a smaller part costs more than it saves.
const PART_MS = 20 * 60000;
const MOST_PARTS = 8;

const say = sayAs('ci-legs');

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

/** Into how many parts a system's tests go: one with no times. Times that tell a length and no name, an older runner's, set no bound by names. */
const partsOf = (root, system) => {
  const file = timesFile(root, system);
  const kept = readTimes(file);
  if (kept === null) {
    if (isFile(file)) say(`${file} tells no length of a run, so ${system} gets one machine`);
    return 1;
  }
  return partCount(kept.ms, { each: PART_MS, most: MOST_PARTS, names: Object.keys(kept.times).length || Infinity });
};

const main = (argv) => {
  const root = path.resolve(argv[0] || '.');
  const found = runnersOf(root);
  if (found.fault) {
    say(found.fault);
    return 1;
  }
  const systems = found.os.map((os) => ({ os, of: partsOf(root, os) }));
  // GitHub names a leg by its values, so a whole has no part: `suite (ubuntu-latest)`, beside `suite (ubuntu-latest, 2/3)`.
  const legs = systems.flatMap(({ os, of }) => (of === 1 ? [{ os }] : Array.from({ length: of }, (_, i) => ({ os, part: `${i + 1}/${of}` }))));
  const split = systems.filter(({ of }) => of > 1).map(({ os }) => os);
  return appendTo('ci-legs', 'GITHUB_OUTPUT', `legs=${JSON.stringify(legs)}\nsplit=${JSON.stringify(split)}\n`);
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
