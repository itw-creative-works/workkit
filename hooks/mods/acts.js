/**
 * hooks/mods/acts.js: the one table of the owner's words (ACTS), an entry for each word of his that opens an act and for
 * each grant no word of his names: how he writes it, what it means, what it opens, how long it lasts and what a no to it
 * takes. Every reader, guard and ship step takes a word's rules from its entry, so a new word is one entry
 * (docs/hooks.md § Owner words). It reads nothing but the ship's stages and the text rules, so any file may load it.
 */

import { STAGES } from './stages.js';
import { wholeWord } from './text.js';

/** The grant for every stage but the deploy: a ship he keeps the deploy out of, and the steps before a deploy he orders. */
export const SHIP_NO_DEPLOY = 'ship:no-deploy';

/** The grant an `agent:ok` commit opens in its repo, his ship given in advance, but the deploy. */
export const AGENT_OK = 'agent:ok';

const SHIP_TYPOS = ['sihp', 'shuip', 'sghip', 'sphip', 'realease'];
const COMPACT_TYPOS = ['comapct', 'cpmact', 'comact', 'coapct', 'copact', 'cpmapct', 'comoact', 'checkppint'];
const CONTINUE_TYPOS = ['contnue', 'contonue', 'cotninue', 'contninue', 'contoniue', 'contineu', 'contine', 'conitnue', 'cntinue', 'contiinue', 'contiue', 'cotnineu', 'continnue', 'conrinue', 'cpontinue', 'contnunue', 'comtinue', 'cotnine'];
const BATCH_TYPOS = ['bathc', 'abtch', 'batc'];

// The words that make a new issue or pull request, each only beside one.
const MAKES = ['file', 'open', 'create', 'make', 'move', 'transfer'];
const ITEMS = 'issues?|pull requests?|prs?';

const NO_DEPLOY = STAGES.filter((stage) => stage !== 'deploy');
// Words that order the same with a question mark after them ("continue?").
const orAsked = (words) => words.map((word) => String.raw`${word}\??`);

/**
 * What an entry says nothing of. How he writes it: `words` and `typos` (regex sources), slash `commands`, `hint` (what sends
 * a message to the reader in their place), `beside` (what a common word needs near it), `ordered` (his own word opens it),
 * `answers` (what he says of its item in a yes's place). What it means: `means(target)`, his message's meaning with none,
 * `counts` (the word the reader counts it under), `once` (what one order covers), `unheard` (what a mention nobody read counts),
 * `half` (the other half of one request). What it opens: its `pass`, its `line` there (`word`, `target`, `both`, else that text),
 * the acts it `covers`, `where` its step's new issues are open (`reach`, `here`), the entries written `with` it, what its run
 * `never` lets out. How long: `lasts` (`run`, `ship`, `message`), what an ask is counted `per`, whether one is held at a time
 * (`single`), the label whose `flip` uses it. A no: `no`, whose grants it takes (`own`, `pass`), `without`, what it turns into when
 * he keeps out what that one never holds. `target`, what a question names it for: what it `is`, `what` the rules call it, whether
 * it `must` be named, and the words a question names the act `by` where they are none of his own.
 */
const DEFAULTS = {
  words: [], typos: [], commands: [], hint: null, beside: /^/, ordered: false, answers: [],
  counts: null, once: null, unheard: 0, half: null,
  pass: 'marks', line: 'word', covers: [], where: null, with: [], never: [],
  lasts: 'run', per: null, single: true, flip: null,
  no: 'own', without: null, target: null,
};

