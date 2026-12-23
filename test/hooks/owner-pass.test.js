// Tests for hooks/mods/owner-pass.js: passText(pass, held, said, alive), the text a session's pass file takes after an
// owner prompt, `said` what wordsIn read in it, `alive(run)` whether a deploy run still goes; the ship pass's reader and
// edits (shipCovers, coveringWord, hasUsed, isRecord, spend, spendAt, isRetry, endShip, openShip), a deploy run's lines
// (deployCovers, deployStart, deployKept), opensLine, commandAct and orderCovers; the give-back of a one-time grant, giveBack; what a pass
// holds open (openLines), an act done clearing its asks (spend, doneAsks), spendRepo, the stamp, nextStamp, and the
// writes: editPass (the one writer), promptEdits (an owner prompt's) and giveBackPass (a failed call's grants held again).
// What a reply's asks write: ./asks.test.js; what his answer settles: ./answers.test.js; the prompt step:
// test/mods/user-prompt-submit.test.ts.

const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mods, said: saidOf, chainFacts, passFacts, PASS_HOME,
} = require('../lib/mods-inputs');
const { OPENS } = require('../lib/ship-pass');
const {
  answered, passesOf, question, stopped,
} = require('../lib/asks-world');

// What wordsIn answers for a read the reader answered: no word counted for an outage alone.
const said = (...args) => ({ ...saidOf(...args), guessed: [] });
const text = (...lines) => lines.join('\n');
const sorted = (pass) => (pass ?? '').split('\n').filter(Boolean).sort();
const after = (pass, held, what, alive) => mods('owner-pass').passText(pass, held, what, alive);
// A deploy run's id (WORKKIT_DEPLOY), npm's process id and its start, and the ship guard's verdict on a push that run
// makes over the ship pass `held`.
const RUN = '4242-Sun Dec 20 09:14:03 2026';
const runPush = (held) => mods('ship-guard').shipGuardVerdict({
  kind: 'push', held, root: '/a', cloud: false, agentOk: false, deployRun: RUN, at: null,
});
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
    const {
      coveringWord, deployCovers, deployStart, endShip, heldGrant, orderCovers,
    } = mods('owner-pass');
    const read = async (prompt, words, names, open) => mods('owner-reader').readerAnswer('{"ship":1,"deploy":"stay","no":[]}', words, names, open);
    for (const prompt of ["ship it but don't deploy", 'ship, no deploy']) {
      const got = await mods('triggers').wordsIn(prompt, read);
      for (const held of [null, '', 'deploy', OPENED, text('ship', 'shipped /a')]) {
        const label = `${prompt} over ${JSON.stringify(held)}`;
        const pass = after('ship', held, got);
        assert.strictEqual(pass, 'ship:no-deploy', label);
        for (const stage of ['commit', 'push', 'merge', 'release', 'publish']) assert.strictEqual(coveringWord(pass, stage, '/a'), 'ship:no-deploy', `${label}: ${stage}`);
        assert.strictEqual(coveringWord(pass, 'deploy', '/a'), null, `${label}: the deploy`);
        assert.strictEqual(Boolean(deployCovers(pass, RUN, '/a')), false, `${label}: a deploy run's event`);
        assert.strictEqual(deployStart(pass, RUN, '/a', { dry: false }), pass, `${label}: a deploy run takes nothing`);
      }
    }
    assert.strictEqual(orderCovers('ship:no-deploy', ['workkit', 'ship', 'publish']), true, 'ship publish');
    assert.strictEqual(orderCovers('ship:no-deploy', ['workkit', 'ship']), false, 'a bare ship, which runs through the deploy');
    assert.strictEqual(heldGrant(['ship:no-deploy'], { act: 'ship', target: '-' }), 'ship:no-deploy', 'his yes to a ship ask, held without its deploy');
    assert.strictEqual(endShip('ship:no-deploy', '/a'), text('ship:no-deploy', 'shipped /a'), 'the ship at /a ended');
    assert.strictEqual(coveringWord(text('ship:no-deploy', 'shipped /a'), 'publish', '/a'), null, 'nothing more at /a once it ended');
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
    assert.strictEqual(after('ship', `used deploy ${RUN}`, said({}, ['deploy']), going), `kept deploy ${RUN}`, 'a going run\'s record, so its failure gives no deploy back');
  });

  test('an ask to ship without the deploy: a later ask to ship takes its place, and so does it that one\'s; the ship\'s end clears it, and a no to ship drops it', () => {
    const { asksText, endShip, heldGrant } = mods('owner-pass');
    const asking = (act, words) => ({ at: '4.1', act, target: '-', count: 1, words });
    const [whole, left] = [asking('ship', 'Ship it?'), asking('ship:no-deploy', 'Ship it without the deploy?')];
    const NEW = { asked: true, numbers: ['4', '4.1'] };
    const held = asksText('ship', '', [left], NEW);
    assert.strictEqual(held, 'ask new 4.1 ship:no-deploy - 1 Ship it without the deploy?', 'the ask as its pass holds it');
    assert.strictEqual(asksText('ship', held, [whole], NEW), 'ask new 4.1 ship - 1 Ship it?', 'a later ask to ship');
    assert.strictEqual(asksText('ship', 'ask new 4.1 ship - 1 Ship it?', [left], NEW), held, 'a later ask to ship without the deploy');
    assert.strictEqual(endShip(text('ship:no-deploy', held), '/a'), text('ship:no-deploy', 'shipped /a'), 'the ship at /a ended');
    assert.strictEqual(after('ship', held, said({}, ['ship'])), '', 'a no to ship');
    assert.strictEqual(heldGrant(['ship:no-deploy'], left), 'ship:no-deploy', 'the grant his yes to it writes');
    assert.strictEqual(heldGrant(['ship', 'shipped /a'], whole), undefined, 'none once the ship ended in a repo');
  });

  test('case 22: any owner message drops the records of a used commit, a used push and a gone run\'s deploy, and keeps the push grant and the open ask', () => {
    const ask = 'ask new 5.1 commit - 1 Commit the 12 files?';
    const held = text(
      'used commit /w/my repo c0ffee1', 'used push /w/my repo d16e57~refs/heads/main:a11ce00', `used deploy ${RUN}`, `kept deploy ${RUN}`, 'push', ask,
    );
    for (const [what, label] of [[said(), 'a message that says nothing of them'], [said({ issue: 1 }), 'a message naming an issue']]) {
      assert.deepStrictEqual(sorted(after('ship', held, what)), [ask, 'push'], label);
      assert.deepStrictEqual(sorted(after('ship', held, what, gone)), [ask, 'push'], `${label}, every run gone`);
    }
  });

  test('case 23: a deploy run still going keeps its record across an owner message and its push passes on it; once it ended, the next message drops it', () => {
    const { deployStart } = mods('owner-pass');
    const taken = deployStart('deploy', RUN, '/a', { dry: false });
    const kept = after('ship', taken, said(), going);
    assert.strictEqual(kept, `used deploy ${RUN}`, 'the message while the run goes');
    assert.strictEqual(runPush(kept), null, 'the run\'s next push');
    assert.strictEqual(after('ship', kept, said(), gone), '', 'the message once the run ended');
    assert.deepStrictEqual(Object.keys(runPush('') ?? {}), ['deny'], 'a push of that id once the record went');
  });

  test('case 24: a record of the same process id with another start covers nothing of the new process, takes nothing from it, and goes at the message', () => {
    const { deployCovers, deployStart } = mods('owner-pass');
    const old = 'used deploy 4242-Sat Dec 19 08:00:00 2026';
    assert.strictEqual(Boolean(deployCovers(old, RUN, '/a')), false, 'the new process\'s event');
    assert.deepStrictEqual(Object.keys(runPush(old) ?? {}), ['deny'], 'the new process\'s push');
    assert.strictEqual(deployStart(old, RUN, '/a', { dry: false }), old, 'the new process\'s first event, no deploy held: nothing taken');
    assert.strictEqual(after('ship', text(old, 'deploy'), said(), going), 'deploy', 'the message while only the new process goes');
  });

  test('case 25: his "dont push" while a run goes turns its used record kept: its later push passes, and a failure then gives nothing back', () => {
    const { deployCovers, deployKept } = mods('owner-pass');
    const next = after('ship', text(`used deploy ${RUN}`, 'push'), said({}, ['push']), going);
    assert.strictEqual(next, `kept deploy ${RUN}`, 'the push grant dropped, the run\'s record kept');
    assert.strictEqual(runPush(next), null, 'the run\'s later push');
    assert.strictEqual(Boolean(deployCovers(next, RUN, '/a')), true, 'the run\'s later event');
    assert.strictEqual(deployKept(next, RUN), `kept deploy ${RUN}`, 'an event that then fails gives no deploy back');
  });

  test('case 39: the repos pass takes the prompt\'s own grants after the lines that stay: each repo it names, then its triage, checkpoint and ship', () => {
    const granting = (repos, given = {}) => said(given, [], repos);
    const held = text('me/old', 'ask new 3.1 create me/web 1 Move web#7 to me/web?');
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

  test('the reader\'s keys reach the pass whole: of three open lines, the ask it approves becomes a grant, the grant it refuses goes, and the ask it names in neither list stays', async () => {
    const [guard, docs] = ['ask new 3.1 create me/workkit 1 File the guard bug on me/workkit?', 'ask new 4.1 create me/omega 1 File the docs gap on me/omega?'];
    const held = text(guard, 'me/web', docs);
    const read = async (prompt, words, names, open) => mods('owner-reader').readerAnswer('{"asks":{"k1":"yes","k2":"no"},"no":[]}', words, names, open);
    const got = await mods('triggers').wordsIn('yes to the guard bug, never mind web', read, [], [], mods('owner-pass').openLines(held));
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
      const byHand = mods('ship-guard').shipGuardVerdict({
        kind: act, held: ship, root: '/a', cloud: false, agentOk: false, deployRun: null, at: null,
      });
      assert.deepStrictEqual(byHand, { spend: true, ship: true }, `a ${act} by hand uses its own line up`);
    }
  });

  test('case 2: in a repo whose ship has ended his "deploy" covers every step again, and one deploy; a held ship no repo used up stays beside it', async () => {
    const { coveringWord, deployStart } = mods('owner-pass');
    const opened = (await settled('deploy', { ship: text('ship:no-deploy', 'shipped /a') })).ship;
    for (const stage of ['commit', 'push', 'merge', 'release', 'publish', 'deploy']) assert.notStrictEqual(coveringWord(opened, stage, '/a'), null, stage);
    assert.deepStrictEqual(sorted((await settled('deploy', { ship: 'ship' })).ship), ['deploy', 'ship'], 'over a ship no repo used up');
    const again = (await settled('deploy', { ship: text('ship', 'shipped /a') })).ship;
    assert.deepStrictEqual(sorted(again), ['deploy', 'ship:no-deploy'], 'over a ship that ended at /a');
    assert.strictEqual(coveringWord(deployStart(again, 'run-1', '/a'), 'deploy', '/a'), null, 'one deploy used it up');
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
      assert.deepStrictEqual([sorted(ship), repos], [['deploy', 'ship:no-deploy'], 'ship'], reply);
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
    assert.strictEqual(answered(text('triage', 'me/there', 'checkpoint', 'ship')), 'me/there');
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
    assert.deepStrictEqual(grants(text('commit', 'push', 'ship', 'shipped /a', 'deploy', 'used commit /a c0ffee1', `used deploy ${RUN}`, `kept deploy ${RUN}`)), [['deploy', 'deploy', true]], 'the ship pass');
    assert.deepStrictEqual(grants(text('commit', 'ship')), [['ship', 'ship', true]], 'a ship nothing used');
    assert.deepStrictEqual(grants('ship:no-deploy'), [], 'a ship whose deploy is out already');
    assert.deepStrictEqual(grants('file'), [], 'the findings pass');
    assert.deepStrictEqual(grants(text('go b1', 'pass me/app#33', 'repo me/list', 'site -')), [['go b1', 'go', true], ['pass me/app#33', 'pass', true]], 'the marks pass');
    assert.deepStrictEqual(grants(null), [], 'no file');
  });

  test('case 58: a spend of the word clears its open asks with it; one that finds no line of the word leaves the ask', () => {
    const { spend, doneAsks } = mods('owner-pass');
    const push = 'ask new 6.1 push - 1 Push main?';
    assert.strictEqual(spend(text(COMMIT, push, 'commit', 'commit'), 'commit'), text(push, 'commit'), 'a commit used');
    assert.strictEqual(spend(text(COMMIT, push), 'commit'), text(COMMIT, push), 'no commit held');
    assert.strictEqual(doneAsks(text('ship', COMMIT, push), 'commit'), text('ship', push), 'a commit made under a ship');
  });

  test('a filing used up clears no other filing\'s ask, since each is for its own issue', () => {
    const asked = 'ask new 6.1 file - 1 File the docs gap?';
    assert.strictEqual(mods('owner-pass').spend(text('file', asked), 'file'), asked);
  });

  test('his own order for a word leaves the pass\'s other asks, and a no to a word drops the asks of that word alone', () => {
    const push = 'ask new 6.1 push - 1 Push main?';
    assert.strictEqual(after('ship', text(COMMIT, push), said({}, ['push'])), COMMIT, 'a no to push');
    assert.deepStrictEqual(after('ship', push, said({ commit: 1 })).split('\n').sort(), [push, 'commit'].sort(), 'an order to commit');
  });
});

