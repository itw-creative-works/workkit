/**
 * hooks/mods/triggers.js: the one home of every owner word that starts a
 * workflow step (docs/hooks.md § Owner words), and of the repo names that
 * grant a new issue or pull request on another repo, each read on one path by `wordsIn`: its bare
 * line counts with no model asked, and any other mention goes to the reader
 * (owner-reader.js) through the seam the caller hands in.
 */

import { lowered } from './text.js';
import { escaped } from './test-reminder.js';

/** The most one message orders of one word. */
export const MAX_ORDERS = 9;

// The word whole: no letter, digit, `-` or `/` on either side (`pre-push`, `commit/ship`, `shipped`).
const whole = (word) => String.raw`(?<![a-z0-9/-])${word}(?![a-z0-9/-])`;

// "release" as the ship word, never right after a whole "no " or "skip ": `no release` is the ship's own opt-out.
const RELEASE = String.raw`(?<!(?<![a-z0-9/-])(?:no|skip) )release`;

/**
 * An entry's `alone` pattern: a line holding only one of `words`, maybe with
 * one closing mark of `marks`, and a line opening with one of the slash
 * `commands`, whatever follows it.
 * @param {string[]} words the words whose bare line counts
 * @param {string} marks the closing marks a bare line may take
 * @param {string[]} commands the slash commands, without their `/`
 * @returns {RegExp}
 */
function aloneLine(words, marks, commands) {
  const alone = [String.raw`^\s*(?:${words.join('|')})[${marks}]?\s*$`];
  if (commands.length) alone.push(String.raw`^\s*/(?:${commands.join('|')})(?=\s|$)`);
  return new RegExp(alone.join('|'), 'm');
}

/**
 * An order word from one or more spellings, each a pattern: `ship`'s are
 * "ship" and "release", never "release" right after a whole "no " or "skip "
 * (RELEASE). `mention`, any of them whole
 * anywhere; `alone`, a line holding only one of them, maybe with a closing `.`
 * or `!`, or one of its `commands` first on its line; `unanswered` 0, since an
 * order nobody could read orders nothing.
 * @param {string[]} words its spellings, lowered, each a regex source
 * @param {string[]} [commands] its slash commands, without their `/`
 * @returns {{mention: RegExp, alone: RegExp, unanswered: 0}}
 */
function orderWord(words, commands = []) {
  return { mention: new RegExp(whole(`(?:${words.join('|')})`), 'm'), alone: aloneLine(words, '.!', commands), unanswered: 0 };
}

/**
 * A reminder word: `mention` as given; `alone`, a line holding only one of
 * `words`, maybe with one closing mark of `marks`, or one of its `commands`
 * first on its line; `unanswered` 1, since a reminder nobody could read still
 * fires.
 * @param {RegExp} mention the tripwire
 * @param {string[]} words the words whose bare line counts
 * @param {{marks?: string, commands?: string[]}} [shape]
 * @returns {{mention: RegExp, alone: RegExp, unanswered: 1}}
 */
function reminderWord(mention, words, { marks = '.!?', commands = [] } = {}) {
  return { mention, alone: aloneLine(words, marks, commands), unanswered: 1 };
}

/**
 * The owner's own misspellings, by the word they misspell, taken from his past messages: each is one
 * more spelling of its word, a mention where the word is, and alone on its line where the word is.
 */
export const TYPOS = {
  ship: ['sihp', 'shuip', 'sghip', 'sphip', 'realease'],
  commit: ['ocmmit', 'cmmit', 'sommit'],
  file: ['fiel', 'fiule'],
  pass: ['apss', 'passs'],
  compact: ['comapct', 'cpmact', 'comact', 'coapct', 'copact', 'cpmapct', 'comoact', 'checkppint'],
  continue: ['contnue', 'contonue', 'cotninue', 'contninue', 'contoniue', 'contineu', 'contine', 'conitnue', 'cntinue', 'contiinue', 'contiue', 'cotnineu', 'continnue', 'conrinue', 'cpontinue', 'contnunue', 'comtinue', 'cotnine'],
  batch: ['bathc', 'abtch', 'batc'],
};

const PASS = ['pass', ...TYPOS.pass];

/**
 * Every owner word, by name, in the table's order. The order words `file`,
 * `ship`, `commit`, `push` and `triage` open a grant (owner-pass.js); the
 * reminder words `pass` (workflow:pass), `compact` (docs:checkpoint, and the
 * repos pass's `checkpoint`) and `issue` (workflow:feature) hand the agent a reminder.
 */
