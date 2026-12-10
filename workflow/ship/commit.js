#!/usr/bin/env node
// The ship's commit: what is staged, committed with the message read whole from
// stdin (`git commit -F -`), git's output passed through, so git's own hooks judge
// it as any commit, then the repo's afterCommit hooks (hooks.js). It stages nothing,
// and refuses a blank message and a repo that has not opted in (verbMain). Every
// line of its own is `ship-commit:` on stderr. Run from inside the repo:
//   workkit ship commit <<'EOF' ... EOF

const { headSha, gitIn } = require('../lib/git');
const { verbMain } = require('../lib/verb');
const { endOf } = require('../lib/say');
const { withStdinFile } = require('../lib/stdin');
const { runHooks } = require('./hooks');

/** The message <text> committed in <root>, then its afterCommit hooks: 0, or 1 with why said. */
const commitStep = (root, text, say) => {
  const res = withStdinFile(text, (fd) => gitIn(root, ['commit', '-F', '-'], { stdio: [fd, 'inherit', 'inherit'] }));
  if (res.status !== 0) {
    say(`git commit ${endOf(res)}, so nothing was committed`);
    return 1;
  }
  const sha = headSha(root);
  say(`committed ${sha}`);
  if (runHooks(root, 'afterCommit') === 0) return 0;
  say(`${sha} was committed; an afterCommit hook failed`);
  return 1;
};

const main = verbMain({
  who: 'ship-commit',
  usage: 'usage: workkit ship commit, the message on stdin',
  undone: 'nothing was committed',
  plan: (argv) => (argv.length === 0 ? { reads: 'the message', step: commitStep } : null),
});

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
