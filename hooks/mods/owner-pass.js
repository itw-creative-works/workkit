/**
 * hooks/mods/owner-pass.js: safety:owner-pass. The session passes the owner's
 * order words open, as text only: what each pass file (passPath in markers.js)
 * takes for what an owner prompt said (wordsIn in triggers.js), the stamp of
 * each owner message beside them, and the edits
 * the guards and the ship program make to it through editPass in markers.js
 * (docs/hooks.md § safety:owner-pass). A pass whose empty file means nothing
 * (the findings pass) has no file while it holds nothing.
 */

import { ghRepoIsHere } from './optin.js';

/**
 * Every pass, by name: the order words whose grants it holds (`triggers`), and
 * whether an empty pass file means something a missing one does not
 * (`keepsEmpty`): an empty ship pass refuses where a missing one stands
 * safety:ship-guard down.
 */
export const PASSES = {
  findings: { triggers: ['file'], keepsEmpty: false },
  ship: { triggers: ['ship', 'commit', 'push'], keepsEmpty: true },
  // The agent's asks, each held until he answers it; a slug line for each yes of his and each repo he named, held
  // until a creation uses it (spendRepo) or he takes it back; and one message's cross-repo step words (reposLines).
  repos: { triggers: [], keepsEmpty: false },
};

/**
 * The stamp of the owner message after the one `held` stamps (passStampPath in markers.js): its count
 * plus one, so a give-back can tell the passes of a newer message from its own; none, or a text that is
 * no count, starts at 1.
 * @param {string|null} held the stamp file's text, null where there is none
 * @returns {string}
 */
export const nextStamp = (held) => String((Number.parseInt(String(held ?? ''), 10) || 0) + 1);

/** What a ship pass's line for a repo whose ship has ended starts with, the root after it. */
export const SHIPPED = 'shipped ';

/**
 * A pass's lines, blank ones dropped; null or empty text holds none.
 * @param {string|null} held the pass's text
 * @returns {string[]}
 */
