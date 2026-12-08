#!/usr/bin/env node
// The ship's commit: what is staged, committed with the message read whole from
// stdin (`git commit -F -`), git's output passed through, so git's own hooks judge
// it as any commit. It stages nothing, and refuses a blank message and a repo that
// has not opted in (verbMain). Every line of its own is `ship-commit:` on stderr.
// Run from inside the repo:
//   workkit ship commit <<'EOF' ... EOF

const { headSha, gitIn } = require('../lib/git');
const { verbMain } = require('../lib/verb');
const { endOf } = require('../lib/say');
const { withStdinFile } = require('../lib/stdin');

/** The message <text> committed in <root>: 0, or 1 with git's end said. */
const commitStep = (root, text, say) => {
  const res = withStdinFile(text, (fd) => gitIn(root, ['commit', '-F', '-'], { stdio: [fd, 'inherit', 'inherit'] }));
  if (res.status !== 0) {
    say(`git commit ${endOf(res)}, so nothing was committed`);
    return 1;
  }
  say(`committed ${headSha(root)}`);
  return 0;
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
