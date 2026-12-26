//
// Tests for the one definition of an issue's shape, github/issue-format.js: what `misses` answers for a title
// and a body at each stage, the stage a filing or a move asks for, the issue `captured` builds from a person's
// words, the form `formBody` gives an agent to fill in, and the kit's one fence rule. The bodies are ../spec-bodies.js; the files that ask it
// are their own suites'.
//

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  TITLE, bodyOf, FILED, SMALL, PLAN, CONTRACT, filedWith, AS_FILED, WITHOUT_DONE, SMALL_ITEM, WITH_CONTRACT, WITHOUT_CONTRACT,
  OLD_SHAPE, OLD_MISSES, sectionsOf, CAPTURED_REST,
} = require('../spec-bodies');

const {
  bodyLines, misses, dueAtFiling, dueAtMove, captured, formBody,
} = require(path.join(__dirname, '..', '..', '..', 'tower', 'app', 'targets', 'web', 'src', 'assets', 'js', 'libs', 'tower', 'github', 'issue-format.js'));

const OUT_OF_ORDER = 'the headings are out of order';

/** The misses of `body` under a title that fits, as it is filed and as it is specced. */
const atFiling = (body) => misses({ title: TITLE, body }, 'inbox');
const atSpecced = (body) => misses({ title: TITLE, body }, 'specced');

describe('tower/app: issue format - a body as it is filed', () => {
  test('case 1: the five headings filled in order, and a title that fits, miss nothing', () => {
    assert.deepStrictEqual(atFiling(AS_FILED), []);
  });

  test('case 2: no ## Done is the one miss, named', () => {
    assert.deepStrictEqual(atFiling(WITHOUT_DONE), ['## Done is missing']);
  });

  test('case 3: a ## Done holding only an HTML comment, one that runs over lines too, is empty', () => {
    for (const comment of ['<!-- What a person can see. -->', '<!-- What a person\ncan see. -->']) {
      assert.deepStrictEqual(atFiling(bodyOf(filedWith('## Done', comment))), ['## Done is empty'], comment);
    }
  });

  test('case 4: two headings swapped, or one of them twice, are out of order', () => {
    const [problem, reproduce, ...rest] = FILED;
    assert.deepStrictEqual(atFiling(bodyOf([reproduce, problem, ...rest])), [OUT_OF_ORDER], 'swapped');
    assert.deepStrictEqual(atFiling(bodyOf([problem, problem, reproduce, ...rest])), [OUT_OF_ORDER], 'twice');
  });

  test('case 5: a ## Description beside them is not one of the headings', () => {
    assert.deepStrictEqual(atFiling(bodyOf([['## Description', 'The old one.'], ...FILED])), ["## Description is not one of the format's headings"]);
  });

  test('case 6: a `## ` line inside a code block is no heading: it adds none, and stands in for none', () => {
    const fences = ['```\n## Done\n```', '~~~md\n## Done\n~~~', '````md\n```\n## Done\n```\n## Done\n````'];
    for (const fence of fences) {
      const inProblem = filedWith('## Problem', `The form reads:\n\n${fence}`);
      assert.deepStrictEqual(atFiling(bodyOf(inProblem)), [], `beside the five: ${fence}`);
      assert.deepStrictEqual(atFiling(bodyOf(inProblem.filter(([heading]) => heading !== '## Done'))), ['## Done is missing'], `in place of ## Done: ${fence}`);
    }
  });

  test('case 6: Windows line ends change no answer', () => {
    for (const [body, stage, want] of [[AS_FILED, 'inbox', []], [WITHOUT_DONE, 'inbox', ['## Done is missing']], [WITH_CONTRACT, 'specced', []]]) {
      assert.deepStrictEqual(misses({ title: TITLE, body: body.replaceAll('\n', '\r\n') }, stage), want);
    }
  });

  test('case 7: a Public: line above the first heading is no miss', () => {
    assert.deepStrictEqual(atFiling(`Public: https://github.com/acme/public/issues/44\n\n${AS_FILED}`), []);
  });
});

