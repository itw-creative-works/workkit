#!/usr/bin/env node
// workflow/issue/close.js: the close of an issue on a repo in reach (lib.js), its closing comment
// read whole from stdin and handed to `gh issue close <N> --repo <owner/name> --comment <it>` as one
// argument, never through a shell, since gh's close has no file form; `--reason "not planned"` or
// `duplicate` and `--duplicate-of <M>` pass on. Every line of its own is `issue-close:` on stderr.
// Run from inside the caller's repo:
//   workkit issue close <owner/name> <N> [--reason "not planned"|duplicate] [--duplicate-of <M>] <<'EOF' ... EOF

const { issueVerb, VALUE } = require('./lib');
const { issueNumberOf, numbersOf } = require('../public/lib');
const { ISSUE_URL } = require('../../hooks/mods/argv.js');

// The reasons the verb takes: `completed` is gh's default, so it is given by none.
const REASONS = ['not planned', 'duplicate'];

// The issue a duplicate points at: `N` or `#N` as `N`, a GitHub issue URL as given; null for any other.
const duplicateOf = (given) => issueNumberOf(given) ?? (ISSUE_URL.exec(given)?.[3] === 'issues' ? given : null);

const main = issueVerb({
  verb: 'close',
  usage: 'usage: workkit issue close <owner/name> <N> [--reason "not planned"|duplicate] [--duplicate-of <M>], the closing comment on stdin',
  undone: 'no issue was closed',
  flags: { '--reason': VALUE, '--duplicate-of': VALUE },
  plan: ({ slug, words, given }) => {
    const numbers = numbersOf(words);
    const reason = given['--reason'];
    const dup = given['--duplicate-of'] === undefined ? undefined : duplicateOf(given['--duplicate-of']);
    if (numbers?.length !== 1 || (reason !== undefined && !REASONS.includes(reason)) || dup === null) return null;
    if (dup !== undefined && reason === 'not planned') return null;
    return {
      reads: 'the closing comment',
      piped: false,
      args: (comment) => [
        'issue', 'close', numbers[0], '--repo', slug, '--comment', comment,
        ...(reason ? ['--reason', reason] : []),
        ...(dup ? ['--duplicate-of', dup] : []),
      ],
      done: `closed ${slug}#${numbers[0]}`,
    };
  },
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
