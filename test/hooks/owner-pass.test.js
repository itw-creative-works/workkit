// Tests for hooks/mods/owner-pass.js: passText(pass, held, said, alive), the text a session's pass file takes after an
// owner prompt, `said` what wordsIn read in it, `alive(run)` whether a run still goes; what opens an act over a pass (opening:
// its run's record, a retry, a held word), the pass once a run took a word (taken) and once that run failed (givenBack); a
// ship's start and end (openShip, endShip), opensLine, commandActs and orderCovers; what a pass holds open (openLines,
// doneAsks); and the writes: editPass, promptEdits (an owner prompt's) and endRun (a failed run's grants held again).
// What a reply's asks write: ./asks.test.js; what his answer settles: ./answers.test.js; the prompt step:
// test/mods/user-prompt-submit.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { samePath } = require('../lib/platform');
const {
  mods, said: saidOf, heard, shippingLine, chainFacts, passFacts, PASS_HOME,
} = require('../lib/mods-inputs');
const {
  OPENS, NOT_WRITTEN, USED_FIRST, isUnrecorded, grantLines, usedLine, keptLine, recordOf,
} = require('../lib/ship-pass');
const {
  answered, passesOf, question, stopped,
} = require('../lib/asks-world');

// What wordsIn answers for a read the reader answered: no word counted for an outage alone.
const said = (...args) => ({ ...saidOf(...args), guessed: [] });
const text = (...lines) => lines.join('\n');
const sorted = (pass) => (pass ?? '').split('\n').filter(Boolean).sort();
const after = (pass, held, what, alive) => mods('owner-pass').passText(pass, held, what, alive);
// Two runs' ids, each a process id and its start; the second is a later process.
const RUN = '4242-Sun_Dec_20_09:14:03_2026';
const OTHER = '5151-Sun_Dec_20_09:20:41_2026';
// What opens `act` over a pass's text at /a, in no run, what it would move and its target not known, but for `over`.
const openingOf = (held, act, over = {}) => mods('owner-pass').opening(held, act, {
  runs: [], at: null, root: '/a', target: null, ...over,
});
const BY_RUN = { by: 'run' };
const RETRY = { by: 'retry' };
// The word that opens it, its line's first; null where a record does, or nothing.
const wordOf = (held, act, root = '/a') => openingOf(held, act, { root })?.word?.split(' ')[0] ?? null;
// The pass once the run RUN took what opens `act`, but for `over`; and once a run failed.
const takenBy = (held, act, over = {}) => mods('owner-pass').taken(held, act, {
  run: RUN, at: null, root: '/a', target: null, dry: false, ...over,
});
const failedRun = (held, run = RUN) => mods('owner-pass').givenBack(held, run);
const recordsIn = (held) => sorted(held).filter((line) => !grantLines(held).includes(line)).map(recordOf);
// The locked edit of a pass that can be read and not written: an edit that changes nothing writes nothing.
const cannotWrite = async (at, edit) => {
  const held = fs.readFileSync(at, 'utf8');
  if ((await edit(held)) === held) return false;
  throw new Error(`EACCES: permission denied, open '${at}'`);
};
// Whether a run still goes: the run of RUN alone, or none.
const going = (run) => run === RUN;
const gone = () => false;
// What his "deploy" opens: every step before the deploy, and one deploy.
const OPENED = text('ship:no-deploy', 'deploy');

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

  test('case 3.7: a findings pass whose one grant a create used, then the owner\'s order of one filing: the pass holds that one alone', () => {
    const used = takenBy('file', 'file');
    assert.strictEqual(used, usedLine(RUN, 'file'), 'the create took the grant');
    assert.strictEqual(after('findings', used, said({ file: 1 })), 'file', 'the next order');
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

  test('case 8: his order to deploy holds one deploy line at most; a message that says nothing keeps it and a no to deploy takes it back', () => {
    const table = [
      [null, said({ deploy: 3 }), ['deploy', 'ship:no-deploy']],
      [OPENED, said({ deploy: 1 }), ['deploy', 'ship:no-deploy']],
      ['deploy', said(), ['deploy']],
      ['deploy', said({}, ['deploy']), []],
    ];
    for (const [held, what, wanted] of table) assert.deepStrictEqual(sorted(after('ship', held, what)), wanted, `${JSON.stringify(what)} over ${JSON.stringify(held)}`);
  });

  test('"ship it but don\'t deploy" and "ship, no deploy": a ship with a no to its deploy, ship:no-deploy, covers every stage and opens no deploy; his plain ship after it takes its place', async () => {
    const { endShip, orderCovers } = mods('owner-pass');
    const read = async (prompt, words, names, open) => mods('owner-reader').readerAnswer('{"ship":1,"deploy":"stay","no":[]}', words, names, open);
    for (const prompt of ["ship it but don't deploy", 'ship, no deploy']) {
      const got = await heard(prompt, read);
      for (const held of [null, '', 'deploy', OPENED, text('ship', 'shipped /a')]) {
        const label = `${prompt} over ${JSON.stringify(held)}`;
        const pass = after('ship', held, got);
        assert.strictEqual(pass, 'ship:no-deploy', label);
        for (const stage of ['commit', 'push', 'merge', 'release', 'publish']) assert.strictEqual(wordOf(pass, stage), 'ship:no-deploy', `${label}: ${stage}`);
        assert.strictEqual(openingOf(pass, 'deploy', { runs: [RUN] }), null, `${label}: a deploy`);
      }
    }
    assert.strictEqual(orderCovers('ship:no-deploy', ['workkit', 'ship', 'publish']), true, 'ship publish');
    assert.strictEqual(orderCovers('ship:no-deploy', ['workkit', 'ship']), false, 'a bare ship, which runs through the deploy');
    assert.strictEqual(endShip('ship:no-deploy', '/a'), text('ship:no-deploy', 'shipped /a'), 'the ship at /a ended');
    assert.strictEqual(openingOf(text('ship:no-deploy', 'shipped /a'), 'publish'), null, 'nothing more at /a once it ended');
    assert.strictEqual(after('ship', 'ship:no-deploy', said({ ship: 1 })), 'ship', 'his plain ship after it, the deploy included');
  });

  test('a later no to the deploy alone takes the deploy and nothing else: a held ship becomes ship:no-deploy, a held deploy goes, every other line stays; a no to push still drops them all', () => {
    const table = [
      ['ship', ['deploy'], ['ship:no-deploy']],
      [text('ship', 'shipped /a'), ['deploy'], ['ship:no-deploy', 'shipped /a']],
      ['deploy', ['deploy'], []],
      [text('commit', 'push', 'ship', 'deploy', 'agent:ok /a'), ['deploy'], ['agent:ok /a', 'commit', 'push', 'ship:no-deploy']],
      ['ship:no-deploy', ['deploy'], ['ship:no-deploy']],
      [text('commit', 'ship'), ['push', 'deploy'], []],
    ];
    for (const [held, noes, wanted] of table) assert.deepStrictEqual(sorted(after('ship', held, said({}, noes))), wanted, `a no to ${noes} over ${JSON.stringify(held)}`);
    assert.strictEqual(after('ship', usedLine(RUN, 'deploy'), said({}, ['deploy']), going), keptLine(RUN, 'deploy'), 'a going run\'s record, so its failure gives no deploy back');
  });

  test('an ask to ship without the deploy: a later ask to ship takes its place, and so does it that one\'s; the ship\'s end clears it, and a no to ship drops it', () => {
    const { asksText, endShip } = mods('owner-pass');
    const asking = (act, words) => ({ at: '4.1', act, target: '-', count: 1, words });
    const [whole, left] = [asking('ship', 'Ship it?'), asking('ship:no-deploy', 'Ship it without the deploy?')];
    const NEW = { asked: true, numbers: ['4', '4.1'] };
    const held = asksText('ship', '', [left], NEW);
    assert.strictEqual(held, 'ask new 4.1 ship:no-deploy - 1 Ship it without the deploy?', 'the ask as its pass holds it');
    assert.strictEqual(asksText('ship', held, [whole], NEW), 'ask new 4.1 ship - 1 Ship it?', 'a later ask to ship');
    assert.strictEqual(asksText('ship', 'ask new 4.1 ship - 1 Ship it?', [left], NEW), held, 'a later ask to ship without the deploy');
    assert.strictEqual(endShip(text('ship:no-deploy', held), '/a'), text('ship:no-deploy', 'shipped /a'), 'the ship at /a ended');
    assert.strictEqual(after('ship', held, said({}, ['ship'])), '', 'a no to ship');
  });

  test('case 22: any owner message drops every record of a run that is over, one of another form among them, and keeps the push grant and the open ask', () => {
    const ask = 'ask new 5.1 commit - 1 Commit the 12 files?';
    const held = text(
      usedLine('11-a', 'commit', 'd1~c0ffee1'), usedLine('12-b', 'push', 'd1~d16e57~refs/heads/main:a11ce00'), usedLine(OTHER, 'deploy'), keptLine(OTHER, 'ship'),
      'used deploy 4242-a', 'kept deploy 4343-b', 'push', ask,
    );
    for (const [what, label] of [[said(), 'a message that says nothing of them'], [said({ issue: 1 }), 'a message naming an issue']]) {
      assert.deepStrictEqual(sorted(after('ship', held, what)), [ask, 'push'], label);
      assert.deepStrictEqual(sorted(after('ship', held, what, going)), [ask, 'push'], `${label}, another run still going`);
    }
  });

  test('case 23: a deploy run still going keeps its record across an owner message and its push passes on it; once it ended, the next message drops it', () => {
    const kept = after('ship', takenBy('deploy', 'deploy'), said(), going);
    assert.strictEqual(kept, usedLine(RUN, 'deploy'), 'the message while the run goes');
    assert.deepStrictEqual(openingOf(kept, 'push', { runs: [RUN] }), BY_RUN, 'the run\'s next push');
    assert.strictEqual(after('ship', kept, said(), gone), '', 'the message once the run ended');
    assert.strictEqual(openingOf('', 'push', { runs: [RUN] }), null, 'a push of that id once the record went');
  });

  test('case 24: a record of the same process id with another start covers nothing of the new process, and goes at the message', () => {
    const old = usedLine('4242-Sat_Dec_19_08:00:00_2026', 'deploy');
    for (const act of ['deploy', 'push']) assert.strictEqual(openingOf(old, act, { runs: [RUN] }), null, `the new process's ${act}`);
    assert.strictEqual(after('ship', text(old, 'deploy'), said(), going), 'deploy', 'the message while only the new process goes');
  });

  test('case 25: his "dont push" while a run goes turns its used record kept: the run goes on, and a failure then gives nothing back, a push\'s own run and its retry among them', () => {
    const next = after('ship', text(usedLine(RUN, 'deploy'), 'push'), said({}, ['push']), going);
    assert.strictEqual(next, keptLine(RUN, 'deploy'), 'the push grant dropped, the run\'s record kept');
    for (const act of ['push', 'deploy']) assert.deepStrictEqual(openingOf(next, act, { runs: [RUN] }), BY_RUN, `the run's later ${act}`);
    assert.strictEqual(failedRun(next), next, 'an event that then fails gives no deploy back');
    const at = 'd1~d16e57~refs/heads/main:a11ce00';
    const pushed = after('ship', usedLine(RUN, 'push', at), said({}, ['push']), going);
    assert.deepStrictEqual(openingOf(pushed, 'push', { runs: [RUN] }), BY_RUN, 'a push inside the push that goes on');
    assert.strictEqual(openingOf(pushed, 'push', { runs: [OTHER], at }), null, 'the same push again');
  });

  test('case 66: a filing still going across an owner message gives its grants back when it fails; after "dont file it" neither the filing nor its repo comes back', () => {
    for (const [pass, line] of [['findings', 'file'], ['repos', 'me/there']]) {
      const goes = (what) => failedRun(after(pass, usedLine(RUN, line), what, going));
      assert.deepStrictEqual(grantLines(goes(said())), [line], `${line}: a message about something else`);
      assert.deepStrictEqual(grantLines(goes(said({}, ['file']))), [], `${line}: his no to it`);
    }
  });

  test('case 39: the repos pass takes the prompt\'s own grants after the lines that stay: each repo it names, then its triage, checkpoint and ship', () => {
    const granting = (repos, given = {}) => said(given, [], repos);
    const held = text('me/old', 'ask new 3.1 create me/web 1 Move web#7 to me/web?');
    const both = after('repos', held, granting(['me/new'], { compact: 1, commit: 1 }));
    assert.ok(both.startsWith(`${text(held, 'me/new')}\n`), `the held lines, then the slug, got: ${both}`);
    assert.deepStrictEqual(sorted(both.slice(text(held, 'me/new').length)), ['checkpoint', shippingLine], 'a compact count and a commit');
    assert.deepStrictEqual(sorted(after('repos', 'me/old', granting([], { triage: 1, push: 1 }))), ['me/old', shippingLine, 'triage'], 'a triage order and a push');
  });

  test('a reader outage grants nothing in the repos pass: a compact mention it could not read writes no checkpoint line; a bare checkpoint line or an answered read still does', async () => {
    const down = async () => ({ why: 'timeout' });
    const answered = async () => saidOf({ compact: 1 });
    const reposAfter = async (held, prompt, read) => after('repos', held, await heard(prompt, read));
    assert.strictEqual(await reposAfter(null, 'is the context window ok?', down), null, 'an outage over no pass: no file');
    assert.strictEqual(await reposAfter('me/old', 'is the context window ok?', down), 'me/old', 'an outage over a held grant: it stays');
    assert.strictEqual(await reposAfter(null, 'checkpoint\nis the context window ok?', down), 'checkpoint', 'a bare checkpoint line beside a mention nobody read');
    assert.strictEqual(await reposAfter(null, 'is the context window ok?', answered), 'checkpoint', 'the reader\'s own compact count');
  });

  test('the reader\'s keys reach the pass whole: of three open lines, the ask it approves becomes a grant, the grant it refuses goes, and the ask it names in neither list stays', async () => {
    const [guard, docs] = ['ask new 3.1 create me/workkit 1 File the guard bug on me/workkit?', 'ask new 4.1 create me/omega 1 File the docs gap on me/omega?'];
    const held = text(guard, 'me/web', docs);
    const read = async (prompt, words, names, open) => mods('owner-reader').readerAnswer('{"asks":{"k1":"yes","k2":"no"},"no":[]}', words, names, open);
    const got = await heard('yes to the guard bug, never mind web', read, { open: mods('owner-pass').openLines(held) });
    assert.strictEqual(after('repos', held, got), text(docs, 'me/workkit'), 'the pass after the answer');
  });
});

