// Tests for `workkit work show`, `workkit work new <work>` and `workkit work take <work>`, run whole from the repo with the chat's
// session id: `show` lists each work folder with its holder and first Active line, a hold over a day old released; `new` seeds the
// folder's session.md from the template and the chat holds it, refusing a folder whose session.md is there or a name off the rule;
// `take` moves a folder another chat holds to this one, and names the notes to read first; either releases the chat's own folder first, deleting it when empty. A repo
// whose settings file does not parse is refused with its fault. A batch verb of a chat holding none says how to hold one, and that
// way works. The rule's own table: test/hooks/work.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { mods } = require('../../lib/mods-inputs');
const {
  mkWorkWorld, sessionDoc, said, TEMPLATE,
} = require('./helpers');

const A = 'sessA';
const B = 'sessB';
const HOUR = 3600e3;

/** The work folder chat `session` holds by its marker, or null. */
const heldBy = (w, session) => {
  const m = w.marker(session);
  return m && m.held === true ? path.basename(m.folder) : null;
};

/** Every entry under the repo's .workkit/state/, by its path from there, in order. */
const stateTree = (w) => {
  const state = path.dirname(w.folder('x'));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = path.relative(state, path.join(dir, e.name));
    return e.isDirectory() ? [rel, ...walk(path.join(dir, e.name))] : [rel];
  });
  return fs.existsSync(state) ? walk(state).sort() : [];
};

describe('workkit work show', () => {
  test('harness held by this chat, docs by another and notes released with nothing active: one line each in name order, nothing written; a repo with none: work: no work folder', () => {
    const w = mkWorkWorld({ folders: { harness: { session: sessionDoc('#12: the harness hooks, mid-build') }, docs: { session: sessionDoc('#30: the docs pass') }, notes: {} } });
    w.mark(A, 'harness', true);
    w.mark(B, 'docs', true);
    const tree = stateTree(w);
    const res = w.work(['show'], { session: A });
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(res.out.trim().split('\n'), [
      'docs [held by another chat]: #30: the docs pass',
      'harness [held by this chat]: #12: the harness hooks, mid-build',
      'notes [released]: nothing active',
    ]);
    assert.deepStrictEqual(stateTree(w), tree, 'nothing made or removed under .workkit/state/');
    const empty = mkWorkWorld().work(['show'], { session: A });
    assert.strictEqual(empty.code, 0, `show exits 0 (${said(empty)})`);
    assert.strictEqual(empty.out.trim(), 'work: no work folder');
  });

  test('docs held by a chat whose marker was last written 25 hours ago, harness by one written 23 hours ago: docs lists released, harness held by another chat', () => {
    const w = mkWorkWorld({ folders: { harness: { session: sessionDoc('#12: the harness hooks, mid-build') }, docs: { session: sessionDoc('#30: the docs pass') } } });
    w.mark(B, 'docs', true);
    w.age(B, 25 * HOUR);
    w.mark('sessC', 'harness', true);
    w.age('sessC', 23 * HOUR);
    const res = w.work(['show'], { session: A });
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(res.out.trim().split('\n'), [
      'docs [released]: #30: the docs pass',
      'harness [held by another chat]: #12: the harness hooks, mid-build',
    ]);
  });

  test('a repo whose settings turn workkit off: show, new and take each exit 1 saying no work folder was made or listed, nothing made', () => {
    const w = mkWorkWorld({ folders: { docs: {} } });
    fs.writeFileSync(path.join(w.root, '.workkit', 'settings.json'), `${JSON.stringify({ enabled: false })}\n`);
    const tree = stateTree(w);
    for (const args of [['show'], ['new', 'harness'], ['take', 'docs']]) {
      const res = w.work(args, { session: A });
      assert.strictEqual(res.code, 1, `${args[0]} exits 1 (${said(res)})`);
      assert.match(res.err, /is not a participating repo, so no work folder was made or listed here;/, `${args[0]} says what it left undone (${said(res)})`);
    }
    assert.deepStrictEqual(stateTree(w), tree, 'nothing made or removed under .workkit/state/');
  });
});

