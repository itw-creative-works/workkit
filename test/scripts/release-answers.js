// The fake gh's answer for release.test.js, run in the stand-in's own process.
// It loads nothing, so the stand-in starts on the narrowed PATH the release
// runs on (docs/tests.md § The shape).

/**
 * `issue view <N> --json url,state,labels` answered with `issues[N]`; an unknown
 * number, or every read when `fails`, exits 1 with gh's offline line, and any
 * other call (the handle's `gh api`) exits 1.
 */
const answerStage = ({ issues, fails }, argv) => {
  if (argv[0] !== 'issue' || argv[1] !== 'view') return 1;
  if (fails || !Object.hasOwn(issues, argv[2])) {
    process.stderr.write('error connecting to api.github.com\n');
    return 1;
  }
  process.stdout.write(JSON.stringify(issues[argv[2]]));
  return 0;
};

module.exports = { answerStage };