describe('owner-pass: his "deploy" is the whole process', () => {
  const DEPLOY = '- **7.1 Deploy to production?**';
  /** The passes after his `message`, the agent having just asked `reply` over the ship pass `ship`; the model says `reader` where it is asked. */
  const settled = async (message, { reply = '', ship = '', reader = {} } = {}) => {
    const passes = passesOf({ ship });
    return (await answered(reply === '' ? passes : stopped(passes, reply), message, { agent: reply, reader })).passes;
  };

  test('case 1: his "deploy", or his yes to "Deploy to production?", holds every step before the deploy and one deploy; a commit or push he says beside it is held too, and that act uses its line up', async () => {
    assert.deepStrictEqual(sorted((await settled('deploy it')).ship), ['deploy', 'ship:no-deploy'], 'his own word');
    assert.deepStrictEqual(sorted((await settled('yes', { reply: DEPLOY })).ship), ['deploy', 'ship:no-deploy'], 'his yes');
    for (const act of ['commit', 'push']) {
      const { ship } = await settled(`${act} and deploy`);
      assert.deepStrictEqual(sorted(ship), [act, 'deploy', 'ship:no-deploy'].sort(), `${act} and deploy`);
      assert.deepStrictEqual(grantLines(takenBy(ship, act, { at: 'd1~c0ffee1' })).sort(), ['deploy', 'ship:no-deploy'], `a ${act} by hand uses its own line up`);
    }
  });

  test('case 2: in a repo whose ship has ended his "deploy" covers every step again, and one deploy; a held ship no repo used up stays beside it', async () => {
    const opened = (await settled('deploy', { ship: text('ship:no-deploy', 'shipped /a') })).ship;
    for (const stage of ['commit', 'push', 'merge', 'release', 'publish', 'deploy']) assert.notStrictEqual(openingOf(opened, stage), null, stage);
    assert.deepStrictEqual(sorted((await settled('deploy', { ship: 'ship' })).ship), ['deploy', 'ship'], 'over a ship no repo used up');
    const again = (await settled('deploy', { ship: text('ship', 'shipped /a') })).ship;
    assert.deepStrictEqual(sorted(again), ['deploy', 'ship:no-deploy'], 'over a ship that ended at /a');
    assert.strictEqual(openingOf(takenBy(again, 'deploy'), 'deploy'), null, 'one deploy used it up');
  });

  test('case 3: "deploy, but don\'t push", a commit or a ship said no to the same way: the deploy alone is held, whatever was, and no step of a ship opens in the repos pass', () => {
    for (const act of ['commit', 'push', 'ship']) {
      for (const held of [null, OPENED]) assert.strictEqual(after('ship', held, said({ deploy: 1 }, [act])), 'deploy', `a no to ${act} over ${JSON.stringify(held)}`);
      assert.strictEqual(after('repos', null, said({ deploy: 1 }, [act])), null, `a no to ${act}: the repos pass`);
    }
  });

  test('case 4: a yes to the deploy beside a no to the commit, by the word or by its letter, or the answer that only deploys picked over one that also commits, pushes or ships: the deploy alone is held', async () => {
    const both = text(question('5.1', 'Commit the 12 files?', 'a. Yes, commit them', 'b. No, wait'), DEPLOY);
    for (const message of ['5.1 no, 7.1 yes', '5.1 b, 7.1 yes']) assert.strictEqual((await settled(message, { reply: both })).ship, 'deploy', message);
    for (const other of ['Commit and deploy', 'Push and deploy', 'Ship and deploy']) {
      assert.strictEqual((await settled('4.1 b', { reply: question('4.1', 'What next?', `a. ${other}`, 'b. Deploy only') })).ship, 'deploy', `picked over ${other}`);
    }
  });

  test('"Deploy only" picked over "Ship it" leaves the ship out: the deploy alone is held', async () => {
    const reply = question('4.1', 'What next?', 'a. Ship it', 'b. Deploy only');
    assert.strictEqual((await settled('4.1 b', { reply })).ship, 'deploy');
  });

  test('"Commit and deploy" picked over "Ship it", or over the same answer with a push, is the whole process, since it does more than deploy', async () => {
    for (const other of ['Ship it', 'Commit, push and deploy']) {
      const reply = question('4.1', 'What next?', `a. ${other}`, 'b. Commit and deploy');
      assert.deepStrictEqual(sorted((await settled('4.1 b', { reply })).ship), ['commit', 'deploy', 'ship:no-deploy'], `picked over ${other}`);
    }
  });

  test('case 5: "Deploy it" picked over "Commit only" is the whole process, since that answer deploys nothing', async () => {
    const reply = question('4.1', 'What next?', 'a. Deploy it', 'b. Commit only');
    assert.deepStrictEqual(sorted((await settled('4.1 a', { reply })).ship), ['deploy', 'ship:no-deploy']);
  });

  test('case 6: his no after it, to the deploy as an act or to the grant he gave, leaves nothing open; after a ship and a deploy it leaves the ship without its deploy', async () => {
    for (const reader of [{ deploy: 'stay' }, { refuse: /already gave permission to deploy/ }]) {
      for (const [held, left] of [[OPENED, []], [text('ship', 'deploy'), ['ship:no-deploy']]]) {
        assert.deepStrictEqual(sorted((await settled("don't deploy", { ship: held, reader })).ship), left, `${Object.keys(reader)} over ${JSON.stringify(held)}`);
      }
    }
  });

  test('case 7: his "deploy" answers an ask to ship that waits, the deploy left out of it or not, and opens a ship\'s step in the repos pass', async () => {
    for (const reply of ['- **4.1 Ship it?**', '- **4.1 Ship it without the deploy?**']) {
      const { ship, repos } = await settled('deploy', { reply });
      assert.deepStrictEqual([sorted(ship), repos], [['deploy', 'ship:no-deploy'], shippingLine], reply);
    }
  });
});

