#!/usr/bin/env node
// workflow/issue/edit.js: one `gh issue edit <N>... --repo <owner/name>` on a repo in reach
// (lib.js), with `--add-label`, `--remove-label` and `--body` (the new body read whole from
// stdin, as `--body-file -`), at least one of the three. Every line of its own is `issue-edit:`
// on stderr. Run from inside the caller's repo:
//   workkit issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--body]

const { issueVerb, VALUE, SWITCH } = require('./lib');
const { numbersOf } = require('../public/lib');

const main = issueVerb({
  verb: 'edit',
  usage: 'usage: workkit issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--body], the body on stdin with --body',
  undone: 'no issue was edited',
  flags: { '--add-label': VALUE, '--remove-label': VALUE, '--body': SWITCH },
  plan: ({ slug, words, given }) => {
    const numbers = numbersOf(words);
    if (!numbers?.length || Object.keys(given).length === 0) return null;
    return {
      reads: given['--body'] ? 'the body' : null,
      piped: true,
      args: () => [
        'issue', 'edit', ...numbers, '--repo', slug,
        ...(given['--add-label'] === undefined ? [] : ['--add-label', given['--add-label']]),
        ...(given['--remove-label'] === undefined ? [] : ['--remove-label', given['--remove-label']]),
        ...(given['--body'] ? ['--body-file', '-'] : []),
      ],
      done: `edited ${slug}#${numbers.join(', #')}`,
    };
  },
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
