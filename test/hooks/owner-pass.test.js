// Tests for hooks/mods/owner-pass.js: passText(pass, held, said), the text a session's pass file takes after an owner
// prompt, `said` being what wordsIn read in it (its `repos` the granted slugs), a pass's text its lines joined by a
// newline; the ship pass's reader and edits, shipCovers, grantFor, spend, endShip and openShip; the give-back of a
// one-time grant, giveBack; the agent's asks (askText, pendingAsks); the repos pass's spend, spendRepo; and the
// stamp of each owner message, nextStamp. The prompt step:
// test/mods/user-prompt-submit.test.ts.

const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, said: saidOf, chainFacts } = require('../lib/mods-inputs');

// What wordsIn answers for a read the reader answered: no word counted for an outage alone.
const said = (...args) => ({ ...saidOf(...args), guessed: [] });
const text = (...lines) => lines.join('\n');
const after = (pass, held, what) => mods('owner-pass').passText(pass, held, what);

describe('owner-pass: passText', () => {
  test('case 11: the findings pass: a line for each filing ordered, the held text again when nothing is said, \'\' after a no', () => {
    assert.strictEqual(after('findings', null, said({ file: 1 })), 'file', 'one filing over no file');
    assert.strictEqual(after('findings', null, said({ file: 2 })), text('file', 'file'), 'two filings over no file');
    assert.strictEqual(after('findings', 'file', said()), 'file', 'nothing said over file');
    assert.strictEqual(after('findings', text('file', 'file'), said({}, ['file'])), '', 'a no to file');
  });

  test('case 3.1: a findings pass that holds nothing before the prompt and after it is null, no file to write; the ship pass\'s is \'\'', () => {
    assert.strictEqual(after('findings', null, said()), null, 'nothing said over no file');
    assert.strictEqual(after('findings', '', said()), null, 'nothing said over an empty pass');
    assert.strictEqual(after('findings', 'file', said({}, ['file'])), '', 'a no emptying a held line: written empty');
    assert.strictEqual(after('ship', null, said()), '', 'the ship pass over no file');
  });

  test('case 3.7: a findings pass its spend removed, then the owner\'s order of one filing: the pass text is file', async () => {
    const { facts, file } = chainFacts('findings', 'file');
    assert.deepStrictEqual(await mods('findings-guard').spendFindingsPass(facts, true), { spent: true }, 'the spend passes the create');
    assert.strictEqual(fs.existsSync(file), false, 'the spend removed the pass');
    assert.strictEqual(after('findings', await mods('markers').heldPass('findings', facts), said({ file: 1 })), 'file', 'the next order');
  });

  test('case 12: the ship pass with nothing held: a line for each commit or push ordered, ship once at most, \'\' when nothing is said or only reminder words are counted', () => {
    const table = [
      [said({ commit: 1 }), 'commit'],
      [said({ commit: 1, push: 1 }), text('commit', 'push')],
      [said({ ship: 1 }), 'ship'],
      [said({ ship: 3 }), 'ship'],
      [said({ commit: 2 }), text('commit', 'commit')],
      [said(), ''],
      [said({ pass: 2, compact: 1, issue: 1 }), ''],
    ];
    for (const [what, wanted] of table) assert.strictEqual(after('ship', null, what), wanted, `${JSON.stringify(what)} over no file`);
  });

  test('case 13: the ship pass holding ship and shipped /a: a no to its words drops every line, a no to a reminder word none, a ship order drops the shipped one, another order adds its line', () => {
    const held = text('ship', 'shipped /a');
    const table = [
      [said(), held],
      [said({ ship: 1 }), 'ship'],
      [said({ commit: 1 }), text('ship', 'shipped /a', 'commit')],
      [said({}, ['commit']), ''],
      [said({ commit: 1 }, ['ship']), 'commit'],
      [said({}, ['compact', 'issue']), held],
    ];
    for (const [what, wanted] of table) assert.strictEqual(after('ship', held, what), wanted, `${JSON.stringify(what)} over ${JSON.stringify(held)}`);
  });

  test('case 39: the repos pass holds the prompt\'s own lines alone, each granted slug, triage, checkpoint and ship, the held ones dropped; \'\' when it held lines and grants none, null when it held none', () => {
    const granting = (repos, given = {}) => said(given, [], repos);
    assert.strictEqual(after('repos', 'me/old', granting(['me/new'], { compact: 1, commit: 1 })), text('me/new', 'checkpoint', 'ship'), 'a slug, a compact count and a commit');
    assert.strictEqual(after('repos', 'me/old', granting([], { triage: 1, push: 1 })), text('triage', 'ship'), 'a triage order and a push');
    assert.strictEqual(after('repos', 'me/old', granting([])), '', 'a prompt granting nothing over held lines');
    assert.strictEqual(after('repos', null, granting([])), null, 'nothing held, nothing granted');
  });

  test('the agent\'s asks: a yes grants one line for each ask it covers, a named repo one line unless an approved ask gave it one; a no or an unanswered message grants none and drops the asks', () => {
    const held = text('me/old', 'ask me/there file the ruling as an issue', 'ask Me/Web move #7 there');
    const yes = ['me/there', 'Me/Web'];
    assert.strictEqual(after('repos', held, said({}, [], [], yes)), text('me/there', 'Me/Web'), 'a yes: each asked slug, the held grant dropped');
    assert.strictEqual(after('repos', held, said({}, [], ['ME/there', 'me/named'], yes)), text('me/there', 'Me/Web', 'me/named'), 'a yes beside named repos: the asked repo named again adds no line');
    assert.strictEqual(after('repos', held, said({}, [], [], true)), text('me/there', 'Me/Web'), 'a plain yes: every asked slug');
    assert.strictEqual(after('repos', held, said({}, [], [], false)), '', 'a no, or a message that does not answer: nothing granted, the asks gone');
    assert.strictEqual(after('repos', 'ask me/there comment', said({}, [], ['me/named'])), 'me/named', 'a named repo still grants with the ask unanswered');
  });

  test('two asks on one repo, each answered yes, grant two lines of it: one new issue or pull request each', () => {
    const held = text('ask me/there file the first finding', 'ask me/there file the second finding');
    assert.strictEqual(after('repos', held, said({}, [], [], true)), text('me/there', 'me/there'), 'a plain yes');
    assert.strictEqual(after('repos', held, said({}, [], [], ['Me/There'])), text('me/there', 'me/there'), 'a yes naming the repo');
  });

  test('a reader outage grants nothing in the repos pass: a compact mention it could not read writes no checkpoint line; a bare checkpoint line or an answered read still does', async () => {
    const down = async () => ({ why: 'timeout' });
    const answered = async (prompt, words) => ({ counts: { ...Object.fromEntries(words.map((w) => [w, 0])), compact: 1 }, noes: [], repos: [] });
    const reposAfter = async (held, prompt, read) => after('repos', held, await mods('triggers').wordsIn(prompt, read));
    assert.strictEqual(await reposAfter(null, 'is the context window ok?', down), null, 'an outage over no pass: no file');
    assert.strictEqual(await reposAfter('me/old', 'is the context window ok?', down), '', 'an outage over held lines: emptied');
    assert.strictEqual(await reposAfter(null, 'checkpoint\nis the context window ok?', down), 'checkpoint', 'a bare checkpoint line beside a mention nobody read');
    assert.strictEqual(await reposAfter(null, 'is the context window ok?', answered), 'checkpoint', 'the reader\'s own compact count');
  });

  test('the owner\'s yes to some of the asks grants only those: the reader\'s list of asked repos, any letter case; a plain yes grants every ask', async () => {
    const held = text('ask me/workkit comment on #12', 'ask me/omega comment on #3');
    const asks = mods('owner-pass').pendingAsks(held);
    const replying = (reply) => async (prompt, words, names, given) => mods('owner-reader').readerAnswer(reply, words, names, given);
    const reposAfter = async (reply) => after('repos', held, await mods('triggers').wordsIn('yes for workkit, not omega', replying(reply), [], [], asks));
    assert.strictEqual(await reposAfter('{"approved":["Me/Workkit"],"no":[]}'), 'me/workkit', 'the yes names workkit alone');
    assert.strictEqual(await reposAfter('{"approved":true,"no":[]}'), text('me/workkit', 'me/omega'), 'a plain yes');
    assert.strictEqual(await reposAfter('{"approved":false,"no":[]}'), '', 'a no');
  });
});

