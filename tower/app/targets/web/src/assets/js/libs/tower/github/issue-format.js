// The one issue format: its headings, when each must be filled, and the check
// every reader asks, the kit's Node files, the tower and the browser alike.
// It sits on the app's side because the app is what gets copied out to
// `~/.workkit/tower`; the folder's package.json says its files are ES modules, so
// a Node that imports one prints no warning.

// The two stages that ask for headings: every filing, and the work's start.
const FILING = 'inbox';
const SPECCED = 'specced';

// The headings the check and the builders name themselves.
const PROBLEM = '## Problem';
const DECISIONS = '## Decisions';
const SPEC = '## Spec';

/** The format: each heading in its order, the stage that asks for it, and the one line of what it holds. */
export const FORMAT = [
  { heading: PROBLEM, by: FILING, holds: 'What happens now, and why it matters.' },
  { heading: '## Reproduce', by: FILING, holds: 'Where to look, what to run, or both.' },
  { heading: '## Solution', by: FILING, holds: 'What should happen instead.' },
  { heading: '## Done', by: FILING, holds: 'What a person can see or run to know it is done.' },
  { heading: DECISIONS, by: FILING, holds: 'Open questions on top, then each choice made and who made it.' },
  { heading: SPEC, by: SPECCED, holds: 'How it gets built, or the small-item line.' },
  { heading: '### Plan', by: SPECCED, holds: 'One sentence stating the rule, then how it gets built.' },
  { heading: '### Contract', by: SPECCED, holds: 'Files, Names and Cases.' },
];

// The whole Spec of a small item.
const SMALL_ITEM = 'None needed: small item.';

// What a heading nobody can fill yet says, its question under Decisions.
const SEE_DECISIONS = `Open: see ${DECISIONS.slice('## '.length)}.`;

// The question every issue built from a person's words opens with.
const CAPTURED_QUESTION = '- Open: what should happen instead, and how to check it.';

// The statuses an issue can be filed at with the filing headings alone.
const EARLY = [FILING, 'backlog', 'blocked'];

// The statuses a move is judged at, and the ones an issue leaves with no question asked.
const JUDGED = [SPECCED, 'building'];
const STARTED = ['building', 'qa', 'complete'];

// ── When each heading is asked for ─────────────────────────────────────────
// A status is its word alone, `specced`, never the label.

/**
 * The stage an issue filed at a status is asked for.
 * @param {string|null|undefined} status none for an issue filed with no status
 * @returns {string} the `by` of the last headings due
 */
export const dueAtFiling = (status) => (!status || EARLY.includes(status) ? FILING : SPECCED);

/**
 * The stage a move is asked for, or null for a move that asks nothing.
 * @param {string|null|undefined} from the status left, none when the move names none
 * @param {string} to the status it goes to
 * @returns {string|null}
 */
export const dueAtMove = (from, to) => (JUDGED.includes(to) && !STARTED.includes(from) ? SPECCED : null);

/**
 * The stage an open issue is asked for where it stands, moved nowhere.
 * @param {string|null|undefined} status none for an issue with no status
 * @returns {string}
 */
export const dueAtRest = (status) => (status === SPECCED ? SPECCED : FILING);

// ── The title ──────────────────────────────────────────────────────────────

const TITLE_WORDS = 10;

const wordsOf = (text) => String(text ?? '').split(/\s+/).filter(Boolean);

/**
 * What a title misses: the `area: problem` shape, and the word count, the area counted.
 * @param {string} title
 * @returns {string[]} `[]` for one that fits
 */
export const titleMisses = (title) => {
  const words = wordsOf(title);
  return [
    ...(/^\S.*: \S/.test(words.join(' ')) ? [] : ['the title is not "area: problem"']),
    ...(words.length > TITLE_WORDS ? [`the title is ${words.length} words, over ${TITLE_WORDS}`] : []),
  ];
};

// ── The body ───────────────────────────────────────────────────────────────

// A line that can open or close a code block: the list marker it stands behind, its run, then what follows it.
const FENCE = /^\s*((?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})(.*)/;

