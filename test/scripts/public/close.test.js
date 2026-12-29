// Tests for `workkit public close <version> <N>...`: the close wording on a
// linked private issue's public issue, its summary the issue's CHANGELOG entry,
// then the public issue closed, one already closed skipped. Each case runs the
// verb whole against the fake GitHub in ./helpers.js, one as a session's,
// through the kit's gh shim.

const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../../lib/harness');
const {
  mkPublicWorld, publicLine, said, shimSession, PRIVATE, PUBLIC,
} = require('./helpers');
const { BLOCK: PROOF_BLOCK } = require('../../hooks/proof-guard/helpers');

// The close wording over #12's entry in the seeded CHANGELOG, its own period not doubled.
const CLOSE = 'Fixed in v1.4.0: Lists over 20 MB split into parts, so jsDelivr serves each one. Thanks for reporting it.';

describe('workkit public close', () => {
  test('close comments the close wording with the version and the entry\'s summary, then closes the public issue', () => {
    const world = mkPublicWorld({
      issues: {
        private: [{
          number: 12, title: 'Split the lists', body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:complete', 'type:bug'],
        }],
        public: [{
          number: 44, title: 'jsDelivr serves nothing over 20 MB', author: 'proxyfan', labels: ['status:complete'],
        }],
      },
    });
    const res = world.run(['close', '1.4.0', '12']);
    assert.strictEqual(res.code, 0, `close exits 0 (${said(res)})`);

    const pub = world.gh.issue(PUBLIC, 44);
    assert.deepStrictEqual(pub.comments.map((c) => c.body.trim()), [CLOSE], 'one comment on the public issue, the close wording with v1.4.0 and #12\'s entry');
    assert.strictEqual(pub.state, 'closed', 'the public issue is closed');

    // One call, so a comment never lands on an issue the close then missed.
    const writes = world.gh.calls().filter((argv) => argv.includes(PUBLIC) && argv[1] !== 'view');
    assert.deepStrictEqual(writes, [['issue', 'close', '44', '--repo', PUBLIC, '--comment', CLOSE]], 'the public issue is commented and closed in one gh issue close');
  });

  test('case 42: in a session, through the gh shim\'s gate, the public issue is closed though it carries no Proof: line; the private one\'s own close without one is still refused', () => {
    const world = mkPublicWorld({
      issues: {
        private: [{ number: 12, title: 'Split the lists', body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:complete', 'type:bug'] }],
        public: [{ number: 44, title: 'It broke', body: 'nothing loads', author: 'proxyfan', labels: ['status:complete'] }],
      },
    });
    const session = shimSession(world);
    const res = world.run(['close', '1.4.0', '12'], session);
    assert.strictEqual(res.code, 0, `close exits 0 (${said(res)})`);
    assert.strictEqual(world.gh.issue(PUBLIC, 44).state, 'closed', 'the public issue is closed');

    const own = world.workkit(['issue', 'close', PRIVATE, '12'], session, 'Shipped in 1.4.0.\n');
    assert.strictEqual(own.code, 1, said(own));
    assert.ok(own.err.includes(PROOF_BLOCK(12, 'be closed')), `the proof-guard's line, got: ${said(own)}`);
    assert.strictEqual(world.gh.issue(PRIVATE, 12).state, 'open', 'the private one stays open');
  });

  test('a public issue already closed is a quiet skip, even with no CHANGELOG entry to read', () => {
    const world = mkPublicWorld({
      issues: {
        private: [{
          number: 14, title: 'Fixed upstream', body: `${publicLine(46)}\n\nNothing shipped.`, labels: ['status:complete', 'type:bug'],
        }],
        public: [{
          number: 46, title: 'Closed by the reporter', author: 'proxyfan', labels: ['status:complete'], state: 'closed',
        }],
      },
    });
    const res = world.run(['close', '1.4.0', '14']);
    assert.strictEqual(res.code, 0, `close exits 0 (${said(res)})`);
    assert.strictEqual(res.err.trim(), '', 'no warning');
    assert.deepStrictEqual(world.gh.writes(), [], 'nothing was written');
  });

  test('a gh slower than the bound on its issue view: close warns the issue was not closed and exits 1, before the slow view answers', (t) => {
    const world = mkPublicWorld({
      held: true,
      issues: {
        private: [{ number: 12, body: `${publicLine(44)}\n\nThe fix.`, labels: ['status:complete'] }],
        public: [{ number: 44, labels: ['status:complete'] }],
      },
    });
    t.after(world.gh.release);
    const res = world.run(['close', '1.4.0', '12'], { WORKKIT_GH_TIMEOUT: '500' });
    assert.strictEqual(res.code, 1, `close exits 1 (${said(res)})`);
    assert.ok(res.err.includes('public: the public issue of #12 was not closed'), said(res));
    assert.strictEqual(world.gh.issue(PUBLIC, 44).state, 'open', 'the public issue is still open');
    assert.deepStrictEqual(world.gh.answered(), [], 'no slow view had answered when close ended');
  });
});
