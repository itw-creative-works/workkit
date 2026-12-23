// workflow/ship/close.js: the ship's close, a library of the ship program (ship.js):
// one issues read of every shipped issue, then each still open is closed with the
// shipped comment, one closed already is passed over, then ONE `gh issue edit` takes
// off the work labels the closed ones carry, none when they carry none; an issue
// whose close failed keeps its labels. A shipped version then closes the paired
// public issues as `workkit public close` does.
// Usage: const { closeShipped } = require('./close');

const {
  runGh, ghSaid, ghIssues, issueReadFailed, PublicError,
} = require('../public/lib');
const { close: publicClose } = require('../public/close');
const { isSemver } = require('./semver');
const { BUILDING } = require('../../hooks/mods/gh.js');
const { andList } = require('../../hooks/mods/text.js');

const WORK_LABELS = ['status:complete', 'status:qa', BUILDING, 'agent:claimed'];

/**
 * The shipped comment for <given>, a version or a sha.
 * @param {string} given
 * @returns {string}
 */
const commentOf = (given) => (isSemver(given)
  ? `Shipped in v${given}: see CHANGELOG [${given}].`
  : `Shipped in ${given.slice(0, 7)}: see CHANGELOG [Unreleased].`);

/**
 * Each issue's state and label names, all read in one issues read (ghIssues), or
 * `{ error }`, the read's cause, by number.
 * @param {string} root
 * @param {string[]} numbers
 * @returns {Promise<Map<string, {state: string, labels: string[]}|{error: string}>>}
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

/** Each issue closed once, then one edit taking off the work labels they carry: 0, or 1 with why said. */
const closeAll = async (root, comment, numbers, say) => {
  const views = await statesOf(root, numbers);
  const ended = numbers.map((n) => ({ n, labels: closeOne(root, n, views.get(n), comment, say) })).filter(({ labels }) => labels !== null);
  if (ended.length === 0) return 1;
  const carried = WORK_LABELS.filter((label) => ended.some(({ labels }) => labels.includes(label)));
  const closed = ended.map(({ n }) => n);
  if (carried.length > 0) {
    const edit = runGh(['issue', 'edit', ...closed, '--remove-label', carried.join(',')], { cwd: root });
    if (!edit.ok) {
      say(`the work labels were not taken off ${andList(closed.map((n) => `#${n}`))}: ${ghSaid(edit)}`);
      return 1;
    }
  }
  return closed.length === numbers.length ? 0 : 1;
};

/**
 * The shipped issues closed with <given>, then, for a version, their paired public
 * issues; a public issue left open is its warning line, never a stop.
 * @param {string} root - the repo root
 * @param {string} given - the version the run released, else the work commit's sha
 * @param {string[]} numbers - the issues the ship completes, each once
 * @param {function(string): void} say - the ship's line
 * @returns {Promise<number>} 0, or 1 when an issue was not closed, said
 */
const closeShipped = async (root, given, numbers, say) => {
  const code = await closeAll(root, commentOf(given), numbers, say);
  if (code !== 0 || !isSemver(given)) return code;
  try {
    publicClose({ args: [given, ...numbers], cwd: root });
  } catch (err) {
    if (!(err instanceof PublicError)) throw err;
    say(`the public issues were not closed: ${err.message}`);
  }
  return 0;
};

module.exports = { closeShipped };
