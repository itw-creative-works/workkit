// Tests for hooks/mods/owner-pass.js: passText(pass, held, said), the text a session's pass file takes after an owner
// prompt, `said` being what wordsIn read in it (its `repos` the granted slugs), a pass's text its lines joined by a
// newline; the ship pass's reader and edits, shipCovers, grantFor, spend, endShip and openShip; the give-back of a
// one-time grant, giveBack; the repos pass's asks and unused grants (askText, openLines) and its spend, spendRepo;
// and the stamp of each owner message, nextStamp. The prompt step:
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

  test('case 39: the repos pass takes the prompt\'s own grants after the lines that stay: each repo it names, then its triage, checkpoint and ship', () => {
    const granting = (repos, given = {}) => said(given, [], repos);
    const held = text('me/old', 'ask me/web move #7 there');
    assert.strictEqual(after('repos', held, granting(['me/new'], { compact: 1, commit: 1 })), text(held, 'me/new', 'checkpoint', 'ship'), 'a slug, a compact count and a commit');
    assert.strictEqual(after('repos', 'me/old', granting([], { triage: 1, push: 1 })), text('me/old', 'triage', 'ship'), 'a triage order and a push');
  });

  test('a reader outage grants nothing in the repos pass: a compact mention it could not read writes no checkpoint line; a bare checkpoint line or an answered read still does', async () => {
    const down = async () => ({ why: 'timeout' });
    const answered = async () => saidOf({ compact: 1 });
    const reposAfter = async (held, prompt, read) => after('repos', held, await mods('triggers').wordsIn(prompt, read));
    assert.strictEqual(await reposAfter(null, 'is the context window ok?', down), null, 'an outage over no pass: no file');
    assert.strictEqual(await reposAfter('me/old', 'is the context window ok?', down), 'me/old', 'an outage over a held grant: it stays');
    assert.strictEqual(await reposAfter(null, 'checkpoint\nis the context window ok?', down), 'checkpoint', 'a bare checkpoint line beside a mention nobody read');
    assert.strictEqual(await reposAfter(null, 'is the context window ok?', answered), 'checkpoint', 'the reader\'s own compact count');
  });

  test('the reader\'s numbers reach the pass whole: of three open lines, the ask it approves becomes a grant, the grant it refuses goes, and the ask it names in neither list stays', async () => {
    const held = text('ask me/workkit file the guard bug', 'me/web', 'ask me/omega file the docs gap');
    const read = async (prompt, words, names, open) => mods('owner-reader').readerAnswer('{"approved":[1],"refused":[2],"no":[]}', words, names, open);
    const got = await mods('triggers').wordsIn('yes to the guard bug, never mind web', read, [], [], mods('owner-pass').openLines(held));
    assert.strictEqual(after('repos', held, got), text('ask me/omega file the docs gap', 'me/workkit'), 'the pass after the answer');
  });
});

describe('owner-pass: the repos pass keeps what the owner did not answer', () => {
  const FIRST = 'ask me/there file the first finding';
  const SECOND = 'ask me/there file the second finding';
  /** The repos pass after a message that says yes to the lines `approved` and no to the lines `refused`, naming `repos`. */
  const answered = (held, { approved = [], refused = [], repos = [], given = {} } = {}) => after('repos', held, said(given, [], repos, approved, refused));

  test('an ask and a message that answers nothing: the ask is unchanged', () => {
    assert.strictEqual(answered(FIRST), FIRST);
  });

  test('an ask, a message that answers nothing, then a yes to it: one slug line and no ask', () => {
    assert.strictEqual(answered(answered(FIRST), { approved: [FIRST] }), 'me/there');
  });

  test('an ask and a message refusing it: the pass is empty', () => {
    assert.strictEqual(answered(FIRST, { refused: [FIRST] }), '');
  });

  test('two asks on one repo and a yes to the second alone: the first stays and one slug line is added', () => {
    assert.strictEqual(answered(text(FIRST, SECOND), { approved: [SECOND] }), text(FIRST, 'me/there'));
  });

  test('two asks, the first approved and the second refused: one slug line and no ask', () => {
    assert.strictEqual(answered(text(FIRST, SECOND), { approved: [FIRST], refused: [SECOND] }), 'me/there');
  });

  test('a held slug line and a message that answers nothing: the grant is unchanged', () => {
    assert.strictEqual(answered('me/there'), 'me/there');
  });

  test('a held slug line and a message taking it back: the pass is empty', () => {
    assert.strictEqual(answered('me/there', { refused: ['me/there'] }), '');
  });

  test('two held lines of one slug and one refused entry for it: one line stays', () => {
    assert.strictEqual(answered(text('me/there', 'me/there'), { refused: ['me/there'] }), 'me/there');
  });

  test('a held slug line and a yes to an ask on the same repo: two slug lines', () => {
    assert.strictEqual(answered(text('me/there', FIRST), { approved: [FIRST] }), text('me/there', 'me/there'));
  });

  test('a held slug line and a message naming that repo for a new issue: two slug lines', () => {
    assert.strictEqual(answered('me/there', { repos: ['me/there'], given: { file: 1 } }), text('me/there', 'me/there'));
  });

  test('an approved ask and the same repo named in the same message, in another letter case: one slug line', () => {
    assert.strictEqual(answered(FIRST, { approved: [FIRST], repos: ['ME/There'] }), 'me/there');
  });

  test('triage, checkpoint and ship beside a slug line and a message with no step word: the slug line alone', () => {
    assert.strictEqual(answered(text('triage', 'me/there', 'checkpoint', 'ship')), 'me/there');
  });

  test('an ask recorded after the read, in neither list, stays beside the one the message approves', () => {
    const late = 'ask me/web file what the build said';
    assert.strictEqual(answered(text(FIRST, late), { approved: [FIRST] }), text(late, 'me/there'));
  });

  test('an approved line the pass no longer holds adds nothing', () => {
    assert.strictEqual(answered(SECOND, { approved: [FIRST] }), SECOND);
  });

  test('no pass and a message that grants nothing: null, no file to write', () => {
    assert.strictEqual(answered(null), null);
  });
});

describe('owner-pass: the repos pass\'s open lines', () => {
  test('openLines reads an ask with its text and a slug line as a grant, in their order; a step word is none, and no file holds none', () => {
    const { openLines } = mods('owner-pass');
    const open = [
      { line: 'ask Me/Web move #7 there', slug: 'Me/Web', what: 'move #7 there' },
      { line: 'me/there', slug: 'me/there', what: null },
    ];
    assert.deepStrictEqual(openLines(text('ask Me/Web move #7 there', 'me/there', 'triage')), open, 'the open lines');
    assert.deepStrictEqual(openLines(null), [], 'no file');
  });

  test('askText adds an ask line, a second ask on the same repo beside the first, the same ask again once, the other lines kept', () => {
    const { askText } = mods('owner-pass');
    assert.strictEqual(askText(null, 'me/there', 'comment the ruling'), 'ask me/there comment the ruling', 'over no file');
    const two = askText(askText('triage', 'me/there', 'comment'), 'me/web', 'move #7\nthere');
    assert.strictEqual(two, text('triage', 'ask me/there comment', 'ask me/web move #7 there'), 'a second repo, its text on one line');
    assert.strictEqual(askText(two, 'ME/There', 'close #5'), text('triage', 'ask me/there comment', 'ask me/web move #7 there', 'ask ME/There close #5'), 'a second ask on the same repo');
    assert.strictEqual(askText(two, 'ME/There', 'comment'), two, 'the same ask again, any letter case');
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
