// Tests for docs:session-guard's logic in hooks/mods/session-guard.js: the bounce
// (sessionGuardVerdict) holding session.md to a queue's shape, and the reminder
// (homeReminder, isGlobalAgents) on a write to one of the three homes a line can
// live in. The wiring cases are test/mods/post-tool-use.test.ts.

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { describe, test, mkTmp, WORKKIT_DIR: W } = require('../lib/harness');
const { mods, textOf, sessionFacts } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');
const { nodeHomeEnv } = require('../lib/platform');
const { mkRosterHome } = require('../lib/roster');

const SESSION = `/w/repo/${W}/state/harness/session.md`;
const verdict = (text, file = SESSION) => textOf(mods('session-guard').sessionGuardVerdict(file, text));

/** The template's shape, with `bullets` as its Active entries. */
const doc = (bullets) => ['# Session', '', '## Active', ...bullets, '', '## Queue', '', '## Notes', ''].join('\n');
const notes = (n) => Array.from({ length: n }, (_, i) => `- #${i}: a queued entry.`);

describe('session-guard: the line cap', () => {
  test('a session.md left over 40 content lines is bounced, count named', () => {
    const out = verdict(doc(notes(45)));
    assert.ok(out.includes('45 content lines'), `names the count, got: ${out}`);
    assert.ok(out.includes('40'), `names the cap, got: ${out}`);
    assert.match(out, /queue, not a journal/, `says what the file is, got: ${out}`);
  });

  test('a C:\\ spelled session.md gets the verdict the / spelling gets', () => {
    const file = `C:\\Users\\ian\\repo\\${W}\\state\\harness\\session.md`;
    // The bounce names the file, so the two are compared with that name taken out.
    const unnamed = (out) => out.replace(/^session-guard: \S+/, 'session-guard: <file>');
    assert.strictEqual(unnamed(verdict(doc(notes(45)), file)), unnamed(verdict(doc(notes(45)))), 'over the cap, the same bounce');
    assert.ok(verdict(doc(notes(45)), file).includes('45 content lines'), 'and it is a bounce');
  });

  test('at the cap there is no bounce', () => {
    assert.strictEqual(verdict(doc(notes(40))), '', 'silent');
  });

  // Exactly 40 content lines beside the scaffolding: any scaffolding line
  // wrongly counted makes 41 and bounces.
  test('headings, blockquotes, comments and blank lines do not count', () => {
    const text = [
      '# Session', '', '<!-- a seeded note about what this file is for -->', '', '## Active', ...notes(40), '',
      '## Queue', '', '> This file is a queue, not a journal.', '', '### A sub-heading', '', '## Notes', '',
    ].join('\n');
    assert.strictEqual(verdict(text), '', 'scaffolding is not content');
  });
});

describe('session-guard: the bullet cap', () => {
  test('a bullet over 350 chars is bounced, with its length and its head', () => {
    const long = `- #126 the entry that would not stop ${'x'.repeat(400)}`;
    const out = verdict(doc([long, '- #12: a short one.']));
    assert.ok(out.includes(`${long.length} chars`), `names the length ${long.length}, got: ${out}`);
    assert.ok(out.includes('350'), `names the cap, got: ${out}`);
    assert.ok(out.includes('#126 the entry that would not stop'), `names the offending bullet, got: ${out}`);
  });

  test('a bullet at 350 chars passes', () => {
    const at = `- ${'x'.repeat(348)}`;
    assert.strictEqual(at.length, 350, 'the fixture is exactly at the cap');
    assert.strictEqual(verdict(doc([at])), '', 'at the cap passes');
  });

  test('an indented `*` bullet is judged too', () => {
    assert.ok(verdict(doc([`  * ${'y'.repeat(400)}`])).length > 0, 'blocks');
  });

  test('a long line that is not a bullet is not judged as one', () => {
    assert.strictEqual(verdict(doc([`#126 ${'z'.repeat(400)}`])), '', 'not a bullet');
  });
});

