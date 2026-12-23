/**
 * hooks/mods/asks.js: the agent's asks for the owner's permission, text only: every act an ask can name
 * (ACTS), the questions of a reply and the asks in them (questionsIn, asksIn), and the line a pass file
 * holds an ask in (askLine, askOf). A plain match, no model (docs/hooks.md § safety:owner-pass). The order
 * table (ORDERS) lists what an ask may say, whole; a question that says anything else is none.
 */

import { blocksOf } from './reply-blocks.js';
import { SHIP_NO_DEPLOY } from './stages.js';
import { anyOf, lowered } from './text.js';

const act = (pass, words, means, shape = {}) => ({ pass, words, means, single: true, ends: 'use', beside: /^/, per: null, once: null, ...shape });
const untilMessage = (beside = /^/) => ({ ends: 'message', beside });

/**
 * Every act an ask can name, in order: the `pass` file its ask sits in, the `words` that name it, what it
 * `means` for a target (an order word's one meaning, which both readers' rules read), whether one ask for one target is held at a time (`single`), what its grant
 * `ends` at, its `use` or the owner's next `message`, what has to stand `beside` its word for it to be the act,
 * where the word is a common one, and what one grant of it is good for where an ask is worth its count (`per`): one
 * `issue`, or one `repo`, so an ask is worth one for each issue or each repo it names; null for one grant an ask.
 * An order word one message orders at most once names what its one order covers (`once`, which ONCE in triggers.js
 * and the owner reader's 0-or-1 rule read); null for any other. A ship that leaves its deploy out is an act of its own,
 * named as the line a yes to it writes (SHIP_NO_DEPLOY in stages.js).
 */
