#!/usr/bin/env node
// The ship's close: each named issue still open is closed with the shipped
// comment, one closed already is passed over, then ONE `gh issue edit` takes the
// work labels off every closed one; an issue whose close failed keeps its labels.
// It refuses in a repo that has not opted in. Every line of its own is
// `ship-close:` on stderr. Run from inside the repo:
//   workkit ship close <x.y.z|sha> <N>...

const { repoRoot, SHA_RE } = require('../lib/git');
const { participatingRoot } = require('../lib/settings');
const { sayAs, errLine } = require('../lib/say');
const {
  PublicError, runGh, ghView, numbersOf,
} = require('../public/lib');
const { isSemver } = require('./semver');

const USAGE = 'usage: workkit ship close <x.y.z|sha> <N>...';
const WORK_LABELS = 'status:complete,status:qa,status:building,agent:claimed';

const say = sayAs('ship-close');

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

/** gh's first stderr line of a failed runGh call. */
const ghSaid = (res) => errLine(res, 'gh failed');

/**
 * Issue <n>'s state, read through the bounded view (ghView), or `{ failed }`:
 * gh's first stderr line when gh failed, else ghView's own refusal.
 * @returns {{state: string}|{failed: string}}
 */
const stateOf = (root, n) => {
  let last = null;
  const kept = (args, opts) => {
    last = runGh(args, opts);
    return last;
  };
  try {
    return { state: String(ghView(kept, n, 'state', '', root).state) };
  } catch (err) {
    if (!(err instanceof PublicError)) throw err;
    return { failed: last !== null && !last.ok ? ghSaid(last) : err.message };
  }
};

/**
 * Close issue <n> unless it is closed already, saying which.
 * @returns {boolean} whether the issue ends closed
 */
const closeOne = (root, n, comment) => {
  const view = stateOf(root, n);
  if ('failed' in view) {
    say(`#${n} was not closed: ${view.failed}`);
    return false;
  }
  if (view.state === 'CLOSED') {
    say(`#${n} was closed already`);
    return true;
  }
  const res = runGh(['issue', 'close', n, '--comment', comment], { cwd: root });
  if (!res.ok) {
    say(`#${n} was not closed: ${ghSaid(res)}`);
    return false;
  }
  say(`closed #${n}`);
  return true;
};

const main = ([given = '', ...rest]) => {
  const comment = commentOf(given);
  const numbers = numbersOf(rest);
  if (comment === null || numbers === null || numbers.length === 0) {
    say(USAGE);
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), 'no issue was closed', say);
  if (root === null) return 1;

  const closed = numbers.filter((n) => closeOne(root, n, comment));
  if (closed.length === 0) return 1;
  const edit = runGh(['issue', 'edit', ...closed, '--remove-label', WORK_LABELS], { cwd: root });
  if (!edit.ok) {
    say(`the work labels were not taken off ${closed.map((n) => `#${n}`).join(', ')}: ${ghSaid(edit)}`);
    return 1;
  }
  return closed.length === numbers.length ? 0 : 1;
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
