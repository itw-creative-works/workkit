/**
 * hooks/mods/owner-pass.js: safety:owner-pass. The session passes the owner's
 * order words open, as text only: what each pass file (passPath in markers.js)
 * takes for what an owner prompt said (ordersIn in triggers.js), and the edits
 * the guards and the cut make to it through editPass in markers.js
 * (docs/hooks.md § safety:owner-pass).
 */

/** Every pass, by name: the order words whose grants it holds. */
export const PASSES = {
  findings: { triggers: ['file'] },
  ship: { triggers: ['ship', 'commit', 'push'] },
};

/** What a ship pass's line for a repo whose ship has ended starts with, the root after it. */
export const SHIPPED = 'shipped ';

// A pass's lines, blank ones dropped; null or empty text holds none.
const linesOf = (held) => String(held ?? '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
const textOf = (lines) => lines.join('\n');
const withLine = (lines, line) => (lines.includes(line) ? lines : [...lines, line]);
// The lines without one of `line`, the first.
const without = (lines, line) => {
  const at = lines.indexOf(line);
  return at === -1 ? lines : lines.toSpliced(at, 1);
};

/**
 * Whether a pass's text holds a line of the word.
 * @param {string|null} held the pass's text
 * @param {string} word the word
 * @returns {boolean}
 */
export const holds = (held, word) => linesOf(held).includes(word);

/**
 * The text a pass file takes for what an owner prompt said: a no to any of
 * the pass's words drops every line; each order adds its line once per count,
 * `ship` held once at most, and a `ship` order drops every `shipped` line;
 * held lines come first, in their order. Nothing said gives the held text.
 * @param {'findings'|'ship'} pass the pass (PASSES)
 * @param {string|null} held the file's text now, null where there is no file
 * @param {{orders: object, noes: string[]}} said what the prompt said (ordersIn in triggers.js)
 * @returns {string}
 */
export function passText(pass, held, said) {
  const { triggers } = PASSES[pass];
  let lines = triggers.some((word) => said.noes.includes(word)) ? [] : linesOf(held);
  for (const word of triggers) {
    const count = said.orders[word];
    if (count === 0) continue;
    if (word === 'ship') lines = withLine(lines.filter((line) => !line.startsWith(SHIPPED)), 'ship');
    else lines = [...lines, ...Array(count).fill(word)];
  }
  return textOf(lines);
}

/**
 * The grant in a ship pass that lets a commit or a push in the repo at
 * `root` through: `ship` while the pass holds it and no `shipped <root>`
 * line, else the call's own word where the pass holds it, else none.
 * @param {string|null} held the ship pass's text
 * @param {'commit'|'push'} kind the call
 * @param {string} root the repo root (repoRoot in workflow/lib/git.js)
 * @returns {'ship'|'commit'|'push'|null}
 */
export function grantFor(held, kind, root) {
  const lines = linesOf(held);
  if (lines.includes('ship') && !lines.includes(`${SHIPPED}${root}`)) return 'ship';
  return lines.includes(kind) ? kind : null;
}

/**
 * A pass's text with one grant of a one-time word used up: one line of it removed.
 * @param {string|null} held the pass's text
 * @param {string} word the word used (`file`, `commit`, `push`)
 * @returns {string}
 */
export function spend(held, word) {
  return textOf(without(linesOf(held), word));
}

/**
 * A ship pass's text once the repo at `root` has finished its ship:
 * `shipped <root>` added once, so `ship` no longer covers that repo; the text
 * unchanged where it holds no `ship` line.
 * @param {string|null} held the ship pass's text
 * @param {string} root the repo root
 * @returns {string|null}
 */
export function endShip(held, root) {
  const lines = linesOf(held);
  if (!lines.includes('ship')) return held;
  return textOf(withLine(lines, `${SHIPPED}${root}`));
}

/**
 * A ship pass's text once an `agent:ok` commit opened a ship in the repo at
 * `root`: `ship` added once and that repo's `shipped` line dropped.
 * @param {string|null} held the ship pass's text
 * @param {string} root the repo root
 * @returns {string}
 */
export function openShip(held, root) {
  return textOf(withLine(without(linesOf(held), `${SHIPPED}${root}`), 'ship'));
}
