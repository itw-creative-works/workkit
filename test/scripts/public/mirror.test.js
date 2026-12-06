// Tests for `workkit public mirror <N>...`: a linked private issue's status:
// label replaces every status: label on its public issue, silently; and the
// `Public:` line is the only link mirror and close follow. Each case runs the
// verb whole against the fake GitHub in ./helpers.js.

const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../../lib/harness');
const {
  mkPublicWorld, publicLine, said, PRIVATE, PUBLIC,
} = require('./helpers');

describe('workkit public mirror', () => {
  test('mirror sets the public label to the private one\'s and removes any other status: label, posting no comment', () => {
    const world = mkPublicWorld({
      issues: {
        private: [{
          number: 12, title: 'Split the lists', body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:qa', 'type:bug'],
        }],
        public: [{
          number: 44, title: 'jsDelivr serves nothing over 20 MB', author: 'proxyfan', labels: ['status:inbox', 'status:building', 'bug'],
        }],
      },
    });
    const res = world.run(['mirror', '12']);
    assert.strictEqual(res.code, 0, `mirror exits 0 (${said(res)})`);
    const pub = world.gh.issue(PUBLIC, 44);
    assert.deepStrictEqual(pub.labels.toSorted(), ['bug', 'status:qa'], 'the public issue carries the private status alone, its own label kept');
    assert.strictEqual(pub.comments.length, 0, `no comment is posted, got: ${JSON.stringify(pub.comments)}`);
    assert.strictEqual(pub.state, 'open', 'the public issue stays open');
    assert.deepStrictEqual(world.gh.issue(PRIVATE, 12).labels.toSorted(), ['status:qa', 'type:bug'], 'the private issue is untouched');
  });

  test('mirror --all mirrors every open linked issue and skips unlinked and closed ones', () => {
    const world = mkPublicWorld({
      issues: {
        private: [
          { number: 12, title: 'Split the lists', body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:qa', 'type:bug'] },
          { number: 13, title: 'Retry a slow source', body: 'No public report.', labels: ['status:building', 'type:bug'] },
          {
            number: 14, title: 'Drop dead sources', body: `${publicLine(45)}\n\nShipped.`, labels: ['status:complete', 'type:bug'], state: 'closed',
          },
        ],
        public: [
          { number: 44, title: 'jsDelivr serves nothing over 20 MB', labels: ['status:building'] },
          { number: 45, title: 'Dead sources in the list', labels: ['status:building'] },
        ],
      },
    });
    const res = world.run(['mirror', '--all']);
    assert.strictEqual(res.code, 0, `mirror --all exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.gh.issue(PUBLIC, 44).labels.toSorted(), ['status:qa'], 'the open linked issue\'s status reached its public issue');
    assert.deepStrictEqual(world.gh.writes(), [{ slug: PUBLIC, number: 44, op: 'labels' }], 'the one write is that label edit: the unlinked and the closed issues are skipped');
  });

  test('mirror --all reads each public repo once, never one view per linked issue', () => {
    const world = mkPublicWorld({
      issues: {
        private: [44, 45, 46].map((n) => ({
          number: n - 30, title: `Report ${n}`, body: `${publicLine(n)}\n\nThe fix.`, labels: ['status:qa', 'type:bug'],
        })),
        public: [44, 45, 46].map((n) => ({ number: n, title: `Report ${n}`, labels: ['status:building'] })),
      },
    });
    const res = world.run(['mirror', '--all']);
    assert.strictEqual(res.code, 0, `mirror --all exits 0 (${said(res)})`);
    const reads = world.gh.calls().filter((a) => a.includes(PUBLIC) && (a[1] === 'view' || a[1] === 'list')).map((a) => a[1]);
    assert.deepStrictEqual(reads, ['list'], 'the public repo is read by one list call');
    for (const n of [44, 45, 46]) assert.deepStrictEqual(world.gh.issue(PUBLIC, n).labels.toSorted(), ['status:qa'], `#${n} carries the private status`);
  });

  test('a gh slower than the bound on its issue view: mirror warns the status did not reach the public issue and exits 1, before the slow view answers', () => {
    const world = mkPublicWorld({
      viewWaitMs: 10000,
      issues: {
        private: [{ number: 12, body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:qa'] }],
        public: [{ number: 44, labels: ['status:building'] }],
      },
    });
    const res = world.run(['mirror', '12']);
    assert.strictEqual(res.code, 1, `mirror exits 1 (${said(res)})`);
    assert.ok(res.err.includes('public: the status of #12 did not reach its public issue'), said(res));
    assert.deepStrictEqual(world.gh.issue(PUBLIC, 44).labels, ['status:building'], 'the public label as it was');
    assert.deepStrictEqual(world.gh.answered(), [], 'no slow view had answered when mirror ended');
  });
});

describe('workkit public: the Public: line is the link', () => {
  test('a private issue with no Public: line: mirror and close skip it', () => {
    // The public URL in the prose is no link: only a first-line `Public:` is.
    const world = mkPublicWorld({
      issues: {
        private: [{
          number: 13, title: 'Retry a slow source', body: `Seen while fixing https://github.com/${PUBLIC}/issues/44.`, labels: ['status:qa', 'type:bug'],
        }],
        public: [{ number: 44, title: 'jsDelivr serves nothing over 20 MB', labels: ['status:building'] }],
      },
    });
    const mirror = world.run(['mirror', '13']);
    assert.strictEqual(mirror.code, 0, `mirror exits 0 (${said(mirror)})`);
    const close = world.run(['close', '1.4.0', '13']);
    assert.strictEqual(close.code, 0, `close exits 0 (${said(close)})`);
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing was written on either repo');
  });
});