describe('workkit work in a repo whose settings file does not parse', () => {
  test('case 14: show exits 1, its refusal naming the file and the fault, and never says that workkit enable joins the repo', () => {
    const w = mkWorkWorld({ folders: { docs: {} } });
    fs.writeFileSync(path.join(w.root, '.workkit', 'settings.json'), '{ "enabled": true, }\n');
    const res = w.work(['show'], { session: A });
    assert.strictEqual(res.code, 1, `show exits 1 (${said(res)})`);
    assert.match(res.err, /settings\.json is not valid JSON: .+, so no work folder was made or listed here; fix it or remove it$/m, `the fault, and what it left undone (${said(res)})`);
    assert.doesNotMatch(`${res.out}${res.err}`, /workkit enable/, `a repo that may have said yes is not told to join (${said(res)})`);
  });
});

describe('workkit work new', () => {
  test('new harness: its session.md is the template and the chat holds it; new harness again, new Harness! and new a-b-c-d: each refused, nothing made', () => {
    const w = mkWorkWorld();
    const res = w.work(['new', 'harness'], { session: A });
    assert.strictEqual(res.code, 0, `new harness exits 0 (${said(res)})`);
    assert.strictEqual(fs.readFileSync(path.join(w.folder('harness'), 'session.md'), 'utf8'), TEMPLATE, 'seeded from the template');
    assert.strictEqual(heldBy(w, A), 'harness', 'the chat holds it');
    const tree = stateTree(w);
    const marker = w.markText(A);
    for (const name of ['harness', 'Harness!', 'a-b-c-d']) {
      const refused = w.work(['new', name], { session: A });
      assert.notStrictEqual(refused.code, 0, `new ${name} is refused (${said(refused)})`);
      if (name === 'harness') assert.ok(refused.err.includes(`${w.kitFolder('harness')} is there already`), `the refusal names the folder (${said(refused)})`);
      assert.deepStrictEqual(stateTree(w), tree, `new ${name}: nothing made under .workkit/state/`);
      assert.strictEqual(w.markText(A), marker, `new ${name}: the chat's marker as it was`);
    }
  });

  test('new harness over a harness folder holding a plugin file and no session.md: its session.md is seeded, the plugin file kept, and the chat holds it', () => {
    const w = mkWorkWorld({ folders: { harness: { session: null, files: { 'held.md': '- #12: build it\n' } } } });
    const res = w.work(['new', 'harness'], { session: A });
    assert.strictEqual(res.code, 0, `new harness exits 0 (${said(res)})`);
    assert.strictEqual(fs.readFileSync(path.join(w.folder('harness'), 'session.md'), 'utf8'), TEMPLATE, 'seeded from the template');
    assert.strictEqual(fs.readFileSync(path.join(w.folder('harness'), 'held.md'), 'utf8'), '- #12: build it\n', 'the plugin file as it was');
    assert.strictEqual(heldBy(w, A), 'harness', 'the chat holds it');
  });
});