describe('owner-pass: the agent\'s asks', () => {
  test('askText adds an ask line, a second ask on the same repo beside the first, the same ask again once, the other lines kept; pendingAsks reads them back in order', () => {
    const { askText, pendingAsks } = mods('owner-pass');
    assert.strictEqual(askText(null, 'me/there', 'comment the ruling'), 'ask me/there comment the ruling', 'over no file');
    const two = askText(askText('triage', 'me/there', 'comment'), 'me/web', 'move #7\nthere');
    assert.strictEqual(two, text('triage', 'ask me/there comment', 'ask me/web move #7 there'), 'a second repo, its text on one line');
    assert.strictEqual(askText(two, 'ME/There', 'close #5'), text('triage', 'ask me/there comment', 'ask me/web move #7 there', 'ask ME/There close #5'), 'a second ask on the same repo');
    assert.strictEqual(askText(two, 'ME/There', 'comment'), two, 'the same ask again, any letter case');
    assert.deepStrictEqual(pendingAsks(two), [{ slug: 'me/there', what: 'comment' }, { slug: 'me/web', what: 'move #7 there' }], 'the asks');
    assert.deepStrictEqual(pendingAsks(text('me/there', 'triage')), [], 'no ask line, no ask');
    assert.deepStrictEqual(pendingAsks(null), [], 'no file, no ask');
  });
});