/**
 * The code block standing open after a line of markdown, the kit's one fence
 * rule: a list item's own line opens one too, a run of the opener's character
 * at least as long, alone, closes it, and a backtick opener's info holds no
 * backtick. The hooks read it through hooks/mods/text.js.
 * @param {string} line
 * @param {string} open the opener's run of the block the line stands in, '' for none
 * @returns {string} the run of the block left open, '' for none
 */
export const fenceAfter = (line, open) => {
  const [, marker = '', run = '', rest = ''] = FENCE.exec(line) ?? [];
  if (open) return !marker && run.startsWith(open) && rest.trim() === '' ? '' : open;
  return run.startsWith('`') && rest.includes('`') ? '' : run;
};

// A comment opened at a line's start, indented as no code block is: the page shows nothing from here to its end.
const COMMENT = /^ {0,3}<!--/;
const COMMENT_END = '-->';

/**
 * A body's lines, Windows line ends dropped, each with whether it stands inside
 * a code block, whose own two fence lines do not, and whether in a comment opened
 * at a line's start outside one, its first line and its last among them.
 * @param {string|null|undefined} body
 * @returns {Array<{text: string, code: boolean, comment: boolean}>}
 */
export const bodyLines = (body) => {
  let open = '';
  let isHidden = false;
  return String(body ?? '').replace(/\r/g, '').split('\n').map((text) => {
    if (isHidden || (!open && COMMENT.test(text))) {
      isHidden = !text.includes(COMMENT_END);
      return { text, code: false, comment: true };
    }
    const was = open;
    open = fenceAfter(text, was);
    return { text, code: Boolean(was && open), comment: false };
  });
};

// What opens a labelled line, in any letter case: behind a list's or a bold's marks and any of `more`, a bold closed
// before the colon or after it.
const labelLine = (label, more) => new RegExp(`^(?:[-*_\\s]|${more})*${label}[*_]*:`, 'i');

/** What opens a `Depends on:` line (labelLine): it says what comes first, never how the thing gets built. */
export const DEPENDS_LINE = labelLine('depends on', '>');

// A line that asks a question, or says its heading waits on one: behind a list's number or a checkbox too, never
// behind a quote's mark, whose words are somebody else's.
const OPEN_LINE = labelLine('open', '\\+\\s|\\d+[.)]\\s|\\[[ x]\\]\\s');

/**
 * The body's headings of the format's two levels, in order: the lines under
 * each, a `## ` heading's holding its `### ` ones too, and whether a question
 * stands open right under it. Text above the first `## ` is no heading's, a
 * comment's lines are nothing but what follows its end, and a `Depends on:`
 * line in the Spec is passed over.
 */