const ENTRIES = {
  file: {
    words: ['file'], typos: ['fiel', 'fiule'], ordered: true, means: () => 'file an issue', half: 'create',
    pass: 'findings', covers: ['file'], per: 'issue', single: false, target: { is: 'repo' },
  },
  ship: {
    words: ['ship', 'release'], typos: SHIP_TYPOS, commands: ['workkit:ship', 'ship'], ordered: true,
    // "release" right after a whole "no " or "skip " is the ship's own opt-out, no mention of a ship.
    hint: new RegExp(wholeWord(['ship', `(?<!${wholeWord('no|skip')} )release`, ...SHIP_TYPOS].join('|')), 'm'),
    means: () => 'ship or release (a release or a publish)', once: 'the whole release',
    pass: 'ship', covers: STAGES, where: 'here', with: ['shipping'], lasts: 'ship', no: 'pass', without: SHIP_NO_DEPLOY, target: { is: 'repo' },
  },
  [SHIP_NO_DEPLOY]: {
    words: ['ship', 'release'], means: () => 'ship or release (a release or a publish), with no deploy', counts: 'ship',
    pass: 'ship', covers: NO_DEPLOY, where: 'here', with: ['shipping'], never: ['deploy'], lasts: 'ship', no: 'pass', target: { is: 'repo' },
  },
  [AGENT_OK]: {
    means: () => 'ship work whose issues he marked agent:ok, with no deploy',
    pass: 'ship', line: 'both', covers: NO_DEPLOY, where: 'here', never: ['deploy'], lasts: 'ship',
  },
  commit: {
    words: ['commit'], typos: ['ocmmit', 'cmmit', 'sommit'], ordered: true, means: () => 'make a git commit',
    pass: 'ship', covers: ['commit'], with: ['shipping'], never: ['deploy'], per: 'repo', no: 'pass', target: { is: 'repo' },
  },
  push: {
    words: ['push'], ordered: true, means: () => 'git push',
    pass: 'ship', covers: ['push'], with: ['shipping'], never: ['deploy'], per: 'repo', no: 'pass', target: { is: 'repo' },
  },
  deploy: {
    // Any form of the word is a hint ("deployment", "no-deploy"): a no in a form nobody read would deploy against him.
    words: ['deploy'], hint: /deploy/m, ordered: true, means: () => 'deploy to production', once: 'the whole run',
    pass: 'ship', covers: ['deploy'], with: [SHIP_NO_DEPLOY, 'shipping'], target: { is: 'repo' },
  },
  create: {
    // The repo he names opens it, whatever word he orders the item with.
    words: MAKES, beside: new RegExp(String.raw`\b(?:${ITEMS})\b`, 'i'),
    hint: new RegExp(`^(?=.*${wholeWord(MAKES.join('|'))}).*${wholeWord(ITEMS)}`, 'm'),
    means: (target) => `make a new issue or pull request in ${target}`, half: 'file',
    pass: 'repos', line: 'target', covers: ['create'], per: 'issue', single: false,
    target: { is: 'another', what: 'another repo: a pull request, or an issue moved there', must: true },
  },
  triage: {
    words: ['triage'], commands: ['workkit:triage', 'triage'], ordered: true,
    means: () => 'run triage now, sorting the captured notes and findings into issues', once: 'the whole drain',
    pass: 'repos', where: 'reach', lasts: 'message',
  },
  pass: {
    words: ['pass'], typos: ['apss', 'passs'], ordered: true, unheard: 1,
    answers: ['pass', 'passes', 'passed', 'works', 'looks good', 'looks great', 'look good', 'look great'],
    means: (target) => (target === undefined ? 'the person says an item passed their check' : `record that ${target} passed the person's check`),
    line: 'both', covers: ['pass'], flip: 'status:complete', target: { is: 'issue', by: [] },
  },
  checkpoint: {
    words: orAsked(['compact', 'checkpoint']), typos: orAsked(COMPACT_TYPOS), commands: ['compact', 'workkit:checkpoint', 'checkpoint'], ordered: true,
    // `compact` is a substring on purpose (`compaction`); `context` only beside a word of its running out, on its line.
    hint: new RegExp(String.raw`compact|${COMPACT_TYPOS.join('|')}|${wholeWord('checkpoint')}|(clear|close|leave) (the|this) chat|new chat|fresh session|start over|context.*(^|[^a-z\n])(full|low|running out|window)([^a-z]|$)|(running out of|out of|low on) context`, 'm'),
    means: () => 'the person compacts, clears or leaves this chat now, asks for a checkpoint now, or asks whether it is safe to do so now', counts: 'compact', unheard: 1,
    pass: 'repos', where: 'reach', lasts: 'message', target: { by: [] },
  },
  go: {
    // A go line names its batches ("go 2 3"). `go` and `batch` are wide hints on purpose, and so is a bare number.
    words: orAsked(['continue', 'resume', 'go(?: +[0-9]+)*']), typos: orAsked(CONTINUE_TYPOS), beside: /\bbatch|#\d/i, ordered: true,
    hint: new RegExp(String.raw`#[0-9]+|(^|[^a-z])(work on|work the|do issue|the issues|next issue|continue|resume|${CONTINUE_TYPOS.join('|')}|keep going|next one|go|batch|${BATCH_TYPOS.join('|')}|lets do|let's do|finish up|task list|the queue|open items|the board)([^a-z]|$)|(^|[^a-z0-9])[0-9]{2,4}([^a-z0-9]|$)`, 'm'),
    means: (target) => {
      if (target === undefined) return 'the person tells the agent to work on an issue, to go on with the queue, or gives the go on a batch';
      return target.includes('#') ? `start building ${target}` : 'start building a batch';
    },
    counts: 'issue', unheard: 1, line: 'both', covers: ['go'], flip: 'status:building',
    target: { is: 'work', what: 'an issue (app#12), or a numbered batch (3)', must: true, by: ['go', 'start', 'build'] },
  },
  // Its line in the repos pass is `ship` too: there it opens the ship's own new issues, and no ship.
  shipping: { means: () => 'file what the ship needs on the repo being shipped', pass: 'repos', line: 'ship', where: 'here', lasts: 'message' },
  repo: {
    words: ['create', 'make'], beside: /\brepo/i, means: (target) => `create the repo ${target}`,
    line: 'both', lasts: 'message', target: { is: 'name', what: 'of that name (owner/name)', must: true },
  },
  enable: { words: ['enable'], means: (target) => `enable workkit in ${target}`, line: 'both', lasts: 'message', target: { is: 'here', what: 'a repo, or here', must: true } },
  reply: {
    words: ['post', 'reply'], beside: /#\d/, means: (target) => `post a public reply on ${target}`,
    line: 'both', lasts: 'message', target: { is: 'issue', what: 'an issue (app#12)', must: true },
  },
  cap: {
    words: ['raise'], beside: /\bbatch\.max/i, means: (target) => `raise ${target}`,
    line: 'both', lasts: 'message', target: { is: 'setting', what: 'batch.maxBatches or batch.maxSize', must: true },
  },
  site: { words: ['publish'], beside: /\bdashboard\b/i, means: () => 'publish the dashboard', line: 'both', lasts: 'message' },
};

