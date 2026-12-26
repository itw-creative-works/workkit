// Tests for the rewrite of an issue into the issue format: `workkit issue edit <owner/name> <N> --title <title>
// --body --read-at <time>` (its judge workflow/issue/rewrite.js), which writes nothing over an edit made since the
// read, in another shape, or without a fact the old text held; and `workkit issue check` (workflow/issue/check.js),
// the open issues not in the format. Each verb runs whole through workflow/workkit.js against a fake GitHub; what an em
// dash in a fact may become is asked of the judge itself.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded, run,
} = require('../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, nodeHomeEnv,
} = require('../lib/platform');
const { fmtCalls } = require('../lib/argv-log');
const { mkOriginRepo, OPT_IN_SHAPES } = require('../lib/git-repo');
const { mkGhWorld } = require('../lib/gh-world');
const { journalLines } = require('../lib/identity');
const {
  TITLE, bodyOf, FILED, SMALL, filedWith, AS_FILED, SMALL_ITEM, OLD_SHAPE,
} = require('../tower/spec-bodies');
const { rewriteRefusal } = require('../../workflow/issue/rewrite');

const CLI = path.join(__dirname, '..', '..', 'workflow', 'workkit.js');
const SHIM = path.join(__dirname, '..', '..', 'workflow', 'identity', 'gh');
const SLUG = 'acme/here';

// The updatedAt the fake GitHub gives every issue, and a read made before it.
const UPDATED = '2026-10-29T00:00:00Z';
const BEFORE_THAT = '2026-10-28T23:59:00Z';

const LINK = 'https://example.com/flicker/log';
// An issue in the shape before this one, holding one fact of each kind, and the words each is told by.
const OLD_BODY = bodyOf([
  ['## Description', [
    `The log is at ${LINK}, and #482 holds the first report.`, '@octo saw it 351 times.', 'It starts in `drawWindow()`.', 'He said "wait for the next release".',
    '```\nnpm run wake -- --twice\n```',
  ].join('\n\n')],
  SMALL,
]);
const FACTS = [LINK, '#482', '@octo', '351', 'drawWindow()', 'wait for the next release', 'npm run wake -- --twice'];
const OLD_WORDS = OLD_BODY.split('\n').filter((line) => !line.startsWith('## ')).join('\n').replace(SMALL[1], '').trim();

/** An issue in the format, its problem `text` and its Spec the small item. */
const rewritten = (text) => bodyOf([...filedWith('## Problem', text), SMALL]);

const seed = seeded((dir) => {
  const repo = path.join(dir, 'here');
  fs.mkdirSync(path.join(repo, '.workkit'), { recursive: true });
  mkOriginRepo(repo, `https://github.com/${SLUG}.git`);
  fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
  fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
});

// A Claude session, whose `gh` is the kit's shim in front of the real one.
const SESSION = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's-1' };

/**
 * A copied world whose GitHub holds `issues` on acme/here: `verb(args, input)` runs `workkit issue <args>` there, in a
 * Claude session when `session`, and `journal()` is the lines the gh shim wrote of the calls it let through.
 */
const mkWorld = (issues, { session = false } = {}) => {
  const dir = mkTmp('issue-rewrite-');
  seed(dir);
  const gh = mkGhWorld({ [SLUG]: issues });
  const home = path.join(dir, 'home');
  const machine = path.join(home, '.workkit');
  const env = nodeHomeEnv(home, {
    PATH: joinPath(...(session ? [path.dirname(SHIM)] : []), gh.binDir, NODE_DIR, SYSTEM_PATH),
    WORKKIT_USER_DIR: machine, WORKKIT_CLAUDE_HOME: path.join(home, '.claude'), ...(session ? SESSION : {}),
  });
  const verb = (args, input = '') => {
    const res = run(process.execPath, [CLI, 'issue', ...args], { cwd: path.join(dir, 'here'), env, input });
    return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
  };
  return { gh, verb, journal: () => journalLines(machine, path.join(dir, 'here')) };
};

/** A world holding issue #7 with `body`, and the edit of it to `text` under TITLE, read at `readAt`, `opts` mkWorld's. */
const edited = (body, text, { readAt = UPDATED, ...opts } = {}) => {
  const { gh, verb, journal } = mkWorld([{ number: 7, title: TITLE, body, labels: ['status:inbox'] }], opts);
  return { gh, journal, res: verb(['edit', SLUG, '7', '--title', 'desktop: the window flickers on wake', '--body', '--read-at', readAt], text) };
};

