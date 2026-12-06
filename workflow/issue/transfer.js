#!/usr/bin/env node
// workflow/issue/transfer.js: an issue moved between two repos in reach (lib.js), both checked,
// as `gh issue transfer <N> <destination> --repo <owner/name>`, gh's URL of the moved issue on
// stdout; no stdin is read. Every line of its own is `issue-transfer:` on stderr. Run from inside
// the caller's repo:
//   workkit issue transfer <owner/name> <N> <owner/name>

const { issueVerb } = require('./lib');
const { SLUG_RE, numbersOf } = require('../public/lib');

const main = issueVerb({
  verb: 'transfer',
  usage: 'usage: workkit issue transfer <owner/name> <N> <owner/name>',
  undone: 'no issue was moved',
  flags: {},
  plan: ({ slug, words }) => {
    const [number, dest, ...rest] = words;
    const numbers = numbersOf([number]);
    if (!numbers || dest === undefined || !SLUG_RE.test(dest) || rest.length > 0) return null;
    return {
      reads: null,
      piped: false,
      reach: [dest],
      args: () => ['issue', 'transfer', numbers[0], dest, '--repo', slug],
      done: `moved ${slug}#${numbers[0]} to ${dest}`,
    };
  },
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