describe('tower/app: issue format - the fence rule, which lines of a text stand in a code block', () => {
  // [a text holding the line `probe`, whether it stands in a code block].
  const FENCED = [
    ['probe', false],
    ['```\n\nprobe\n\n```', true],
    ['~~~\n\nprobe\n\n~~~', true],
    ['```\nx\n```\n\nprobe', false],
    // Only a run of the opener's own character, at least as long and alone, closes it.
    ['````\n```\n\nprobe\n\n````', true],
    ['```\nx\n````\n\nprobe', false],
    ['```\n~~~\n\nprobe', true],
    ['~~~\n```\n\nprobe', true],
    ['```\n``` md\n\nprobe', true],
    ['```\nx\n  ```  \n\nprobe', false],
    // A backtick opener's info holds no backtick; a tilde one's may.
    ['```md title\n\nprobe', true],
    ['```a`b```\n\nprobe', false],
    ['~~~a`b\n\nprobe', true],
    ['``\n\nprobe', false],
    ['  ```\n\nprobe', true],
    ['```\r\n\r\nprobe\r\n\r\n```\r\n', true],
    // One opens on a list marker's own line too; the line that closes it carries no marker.
    ['- ```\n\nprobe', true],
    ['1. ```sh\n   x\n   ```\n\nprobe', false],
    ['```\n- ```\n\nprobe', true],
  ];

  test('a line stands in a block from its opener to the run that closes it, whatever stands between', () => {
    for (const [text, want] of FENCED) {
      assert.strictEqual(bodyLines(text).find((line) => line.text === 'probe').code, want, JSON.stringify(text));
    }
  });
});

describe('tower/app: issue format - what an HTML comment hides', () => {
  const [PROBLEM, ...LATER] = FILED;

  test('a heading inside a comment is no heading: one the format asks for is missing, one it does not know is no stranger', () => {
    const [heading, text] = FILED.find(([name]) => name === '## Done');
    assert.deepStrictEqual(atFiling(AS_FILED.replace(`${heading}\n\n${text}`, `<!--\n${heading}\n\n${text}\n-->`)), ['## Done is missing']);
    assert.deepStrictEqual(atFiling(AS_FILED.replace('## Solution', '<!--\n## Old\n\nThe old way.\n-->\n\n## Solution')), []);
  });

  test('a comment never closed, opened on its own line under real text, hides every heading after it', () => {
    const body = bodyOf([[PROBLEM[0], `${PROBLEM[1]}\n<!-- and the rest`], ...LATER]);
    assert.deepStrictEqual(atFiling(body), LATER.map(([heading]) => `${heading} is missing`));
  });

  test('a comment\'s opening inside a code block or a code span is text: the headings after it count', () => {
    for (const code of ['```html\n<!-- left open\n```', 'The form opens with `<!--` and stops.']) {
      assert.deepStrictEqual(atFiling(bodyOf([[PROBLEM[0], code], ...LATER])), [], code);
    }
  });

  test('a form\'s own comment line under each heading hides nothing but itself: filled below it, no miss; alone, empty', () => {
    const under = (text) => bodyOf(FILED.map(([heading, was]) => [heading, `<!-- What stands here. -->${text ? `\n\n${was}` : ''}`]));
    assert.deepStrictEqual(atFiling(under(true)), []);
    assert.deepStrictEqual(atFiling(under(false)), FILED.map(([heading]) => `${heading} is empty`));
  });
});

