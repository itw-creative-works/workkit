#!/usr/bin/env node
// The ship's protection swap, run right before it merges a pull request: when
// <branch> carries the kit's caller, any version, the default branch's required
// `test` becomes `checks / test` (the heal's swap, swapRequiredTestCheck). A
// refused swap is the heal's warning and exit 1; every other answer is silent.
// It refuses in a repo that has not opted in, and never creates a protection.
// Its own lines are `ship-protect:` on stderr. Run from inside the repo:
//   workkit ship protect <branch>

const { repoRoot } = require('../lib/git');
const { participatingRoot } = require('../lib/settings');
const { sayAs } = require('../lib/say');
const { readProtection, swapRequiredTestCheck } = require('../standards/labels');

const USAGE = 'usage: workkit ship protect <branch>';

const say = sayAs('ship-protect');

const main = (args) => {
  if (args.length !== 1 || args[0] === '') {
    say(USAGE);
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), 'no protection was changed', say);
  if (root === null) return 1;

  const run = { root, needsAttention: false };
  const read = readProtection(run);
  if (read === null || !read.probe.ok) return 0;
  const swap = swapRequiredTestCheck(run, read.repo, read.branch, read.check, read.probe.stdout, args[0]);
  return swap === 'refused' ? 1 : 0;
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
