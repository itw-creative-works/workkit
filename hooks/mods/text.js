/**
 * hooks/mods/text.js: the small text rules the hooks module and the engine's
 * Node files share, one home for both: the mods import it, the engine
 * `require()`s it.
 */

/**
 * The text without its trailing newlines, as a shell's `$(...)` takes a
 * program's output; null or undefined reads as ''.
 * @param {*} text the text
 * @returns {string}
 */
export const chomp = (text) => String(text ?? '').replace(/\n+$/, '');

/**
 * A text with ASCII letters lowered and every other character kept, as
 * `LC_ALL=C tr` folds it.
 * @param {string} text the text
 * @returns {string}
 */
export const lowered = (text) => text.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * A failed program's cause: the first line of its stderr, trimmed, or
 * `fallback` when stderr says nothing.
 * @param {string|Buffer|null|undefined} stderr what the program wrote to stderr
 * @param {string} fallback the cause when stderr says nothing
 * @returns {string}
 */
export const firstErrLine = (stderr, fallback) => String(stderr ?? '').trim().split('\n')[0].trim() || fallback;

/**
 * A failed program's own last word: the last line of its stderr, trimmed, or
 * `fallback` when stderr says nothing.
 * @param {string|Buffer|null|undefined} stderr what the program wrote to stderr
 * @param {string} fallback the cause when stderr says nothing
 * @returns {string}
 */
export const lastErrLine = (stderr, fallback) => String(stderr ?? '').trim().split('\n').pop().trim() || fallback;

/**
 * A text's words, each a run of characters with no whitespace, as a batch's name
 * and description, the CHANGELOG word cap, the version stamp's folders and the
 * tower's port list read them.
 * @param {string} text the text
 * @returns {string[]} [] for blank text
 */
export const wordsOf = (text) => text.split(/\s+/).filter(Boolean);

/**
 * The plural ending a count takes: '' for one, 's' for any other.
 * @param {number} n the count
 * @returns {string}
 */
export const plural = (n) => (n === 1 ? '' : 's');

/**
 * A text's rows, a final newline ending the last row rather than opening one.
 * @param {string} text the text
 * @returns {string[]}
 */
export function rowsOf(text) {
  const rows = text === '' ? [] : text.split('\n');
  if (rows.at(-1) === '') rows.pop();
  return rows;
}

/**
 * The stderr line of a run failed because its output passed the limit a run
 * keeps: the engine's `run` and the real machine's (workflow/lib/io.js) both say it.
 * @param {string} program the program run, as its argv names it
 * @returns {string}
 */
export const outputCut = (program) => `${program}: its output passed the limit a run keeps`;