describe('owner-pass: the repos pass keeps what the owner did not answer', () => {
  const FIRST = 'ask new 3.1 create me/there 1 File the first finding on me/there?';
  const SECOND = 'ask new 4.1 create me/there 1 File the second finding on me/there?';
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

  test('case 23: two asks on one repo, both approved: two slug lines', () => {
    assert.strictEqual(answered(text(FIRST, SECOND), { approved: [FIRST, SECOND] }), text('me/there', 'me/there'));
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

  test('case 22: an approved ask and another new issue ordered on the same repo in the same message: two slug lines, and each one more ordered there a line more', () => {
    assert.strictEqual(answered(FIRST, { approved: [FIRST], repos: ['me/there'] }), text('me/there', 'me/there'), 'one beside the yes');
    assert.strictEqual(answered(null, { repos: ['me/there', 'me/there', 'me/web'] }), text('me/there', 'me/there', 'me/web'), 'two ordered there and one elsewhere');
  });

  test('triage, checkpoint and ship beside a slug line and a message with no step word: the slug line alone', () => {
    assert.strictEqual(answered(text('triage', 'me/there', 'checkpoint', shippingLine)), 'me/there');
  });

  test('an ask recorded after the read, in neither list, stays beside the one the message approves', () => {
    const late = 'ask new 5.1 create me/web 1 File what the build said on me/web?';
    assert.strictEqual(answered(text(FIRST, late), { approved: [FIRST] }), text(late, 'me/there'));
  });

  test('an approved line the pass no longer holds adds nothing', () => {
    assert.strictEqual(answered(SECOND, { approved: [FIRST] }), SECOND);
  });

  test('no pass and a message that grants nothing: null, no file to write', () => {
    assert.strictEqual(answered(null), null);
  });
});

describe('owner-pass: what a pass holds open', () => {
  const COMMIT = 'ask new 5.1a commit - 1 Commit the 12 files? a. Yes, commit them';

  test('openLines reads an ask with its number, its act and its words', () => {
    const [open, ...rest] = mods('owner-pass').openLines('ask old 3.1 create Me/Web 2 File both on Me/Web?');
    assert.deepStrictEqual(rest, [], 'one line');
    const wanted = {
      line: 'ask old 3.1 create Me/Web 2 File both on Me/Web?', act: 'create', target: 'Me/Web', at: '3.1', when: 'old', count: 2, words: 'File both on Me/Web?', isGrant: false,
    };
    for (const [key, value] of Object.entries(wanted)) assert.strictEqual(open[key], value, key);
  });

  test('an unused creation, deploy, go or pass grant is open, since only his answer takes it back, and so is a ship that ended in no repo; another word\'s grant, the record of a used one and a mark that ends at his next message are not', () => {
    const grants = (held) => mods('owner-pass').openLines(held).map(({ line, act, isGrant }) => [line, act, isGrant]);
    assert.deepStrictEqual(grants(text('me/there', 'triage', 'checkpoint')), [['me/there', 'create', true]], 'the repos pass');
    assert.deepStrictEqual(grants(text('commit', 'push', 'ship', 'shipped /a', 'deploy', usedLine('11-a', 'commit', 'd1~c0ffee1'), usedLine(RUN, 'deploy'), keptLine(RUN, 'ship'))), [['deploy', 'deploy', true]], 'the ship pass');
    assert.deepStrictEqual(grants(text('commit', 'ship')), [['ship', 'ship', true]], 'a ship nothing used');
    assert.deepStrictEqual(grants('ship:no-deploy'), [], 'a ship whose deploy is out already');
    assert.deepStrictEqual(grants('file'), [], 'the findings pass');
    assert.deepStrictEqual(grants(text('go b1', 'pass me/app#33', 'repo me/list', 'site -')), [['go b1', 'go', true], ['pass me/app#33', 'pass', true]], 'the marks pass');
    assert.deepStrictEqual(grants(null), [], 'no file');
  });

  test('case 58: a run that takes a word clears that act\'s open asks and no other\'s, under a wider word too', () => {
    const push = 'ask new 6.1 push - 1 Push main?';
    const at = { at: 'd1~c0ffee1' };
    assert.deepStrictEqual(grantLines(takenBy(text(COMMIT, push, 'commit', 'commit'), 'commit', at)), [push, 'commit'], 'a commit used');
    assert.deepStrictEqual(grantLines(takenBy(text('ship', COMMIT, push), 'commit', at)), ['ship', push], 'a commit made under a ship');
  });

  test('a filing used up clears no other filing\'s ask, since each is for its own issue', () => {
    const asked = 'ask new 6.1 file - 1 File the docs gap?';
    assert.deepStrictEqual(grantLines(takenBy(text('file', asked), 'file')), [asked]);
  });

  test('his own order for a word leaves the pass\'s other asks, and a no to a word drops the asks of that word alone', () => {
    const push = 'ask new 6.1 push - 1 Push main?';
    assert.strictEqual(after('ship', text(COMMIT, push), said({}, ['push'])), COMMIT, 'a no to push');
    assert.deepStrictEqual(after('ship', push, said({ commit: 1 })).split('\n').sort(), [push, 'commit'].sort(), 'an order to commit');
  });
});

describe('owner-pass: the ship pass\'s grant', () => {
  test('an act in no run opens on ship where ship covers it in that repo, the deploy included, else on agent:ok where that repo\'s agent:ok line covers it, every act but the deploy, else on its own word where it is held, else on nothing', () => {
    const table = [
      ['ship', 'commit', '/a', 'ship'],
      ['ship', 'push', '/a', 'ship'],
      ['ship', 'merge', '/a', 'ship'],
      ['ship', 'release', '/a', 'ship'],
      ['ship', 'publish', '/a', 'ship'],
      ['ship', 'deploy', '/a', 'ship'],
      [text('ship', 'shipped /a'), 'commit', '/a', null],
      [text('ship', 'shipped /a'), 'push', '/a', null],
      [text('ship', 'shipped /a'), 'deploy', '/a', null],
      [text('ship', 'shipped /a'), 'commit', '/b', 'ship'],
      [text('ship', 'shipped /a'), 'publish', '/b', 'ship'],
      [text('ship', 'shipped /a'), 'deploy', '/b', 'ship'],
      ['commit', 'commit', '/a', 'commit'],
      ['commit', 'push', '/a', null],
      [text('ship', 'commit'), 'commit', '/a', 'ship'],
      [text('ship', 'shipped /a', 'commit'), 'commit', '/a', 'commit'],
      ['deploy', 'deploy', '/a', 'deploy'],
      [text('ship', 'deploy'), 'deploy', '/a', 'ship'],
      [text('ship', 'shipped /a', 'deploy'), 'deploy', '/a', 'deploy'],
      ['deploy', 'push', '/a', null],
      ['deploy', 'merge', '/a', null],
      ['agent:ok /a', 'commit', '/a', 'agent:ok'],
      ['agent:ok /a', 'push', '/a', 'agent:ok'],
      ['agent:ok /a', 'merge', '/a', 'agent:ok'],
      ['agent:ok /a', 'release', '/a', 'agent:ok'],
      ['agent:ok /a', 'publish', '/a', 'agent:ok'],
      ['agent:ok /a', 'deploy', '/a', null],
      ['agent:ok /a', 'commit', '/b', null],
      ['agent:ok /w/my repo', 'commit', '/w/my', null],
      [text('agent:ok /a', 'deploy'), 'deploy', '/a', 'deploy'],
      [text('ship', 'shipped /a', 'agent:ok /a'), 'commit', '/a', 'agent:ok'],
      [text('ship', 'shipped /a', 'agent:ok /a'), 'deploy', '/a', null],
      ['agent:ok /a', 'commit', null, 'agent:ok'],
      ['agent:ok /a', 'deploy', null, null],
      ['ask new 7.1 deploy - 1 Deploy to production?', 'deploy', '/a', null],
      ['', 'commit', '/a', null],
    ];
    for (const [held, act, root, wanted] of table) {
      assert.strictEqual(wordOf(held, act, root), wanted, `a ${act} at ${root} over ${JSON.stringify(held)}`);
    }
  });

  test('case 35: endShip adds shipped <root> once under ship, and drops that root\'s agent:ok line; openShip adds that root\'s agent:ok line, never ship, and leaves a shipped line', () => {
    const op = mods('owner-pass');
    assert.strictEqual(op.endShip('ship', '/a'), text('ship', 'shipped /a'), 'the ship at /a ended');
    assert.strictEqual(op.endShip(op.endShip('ship', '/a'), '/a'), text('ship', 'shipped /a'), 'ended twice at /a');
    assert.strictEqual(op.endShip('commit', '/a'), 'commit', 'no ship held: unchanged');
    assert.strictEqual(op.endShip(text('agent:ok /a', 'agent:ok /b'), '/a'), 'agent:ok /b', 'the agent:ok ship at /a ended, /b\'s goes on');
    assert.strictEqual(op.endShip(text('ship', 'agent:ok /a'), '/a'), text('ship', 'shipped /a'), 'both ended at /a');
    assert.strictEqual(op.openShip(text('ship', 'shipped /a'), '/a'), text('ship', 'shipped /a', 'agent:ok /a'), 'opened at /a after the owner\'s ship there ended');
    assert.strictEqual(op.openShip('', '/a'), 'agent:ok /a', 'opened over an empty pass');
    assert.strictEqual(op.openShip('agent:ok /a', '/a'), 'agent:ok /a', 'opened twice at /a');
  });

});

describe('owner-pass: one lifetime for every word', () => {
  // What one push moves, in the repo whose digest is d1 and in the one whose digest is d2.
  const [MAIN, DEV] = ['d16e57~refs/heads/main:a11ce00', 'd16e57~refs/heads/dev:b0b0000'];

  test('the run that takes a word is its record, the line it took whole, and one line of the word goes', () => {
    const table = [
      [text('commit', 'commit', 'push'), 'commit', { at: 'd1~c0ffee1' }, [usedLine(RUN, 'commit', 'd1~c0ffee1'), 'commit', 'push']],
      [text('push', 'deploy'), 'deploy', {}, [usedLine(RUN, 'deploy'), 'push']],
      [text('file', 'file'), 'file', {}, [usedLine(RUN, 'file'), 'file']],
      [text('Me/There', 'triage', 'me/there'), 'create', { target: 'me/there' }, [usedLine(RUN, 'Me/There'), 'triage', 'me/there']],
      [text('go me/app#3', 'go me/app#4', 'pass me/app#3'), 'go', { target: 'me/app#3' }, [usedLine(RUN, 'go me/app#3'), 'go me/app#4', 'pass me/app#3']],
      [text('pass me/app#3', 'go me/app#3'), 'pass', { target: 'me/app#3' }, [usedLine(RUN, 'pass me/app#3'), 'go me/app#3']],
    ];
    for (const [held, act, over, wanted] of table) assert.deepStrictEqual(sorted(takenBy(held, act, over)), wanted.toSorted(), `a ${act} over ${JSON.stringify(held)}`);
  });

  test('an ask, or a grant on another target, opens no act that names one', () => {
    for (const [held, act, target] of [
      ['ask new 3.1 create me/there 1 File it on me/there?', 'create', 'me/there'], ['me/web', 'create', 'me/there'], ['go me/app#4', 'go', 'me/app#3'],
    ]) assert.strictEqual(openingOf(held, act, { target }), null, `a ${act} on ${target} over ${held}`);
  });

  test('a run\'s record opens everything the run starts, a run inside it too, and nothing of another run, whatever is held beside it', () => {
    for (const record of [usedLine(RUN, 'push', `d1~${MAIN}`), usedLine(RUN, 'commit', 'd1~c0ffee1'), usedLine(RUN, 'deploy'), keptLine(RUN, 'deploy'), keptLine(RUN, 'ship')]) {
      for (const act of ['commit', 'push']) {
        assert.deepStrictEqual(openingOf(text(record, act), act, { runs: [RUN, OTHER] }), BY_RUN, `a ${act} inside ${record}`);
        assert.strictEqual(openingOf(record, act, { runs: [OTHER] }), null, `a ${act} outside ${record}`);
      }
    }
  });

  test('a deploy inside a run opens on the record of a deploy or a ship alone: a commit, a push, a ship with no deploy and an agent:ok keep it out', () => {
    for (const record of [usedLine(RUN, 'deploy'), keptLine(RUN, 'deploy'), keptLine(RUN, 'ship')]) assert.deepStrictEqual(openingOf(record, 'deploy', { runs: [RUN] }), BY_RUN, record);
    for (const record of [usedLine(RUN, 'commit', 'd1~c0ffee1'), usedLine(RUN, 'push', `d1~${MAIN}`), keptLine(RUN, 'ship:no-deploy'), keptLine(RUN, 'agent:ok /a')]) {
      assert.strictEqual(openingOf(record, 'deploy', { runs: [RUN] }), null, record);
    }
    assert.strictEqual(wordOf(text('push', 'deploy'), 'deploy'), 'deploy', 'a deploy he ordered beside the push');
  });

  test('the same push again, nothing it would move moved, is a retry, its word held or not; one of another repo, one with a ref more, and one with no log to tell by are none', () => {
    const held = text(usedLine('11-a', 'push', `d1~${MAIN}`), usedLine('12-b', 'push', `d2~${DEV}`));
    const tryAt = (at, pass = held) => openingOf(pass, 'push', { at });
    assert.deepStrictEqual(tryAt(`d1~${MAIN}`), RETRY, 'its own push again');
    assert.deepStrictEqual(tryAt(`d1~${MAIN}`, text(held, 'push')), RETRY, 'with a push held beside it');
    assert.deepStrictEqual(tryAt(`d2~${DEV}`), RETRY, 'the other repo\'s own push again');
    assert.strictEqual(tryAt(`d1~${DEV}`), null, 'the push the other repo made');
    assert.strictEqual(tryAt(`d1~${MAIN}~refs/heads/live:0000000`), null, 'a ref more');
    assert.strictEqual(openingOf(usedLine('11-a', 'commit', 'd1'), 'commit', { at: 'd1' }), null, 'a commit where HEAD keeps no log');
    assert.strictEqual(openingOf(held, 'commit', { at: `d1~${MAIN}` }), null, 'another act');
  });

  test('a retry is a run of its own: what it starts goes on its record, and a grant held beside it stays held', () => {
    const at = `d1~${MAIN}`;
    const again = takenBy(text(usedLine('11-a', 'push', at), 'push'), 'push', { at });
    assert.deepStrictEqual(openingOf(again, 'push', { runs: [RUN] }), BY_RUN, 'a push inside the retry');
    assert.deepStrictEqual(grantLines(again), ['push'], 'the held push');
  });

  test('once a repo\'s next commit is taken, the one before it there is no retry any more, while another repo\'s last one still is', () => {
    const held = text(usedLine('11-a', 'commit', 'd1~c0ffee0'), usedLine('12-b', 'commit', 'd2~c0ffee1'), 'commit');
    const next = takenBy(held, 'commit', { at: 'd1~c0ffee2' });
    const opens = ['d1~c0ffee0', 'd1~c0ffee2', 'd2~c0ffee1'].map((at) => openingOf(next, 'commit', { at }));
    assert.deepStrictEqual(opens, [null, RETRY, RETRY]);
  });

  test('two pushes at once in one repo: each run took its own, and what either still starts goes through', () => {
    const first = takenBy(text('push', 'push'), 'push', { at: `d1~${MAIN}` });
    const both = takenBy(first, 'push', { run: OTHER, at: `d1~${DEV}` });
    assert.deepStrictEqual(grantLines(both), [], 'both used');
    for (const run of [RUN, OTHER]) assert.deepStrictEqual(openingOf(both, 'push', { runs: [run] }), BY_RUN, `a push inside ${run}`);
  });

  test('a wider word alone stays held, the ask for the act gone; its run is marked kept, so a failure gives nothing back and the word covers the rerun', () => {
    const taken = takenBy(text('ship', 'ask new 7.1 deploy - 1 Deploy to production?'), 'deploy');
    assert.deepStrictEqual([grantLines(taken), recordsIn(taken).map(({ kind, run }) => [kind, run])], [['ship'], [['kept', RUN]]]);
    assert.deepStrictEqual(openingOf(taken, 'deploy', { runs: [RUN] }), BY_RUN, 'the run\'s later event');
    assert.deepStrictEqual(grantLines(failedRun(taken)), ['ship'], 'a failed event gives no deploy back');
    assert.strictEqual(wordOf(failedRun(taken), 'deploy'), 'ship', 'the rerun, a new run, under the same ship');
  });

  test('under a wider word a held line of the act\'s own is what its run takes: one that failed goes again once the ship in that repo ended, with no new word', () => {
    const { endShip } = mods('owner-pass');
    for (const [act, at] of [['deploy', null], ['commit', 'd1~c0ffee1'], ['push', `d1~${MAIN}`]]) {
      const taken = takenBy(text('ship', act), act, { at });
      assert.deepStrictEqual(grantLines(taken), ['ship'], `${act}: its own line used, ship still held`);
      assert.strictEqual(openingOf(endShip(taken, '/a'), act), null, `a second ${act} there, its ship ended`);
      assert.deepStrictEqual(openingOf(endShip(failedRun(taken), '/a'), act), { by: 'word', word: act }, `the ${act} again after a failure`);
      if (at !== null) assert.deepStrictEqual(openingOf(endShip(taken, '/a'), act, { at }), RETRY, `the same ${act} again, not landed`);
    }
  });

  test('case 19: npm\'s own dry run takes nothing: its events go on, and the deploy, or the ship that covers it, stays held', () => {
    for (const word of ['deploy', 'ship']) {
      const dry = takenBy(word, 'deploy', { dry: true });
      assert.deepStrictEqual([grantLines(dry), openingOf(dry, 'deploy', { runs: [RUN] })], [[word], BY_RUN], word);
      assert.deepStrictEqual(grantLines(failedRun(dry)), [word], `${word}: an event that then fails gives no second one`);
    }
  });

  test('case 16: a run that failed holds its word again, a deploy once at most and a filing beside any other, and takes nothing more; another run\'s record stays', () => {
    assert.deepStrictEqual(sorted(failedRun(text('push', usedLine(RUN, 'deploy')))), ['deploy', keptLine(RUN, 'deploy'), 'push'], 'the run that took the deploy');
    assert.deepStrictEqual(grantLines(failedRun(text(usedLine(RUN, 'deploy'), 'deploy'))), ['deploy'], 'a deploy held again since');
    assert.deepStrictEqual(grantLines(failedRun(text(usedLine(RUN, 'file'), 'file'))), ['file', 'file'], 'a filing ordered since');
    const both = failedRun(text(usedLine(OTHER, 'deploy'), usedLine(RUN, 'file')));
    assert.deepStrictEqual([grantLines(both), sorted(both).includes(usedLine(OTHER, 'deploy'))], [['file'], true], 'beside another run');
  });
});

describe('owner-pass: what opens a refused act', () => {
  test('case 42: opensLine names the act\'s word, ship beside it for a commit, a push and a deploy, and his yes to a question that asks for it', () => {
    for (const act of ['commit', 'push', 'deploy', 'file', 'ship']) assert.strictEqual(mods('owner-pass').opensLine(act), OPENS(act), act);
  });

  test('a new issue or pull request on another repo opens on the repo\'s name in the same sentence, and on the home repo on his yes alone', () => {
    const { opensLine } = mods('owner-pass');
    assert.strictEqual(
      opensLine('create', { repo: 'me/there' }),
      'The name "me/there" in the owner\'s own message opens it, and the name alone on its line always does (for a repo not on this machine\'s list, once you have asked him for it). So does his yes, in any words, to a question of yours that asks for it ("File it on me/there?"), which the kit records from your reply.',
      'another repo',
    );
    assert.strictEqual(
      opensLine('create', { repo: 'me/home', home: true }),
      'Only his yes, in any words, to a question of yours that asks for it ("File it on me/home?"), which the kit records from your reply, opens it.',
      'the home repo',
    );
  });
});

describe('owner-pass: commandActs and orderCovers, the acts a command makes and whether a held order covers them', () => {
  const acts = (...words) => mods('owner-pass').commandActs(words);
  const covers = (held, ...words) => mods('owner-pass').orderCovers(held, words);

  test('case 49: commandActs is git\'s commit or push past its global options, or the stage a workkit ship call runs to (bare through deploy, the last stage); any other command none', () => {
    assert.deepStrictEqual(acts('git', 'commit', '-m', 'x'), ['commit'], 'git commit');
    assert.deepStrictEqual(acts('git', '-C', '/a', 'push'), ['push'], 'git -C <dir> push');
    assert.deepStrictEqual(acts('env', 'A=1', 'git', 'commit'), ['commit'], 'a commit behind env');
    assert.deepStrictEqual(acts('workkit', 'ship', 'push'), ['push'], 'workkit ship push');
    assert.deepStrictEqual(acts('workkit', 'ship', 'deploy'), ['deploy'], 'workkit ship deploy');
    assert.deepStrictEqual(acts('workkit', 'ship', 'publish'), ['publish'], 'workkit ship publish');
    assert.deepStrictEqual(acts('workkit', 'ship'), ['deploy'], 'bare workkit ship');
    assert.deepStrictEqual(acts('workkit', 'ship', '--version', '1.0.0'), ['deploy'], 'a flag first');
    for (const words of [['git', 'add', '.'], ['git', 'status'], ['gh', 'pr', 'merge', '5'], ['gh', 'issue', 'create'], ['workkit', 'ship', 'items'], ['workkit', 'batch', 'go', '2'], ['npm', 'run', 'deploy'], []]) {
      assert.deepStrictEqual(acts(...words), [], words.join(' '));
    }
  });

  test('a shell\'s -c script is read as writesOf reads it (commandsRun): each act it runs, and a held order covers it only where it covers every write', () => {
    const script = ['bash', '-c', 'git commit -m x; git push'];
    assert.deepStrictEqual(acts(...script), ['commit', 'push'], 'the commit and the push');
    assert.strictEqual(covers('commit', ...script), false, 'commit held: the push is no act it covers');
    assert.strictEqual(covers(text('commit', 'push'), ...script), true, 'commit and push held');
    assert.strictEqual(covers('push', 'sh', '-c', 'git add . && git push'), false, 'push held: the add is a write no order covers');
    assert.strictEqual(covers('push', 'sh', '-c', 'git push'), true, 'push held: the script\'s one push');
  });

  test('case 49: a held order covers only its own act: commit a commit, push a push, ship every stage, the deploy included, deploy the deploy stage alone; an agent:ok line every stage but the deploy', () => {
    const table = [
      ['commit', ['git', 'commit', '-m', 'x'], true],
      ['commit', ['workkit', 'ship', 'commit'], true],
      ['commit', ['git', 'push'], false],
      ['commit', ['workkit', 'ship', 'push'], false],
      ['push', ['git', 'push'], true],
      ['push', ['workkit', 'ship', 'push'], true],
      ['push', ['git', 'commit', '-m', 'x'], false],
      ['ship', ['git', 'commit', '-m', 'x'], true],
      ['ship', ['git', 'push'], true],
      ['ship', ['workkit', 'ship'], true],
      ['ship', ['workkit', 'ship', 'deploy'], true],
      ['deploy', ['workkit', 'ship', 'deploy'], true],
      ['deploy', ['git', 'push'], false],
      ['deploy', ['workkit', 'ship', 'publish'], false],
      ['agent:ok /a', ['git', 'commit', '-m', 'x'], true],
      ['agent:ok /a', ['workkit', 'ship', 'publish'], true],
      ['agent:ok /a', ['workkit', 'ship', 'deploy'], false],
      ['agent:ok /a', ['workkit', 'ship'], false],
    ];
    for (const [held, words, want] of table) assert.strictEqual(covers(held, ...words), want, `${held}: ${words.join(' ')}`);
  });

  test('case 49: a write that is no act of the ship (git add, gh pr merge, gh api) is covered by no order, whatever the pass holds', () => {
    for (const words of [['git', 'add', '.'], ['gh', 'pr', 'merge', '5'], ['gh', 'api', '-X', 'POST', 'repos/a/b/issues']]) {
      assert.strictEqual(covers(text('ship', 'commit', 'push', 'deploy'), ...words), false, words.join(' '));
    }
  });

  test('case 49: a record, an ask, an empty pass or none covers nothing; ship still covers after a repo\'s ship ended, the guard at the act judging the repo', () => {
    for (const held of [usedLine('11-a', 'push', 'd1~d16e57~refs/heads/main:abc123'), usedLine(RUN, 'deploy'), keptLine(RUN, 'ship'), 'ask new 5.1 push - 1 Push it?', '', null]) {
      assert.strictEqual(covers(held, 'git', 'push'), false, String(held));
    }
    assert.strictEqual(covers(text('ship', 'shipped /a'), 'git', 'push'), true, 'ship with a shipped line');
  });
});

describe('owner-pass: editPass, the one writer of a session\'s pass', () => {
  // The ship pass of passFacts' session `sess-1`, named `sess_1` under its machine folder.
  const SHIP = `${PASS_HOME}/markers/claude-ship-pass/sess_1`;
  const edit = (pass, facts, fn) => mods('owner-pass').editPass(pass, facts, fn);

  test('case 10: the edit goes to the facts\' editMarker once, with the session\'s ship pass path and the edit itself; an editMarker resolving true is { wrote: true, failed: null }', async () => {
    const spent = passFacts({ text: 'commit' });
    const fn = () => '';
    assert.deepStrictEqual(await edit('ship', spent.facts, fn), { wrote: true, failed: null }, 'an edit that lands');
    assert.deepStrictEqual(spent.edits.map((call) => [call.path, call.edit === fn]), [[SHIP, true]], 'one call, the ship pass and the edit given');
  });

  test('an editMarker resolving false, or no session id, is { wrote: false, failed: null }; no session id calls no editMarker', async () => {
    const same = passFacts({ text: 'commit' });
    assert.deepStrictEqual(await edit('ship', same.facts, (held) => held), { wrote: false, failed: null }, 'an edit that changes nothing');

    const none = passFacts({ text: 'commit', sessionId: null });
    assert.deepStrictEqual(await edit('ship', none.facts, () => ''), { wrote: false, failed: null }, 'no session id');
    assert.deepStrictEqual(none.edits, [], 'editMarker never called');
  });

  // The findings pass of the same session, and an edit that spends one line of it.
  const FINDINGS = `${PASS_HOME}/markers/claude-findings-pass/sess_1`;
  const spendOne = (held) => held.split('\n').slice(1).join('\n');

  test('case 3.4: the findings pass: an edit emptying a pass that held text is handed on as one answering null, any other answer as it is; { wrote: true, failed: null } when it lands', async () => {
    const spent = passFacts({ text: 'file' });
    assert.deepStrictEqual(await edit('findings', spent.facts, spendOne), { wrote: true, failed: null }, 'the spend that empties the pass');
    assert.deepStrictEqual(spent.edits.map((call) => call.path), [FINDINGS], 'one call, the findings pass');
    const handed = spent.edits[0].edit;
    assert.strictEqual(handed('file'), null, 'emptied: no file');
    assert.strictEqual(handed('file\nfile'), 'file', 'a line left');
    assert.strictEqual(handed(''), '', 'an empty pass left empty: unchanged, never removed');
  });

  test('case 3.4: a spend over an empty findings pass changes nothing: { wrote: false, failed: null }', async () => {
    const empty = passFacts({ text: '' });
    assert.deepStrictEqual(await edit('findings', empty.facts, spendOne), { wrote: false, failed: null }, 'no grant to spend');
  });

  test('case 11: an editMarker that rejects resolves wrote false and a failed reason naming the pass\'s path', async () => {
    const failed = passFacts({ text: 'commit', writeFails: true });
    const got = await edit('ship', failed.facts, () => '');
    assert.strictEqual(got?.wrote, false, `wrote is false, got: ${JSON.stringify(got)}`);
    assert.strictEqual(typeof got?.failed, 'string', `a failed reason, got: ${JSON.stringify(got)}`);
    assert.ok(got.failed.includes(SHIP), `the failed reason holds ${SHIP}, got: ${JSON.stringify(got)}`);
  });
});

describe('owner-pass: promptEdits, an owner prompt\'s edits', () => {
  test('a no to every pass\'s words over passes that held lines: the findings pass answers null, no file; the ship pass \'\'; the repos pass and the marks pass keep their unused grants', () => {
    const edits = mods('owner-pass').promptEdits('sess-1', PASS_HOME, said({}, ['file', 'ship', 'commit', 'push']));
    const held = {
      'claude-findings-pass': 'file', 'claude-ship-pass': 'commit', 'claude-repos-pass': 'o/n', 'claude-marks-pass': 'go b1',
    };
    const answers = Object.fromEntries(edits.map(({ path: at, edit }) => {
      const kind = at.split('/').at(-2);
      return [kind, edit(held[kind])];
    }));
    assert.deepStrictEqual(answers, {
      'claude-findings-pass': null, 'claude-ship-pass': '', 'claude-repos-pass': 'o/n', 'claude-marks-pass': 'go b1',
    }, 'each pass\'s answer');
  });

  test('case 23: each pass\'s edit keeps the record of a run `alive` says still goes, and drops every other; with no `alive` every run reads as gone', () => {
    const editOf = (pass, alive) => mods('owner-pass').promptEdits('sess-1', PASS_HOME, said(), alive)
      .find(({ path: at }) => at.split('/').at(-2) === `claude-${pass}-pass`).edit;
    const goes = (run) => run === '11-a' || run === '12-b';
    for (const [pass, grant, line] of [['ship', 'push', 'deploy'], ['ship', 'push', 'commit'], ['findings', 'file', 'file'], ['repos', 'me/web', 'me/there'], ['marks', 'go b1', 'go b2']]) {
      const going = [usedLine('11-a', line), keptLine('12-b', line)];
      const records = text(...going, usedLine('13-c', line), grant);
      assert.strictEqual(editOf(pass, goes)(records), text(...going, grant), `${pass}, ${line}: two runs still going`);
      assert.strictEqual(editOf(pass, undefined)(records), grant, `${pass}, ${line}: no alive handed`);
    }
  });

  test('a go and a pass outlive his next message; each other mark ends at it, whatever it says', () => {
    const marks = mods('owner-pass').promptEdits('sess-1', PASS_HOME, said()).find(({ path: at }) => at.split('/').at(-2) === 'claude-marks-pass');
    const held = 'repo me/list\nenable acme/repo\ngo b1\nreply acme/app#12\ncap batch.maxSize\npass me/app#33\nsite -';
    assert.strictEqual(marks?.edit(held), 'go b1\npass me/app#33', 'the marks left');
    assert.strictEqual(marks?.edit('site -') || null, null, 'none left');
  });

  // A grant note's read: one commit granted, its outcome grant.
  const grantEdits = () => mods('owner-pass').promptEdits('sess-1', PASS_HOME, { ...said({ commit: 1 }), outcome: 'grant' });

  test('a grant note\'s read gives the ship pass\'s edit alone: no findings or repos pass', () => {
    assert.deepStrictEqual(grantEdits().map(({ path: at }) => at.split('/').at(-2)), ['claude-ship-pass']);
  });

  test('a grant for commit leaves one commit line over a ship pass holding one, and adds one beside a pass holding none', () => {
    const [{ edit }] = grantEdits();
    const table = [['commit', 'commit'], ['', 'commit'], ['push', 'push\ncommit']];
    for (const [held, wanted] of table) assert.strictEqual(edit(held), wanted, `over ${JSON.stringify(held)}`);
  });
});

describe('owner-pass: takeFor, every grant one call needs or none', () => {
  // What one call takes for each act, as its guard hands it: the guard its refusal names, the call, the pass and the line.
  const TAKES = {
    file: { guard: 'findings-guard', call: 'gh issue create', pass: 'findings', line: 'file' },
    create: { guard: 'reach-guard', call: 'gh issue create on o/n', pass: 'repos', line: 'o/n', target: 'o/n' },
    commit: { guard: 'ship-guard', call: 'commit', pass: 'ship', line: 'commit', at: 'd1~c0ffee1' },
    push: { guard: 'ship-guard', call: 'push', pass: 'ship', line: 'push', at: 'd1~d16e57~refs/heads/main:a11ce00' },
  };
  const takeOf = (act, over = {}) => {
    const { call, target, at = null } = TAKES[act];
    return {
      act, call, target, at, root: '/a', run: RUN, runs: [RUN], ...over,
    };
  };

  /**
   * The answer to the takes over the real chain, the passes of `acts` holding `held` (each its own line unless given) and,
   * for the act `lost`, its pass's locked edit made as `edited`; and what each pass still grants after it. `home` is the
   * machine's home repo.
   */
  const taking = async (acts, { held = {}, lost = null, edited = null, over = {}, home = null } = {}) => {
    const { facts, root, file } = chainFacts('ship', null);
    const fileOf = (act) => file.replace('claude-ship-pass', `claude-${TAKES[act].pass}-pass`);
    for (const act of acts) {
      fs.mkdirSync(path.dirname(fileOf(act)), { recursive: true });
      fs.writeFileSync(fileOf(act), held[act] ?? TAKES[act].line);
    }
    if (home !== null) fs.writeFileSync(path.join(root, '.workkit', 'settings.json'), JSON.stringify({ site: { repo: home } }));
    const editMarker = (at, edit) => (lost !== null && samePath(at, fileOf(lost), process.platform) ? edited : facts.editMarker)(at, edit);
    const answer = await mods('owner-pass').takeFor({ ...facts, editMarker }, acts.map((act) => takeOf(act, over)));
    return { answer, grants: acts.map((act) => grantLines(fs.readFileSync(fileOf(act), 'utf8'))) };
  };
  // The locked edit as a call finds it whose grant another call used since the read.
  const usedFirst = async (at, edit) => (await edit('')) !== '';

  test('a call takes the grant of each act it needs, and says it took', async () => {
    const { answer, grants } = await taking(['file', 'create'], { held: { file: 'file\nfile' } });
    assert.deepStrictEqual([answer, grants], [{ took: true }, [['file'], []]]);
  });

  test('case 67: a grant another call used first is one refusal, in one wording for every guard, then what opens the act', async () => {
    for (const [act, { guard, call, line, target }] of Object.entries(TAKES)) {
      const { answer } = await taking([act], { lost: act, edited: usedFirst });
      assert.strictEqual(answer?.deny, `${USED_FIRST(guard, call, line)}\n${OPENS(act, { repo: target })}`, act);
    }
    const { answer } = await taking(['create'], { lost: 'create', edited: usedFirst, home: 'o/n' });
    assert.strictEqual(answer?.deny?.split('\n').at(-1), OPENS('create', { repo: 'o/n', home: true }), 'on the home repo his yes alone opens it');
  });

  test('a grant that cannot be written down is the one refusal of it, naming the call', async () => {
    for (const [act, { guard, call }] of Object.entries(TAKES)) {
      const { answer, grants } = await taking([act], { lost: act, edited: cannotWrite });
      assert.ok(isUnrecorded(answer?.deny, guard, call), `${act}: got ${answer?.deny}`);
      assert.deepStrictEqual(grants, [[TAKES[act].line]], `${act}: still held`);
    }
  });

  test('case 67: a call that needs two grants and cannot take one of them, gone or not written down, whichever it is, holds the other again', async () => {
    for (const lost of ['file', 'create']) {
      for (const edited of [usedFirst, cannotWrite]) {
        const { answer, grants } = await taking(['file', 'create'], { lost, edited });
        assert.ok(answer?.deny?.startsWith(`${TAKES[lost].guard}: BLOCKED`), `${lost}: refused, got: ${JSON.stringify(answer)}`);
        assert.deepStrictEqual(grants, [['file'], ['o/n']], `${lost}, ${edited.name}: both held`);
      }
    }
  });

  test('a call a wider word covers goes on where its own grant is gone, and where the pass cannot be written, one line then saying the grant is still held', async () => {
    const wider = [
      ['commit', { held: { commit: 'ship\ncommit' } }, async (at, edit) => (await edit('ship')) !== 'ship'],
      ['create', { over: { isOpen: true } }, usedFirst],
    ];
    for (const [act, given, gone] of wider) {
      const { guard, call } = TAKES[act];
      assert.strictEqual((await taking([act], { ...given, lost: act, edited: gone })).answer?.deny, undefined, `${act}: its own grant gone`);
      const { answer } = await taking([act], { ...given, lost: act, edited: cannotWrite });
      const [head, tail] = [`${guard}: a word of his covers this ${call}, but `, ', so the grant it would use up is still held.'];
      assert.deepStrictEqual(Object.keys(answer ?? {}), ['context'], `${act}: a notice, never a refusal, got: ${JSON.stringify(answer)}`);
      assert.ok(answer.context.startsWith(head) && answer.context.endsWith(tail) && NOT_WRITTEN.test(answer.context), `${act}: got ${answer.context}`);
    }
  });
});

describe('owner-pass: endRun, a failed run\'s grants held again', () => {
  /** What endRun says it could not give back, '' for nothing. */
  const endOf = async (facts, run = RUN) => [(await mods('owner-pass').endRun(facts, run)) ?? []].flat().join('\n');

  test('each pass holds again what the run took from it, two repos of one call both, and what another run took stays taken', async () => {
    const TOOK = [['ship', ['deploy']], ['findings', ['file']], ['repos', ['o/n', 'me/web']], ['marks', ['pass me/app#33']]];
    for (const [pass, lines] of TOOK) {
      const { facts, file } = chainFacts(pass, text(...lines.map((line) => usedLine(RUN, line)), usedLine(OTHER, lines[0])));
      assert.strictEqual(await endOf(facts), '', `${pass}: nothing lost`);
      assert.deepStrictEqual(grantLines(fs.readFileSync(file, 'utf8')).sort(), lines.toSorted(), `${pass}: held again`);
    }
  });

  test('a pass that cannot be written is one line naming the grant that is lost, and why', async () => {
    const { facts, file } = chainFacts('repos', usedLine(RUN, 'o/n'));
    const lost = await endOf({ ...facts, editMarker: (at, ...rest) => (samePath(at, file, process.platform) ? cannotWrite : facts.editMarker)(at, ...rest) });
    assert.match(lost, /^\S+: the grant this call used \(o\/n\) is lost, since .+\.$/, 'the one line');
    assert.match(lost, NOT_WRITTEN, `why, got: ${lost}`);
  });
});
