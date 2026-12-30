// Tests for the work folder's pure rules in hooks/mods/work.js and the $.workkit noun's answers about it
// (hooks/mods/noun.js): the name rule (workNameRefusal), who holds a folder by each marker's age (holdersOf), whose
// it is when two markers name it (workStep), the files that count empty (folderEmpty), the marker's text (workMarkerText) as the noun reads
// it back (workFolderOf), and the folder's files (planPath, sessionFile). The verbs that apply the name rule:
// test/scripts/work/verbs.test.js; the take, release and delete: test/scripts/work/feed.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const work = () => mods('work');
const noun = () => mods('noun').workkit;

// A refusal is any answer that says something: a line, or a list holding one.
const refuses = (answer) => (Array.isArray(answer) ? answer.length > 0 : Boolean(answer));

const FOLDER = '/w/repo/.workkit/state/harness';

describe('work: the name rule', () => {
  test('one to three lowercase words of letters and digits joined by -: harness, newsletter-images, v2-docs, a-b-c, held and aside pass', () => {
    for (const name of ['harness', 'newsletter-images', 'v2-docs', 'a-b-c', 'held', 'aside']) {
      assert.strictEqual(refuses(work().workNameRefusal(name)), false, `${name} passes`);
    }
  });

  test('a-b-c-d, Harness, harness!, news_letter, -docs, docs-, a--b, two words and an empty name: each refused', () => {
    for (const name of ['a-b-c-d', 'Harness', 'harness!', 'news_letter', '-docs', 'docs-', 'a--b', 'two words', '']) {
      assert.strictEqual(refuses(work().workNameRefusal(name)), true, `${JSON.stringify(name)} is refused`);
    }
  });
});

describe('work: who holds a folder, and when it is empty', () => {
  const HOUR = 3600e3;
  const NOW = 1_800_000_000_000;

  test('holdersOf: a held marker last written 23 hours ago holds its folder; one written 25 hours ago, or held: false, holds none', () => {
    const marker = (key, folder, ageHours, isHeld = true) => ({ key, text: work().workMarkerText({ folder: `/w/repo/.workkit/state/${folder}`, held: isHeld }), mtimeMs: NOW - ageHours * HOUR });
    const holders = work().holdersOf([marker('live', 'harness', 23), marker('dead', 'docs', 25), marker('gone', 'notes', 1, false)], NOW);
    assert.deepStrictEqual([...holders], [['/w/repo/.workkit/state/harness', 'live']]);
  });

  test('a take whose two markers were written at one moment, 25 hours ago: a start of the chat that took harness holds it, one of the chat it was taken from holds none', () => {
    const at = (key, held) => ({ key, text: work().workMarkerText({ folder: FOLDER, held }), mtimeMs: NOW - 25 * HOUR });
    const states = { '/w/repo': [{ name: 'harness', text: '# Session\n' }] };
    const [from, taker] = [at('sessA', false), at('sessB', true)];
    for (const markers of [[from, taker], [taker, from]]) {
      const startOf = (session) => work().workStep({ op: 'start', session }, {
        now: NOW, markers, states, entries: null,
      }).answer.folder;
      assert.deepStrictEqual([startOf('sessA'), startOf('sessB')], [null, FOLDER], `${markers[0].key}'s marker read first`);
    }
  });

  test('folderEmpty: the seed beside a .DS_Store, a Thumbs.db and a batch.json.tmp.<pid>, each with bytes, is empty; a notes.txt or a batch.json.tmp.<word> with bytes is not', () => {
    const file = (name, text) => ({ name, text, dir: false });
    const strays = [file('session.md', '# Session\n\n## Active\n'), file('.DS_Store', 'Bud1'), file('Thumbs.db', 'x'), file('batch.json.tmp.4242', '{"bat')];
    assert.strictEqual(work().folderEmpty(strays), true, 'the strays alone');
    assert.strictEqual(work().folderEmpty([...strays, file('notes.txt', 'a line')]), false, 'a notes.txt with bytes');
    assert.strictEqual(work().folderEmpty([...strays, file('batch.json.tmp.mine', 'x')]), false, 'a temp name that is no pid');
  });
});

describe('work: a take or new the step refuses', () => {
  const ROOT = '/w/repo';
  const read = { now: 0, markers: [], states: { [ROOT]: [{ name: 'harness', text: '# Session\n' }] }, entries: null };
  const step = (op, name) => work().workStep({ op, root: ROOT, session: 'sessA', work: name }, read);

  test('take docs, absent: the answer is { absent: true } with no writes; new harness, there: { exists: its folder }, nothing seeded', () => {
    const taken = step('take', 'docs');
    assert.deepStrictEqual([taken.answer, taken.writes, taken.seed], [{ absent: true }, [], null], 'take of an absent folder');
    const made = step('new', 'harness');
    assert.deepStrictEqual([made.answer, made.writes, made.seed], [{ exists: `${ROOT}/.workkit/state/harness` }, [], null], 'new over a folder holding a session.md');
  });
});

describe('work: the marker as the noun reads it', () => {
  test('workMarkerText is one JSON line of the folder and held; workFolderOf answers the folder for held: true, and null for held: false, empty text and text that does not parse', async () => {
    const held = work().workMarkerText({ folder: FOLDER, held: true });
    const released = work().workMarkerText({ folder: FOLDER, held: false });
    assert.strictEqual(held.trimEnd().includes('\n'), false, 'one line');
    assert.deepStrictEqual(JSON.parse(held), { folder: FOLDER, held: true }, 'the held marker\'s fields');
    assert.deepStrictEqual(JSON.parse(released), { folder: FOLDER, held: false }, 'the released marker\'s fields');
    assert.strictEqual(await noun().workFolderOf({ text: held }), FOLDER, 'a held marker');
    for (const text of [released, '', '{ "folder": ']) {
      assert.strictEqual(await noun().workFolderOf({ text }), null, `${JSON.stringify(text)}: none`);
    }
  });

  test('workMarkerPath is the chat\'s claude-work marker in the machine folder; planPath and sessionFile are the folder\'s batch.json and session.md', async () => {
    const tester = { HOME: '/home/tester' };
    assert.strictEqual(await noun().workMarkerPath({ sessionId: 'sess-wire', env: tester, platform: 'linux' }), '/home/tester/.workkit/markers/claude-work/sess_wire', 'under HOME');
    assert.strictEqual(await noun().workMarkerPath({ sessionId: 'sess-wire', env: { ...tester, WORKKIT_USER_DIR: '/kit/state' }, platform: 'linux' }), '/kit/state/markers/claude-work/sess_wire', 'under WORKKIT_USER_DIR');
    assert.strictEqual(await noun().planPath({ folder: FOLDER }), `${FOLDER}/batch.json`, 'the plan');
    assert.strictEqual(await noun().sessionFile({ folder: FOLDER }), `${FOLDER}/session.md`, 'the notes');
  });
});
