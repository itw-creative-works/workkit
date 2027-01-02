#!/usr/bin/env node
// .github/scripts/ci-test.js [repo] [-- <words>]: ci.yml's test step, from the repo root, for its leg's part, and a cloud
// session's (workflow/cloud/session.js), which names a package's folder and the words `npm test` gets. With a test script,
// `npm test` under `xvfb-run -a` (a suite that opens a window runs on Linux), plain `npm test` where xvfb-run is absent, each
// through a shell on PATH's Node; none is one line and a pass. Whether a push runs it at all is ci.yml's Scope step's to say.

const path = require('path');
const { spawnSync } = require('../../workflow/lib/run');
const { readJsonOrNull } = require('../../workflow/lib/read');
const { isDir } = require('../../workflow/lib/lock');
const { sayAs } = require('../../workflow/lib/say');
const { codeOf } = require('../../workflow/lib/detach');
const { partIn } = require('../../workflow/cloud/machine');
const { hasTestScript } = require('../../hooks/mods/suite.js');
const { begin } = require('../../packages/core/test/lib/done-suites.js');
const { readTimes } = require('./ci-times');

// Without -noreset the screen starts anew as its last window closes, and a program that comes just then finds none. The size
// is xvfb-run's own, which `-s` takes the place of.
const SCREEN = '-screen 0 1280x1024x24 -noreset';

// By name through a shell, so npm and the suite it starts are PATH's, never the kit's Node.
const SUITE = `if command -v xvfb-run >/dev/null 2>&1; then exec xvfb-run -a -s "${SCREEN}" npm test "$@"; fi; exec npm test "$@"`;

const say = sayAs('ci-test');

/**
 * The runner's shared file started for the leg's part and handed to the tests, with every file's time to be told in it. A whole
 * names no part there, so it runs as wide as ever. A cloud session names none here: it has started its own.
 * @param {string} root the repo root
 * @returns {string|null} why the part cannot run, null where it can
 */
const startPart = (root) => {
  const { WORKKIT_CI_PART: words, WORKKIT_CI_TIMES: file } = process.env;
  // No test reads the two as its own.
  delete process.env.WORKKIT_CI_PART;
  delete process.env.WORKKIT_CI_TIMES;
  if (words === undefined) return null;
  const part = partIn(words);
  if (part === null) return `WORKKIT_CI_PART is <index>/<of>, got: ${JSON.stringify(words)}`;
  const isWhole = part.of === 1;
  const kept = isWhole ? null : readTimes(file);
  // Cut by other times than the parts beside it, it would leave a file to nobody.
  if (!isWhole && kept === null) return `part ${words} has no times to be cut by at ${file}`;
  const ends = path.join(process.env.RUNNER_TEMP, 'workkit-ends');
  // Every leg has the same commit checked out, so nobody compares the code's id.
  begin(ends, { tree: 'HEAD', root, part: isWhole ? undefined : { ...part, times: kept.times } });
  process.env.WORKKIT_TEST_DONE = ends;
  return null;
};

const main = (argv) => {
  const at = argv.includes('--') ? argv.indexOf('--') : argv.length;
  const dir = argv.slice(0, at)[0] || '.';
  // npm hands on what follows its own `--`; with no word it gets none.
  const words = argv.length > at + 1 ? argv.slice(at) : [];
  const root = path.resolve(dir);
  if (!isDir(root)) {
    say(`${dir} is no folder`);
    return 1;
  }
  if (!hasTestScript(readJsonOrNull(path.join(root, 'package.json')))) {
    process.stdout.write('no test script, nothing to check\n');
    return 0;
  }
  const fault = startPart(root);
  if (fault !== null) {
    say(fault);
    return 1;
  }
  const res = spawnSync('bash', ['-c', SUITE, 'ci-test', ...words], { cwd: root, stdio: 'inherit' });
  return codeOf(res);
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