describe('session-guard: scope', () => {
  test('another file in a work folder is ignored, however long', () => {
    assert.strictEqual(verdict(doc(notes(60)), `/w/repo/${W}/state/harness/notes.md`), '', 'only session.md');
  });

  test('a session.md outside a work folder is ignored, however long', () => {
    assert.strictEqual(verdict(doc(notes(60)), '/w/repo/docs/session.md'), '', 'only a work folder');
  });

  // docs:session warns past the same bar from the same constants: the scaffolding
  // fixture is 40 content lines to both, and one more is 41 to both.
  test('the caps and the content-line regex agree with the docs:session hook: its NOTE bar and this bounce agree', () => {
    const note = (text) => (mods('session').sessionContext(sessionFacts({ state: text })).context || '')
      .split('\n').some((l) => l.startsWith('NOTE:'));
    const lines = [
      '# Session', '  ## indented heading', '> quote', '   > indented quote', '<!-- note -->', '  <!-- indented -->',
      '', '   ', '\t', ...notes(40),
    ];
    assert.strictEqual(verdict(lines.join('\n')), '', 'the guard counts 40: at the cap');
    assert.strictEqual(note(lines.join('\n')), false, 'docs:session counts 40: no NOTE');
    const over = [...lines, '- #41: one more.'].join('\n');
    assert.ok(verdict(over).includes('41 content lines'), `one more is 41 to the guard, got: ${verdict(over)}`);
    assert.strictEqual(note(over), true, 'and 41 to docs:session');
    const bullet = `- ${'x'.repeat(349)}`;
    assert.ok(verdict(doc([bullet])).includes('351 chars'), "the guard's bullet cap is 350");
  });
});

const SESSION_LINE = 'session-guard: .workkit/state/<work>/session.md holds this piece of work only. A line for this repo in every chat goes in its AGENTS.md or docs/<topic>.md; a line for every repo of this user goes in ~/.claude/AGENTS.md.';
const DOCS_LINE = 'session-guard: docs/x.md holds this repo, in every chat. A line for this piece of work only goes in .workkit/state/<work>/session.md; a line for every repo of this user goes in ~/.claude/AGENTS.md.';
const GLOBAL_LINE = 'session-guard: ~/.claude/AGENTS.md holds every repo of this user. A line for this piece of work only goes in .workkit/state/<work>/session.md; a line for this repo alone goes in its AGENTS.md or docs/<topic>.md.';
const KIT_SENTENCE = 'A change to workkit itself goes on a workkit issue (itw-creative-works/workkit).';

/**
 * A scratch machine from mkTmp: its home, a repo in it, and a roster of `clones`
 * (each an enabled folder with that origin slug); no roster file when null.
 */
const machine = (clones) => {
  const clone = (slug) => {
    const dir = mkTmp('clone-');
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, '.git', 'config'), `[remote "origin"]\n\turl = https://github.com/${slug}.git\n`);
    return [dir, 'enabled'];
  };
  const home = clones ? mkRosterHome(clones.map(clone)) : mkTmp('home-reminder-');
  const env = nodeHomeEnv(home);
  return { env, io: ioIn(env), home, repo: path.join(home, 'repo') };
};

/** The reminder for each of the three homes on machine `m`, in the order session, repo docs, global. */
const reminders = (m) => Promise.all([
  [path.join(m.repo, W, 'state', 'harness', 'session.md'), `${W}/state/harness/session.md`],
  [path.join(m.repo, 'docs', 'x.md'), 'docs/x.md'],
  [path.join(m.home, '.claude', 'AGENTS.md'), null],
].map(([file, rel]) => mods('session-guard').homeReminder(file, rel, m.env, m.io)));

describe('session-guard: the reminder on a write to a home', () => {
  test('with no roster each home gets its line, and none names a workkit issue', async () => {
    assert.deepStrictEqual(await reminders(machine(null)), [SESSION_LINE, DOCS_LINE, GLOBAL_LINE]);
  });

  test('a roster whose enabled entry has the workkit origin in its display case: each line ends with the workkit-issue sentence, spelled lowercase', async () => {
    const lines = await reminders(machine(['ITW-Creative-Works/workkit']));
    [SESSION_LINE, DOCS_LINE, GLOBAL_LINE].forEach((line, i) => {
      assert.ok(lines[i].startsWith(line), `the home's line first, got: ${lines[i]}`);
      assert.ok(lines[i].endsWith(KIT_SENTENCE), `the sentence last, got: ${lines[i]}`);
    });
  });

  test('a roster without the workkit entry: no line names a workkit issue', async () => {
    assert.deepStrictEqual(await reminders(machine(['acme/other'])), [SESSION_LINE, DOCS_LINE, GLOBAL_LINE]);
  });

  test('a home of C:\\Users\\u: a write to C:/Users/u/.claude/AGENTS.md is the global file', async () => {
    const env = { USERPROFILE: 'C:\\Users\\u' };
    assert.strictEqual(await mods('session-guard').isGlobalAgents('C:/Users/u/.claude/AGENTS.md', env, ioIn(env)), true);
  });
});
