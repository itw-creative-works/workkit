#!/usr/bin/env node
// workflow/issue/edit.js: one `gh issue edit <N>... --repo <owner/name>` on a repo in reach
// (lib.js), with `--add-label`, `--remove-label`, `--title` and `--body` (the new body read whole
// from stdin, as `--body-file -`), at least one of the four; `--title` and `--body` for one issue alone.
// A new text is judged first (rewrite.js), a body with `--read-at`, the `updatedAt` its issue had when it
// was read. Every line of its own is `issue-edit:` on stderr. Run from the caller's repo:
//   workkit issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--title <title>] [--body --read-at <time>]

const { issueVerb, VALUE, SWITCH } = require('./lib');
const { rewriteRefusal } = require('./rewrite');
const {
  PublicError, runGh, ghView, numbersOf,
} = require('../public/lib');

const UNDONE = 'no issue was edited';

const refused = (why) => (why ? `issue-edit: ${why}, so ${UNDONE}` : null);

/**
 * The gate of a new text, rewriteRefusal's, against the issue read again from
 * GitHub, whose url tells a pull request; a title that fits, with no body
 * beside it, needs no read.
 * @returns {function(string, string): (string|null)} `(root, body)` to the refusal's line, or null
 */
const textGate = (slug, number, { title, readAt }) => (root, body) => {
  if (readAt === undefined && rewriteRefusal({ number }, { title }) === null) return null;
  let issue;
  try {
    issue = ghView(runGh, number, 'title,body,labels,updatedAt,url', slug, root);
  } catch (err) {
    if (!(err instanceof PublicError)) throw err;
    return refused(err.message);
  }
  return refused(rewriteRefusal({ ...issue, number }, { title, body, readAt }));
};

const main = issueVerb({
  verb: 'edit',
  usage: 'usage: workkit issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--title <title>] [--body --read-at <time>], the body on stdin with --body',
  undone: UNDONE,
  flags: {
    '--add-label': VALUE, '--remove-label': VALUE, '--title': VALUE, '--body': SWITCH, '--read-at': VALUE,
  },
  plan: ({ slug, words, given }) => {
    const numbers = numbersOf(words);
    if (!numbers?.length || Object.keys(given).length === 0) return null;
    const { '--title': title, '--body': hasBody = false, '--read-at': readAt } = given;
    const isText = title !== undefined || hasBody;
    // The body and the time its issue was read go together, and a text is one issue's own.
    if (hasBody !== (readAt !== undefined) || (isText && numbers.length > 1)) return null;
    return {
      reads: hasBody ? 'the body' : null,
      piped: true,
      ...(isText ? { gate: textGate(slug, numbers[0], { title, readAt }) } : {}),
      args: () => [
        'issue', 'edit', ...numbers, '--repo', slug,
        ...['--add-label', '--remove-label', '--title'].flatMap((flag) => (given[flag] === undefined ? [] : [flag, given[flag]])),
        ...(hasBody ? ['--body-file', '-'] : []),
      ],
      done: `edited ${slug}#${numbers.join(', #')}`,
    };
  },
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