describe('tower/app: issue format - the whole list, by specced', () => {
  test('case 8: a ## Spec holding the small-item line alone misses nothing; with more beside it, it is a written Spec', () => {
    assert.deepStrictEqual(atSpecced(SMALL_ITEM), []);
    assert.deepStrictEqual(atSpecced(bodyOf([...FILED, ['## Spec', `${SMALL[1]}\n\nRename the flag too.`]])).sort(), ['### Contract is missing', '### Plan is missing']);
  });

  test('case 39: a Depends on: line in the ## Spec, plain or a bullet, leaves a small item one, and a written Spec whole', () => {
    for (const line of ['Depends on: #12', '- Depends on: acme/app#144', '**Depends on**: #12']) {
      assert.deepStrictEqual(atSpecced(bodyOf([...FILED, ['## Spec', `${SMALL[1]}\n\n${line}`]])), [], `the small item, then ${line}`);
      assert.deepStrictEqual(atSpecced(bodyOf([...FILED, ['## Spec', `${line}\n\n${SMALL[1]}`]])), [], `${line}, then the small item`);
      assert.deepStrictEqual(atSpecced(bodyOf([...FILED, ['## Spec', line], PLAN, CONTRACT])), [], `${line} above the Plan`);
    }
  });

  test('case 41: a code block opened on a list item\'s own line ends at its closing line, so the headings after it still count', () => {
    assert.deepStrictEqual(atSpecced(bodyOf([...filedWith('## Reproduce', '1. ```sh\n   npm run wake\n   ```\n2. Look at the window.'), SMALL])), []);
  });

  test('case 9: a written Spec with no ### Plan, no ### Contract or its Contract first names that miss; both filled in order, none', () => {
    assert.deepStrictEqual(atSpecced(bodyOf([...FILED, ['## Spec'], CONTRACT])), ['### Plan is missing']);
    assert.deepStrictEqual(atSpecced(WITHOUT_CONTRACT), ['### Contract is missing']);
    assert.deepStrictEqual(atSpecced(bodyOf([...FILED, ['## Spec'], CONTRACT, PLAN])), [OUT_OF_ORDER]);
    assert.deepStrictEqual(atSpecced(WITH_CONTRACT), []);
  });

  test('case 9: the shape before this one, a Contract in its Spec, names every heading it lacks and the one it may not have', () => {
    assert.deepStrictEqual(atSpecced(OLD_SHAPE).sort(), [...OLD_MISSES].sort());
  });

  test('case 10: a question under ## Decisions, or a heading still waiting on one, is open at specced and no miss at filing', () => {
    for (const [heading, line] of [['## Decisions', '- Open: x'], ['## Solution', 'Open: see Decisions.']]) {
      const body = bodyOf([...filedWith(heading, line), SMALL]);
      assert.deepStrictEqual(atSpecced(body), [`${heading} is still open`], line);
      assert.deepStrictEqual(atFiling(body), [], `${line} at filing`);
    }
  });

  test('case 10: a question marked bold, as a checkbox or in small letters is asked too; a quoted line and a sentence that only holds the word are none', () => {
    const answerTo = (line) => atSpecced(bodyOf([...filedWith('## Decisions', line), SMALL]));
    for (const line of ['- **Open:** which?', '**Open**: which?', '- [ ] Open: which?', '- open: which?']) {
      assert.deepStrictEqual(answerTo(line), ['## Decisions is still open'], line);
    }
    for (const line of ['The window stays open: it is drawn once.', '- Open the lid first, then look.', 'Nothing is left open.', '> Open: Settings, then Sound.']) {
      assert.deepStrictEqual(answerTo(line), [], line);
    }
  });

  test('case 10: an Open: line inside a code block asks nothing', () => {
    assert.deepStrictEqual(atSpecced(bodyOf([...filedWith('## Reproduce', 'It prints:\n\n```\nOpen: 3 files\n- Open: a.js\n```'), SMALL])), []);
  });
});

describe('tower/app: issue format - the stage asked for', () => {
  test('case 14: a filing with no status, or at inbox, backlog or blocked, owes the five; at any later status the whole list', () => {
    const asked = [null, 'inbox', 'backlog', 'blocked', 'specced', 'building', 'qa', 'complete'].map((status) => [status, dueAtFiling(status)]);
    assert.deepStrictEqual(asked, [
      [null, 'inbox'], ['inbox', 'inbox'], ['backlog', 'inbox'], ['blocked', 'inbox'],
      ['specced', 'specced'], ['building', 'specced'], ['qa', 'specced'], ['complete', 'specced'],
    ]);
  });

  test('cases 16 to 18: a move to specced or building owes the whole list, from building, qa or complete nothing; every other move nothing', () => {
    const moves = [
      ['inbox', 'specced', 'specced'], ['blocked', 'specced', 'specced'], ['backlog', 'building', 'specced'], ['specced', 'building', 'specced'],
      ['building', 'specced', null], ['qa', 'specced', null], ['qa', 'building', null], ['complete', 'building', null],
      ['inbox', 'blocked', null], ['specced', 'inbox', null], ['building', 'qa', null], ['qa', 'complete', null],
    ];
    assert.deepStrictEqual(moves.map(([from, to]) => [from, to, dueAtMove(from, to)]), moves);
  });
});

