#!/usr/bin/env node
// The ship's protection swap, run right before it merges a pull request: when
// <branch> carries the kit's caller, any version, the default branch's required
// `test` becomes `checks / test` (the heal's swap, swapRequiredTestCheck). A
// refused swap is the heal's warning and exit 1; every other answer is silent.
// It refuses in a repo that has not opted in (verbMain), and never creates a protection.
// Its own lines are `ship-protect:` on stderr. Run from inside the repo:
//   workkit ship protect <branch>

const { verbMain } = require('../lib/verb');
const { readProtection, swapRequiredTestCheck } = require('../standards/labels');

/** The swap on <root>'s default branch for <branch>: 1 when it was refused, else 0. */
const protectStep = (root, branch) => {
  const run = { root, needsAttention: false };
  const read = readProtection(run);
  if (read === null || !read.probe.ok) return 0;
  const swap = swapRequiredTestCheck(run, read.repo, read.branch, read.probe.stdout, branch);
  return swap === 'refused' ? 1 : 0;
};

const main = verbMain({
  who: 'ship-protect',
  usage: 'usage: workkit ship protect <branch>',
  undone: 'no protection was changed',
  plan: (args) => (args.length !== 1 || args[0] === '' ? null : { step: (root) => protectStep(root, args[0]) }),
});

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