describe('owner-pass: the ship pass\'s grant', () => {
  const covering = (held, act, root) => mods('owner-pass').coveringWord(held, act, root);

  test('coveringWord gives ship where ship covers the act in that repo, the deploy included, else agent:ok where that repo\'s agent:ok line covers it, every act but the deploy, else the act\'s own word where it is held, else null', () => {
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
      assert.strictEqual(covering(held, act, root), wanted, `a ${act} at ${root} over ${JSON.stringify(held)}`);
    }
  });

  test('shipCovers holds where the pass holds ship and no shipped line for the root, or that root\'s agent:ok line', () => {
    const covers = (held, root) => Boolean(mods('owner-pass').shipCovers(held, root));
    const table = [
      ['ship', '/r', true],
      [text('ship', 'shipped /r'), '/r', false],
      [text('ship', 'shipped /r'), '/b', true],
      ['commit', '/r', false],
      ['agent:ok /r', '/r', true],
      ['agent:ok /r', '/b', false],
      [text('ship', 'shipped /r', 'agent:ok /r'), '/r', true],
    ];
    for (const [held, root, wanted] of table) assert.strictEqual(covers(held, root), wanted, `${JSON.stringify(held)} at ${root}`);
  });

  test('hasUsed reads the used record of that act in that repo alone, its root matched whole', () => {
    const { hasUsed } = mods('owner-pass');
    const held = text('used commit /w/my repo c0ffee1', 'commit');
    assert.strictEqual(Boolean(hasUsed(held, 'commit', '/w/my repo')), true, 'its own repo');
    assert.strictEqual(Boolean(hasUsed(held, 'commit', '/w/my')), false, 'a root the record\'s root starts with');
    assert.strictEqual(Boolean(hasUsed(held, 'push', '/w/my repo')), false, 'another act');
    assert.strictEqual(Boolean(hasUsed(null, 'commit', '/w/my repo')), false, 'no pass');
  });

  test('isRecord is true for a used commit, push or deploy line and a kept deploy line, and false for a grant, an ask or a shipped line', () => {
    const { isRecord } = mods('owner-pass');
    for (const line of ['used commit /a c0ffee1', 'used push /a d16e57~refs/heads/main:a11ce00', `used deploy ${RUN}`, `kept deploy ${RUN}`]) {
      assert.strictEqual(Boolean(isRecord(line)), true, line);
    }
    for (const line of ['commit', 'push', 'deploy', 'ship', 'shipped /a', 'ask new 7.1 deploy - 1 Deploy to production?']) {
      assert.strictEqual(Boolean(isRecord(line)), false, line);
    }
  });

  test('case 35: spend drops one line of the word; endShip adds shipped <root> once under ship, and drops that root\'s agent:ok line; openShip adds that root\'s agent:ok line, never ship, and leaves a shipped line', () => {
    const op = mods('owner-pass');
    assert.strictEqual(op.spend(text('commit', 'push'), 'commit'), 'push', 'commit spent from commit and push');
    assert.strictEqual(op.spend(text('commit', 'commit'), 'commit'), 'commit', 'one commit spent from two');
    assert.strictEqual(op.endShip('ship', '/a'), text('ship', 'shipped /a'), 'the ship at /a ended');
    assert.strictEqual(op.endShip(op.endShip('ship', '/a'), '/a'), text('ship', 'shipped /a'), 'ended twice at /a');
    assert.strictEqual(op.endShip('commit', '/a'), 'commit', 'no ship held: unchanged');
    assert.strictEqual(op.endShip(text('agent:ok /a', 'agent:ok /b'), '/a'), 'agent:ok /b', 'the agent:ok ship at /a ended, /b\'s goes on');
    assert.strictEqual(op.endShip(text('ship', 'agent:ok /a'), '/a'), text('ship', 'shipped /a'), 'both ended at /a');
    assert.strictEqual(op.openShip(text('ship', 'shipped /a'), '/a'), text('ship', 'shipped /a', 'agent:ok /a'), 'opened at /a after the owner\'s ship there ended');
    assert.strictEqual(op.openShip('', '/a'), 'agent:ok /a', 'opened over an empty pass');
    assert.strictEqual(op.openShip('agent:ok /a', '/a'), 'agent:ok /a', 'opened twice at /a');
  });

  test('spendAt in /w/my puts its used line in the place of /w/my\'s own and leaves /w/my repo\'s alone', () => {
    const other = 'used commit /w/my repo c0ffee1';
    const held = text('used commit /w/my c0ffee0', other, 'commit');
    assert.strictEqual(mods('owner-pass').spendAt(held, 'commit', '/w/my', 'c0ffee2'), text(other, 'used commit /w/my c0ffee2'));
  });

  test('isRetry in /w/my reads its own used line alone, never /w/my repo\'s', () => {
    const { isRetry } = mods('owner-pass');
    const held = text('used push /w/my d16e57~refs/heads/main:a11ce00', 'used push /w/my repo d16e57~refs/heads/dev:b0b0000');
    assert.strictEqual(isRetry(held, 'push', '/w/my', 'd16e57~refs/heads/dev:b0b0000'), false, 'from /w/my, the ref /w/my repo used');
    assert.strictEqual(isRetry(held, 'push', '/w/my', 'd16e57~refs/heads/main:a11ce00'), true, 'from /w/my, its own push again');
    assert.strictEqual(isRetry(held, 'push', '/w/my repo', 'd16e57~refs/heads/dev:b0b0000'), true, 'from /w/my repo, its own push again');
  });
});

