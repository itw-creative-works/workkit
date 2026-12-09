// The fake gh's answer for release.test.js, run in the stand-in's own process.
// It loads only Node's modules, the kit's workflow/lib and plain test files, so the
// stand-in starts on the narrowed PATH the release runs on (docs/tests.md § The shape).

const { servedIssuesRead } = require('../lib/issues-read-answers');

/**
 * An issues read answered with each `issues[N]`, an unknown number null beside its error
 * (issues-read-answers.js); every read exits 1 with gh's offline line when `fails`. The
 * handle's `gh api` prints `login` when one is configured, and exits 1 without
 * one, as does any other call.
 */
const answerStage = ({ issues, fails, login = null }, argv) => {
  if (argv[0] === 'api' && argv[1] === 'graphql') {
    if (fails) {
      process.stderr.write('error connecting to api.github.com\n');
      return 1;
    }
    return servedIssuesRead(argv, (n) => issues[n]) ?? 1;
  }
  if (argv[0] === 'api' && login) {
    process.stdout.write(`${login}\n`);
    return 0;
  }
  return 1;
};

module.exports = { answerStage };
