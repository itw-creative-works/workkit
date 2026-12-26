#!/usr/bin/env node
// workflow/issue/create.js: a new issue on a repo in reach (lib.js), the body read whole from
// stdin and filed as `gh issue create --repo <owner/name> --title <title> [--label <labels>]
// --body-file -`, gh's URL of it on stdout. Every line of its own is `issue-create:` on stderr.
// Where the session rule holds, a chat holding no work folder files nothing (safety:work-guard's refusal, lib/work-gate.js).
// Run from inside the caller's repo:
//   workkit issue create <owner/name> --title <title> [--label <labels>] <<'EOF' ... EOF

const { workRefusal } = require('../lib/work-gate');
const { issueVerb, VALUE } = require('./lib');

const main = issueVerb({
  verb: 'create',
  usage: 'usage: workkit issue create <owner/name> --title <title> [--label <labels>], the body on stdin',
  undone: 'no issue was filed',
  flags: { '--title': VALUE, '--label': VALUE },
  plan: ({ slug, words, given }) => (words.length !== 0 || given['--title'] === undefined ? null : {
    reads: 'the body',
    piped: true,
    // Its second parameter is the verb it names, never the body.
    gate: (root) => workRefusal(root),
    args: () => [
      'issue', 'create', '--repo', slug, '--title', given['--title'],
      ...(given['--label'] === undefined ? [] : ['--label', given['--label']]),
      '--body-file', '-',
    ],
    done: `filed on ${slug}`,
  }),
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