describe('owner-pass: the ship pass\'s grant', () => {
  const grant = (held, kind, root) => mods('owner-pass').grantFor(held, kind, root);

  test('case 34: grantFor gives ship where ship covers the repo, else the call\'s own word where it is held, else null', () => {
    const table = [
      ['ship', 'commit', '/a', 'ship'],
      ['ship', 'push', '/a', 'ship'],
      [text('ship', 'shipped /a'), 'commit', '/a', null],
      [text('ship', 'shipped /a'), 'push', '/a', null],
      [text('ship', 'shipped /a'), 'commit', '/b', 'ship'],
      [text('ship', 'shipped /a'), 'push', '/b', 'ship'],
      ['commit', 'commit', '/a', 'commit'],
      ['commit', 'push', '/a', null],
      [text('ship', 'commit'), 'commit', '/a', 'ship'],
    ];
    for (const [held, kind, root, wanted] of table) {
      assert.strictEqual(grant(held, kind, root), wanted, `a ${kind} at ${root} over ${JSON.stringify(held)}`);
    }
  });

  test('case 40: shipCovers holds where the pass holds ship and no shipped line for the root; grantFor under ship and shipped /r reads a commit\'s own word or none', () => {
    const covers = (held, root) => Boolean(mods('owner-pass').shipCovers(held, root));
    const table = [
      ['ship', '/r', true],
      [text('ship', 'shipped /r'), '/r', false],
      [text('ship', 'shipped /r'), '/b', true],
      ['commit', '/r', false],
    ];
    for (const [held, root, wanted] of table) assert.strictEqual(covers(held, root), wanted, `${JSON.stringify(held)} at ${root}`);
    assert.strictEqual(grant(text('ship', 'shipped /r', 'commit'), 'commit', '/r'), 'commit', 'the commit\'s own word');
    assert.strictEqual(grant(text('ship', 'shipped /r'), 'commit', '/r'), null, 'no word of its own');
  });

  test('case 35: spend drops one line of the word; endShip adds shipped <root> once, and only under ship; openShip adds ship and drops that root\'s shipped line', () => {
    const op = mods('owner-pass');
    assert.strictEqual(op.spend(text('commit', 'push'), 'commit'), 'push', 'commit spent from commit and push');
    assert.strictEqual(op.spend(text('commit', 'commit'), 'commit'), 'commit', 'one commit spent from two');
    assert.strictEqual(op.endShip('ship', '/a'), text('ship', 'shipped /a'), 'the ship at /a ended');
    assert.strictEqual(op.endShip(op.endShip('ship', '/a'), '/a'), text('ship', 'shipped /a'), 'ended twice at /a');
    assert.strictEqual(op.endShip('commit', '/a'), 'commit', 'no ship held: unchanged');
    assert.strictEqual(op.openShip(text('ship', 'shipped /a'), '/a'), 'ship', 'opened again at /a');
    assert.strictEqual(op.openShip('', '/a'), 'ship', 'opened over an empty pass');
  });
});

describe('owner-pass: the findings pass\'s give-back', () => {
  test('giveBack adds one line of the word, beside any held: a spend undone', () => {
    const op = mods('owner-pass');
    assert.strictEqual(op.giveBack(null, 'file'), 'file', 'given back over no file');
    assert.strictEqual(op.giveBack('file', 'file'), text('file', 'file'), 'given back beside a held one');
  });
});

describe('owner-pass: the pass stamp', () => {
  test('nextStamp counts one owner message on from the held stamp; none, or one that is no count, starts at 1', () => {
    const { nextStamp } = mods('owner-pass');
    assert.deepStrictEqual([null, '1', '41\n', 'junk'].map(nextStamp), ['1', '2', '42', '1'], 'each held stamp beside the next');
  });
});

describe('owner-pass: the repos pass\'s spend', () => {
  test('spendRepo drops one line of the slug, any letter case, never an ask or a word; a pass holding none is unchanged', () => {
    const { spendRepo } = mods('owner-pass');
    assert.strictEqual(spendRepo(text('Me/There', 'triage', 'me/there'), 'me/there'), text('triage', 'me/there'), 'one of two lines used');
    assert.strictEqual(spendRepo(text('ask me/there comment', 'triage'), 'me/there'), text('ask me/there comment', 'triage'), 'an ask is no grant to use');
    assert.strictEqual(spendRepo('me/there', 'me/there'), '', 'the last line used');
    assert.strictEqual(spendRepo(null, 'me/there'), '', 'no pass');
  });
});
