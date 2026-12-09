//
// Tests for tower/api/server.js: the read endpoints.
// The shared prologue (the world factory, the server start, the request helpers) is ./helpers.js.
//

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { gitPath } = require('../../lib/platform');
const {
  cleanup, SLUG, mkWorld, BOARD_PAGES, pageTheBoard, limitDiscussions, start, getJson, sweptBoard, ghCalls, tiles, scriptHead,
} = require('./helpers');

describe('tower/api/server: the read endpoints', () => {
  test('/api/repos serves the discovered roster', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/repos');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.length, 1, 'one repo in the fixture root');
    assert.strictEqual(body[0].slug, SLUG, 'with its origin slug');
    assert.strictEqual(body[0].path, gitPath(w.repo), 'and its path');
    cleanup(w.root);
  });

  test('/api/brief assembles the morning from the same board and health', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/brief');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.ok, true, 'the sweep behind it succeeded');
    // The fixture board is one specced issue and one blocked one.
    assert.strictEqual(body.counts.waiting, 1, 'the blocked issue is waiting on a human');
    assert.strictEqual(body.waiting[0].number, 18, 'and it is named');
    assert.strictEqual(body.counts.ready, 1, 'the specced issue is unclaimed, so it is ready');
    assert.match(body.headline, /waiting on a decision/, 'the headline leads with the decision');
    // The fixture repo has an unreleased CHANGELOG entry and no tag.
    assert.strictEqual(body.warnings.length, 1, 'the repo has work sitting on the table');
    assert.strictEqual(body.warnings[0].repo, SLUG, 'named by its slug');
    // The same board asked one question further - what this morning could move.
    assert.strictEqual(body.nextUp.length, 1, 'the one repo has actionable work');
    assert.deepStrictEqual(body.nextUp[0].items.map((i) => i.number), [18, 17], 'the decision leads, then the spec waiting on the go');
    cleanup(w.root);
  });

  test('/api/brief never composes from half a board - it waits for the last page', async (t) => {
    // The board is drawn as it arrives; a morning is not: a brief composed from
    // whatever pages landed counts a repo's issues wrong, so it reads the last
    // finished board. The pause pins the state: the request lands mid-round and
    // is served as that round ends, with a page still to fetch.
    const w = pageTheBoard(mkWorld(), { pause: 60 });
    const c = await start(w);
    t.after(() => c.stop());

    const partial = await getJson(c, '/api/board');
    assert.strictEqual(partial.body.repos[0].loading, true, 'a sweep is in flight, and /api/board says so');
    assert.strictEqual(partial.body.issues.length, 1, 'with one page of three issues on it');

    const { body } = await getJson(c, '/api/brief');
    assert.strictEqual(body.ok, true, 'the morning is composed');
    assert.strictEqual(body.counts.open, 3, 'from every page, not the one that had landed');
    assert.strictEqual(body.counts.qa, 1, 'the issue that arrived on page two is counted');
    assert.strictEqual(body.counts.inbox, 1, 'and so is the one beside it');
    assert.strictEqual(body.repoCounts[0].open, 3, 'and the repo it publishes a series from is whole');
    assert.strictEqual(ghCalls(w, 'api').length, BOARD_PAGES.length, 'it asked for the pages itself rather than answering without them');

    // What it drove to the end is the board itself, not a copy of one.
    const after = await getJson(c, '/api/board');
    assert.strictEqual(after.body.issues.length, 3, 'the sweep the brief settled is what everyone else now reads');
    assert.strictEqual(after.body.repos[0].loading, undefined, 'finished, and saying so by saying nothing');
    cleanup(w.root);
  });

  test('/api/brief carries the published summaries, read once per board minute', async (t) => {
    const w = mkWorld();
    // The machine's hand-edited settings, naming the home repo the summaries are
    // published on - without one there is no board of them to read.
    fs.writeFileSync(
      path.join(w.root, 'workflow-home', 'settings.json'),
      JSON.stringify({ site: { repo: 'owner/private-home', publish: false, url: null } }),
    );
    w.discussions = [
      { title: 'brief: 2026-08-03', url: 'https://github.com/owner/private-home/discussions/3', createdAt: '2026-08-03T09:00:00Z' },
      { title: 'daily: 2026-08-02', url: 'https://github.com/owner/private-home/discussions/2', createdAt: '2026-08-02T09:00:00Z' },
    ];
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/brief');
    assert.strictEqual(body.findings.title, 'daily: 2026-08-02', 'what yesterday produced');
    assert.strictEqual(body.findings.url, 'https://github.com/owner/private-home/discussions/2', 'linked to the post itself');
    // The week rides on Mondays only, which is a fact about the day this suite
    // runs on - the rule itself is summaries.test.js's.
    assert.strictEqual('week' in body, new Date().getDay() === 1, 'and the rollup only on a Monday');

    const asked = () => w.calls.filter((call) => call.join(' ').includes('discussions(first')).length;
    const first = asked();
    assert.ok(first >= 1, 'the summaries were read');
    await getJson(c, '/api/brief');
    assert.strictEqual(asked(), first, 'a second poll inside the minute was served from memory');
    cleanup(w.root);
  });

  test('/api/brief carries the board over time, read off the published briefs', async (t) => {
    // The history is the one thing on this payload a live sweep cannot answer:
    // the mornings before this one, each recorded in the brief it published.
    const w = mkWorld();
    fs.writeFileSync(
      path.join(w.root, 'workflow-home', 'settings.json'),
      JSON.stringify({ site: { repo: 'owner/private-home', publish: false, url: null } }),
    );
    const mark = (date, open) => `<!-- workkit-stats: {"v":1,"date":"${date}","totals":{"open":${open},"waiting":1,"ready":0,"inFlight":0,"inbox":2,"backlog":0},"closedDay":3,"repos":{"owner/repo":{"open":${open}}}} -->`;
    w.discussions = [
      { title: 'brief: 2026-08-03', body: `HEADLINE: today.\n${mark('2026-08-03', 12)}\n` },
      { title: 'brief: 2026-08-02', body: 'HEADLINE: a morning before the block existed.\n' },
      { title: 'brief: 2026-08-01', body: `HEADLINE: two days ago.\n${mark('2026-08-01', 15)}\n` },
    ];
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/brief');
    assert.strictEqual(body.history.length, 2, 'the two mornings that recorded themselves');
    assert.deepStrictEqual(body.history.map((entry) => entry.date), ['2026-08-01', '2026-08-03'], 'oldest first, the order a chart draws in');
    assert.strictEqual(body.history[1].totals.open, 12, 'and the numbers each one carried');
    assert.strictEqual(body.closedDay, 0, 'while today’s closed count comes from the sweep, not from the history');
    cleanup(w.root);
  });

  test('/api/brief carries the mornings themselves, off that same read', async (t) => {
    // A body is the one thing on this payload nothing else supplies: the numbers
    // are what the posts counted, the texts what they said, both off the one
    // Discussions read, so the archive costs no round trip.
    const w = mkWorld();
    fs.writeFileSync(
      path.join(w.root, 'workflow-home', 'settings.json'),
      JSON.stringify({ site: { repo: 'owner/private-home', publish: false, url: null } }),
    );
    w.discussions = [
      {
        title: 'brief: 2026-08-03',
        url: 'https://github.com/owner/private-home/discussions/3',
        createdAt: '2026-08-03T09:00:00Z',
        body: 'HEADLINE: today.\n<!-- workkit-stats: {"v":1,"date":"2026-08-03","totals":{"open":12}} -->\n',
      },
      {
        title: 'daily: 2026-08-02', url: 'https://github.com/owner/private-home/discussions/2', createdAt: '2026-08-02T21:00:00Z', body: 'what yesterday produced',
      },
    ];
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/brief');
    assert.strictEqual(body.documents.length, 2, 'the morning and the summary beside it');
    assert.strictEqual(body.documents[0].kind, 'brief', 'newest first, and each one says what it is');
    assert.strictEqual(body.documents[0].body, 'HEADLINE: today.', 'carrying the text, with the machine markers off it');
    assert.strictEqual(body.documents[0].url, 'https://github.com/owner/private-home/discussions/3', 'and the post it can be opened on');
    assert.strictEqual(w.calls.filter((call) => call.join(' ').includes('discussions(first')).length, 2, 'the summaries read and the one the series and the archive share - the archive adds no round trip');
    cleanup(w.root);
  });

  test('/api/brief says how old the newest published brief is, off that same read', async (t) => {
    // The date is already in the history read, so the freshness rides beside it
    // and costs no second round trip.
    const w = mkWorld();
    fs.writeFileSync(
      path.join(w.root, 'workflow-home', 'settings.json'),
      JSON.stringify({ site: { repo: 'owner/private-home', publish: false, url: null } }),
    );
    const mark = (date) => `<!-- workkit-stats: {"v":1,"date":"${date}","totals":{"open":9,"waiting":0,"ready":0,"inFlight":0,"inbox":0,"backlog":0},"closedDay":0,"repos":{}} -->`;
    w.discussions = [
      { title: 'brief: 2026-08-03', body: `HEADLINE: the last morning that ran.\n${mark('2026-08-03')}\n` },
    ];
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/brief');
    assert.strictEqual(body.briefFreshness.state, 'stale', 'the newest morning is long past');
    assert.strictEqual(body.briefFreshness.date, '2026-08-03', 'and the payload names the day it was');
    assert.strictEqual(w.calls.filter((call) => call.join(' ').includes('discussions(first')).length, 2, 'the summaries read and the history read, as before - the freshness adds no round trip of its own');

    w.discussions = [];
    const empty = await start(w);
    t.after(() => empty.stop());
    assert.strictEqual((await getJson(empty, '/api/brief')).body.briefFreshness.state, 'never', 'a home repo that has published no brief carrying a block has never published one');
    cleanup(w.root);
  });

  test('/api/brief says WHY the mornings are missing, never only that they are (#215)', async (t) => {
    // Both Discussions reads refuse the same way, so the payload carries the
    // limit's own sentence twice over rather than two nulls with nothing to
    // explain them - which is what the Brief and the Overview draw.
    const w = mkWorld();
    fs.writeFileSync(
      path.join(w.root, 'workflow-home', 'settings.json'),
      JSON.stringify({ site: { repo: 'owner/private-home', publish: false, url: null } }),
    );
    limitDiscussions(w);
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/brief');
    assert.strictEqual(body.ok, true, 'the sweep itself answered, so the brief is a brief');
    assert.strictEqual(body.history, null, 'the series could not be read');
    assert.strictEqual(body.documents, null, 'and neither could the mornings themselves');
    assert.match(body.historyReason, /^GitHub rate limit hit for this token; resets at /, `the payload names the limit: ${body.historyReason}`);
    assert.match(body.summariesReason, /^GitHub rate limit hit for this token; resets at /, `and so does the summaries read beside it: ${body.summariesReason}`);
    assert.strictEqual(body.findings, null, 'with nothing to say about yesterday');
    assert.strictEqual(body.briefFreshness.state, 'unreadable', 'a read that failed judges no morning');
    cleanup(w.root);
  });

  test('a machine with no home repo still serves a brief', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/brief');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.findings, null, 'there is nowhere to read a summary from');
    assert.strictEqual(body.history, null, 'and no history - a read that could not be made is null, never an empty series');
    assert.strictEqual(body.briefFreshness.state, 'unreadable', 'so the freshness is unreadable rather than stale or fine');
    assert.strictEqual(w.calls.filter((call) => call.join(' ').includes('discussions(first')).length, 0, 'and nothing was asked of GitHub');
    cleanup(w.root);
  });

  test('/api/board serves the sweep, normalized', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/board');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.ok, true, 'the sweep succeeded');
    assert.strictEqual(body.issues.length, 2, 'both issues');
    assert.strictEqual(body.issues[0].status, 'specced', 'labels parsed');
    assert.strictEqual(body.issues[0].agentOk, true, 'the runway badge');
    assert.strictEqual(body.issues[1].priority, 'high', 'priority parsed');
    cleanup(w.root);
  });

  test('a sweep still paging is SERVED as it stands, and the next read has the rest', async (t) => {
    // The board is drawn page by page on this machine too: the request that
    // starts a sweep answers with the first pages rather than holding the reader
    // until the last one, marking what is still arriving.
    const w = pageTheBoard(mkWorld());
    const c = await start(w);
    t.after(() => c.stop());

    const first = await getJson(c, '/api/board');
    assert.strictEqual(first.body.issues.length, 1, 'the page that had arrived is what the first read gets');
    assert.strictEqual(first.body.repos[0].loading, true, 'with the repo saying its issues are still coming');
    assert.strictEqual(first.body.repos[0].totalCount, 3, 'which is what the progress line counts against');
    // That body is the proof the request did not wait for the last page:
    // a read held until the sweep ended could only have answered with all three.

    // The page's next poll, without the page. Bounded, so a sweep that never
    // finishes fails here instead of hanging the suite.
    const body = await sweptBoard(t, c, first.body);
    assert.strictEqual(body.issues.length, 3, 'the finished board carries both pages');
    assert.strictEqual(body.repos[0].loading, undefined, 'and no progress at all - the line clears by being absent');
    assert.strictEqual(body.repos[0].truncated, false, 'the repo was swept to the end');
    assert.strictEqual(ghCalls(w, 'api').length, BOARD_PAGES.length, 'every page was asked for, behind the answer');
    cleanup(w.root);
  });

  test('/api/sessions serves the live crew from the crew record', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/sessions');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.length, 1, 'one record');
    assert.strictEqual(body[0].chatName, 'The tower build', 'the transcript title');
    assert.strictEqual(body[0].state, 'working', 'a fresh transcript');
    assert.deepStrictEqual([body[0].model, body[0].effort], ['claude-opus-5', 'high'], 'the record\'s model and effort');
    cleanup(w.root);
  });

  test('/api/health is keyed by repo path and carries the CHANGELOG count', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/health');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(tiles(body).length, 1, 'one tile');
    const health = body[gitPath(w.repo)];
    assert.strictEqual(health.unreleasedEntries, 1, 'one [Unreleased] bullet');
    assert.strictEqual(health.uncommitted, 0, 'a clean fixture');
    assert.strictEqual(health.unpushed, null, 'no upstream is null, not zero');
    cleanup(w.root);
  });

  test('/api/health over a roster of 40 reads at most 16 repos at once, and more than one, every repo answered', async (t) => {
    const w = mkWorld();
    const roster = path.join(w.root, 'workflow-home', '.repos.json');
    const repos = Array.from({ length: 40 }, (_, i) => path.join(w.root, 'many', `r${i}`));
    for (const dir of repos) {
      fs.mkdirSync(path.join(dir, '.workkit'), { recursive: true });
      fs.mkdirSync(path.join(dir, '.git'));
      fs.writeFileSync(path.join(dir, '.workkit', 'settings.json'), JSON.stringify({ enabled: true }));
      fs.writeFileSync(path.join(dir, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:acme/many.git\n');
    }
    fs.writeFileSync(roster, JSON.stringify({ repos: Object.fromEntries(repos.map((dir) => [gitPath(dir), 'enabled'])) }));
    let running = 0;
    let most = 0;
    // Each repo's status read answers on a later turn of the loop, so every read started before it overlaps.
    const exec = (cmd, args) => {
      if (cmd !== 'git' || !args.includes('--porcelain=v2')) return w.exec(cmd, args);
      running += 1;
      most = Math.max(most, running);
      return new Promise((resolve) => { setImmediate(() => { running -= 1; resolve('# branch.head main\n'); }); });
    };
    const c = await start(w, { exec });
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/health');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(tiles(body).length, 40, 'every repo answered');
    assert.ok(most <= 16, `at most 16 at once, got ${most}`);
    assert.ok(most > 1, `and side by side, got ${most}`);
    cleanup(w.root);
  });

  test('/api/health carries a meta block naming the process that is answering', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/health');
    assert.ok(body.meta && typeof body.meta === 'object', 'the payload carries a meta block');
    assert.match(body.meta.bootCommit, /^[0-9a-f]{40}$/, 'the commit the process booted from');
    assert.strictEqual(body.meta.currentHead, body.meta.bootCommit, 'and the checkout is at that same commit');
    assert.ok(!Number.isNaN(new Date(body.meta.startedAt).getTime()), 'with a readable start time');
    assert.strictEqual(tiles(body).length, 1, 'beside the per-repo map, which is untouched');
    cleanup(w.root);
  });

  test('a process older than its checkout shows the two commits differing', async (t) => {
    const w = mkWorld();
    // The tower started before the code on disk existed.
    scriptHead(w, ['a'.repeat(40), 'b'.repeat(40)]);
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/health');
    assert.strictEqual(body.meta.bootCommit, 'a'.repeat(40), 'the boot capture is the OLD commit');
    assert.strictEqual(body.meta.currentHead, 'b'.repeat(40), 'and the live read is what is on disk now');
    assert.notStrictEqual(body.meta.bootCommit, body.meta.currentHead, 'which is the staleness the page reads');
    cleanup(w.root);
  });

  test('git failing answers two nulls - absence of proof is not staleness', async (t) => {
    const w = mkWorld();
    scriptHead(w, [new Error('spawnSync git ENOENT')]);
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/health');
    assert.strictEqual(status, 200, 'the endpoint still answers');
    assert.strictEqual(body.meta.bootCommit, null, 'nothing was captured at boot');
    assert.strictEqual(body.meta.currentHead, null, 'and nothing can be read now');
    assert.strictEqual(tiles(body).length, 1, 'the readings are unaffected');
    cleanup(w.root);
  });
});