/** Every word of his that opens an act, and every grant no word of his names, each with every value of DEFAULTS. */
export const ACTS = Object.fromEntries(Object.entries(ENTRIES).map(([name, entry]) => [name, { ...DEFAULTS, counts: name, ...entry }]));

const named = (is) => Object.keys(ACTS).filter((name) => is(ACTS[name], name));

/** The words of his an unread message orders nothing of, in the table's order: each opens a grant. */
export const ORDER_WORDS = named(({ ordered, unheard }) => ordered && unheard === 0);

/** The words that remind the agent of a step, as the reader counts them: a mention nobody read counts for each. */
export const REMINDERS = named(({ unheard }) => unheard > 0).map((name) => ACTS[name].counts);

/**
 * Whether an act is a word of his that orders a whole ship: its grant covers each repo until its ship ended there.
 * @param {string} act the act (ACTS)
 * @returns {boolean}
 */
export const ordersShip = (act) => ACTS[act].ordered && ACTS[act].lasts === 'ship';

/** The order words one message orders at most once: each whose entry names what its one order covers. */
export const ONCE = ORDER_WORDS.filter((word) => ACTS[word].once !== null);

/** The acts git's own hooks judge, commit-msg a commit and pre-push a push: each good for one repo at a time. */
export const GIT_ACTS = named(({ per }) => per === 'repo');

/**
 * Every pass, by name: `triggers`, the order words whose grants it holds until something uses them, and `keepsEmpty`,
 * whether its empty file means something a missing one does not: an empty ship pass refuses where a missing one stands
 * safety:ship-guard down.
 */
export const PASSES = Object.fromEntries([...new Set(Object.values(ACTS).map(({ pass }) => pass))].map((pass) => [pass, {
  triggers: ORDER_WORDS.filter((word) => ACTS[word].pass === pass && ACTS[word].lasts !== 'message'), keepsEmpty: pass === 'ship',
}]));

/**
 * The word of his an act counts as: `ship` for one with no deploy, `issue` for a go, else its own name; undefined for no act.
 * @param {string} act the act (ACTS)
 * @returns {string|undefined}
 */
export const wordOf = (act) => ACTS[act]?.counts;

/**
 * The entries whose grant opens an act, in the table's order.
 * @param {string} act the act: a stage of the ship (STAGES), `file`, `create`, `go` or `pass`
 * @returns {string[]}
 */
export const coveredBy = (act) => named(({ covers }) => covers.includes(act));

/**
 * The line a pass holds an act's grant in.
 * @param {string} act the act (ACTS)
 * @param {string} [target] what it is for, where its line holds that
 * @returns {string}
 */
export function lineOf(act, target) {
  const { line } = ACTS[act];
  if (line === 'both') return `${act} ${target}`;
  if (line === 'target') return target;
  return line === 'word' ? act : line;
}

/**
 * The act whose grant a pass's line is, the way lineOf writes it; null for any other line, an ask or a record.
 * @param {string} line one line of a pass
 * @returns {string|null}
 */
export function actOf(line) {
  const [word] = line.split(' ', 1);
  const isBare = word === line;
  if (Object.hasOwn(ACTS, word)) return ACTS[word].line === (isBare ? 'word' : 'both') ? word : null;
  return isBare && /^[^\s/]+\/[^\s/]+$/.test(line) ? named((entry) => entry.line === 'target')[0] : null;
}