/** A run's own words for an assertion message. */
const said = (res) => `exit ${res.code}, stdout: ${res.out.trim()}, stderr: ${res.err.trim()}`;

/** The edit was refused with exit 1, naming each of `words` on stderr, and nothing was written. */
const assertRefused = ({ gh, res }, words) => {
  assert.strictEqual(res.code, 1, said(res));
  for (const word of words) assert.ok(res.err.includes(word), `names ${word}, got: ${res.err}`);
  assert.deepStrictEqual(gh.writes(), [], 'nothing is written');
};

/** The edit landed: exit 0, one `gh issue edit`, and #7 holding the new title and `text`. */
const assertWritten = ({ gh, res }, text) => {
  assert.strictEqual(res.code, 0, said(res));
  assert.strictEqual(gh.calls().filter((argv) => argv[0] === 'issue' && argv[1] === 'edit').length, 1, `one gh call writes both, got: ${fmtCalls(gh.calls())}`);
  const { title, body } = gh.issue(SLUG, 7);
  assert.deepStrictEqual({ title, body }, { title: 'desktop: the window flickers on wake', body: text });
};

describe('workkit issue edit --body: an issue rewritten', () => {
  test('case 26: an issue changed after --read-at is refused, saying so, and nothing is written', () => {
    const { gh, res } = edited(OLD_BODY, rewritten(OLD_WORDS), { readAt: BEFORE_THAT });
    assertRefused({ gh, res }, []);
    assert.match(res.err, /\bchanged\b/, `says it changed, got: ${res.err}`);
  });

  test('case 27: an old issue whose link the new text lacks is refused naming the link; with every fact there, one gh call writes the title and the body', () => {
    assertRefused(edited(OLD_BODY, rewritten(OLD_WORDS.replace(LINK, 'the usual place'))), [LINK]);
    const whole = rewritten(OLD_WORDS);
    assertWritten(edited(OLD_BODY, whole), whole);
  });

  test('case 27: a new text that keeps none of the old one\'s facts names each: a link, an issue number, a login, a number, a code span, quoted words and a code block\'s line', () => {
    assertRefused(edited(OLD_BODY, rewritten('The window flickers.')), FACTS);
  });

  test('case 40: a link kept only as the start of a longer one, and an issue number kept only under another repo\'s name, are both named as lost', () => {
    const text = OLD_WORDS.replace(LINK, `${LINK}/2`).replace('#482', 'acme/app#482');
    const { gh, res } = edited(OLD_BODY, rewritten(text));
    assertRefused({ gh, res }, []);
    // Each fact as it stood, so neither longer spelling can stand for one.
    for (const fact of [/https:\/\/example\.com\/flicker\/log(?!\/)/, /(?<!\w)#482\b/]) assert.match(res.err, fact);
  });

  test('case 71: a quote, a code span or a code block\'s line that held an em dash is kept with a comma, a colon, a semicolon, a hyphen, a parenthesis, a full stop or the dash itself in its place; with a word of it changed or gone, that fact alone is named as lost', async () => {
    const DASH = ' \u2014 ';
    const words = (mark) => `He said "Lamp${mark}Tool: X". It runs \`wake${mark}twice\`:\n\n\`\`\`\nnpm run wake${mark}slowly\n\`\`\``;
    const old = { number: 7, title: TITLE, body: bodyOf([['## Description', words(DASH)]]), labels: [{ name: 'status:inbox' }] };
    const refusalOf = async (text) => (await rewriteRefusal(old, { title: TITLE, body: rewritten(text) })) ?? '';

    for (const mark of [', ', ': ', '; ', ' - ', ' (', ') ', '. ', DASH]) assert.strictEqual(await refusalOf(words(mark)), '', `with ${JSON.stringify(mark)} in its place`);
    const lost = { 'Tool: X': ['Tool: Y', 'X'], twice: ['once', ''], slowly: ['fast', ''] };
    for (const [fact, changes] of Object.entries(lost)) {
      for (const change of changes) {
        const refusal = await refusalOf(words(': ').replace(fact, change));
        assert.deepStrictEqual(Object.keys(lost).filter((one) => refusal.includes(one)), [fact], `${fact} become ${JSON.stringify(change)}, got: ${refusal}`);
      }
    }
  });

  test('case 28: an issue already in the format is written without one of its links', () => {
    const without = rewritten('The window flickers.');
    assertWritten(edited(rewritten(OLD_WORDS), without), without);
  });

  test('case 29: a new text with an empty heading is refused, naming it', () => {
    const texts = { '## Problem': OLD_WORDS, '## Done': '<!-- later -->' };
    const text = bodyOf([...FILED.map(([heading, was]) => [heading, texts[heading] ?? was]), SMALL]);
    assertRefused(edited(OLD_BODY, text), ['## Done is empty']);
  });

  test('case 62: in a Claude session, where the gh shim judges the edit too, a rewrite of an old issue lands with one gh issue edit', () => {
    const whole = rewritten(OLD_WORDS);
    const landed = edited(OLD_BODY, whole, { session: true });
    assertWritten(landed, whole);
    assert.strictEqual(landed.journal().length, 1, 'the shim let one write through');
  });
});

describe('workkit issue edit --title: a title alone', () => {
  /** A world holding issue #7 in the old shape, and the edit of its title alone to `title`. */
  const retitled = (title) => {
    const { gh, verb } = mkWorld([{ number: 7, title: TITLE, body: OLD_BODY, labels: ['status:inbox'] }]);
    return { gh, res: verb(['edit', SLUG, '7', '--title', title]) };
  };

  test('case 52: a title that does not fit is refused, naming why, and nothing is written; one that fits is written, the old body left alone', () => {
    assertRefused(retitled('The window flickers'), ['the title is not "area: problem"']);
    const { gh, res } = retitled('desktop: the window flickers on wake');
    assert.strictEqual(res.code, 0, said(res));
    assert.deepStrictEqual(gh.writes(), [{ slug: SLUG, number: 7, op: 'title' }], 'the title is the one write');
    assert.strictEqual(gh.issue(SLUG, 7).title, 'desktop: the window flickers on wake');
  });
});

describe('workkit issue edit: a pull request\'s own text, which has no format', () => {
  /** A world whose #7 is a pull request, and the edit of it by `args`, `text` on stdin. */
  const editing = (args, text) => {
    const { gh, verb } = mkWorld([{ number: 7, title: 'Add the lamp', body: 'What this does.', labels: [], url: `https://github.com/${SLUG}/pull/7` }]);
    return { gh, res: verb(['edit', SLUG, '7', ...args], text) };
  };

  test('its new body lands as it is, unless the pull request changed after --read-at', () => {
    const { gh, res } = editing(['--body', '--read-at', UPDATED], 'New words.');
    assert.strictEqual(res.code, 0, said(res));
    assert.strictEqual(gh.issue(SLUG, 7).body, 'New words.');
    assertRefused(editing(['--body', '--read-at', BEFORE_THAT], 'New words.'), ['changed']);
  });

  test('its new title lands as it is', () => {
    const { gh, res } = editing(['--title', 'Add the lamp and its switch']);
    assert.strictEqual(res.code, 0, said(res));
    assert.strictEqual(gh.issue(SLUG, 7).title, 'Add the lamp and its switch');
  });
});

describe('workkit issue check: the open issues not in the format', () => {
  const issue = (number, body, status) => ({ number, title: TITLE, body, labels: [`status:${status}`, 'type:bug'] });
  /** The issues a run listed, by number, each with its status and its misses. */
  const listed = (out) => [...out.matchAll(/^#(\d+) \[(?:status:)?(\w+)\]: (.+)$/gm)].map(([, n, status, misses]) => [Number(n), status, misses]);

  test('case 30: of three open issues the one in the old shape is listed, exit 1; named alone, the ones in the format list nothing, exit 0', () => {
    const { gh, verb } = mkWorld([issue(7, AS_FILED, 'inbox'), issue(8, OLD_SHAPE, 'blocked'), issue(9, SMALL_ITEM, 'specced')]);
    const all = verb(['check', SLUG]);
    assert.strictEqual(all.code, 1, said(all));
    assert.deepStrictEqual(listed(all.out).map(([n, status]) => [n, status]), [[8, 'blocked']], said(all));
    for (const [heading] of FILED) assert.ok(listed(all.out)[0][2].includes(`${heading} is missing`), `names ${heading}, got: ${all.out}`);

    const named = verb(['check', SLUG, '7', '9']);
    assert.strictEqual(named.code, 0, said(named));
    assert.deepStrictEqual(listed(named.out), [], said(named));
    assert.deepStrictEqual(gh.writes(), [], 'it writes nothing');
  });

  test('case 30: an issue at status:specced owes the whole list, one at any other status the five', () => {
    const { verb } = mkWorld([issue(7, AS_FILED, 'building'), issue(8, AS_FILED, 'specced')]);
    const res = verb(['check', SLUG]);
    assert.strictEqual(res.code, 1, said(res));
    assert.deepStrictEqual(listed(res.out).map(([n]) => n), [8], said(res));
    assert.match(res.out, /## Spec is missing/);
  });
});
