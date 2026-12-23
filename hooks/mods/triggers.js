/**
 * hooks/mods/triggers.js: the one home of every owner word that starts a
 * workflow step (docs/hooks.md § Owner words), and of the repo names that
 * grant a new issue or pull request on another repo, each read on one path by `wordsIn`: its bare
 * line counts with no model asked, and any other mention goes to the reader
 * (owner-reader.js) through the seam the caller hands in.
 */

import {
  ACTS, MAX_ORDERS, NONE, askOf, keepsOffDeploy, letterOf, pushesLive, questionOf, wordOf,
} from './asks.js';
import { unwrapped } from './frame.js';
import { SHIP_NO_DEPLOY } from './stages.js';
import {
  WORD_END, escapeRegex, lowered, wholeWord,
} from './text.js';

// "release" as the ship word, never right after a whole "no " or "skip ": `no release` is the ship's own opt-out.
const RELEASE = String.raw`(?<!${wholeWord('no|skip')} )release`;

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
  return { mention: new RegExp(wholeWord(words.join('|')), 'm'), alone: aloneLine(words, '.!', commands), unanswered: 0 };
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
 * `ship`, `commit`, `push`, `deploy` and `triage` open a grant (owner-pass.js); the
 * reminder words `pass` (workflow:pass), `compact` (docs:checkpoint, and the
 * repos pass's `checkpoint`) and `issue` (workflow:feature) hand the agent a reminder.
 */
export const TRIGGERS = {
  file: orderWord(['file', ...TYPOS.file]),
  // "release" is read as "ship": the whole flow, as the workflow:next line names its steps.
  ship: orderWord(['ship', RELEASE, ...TYPOS.ship], ['workkit:ship', 'ship']),
  commit: orderWord(['commit', ...TYPOS.commit]),
  push: orderWord(['push']),
  // Any form of the word is a mention, a substring on purpose ("deployment", "redeploy", "no-deploy"): a ship runs the
  // deploy, so a no in a form nobody read would deploy against him (shutsDeploy).
  deploy: { ...orderWord(['deploy']), mention: new RegExp(ACTS.deploy.words.join('|'), 'm') },
  triage: orderWord(['triage'], ['workkit:triage', 'triage']),
  // "pass?" by itself is a question, so it goes to the reader.
  pass: reminderWord(new RegExp(wholeWord(PASS.join('|')), 'm'), PASS, { marks: '.!' }),
  // `compact` is a substring on purpose (`compaction`, `/compact`), `checkpoint` a whole word; `context`
  // fires only beside a follower on its own line, each bounded by a non-letter.
  compact: reminderWord(new RegExp(String.raw`compact|${TYPOS.compact.join('|')}|${wholeWord('checkpoint')}|(clear|close|leave) (the|this) chat|new chat|fresh session|start over|context.*(^|[^a-z\n])(full|low|running out|window)([^a-z]|$)|(running out of|out of|low on) context`, 'm'), ['compact', 'checkpoint', ...TYPOS.compact], { commands: ['compact', 'workkit:checkpoint', 'checkpoint'] }),
  // `#N`, a whole-word queue phrase (`presume` is not `resume`), or a bare 2 to 4 digits. `go` and `batch`
  // are wide on purpose: the reader judges them. A go line (`go`, `go 2 3`) is a bare line, so a batch's go
  // loads the feature skill.
  issue: reminderWord(new RegExp(String.raw`#[0-9]+|(^|[^a-z])(work on|work the|do issue|the issues|next issue|continue|resume|${TYPOS.continue.join('|')}|keep going|next one|go|batch|${TYPOS.batch.join('|')}|lets do|let's do|finish up|task list|the queue|open items|the board)([^a-z]|$)|(^|[^a-z0-9])[0-9]{2,4}([^a-z0-9]|$)`, 'm'), ['continue', 'resume', ...TYPOS.continue, 'go(?: +[0-9]+)*']),
};

/** The order words, the entries an unread message orders nothing of, in the table's order: each opens a grant (owner-pass.js). */
export const ORDER_WORDS = Object.keys(TRIGGERS).filter((name) => TRIGGERS[name].unanswered === 0);

/** The order words one message orders at most once: each whose act names what its one order covers (`once` in ACTS). */
export const ONCE = ORDER_WORDS.filter((word) => ACTS[word].once !== null);

/**
 * A count of 0 for every word of the table, in its order.
 * @returns {Record<string, number>}
 */
export function zeroCounts() {
  return Object.fromEntries(Object.keys(TRIGGERS).map((word) => [word, 0]));
}

// A read's lists with nothing in them, fresh each call: no word refused, no repo granted, no line answered or guessed, and
// the deploy left as it is.
const nothingSaid = () => ({
  noes: [], repos: [], approved: [], refused: [], guessed: [], noDeploy: false,
});

// The owner's own text, every wrapped block taken out (unwrapped in frame.js); null where that leaves nothing (an
// empty prompt, a paste alone).
function ownText(prompt) {
  const own = unwrapped(prompt);
  return own.trim() === '' ? null : own;
}

// The owner's text as every pattern reads it: ASCII letters lowered and a
// curly apostrophe as a straight one.
function readable(own) {
  return lowered(own.replaceAll('’', "'"));
}

// Words beside an order that leave it as it is ("ok ship it now", "commit and push").
const FILLERS = ['', 'and', 'then', 'ok', 'okay', 'please', "let's", 'lets', 'it', 'this', 'that', 'all', 'everything', 'now'];

// A line of the ship pass's words, with nothing beside them but FILLERS, as one line for each; any other line as it is.
function stepLines(line) {
  const steps = line.trim().replace(/[.!]$/, '').split(/[\s,]+/).filter((word) => !FILLERS.includes(word));
  const isStep = (word) => ['commit', 'push', 'ship', 'deploy'].some((name) => TRIGGERS[name].alone.test(word));
  return steps.length > 0 && steps.every((word) => !word.startsWith('/') && isStep(word)) ? steps : [line];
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
  const slug = all.length ? String.raw`(?<![a-z0-9._/-])[a-z0-9-]+/(?:${all.map(escapeRegex).join('|')})${WORD_END}` : null;
  const word = bare.length ? wholeWord(bare.map(escapeRegex).join('|')) : null;
  const found = new RegExp([slug, word].filter(Boolean).join('|') || '(?!)', 'g');
  const mention = (line) => [...line.matchAll(found)].map((m) => m[0]);
  const only = (line) => {
    const tokens = line.trim().replace(/[.!]$/, '').split(/[\s,]+/).filter((t) => t !== '' && t !== 'and');
    return tokens.length > 0 && tokens.every((t) => mention(t).join('') === t) ? tokens : null;
  };
  return { mention, only };
}

// Whether two names are one repo's, either maybe without its owner.
const isOneRepo = (a, b) => {
  const [one, other] = [a, b].map((name) => name.toLowerCase());
  return one === other || one.endsWith(`/${other}`) || other.endsWith(`/${one}`);
};

// What the approved asks count for each word: one for each question and target it was approved in, its count for an act a
// grant of is good for one issue or one repo (ACTS' `per`): a filing for each issue, a commit and a push for each repo.
function askedCounts(asks) {
  const counts = {};
  const isSame = (a, b) => a.act === b.act && a.target === b.target && questionOf(a) === questionOf(b);
  for (const { act, count } of asks.filter((ask, i) => asks.findIndex((each) => isSame(each, ask)) === i)) {
    const word = wordOf(act);
    counts[word] = (counts[word] ?? 0) + (ACTS[act].per === null ? 1 : count);
  }
  return counts;
}

/**
 * Whether a message shuts the deploy (docs/hooks.md § safety:owner-pass, his no to a deploy): he keeps it off (`stay`), or
 * says no to an ask or a grant of it; nobody can tell what he says of it; or it ships and orders no deploy where it says
 * no to a push, or answers a question that leaves the deploy out, or whose deploy he did not approve.
 * @param {{counts: object, noes: string[], approved: string[], refused: string[]}} said its read
 * @param {{isLost: boolean, hasText: boolean}} told whether the reader was asked about the deploy and gave no answer, and
 *   whether any line holds more than order words
 * @param {object[]} open the open lines (openLines in owner-pass.js)
 * @returns {boolean}
 */
function shutsDeploy({
  counts, noes, approved, refused,
}, { isLost, hasText }, open) {
  if (isLost || noes.includes('deploy')) return true;
  const yeses = open.filter(({ line }) => approved.includes(line));
  if (counts.deploy > 0 || yeses.some(({ act }) => act === 'deploy')) return false;
  // An ask of a question he answered with another choice is neither refused nor standing.
  const isPassed = (ask) => yeses.some((yes) => questionOf(yes) === questionOf(ask) && letterOf(yes) !== letterOf(ask));
  const left = open.filter((ask) => !yeses.includes(ask) && !isPassed(ask));
  const deploys = left.filter(({ act }) => act === 'deploy');
  if (hasText && deploys.some(({ line }) => refused.includes(line))) return true;
  // A ship said in order words alone runs the deploy, whatever ask waits.
  if (counts.ship === 0 || !hasText) return false;
  // The asks to ship it answers: each he approved, and each of the newest reply that stands.
  const standing = left.filter(({ when, line }) => when === 'new' && !refused.includes(line));
  const answered = [...yeses, ...standing].filter(({ act }) => wordOf(act) === 'ship');
  const leavesOut = (ship) => ship.act === SHIP_NO_DEPLOY
    || deploys.some((ask) => !ask.isGrant && (yeses.includes(ship) || questionOf(ask) === questionOf(ship)));
  return keepsOffDeploy(noes) || answered.some(leavesOut);
}

/**
 * What the owner's own text (wrapped blocks out) asks for: each word's count, the order words it says no to, and
 * the repo names it grants (`repos`, as written, lowered, one for each new issue there). A bare line (`alone`, or names only) counts its word or
 * grants its names with no model; any other mention, and any text while a line is `open`, goes to `read` once, whole.
 * An answer joins the bare counts (the higher), a no zeroing its word, its repos the bare names neither they nor an approved ask cover; no answer gives each
 * asked word its `unanswered` count at least (`guessed`, those counted for that alone). A `skip` word is 0. An approved ask
 * counts its word too (askedCounts), whatever word he says no to. `noDeploy`: it shuts the deploy (shutsDeploy).
 * @param {string} prompt the owner's prompt, '' for one that is not his (promptWords in register.js judges whose it is)
 * @param {function} read the reader's seam (ownerReader), `(prompt, words, repoNames, open)`; `skip` the words left out
 * @param {Array<{name: string, dir: string}>} [names] the repo names (repoNames in optin.js), `open` openLines' (owner-pass.js)
 * @returns {Promise<{counts: Record<string, number>, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[], noDeploy: boolean, outcome: string, why?: string}>}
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
  let hasText = false;
  for (const line of readable(own).split(/\r?\n/).flatMap(stepLines)) {
    const alone = live.find((word) => TRIGGERS[word].alone.test(line));
    const only = alone ? null : repo.only(line);
    if (alone) counts[alone] = Math.min(counts[alone] + 1, MAX_ORDERS);
    else if (only) for (const name of only) granted.add(name);
    else {
      for (const word of live) if (TRIGGERS[word].mention.test(line)) mentioned.add(word);
      for (const name of repo.mention(line)) named.add(name);
    }
    bare ||= Boolean(alone || only);
    // What follows a command on its line is text of his too ("/ship keep it off prod").
    hasText ||= alone ? /^\s*\/\S+\s+\S/.test(line) : !only && line.trim() !== '';
  }
  // A ship runs the deploy, so any text beside one, said, held or asked for, is read for what it says of the deploy.
  const isShipping = counts.ship + counts.deploy > 0 || mentioned.has('ship') || open.some(({ act }) => wordOf(act) === 'ship');
  if (hasText && isShipping) mentioned.add('deploy');
  const judged = (said, isLost = false) => {
    const noDeploy = shutsDeploy(said, { isLost, hasText }, open);
    if (noDeploy) counts.deploy = 0;
    return { ...said, noDeploy };
  };
  const asked = [...new Set([...granted, ...named])];
  // A `ship` he ordered himself is no line he answers: the word's own no takes it back.
  const answerable = open.filter(({ line, words }) => line !== 'ship' || words !== '');
  if (mentioned.size === 0 && named.size === 0 && answerable.length === 0) {
    return judged({ ...nothing, counts, repos: [...granted], outcome: bare ? 'bare' : 'none' });
  }
  const words = live.filter((word) => mentioned.has(word));
  const answer = await read(own, words, asked, answerable);
  if ('why' in answer) {
    const guessed = words.filter((word) => counts[word] < TRIGGERS[word].unanswered);
    for (const word of guessed) counts[word] = TRIGGERS[word].unanswered;
    return judged({
      ...nothing, counts, repos: [...granted], guessed, outcome: 'unanswered', why: answer.why,
    }, mentioned.has('deploy'));
  }
  for (const word of words) counts[word] = Math.max(counts[word], answer.counts[word]);
  // A no wins over a bare line and over a count alike.
  for (const word of answer.noes) counts[word] = 0;
  // A no to a push to production is one to the deploy alone.
  const isLive = answer.noes.includes('deploy') && pushesLive(own);
  const noes = answer.noes.filter((word) => word !== 'push' || !isLive);
  const { approved, refused } = answer;
  const askedFor = askedCounts(approved.map(askOf).filter(Boolean));
  for (const word of live) counts[word] = Math.min(Math.max(counts[word], askedFor[word] ?? 0), MAX_ORDERS);
  // A repo's name alone on its line orders one there at least, so it adds none where a yes or the reader's count gives one.
  const filed = approved.map(askOf).filter((ask) => ask?.act === 'create').map(({ target }) => target);
  const alone = [...granted].filter((name) => ![...filed, ...answer.repos].some((repo) => isOneRepo(name, repo)));
  return judged({
    ...nothing, counts, noes, repos: [...alone, ...answer.repos], approved, refused, outcome: 'read',
  });
}

/**
 * The read a blocked command's grant note gives, in wordsIn's shape: a count of 1 for each pass it opens
 * (grantPasses in grant.js), 0 for every other word, nothing else said, its outcome `grant`, which writes
 * the ship pass alone (promptEdits in owner-pass.js).
 * @param {Array<'commit'|'push'|'deploy'>} grants the passes the note opens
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