describe('owner-pass: a deploy run\'s lines', () => {
  const OTHER = '5151-Sun Dec 20 09:20:41 2026';

  test('deployCovers: a held deploy covers any run, and so does a ship that covers the repo; a used or kept record covers its own run alone; an agent:ok line covers none', () => {
    const { deployCovers } = mods('owner-pass');
    const table = [
      ['deploy', RUN, true],
      [`used deploy ${RUN}`, RUN, true],
      [`kept deploy ${RUN}`, RUN, true],
      [`used deploy ${RUN}`, OTHER, false],
      [`kept deploy ${RUN}`, OTHER, false],
      [text('push', 'ship'), RUN, true],
      [text('ship', 'shipped /a'), RUN, false],
      [text('ship', 'shipped /b'), RUN, true],
      ['agent:ok /a', RUN, false],
      ['push', RUN, false],
      ['ask new 7.1 deploy - 1 Deploy to production?', RUN, false],
      ['', RUN, false],
    ];
    for (const [held, run, wanted] of table) assert.strictEqual(Boolean(deployCovers(held, run, '/a')), wanted, `run ${run} at /a over ${JSON.stringify(held)}`);
  });

  test('case 20: deployStart turns the held deploy into the run\'s used record, beside the other lines, under a ship too; a run holding a record, or nothing that covers it, leaves the pass as it is', () => {
    const { deployStart } = mods('owner-pass');
    assert.deepStrictEqual(sorted(deployStart(text('push', 'deploy'), RUN, '/a', { dry: false })), ['push', `used deploy ${RUN}`].sort(), 'the first event of the run');
    assert.deepStrictEqual(sorted(deployStart(text('ship', 'deploy'), RUN, '/a', { dry: false })), ['ship', `used deploy ${RUN}`].sort(), 'under a ship, the held deploy used along');
    for (const held of [`used deploy ${RUN}`, text(`kept deploy ${RUN}`, 'deploy'), text(`kept deploy ${RUN}`, 'ship'), 'push', 'agent:ok /a', text('ship', 'shipped /a'), '']) {
      assert.strictEqual(deployStart(held, RUN, '/a', { dry: false }), held, `a later event over ${JSON.stringify(held)}`);
    }
  });

  test('the owner\'s ship covers the deploy run and takes nothing from it: deployStart marks the run kept beside ship, its open deploy asks gone, so a failure gives nothing back and ship still covers the rerun', () => {
    const { deployCovers, deployKept, deployStart } = mods('owner-pass');
    const ask = 'ask new 7.1 deploy - 1 Deploy to production?';
    const taken = deployStart(text('ship', ask), RUN, '/a', { dry: false });
    assert.deepStrictEqual(sorted(taken), ['ship', `kept deploy ${RUN}`].sort(), 'the run marked kept, ship held, the ask gone');
    assert.strictEqual(Boolean(deployCovers(taken, RUN, '/a')), true, 'the run\'s later event');
    assert.deepStrictEqual(sorted(deployKept(taken, RUN)), ['ship', `kept deploy ${RUN}`].sort(), 'a failed event gives no deploy back');
    assert.strictEqual(Boolean(deployCovers(deployKept(taken, RUN), OTHER, '/a')), true, 'the rerun, a new run, under the same ship');
  });

  test('case 19: npm\'s own dry run takes nothing: deployStart adds the run\'s kept record beside the held deploy, or the ship that covers it', () => {
    assert.deepStrictEqual(sorted(mods('owner-pass').deployStart('deploy', RUN, '/a', { dry: true })), ['deploy', `kept deploy ${RUN}`]);
    assert.deepStrictEqual(sorted(mods('owner-pass').deployStart('ship', RUN, '/a', { dry: true })), [`kept deploy ${RUN}`, 'ship']);
  });

  test('case 16: deployKept gives the run\'s grant back, deploy held once at most, and keeps the run as kept', () => {
    const { deployKept } = mods('owner-pass');
    assert.deepStrictEqual(sorted(deployKept(text('push', `used deploy ${RUN}`), RUN)), ['deploy', `kept deploy ${RUN}`, 'push'], 'the run that took the grant');
    assert.deepStrictEqual(sorted(deployKept(text(`used deploy ${RUN}`, 'deploy'), RUN)), ['deploy', `kept deploy ${RUN}`], 'a deploy held again since');
    assert.deepStrictEqual(sorted(deployKept(text(`used deploy ${OTHER}`, `used deploy ${RUN}`), RUN)), ['deploy', `kept deploy ${RUN}`, `used deploy ${OTHER}`], 'another run\'s record left as it is');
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
      'The name "me/there" in the owner\'s own message opens it, and the name alone on its line always does. So does his yes, in any words, to a question of yours that asks for it ("File it on me/there?"), which the kit records from your reply.',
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
    for (const held of ['used push /a refs/heads/main~abc123', `used deploy ${RUN}`, `kept deploy ${RUN}`, 'ask new 5.1 push - 1 Push it?', '', null]) {
      assert.strictEqual(covers(held, 'git', 'push'), false, String(held));
    }
    assert.strictEqual(covers(text('ship', 'shipped /a'), 'git', 'push'), true, 'ship with a shipped line');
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
    const asked = text('ask new 3.1 create me/there 1 File it on me/there?', 'triage');
    assert.strictEqual(spendRepo(asked, 'me/there'), asked, 'an ask is no grant to use');
    assert.strictEqual(spendRepo('me/there', 'me/there'), '', 'the last line used');
    assert.strictEqual(spendRepo(null, 'me/there'), '', 'no pass');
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
    const answers = Object.fromEntries(edits.slice(1).map(({ path: at, edit }) => {
      const kind = at.split('/').at(-2);
      return [kind, edit(held[kind])];
    }));
    assert.deepStrictEqual(answers, {
      'claude-findings-pass': null, 'claude-ship-pass': '', 'claude-repos-pass': 'o/n', 'claude-marks-pass': 'go b1',
    }, 'each pass\'s answer');
  });

  test('case 23: the ship pass\'s edit keeps the record of a run `alive` says still goes, and drops every other; with no `alive` every run reads as gone', () => {
    const records = 'used deploy 11-a\nkept deploy 12-b\nused deploy 13-c\nused commit /w/repo c0ffee1\npush';
    const shipEdit = (alive) => mods('owner-pass').promptEdits('sess-1', PASS_HOME, said(), alive)
      .find(({ path: at }) => at.split('/').at(-2) === 'claude-ship-pass').edit;
    assert.strictEqual(shipEdit((run) => run === '11-a' || run === '12-b')(records), 'used deploy 11-a\nkept deploy 12-b\npush', 'two runs still going');
    assert.strictEqual(shipEdit(undefined)(records), 'push', 'no alive handed');
  });

  test('a go and a pass outlive his next message; each other mark ends at it, whatever it says', () => {
    const marks = mods('owner-pass').promptEdits('sess-1', PASS_HOME, said()).find(({ path: at }) => at.split('/').at(-2) === 'claude-marks-pass');
    const held = 'repo me/list\nenable acme/repo\ngo b1\nreply acme/app#12\ncap batch.maxSize\npass me/app#33\nsite -';
    assert.strictEqual(marks?.edit(held), 'go b1\npass me/app#33', 'the marks left');
    assert.strictEqual(marks?.edit('site -') || null, null, 'none left');
  });

  // A grant note's read: one commit granted, its outcome grant.
  const grantEdits = () => mods('owner-pass').promptEdits('sess-1', PASS_HOME, { ...said({ commit: 1 }), outcome: 'grant' });

  test('a grant note\'s read gives the ship pass\'s edit alone: no stamp, no findings or repos pass', () => {
    assert.deepStrictEqual(grantEdits().map(({ path: at }) => at.split('/').at(-2)), ['claude-ship-pass']);
  });

  test('a grant for commit leaves one commit line over a ship pass holding one, and adds one beside a pass holding none', () => {
    const [{ edit }] = grantEdits();
    const table = [['commit', 'commit'], ['', 'commit'], ['push', 'push\ncommit']];
    for (const [held, wanted] of table) assert.strictEqual(edit(held), wanted, `over ${JSON.stringify(held)}`);
  });
});

