#!/usr/bin/env node
// The ship's push: the current branch to `origin` under the same name, `-u` when
// it has no upstream, git's output passed through, so git's own `pre-push` hook
// judges it as any push. A branch origin already holds is one line and no push.
// It refuses in a repo that has not opted in. Every line of its own is
// `ship-push:` on stderr, the last naming the full sha pushed. Run from inside the repo:
//   workkit ship push

const {
  repoRoot, headSha, currentBranch, gitIn, gitLine,
} = require('../lib/git');
const { participatingRoot } = require('../lib/settings');
const { sayAs, endOf } = require('../lib/say');

const USAGE = 'usage: workkit ship push';

const say = sayAs('ship-push');

const main = (argv) => {
  if (argv.length !== 0) {
    say(USAGE);
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), 'nothing was pushed', say);
  if (root === null) return 1;
  const branch = currentBranch(root);
  if (branch === null) {
    say('HEAD is on no branch, so nothing was pushed');
    return 1;
  }

  const sha = headSha(root);
  if (gitLine(root, ['rev-list', '--count', `refs/remotes/origin/${branch}..HEAD`]) === '0') {
    say(`nothing to push: origin/${branch} already holds ${sha}`);
    return 0;
  }
  const upstream = gitLine(root, ['rev-parse', '-q', '--verify', `${branch}@{upstream}`]);
  const res = gitIn(root, ['push', ...(upstream ? [] : ['-u']), 'origin', branch], { stdio: 'inherit' });
  if (res.status !== 0) {
    say(`git push ${endOf(res)}, so ${branch} was not pushed`);
    return 1;
  }
  say(`pushed ${sha} to origin/${branch}`);
  return 0;
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
