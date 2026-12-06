//
// Tests for tower/api/lib/documents.js: what each morning said (history.js has
// what it counted), read through a fake `gh` and a scratch ~/.workkit, never GitHub.
//

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');

const { documentsFrom, readable, DOCUMENT_LIMIT } = require(path.join(__dirname, '..', '..', 'tower', 'api', 'lib', 'documents.js'));
const { readDiscussions, historyFrom } = require(path.join(__dirname, '..', '..', 'tower', 'api', 'lib', 'history.js'));

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

/** A scratch ~/.workkit naming a home repo - or naming none. */
const mkHome = (repo = 'owner/private-home') => {
  const dir = mkTmp('tower-documents-');
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ version: 1, site: { repo, publish: false, url: null } }),
  );
  return dir;
};

/** The line a morning publishes, as jobs/morning/brief/stats.js renders it. */
const mark = (date) => `<!-- workkit-stats: {"v":1,"date":"${date}","totals":{"open":9,"waiting":0,"ready":0,"inFlight":0,"inbox":0,"backlog":0},"closedDay":1,"repos":{}} -->`;

/** A published brief: a digest, the news cursor, then the stats line. */
const brief = (date) => ({
  title: `brief: ${date}`,
  url: `https://github.com/owner/private-home/discussions/${date}`,
  createdAt: `${date}T09:00:00Z`,
  body: `HEADLINE: ${date} happened.\n\nIN FLIGHT: nothing.\n\n<!-- cc-news: 2.1.220 -->\n${mark(date)}\n`,
});

/** A published summary - the other kind of post on the same board. */
const daily = (date) => ({
  title: `daily: ${date}`,
  url: `https://github.com/owner/private-home/discussions/d${date}`,
  createdAt: `${date}T21:00:00Z`,
  body: `# ${date}\n\nwhat the day produced.`,
});

/** A `gh` that answers the Discussions query with `nodes`, newest first. */
const mkExec = (nodes, calls = []) => (cmd, args) => {
  calls.push([cmd, ...args]);
  if (cmd !== 'gh') throw new Error(`unexpected command: ${cmd}`);
  return JSON.stringify({ data: { repository: { discussions: { nodes } } } });
};

describe('tower/documents: every morning, and every summary beside it', () => {
  test('both kinds of post are documents, newest first, and the title says which is which', () => {
    const out = documentsFrom([brief('2026-08-03'), daily('2026-08-02'), brief('2026-08-02')]);
    assert.strictEqual(out.length, 3, 'a brief is not a different feed from a summary - the archive is the board');
    assert.deepStrictEqual(out.map((doc) => doc.kind), ['brief', 'summary', 'brief'], 'the title prefix is the whole of the question');
    assert.deepStrictEqual(out.map((doc) => doc.title), ['brief: 2026-08-03', 'daily: 2026-08-02', 'brief: 2026-08-02'], 'newest first - the order the board answered in, which is the order an archive is read in');
  });

  test('a document carries what a card and a dialog need, and the post it came from', () => {
    const [doc] = documentsFrom([brief('2026-08-03')]);
    assert.strictEqual(doc.url, 'https://github.com/owner/private-home/discussions/2026-08-03', 'the post itself');
    assert.strictEqual(doc.createdAt, '2026-08-03T09:00:00Z', 'the day it was published');
    assert.ok(doc.body.startsWith('HEADLINE: 2026-08-03 happened.'), `and the text whole: ${doc.body}`);
  });

  test('the machine markers come off, and the blank lines they leave with them', () => {
    const [doc] = documentsFrom([brief('2026-08-03')]);
    assert.ok(!doc.body.includes('workkit-stats'), 'the stats line is not something a reader should see');
    assert.ok(!doc.body.includes('cc-news'), 'nor the news cursor beside it');
    assert.strictEqual(doc.body, 'HEADLINE: 2026-08-03 happened.\n\nIN FLIGHT: nothing.', 'and what is left is the digest, with no hole where they were');
    assert.strictEqual(readable('one\n\n\n\n\ntwo'), 'one\n\ntwo', 'three blank lines in a row is a gap, not a paragraph');
    assert.strictEqual(readable(null), '', 'and a post with no body at all is the empty string, never a throw');
  });

  test('a post with no title is no document', () => {
    // The kind is decided by the title, so a node without one cannot be placed -
    // and it is the shape a read of another schema comes back in.
    const out = documentsFrom([{ title: '', url: 'u', createdAt: null, body: 'orphan' }, daily('2026-08-02')]);
    assert.strictEqual(out.length, 1, 'it is left out rather than filed as a summary');
    assert.strictEqual(out[0].kind, 'summary', 'and the one with a title is placed by it');
  });

  test('nothing to read is an empty archive, never a throw', () => {
    assert.strictEqual(documentsFrom(null).length, 0, 'a read that failed hands over null, and the caller says the sentence for it');
    assert.strictEqual(documentsFrom([]).length, 0, 'a board with nothing on it has an empty archive');
  });

  test('the archive is capped, keeping the newest', () => {
    const nodes = [];
    for (let i = 0; i < DOCUMENT_LIMIT + 10; i++) nodes.push(brief(`2026-06-${String(60 - i).padStart(2, '0')}`));
    const out = documentsFrom(nodes);
    assert.strictEqual(out.length, DOCUMENT_LIMIT, `${DOCUMENT_LIMIT} documents at most - the bodies ride the payload`);
    assert.strictEqual(out[0].title, 'brief: 2026-06-60', 'the newest post is the first one');
  });
});

