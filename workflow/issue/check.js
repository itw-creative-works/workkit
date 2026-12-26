#!/usr/bin/env node
// workflow/issue/check.js: the open issues of a repo in reach (lib.js) that are not in the issue format, or those of
// the ones named: one `#<N> [<status>]: <what it misses>` line each on stdout, then the count, writing nothing. An
// issue at `status:specced` is asked for the whole format, any other for the headings due at filing (dueAtRest).
// Every line of its own is `issue-check:` on stderr. Run from inside the caller's repo:
//   workkit issue check <owner/name> [<N>...]

const { issueVerb } = require('./lib');
const {
  PublicError, runGh, ghJson, ghIssues, numbersOf, outLine,
} = require('../public/lib');
const { stageListArgv } = require('../../hooks/mods/gh.js');
const { statusWords } = require('../../hooks/mods/proof.js');
const { misses, dueAtRest } = require('../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js');

const UNDONE = 'no issue was checked';

/**
 * The issues to judge: the named ones in one issues read, a closed one left out, else every open one.
 * @returns {Promise<object[]>} each `{ number, title, body, labels }`, or `{ number, error }` for one gh could not read
 * @throws {PublicError} gh's refusal of the list
 */
const issuesToJudge = async (slug, numbers, root) => {
  if (numbers.length === 0) return ghJson(runGh, stageListArgv(null, { repo: slug, fields: 'number,title,body,labels' }).slice(1), root);
  const read = await ghIssues([...new Set(numbers)], 'state,title,body,labels', root, slug);
  return read.filter(({ state, error }) => error !== undefined || state === 'OPEN');
};

/** The verb's own run. */
const check = async (slug, numbers, root, say) => {
  let issues;
  try {
    issues = await issuesToJudge(slug, numbers, root);
  } catch (err) {
    if (!(err instanceof PublicError)) throw err;
    say(`${err.message}, so ${UNDONE}`);
    return 1;
  }
  const read = issues.filter(({ error }) => error === undefined);
  for (const { number, error } of issues) if (error !== undefined) say(`could not read #${number} (${error}), so it was not checked`);
  const listed = read
    .map((issue) => ({ ...issue, status: statusWords(issue.labels)[0] }))
    .map((issue) => ({ ...issue, missed: misses(issue, dueAtRest(issue.status)) }))
    .filter(({ missed }) => missed.length > 0)
    .sort((a, b) => a.number - b.number);
  for (const { number, status = 'unlabeled', missed } of listed) outLine(`#${number} [${status}]: ${missed.join('; ')}`);
  outLine(`not in the issue format: ${listed.length} of ${read.length} open on ${slug}`);
  return listed.length > 0 || read.length < issues.length ? 1 : 0;
};

const main = issueVerb({
  verb: 'check',
  usage: 'usage: workkit issue check <owner/name> [<N>...]',
  undone: UNDONE,
  flags: {},
  plan: ({ slug, words }) => {
    const numbers = numbersOf(words);
    return numbers === null ? null : { reads: null, own: (root, say) => check(slug, numbers, root, say) };
  },
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