export const TRIGGERS = {
  file: orderWord(['file', ...TYPOS.file]),
  // "release" is read as "ship": the whole flow, as the workflow:next line names its steps.
  ship: orderWord(['ship', RELEASE, ...TYPOS.ship], ['workkit:ship', 'ship']),
  commit: orderWord(['commit', ...TYPOS.commit]),
  push: orderWord(['push']),
  triage: orderWord(['triage'], ['workkit:triage', 'triage']),
  // "pass?" by itself is a question, so it goes to the reader.
  pass: reminderWord(new RegExp(whole(`(?:${PASS.join('|')})`), 'm'), PASS, { marks: '.!' }),
  // `compact` is a substring on purpose (`compaction`, `/compact`), `checkpoint` a whole word; `context`
  // fires only beside a follower on its own line, each bounded by a non-letter.
  compact: reminderWord(new RegExp(String.raw`compact|${TYPOS.compact.join('|')}|${whole('checkpoint')}|(clear|close|leave) (the|this) chat|new chat|fresh session|start over|context.*(^|[^a-z\n])(full|low|running out|window)([^a-z]|$)|(running out of|out of|low on) context`, 'm'), ['compact', 'checkpoint', ...TYPOS.compact], { commands: ['compact', 'workkit:checkpoint', 'checkpoint'] }),
  // `#N`, a whole-word queue phrase (`presume` is not `resume`), or a bare 2 to 4 digits. `go` and `batch`
  // are wide on purpose: the reader judges them. A go line (`go`, `go 2 3`) is a bare line, so a batch's go
  // loads the feature skill.
  issue: reminderWord(new RegExp(String.raw`#[0-9]+|(^|[^a-z])(work on|work the|do issue|the issues|next issue|continue|resume|${TYPOS.continue.join('|')}|keep going|next one|go|batch|${TYPOS.batch.join('|')}|lets do|let's do|finish up|task list|the queue|open items|the board)([^a-z]|$)|(^|[^a-z0-9])[0-9]{2,4}([^a-z0-9]|$)`, 'm'), ['continue', 'resume', ...TYPOS.continue, 'go(?: +[0-9]+)*']),
};

/** The order words, the entries an unread message orders nothing of, in the table's order: each opens a grant (owner-pass.js). */
export const ORDER_WORDS = Object.keys(TRIGGERS).filter((name) => TRIGGERS[name].unanswered === 0);

/**
 * A count of 0 for every word of the table, in its order.
 * @returns {Record<string, number>}
 */
export function zeroCounts() {
  return Object.fromEntries(Object.keys(TRIGGERS).map((word) => [word, 0]));
}

// A read's lists with nothing in them, fresh each call: no word refused, no repo granted, no line answered or guessed.
const nothingSaid = () => ({ noes: [], repos: [], approved: [], refused: [], guessed: [] });

// A block wrapped in a tag pair, `<name ...>` through its `</name>` in any
// letter case, holding no opening of its own name: a paste or any other text
// the owner did not type, innermost first. A tag with no closing pair stays.
const WRAPPED = /<([A-Za-z][A-Za-z0-9_.:-]*)(?:\s[^>]*)?>(?:(?!<\1[\s>])[\s\S])*?<\/\1\s*>/gi;

// The owner's own text, every wrapped block taken out, the innermost first
// until nothing changes; null where that leaves nothing (an empty prompt, a paste alone).
function ownText(prompt) {
  if (!prompt) return null;
  let own;
  let left = String(prompt);
  do {
    own = left;
    left = own.replace(WRAPPED, '');
  } while (left !== own);
  return own.trim() === '' ? null : own;
}

// The owner's text as every pattern reads it: ASCII letters lowered and a
// curly apostrophe as a straight one.
function readable(own) {
  return lowered(own.replaceAll('’', "'"));
}

/**
 * The repo names a line can grant (docs/hooks.md § Owner words): `bare`, each
 * name only one entry holds, as a whole word; `slug`, any `owner/<name>` of
 * every entry's name, so a name two entries share still grants in slug form.
 * @param {Array<{name: string}>} names repoNames' entries (optin.js)
 * @returns {{mention: function(string): string[], only: function(string): string[]|null}}
 *   the names a line mentions, as written (lowered), and those of a line holding only names, else null
 */
function repoMatcher(names) {
  const all = [...new Set(names.map(({ name }) => name))];
  const bare = all.filter((name) => names.filter((entry) => entry.name === name).length === 1);
  const slug = all.length ? String.raw`(?<![a-z0-9._/-])[a-z0-9-]+/(?:${all.map(escaped).join('|')})(?![a-z0-9/-])` : null;
  const word = bare.length ? whole(`(?:${bare.map(escaped).join('|')})`) : null;
  const found = new RegExp([slug, word].filter(Boolean).join('|') || '(?!)', 'g');
  const mention = (line) => [...line.matchAll(found)].map((m) => m[0]);
  const only = (line) => {
    const tokens = line.trim().replace(/[.!]$/, '').split(/[\s,]+/).filter((t) => t !== '' && t !== 'and');
    return tokens.length > 0 && tokens.every((t) => mention(t).join('') === t) ? tokens : null;
  };
  return { mention, only };
}

