#!/usr/bin/env node
// The ship's push: the current branch to `origin` under the same name, `-u` when
// it has no upstream, git's output passed through, so git's own `pre-push` hook
// judges it as any push, then the repo's afterPush hooks (hooks.js). A branch origin
// already holds is one line, no push and no hook. It refuses in a repo that has not
// opted in (verbMain). Every line of its own is `ship-push:` on stderr, the last
// naming the full sha pushed. Run from inside the repo:
//   workkit ship push

const {
  headSha, currentBranch, gitIn, gitLine,
} = require('../lib/git');
const { verbMain } = require('../lib/verb');
const { endOf } = require('../lib/say');
const { runHooks } = require('./hooks');

/** <root>'s branch pushed to origin, then its afterPush hooks: 0, or 1 with why said. */
const pushStep = (root, text, say) => {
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
  if (runHooks(root, 'afterPush') === 0) return 0;
  say(`${sha} was pushed to origin/${branch}; an afterPush hook failed`);
  return 1;
};

const main = verbMain({
  who: 'ship-push',
  usage: 'usage: workkit ship push',
  undone: 'nothing was pushed',
  plan: (argv) => (argv.length === 0 ? { step: pushStep } : null),
});

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
