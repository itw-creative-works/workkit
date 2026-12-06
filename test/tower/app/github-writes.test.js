//
// Tests for the tower dashboard's github.js: the two writes (the drag's relabel
// and the intake's filing). Shared prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, mkFetch, jsonResponse, isRoster, mkSiteFetch } = require('./helpers');
const {
  WITH_CONTRACT, WITHOUT_CONTRACT, SMALL_ITEM, SMALL_ITEM_PADDED, NO_SPEC, contractReason, noSpecReason,
} = require('../spec-bodies');

describe('tower/app: github - the two writes', () => {
  let github;
  before(async () => { ({ github } = await loadLibs()); });

  test('the browser writes the endpoint’s own move - the old status off, the new one on, nothing else touched', () => {
    assert.deepStrictEqual(github.nextLabels([{ name: 'status:specced' }, { name: 'type:enhancement' }, { name: 'priority:high' }], 'specced', 'building'), ['type:enhancement', 'priority:high', 'status:building'], 'every label that is not the status survives the move');
    assert.deepStrictEqual(github.nextLabels(['status:building'], 'building', 'blocked'), ['status:blocked'], 'the one status is replaced, never doubled');
    assert.deepStrictEqual(github.nextLabels(['type:bug', 'status:blocked'], 'building', 'blocked'), ['type:bug', 'status:blocked'], 'a destination already carried is not added twice');
    assert.deepStrictEqual(github.nextLabels(null, 'specced', 'building'), ['status:building'], 'an issue answering with no labels still lands on its column');
  });

  test('a move is one PATCH of the issue, with the viewer’s token as the whole of the auth', async () => {
    const fetchImpl = mkFetch((url, options) => ((options && options.method) === 'PATCH'
      ? jsonResponse(200, { number: 48 })
      : jsonResponse(200, { number: 48, labels: [{ name: 'status:specced' }, { name: 'type:enhancement' }] })));
    const answer = await github.moveIssueStatus({
      repo: 'ITW/workkit', number: 48, from: 'specced', to: 'building',
    }, { token: 'fake-token-for-tests', fetch: fetchImpl });

    assert.strictEqual(fetchImpl.calls.length, 2, 'the labels the issue carries now, then the one write');
    assert.strictEqual(fetchImpl.calls[0].url, 'https://api.github.com/repos/ITW/workkit/issues/48', 'read from the issue itself - the board’s copy is up to a minute old');
    assert.strictEqual(fetchImpl.calls[0].options.method, 'GET', 'a read');
    assert.strictEqual(fetchImpl.calls[0].options.cache, 'no-store', 'never answered from the browser’s cache - a gate judges what the issue says now');
    assert.strictEqual(fetchImpl.calls[1].url, 'https://api.github.com/repos/ITW/workkit/issues/48', 'and the write is the same resource');
    assert.strictEqual(fetchImpl.calls[1].options.method, 'PATCH', 'one call, so the issue is never unlabelled nor twice-labelled');
    assert.strictEqual(fetchImpl.calls[1].options.headers.authorization, 'Bearer fake-token-for-tests', 'the token is the whole of the auth');
    assert.deepStrictEqual(JSON.parse(fetchImpl.calls[1].options.body).labels, ['type:enhancement', 'status:building'], 'carrying the set the move leaves behind');
    assert.strictEqual(answer.ok, true, 'and the answer is the tower’s own result shape');
    assert.strictEqual(answer.data.status, 'building', 'naming where the card landed');
  });

  test('a write with no token reaches GitHub not at all', async () => {
    const fetchImpl = mkFetch(() => { throw new Error('a request was made'); });
    const move = await github.moveIssueStatus({ repo: 'o/r', number: 1, from: 'inbox', to: 'specced' }, { token: '', fetch: fetchImpl });
    const filed = await github.createIssue({ repo: 'o/r', title: 'x' }, { token: '', fetch: fetchImpl });
    assert.strictEqual(fetchImpl.calls.length, 0, 'neither write left the browser');
    assert.match(move.reason, /no GitHub token/, `the move says which failure it is, got: ${move.reason}`);
    assert.match(filed.reason, /no GitHub token/, `and so does the filing, got: ${filed.reason}`);
  });

  test('a token that can only read is told so in words, and reads as a refusal', async () => {
    // A read-only token gets through the move's read and is refused on its write.
    const forbidden = mkFetch((url, options) => ((options && options.method) === 'PATCH'
      ? jsonResponse(403, { message: 'Resource not accessible by personal access token' })
      : jsonResponse(200, { number: 1, labels: [{ name: 'status:inbox' }] })));
    const answer = await github.moveIssueStatus({
      repo: 'o/r', number: 1, from: 'inbox', to: 'building',
    }, { token: 'read-only', fetch: forbidden });
    assert.strictEqual(answer.ok, false, 'the move did not land');
    assert.match(answer.reason, /write/i, `the viewer is told their token lacks write access and what to make instead, got: ${answer.reason}`);
    assert.match(answer.reason, /Issues: Read and write/, `the viewer is told their token lacks write access and what to make instead, got: ${answer.reason}`);
    assert.ok(github.isTokenRefusal(answer), 'and a refused write is a token refusal like a refused read');

    const expired = await github.createIssue({ repo: 'owner/workkit', title: 'x' }, {
      token: 'expired',
      fetch: mkFetch((url) => {
        if (url === 'data/home.json') return jsonResponse(200, { home: 'owner/workkit' });
        if (isRoster(url)) return jsonResponse(200, { repos: ['owner/workkit'], home: 'owner/workkit' });
        return jsonResponse(401, { message: 'Bad credentials' });
      }),
    });
    assert.match(expired.reason, /expired/, `a 401 is the other story - the token itself, got: ${expired.reason}`);
    assert.ok(github.isTokenRefusal(expired), 'which the runtime answers with the prompt');
  });

  test('a move GitHub would not accept leaves the board’s card where it was, with the reason', async () => {
    const gone = await github.moveIssueStatus({ repo: 'o/r', number: 9, from: 'inbox', to: 'specced' }, {
      token: 't', fetch: mkFetch(jsonResponse(404, { message: 'Not Found' })),
    });
    assert.strictEqual(gone.ok, false, 'the read of the issue failed, so nothing was written');
    assert.match(gone.reason, /404/, `GitHub’s own sentence survives, got: ${gone.reason}`);
    assert.match(gone.reason, /Not Found/, `GitHub’s own sentence survives, got: ${gone.reason}`);
  });

  test('a refused read is told in read words, and a refused write in write words', async () => {
    const blindRead = mkFetch((url, options) => ((options && options.method) === 'PATCH'
      ? jsonResponse(200, { number: 1 })
      : jsonResponse(403, { message: 'Resource not accessible by personal access token' })));
    const unseen = await github.moveIssueStatus({
      repo: 'o/r', number: 1, from: 'inbox', to: 'specced',
    }, { token: 'wrong-repos', fetch: blindRead });
    assert.strictEqual(blindRead.calls.length, 1, 'a move that cannot read the issue never reaches the write');
    assert.match(unseen.reason, /read/i, `a token that cannot SEE the repository is not sent after write access, got: ${unseen.reason}`);
    assert.doesNotMatch(unseen.reason, /Issues: Read and write/, `a token that cannot SEE the repository is not sent after write access, got: ${unseen.reason}`);

    const blindWrite = mkFetch((url, options) => ((options && options.method) === 'PATCH'
      ? jsonResponse(403, { message: 'Resource not accessible by personal access token' })
      : jsonResponse(200, { number: 1, labels: [{ name: 'status:inbox' }] })));
    const refused = await github.moveIssueStatus({
      repo: 'o/r', number: 1, from: 'inbox', to: 'building',
    }, { token: 'read-only', fetch: blindWrite });
    assert.match(refused.reason, /Issues: Read and write/, `and the write leg names the permission it wants, got: ${refused.reason}`);
  });

  test('a read that answers without labels is not a base to write from', async () => {
    // 200 with a body that will not parse: `rest` answers ok with null data, and
    // relabelling off nothing would PATCH away every label the issue carries.
    const fetchImpl = mkFetch((url, options) => ((options && options.method) === 'PATCH'
      ? jsonResponse(200, { number: 48 })
      : { ok: true, status: 200, json: async () => { throw new Error('Unexpected end of JSON input'); } }));
    const answer = await github.moveIssueStatus({
      repo: 'o/r', number: 48, from: 'specced', to: 'building',
    }, { token: 't', fetch: fetchImpl });
    assert.strictEqual(fetchImpl.calls.length, 1, 'the read happened and the write did not');
    assert.strictEqual(answer.ok, false, 'and the move says it did not land');
    assert.match(answer.reason, /labels/, `the viewer is told what was missing and that the issue is untouched, got: ${answer.reason}`);
    assert.match(answer.reason, /nothing was changed/, `the viewer is told what was missing and that the issue is untouched, got: ${answer.reason}`);
  });

  test('a move refuses what the endpoint refuses, before anything is read', async () => {
    const fetchImpl = mkFetch(() => { throw new Error('a request was made'); });
    const refuse = async (move) => github.moveIssueStatus(move, { token: 't', fetch: fetchImpl });
    const ok = { repo: 'o/r', number: 1, from: 'inbox', to: 'specced' };

    assert.match((await refuse(null)).reason, /nothing to move/, 'no move at all');
    assert.match((await refuse({ ...ok, number: '1' })).reason, /positive integer/, 'a number that is not one');
    assert.match((await refuse({ ...ok, number: 0 })).reason, /positive integer/, 'and one that is not positive');
    assert.match((await refuse({ ...ok, repo: 'r' })).reason, /not a repository slug: r/, 'a repo that is not a slug');
    assert.match((await refuse({ ...ok, from: 'nowhere' })).reason, /from is not a status: nowhere/, 'a status the vocabulary does not define');
    assert.match((await refuse({ ...ok, to: '' })).reason, /to is not a status: \(none\)/, 'and a destination that is blank');
    assert.match((await refuse({ ...ok, to: 'inbox' })).reason, /already status:inbox/, 'a move to where the issue already is');
    assert.strictEqual(fetchImpl.calls.length, 0, 'and every refusal came before GitHub was read at all');
  });

  // The proof gate on the drag: Complete is a column a card has to prove
  // itself into, and the published copy refuses it in the browser, before the
  // PATCH, as the endpoint and the two hooks do.
  const COMMENTS_URL = 'https://api.github.com/repos/o/r/issues/48/comments?per_page=100';

  test('a move to Complete reads the issue’s comments first, and is refused without a Proof: line', async () => {
    const fetchImpl = mkFetch((url) => (url === COMMENTS_URL
      ? jsonResponse(200, [{ body: 'looks good' }, { body: 'proof: lowercase is not the line' }])
      : jsonResponse(200, { number: 48, labels: [{ name: 'status:qa' }] })));
    const answer = await github.moveIssueStatus({
      repo: 'o/r', number: 48, from: 'qa', to: 'complete',
    }, { token: 'fake-token-for-tests', fetch: fetchImpl });

    assert.strictEqual(fetchImpl.calls.length, 1, 'the comments were read and nothing else was - no read of the issue, no PATCH');
    assert.strictEqual(fetchImpl.calls[0].url, COMMENTS_URL, 'one page of comments is the whole read');
    assert.strictEqual(answer.ok, false, 'the move was refused in the browser');
    assert.match(answer.reason, /no comment whose line starts with "Proof:"/, `naming what is missing, got: ${answer.reason}`);
    assert.match(answer.reason, /Park it with a Proof: comment first/, 'and the fix that exists');

    // A read that fails is a refusal too, never a pass: the gate cannot ask.
    const blind = mkFetch(jsonResponse(404, { message: 'Not Found' }));
    const unreadable = await github.moveIssueStatus({
      repo: 'o/r', number: 48, from: 'qa', to: 'complete',
    }, { token: 't', fetch: blind });
    assert.strictEqual(blind.calls.length, 1, 'and it stopped there');
    assert.match(unreadable.reason, /could not be read/, `saying the proof could not be read, got: ${unreadable.reason}`);
  });

  test('a Proof: line opening any line of any comment lets that same move through', async () => {
    const fetchImpl = mkFetch((url, options) => {
      if (url === COMMENTS_URL) return jsonResponse(200, [{ body: 'parked at qa.\n  Proof:\n- unit: node tests/tower/app.test.js' }]);
      return (options && options.method) === 'PATCH'
        ? jsonResponse(200, { number: 48 })
        : jsonResponse(200, { number: 48, labels: [{ name: 'status:qa' }, { name: 'type:bug' }] });
    });
    const answer = await github.moveIssueStatus({
      repo: 'o/r', number: 48, from: 'qa', to: 'complete',
    }, { token: 'fake-token-for-tests', fetch: fetchImpl });

    assert.strictEqual(fetchImpl.calls.length, 3, 'the proof, then the labels the issue carries now, then the one write');
    assert.strictEqual(fetchImpl.calls[2].options.method, 'PATCH', 'the write the gate let through');
    assert.deepStrictEqual(JSON.parse(fetchImpl.calls[2].options.body).labels, ['type:bug', 'status:complete'], 'landing on Complete with its other labels intact');
    assert.strictEqual(answer.ok, true, 'and the move landed');
    assert.strictEqual(answer.data.status, 'complete', 'on the column it was dropped on');
  });

  test('a move to any column but Complete or Specced reads no comments at all', async () => {
    for (const to of ['building', 'qa', 'blocked', 'backlog']) {
      const fetchImpl = mkFetch((url, options) => ((options && options.method) === 'PATCH'
        ? jsonResponse(200, { number: 48 })
        : jsonResponse(200, { number: 48, labels: [{ name: 'status:inbox' }] })));
      const answer = await github.moveIssueStatus({
        repo: 'o/r', number: 48, from: 'inbox', to,
      }, { token: 't', fetch: fetchImpl });
      assert.strictEqual(answer.ok, true, `a move to ${to} is not a gated one, and an issue with no body still moves`);
      assert.strictEqual(fetchImpl.calls.length, 2, `the read and the write for ${to}, as before either gate existed`);
      assert.ok(!fetchImpl.calls.some((call) => call.url.includes('/comments')), 'only the flip to Complete pays for the proof read');
    }
  });

  // The Spec gate on the drag: Specced is the second column a card has to prove
  // itself into. The issue read the move already makes carries the body, so the
  // gate costs no request, and the refusal comes before the PATCH.
  const ISSUE_URL = 'https://api.github.com/repos/o/r/issues/48';

  const CONTRACT_REASON = contractReason(48);
  const NO_SPEC_REASON = noSpecReason(48);

  /** A move to Specced against an issue whose read answers `body`. */
  const moveToSpecced = async (body) => {
    const fetchImpl = mkFetch((url, options) => ((options && options.method) === 'PATCH'
      ? jsonResponse(200, { number: 48 })
      : jsonResponse(200, { number: 48, labels: [{ name: 'status:inbox' }, { name: 'type:enhancement' }], body })));
    const answer = await github.moveIssueStatus({
      repo: 'o/r', number: 48, from: 'inbox', to: 'specced',
    }, { token: 'fake-token-for-tests', fetch: fetchImpl });
    return { answer, calls: fetchImpl.calls };
  };

  test('a move to Specced whose Spec holds a ### Contract is the read and the write, nothing more', async () => {
    const { answer, calls } = await moveToSpecced(WITH_CONTRACT);
    assert.strictEqual(calls.length, 2, 'no extra request - the issue read carries the body the gate judges');
    assert.strictEqual(calls[0].url, ISSUE_URL, 'the read is the issue itself');
    assert.strictEqual(calls[0].options.method, 'GET', 'a read');
    assert.strictEqual(calls[1].options.method, 'PATCH', 'then the write the gate let through');
    assert.deepStrictEqual(JSON.parse(calls[1].options.body).labels, ['type:enhancement', 'status:specced'], 'landing on Specced with its other labels intact');
    assert.strictEqual(answer.ok, true, 'the Spec carries its Contract, past a fenced ## line');
    assert.strictEqual(answer.data.status, 'specced', 'on the column it was dropped on');
  });

  test('a move to Specced whose Spec is exactly the small-item line goes through, as on the endpoint', async () => {
    const { answer, calls } = await moveToSpecced(SMALL_ITEM);
    assert.strictEqual(answer.ok, true, 'None needed: small item. is a whole Spec');
    assert.strictEqual(calls.length, 2, 'the read and the write');
    assert.strictEqual(calls[1].options.method, 'PATCH', 'and the write happened');
  });

  test('a small-item Spec saved with CRLF line ends and a padded line goes through, as on the endpoint', async () => {
    const { answer, calls } = await moveToSpecced(SMALL_ITEM_PADDED);
    assert.strictEqual(answer.ok, true, 'the line is judged trimmed, CRLF read as LF');
    assert.strictEqual(calls.length, 2, 'the read and the write');
  });

  test('a move to Specced whose Spec has no ### Contract is refused after the read, before any PATCH', async () => {
    const { answer, calls } = await moveToSpecced(WITHOUT_CONTRACT);
    assert.strictEqual(calls.length, 1, 'the issue was read and nothing was written');
    assert.strictEqual(calls[0].options.method, 'GET', 'the one call is the read');
    assert.strictEqual(answer.ok, false, 'refused in the browser - a Contract outside the Spec does not count');
    assert.strictEqual(answer.data, null, 'with no data, the refusal shape');
    assert.strictEqual(answer.reason, CONTRACT_REASON, 'in the endpoint’s own words');
  });

  test('a move to Specced on an issue with no ## Spec is refused after the read, before any PATCH', async () => {
    const { answer, calls } = await moveToSpecced(NO_SPEC);
    assert.strictEqual(calls.length, 1, 'the issue was read and nothing was written');
    assert.strictEqual(answer.ok, false, 'nothing to be specced on');
    assert.strictEqual(answer.data, null, 'with no data, the refusal shape');
    assert.strictEqual(answer.reason, NO_SPEC_REASON, 'in the endpoint’s own words');
  });

  test('intake files the issue the endpoint files - same labels, same default body', async () => {
    const fetchImpl = mkSiteFetch({ repos: ['owner/workkit'], home: 'owner/workkit' },
      { html_url: 'https://github.com/owner/workkit/issues/12' });
    const answer = await github.createIssue({ repo: 'OWNER/Workkit', title: '  a thought  ', body: '' }, { token: 'fake-token-for-tests', fetch: fetchImpl });

    const call = fetchImpl.calls[2];
    assert.strictEqual(call.url, 'https://api.github.com/repos/owner/workkit/issues', 'filed under the ROSTER’s spelling, as the endpoint does');
    assert.strictEqual(call.options.method, 'POST', 'a create');
    assert.strictEqual(call.options.headers.authorization, 'Bearer fake-token-for-tests', 'with the viewer’s token');
    const sent = JSON.parse(call.options.body);
    assert.strictEqual(sent.title, 'a thought', 'the title, trimmed');
    assert.strictEqual(sent.body, github.DEFAULT_BODY, 'and the endpoint’s own default where a body was not typed');
    assert.deepStrictEqual(sent.labels, ['status:inbox', 'type:idea'], 'captured, and typed as an idea until triage says otherwise');
    assert.strictEqual(answer.ok, true, 'answered');
    assert.strictEqual(answer.data.url, 'https://github.com/owner/workkit/issues/12', 'and the dialog gets the URL to link');
  });

  test('intake refuses what the endpoint refuses, before anything is filed', async () => {
    const fetchImpl = mkSiteFetch({ repos: ['owner/workkit'], home: 'owner/workkit' },
      { html_url: 'https://github.com/owner/workkit/issues/12' });
    const refuse = async (payload) => github.createIssue(payload, { token: 't', fetch: fetchImpl });

    assert.match((await refuse({ repo: 'owner/other', title: 'x' })).reason, /unknown repo: owner\/other/, 'a repo this site does not sweep');
    assert.match((await refuse({ repo: 'owner/workkit', title: '   ' })).reason, /title is required/, 'a blank title');
    assert.match((await refuse({ repo: 'owner/workkit', title: 'x'.repeat(257) })).reason, /longer than 256/, 'a title past the cap');
    assert.match((await refuse({ repo: 'owner/workkit', title: 'x', body: 'b'.repeat(4001) })).reason, /longer than 4000/, 'a body past it');
    assert.ok(fetchImpl.calls.every((call) => call.url === 'data/home.json' || isRoster(call.url)), 'and every refusal came before GitHub was written to');
  });
});
