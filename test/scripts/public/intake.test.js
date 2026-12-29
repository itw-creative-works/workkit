// Tests for `workkit public intake`: an open public issue with no status: label
// becomes a private status:inbox issue linked by its `Public:` line, with the
// intake comment and status:inbox on the public one; a chat holding no work folder
// files nothing. Each case runs the verb whole against the fake GitHub in ./helpers.js.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../../lib/harness');
const {
  mkPublicWorld, publicLine, said, SESSION, shimSession, PRIVATE, PUBLIC,
} = require('./helpers');
const { holdWork } = require('../../lib/held-work');
const { refusalMiss } = require('../../lib/mod-fixtures.mjs');
const { sectionsOf, CAPTURED_REST } = require('../../tower/spec-bodies');
const { misses } = require('../../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js');

const REPORT = {
  number: 44,
  title: 'jsDelivr serves nothing over 20 MB',
  author: 'proxyfan',
  body: 'The http list 404s on jsDelivr.\nIt is 23 MB today.',
  labels: ['bug'],
};
const PRIVATE_OPEN = { number: 7, title: 'An older private issue', labels: ['status:backlog', 'type:idea'] };

const INTAKE_WORDING = "Thanks for the report. We're tracking this internally. This issue stays open and its label shows where the work is.";

// The private issues intake made: every one past the seeded #7.
const madeIssues = (world) => world.gh.issues(PRIVATE).filter((i) => i.number > PRIVATE_OPEN.number);

