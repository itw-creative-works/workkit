#!/usr/bin/env node
// workflow/issue/comment.js: a comment on an issue of a repo in reach (lib.js), the body read
// whole from stdin and posted as `gh issue comment <N> --repo <owner/name> --body-file -`.
// Every line of its own is `issue-comment:` on stderr. Run from inside the caller's repo:
//   workkit issue comment <owner/name> <N> <<'EOF' ... EOF

const { issueVerb } = require('./lib');
const { numbersOf } = require('../public/lib');

const main = issueVerb({
  verb: 'comment',
  usage: 'usage: workkit issue comment <owner/name> <N>, the body on stdin',
  undone: 'nothing was posted',
  flags: {},
  plan: ({ slug, words }) => {
    const numbers = numbersOf(words);
    return numbers?.length !== 1 ? null : {
      reads: 'the body',
      piped: true,
      args: () => ['issue', 'comment', numbers[0], '--repo', slug, '--body-file', '-'],
      done: `commented on ${slug}#${numbers[0]}`,
    };
  },
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