export const linesOf = (held) => String(held ?? '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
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

/** What a repos pass's line for an ask awaiting the owner's answer starts with, the slug and the ask after it. */
export const ASK = 'ask ';

/** The repos pass's step words, each held for one owner message, in their order. */
export const STEPS = ['triage', 'checkpoint', 'ship'];

/**
 * The lines of a repos pass that wait on the owner or on a creation, in their order: each ask he has not
 * answered (askText) and each grant nothing used yet, a slug line. A step word is none.
 * @param {string|null} held the repos pass's text
 * @returns {Array<{line: string, slug: string, what: string|null}>} the whole line, its repo, and an ask's text, null for a grant
 */
export function openLines(held) {
  return linesOf(held).filter((line) => !STEPS.includes(line)).map((line) => {
    if (!line.startsWith(ASK)) return { line, slug: line, what: null };
    const [slug, ...what] = line.slice(ASK.length).trim().split(/\s+/);
    return { line, slug, what: what.join(' ') };
  });
}

/**
 * A repos pass's text once the agent asked to make a new issue or pull request on `slug` (`workkit issue ask`):
 * its `ask <slug> <what>` line added beside any earlier ask, since one ask opens one creation; the same ask
 * again, its repo in any letter case, is held once.
 * @param {string|null} held the repos pass's text
 * @param {string} slug the repo, owner/name
 * @param {string} what what the agent wants to do there, one line
 * @returns {string}
 */
export function askText(held, slug, what) {
  const asked = what.replace(/\s+/g, ' ').trim();
  const lines = linesOf(held);
  if (openLines(held).some((ask) => ghRepoIsHere(ask.slug, slug) && ask.what === asked)) return textOf(lines);
  return textOf([...lines, `${ASK}${slug} ${asked}`]);
}

// The held open lines (openLines) the prompt neither refused nor approved, then a slug line for each approved
// ask, then one for each named repo no approved ask gave one, then the prompt's step words, each from a bare
// line or an answered read, never a reader outage's count (`guessed`). An answer is matched on its whole
// line, one for one, so one naming a line the pass does not hold changes nothing.
function reposLines(held, said) {
  const open = openLines(held);
  const kept = [...said.refused, ...said.approved].reduce((lines, line) => without(lines, line), open.map(({ line }) => line));
  const granted = open.filter(({ line }) => said.approved.includes(line)).map(({ slug }) => slug);
  for (const slug of said.repos) {
    if (!granted.some((line) => ghRepoIsHere(slug, line))) granted.push(slug);
  }
  const heard = (word) => said.counts[word] > 0 && !said.guessed.includes(word);
  const steps = { triage: heard('triage'), checkpoint: heard('compact'), ship: PASSES.ship.triggers.some(heard) };
  return [...kept, ...granted, ...STEPS.filter((step) => steps[step])];
}

/**
 * The text a pass file takes for what an owner prompt said: a no to any of
 * the pass's words drops every line; each order adds its line once per count,
 * `ship` held once at most, and a `ship` order drops every `shipped` line;
 * held lines come first, in their order. Nothing said gives the held text.
 * The repos pass's lines are reposLines'. A pass that keeps no empty file (PASSES'
 * `keepsEmpty`) holding no line before or after the prompt gives null.
 * @param {'findings'|'ship'|'repos'} pass the pass (PASSES)
 * @param {string|null} held the file's text now, null where there is no file
 * @param {{counts: object, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[]}} said wordsIn's (triggers.js), `repos` the granted slugs
 * @returns {string|null} the text, or null where the prompt writes no file
 */
export function passText(pass, held, said) {
  const { triggers, keepsEmpty } = PASSES[pass];
  let lines;
  if (pass === 'repos') lines = reposLines(held, said);
  else lines = triggers.some((word) => said.noes.includes(word)) ? [] : linesOf(held);
  for (const word of triggers) {
    const count = said.counts[word];
    if (count === 0) continue;
    if (word === 'ship') lines = withLine(lines.filter((line) => !line.startsWith(SHIPPED)), 'ship');
    else lines = [...lines, ...Array(count).fill(word)];
  }
  if (!keepsEmpty && lines.length === 0 && linesOf(held).length === 0) return null;
  return textOf(lines);
}

/**
 * The ship pass's text for a blocked command's grant note (grantRead in triggers.js): each word it grants
 * added once, and not at all where the pass already holds it, so one allowed call stays one grant beside
 * the owner's own order for it; held lines first, in their order.
 * @param {string|null} held the ship pass's text, null where there is no file
 * @param {{counts: object}} said grantRead's read
 * @returns {string}
 */
export function grantText(held, said) {
  return textOf(PASSES.ship.triggers.filter((word) => said.counts[word] > 0).reduce(withLine, linesOf(held)));
}

/**
 * The grant in a ship pass that lets a commit or a push in the repo at
 * `root` through: `ship` while it covers that repo (shipCovers), else the
 * call's own word where the pass holds it, else none.
 * @param {string|null} held the ship pass's text
 * @param {'commit'|'push'} kind the call
 * @param {string} root the repo root (repoRoot in workflow/lib/git.js)
 * @returns {'ship'|'commit'|'push'|null}
 */
export function grantFor(held, kind, root) {
  if (shipCovers(held, root)) return 'ship';
  return linesOf(held).includes(kind) ? kind : null;
}

/**
 * Whether a ship pass's `ship` covers the repo at `root`: the pass holds
 * `ship` and no `shipped <root>` line.
 * @param {string|null} held the ship pass's text
 * @param {string} root the repo root (repoRoot in workflow/lib/git.js)
 * @returns {boolean}
 */
export function shipCovers(held, root) {
  const lines = linesOf(held);
  return lines.includes('ship') && !lines.includes(`${SHIPPED}${root}`);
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
 * A pass's text with one grant of a one-time word given back, spend undone: one line of it added.
 * @param {string|null} held the pass's text, null where there is no file
 * @param {string} word the word given back (`file`, or a repos pass's slug)
 * @returns {string}
 */
export function giveBack(held, word) {
  return textOf([...linesOf(held), word]);
}

/**
 * A repos pass's text with one creation on `slug` used up: one line of the slug, any letter case,
 * removed (spend); an ask or a word is no such line.
 * @param {string|null} held the repos pass's text
 * @param {string} slug the repo the creation landed on, owner/name
 * @returns {string}
 */
export function spendRepo(held, slug) {
  const granted = linesOf(held).find((line) => ghRepoIsHere(slug, line));
  return granted === undefined ? textOf(linesOf(held)) : spend(held, granted);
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
