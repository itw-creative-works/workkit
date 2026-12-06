#!/usr/bin/env node
// The ship's commit: what is staged, committed with the message read whole from
// stdin (`git commit -F -`), git's output passed through, so git's own hooks judge
// it as any commit. It stages nothing and refuses in a repo that has not opted in.
// Every line of its own is `ship-commit:` on stderr. Run from inside the repo:
//   workkit ship commit <<'EOF' ... EOF

const { repoRoot, headSha, gitIn } = require('../lib/git');
const { participatingRoot } = require('../lib/settings');
const { sayAs, endOf } = require('../lib/say');
const { stdinText, withStdinFile } = require('../lib/stdin');

const USAGE = 'usage: workkit ship commit, the message on stdin';

const say = sayAs('ship-commit');

const main = (argv) => {
  if (argv.length !== 0) {
    say(USAGE);
    return 2;
  }
  const message = stdinText();
  if (message === undefined) {
    say('the message goes on stdin, as a quoted here-doc; nothing was committed');
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), 'nothing was committed', say);
  if (root === null) return 1;

  const res = withStdinFile(message, (fd) => gitIn(root, ['commit', '-F', '-'], { stdio: [fd, 'inherit', 'inherit'] }));
  if (res.status !== 0) {
    say(`git commit ${endOf(res)}, so nothing was committed`);
    return 1;
  }
  say(`committed ${headSha(root)}`);
  return 0;
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
