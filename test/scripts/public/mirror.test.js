// Tests for `workkit public mirror <N>...`: a linked private issue's status:
// label replaces every status: label on its public issue, silently; and the
// `Public:` line is the only link mirror and close follow. Each case runs the
// verb whole against the fake GitHub in ./helpers.js, one group of them as a
// session's, through the kit's gh shim.

const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../../lib/harness');
const {
  mkPublicWorld, publicLine, said, shimSession, PRIVATE, PUBLIC,
} = require('./helpers');
const { BLOCK: PROOF_BLOCK } = require('../../hooks/proof-guard/helpers');
const { TITLE, SMALL_ITEM, OLD_SHAPE } = require('../../tower/spec-bodies');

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

  test('a gh slower than the bound on its issue view: mirror warns the status did not reach the public issue and exits 1, before the slow view answers', (t) => {
    const world = mkPublicWorld({
      held: true,
      issues: {
        private: [{ number: 12, body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:qa'] }],
        public: [{ number: 44, labels: ['status:building'] }],
      },
    });
    t.after(world.gh.release);
    const res = world.run(['mirror', '12'], { WORKKIT_GH_TIMEOUT: '500' });
    assert.strictEqual(res.code, 1, `mirror exits 1 (${said(res)})`);
    assert.ok(res.err.includes('public: the status of #12 did not reach its public issue'), said(res));
    assert.deepStrictEqual(world.gh.issue(PUBLIC, 44).labels, ['status:building'], 'the public label as it was');
    assert.deepStrictEqual(world.gh.answered(), [], 'no slow view had answered when mirror ended');
  });
});

describe('workkit public mirror: in a session, through the gh shim\'s gate', () => {
  /** One private issue at `status` holding `body`, its public copy a stranger's words, still at `was`. */
  const pairAt = (status, was, body) => mkPublicWorld({
    issues: {
      private: [{ number: 12, title: TITLE, body, labels: [`status:${status}`, 'type:bug'] }],
      public: [{ number: 44, title: 'It broke', body: 'nothing loads\n\n## Version\n\n1.2', author: 'proxyfan', labels: [`status:${was}`] }],
    },
  });

  test('case 36: the private one\'s specced and building reach the public issue, whose text no gate judges', () => {
    for (const [status, was] of [['specced', 'inbox'], ['building', 'specced']]) {
      const world = pairAt(status, was, `${publicLine(44)}\n\n${SMALL_ITEM}`);
      const res = world.run(['mirror', '12'], shimSession(world));
      assert.strictEqual(res.code, 0, `${status}: mirror exits 0 (${said(res)})`);
      assert.deepStrictEqual(world.gh.issue(PUBLIC, 44).labels, [`status:${status}`], `${status}: the public issue carries it, got: ${said(res)}`);
    }
  });

  test('case 36: the private issue itself, in the old shape, is still refused at specced', () => {
    const world = pairAt('inbox', 'inbox', `${publicLine(44)}\n\n${OLD_SHAPE}`);
    const res = world.workkit(['issue', 'edit', PRIVATE, '12', '--remove-label', 'status:inbox', '--add-label', 'status:specced'], shimSession(world));
    assert.strictEqual(res.code, 1, said(res));
    assert.ok(res.err.includes('spec-guard: BLOCKED this flip: #12 is not in the issue format: '), `the refusal, got: ${said(res)}`);
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing is written');
  });

  test('a repo whose public key names itself holds no copies: its issue with no Proof: line is refused at complete and at its close', () => {
    const world = mkPublicWorld({ paired: PRIVATE, issues: { private: [{ number: 12, title: TITLE, body: OLD_SHAPE, labels: ['status:qa', 'type:bug'] }] } });
    const session = shimSession(world);
    const flip = world.workkit(['issue', 'edit', PRIVATE, '12', '--remove-label', 'status:qa', '--add-label', 'status:complete'], session);
    const close = world.workkit(['issue', 'close', PRIVATE, '12'], session, 'Shipped.\n');
    for (const [res, what] of [[flip, 'move to status:complete'], [close, 'be closed']]) {
      assert.strictEqual(res.code, 1, `${what}: ${said(res)}`);
      assert.ok(res.err.includes(PROOF_BLOCK(12, what)), `${what}: the proof-guard's line, got: ${said(res)}`);
    }
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing is written');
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