describe('owner-pass: giveBackPass, a failed call\'s grants held again', () => {
  const giveBackOf = (pass, facts, lines) => mods('owner-pass').giveBackPass(pass, facts, lines);

  test('every pass takes its lines back after what it holds, one its spend emptied made again', async () => {
    for (const [pass, line] of [['findings', 'file'], ['repos', 'o/n'], ['marks', 'pass me/app#33']]) {
      const emptied = chainFacts(pass, null);
      assert.strictEqual(await giveBackOf(pass, emptied.facts, [line]), null, `${pass}: nothing lost`);
      assert.strictEqual(fs.readFileSync(emptied.file, 'utf8'), line, `${pass}: held again`);
    }
    const held = chainFacts('repos', 'me/web');
    await giveBackOf('repos', held.facts, ['o/n', 'o/n']);
    assert.strictEqual(fs.readFileSync(held.file, 'utf8'), 'me/web\no/n\no/n', 'two lines beside a held one');
  });

  test('a pass that cannot be written answers the line naming what is lost and the pass\'s path', async () => {
    const { facts } = passFacts({ text: '', writeFails: true });
    const lost = await giveBackOf('repos', facts, ['o/n']);
    for (const part of ['lost', 'o/n', `${PASS_HOME}/markers/claude-repos-pass/sess_1`]) assert.ok(String(lost).includes(part), `the line holds ${part}, got: ${lost}`);
  });
});
