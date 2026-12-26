//
// The issue bodies the format's suites share: the definition's (app/issue-format), safety:spec-guard's and
// the gh shim's, and the two board doors' (server/relabel, app/github-writes), which give each of MOVES the
// same answer. Each expected miss is typed here from the format, never read from the definition.
//

const TITLE = 'desktop: the window flickers';

/** A body of `sections`, each `[heading, text]` (no text: the heading alone), in the order given. */
const bodyOf = (sections) => `${sections.map((parts) => parts.filter(Boolean).join('\n\n')).join('\n\n')}\n`;

// The five sections due at filing, each filled and nothing open.
const FILED = [
  ['## Problem', 'The window flickers when the screen wakes.'],
  ['## Reproduce', 'Nothing to reproduce.'],
  ['## Solution', 'Draw the window once.'],
  ['## Done', 'Wake the screen: the window is drawn once.'],
  ['## Decisions', 'None open.'],
];
const SMALL = ['## Spec', 'None needed: small item.'];
const PLAN = ['### Plan', 'The board draws once.\n\n```md\n## not a heading, inside a fence\n```'];
const CONTRACT = ['### Contract', '**Files**\n- tower/api/server/writes.js'];

/** FILED with the section `heading` holding `text`, or left out for a null text. */
const filedWith = (heading, text) => FILED.map(([name, was]) => [name, name === heading ? text : was])
  .filter(([, holds]) => holds !== null);

const AS_FILED = bodyOf(FILED);
const WITHOUT_DONE = bodyOf(filedWith('## Done', null));
const SMALL_ITEM = bodyOf([...FILED, SMALL]);
// The small item as a browser text box saves it: CRLF line ends, its line padded.
const SMALL_ITEM_PADDED = bodyOf([...FILED, ['## Spec', '  None needed: small item. \t']]).replaceAll('\n', '\r\n');
const WITH_CONTRACT = bodyOf([...FILED, ['## Spec'], PLAN, CONTRACT]);
const WITHOUT_CONTRACT = bodyOf([...FILED, ['## Spec'], PLAN]);

// The shape before this one, a Contract in its Spec, and every miss it has at specced.
const OLD_SHAPE = bodyOf([['## Description', 'The board needs the gate.'], ['## Spec', 'Gate the move.'], CONTRACT]);
const OLD_MISSES = [
  ...FILED.map(([heading]) => `${heading} is missing`), '### Plan is missing', "## Description is not one of the format's headings",
];

// Each issue a move to Specced or Building judges: the misses it must name, none for one that moves.
const MOVES = [
  { name: 'a written Spec, a `## ` line fenced in its Plan', body: WITH_CONTRACT, misses: [] },
  { name: 'the small item', body: SMALL_ITEM, misses: [] },
  { name: 'the small item in CRLF, its line padded', body: SMALL_ITEM_PADDED, misses: [] },
  { name: 'a written Spec with no Contract', body: WITHOUT_CONTRACT, misses: ['### Contract is missing'] },
  { name: 'no Spec', body: AS_FILED, misses: ['## Spec is missing'] },
  { name: 'the old shape', body: OLD_SHAPE, misses: OLD_MISSES },
  {
    name: 'a question still open', body: bodyOf([...filedWith('## Decisions', '- Open: which screen?'), SMALL]), misses: ['## Decisions is still open'],
  },
  {
    name: 'a title with no area', title: 'The window flickers', body: SMALL_ITEM, misses: ['the title is not "area: problem"'],
  },
].map((move) => ({ title: TITLE, ...move }));

/** The misses a refused flip or move names, in alphabetical order; none for a text that is no such refusal. */
const missesNamed = (text) => (/ is not in the issue format: (.*?)(?:\. Rewrite it first|, so it cannot move)/s.exec(text)?.[1].split('; ') ?? []).sort();

/** A body's sections, heading to its text trimmed, for a body with no `## ` line in its text. */
const sectionsOf = (body) => Object.fromEntries(body.split(/^(?=## )/m).filter((part) => part.startsWith('## ')).map((part) => {
  const [heading, ...text] = part.split('\n');
  return [heading, text.join('\n').trim()];
}));

// What a program carrying a person's words files beside them: nothing made up, one question left open.
const CAPTURED_REST = {
  '## Reproduce': 'Open: see Decisions.',
  '## Solution': 'Open: see Decisions.',
  '## Done': 'Open: see Decisions.',
  '## Decisions': '- Open: what should happen instead, and how to check it.',
};

module.exports = {
  TITLE, bodyOf, FILED, SMALL, PLAN, CONTRACT, filedWith, AS_FILED, WITHOUT_DONE, SMALL_ITEM, WITH_CONTRACT, WITHOUT_CONTRACT,
  OLD_SHAPE, OLD_MISSES, MOVES, missesNamed, sectionsOf, CAPTURED_REST,
};