describe('workkit public intake', () => {
  test('case 23: intake takes an open public issue with no status: label: one private inbox issue with the Public: line and the quoted report, one intake comment, status:inbox on the public issue', () => {
    const world = mkPublicWorld({ issues: { public: [REPORT], private: [PRIVATE_OPEN] } });
    const res = world.run(['intake']);
    assert.strictEqual(res.code, 0, `intake exits 0 (${said(res)})`);

    const made = madeIssues(world);
    assert.strictEqual(made.length, 1, `one private issue, got: ${JSON.stringify(made)}`);
    const [issue] = made;
    assert.deepStrictEqual([...issue.labels].sort(), ['status:inbox', 'type:idea'], 'it carries status:inbox and type:idea, as every capture does');
    const lines = issue.body.split('\n');
    assert.strictEqual(lines[0], publicLine(44), 'its first body line is the Public: link');
    const { '## Problem': problem, ...rest } = sectionsOf(issue.body);
    assert.ok(problem.includes(REPORT.author), `the reporter's login is named, got: ${issue.body}`);
    const quoted = problem.split('\n').filter((l) => l.startsWith('>'));
    for (const want of [REPORT.title, ...REPORT.body.split('\n')]) {
      assert.ok(quoted.some((l) => l.includes(want)), `the report's ${JSON.stringify(want)} is quoted, got: ${issue.body}`);
    }
    assert.deepStrictEqual(rest, CAPTURED_REST, 'nothing made up beside it');
    assert.strictEqual(issue.title, 'note: jsDelivr serves nothing over 20 MB', 'the reporter\'s title, which names no area');
    assert.deepStrictEqual(misses(issue, 'inbox'), [], 'it passes at filing');

    const pub = world.gh.issue(PUBLIC, 44);
    assert.strictEqual(pub.comments.length, 1, `one comment on the public issue, got: ${JSON.stringify(pub.comments)}`);
    assert.strictEqual(pub.comments[0].body.trim(), INTAKE_WORDING, 'the intake wording, naming no private repo');
    assert.ok(pub.labels.includes('status:inbox'), `the public issue carries status:inbox, got: ${pub.labels}`);
    assert.ok(pub.labels.includes('bug'), `and keeps its own label, got: ${pub.labels}`);
    assert.strictEqual(pub.state, 'open', 'the public issue stays open');
  });

  test('intake names the reporter as a bare mention: Reported by @octo on the public repo#N, no backticks', () => {
    const world = mkPublicWorld({ issues: { public: [{ ...REPORT, author: 'octo' }], private: [PRIVATE_OPEN] } });
    const res = world.run(['intake']);
    assert.strictEqual(res.code, 0, `intake exits 0 (${said(res)})`);
    const [issue] = madeIssues(world);
    assert.ok(issue.body.split('\n').includes(`Reported by @octo on ${PUBLIC}#44:`), `the body carries the bare mention line, got: ${issue.body}`);
  });

  test('intake skips a public issue that already has a status: label', () => {
    const labelled = {
      number: 45, title: 'Already routed', author: 'someone', body: 'x', labels: ['status:building'],
    };
    const world = mkPublicWorld({ issues: { public: [REPORT, labelled], private: [PRIVATE_OPEN] } });
    const res = world.run(['intake']);
    assert.strictEqual(res.code, 0, `intake exits 0 (${said(res)})`);

    const made = madeIssues(world);
    assert.deepStrictEqual(made.map((i) => i.body.split('\n')[0]), [publicLine(44)], 'only the unrouted issue is taken in');
    const writes = world.gh.writes().filter((w) => w.slug === PUBLIC && w.number === 45);
    assert.strictEqual(writes.length, 0, `public #45 is left alone, got: ${JSON.stringify(writes)}`);
  });

  test('intake run twice takes nothing the second time', () => {
    const world = mkPublicWorld({ issues: { public: [REPORT], private: [PRIVATE_OPEN] } });
    const first = world.run(['intake']);
    assert.strictEqual(first.code, 0, `the first intake exits 0 (${said(first)})`);
    const writesAfterFirst = world.gh.writes().length;
    assert.ok(writesAfterFirst > 0, 'the first run took the issue in');
    const second = world.run(['intake']);
    assert.strictEqual(second.code, 0, `the second intake exits 0 (${said(second)})`);
    assert.strictEqual(madeIssues(world).length, 1, 'still one private issue');
    assert.strictEqual(world.gh.issue(PUBLIC, 44).comments.length, 1, 'still one intake comment');
    assert.deepStrictEqual(world.gh.writes().slice(writesAfterFirst), [], 'the second run wrote nothing');
  });

  test('a retry after a failed public label edit makes no second private issue', () => {
    const world = mkPublicWorld({
      issues: { public: [REPORT], private: [PRIVATE_OPEN] }, fail: [{ slug: PUBLIC, number: 44, op: 'labels' }],
    });
    const first = world.run(['intake']);
    assert.strictEqual(first.code, 1, `the first intake exits 1 on the refused label edit (${said(first)})`);
    assert.strictEqual(madeIssues(world).length, 1, 'the first run made the private issue');
    const retry = world.run(['intake']);
    assert.strictEqual(retry.code, 0, `the retry exits 0 (${said(retry)})`);

    const made = madeIssues(world);
    assert.strictEqual(made.length, 1, `still one private issue, got: ${JSON.stringify(made.map((i) => i.number))}`);
    const pub = world.gh.issue(PUBLIC, 44);
    assert.ok(pub.labels.includes('status:inbox'), `the retry labelled the public issue, got: ${pub.labels}`);
    assert.deepStrictEqual(pub.comments.map((c) => c.body.trim()), [INTAKE_WORDING], 'one intake comment, after the private issue the first run made');
  });

  test('a comment refused once, then a retry, ends with one comment and the label', () => {
    const world = mkPublicWorld({
      issues: { public: [REPORT], private: [PRIVATE_OPEN] }, fail: [{ slug: PUBLIC, number: 44, op: 'comment' }],
    });
    const first = world.run(['intake']);
    assert.strictEqual(first.code, 1, `the first intake exits 1 on the refused comment (${said(first)})`);
    assert.strictEqual((first.err.match(/public:/g) || []).length, 1, `the warning names public: once (${said(first)})`);
    const retry = world.run(['intake']);
    assert.strictEqual(retry.code, 0, `the retry exits 0 (${said(retry)})`);

    const made = madeIssues(world);
    assert.strictEqual(made.length, 1, `one private issue, got: ${JSON.stringify(made.map((i) => i.number))}`);
    const pub = world.gh.issue(PUBLIC, 44);
    assert.deepStrictEqual(pub.comments.map((c) => c.body.trim()), [INTAKE_WORDING], 'one intake comment');
    assert.ok(pub.labels.includes('status:inbox'), `the public issue carries status:inbox, got: ${pub.labels}`);
  });

  test('a gh slower than the bound on its issue view of a report already filed: intake warns it was not fully taken in and exits 1, before the slow view answers', (t) => {
    const filed = { number: 8, title: REPORT.title, body: `${publicLine(44)}\n\nThe report.`, labels: ['status:inbox'] };
    const world = mkPublicWorld({ held: true, issues: { public: [REPORT], private: [PRIVATE_OPEN, filed] } });
    t.after(world.gh.release);
    const res = world.run(['intake'], { WORKKIT_GH_TIMEOUT: '500' });
    assert.strictEqual(res.code, 1, `intake exits 1 (${said(res)})`);
    assert.ok(res.err.includes(`public: ${PUBLIC}#44 was not fully taken in`), said(res));
    assert.deepStrictEqual(world.gh.issue(PUBLIC, 44).labels, ['bug'], 'the public issue is not marked taken');
    assert.deepStrictEqual(world.gh.answered(), [], 'no slow view had answered when intake ended');
  });
});