describe('workkit work take', () => {
  test('take docs with no docs folder: exit 1 naming the repo and workkit work new docs, nothing made, the marker as it was', () => {
    const w = mkWorkWorld({ folders: { harness: { session: sessionDoc('#12: the harness hooks') } } });
    const tree = stateTree(w);
    const res = w.work(['take', 'docs'], { session: A });
    assert.strictEqual(res.code, 1, `take docs exits 1 (${said(res)})`);
    assert.ok(res.err.includes(`there is no work folder docs in ${w.feedRoot()}; start it with workkit work new docs`), `the refusal names the repo (${said(res)})`);
    assert.deepStrictEqual([stateTree(w), w.marker(A)], [tree, null], 'nothing made, no marker');
  });

  test('take harness, its session.md holding text: the last line names that file as the one to read first; taken again, or docs holding only the seed: no such line', () => {
    const w = mkWorkWorld({ folders: { harness: { session: sessionDoc('#12: the harness hooks, mid-build') }, docs: {} } });
    const took = w.work(['take', 'harness'], { session: A });
    assert.strictEqual(took.code, 0, `take harness exits 0 (${said(took)})`);
    const last = took.out.trim().split('\n').pop();
    assert.ok(last.includes(`${w.kitFolder('harness')}/session.md`), `the last line names the file (${said(took)})`);
    assert.match(last, /\bfirst\b/, `as the one to read first (${said(took)})`);
    for (const [what, work] of [['a folder it holds already', 'harness'], ['a folder holding only the seed', 'docs']]) {
      const res = w.work(['take', work], { session: A });
      assert.strictEqual(res.code, 0, `${what}: take exits 0 (${said(res)})`);
      assert.doesNotMatch(res.out, /session\.md/, `${what}: no file to read (${said(res)})`);
    }
  });

  test('take harness while another chat holds it: this chat holds it, and the other chat\'s marker reads held: false', () => {
    const w = mkWorkWorld({ folders: { harness: { session: sessionDoc('#12: the harness hooks, mid-build') } } });
    w.mark(B, 'harness', true);
    const res = w.work(['take', 'harness'], { session: A });
    assert.strictEqual(res.code, 0, `take exits 0 (${said(res)})`);
    assert.strictEqual(heldBy(w, A), 'harness', 'this chat holds harness');
    assert.deepStrictEqual(w.holders('harness'), [A], 'and no other chat does');
    const theirs = w.marker(B);
    assert.deepStrictEqual([theirs && theirs.held, theirs && path.basename(theirs.folder)], [false, 'harness'], 'the other chat\'s marker: held: false, still naming harness');
  });

  test('take harness, held by a chat whose marker was last written 25 hours ago: this chat holds it, names no chat it took it from, and that marker reads held: false', () => {
    const w = mkWorkWorld({ folders: { harness: { session: sessionDoc('#12: the harness hooks, mid-build') } } });
    w.mark(B, 'harness', true);
    w.age(B, 25 * HOUR);
    const res = w.work(['take', 'harness'], { session: A });
    assert.strictEqual(res.code, 0, `take exits 0 (${said(res)})`);
    assert.strictEqual(heldBy(w, A), 'harness', 'this chat holds harness');
    assert.doesNotMatch(res.out, /took harness from/, `a dead chat is named as none (${said(res)})`);
    assert.strictEqual(w.marker(B).held, false, 'the dead chat\'s marker reads held: false');
  });

  test('a chat holding docs takes harness: docs is released first, deleted when it holds only the seed, kept and released when it holds a content line', () => {
    for (const [docs, kept] of [[undefined, false], [sessionDoc('#30: the docs pass'), true]]) {
      const w = mkWorkWorld({ folders: { docs: { session: docs }, harness: { session: sessionDoc('#12: the harness hooks, mid-build') } } });
      w.mark(A, 'docs', true);
      const res = w.work(['take', 'harness'], { session: A });
      assert.strictEqual(res.code, 0, `take exits 0 (${said(res)})`);
      assert.strictEqual(heldBy(w, A), 'harness', 'the chat holds harness');
      assert.strictEqual(fs.existsSync(w.folder('docs')), kept, kept ? 'docs with a content line stays' : 'docs holding only the seed is deleted');
      assert.deepStrictEqual(w.holders('docs'), [], 'and no chat holds docs');
    }
  });
});

describe('workkit batch by a chat holding no work folder', () => {
  test('batch show refuses with the no-folder line; after the take it names, workkit work take docs, the chat holds docs and batch show runs', () => {
    const w = mkWorkWorld({ folders: { docs: { session: sessionDoc('#30: the docs pass') } } });
    const refused = w.batch(['show'], { session: A });
    assert.notStrictEqual(refused.code, 0, `show is refused (${said(refused)})`);
    assert.ok(`${refused.out}\n${refused.err}`.includes(mods('work').NO_FOLDER), `the no-folder line (${said(refused)})`);
    const took = w.work(['take', 'docs'], { session: A });
    assert.strictEqual(took.code, 0, `take docs exits 0 (${said(took)})`);
    assert.strictEqual(heldBy(w, A), 'docs', 'the chat holds docs');
    const shown = w.batch(['show'], { session: A });
    assert.strictEqual(shown.code, 0, `show exits 0 holding docs (${said(shown)})`);
  });
});
