#!/usr/bin/env node
// The ship's close: one issues read of every named issue, then each still open is closed with the shipped
// comment, one closed already is passed over, then ONE `gh issue edit` takes off
// the work labels the closed ones carry, none when they carry none; an issue whose
// close failed keeps its labels. It refuses in a repo that has not opted in (verbMain).
// Every line of its own is `ship-close:` on stderr. Run from inside the repo:
//   workkit ship close <x.y.z|sha> <N>...

const { SHA_RE } = require('../lib/git');
const { verbMain } = require('../lib/verb');
const {
  runGh, ghSaid, ghIssues, issueReadFailed, numbersOf,
} = require('../public/lib');
const { isSemver } = require('./semver');

const USAGE = 'usage: workkit ship close <x.y.z|sha> <N>...';
const WORK_LABELS = ['status:complete', 'status:qa', 'status:building', 'agent:claimed'];

/**
 * The shipped comment for <given>, a version (a leading `v` dropped) or a sha;
 * null when it is neither.
 * @param {string} given
 * @returns {string|null}
 */
const commentOf = (given) => {
  const version = given.replace(/^v/, '');
  if (isSemver(version)) return `Shipped in v${version}: see CHANGELOG [${version}].`;
  if (SHA_RE.test(given)) return `Shipped in ${given.slice(0, 7)}: see CHANGELOG [Unreleased].`;
  return null;
};

/**
 * Each issue's state and label names, all read in one issues read (ghIssues), or
 * `{ error }`, the read's cause, by number.
 * @param {string} root
 * @param {Array<number|string>} numbers
 * @returns {Promise<Map<number|string, {state: string, labels: string[]}|{error: string}>>}
 */
const statesOf = async (root, numbers) => new Map((await ghIssues(numbers, 'state,labels', root)).map(({ number, error, state, labels }) => [
  number, error === undefined ? { state: String(state), labels: labels.map((label) => label.name) } : { error },
]));

/**
 * Close issue <n> unless it is closed already (its `view`, statesOf's), saying which.
 * @returns {string[]|null} the labels of an issue that ends closed, null for one that does not
 */
const closeOne = (root, n, view, comment, say) => {
  if ('error' in view) {
    say(`#${n} was not closed: ${issueReadFailed(view.error)}`);
    return null;
  }
  if (view.state === 'CLOSED') {
    say(`#${n} was closed already`);
    return view.labels;
  }
  const res = runGh(['issue', 'close', n, '--comment', comment], { cwd: root });
  if (!res.ok) {
    say(`#${n} was not closed: ${ghSaid(res)}`);
    return null;
  }
  say(`closed #${n}`);
  return view.labels;
};

/** Each issue closed once, however often it is named, then one edit taking off the work labels they carry. */
const closeAll = async (root, comment, named, say) => {
  const numbers = [...new Set(named)];
  const views = await statesOf(root, numbers);
  const ended = numbers.map((n) => ({ n, labels: closeOne(root, n, views.get(n), comment, say) })).filter(({ labels }) => labels !== null);
  if (ended.length === 0) return 1;
  const carried = WORK_LABELS.filter((label) => ended.some(({ labels }) => labels.includes(label)));
  const closed = ended.map(({ n }) => n);
  if (carried.length > 0) {
    const edit = runGh(['issue', 'edit', ...closed, '--remove-label', carried.join(',')], { cwd: root });
    if (!edit.ok) {
      say(`the work labels were not taken off ${closed.map((n) => `#${n}`).join(', ')}: ${ghSaid(edit)}`);
      return 1;
    }
  }
  return closed.length === numbers.length ? 0 : 1;
};

const main = verbMain({
  who: 'ship-close',
  usage: USAGE,
  undone: 'no issue was closed',
  plan: ([given = '', ...rest]) => {
    const comment = commentOf(given);
    const numbers = numbersOf(rest);
    if (comment === null || numbers === null || numbers.length === 0) return null;
    return { step: (root, text, say) => closeAll(root, comment, numbers, say) };
  },
});

if (require.main === module) {
  Promise.resolve(main(process.argv.slice(2))).then((code) => { process.exitCode = code; });
}