/**
 * What the owner's own text (wrapped blocks out) asks for: each word's count, the order words it says no to, and
 * the repo names it grants (`repos`, as written, lowered). A bare line (`alone`, or names only) counts its word or
 * grants its names with no model; any other mention goes to `read` once, the whole text. An answer joins the bare
 * counts (the higher), a no zeroing its word, its repos the bare names; no answer gives each asked word its
 * `unanswered` count at least (`guessed`, the words counted for that alone), the bare names alone. A `skip` word
 * is 0. Any `open` line sends every message with text of his own to the reader, whose `approved` and `refused` alone answer them.
 * @param {string} prompt the owner's prompt, '' for one that is not his (promptWords in register.js judges whose it is)
 * @param {function} read the reader's seam (ownerReader), `(prompt, words, repoNames, open)`; `skip` the words left out
 * @param {Array<{name: string, dir: string}>} [names] the repo names (repoNames in optin.js), `open` openLines' (owner-pass.js)
 * @returns {Promise<{counts: Record<string, number>, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[], outcome: string, why?: string}>}
 */
export async function wordsIn(prompt, read, skip = [], names = [], open = []) {
  const counts = zeroCounts();
  const nothing = nothingSaid();
  const own = ownText(prompt);
  if (own === null) return { ...nothing, counts, outcome: 'none' };
  const live = Object.keys(TRIGGERS).filter((word) => !skip.includes(word));
  const repo = repoMatcher(names);
  const mentioned = new Set();
  const named = new Set();
  const granted = new Set();
  let bare = false;
  for (const line of readable(own).split(/\r?\n/)) {
    const alone = live.find((word) => TRIGGERS[word].alone.test(line));
    const only = alone ? null : repo.only(line);
    if (alone) counts[alone] = Math.min(counts[alone] + 1, MAX_ORDERS);
    else if (only) for (const name of only) granted.add(name);
    else {
      for (const word of live) if (TRIGGERS[word].mention.test(line)) mentioned.add(word);
      for (const name of repo.mention(line)) named.add(name);
    }
    bare ||= Boolean(alone || only);
  }
  const asked = [...named].filter((name) => !granted.has(name));
  if (mentioned.size === 0 && asked.length === 0 && open.length === 0) {
    return { ...nothing, counts, repos: [...granted], outcome: bare ? 'bare' : 'none' };
  }
  const words = live.filter((word) => mentioned.has(word));
  const answer = await read(own, words, asked, open);
  if ('why' in answer) {
    const guessed = words.filter((word) => counts[word] < TRIGGERS[word].unanswered);
    for (const word of guessed) counts[word] = TRIGGERS[word].unanswered;
    return { ...nothing, counts, repos: [...granted], guessed, outcome: 'unanswered', why: answer.why };
  }
  for (const word of words) counts[word] = Math.max(counts[word], answer.counts[word]);
  // A no wins over a bare line and over a count alike.
  for (const word of answer.noes) counts[word] = 0;
  for (const name of answer.repos) if (asked.includes(name)) granted.add(name);
  const { noes, approved, refused } = answer;
  return { ...nothing, counts, noes, repos: [...granted], approved, refused, outcome: 'read' };
}

/**
 * The read a blocked command's grant note gives, in wordsIn's shape: a count of 1 for each pass it opens
 * (grantPasses in grant.js), 0 for every other word, nothing else said, its outcome `grant`, which writes
 * the ship pass alone (promptEdits in markers.js).
 * @param {Array<'commit'|'push'>} grants the passes the note opens
 * @returns {{counts: Record<string, number>, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[], outcome: string}}
 */
export function grantRead(grants) {
  const counts = { ...zeroCounts(), ...Object.fromEntries(grants.map((word) => [word, 1])) };
  return { ...nothingSaid(), counts, outcome: 'grant' };
}

/**
 * A read's verdict for the prompt's safety:owner-pass line in the hooks log:
 * `none`; `bare: <words>` (each word counted, then each repo granted);
 * `read: <word>=<n> ...` (each word asked about, its final count, then
 * `repos=<names>` when any was granted, `approved` when any ask was, `refused` when any open line was);
 * `unanswered (<why>): <words>` (each word asked about). Every list is in the table's order; `why` is kept on one line.
 * @param {{counts: Record<string, number>, outcome: string, repos: string[], approved: string[], refused: string[], why?: string}} said wordsIn's result
 * @param {string[]} asked the words the reader was asked about
 * @returns {string}
 */
export function wordsVerdict(said, asked) {
  const { repos } = said;
  if (said.outcome === 'none') return 'none';
  if (said.outcome === 'bare') return `bare: ${[...Object.keys(TRIGGERS).filter((word) => said.counts[word] > 0), ...repos].join(', ')}`;
  if (said.outcome === 'read') {
    const answered = ['approved', 'refused'].filter((list) => said[list].length > 0);
    return `read: ${[...asked.map((word) => `${word}=${said.counts[word]}`), ...(repos.length ? [`repos=${repos.join(',')}`] : []), ...answered].join(' ')}`;
  }
  return `unanswered (${String(said.why).replace(/\s+/g, ' ').trim()}): ${asked.join(', ')}`;
}
