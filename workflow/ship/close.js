#!/usr/bin/env node
// The ship's close: each named issue still open is closed with the shipped
// comment, one closed already is passed over, then ONE `gh issue edit` takes off
// the work labels the closed ones carry, none when they carry none; an issue whose
// close failed keeps its labels. It refuses in a repo that has not opted in (verbMain).
// Every line of its own is `ship-close:` on stderr. Run from inside the repo:
//   workkit ship close <x.y.z|sha> <N>...

const { SHA_RE } = require('../lib/git');
const { verbMain } = require('../lib/verb');
const {
  PublicError, runGh, ghSaid, ghView, numbersOf,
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
 * Issue <n>'s state and label names, read through the bounded view (ghView), or
 * `{ failed }`, the view's own error message.
 * @param {string} root
 * @param {number|string} n
 * @returns {{state: string, labels: string[]}|{failed: string}}
 */
const stateOf = (root, n) => {
  try {
    const { state, labels } = ghView(runGh, n, 'state,labels', '', root);
    return { state: String(state), labels: labels.map((label) => label.name) };
  } catch (err) {
    if (!(err instanceof PublicError)) throw err;
    return { failed: err.message };
  }
};

/**
 * Close issue <n> unless it is closed already, saying which.
 * @returns {string[]|null} the labels of an issue that ends closed, null for one that does not
 */
const closeOne = (root, n, comment, say) => {
  const view = stateOf(root, n);
  if ('failed' in view) {
    say(`#${n} was not closed: ${view.failed}`);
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

/** Each issue closed, then one edit taking off the work labels they carry. */
const closeAll = (root, comment, numbers, say) => {
  const ended = numbers.map((n) => ({ n, labels: closeOne(root, n, comment, say) })).filter(({ labels }) => labels !== null);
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
  process.exitCode = main(process.argv.slice(2));
}