export const ACTS = {
  commit: act('ship', ['commit'], () => 'make a git commit', { per: 'repo' }),
  push: act('ship', ['push'], () => 'git push', { per: 'repo' }),
  ship: act('ship', ['ship', 'release'], () => 'ship or release (a release or a publish)', { once: 'the whole release' }),
  [SHIP_NO_DEPLOY]: act('ship', ['ship', 'release'], () => 'ship or release (a release or a publish), with no deploy'),
  deploy: act('ship', ['deploy'], () => 'deploy to production', { once: 'the whole run' }),
  file: act('findings', ['file'], () => 'file an issue', { single: false, per: 'issue' }),
  create: act('repos', ['file', 'open', 'create', 'make', 'move', 'transfer'], (target) => `make a new issue or pull request in ${target}`, { single: false, per: 'issue', beside: /\b(?:issues?|pull requests?|prs?)\b/i }),
  triage: act('repos', ['triage'], () => 'run triage now, sorting the captured notes and findings into issues', { ...untilMessage(), once: 'the whole drain' }),
  go: act('marks', ['go', 'start', 'build'], (target) => (target.includes('#') ? `start building ${target}` : 'start building a batch'), { beside: /\bbatch|#\d/i }),
  pass: act('marks', ['pass', 'passes', 'passed', 'works', 'looks good', 'looks great', 'look good', 'look great'], (target) => `record that ${target} passed the person's check`),
  repo: act('marks', ['create', 'make'], (target) => `create the repo ${target}`, untilMessage(/\brepo/i)),
  enable: act('marks', ['enable'], (target) => `enable workkit in ${target}`, untilMessage()),
  reply: act('marks', ['post', 'reply'], (target) => `post a public reply on ${target}`, untilMessage(/#\d/)),
  cap: act('marks', ['raise'], (target) => `raise ${target}`, untilMessage(/\bbatch\.max/i)),
  site: act('marks', ['publish'], () => 'publish the dashboard', untilMessage(/\bdashboard\b/i)),
};

/** The acts a question asks for by its words, in ACTS' order: every one but a QA pass, which an issue line asks for (asksIn). */
export const ASKED_ACTS = Object.keys(ACTS).filter((name) => name !== 'pass');

// The owner word of each act that is none itself.
const WORD_OF = { [SHIP_NO_DEPLOY]: 'ship', go: 'issue' };

/**
 * The owner word (TRIGGERS in triggers.js) a yes to an act counts, and a no to it refuses: `ship` for a ship that leaves its
 * deploy out, `issue` for a go, else the act's own name, for an act no owner word names too.
 * @param {string} name the act (ACTS)
 * @returns {string}
 */
export const wordOf = (name) => WORD_OF[name] ?? name;

/**
 * Whether the acts a text says no to keep its ship off the deploy: the deploy itself, or a push, whose no may mean production's.
 * @param {string[]} refused the acts (ACTS)
 * @returns {boolean}
 */
export const keepsOffDeploy = (refused) => refused.some((name) => name === 'deploy' || name === 'push');

// What an act's word takes in any of its forms ("pushes", "committing", "deployments"), and told as done ("shipped").
const FORMS = '(?:s|es|ing|ments?|[a-z]ing)?';
const DONE = '[a-z]?e?d';

// Every form of an act's words, as one pattern.
const formsOf = (name) => `(?:${ACTS[name].words.join('|')})${FORMS}`;

// An act told as done ("pushed").
const doneOf = (name) => `(?:${ACTS[name].words.join('|')})${DONE}`;

// An act's words as their -ing form and a word about them open: a final `e` off ("releas").
const stemsOf = (name) => ACTS[name].words.map((word) => word.replace(/e$/, ''));

// Each word of some acts, the act it names ("release" a ship).
const actsByWord = (names) => Object.fromEntries(names.flatMap((name) => ACTS[name].words.map((word) => [word, name])));

/**
 * The words of a no and of a delay, lowered and with no apostrophe, by what each does, for every match that needs some:
 * `no`, a no by itself; `refuse`, what turns down wherever it stands; `deny`, what turns down only the word after it;
 * `hold`, what holds that word back; `later`, what puts off the word before it; `condition`, what an act waits on.
 */
export const NO_WORDS = {
  no: ['no', 'nope', 'nah'],
  refuse: ['dont', 'do not', 'never', 'cancel', 'stop'],
  deny: ['not', 'doesnt', 'wont', 'nothing', 'without', 'skip', 'drop', 'leave'],
  hold: ['hold', 'holding', 'wait', 'waiting'],
  later: ['later', 'not yet', 'not now', 'waits', 'tomorrow', 'maybe'],
  condition: ['if', 'unless', 'when', 'while', 'until', 'till', 'after'],
};

/** The words a recommended choice never opens with: none of them asks for anything, so no plain yes can mean it. */
export const NOT_ASKED = [...NO_WORDS.refuse, ...NO_WORDS.deny, ...NO_WORDS.hold, "don't"];

/** The acts whose question may name the repo by its bare name or a path, which the roster alone can tell is one. */
export const ON_REPO = ['commit', 'push', 'ship', 'deploy'];

/** What an ask's line holds for a field it has none of: no number, no target. */
export const NONE = '-';

/** The target of an ask about the repo the session stands in, until it is recorded by its slug. */
export const HERE = 'here';

/** The most one message orders of one word, whatever the asks he says yes to count. */
export const MAX_ORDERS = 9;

/** The most of an ask's words its line holds, in characters. */
export const WORDS_MAX = 300;

// --- the questions ---

const NUMBER = /^(\*\*)?(\d+(?:\.\d+)*)([.):]?)(\*\*)?([.):]?)\s+/;
// A bold lead with a colon right after it: a label, or a question of the owner's restated; never the agent's question.
const LABEL = /^\*\*(?:(?!\*\*).)*?(?::\s*\*\*|\*\*\s*:)\s*/;
const BOLD_QUESTION = /^\*\*(?:(?!\*\*).)*\?["')\u201d]*\s*\*\*/;
// A text that opens with a bracketed token and no link: the harness's own line, the owner's words after it.
const TOKEN = /^(?:\*\*)?\[[^\]]*\](?!\()/;
const ISSUE_LINE = /^(?:\*\*)?\[([^\s\]]*#\d+)\]\(([^)]*)\)\s*`?\[([^\]]+)\]/;
const ISSUE_LINK = /\[([^\s\]]*#\d+)\]\(([^)]*)\)/g;
/** The shapes of a repo's name, `owner/name` (SLUG) or that or its folder's name (NAME), and of an issue's (ISSUE_ID): regex sources read case-blind. */
export const SLUG = String.raw`[a-z0-9][\w-]*/[\w.-]*[\w-]`;
export const NAME = String.raw`(?:${SLUG}|[a-z0-9][\w.-]*[\w-]|[a-z0-9])`;
export const ISSUE_ID = String.raw`[^\s#]*#\d+`;
const ISSUE_URL = new RegExp(String.raw`github\.com/(${SLUG})/(?:issues|pull)/(\d+)`, 'i');
const CHOICE = /^(?:\*\*)?\(?([a-zA-Z])[.)](?:\*\*)?\s+(.*)$/;
const RECOMMENDED = /\(recommended\)/i;
// What stands over a question that is told or shown, not asked ("You asked: shall I push?", "Example:").
const TELLS = /\b(?:asks?|asked|says?|said|reads?|examples?)\b/i;

// What someone else said, or a text shown: a quotation, and a code span that holds a question.
const SHOWN = [/`[^`]*\?[^`]*`/g, /"[^"]*"/g, /\u201c[^\u201d]*\u201d/g, /(?<![\w'\u2019])'[^']+'(?!\w)/g, /\u2018[^\u2019]*\u2019(?!\w)/g];
const SHOWN_MARK = '\u0001';
// What stands before an issue link's issue in a text the order table reads, so a bare `app#12` is no link.
const LINK_MARK = '\u0002';

const unbold = (text) => text.replaceAll('**', '');
// A text as the owner reads it: each link its words, on one line.
const readAs = (text) => unbold(text).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
// An issue link's issue: its address's `owner/name#N`, else its words.
const issueOf = (words, url) => {
  const at = ISSUE_URL.exec(url);
  return at ? `${at[1]}#${at[2]}` : words;
};
// A text as the matches below read it: what is shown in it masked, letter for letter, so its places stay.
const masked = (text) => SHOWN.reduce((left, shown) => left.replace(shown, (found) => SHOWN_MARK.repeat(found.length)), text);
// A masked text on one line, each issue link its marked issue, any other link its words, a code span the text in it.
const matched = (text) => readAs(text.replace(ISSUE_LINK, (_, words, url) => `${LINK_MARK}${issueOf(words, url)}`)).replaceAll('`', '').replaceAll('\u2019', "'");

// A text's sentences, each `{ raw, plain }`: as written, and masked.
function sentencesOf(text) {
  const plain = masked(text);
  const ends = [...plain.matchAll(/(?<=[.!?]["')\]]*)(?<!\b(?:e\.g|i\.e|etc|vs)\.)\s+/g)];
  const starts = [0, ...ends.map((m) => m.index + m[0].length)];
  return starts.map((at, i) => ({ raw: text.slice(at, ends[i]?.index), plain: plain.slice(at, ends[i]?.index) }));
}

// A block's number, null for none, and the text after it, a bold the number stood in opened again.
// `12 files` and `3.5 seconds` are no number: one has no mark after it, the other opens no bold and no capital.
function leadOf(text) {
  const m = NUMBER.exec(text);
  const rest = m ? text.slice(m[0].length) : text;
  if (!m || !(m[3] || m[5] || (m[2].includes('.') && (m[1] || /^[A-Z`[]/.test(rest))))) return { number: null, rest: text };
  return { number: m[2], rest: m[1] && !m[4] ? `**${rest}` : rest };
}

// A choice: its letter, whether it is the recommended one, its first sentence with the tag left out, as the owner reads it
// (`words`) and masked (`plain`), and the sentences after it, which explain it (`aside`): they add no act, and may say no
// to one or hold it back.
function choiceOfLine([, letter, line]) {
  const text = unbold(line).replace(RECOMMENDED, '').replace(/\s+(?=[.,;:!?])/g, '').trim();
  const [first, ...aside] = sentencesOf(text);
  const end = (part) => part.replace(/[.\s]+$/, '');
  return {
    letter: letter.toLowerCase(), isTagged: RECOMMENDED.test(line), words: readAs(end(first.raw)), plain: end(first.plain), aside,
  };
}
const choiceRead = ({ letter, words }) => ({ letter, words });

// Some sentences as the text around a question holds them: as the owner reads them, each issue link its whole issue.
const toldOf = (sentences) => readAs(sentences.map(({ raw }) => raw).join(' ').replace(ISSUE_LINK, (_, words, url) => issueOf(words, url)));
// What explains a choice, naming its letter; '' for one with nothing after its first sentence.
const explained = ({ letter, aside }) => (aside.length > 0 ? `Answer ${letter} goes on: ${toldOf(aside)}` : '');

// The words a block puts over what stands under it: a heading, a label, a bold line, or a line that ends in a colon.
function titleOf({ isHeading, text }) {
  const { rest } = leadOf(text);
  if (isHeading || /:\s*(?:\*\*)?$/.test(rest) || /^\*\*(?:(?!\*\*).)*[^?*]\*\*$/.test(rest)) return rest;
  return LABEL.exec(rest)?.[0] ?? '';
}

// The questions of one block, `over` the words that stand over it (titleOf): its issue when it is a `[qa]` issue line, then
// each sentence ending in `?`; and `told`, the rest of its text. A numbered item's bold question with text after it is the
// owner's own, answered (`isOwned`), unless choices follow it.
function askedIn(rest, at, isItem, over) {
  const whole = { found: [], owner: null, told: toldOf([{ raw: rest }]) };
  if (TOKEN.test(rest)) return whole;
  const line = ISSUE_LINE.exec(rest);
  const asks = (raw, plain, issue) => ({
    at, words: readAs(raw), plain, choices: [], issue, over: [], aside: [], item: '', isOwned: false, isUntagged: false, isOpen: false,
  });
  const item = line && lowered(line[3]).trim() === 'qa' ? [asks(rest, '', issueOf(line[1], line[2]))] : [];
  const label = LABEL.exec(rest)?.[0] ?? '';
  const titles = [...over, label];
  // "The refusal says:" shows the question after it.
  if (TELLS.test(label) || titles.some((title) => /\bexamples?\b/i.test(title))) return { ...whole, found: item };
  const text = rest.slice(label.length);
  const asked = [];
  const told = [{ raw: unbold(label) }];
  for (const { raw, plain } of sentencesOf(unbold(text))) {
    // "Commit it? Or ship it?" asks one of two, so a yes to it names neither.
    const isOther = asked.length > 0 && /^or\b/i.test(plain);
    if (isOther) asked.at(-1).isOpen = true;
    if (/\?["')]*$/.test(plain.trim())) asked.push({ ...asks(raw, plain, null), over: titles, isOpen: isOther });
    else for (const list of [told, asked.at(-1)?.aside]) list?.push({ raw, plain });
  }
  // The question the lettered choices under the block answer: its bold one, else its last.
  const bold = BOLD_QUESTION.exec(text);
  const owner = (bold ? asked[0] : asked.at(-1)) ?? null;
  if (owner && bold) owner.isOwned = isItem && text.slice(bold[0].length).trim() !== '';
  return { found: [...item, ...asked], owner, told: toldOf(told) };
}

// A reply read whole: its questions, and the number of each item it numbers.
function read(reply) {
  const questions = [];
  // The blocks the one at hand is nested in, then itself: each its indent, the number it stands under, its own title where
  // it has a number, and what it and the blocks under it told so far.
  const items = [];
  const numbers = [];
  let asking = null;
  let choice = null;
  // The heading or the line right above a list, or above a question.
  let lead = '';
  for (const block of blocksOf(reply)) {
    const { indent, text } = block;
    // What sits under a choice explains it.
    if (choice !== null && indent > choice.indent) {
      choice.words.aside.push(...sentencesOf(unbold(text)));
      continue;
    }
    choice = null;
    const lettered = CHOICE.exec(text);
    if (lettered && asking && indent >= asking.indent) {
      choice = { indent, words: choiceOfLine(lettered) };
      asking.owner.choices.push(choice.words);
      continue;
    }
    while (items.length > 0 && items.at(-1).indent >= indent) items.pop();
    const { number, rest } = leadOf(text);
    const over = [lead, ...items.map(({ title }) => title)];
    const title = titleOf(block);
    if (!block.isListed) lead = title;
    const at = number ?? items.at(-1)?.at ?? NONE;
    items.push({ indent, at, title: number === null ? '' : title, told: [] });
    if (number !== null) numbers.push(number);
    if (asking && indent <= asking.indent) asking = null;
    // A recommendation on a line with no letter: which choice a yes means cannot be told.
    if (asking && RECOMMENDED.test(text)) asking.owner.isUntagged = true;
    const { found, owner, told } = askedIn(rest, at, number !== null && !number.includes('.'), over);
    for (const item of items) item.told.push(told);
    for (const question of found) question.item = items[0].told.filter(Boolean).join(' ');
    questions.push(...found);
    if (owner) asking = { indent, owner };
  }
  return { questions: questions.filter(({ isOwned, choices }) => !isOwned || choices.length > 0), numbers };
}

/**
 * Each question of a text: a sentence ending in `?`, the lettered choices nested under it, and every
 * `[qa]` issue line, its `issue` set. A text shown (a code block, a quotation) and a question the owner asked, restated, are none.
 * @param {string} text the agent's words
 * @returns {Array<{at: string, words: string, choices: Array<{letter: string, words: string}>, issue: string|null}>} `at` its
 *   number, NONE for none
 */
export const questionsIn = (text) => read(text).questions.map((each) => ({ at: each.at, words: each.words, choices: each.choices.map(choiceRead), issue: each.issue }));

/**
 * The number of each item and question of a text, in order, one it gives twice there twice.
 * @param {string} text the agent's words
 * @returns {string[]}
 */
export const numbersAt = (text) => read(text).numbers;

// --- the order table: what an ask may say ---

const NUM = String.raw`\d[\d,]*`;
const DETERMINER = `(?:the|this|that|these|those|all|both|${NUM})`;
// A plain word of an object, never one that joins, denies or places.
const PLAIN_WORD = String.raw`(?!(?:${anyOf([...NO_WORDS.condition, ...NO_WORDS.no])}|once|before|not|without|and|or|but|nor|except|only|for|of|in|on|to|at|by|from|with|as|into|than)\b)[a-z0-9](?:[\w.'/-]|,(?=\d))*`;
const PLAIN = String.raw`(?:${PLAIN_WORD}\s+)`;
const FEW = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const THEM = String.raw`(?:all of it|all of them|both of them|everything|(?:the|these|those|all)\s+(?:${NUM}|${FEW.join('|')})|it|this|that|them|these|those|both|all)`;
const VERSION = String.raw`(?:version\s+)?v?\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?`;
const ISSUE = `${LINK_MARK}${ISSUE_ID}`;
const things = (nouns) => String.raw`${DETERMINER}\s+${PLAIN}{0,3}(?:${nouns})`;
// A version and a release are the kit's only with the words that tell which: "the smaller version" is a design.
const EDITION = String.raw`(?:the|this|that)\s+(?:(?:new|next|current|latest|same)\s+)?(?:version|release)`;
const WORK = 'changes?|work|fix(?:es)?|commits?|batch(?:es)?';
// The things each of these acts takes, after "the", "these" or a number.
const NOUNS = {
  commit: `files?|repos?|${WORK}`, push: `files?|branch(?:es)?|repos?|${WORK}`, ship: `files?|branch|repos?|${WORK}`,
  deploy: `branch|repo|site|app|${WORK}`, file: 'issues?|findings?',
};

// A thing of any of these acts, named whole: "it", the changes some words tell, a batch, an issue.
const ANY_THING = String.raw`(?:${THEM}|${DETERMINER}\s+(?:(?:and\s+)?${PLAIN_WORD},?\s+){0,7}(?:${Object.values(NOUNS).join('|')}|bugs?|gaps?)(?:\s+(?:in|from)\s+${PLAIN}{0,3}${PLAIN_WORD})?|batch(?:es)?\s+\d+|${ISSUE})`;

const orders = (name) => () => [{ act: name, target: NONE, count: 1 }];
const one = (name, at = 1) => (m) => [{ act: name, target: m[at].replace(LINK_MARK, ''), count: 1 }];
// The issues or batches a list names, one order each.
const each = (pattern) => (m) => [...m[0].matchAll(pattern)].map(([target]) => ({ act: 'go', target: target.replace(LINK_MARK, ''), count: 1 }));
// A count in words or digits.
function numberIn(word) {
  const few = FEW.indexOf(lowered(word).replace('both', 'two'));
  return few === -1 ? Number(word.replaceAll(',', '')) : few + 2;
}
const COUNT = `(${NUM}|both|${FEW.join('|')})`;
/** How many repos a text counts, the number before its "repos" ("both repos", "all 3 repos"); 1 for none. */
export const reposIn = (text) => numberIn(new RegExp(String.raw`\b${COUNT}\s+(?:of\s+)?(?:[a-z]+\s+)?repos\b`, 'i').exec(text)?.[1] ?? '1');
// How many filings an object asks for: the issues it is filed as ("as one issue", "9 gaps as 3 issues"), else the number
// its things open with, or how many it lists by number; 1 for any other, a number in a name ("the step 7 finding") too.
const countOf = (object) => {
  if (/\bas\s+(?:an?|one)\s/i.test(object)) return 1;
  const filed = new RegExp(`\\bas\\s+${COUNT}\\s+(?:\\S+\\s+)*issues\\b`, 'i').exec(object);
  if (filed) return numberIn(filed[1]);
  const listed = new RegExp(`^\\s*${LISTED}`, 'i').exec(object);
  if (listed) return listed[0].match(/\d+/g).length;
  const first = new RegExp(`^\\s*(?:(?:only|all|the|these|those|other|last|top|new|next|remaining)\\s+)*${COUNT}(?=\\s|$)`, 'i').exec(object);
  return first ? numberIn(first[1]) : 1;
};
const items = (names) => ([object, ...found]) => {
  const target = found.find((each_) => each_ !== undefined);
  return names.filter((name) => name === 'file' || target !== undefined)
    .map((name) => ({ act: name, target: name === 'file' ? NONE : target, count: countOf(object) }));
};

const PLACED = String.raw`\s+(?:on|in|to|at)\s+(?:the\s+)?(${NAME})(?:\s+repo)?`;
// What an issue is for: plain words, so nothing it says can be another order.
const TOPIC = String.raw`(?:\s+(?:for|about)\s+(?:an?\s+)?${PLAIN}{0,5}${PLAIN_WORD})?`;
const ITEMS = String.raw`(?:an?|one|${NUM})\s+${PLAIN}{0,3}(?:issues?|pull requests?|prs?)${TOPIC}`;
const BATCHES = String.raw`batch(?:es)?\s+\d+(?:(?:,|,?\s+and)\s+\d+)*`;
// The batches a commit, a push or a ship takes, a range too.
const SPAN = String.raw`batch(?:es)?\s+\d+(?:(?:,|,?\s+and|\s+to)\s+\d+)*`;
const ISSUES = String.raw`${ISSUE}(?:(?:,|,?\s+and)\s+${ISSUE})*`;
const A_ISSUE = String.raw`(?:an?|one)\s+${PLAIN}{0,3}(?:issue|finding)`;
const LISTED = String.raw`(?:findings?|issues?|items?)\s+\d+(?:(?:,|,?\s+and)\s+\d+)*`;
// An issue's title, quoted: what masks a quotation.
const TITLE = `${SHOWN_MARK}+`;
// What after an act's word puts it off ("commit later").
const LATER = anyOf([...NO_WORDS.later, 'wait']);
// A repo by its bare name, its version after it or not. Only the roster can tell it is one, so it is the order's target.
const A_REPO = String.raw`(?!(?:${LATER})\b)(${NAME})(?:\s+${VERSION})?`;
const IN_HERE = String.raw`(?:here|(?:in|on)\s+this\s+repo)`;

// The rows of an act on one repo, or on two.
const onRepo = (name) => [[A_REPO, one(name)], [String.raw`${A_REPO}\s+and\s+${A_REPO}`, (m) => [...one(name)(m), ...one(name, 2)(m)]]];

// Each order word's objects, tried in turn, and the acts each orders; '' for a word that stands alone.
const ORDERS = {
  commit: [[things(NOUNS.commit), orders('commit')], [String.raw`the\s+(?:docs|rest)|${THEM}|${SPAN}`, orders('commit')], ['', orders('commit')], ...onRepo('commit')],
  push: [[things(NOUNS.push), orders('push')], [String.raw`main|master|commit\s+[0-9a-f]{7,40}|${THEM}|${SPAN}`, orders('push')], ['', orders('push')], ...onRepo('push')],
  ship: [[things(NOUNS.ship), orders('ship')], [String.raw`${EDITION}|${VERSION}|${SPAN}|${THEM}(?:\s+as\s+${VERSION})?`, orders('ship')], ['', orders('ship')], ...onRepo('ship')],
  // "Release it" may be a lock or a port, so the word takes a version, a change or nothing.
  release: [[things('changes?|fix(?:es)?'), orders('ship')], [`${EDITION}|${VERSION}`, orders('ship')], ['', orders('ship')], [String.raw`(${NAME})\s+${VERSION}`, one('ship')]],
  deploy: [[things(NOUNS.deploy), orders('deploy')], [`${EDITION}|${VERSION}|${THEM}`, orders('deploy')], ['', orders('deploy')], [A_REPO, one('deploy')]],
  file: [
    [`(?:(?:${things(NOUNS.file)}|${A_ISSUE})${TOPIC}|${LISTED}|${TITLE}|${THEM})(?:\\s+${IN_HERE}|${PLACED})?`, items(['file', 'create'])],
    // "As an issue" tells the filing from any other, whatever is filed.
    [String.raw`(?:${LISTED}|${DETERMINER}\s+${PLAIN}{0,4}${PLAIN_WORD}|${TITLE}|${THEM})\s+as\s+(?:${A_ISSUE}|${PLAIN}{0,3}issues)(?:\s+${IN_HERE}|${PLACED})?`, items(['file', 'create'])],
  ],
  open: [[`${ITEMS}${PLACED}`, items(['create'])]],
  create: [
    [`${ITEMS}${PLACED}`, items(['create'])],
    [String.raw`(?:(?:an?|the)\s+)?${PLAIN}{0,3}repo(?:sitory)?\s+(${SLUG})`, one('repo')],
  ],
  move: [[String.raw`(?:${ISSUES}|${things(NOUNS.file)})${PLACED}`, items(['create'])]],
  triage: [[things('inbox|issues?|findings?|notes?'), orders('triage')], ['', orders('triage')]],
  go: [[String.raw`(?:(?:on|with)\s+)?${BATCHES}`, each(/\d+/g)], [String.raw`(?:(?:on|with)\s+)?${ISSUES}`, each(new RegExp(ISSUE, 'gi'))]],
  enable: [
    [String.raw`(?:workkit\s+)?(?:${IN_HERE}|this\s+repo)`, () => [{ act: 'enable', target: HERE, count: 1 }]],
    [String.raw`(?:workkit\s+)(?:in|on|for|at)\s+(?:the\s+)?(${NAME})(?:\s+repo)?`, one('enable')],
    // A path with no "workkit in" before it may be a folder, so the roster has to know it.
    [`(${SLUG})`, (m) => one('enable')(m).map((entry) => ({ ...entry, known: entry.target }))],
  ],
  post: [[String.raw`(?:it|(?:the|this|an?)\s+${PLAIN}{0,3}(?:reply|comment|answer))\s+(?:on|to|in)\s+(${ISSUE})`, one('reply')]],
  reply: [[String.raw`(?:on|to|in)\s+(${ISSUE})`, one('reply')]],
  raise: [[String.raw`(batch\.max(?:Batches|Size))(?:\s+to\s+\d+)?`, one('cap')]],
  publish: [[String.raw`(?:the\s+)?dashboard`, orders('site')]],
};
Object.assign(ORDERS, {
  make: ORDERS.create, transfer: ORDERS.move, start: ORDERS.go, build: ORDERS.go,
});

const ENDS = String.raw`(?![\w/#'-]|\.\w)`;
const TABLE = Object.fromEntries(Object.entries(ORDERS).map(([word, rows]) => [word, rows.map(([object, acts]) => ({
  object: new RegExp(object === '' ? `^${ENDS}` : `^(?:\\s+only)?\\s+(?:${object})${ENDS}`, 'i'), acts,
}))]));
// Whether an order names no thing of its own: nothing after the word, or "it".
const IT = new RegExp(`^\\s*(?:${THEM})?$`, 'i');
const WORD = new RegExp(`^(?:run\\s+(?=triage))?(${Object.keys(ORDERS).join('|')})\\b(?!['/-])`, 'i');

// A repo a commit, a push, a ship or a deploy goes to: a path too, until the roster says it is one.
const IN_REPO = new RegExp(String.raw`^\s*(?:to|on|in)\s+(${SLUG})${ENDS}`, 'i');
// The git acts' words (ON_REPO), each the act it names, and any one of them, caught.
const ACT_OF = actsByWord(ON_REPO);
const GIT = `(${Object.keys(ACT_OF).join('|')})`;
// The endings an order may take, each once: "now", where git work goes, what it leaves out, how it is committed.
const LEAVES_OUT = new RegExp(String.raw`^,?\s*(?:with\s+no|without(?:\s+(?:an?|the|any))?)\s+${GIT}${FORMS}${ENDS}`, 'i');
const ENDINGS = [
  new RegExp(String.raw`^,?\s*(?:right\s+)?now${ENDS}`, 'i'),
  new RegExp(String.raw`^\s*(?:to|on|in)\s+(?:(?:the\s+)?(?:main|master|default)(?:\s+branch)?|origin(?:/[\w./-]+)?|production|prod|github|this\s+repo)${ENDS}`, 'i'),
  IN_REPO,
  new RegExp(String.raw`^\s*only${ENDS}`, 'i'),
  // How this kit says a commit closes no issue.
  new RegExp(String.raw`^,?\s*as\s+code\s+only(?:,?\s+with\s+no\s+Fixes\s+lines?)?${ENDS}`, 'i'),
  new RegExp(String.raw`^\s*(?:as|in)\s+(?:one|a\s+single|two|three|${NUM})\s+commits?${ENDS}`, 'i'),
  LEAVES_OUT,
];

// The endings a text opens with: what is left past them, the acts they leave out, and the repo they name.
function endingsOf(text) {
  const out = [];
  let repo = null;
  let left = text;
  const open = [...ENDINGS];
  for (let at = 0; at !== -1;) {
    const current = left;
    at = open.findIndex((ending) => ending.test(current));
    if (at === -1) break;
    const [ending] = open.splice(at, 1);
    const m = ending.exec(left);
    if (ending === LEAVES_OUT) out.push(ACT_OF[lowered(m[1])]);
    if (ending === IN_REPO) [, repo] = m;
    left = left.slice(m[0].length);
  }
  return { left, out, repo };
}

const JOINER = /^(?:,\s*)?(?:and\s+then|and|then)\s+|^,\s+/i;
const isOver = (text) => /^[\s?!.]*$/.test(text);

// An act on a repo with no thing of its own, joined by "and" or a comma, takes the repos the order after it names: "Commit
// and push app and site?" commits both, as it pushes both.
function shared(acts, after) {
  const end = after.findIndex(({ act: name }) => name !== after[0].act);
  const repos = (end === -1 ? after : after.slice(0, end)).map(({ target }) => target).filter((target) => target !== NONE);
  const isOpen = (entry) => ON_REPO.includes(entry.act) && entry.target === NONE && ON_REPO.includes(after[0]?.act);
  return acts.flatMap((entry) => (isOpen(entry) && repos.length > 0 ? repos.map((target) => ({ ...entry, target })) : [entry]));
}

// A text read whole as orders: each order's word, its object and its endings, joined to the next; null for any other text.
function wholeOrders(text) {
  const m = WORD.exec(text);
  if (!m) return null;
  for (const { object, acts } of TABLE[lowered(m[1])]) {
    const found = object.exec(text.slice(m[0].length));
    if (!found) continue;
    const { left, out, repo } = endingsOf(text.slice(m[0].length + found[0].length));
    const ordered = acts(found);
    if (repo !== null && !ordered.every((entry) => ON_REPO.includes(entry.act) && entry.target === NONE)) continue;
    const mine = { acts: ordered.map((entry) => ({ ...entry, target: repo ?? entry.target, isIt: IT.test(found[0]) })), out };
    if (isOver(left)) return mine;
    const joined = JOINER.exec(left.trimStart());
    const next = joined && wholeOrders(left.trimStart().slice(joined[0].length));
    const isShared = found[0] === '' && !/\bthen\b/i.test(joined?.[0] ?? '');
    if (next) return { acts: [...(isShared ? shared(mine.acts, next.acts) : mine.acts), ...next.acts], out: [...out, ...next.out] };
  }
  return null;
}

// --- the acts a question or a choice orders ---

// The one word that may stand before a request, and an asking phrase that opens it.
const LEAD = String.raw`^(?:(?:so|then|now|ok(?:ay)?)\b,?\s+)?`;
const PHRASE = String.raw`(?:(?:do\s+you\s+want|want|would\s+you\s+like)\s+me\s+to|shall\s+i|should\s+i|may\s+i|can\s+i|(?:is\s+it\s+)?ok(?:ay)?\s+(?:for\s+me\s+)?to|go\s+ahead\s+and)`;
const ASKING = new RegExp(String.raw`${LEAD}${PHRASE}\s+(?:go\s+ahead\s+and\s+|now\s+|also\s+)?`, 'i');
const LEADS = new RegExp(LEAD, 'i');

// A sentence past its lead word and its asking phrase, whole where it has none.
function requestIn(plain) {
  const text = matched(plain);
  return text.slice((ASKING.exec(text) ?? LEADS.exec(text))[0].length);
}

// Each act once for each target, at its highest count.
const once = (acts) => acts.filter((entry, i) => acts.findIndex((other) => other.act === entry.act && other.target === entry.target) === i)
  .map((entry) => ({ ...entry, count: Math.max(...acts.filter((other) => other.act === entry.act && other.target === entry.target).map(({ count }) => count)) }));

// Some orders less the acts their words leave `out`, a ship among them marked where that keeps it off its deploy (`noDeploy`).
const leaving = (acts, out) => acts.filter(({ act: name }) => !out.includes(name))
  .map((entry) => (entry.act === 'ship' && keepsOffDeploy(out) ? { ...entry, noDeploy: true } : entry));

// The acts a sentence orders, each `{ act, target, count, isIt, noDeploy }`; none for one the order table does not read whole.
function ordersIn(plain) {
  const whole = wholeOrders(requestIn(plain));
  return whole ? once(leaving(whole.acts, whole.out)) : [];
}

const TURNS_DOWN = `${anyOf([...NO_WORDS.refuse, ...NO_WORDS.deny, ...NO_WORDS.no])}|${String.raw`hold(?:\s+off)?(?:\s+on)?|wait(?:\s+(?:on|with|for))?`}`;

// Whether a text, lowered and its apostrophes out, says no to a word (a pattern), or puts it off: "dont push", "nothing on
// workkit", "hold off on the deploy", "push later".
const isTurnedDown = (text, word) => new RegExp(
  String.raw`\b(?:${TURNS_DOWN})\s+(?:[a-z]+\s+){0,2}${word}(?![\w/-])|(?<![\w/-])${word}(?:\s+[a-z]+){0,2}\s+(?:${LATER})\b|(?<![\w/-])${word}\s*:?\s+(?:${anyOf(NO_WORDS.no)})\b(?!\s+[a-z])`,
).test(text);

/**
 * Whether a text says no to an act, or puts it off: "dont push", "no deploying", "hold off on the deploy", "deploy later".
 * @param {string} text lowered, its apostrophes out
 * @param {string} name the act (ACTS)
 * @returns {boolean}
 */
export const saysNo = (text, name) => isTurnedDown(text, formsOf(name));

// What an act's question may be answered with after a "Yes": all of it, or one of its own things, named with no other word.
const answerOf = (nouns) => new RegExp(String.raw`^(?:${nouns ? String.raw`${DETERMINER}(?:\s+(?:${NUM}|${FEW.join('|')}))?\s+(?:${nouns})|` : ''}${THEM})(?=$|[\s,])`, 'i');
// More of a yes after a "Yes", and how many issues it files ("Yes, as one issue").
const MORE_YES = /^,?\s*(?:please|go\s+ahead|do\s+(?:it|that|them))(?=$|[\s,.!])/i;
const AS_ISSUES = new RegExp(String.raw`^\s*(?:as\s+)?(?:(?:an?|one|a\s+single)\s+issue|${COUNT}\s+issues)(?:\s+for\s+${THEM})?(?=$|[\s,.!])`, 'i');

// What follows a choice's "Yes" without ordering an act itself: nothing, or a thing and endings each of the question's acts
// takes ("Yes, all 4"), as the acts it leaves `out` and the `count` it files; null for anything else. Under two acts or
// more "the commit" may mean that one alone, so it is none.
function yesTail(rest, acts) {
  const names = namesOf(acts);
  const found = names.map((name) => answerOf(names.length > 1 ? NOUNS[name]?.replace('|commits?', '') : NOUNS[name]).exec(rest)?.[0] ?? '');
  const [object = ''] = found.every((each_) => each_ === found[0]) ? found : [];
  const asked = acts.find(({ act: name }) => name === 'create')?.target;
  for (const from of new Set([object.length, 0])) {
    const tail = rest.slice(from).replace(MORE_YES, '');
    const filed = names.join() === 'file' ? AS_ISSUES.exec(tail) : null;
    const left = tail.slice(filed?.[0].length ?? 0);
    const on = new RegExp(`^${PLACED}${ENDS}`, 'i').exec(` ${left.trimStart()}`);
    const ended = endingsOf(on && lowered(on[1]) === lowered(asked ?? '') ? ` ${left.trimStart()}`.slice(on[0].length) : left);
    if (isOver(ended.left) && ended.repo === null) return { out: ended.out, count: filed && (filed[1] ? numberIn(filed[1]) : 1) };
  }
  return null;
}

// What follows a "Yes" that says the word of one of the question's acts again ("Yes, publish it", "Yes, go"): the tail past
// that word (yesTail), and `acts`, the ones the word names; null for anything else.
function againTail(rest, acts) {
  const [word = ''] = /^\w+/.exec(rest) ?? [];
  const isAgain = (name) => [...ACTS[name].words, ...(name === 'triage' ? ['run'] : [])].includes(lowered(word));
  // "Open it" under a filing on a repo is the filing too.
  const isOpened = isAgain('create') && acts.some(({ act: name }) => name === 'create');
  const again = acts.filter(({ act: name }) => isAgain(name) || (name === 'file' && isOpened));
  const tail = again.length > 0 && yesTail(rest.slice(word.length).trimStart(), again);
  return tail ? { ...tail, acts: again } : null;
}

// The acts of some entries, each once, a filing and the repo it is for as one.
const namesOf = (acts) => [...new Set(acts.map(({ act: name }) => name))].filter((name, _, all) => name !== 'create' || !all.includes('file'));

// The acts a choice opening with "Yes" orders, `rest` past it and `acts` the question's: those it names alone, those it
// adds after an "and", the question's for a yes that names none; none where it says anything else.
function yesActs(rest, acts) {
  const added = JOINER.exec(rest);
  if (added) {
    const more = ordersIn(rest.slice(added[0].length));
    return acts.length > 0 && more.length > 0 ? [...acts, ...more] : [];
  }
  const own = ordersIn(rest);
  const tail = own.length > 0 ? null : yesTail(matched(rest), acts) ?? againTail(matched(rest), acts);
  return tail ? leaving(tail.acts ?? acts, tail.out).map((entry) => ({ ...entry, count: tail.count ?? entry.count })) : own;
}

// A choice's orders, its filing on the repo the question names where it names none itself ("Yes, file it"), one count for both.
function placed(own, acts, text) {
  const filing = own.find(({ act: name }) => name === 'file');
  if (!filing || own.some(({ act: name }) => name === 'create') || /\b(?:here|this repo)\b/i.test(text)) return own;
  return [...own, ...acts.filter(({ act: name }) => name === 'create').map((entry) => ({ ...entry, count: filing.count }))];
}

// An order on "it" is on the question's own thing for the same act: its repo ("Ship workkit?", "Yes, ship it") and its count.
function named(entry, acts) {
  const asked = entry.isIt && acts.find((other) => other.act === entry.act);
  return asked ? { ...entry, target: entry.target === NONE ? asked.target : entry.target, count: Math.max(entry.count, asked.count) } : entry;
}

// --- the question around an order ---

// What makes an act wait: a condition, and a time.
const CONDITION = `${anyOf(NO_WORDS.condition)}|${String.raw`once(?!\s+(?:more|again)\b)|as\s+soon\s+as`}`;
const TIMES = String.raw`later|tomorrow|tonight|next\s+(?:week|month|time)|(?:mon|tues|wednes|thurs|fri|satur|sun)day`;
// What holds an act back wherever it stands in a clause: a refusal, a delay, a condition, a part or a step of it alone.
const HOLDS = new RegExp(String.raw`\b(?:(?:${anyOf(NO_WORDS.no)})(?=\s*(?:[.,;:!]|$))|${anyOf([...NO_WORDS.refuse, ...NO_WORDS.later])}|(?:is|are|was|were|does|did|do|wo|would|could|should|has|have)nt|not|only|first|instead|staging|stops|paused|yours|yourself|(?<!\b(?:an?|the)\s(?:\w+\s)?)wait|waiting\s+(?:for|on)|hold|(?:leave|skip|drop|without)\s+(?:it|that|this|them)|${CONDITION}|${TIMES})\b`, 'i');
// What answers the question itself: a yes, a no, or that it is done.
const ANSWERED = new RegExp(String.raw`^(?:(?:${anyOf(NO_WORDS.no)}|yes)(?=\s*(?:[.,;:!]|$))|(?:i\s+(?:already\s+)?did|already)\b)|\b(?:is|are|was|were|its|been)\s+already\s+(?:out|done|live)\b`, 'i');
// A clause about an act: the act its subject is, past a word that turns it down. The word its subject opens with names the
// act: a git act's stem (stemsOf, so "releas" reads "released" and "releasing"), or a build's, a go.
const STEMS = {
  ...Object.fromEntries(ON_REPO.flatMap((name) => stemsOf(name).map((stem) => [stem, name]))), build: 'go', built: 'go',
};
const ABOUT = new RegExp(String.raw`^(?:(?:and|but|so|with|then)\s+)*(?:(?:${TURNS_DOWN}|is|gets?|the|this|that|your|any|an?)\s+){0,3}(${Object.keys(STEMS).join('|')})`, 'i');

// Whether a sentence after a question or a choice leaves the acts it orders an ask: it neither answers the question, nor
// holds one of them back, unless it is about another act ("The push waits for your word" after "Commit it"); and of two
// acts or more it names none, since it may mean that one alone.
function isLeftOpen({ plain }, acts) {
  const text = lowered(matched(plain)).replaceAll("'", '').replace(/^[^\w]+/, '');
  const names = namesOf(acts);
  const told = names.map((name) => `(?:${formsOf(name)}|${doneOf(name)})`);
  if (ANSWERED.test(text) || names.some((name) => new RegExp(String.raw`\b(?:is|are|was|were|its|been)\s+(?:already\s+)?${doneOf(name)}\b`).test(text))) return false;
  if (told.some((word) => isTurnedDown(text, word) || (told.length > 1 && new RegExp(String.raw`(?<![\w/-])${word}(?![\w/-])`).test(text)))) return false;
  // "As code only until you pass it" is how this kit says which commit it is.
  const clauses = text.replace(/\bas code only(?: until [^,;.]*)?/, '').split(/[,;:]\s+|\s(?=(?:and|but|so|with no|without)\s)/);
  return clauses.every((clause) => {
    const about = ABOUT.exec(clause)?.[1];
    return !HOLDS.test(clause) || (about !== undefined && !names.includes(STEMS[about]));
  });
}

// A heading, a label or a line over a question that holds a condition or a time holds back everything under it.
const WHEN_TITLE = new RegExp(String.raw`\b(?:${CONDITION}|before|pending|assuming|${TIMES}|today|week|month|morning|evening|day)\b`, 'i');

// The questions about what to do, each read whole, whose choices may each order an act.
const DO_WHAT = new RegExp(String.raw`${LEAD}(?:what\s+next(?:\s+(?:for|with|on)\s+${ANY_THING})?|what(?=\s+now)|do\s+this(?=\s+next)|what\s+do\s+you\s+want\s+me\s+to\s+do|what\s+happens(?=\s+next)|which\s+step\s+should\s+run|what\s+should\s+(?:(?:i|we|this\s+chat)\s+do|happen)(?:\s+(?:with|to|about)\s+(?:${ANY_THING}|(\.?${NAME})(?:#\d+)?))?|(?:should\s+i\s+)?leave\s+${THEM}\s+alone(?:\s+for)?|when\s+should\s+${ANY_THING}\s+be\s+(?:${ON_REPO.map(doneOf).join('|')}))(?:\s+(?:next|now))?[\s?!.]*$`, 'i');
const WHEN_TO = new RegExp(String.raw`${LEAD}when\s+should\s+(?:i|we)\s+(.+)$`, 'i');
// A question about leaving an act undone: a git act by its noun, or it or a filing by its "un-" form, each word the act it names.
const LEFT_OF = actsByWord([...ON_REPO, 'file']);
const LEAVES = new RegExp(String.raw`${LEAD}leave\s+(?:(?:the\s+)?${GIT}(?:\s+(?:out|alone))?|${ANY_THING}\s+un(${Object.keys(LEFT_OF).join('|')})${DONE}(?:\s+on\s+${NAME})?)(?:\s+for\s+(?:now|later))?[\s?!.]*$`, 'i');

// Whether a question is one whose choices may order these acts, `{ known }` the one word it is about, which only the roster
// can tell is a repo ("What should I do with dotfiles now?"); null for any other.
function aboutDoing(plain, isOrder, acts) {
  const text = matched(plain).replace(/\s*\([^)]*\)/g, '');
  const order = WHEN_TO.exec(text)?.[1];
  const what = DO_WHAT.exec(text);
  if (isOrder || what || (order !== undefined && wholeOrders(order) !== null)) return { known: what?.[1] };
  const [, noun, stem] = LEAVES.exec(text) ?? [];
  const left = LEFT_OF[lowered(noun ?? stem ?? '')];
  return left !== undefined && namesOf(acts).every((name) => name === left) ? {} : null;
}

// The acts a choice orders, `isOrder` whether its question reads as an order. One that says "it", or names no thing, means
// the question's: under a question that is no ask it orders nothing after a "Yes", nor where the question opens with an
// order word of its own ("Push the deadline?").
function choiceActs({ plain, aside }, question, acts, isOrder) {
  const [lead = '', word = ''] = /^(yes|no)\b[\s,:;-]*/i.exec(plain) ?? [];
  const rest = plain.slice(lead.length);
  const isYes = lowered(word) === 'yes';
  const own = isYes ? yesActs(rest, acts) : ordersIn(rest);
  const isOfQuestion = acts.length === 0 && (isYes || WORD.test(requestIn(question)));
  const about = aboutDoing(question, isOrder, own);
  if (about === null || own.some(({ isIt }) => isOfQuestion && isIt)) return [];
  if (!aside.every((sentence) => isLeftOpen(sentence, own))) return [];
  return once(placed(own.map((entry) => named(entry, acts)), acts, rest)).map((entry) => ({ known: about.known, ...entry }));
}

/**
 * Where an ask stands: its question's number with the choice's letter, and the question and the choice on one line, the
 * form letterOf, choiceOf and questionOf read back.
 * @param {{at: string, words: string}} question the question, `at` its number, NONE for none
 * @param {{letter: string, words: string}|null} choice the choice that asks, null for a question with none
 * @returns {{at: string, words: string}}
 */
export const placeOf = ({ at, words }, choice) => ({
  at: `${at === NONE ? '' : at}${choice?.letter ?? ''}` || NONE,
  words: (choice ? `${words} ${choice.letter}. ${choice.words}` : words).slice(0, WORDS_MAX),
});

// Whether a yes to a question cannot be told to mean choice `a`: another one is recommended, or a line with no letter is.
const isSteered = ({ choices, isUntagged }) => isUntagged || choices.some(({ letter, isTagged }) => isTagged && letter !== 'a');

const hasAct = (acts, name) => acts.some(({ act: each_ }) => each_ === name);

/**
 * The orders of one question's answers, each beside the others: a ship with no deploy beside it leaves the deploy out
 * (SHIP_NO_DEPLOY) where its own words do, or where the question or another answer offers a deploy, since it then is the
 * answer without one ("b. Ship it" beside "a. Ship and deploy"). Both routes, the plain match and the model, end on it.
 * @param {Array<{acts: object[], isOut: boolean}>} answers each answer's orders, `isOut` whether its words keep the deploy out
 * @param {boolean} isOffered whether the question offers a deploy, or keeps one out itself
 * @returns {Array<object[]>} each answer's orders
 */
export function besideDeploys(answers, isOffered) {
  const isAny = isOffered || answers.some(({ acts }) => hasAct(acts, 'deploy'));
  return answers.map(({ acts, isOut }) => (hasAct(acts, 'deploy') || !(isAny || isOut) ? acts
    : acts.map((entry) => (entry.act === 'ship' ? { ...entry, act: SHIP_NO_DEPLOY } : entry))));
}

// Words that tell of production and not of the deploy, around a ship of the agent's own ("Production stays as it is.").
const PRODUCTION = /\b(?:prod|production|live|staging|roll\s?outs?)\b/i;

/**
 * Whether a push some text names is one to production ("dont push to prod"): the deploy it speaks of, and no git push.
 * @param {string} text the text
 * @returns {boolean}
 */
export const pushesLive = (text) => text.split(/[,.;:!?\n]/).some((clause) => PRODUCTION.test(clause.split(/\bpush/i).slice(1).join(' ')));

// Whether the words around answer `at` that the plain match did not read tell of the deploy or production, its item's, what
// explains it, and each answer that orders nothing: they may take the deploy out of its ship, so the model reads them.
function isDeployTold({ item, choices }, lists, at) {
  const told = choices.flatMap(({ words, aside }, i) => {
    if (i === at) return [toldOf(aside)];
    return lists[i].length === 0 ? [words, toldOf(aside)] : [];
  });
  const around = [item, ...told].join(' ');
  return actsNamed(around).includes('deploy') || PRODUCTION.test(around);
}

// A question's asks, each where it stands (placeOf) with its `act`, `target`, `count` and `known`: with lettered choices,
// what they order alone; none for a steered one, nor where what stands over it or the sentences after it hold it back, nor
// for a whole ship the words around it may take the deploy out of (isDeployTold).
function questionAsks(question) {
  const { plain, choices, issue, over, aside, isOpen } = question;
  const asksOf = (choice, acts) => acts.map(({ act: name, target, count, known }) => ({
    ...placeOf(question, choice), act: name, target, count, ...(known && { known }),
  }));
  if (issue !== null) return asksOf(null, [{ act: 'pass', target: issue, count: 1 }]);
  if (isSteered(question)) return [];
  const ordered = ordersIn(plain);
  if (over.some((title) => WHEN_TITLE.test(matched(title))) || (ordered.length > 0 && !aside.every((sentence) => isLeftOpen(sentence, ordered)))) return [];
  const acts = isOpen ? [] : ordered;
  const slots = choices.length > 0 ? choices : [null];
  const told = (own) => ({ acts: own, isOut: own.some(({ noDeploy }) => noDeploy) });
  const answers = slots.map((choice) => told(choice === null ? acts : choiceActs(choice, plain, acts, ordered.length > 0)));
  const lists = besideDeploys(answers, hasAct(acts, 'deploy') || told(acts).isOut);
  const isWhole = (list) => hasAct(list, 'ship') && !hasAct(list, 'deploy');
  return slots.flatMap((choice, i) => (isWhole(lists[i]) && isDeployTold(question, lists, i) ? [] : asksOf(choice, lists[i])));
}

/**
 * The asks a reply puts to the owner: each act of ACTS a question of its orders, at the question's number
 * and the choice's letter, and the pass of each `[qa]` issue line.
 * @param {string} reply the agent's final reply
 * @returns {{asked: boolean, numbers: string[], asks: Array<{at: string, act: string, target: string, count: number, words: string, known?: string}>}}
 *   `asked` whether it holds a question but a `[qa]` line, `numbers` what it numbers its items and questions (numbersAt); a target
 *   as written (a repo's name, a batch's number), NONE for none; `known` a name the roster has to have for it to be an ask
 */
export function asksIn(reply) {
  const { questions, numbers } = read(reply);
  return { asked: questions.some(({ issue }) => issue === null), numbers, asks: questions.flatMap(questionAsks) };
}

// --- the questions the plain match leaves ---

/**
 * The acts whose word a text names in any form ("filing", "pushed"), a QA pass apart, whatever it says of them: what a
 * question may ask for. "Files" are things, never a filing.
 * @param {string} text the question or the choice
 * @param {string} [around] the words around it, where what an act needs beside its word (`beside` in ACTS) may stand
 * @returns {string[]} their names in ACTS, in its order
 */
export const actsNamed = (text, around = text) => ASKED_ACTS.filter((name) => ACTS[name].beside.test(around)
  && new RegExp(String.raw`(?<![\w/-])(?!files\b)(?:${formsOf(name)}|${doneOf(name)}|(?:${stemsOf(name).join('|')})ing)(?![\w/-])`, 'i').test(text));

// A choice that says yes to its question, or to a part of it, without naming what it asks for ("Yes, all four", "App alone").
const SAYS_YES = /^(?:yes|yep|ok(?:ay)?|sure|go\s+ahead|do|just)\b|\b(?:both|all|everything|only|alone)\b/i;

// Whether `asks` leave out something a question may order: a choice that names an act, or says yes to a question that does;
// any choice, where none is recorded under a question that names one; or the question itself, with no choice. A steered
// question orders nothing, nor does either of two that ask for one ("Commit it? Or ship it?").
function isUnread(question, asks) {
  if (question.issue !== null || isSteered(question) || (question.isOpen && question.choices.length === 0)) return false;
  const around = [question, ...question.choices].map(({ plain }) => matched(plain)).join(' ');
  const names = ({ plain }) => actsNamed(matched(plain), `${question.item} ${around}`).length > 0;
  const slots = question.choices.length > 0 ? question.choices : [null];
  const left = slots.map((choice) => ({ choice, ...placeOf(question, choice) })).filter(({ at, words }) => !asks.some((ask) => ask.at === at && ask.words === words));
  return left.some(({ choice }) => (choice !== null && names(choice))
    || (names(question) && (left.length === slots.length || SAYS_YES.test(choice.plain))));
}

/**
 * The questions of a reply that name an act and whose every order is not among its asks: what the plain match left for the
 * model to read (ask-reader.js).
 * @param {string} reply the agent's final reply
 * @param {Array<{at: string, words: string}>} [asks] the asks that stand, the plain match's (asksIn) unless given
 * @returns {Array<{at: string, item: string, words: string, choices: Array<{letter: string, words: string}>}>} each as
 *   questionsIn gives it, `item` what the reply tells around it: the item it stands under, and what explains it or a choice
 */
export const unreadQuestions = (reply, asks = asksIn(reply).asks) => read(reply).questions.filter((question) => isUnread(question, asks))
  .map(({ at, item, words, choices }) => ({ at, item: [item, ...choices.map(explained)].filter(Boolean).join(' '), words, choices: choices.map(choiceRead) }));

// --- the line ---

const LINE = /^ask (new|old) (-|[a-z]|\d+(?:\.\d+)*[a-z]?) (\S+) (\S+) (\d+) (.*)$/;

/**
 * An ask as its pass file holds it: `ask <when> <at> <act> <target> <count> <words>`.
 * @param {{at: string, act: string, target: string, count: number, words: string}} ask
 * @param {'new'|'old'} when `new` for an ask of the newest reply that asked the owner a question
 * @returns {string} one line
 */
export function askLine({ at, act: name, target, count, words }, when) {
  return `ask ${when} ${at} ${name} ${target} ${count} ${words.replace(/\s+/g, ' ').trim().slice(0, WORDS_MAX).trim() || NONE}`;
}

/**
 * The ask a pass line holds (askLine), null for any other line.
 * @param {string} line one line of a pass
 * @returns {{when: 'new'|'old', at: string, act: string, target: string, count: number, words: string}|null}
 */
export function askOf(line) {
  const m = LINE.exec(line);
  if (!m || !Object.hasOwn(ACTS, m[3])) return null;
  return { when: m[1], at: m[2], act: m[3], target: m[4], count: Number(m[5]), words: m[6] };
}

// The choice an ask's words end on, past the question's own `?`.
const CHOSEN = /\?["')]* ([a-z])\. /;

/** An ask's number as the owner saw it, without its letter; null for none. */
export const numberOf = ({ at }) => at.match(/^\d+(?:\.\d+)*/)?.[0] ?? null;

/** The letter of the choice that asks, from its number or, once that is gone, from its words; null for none. */
export const letterOf = ({ at, words }) => at.match(/[a-z]$/)?.[0] ?? CHOSEN.exec(words)?.[1] ?? null;

/** An ask's `at` once its number means a newer reply's: NONE, or its letter where its words do not hold it. */
export const unnumbered = (ask) => {
  const letter = letterOf(ask);
  return letter === null || CHOSEN.test(ask.words) ? NONE : letter;
};

/** The words of the choice that asks, '' for an ask with none. */
export const choiceOf = ({ words }) => {
  const m = CHOSEN.exec(words);
  return m ? words.slice(m.index + m[0].length) : '';
};

/** The question an ask belongs to, as one text: its number and its words, the choice's left out. */
export const questionOf = (ask) => {
  const m = CHOSEN.exec(ask.words);
  return `${numberOf(ask) ?? NONE} ${m ? ask.words.slice(0, m.index + 1) : ask.words}`;
};