describe('tower/documents: one read, two readings', () => {
  test('the read carries the fields a card needs, off the query the series already made', () => {
    const home = mkHome();
    const calls = [];
    const { nodes } = readDiscussions({ workflowHome: home, exec: mkExec([brief('2026-08-03')], calls) });
    assert.strictEqual(calls.length, 1, 'one round trip');
    const argv = calls[0].join(' ');
    for (const field of ['title', 'url', 'createdAt', 'body']) {
      assert.ok(argv.includes(field), `the query asks for ${field}: ${argv}`);
    }
    assert.strictEqual(nodes.length, 1, 'and the board comes back');
    cleanup(home);
  });

  test('the archive and the series are two readings of that one read', () => {
    const home = mkHome();
    const calls = [];
    const { nodes } = readDiscussions({ workflowHome: home, exec: mkExec([brief('2026-08-03'), daily('2026-08-02')], calls) });
    assert.strictEqual(documentsFrom(nodes).length, 2, 'the archive is both posts');
    assert.strictEqual(historyFrom(nodes).length, 1, 'the series is the one that carried a stats line');
    assert.strictEqual(calls.length, 1, 'and asking both questions cost one round trip, not two');
    cleanup(home);
  });

  test('a node of another shape is normalized at the read, never defended against twice', () => {
    const home = mkHome();
    const { nodes } = readDiscussions({
      workflowHome: home,
      exec: mkExec([null, { title: 7 }, { title: 'daily: 2026-08-02' }]),
    });
    assert.strictEqual(nodes.length, 2, 'a null node is not a post');
    assert.strictEqual(nodes[0].title, '', 'a title that is not a string is no title');
    assert.strictEqual(nodes[1].body, '', 'a post that answered with no body reads as empty');
    assert.strictEqual(nodes[1].url, '', 'and with no url as unlinked');
    assert.strictEqual(documentsFrom(nodes).length, 1, 'so the archive is the one post that can be placed');
    cleanup(home);
  });

  test('a read that could not be made is null, which is not an empty archive', () => {
    const home = mkHome();
    assert.strictEqual(readDiscussions({ workflowHome: home, exec: () => { throw new Error('gh: not authenticated'); } }).nodes, null, 'a read that failed');
    assert.strictEqual(readDiscussions({ workflowHome: home, exec: () => 'not json at all' }).nodes, null, 'an answer of another shape');
    const noHome = mkHome(null);
    assert.strictEqual(readDiscussions({
      workflowHome: noHome,
      exec: () => { throw new Error('gh must not be called at all'); },
    }).nodes, null, 'a machine with nowhere to read from never asks');
    cleanup(home); cleanup(noHome);
  });
});
