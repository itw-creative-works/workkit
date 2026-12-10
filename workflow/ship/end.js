#!/usr/bin/env node
// The ship's end: the repo's afterShip hooks (hooks.js), the `ship` reach's last
// call once every step ran without a stop, with the version the ship shipped, or
// none on a bump-skipped ship. It refuses a repo that has not opted in (verbMain).
// Every line of its own is `ship-end:` on stderr. Run from inside the repo:
//   workkit ship end [<x.y.z>]

const { verbMain } = require('../lib/verb');
const { isSemver } = require('./semver');
const { runHooks } = require('./hooks');

/** The step for the version <version>, or null: its afterShip hooks run, 0, or 1 with why said. */
const endStep = (version) => (root, text, say) => {
  if (runHooks(root, 'afterShip', version) === 0) return 0;
  say('an afterShip hook failed');
  return 1;
};

const main = verbMain({
  who: 'ship-end',
  usage: 'usage: workkit ship end [<x.y.z>]',
  undone: 'no afterShip hook ran',
  plan: (argv) => {
    if (argv.length === 0) return { step: endStep(null) };
    return argv.length === 1 && isSemver(argv[0]) ? { step: endStep(argv[0]) } : null;
  },
});

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