const sectionsOf = (body) => {
  const sections = [];
  let top = null;
  let at = null;
  for (const { text: raw, code, comment } of bodyLines(body)) {
    const text = comment ? raw.split(COMMENT_END).slice(1).join(COMMENT_END) : raw;
    const level = code || comment ? undefined : /^(##|###) /.exec(text)?.[1];
    if (level === '##' || (level && top)) {
      if (level === '###') top.lines.push(text);
      at = { heading: text.trimEnd(), lines: [], open: false };
      if (level === '##') top = at;
      sections.push(at);
    } else if (top && (code || top.heading !== SPEC || !DEPENDS_LINE.test(text))) {
      at.lines.push(text);
      if (at !== top) top.lines.push(text);
      if (!code && OPEN_LINE.test(text)) at.open = true;
    }
  }
  return sections;
};

// What a section says: its text but for the comments inside a line, the ones at a line's start being out already.
const saidIn = (section) => section.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();

/** What a body misses at a stage: each heading due, then the strangers, then the order. */
const bodyMisses = (body, stage) => {
  const sections = sectionsOf(body);
  const find = (heading) => sections.find((section) => section.heading === heading);
  const spec = find(SPEC);
  // The Spec's own two headings are due once it is written out: neither absent, empty nor a small item's.
  const isWritten = spec !== undefined && !['', SMALL_ITEM].includes(saidIn(spec));
  const isDue = ({ heading, by }) => by === FILING || (stage === SPECCED && (heading.startsWith('## ') || isWritten));

  const lacking = FORMAT.filter(isDue).flatMap(({ heading }) => {
    const section = find(heading);
    if (!section) return [`${heading} is missing`];
    if (saidIn(section) === '') return [`${heading} is empty`];
    return stage === SPECCED && section.open ? [`${heading} is still open`] : [];
  });

  const places = new Map(FORMAT.map(({ heading }, place) => [heading, place]));
  const strangers = new Set(sections.map(({ heading }) => heading).filter((heading) => !places.has(heading)));
  const known = sections.filter(({ heading }) => places.has(heading)).map(({ heading }) => places.get(heading));
  const isOrdered = known.every((place, i) => i === 0 || place > known[i - 1]);

  return [
    ...lacking,
    ...[...strangers].map((heading) => `${heading} is not one of the format's headings`),
    ...(isOrdered ? [] : ['the headings are out of order']),
  ];
};

/**
 * Everything an issue misses at a stage, a line each.
 * @param {{title: string, body: string|null|undefined}} issue
 * @param {string} stage dueAtFiling's, dueAtMove's or dueAtRest's answer
 * @returns {string[]} `[]` for an issue in the format
 */
export const misses = ({ title, body }, stage) => [...bodyMisses(body, stage), ...titleMisses(title)];

// ── The builders ───────────────────────────────────────────────────────────

/** A body of the headings due at a stage, filing's when none is given, each over what `textOf(entry)` answers. */
const bodyOf = (textOf, stage = FILING) => FORMAT.filter(({ by }) => by === FILING || stage === SPECCED)
  .map((entry) => `${entry.heading}\n\n${textOf(entry)}`).join('\n\n');

/**
 * The body a form opens with: every heading due at a stage, each with its line as a hidden comment.
 * @param {string} [stage] dueAtFiling's answer, filing's when none is given
 * @returns {string}
 */
export const formBody = (stage) => bodyOf(({ holds }) => `<!-- ${holds} -->`, stage);

/**
 * The form as an agent fills it, what a person's page asks beside the body in two lines on top: the title's rule and
 * the labels.
 * @param {string} [stage] formBody's
 * @returns {string}
 */
export const filingForm = (stage) => [
  `title: <area>: <problem>, in ${TITLE_WORDS} words or fewer`,
  'labels: status:inbox and one type: label',
  '',
  formBody(stage),
].join('\n');

/** The body holding a person's words: as they stand, or quoted whole when a line of theirs would break the format. */
const capturedBody = (text) => {
  const over = (words) => bodyOf(({ heading }) => {
    if (heading === PROBLEM) return words;
    return heading === DECISIONS ? CAPTURED_QUESTION : SEE_DECISIONS;
  });
  const body = over(text);
  if (bodyMisses(body, FILING).length === 0) return body;
  return over(text.split(/\r?\n/).map((line) => `> ${line}`.trimEnd()).join('\n'));
};

/** The longest title GitHub takes, which both of the dashboard's doors hold an intake to. */
export const TITLE_MAX = 256;

// The longest title a person's words are cut to.
const TITLE_CUT = 72;

/** `note: <words>`, cut at TITLE_WORDS words or TITLE_CUT characters, a cut marked. */
const noteTitle = (words) => {
  const whole = ['note:', ...words];
  const chars = Array.from(whole.slice(0, TITLE_WORDS).join(' '));
  if (whole.length <= TITLE_WORDS && chars.length <= TITLE_CUT) return chars.join('');
  return `${chars.slice(0, TITLE_CUT - 1).join('').trimEnd()}…`;
};

/**
 * An issue built from a person's words by a program that carries them, which
 * passes at filing and not at specced: a title that fits kept, another made a
 * note's, every word in the body, and what nobody said an open question.
 * @param {string} title
 * @param {string} [text] the title's words when there are none
 * @returns {{title: string, body: string}}
 */
export const captured = (title, text) => {
  const words = wordsOf(title);
  const said = words.join(' ');
  const given = text || said;
  const asGiven = { title: said, body: capturedBody(given) };
  if (said.length <= TITLE_MAX && misses(asGiven, FILING).length === 0) return asGiven;
  const name = noteTitle(words);
  // The words a cut title drops stand in the body, unless the text holds them already.
  const isHeld = name === `note: ${said}` || wordsOf(given).join(' ').includes(said);
  return { title: name, body: isHeld ? asGiven.body : capturedBody(`${said}\n\n${text}`) };
};