describe('tower/app: issue format - a title', () => {
  const ofTitle = (title) => misses({ title, body: AS_FILED }, 'inbox');

  test('case T1: an area, then the problem, up to 10 words with the area counted, misses nothing', () => {
    assert.deepStrictEqual(ofTitle('desktop: the window flickers'), []);
    assert.deepStrictEqual(ofTitle('desktop: two three four five six seven eight nine ten'), [], '10 words');
  });

  test('case T2: a title with no area is not "area: problem"', () => {
    assert.deepStrictEqual(ofTitle('The window flickers'), ['the title is not "area: problem"']);
  });

  test('case T3: a title of 11 words says so', () => {
    assert.deepStrictEqual(ofTitle('desktop: two three four five six seven eight nine ten eleven'), ['the title is 11 words, over 10']);
  });
});

describe('tower/app: issue format - the form an agent fills in', () => {
  /** `form` filled in: a line of text in place of each heading's hidden line. */
  const filled = (form) => form.replace(/<!--[\s\S]*?-->/g, 'The window is drawn twice.');

  test('case 47: the form with a text in place of each hidden line misses nothing where it is filed; as printed, each heading due at filing is empty', () => {
    assert.deepStrictEqual(atFiling(filled(formBody())), []);
    assert.deepStrictEqual(atSpecced(filled(formBody('specced'))), [], 'the whole list\'s form, at specced');
    assert.deepStrictEqual(atFiling(formBody()), FILED.map(([heading]) => `${heading} is empty`));
  });
});

describe('tower/app: issue format - an issue from a person\'s words', () => {
  test('case 22: the words stand under ## Problem and the rest is one open question, so it passes at filing and not at specced', () => {
    const issue = captured('desktop: the window flickers', 'It flickers after the screen wakes.');
    assert.strictEqual(issue.title, 'desktop: the window flickers', 'a title that fits is kept');
    assert.deepStrictEqual(sectionsOf(issue.body), { '## Problem': 'It flickers after the screen wakes.', ...CAPTURED_REST });
    assert.deepStrictEqual(misses(issue, 'inbox'), [], 'at filing');
    assert.ok(misses(issue, 'specced').includes('## Decisions is still open'), `the question holds it from specced, got: ${misses(issue, 'specced')}`);
  });

  test('case 22: words holding a heading of their own, or a code fence never closed, still pass at filing, whole', () => {
    for (const text of ['## Steps\n\nWake the screen.', 'It prints:\n\n```\nno end to this block']) {
      const issue = captured(TITLE, text);
      assert.deepStrictEqual(misses(issue, 'inbox'), [], text);
      for (const line of text.split('\n')) assert.ok(issue.body.includes(line), `${JSON.stringify(line)} is kept, got: ${issue.body}`);
    }
  });

  test('case 22: words that open a comment and never close it are kept, and hide none of the headings after them', () => {
    const issue = captured('x: y', 'the parser eats\n<!-- and everything after');
    assert.deepStrictEqual(misses(issue, 'inbox'), []);
    for (const line of ['the parser eats', '<!-- and everything after']) assert.ok(issue.body.includes(line), `${line} is kept, got: ${issue.body}`);
    // A line opening a comment on GitHub starts with it, within three spaces; quoted, the comment ends with the quote.
    assert.doesNotMatch(issue.body, /^ {0,3}<!--/m);
  });

  test('case T5: a title that does not fit becomes `note: ` and its words, cut at 10 words or 72 characters, the whole of it in the body', () => {
    const words = 'one two three four five six seven eight nine ten eleven twelve';
    const byWords = captured(words, 'More of it.');
    assert.strictEqual(byWords.title, 'note: one two three four five six seven eight nine…', 'ten words, the area counted');
    for (const kept of [words, 'More of it.']) assert.ok(byWords.body.includes(kept), `the body holds ${kept}, got: ${byWords.body}`);
    const long = `a ${'x'.repeat(90)}`;
    const byLength = captured(long, long);
    assert.strictEqual(byLength.title, `note: a ${'x'.repeat(63)}…`, '72 characters, the … counted');
    assert.ok(byLength.body.includes(long), 'the whole of it in the body');
    for (const issue of [byWords, byLength]) assert.deepStrictEqual(misses(issue, 'inbox'), [], issue.title);
  });
});