describe('workkit public intake: a chat holding no work folder', () => {
  test('a report to file: the work-guard\'s line for this issue create once, exit 1, nothing written on either repo; once the chat holds harness, it is taken in', () => {
    const second = { ...REPORT, number: 45, title: 'A second report' };
    const world = mkPublicWorld({ issues: { public: [REPORT, second], private: [PRIVATE_OPEN] } });
    const res = world.run(['intake'], SESSION);
    assert.strictEqual(res.code, 1, said(res));
    assert.strictEqual(refusalMiss(res.err, 'this issue create'), null);
    assert.strictEqual(res.err.split('work-guard: BLOCKED').length, 2, `refused once, not per issue: ${said(res)}`);
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing written');
    holdWork(world.repo.replace(/\\/g, '/'), SESSION.CLAUDE_CODE_SESSION_ID, path.join(world.home, '.workkit'));
    const taken = world.run(['intake'], SESSION);
    assert.strictEqual(taken.code, 0, `holding harness: ${said(taken)}`);
    assert.strictEqual(madeIssues(world).length, 2, 'both reports filed');
  });

  test('case 23: through the gh shim of a session holding harness, a report holding headings of its own passes the gate and is filed', () => {
    const body = '## Steps\n\nOpen the list.\n\n```\nhttp 404\n```\n\n- Open: is it the size?';
    const world = mkPublicWorld({ issues: { public: [{ ...REPORT, body }], private: [PRIVATE_OPEN] } });
    holdWork(world.repo.replace(/\\/g, '/'), SESSION.CLAUDE_CODE_SESSION_ID, path.join(world.home, '.workkit'));
    const res = world.run(['intake'], shimSession(world));
    assert.strictEqual(res.code, 0, said(res));
    const [issue] = madeIssues(world);
    assert.strictEqual(issue.body.split('\n')[0], publicLine(44), 'its first line is the Public: link');
    for (const line of body.split('\n').filter(Boolean)) assert.ok(issue.body.includes(`> ${line}`), `${line} is quoted, got: ${issue.body}`);
    assert.deepStrictEqual(misses(issue, 'inbox'), [], 'it passes at filing');
  });

  test('a report already filed, its public side unfinished: no create, so the comment and the label land with no folder held', () => {
    const filed = { number: 8, title: REPORT.title, body: `${publicLine(44)}\n\nThe report.`, labels: ['status:inbox'] };
    const world = mkPublicWorld({ issues: { public: [REPORT], private: [PRIVATE_OPEN, filed] } });
    const res = world.run(['intake'], SESSION);
    assert.strictEqual(res.code, 0, said(res));
    assert.ok(world.gh.issue(PUBLIC, 44).labels.includes('status:inbox'), 'the public issue is marked taken');
  });
});

describe('workkit public: a repo with no public key', () => {
  test('a repo with no public key: intake and mirror do nothing', () => {
    const linked = {
      number: 12, title: 'Split the lists', body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:qa', 'type:bug'],
    };
    const world = mkPublicWorld({
      paired: null,
      issues: { public: [{ ...REPORT, labels: ['status:building'] }, { ...REPORT, number: 47, labels: [] }], private: [linked] },
    });
    const intake = world.run(['intake']);
    assert.strictEqual(intake.code, 0, `intake exits 0 (${said(intake)})`);
    const mirror = world.run(['mirror', '12']);
    assert.strictEqual(mirror.code, 0, `mirror exits 0 (${said(mirror)})`);
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing was written on either repo');
  });
});
