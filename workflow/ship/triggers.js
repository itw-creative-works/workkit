// workflow/ship/triggers.js: two rules over one workflow file, read in Node through
// the kit's one reader of a workflow's keys (checksLeaves): whether its top-level
// `on:` names an event, and whether its dispatch declares an input.
// Shared by the CI watch (ship/watch.js) and the release job (.github/scripts/ci-release.js).
// Usage: const { listensTo, takesInput } = require('./triggers');

const fs = require('fs');
const { escapeRegex } = require('../../hooks/mods/text.js');
const { checksLeaves, splitLeaf, trim } = require('../lib/checks-leaves');

/**
 * The file's leaves (checksLeaves), each as its path's keys and its value, or
 * null when the file cannot be read.
 * @param {string} file the workflow file
 * @returns {Array<{keys: string[], value: string}> | null}
 */
const leavesOf = (file) => {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  return checksLeaves(text).map(splitLeaf);
};

/** A value with its trailing comment and one pair of quotes taken off. */
const bare = (value) => trim(value.replace(/#.*/s, '')).replace(/^(["'])(.*)\1$/s, '$2');

/**
 * Whether the workflow file's top-level `on:` names the event, in any of its YAML
 * shapes: a scalar, a flow list, a block of keys or items. One nested deeper is not.
 * @param {string} file the workflow file
 * @param {string} event `push`, `pull_request`, `release`...
 * @returns {boolean}
 */
const listensTo = (file, event) => {
  const leaves = leavesOf(file);
  if (!leaves) return false;
  const word = new RegExp(`(^|[^A-Za-z0-9_-])${escapeRegex(event)}([^A-Za-z0-9_-]|$)`);
  return leaves.some(({ keys, value }) => {
    if (keys[0] !== 'on') return false;
    if (keys.length === 1) return word.test(bare(value));
    if (!keys[1].startsWith('[')) return keys[1] === event;
    // An item of an `on:` sequence: the event alone, or the key it opens with.
    return keys.length === 2 ? bare(value) === event : keys[2] === event;
  });
};

/**
 * Whether the workflow file declares the dispatch input, as a key of `inputs:`
 * under `workflow_dispatch:` under the top-level `on:`, each in block style. The
 * same key anywhere else (a step's `with:`, an input's property) never counts.
 * @param {string} file the workflow file
 * @param {string} input the input's name, `tag`...
 * @returns {boolean}
 */
const takesInput = (file, input) => {
  const leaves = leavesOf(file);
  if (!leaves) return false;
  const want = ['on', 'workflow_dispatch', 'inputs', input];
  return leaves.some(({ keys }) => want.every((key, i) => keys[i] === key));
};

module.exports = { listensTo, takesInput };
