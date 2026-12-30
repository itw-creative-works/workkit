// Tests for the owner's answer to the agent's asks: shortAnswer and answersKept in hooks/mods/answers.js, reached as the
// prompt reaches them (ownerReader, wordsIn, then passText, over the passes of test/lib/asks-world.js), so each case
// states what the passes hold after his message. The fake model answers what a case says, and what it approves opens. What
// the model makes of his words is the real one's to show: test/live/owner-reader.live.test.js. plainYes alone is here too.
// The asks: ./asks.test.js; the prompt through the hooks module: test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const {
  REPLY, RECOMMENDED, BUT_5_1, question, NOT_ORDERS, asQuestion, asChoice, REQUESTS, passesOf, ask, passAsk, recorded, stopped, openIn, answered, grantsOf, asksOf,
} = require('../lib/asks-world');

const text = (...lines) => lines.join('\n');

// Every ask of REPLY after a message nobody read: its ship may have been told to leave the deploy out.
const ALL_ASKS = ['commit 5.1a new', 'commit 5.1b new', 'push 5.1b new', 'ship:no-deploy 5.1c new', ...BUT_5_1].sort();

const COMMIT = '- **3.1 Commit the 12 files?**';
const DEPLOY = '- **4.1 Deploy to production?**';
const PAIR = text(COMMIT, DEPLOY);
const TESTS = '- **4.1 Shall I run the tests?**';
const TWO_IN_FIVE = text('- **5. The release:** ready.', '  - **5.1 Commit the 12 files?**', '  - **5.2 Deploy to production?**', '- **6. The branch:** ahead.', '  - **6.1 Push it?**');
const PASS_24 = passAsk('24', 33);
const PASS_25 = passAsk('25', 34);

// Fake models: one saying yes to every open line, and one that never answers.
const APPROVES_ALL = { approve: /./ };
const DOWN = null;

/** The passes once the agent stopped on `reply`, over nothing. */
const after = (reply) => stopped(passesOf(), reply);

/** What the passes hold after `message`, the agent having just said `agent`: their grants, then their asks. */
const settled = async (passes, message, reader, agent = REPLY) => {
  const { passes: next } = await answered(passes, message, { reader, agent });
  return [grantsOf(next), asksOf(next)];
};

describe('answers: two choices approved, and no answer at all', () => {
  test('case 36: "5.1 yes" takes choice a alone where the model approves a and b', async () => {
    assert.deepStrictEqual((await settled(after(REPLY), '5.1 yes, and why 12 files?', { approve: /question 5\.1, choice [ab]\]/ }))[0], ['commit']);
  });

  test('case 43: a model that never answers grants nothing and drops nothing, and his bare word still commits', async () => {
    const { passes } = await answered(after(REPLY), '5.1 yes, and why 12 files?', { reader: DOWN, agent: REPLY });
    assert.deepStrictEqual([grantsOf(passes), asksOf(passes)], [[], ALL_ASKS], 'a yes beside a question');
    assert.deepStrictEqual((await settled(passes, 'commit', DOWN))[0], ['commit'], 'commit alone');
  });
});

describe('answers: only a plain request takes a yes', () => {
  for (const reply of [
    ...NOT_ORDERS.map(asChoice),
    question('4.1', 'Deploy to production?', 'a. Stay on staging', 'b. Today'),
    question('4.1', 'Push it?', 'a. Hold it until Monday'),
    asChoice('Watch the video, then say pass and ship'),
    '- **4.1 You review the diff and commit it?**',
    '- **4.1 Let the other chat finish and push?**',
  ]) {
    test(`cases 67, 69 and 70: "yes" grants nothing, with no model and with one that approves everything: ${reply.split('\n').slice(0, 2).join(' ')}`, async () => {
      for (const reader of [DOWN, APPROVES_ALL]) assert.deepStrictEqual(await settled(after(reply), 'yes', reader, reply), [[], []]);
    });
  }

  for (const [reply, asks] of REQUESTS) {
    test(`case 74: "yes" opens it with no model asked: ${reply.split('\n').slice(0, 2).join(' ')}`, async () => {
      const { passes, calls } = await answered(after(reply), 'yes', { reader: DOWN, agent: reply });
      // A creation's grant is its repo's line, a go's its batch's; a deploy opens every step before it too.
      const opened = grantsOf(passes).map((line) => (line === 'me/there' ? 'create' : line.split(' ')[0]));
      const wanted = asks.map((ask) => ask.split(' ')[0]).flatMap((act) => (act === 'deploy' ? ['deploy', 'ship:no-deploy'] : [act]));
      assert.deepStrictEqual([opened.sort(), asksOf(passes), calls], [wanted, [], 0]);
    });
  }

  test('case 75: "yes" to a request beside a question that is none grants the request alone, with no model asked', async () => {
    for (const words of NOT_ORDERS) {
      const reply = text(COMMIT, asQuestion(words));
      const { passes, calls } = await answered(after(reply), 'yes', { reader: APPROVES_ALL, agent: reply });
      assert.deepStrictEqual([grantsOf(passes), asksOf(passes), calls], [['commit'], [], 0], words);
    }
  });

  test('case 77: a lone letter picks that choice of the one question asked, with no model asked', async () => {
    const reply = question('4.1', 'Commit the 12 files?', 'a. Yes, commit them', 'b. Commit and push');
    for (const [message, wanted] of [['b', ['commit', 'push']], ['B', ['commit', 'push']], ['b.', ['commit', 'push']], ['a', ['commit']]]) {
      const { passes, calls } = await answered(after(reply), message, { reader: DOWN, agent: reply });
      assert.deepStrictEqual([grantsOf(passes), asksOf(passes), calls], [wanted, [], 0], message);
    }
  });

  test('case 77: a lone letter settles nothing by itself over two questions', async () => {
    const pair = text(question('4.1', 'Commit the 12 files?', 'a. Yes, commit them', 'b. Commit and push'), question('5.1', 'Deploy to production?', 'a. Yes, deploy it', 'b. Ship it'));
    assert.deepStrictEqual((await settled(after(pair), 'b', DOWN, pair))[0], []);
  });
});

describe('answers: a yes that names nothing', () => {
  test('cases 24 and 32: each plain yes grants choice a of every question, leaves no ask, and asks no model', async () => {
    for (const message of ['yes', 'yes go with recs', 'ok yes agreed', 'go ahead', 'all yes', 'Yes!', 'ok do it']) {
      const { passes, calls } = await answered(after(REPLY), message, { reader: DOWN, agent: REPLY });
      assert.deepStrictEqual([grantsOf(passes), asksOf(passes), calls], [RECOMMENDED, [], 0], message);
    }
  });

  test('case 26: a plain yes answers the newest reply\'s ask alone; the older one stays', async () => {
    const both = stopped(after(COMMIT), DEPLOY);
    assert.deepStrictEqual(await settled(both, 'yes', DOWN, DEPLOY), [['deploy', 'ship:no-deploy'], ['commit 3.1 old']]);
  });

  test('case 27: "yes" and "all yes" never pass a qa item beside a question', async () => {
    const agent = text('- **24. [app#33](url) [qa]: the header overlaps on mobile:** it holds.', COMMIT);
    const beside = recorded(passesOf(), [PASS_24, ask('3.1', 'commit', { words: 'Commit the 12 files?' })]);
    for (const message of ['yes', 'all yes']) {
      assert.deepStrictEqual(await settled(beside, message, DOWN, agent), [['commit'], ['pass 24 new']], message);
    }
  });

  test('case 28: a question whose choice a asks for nothing: "yes" commits nothing, and the question is settled', async () => {
    const bad = text(COMMIT, '  - **a. No, wait for the tests** (Recommended)', '  - b. Yes, commit them');
    assert.deepStrictEqual(await settled(after(bad), 'yes', DOWN, bad), [[], []]);
  });

  test('case 25: a yes beside a question of his grants the same', async () => {
    const recs = { approve: /question (5\.1, choice a|6\.1|7\.1)\]/ };
    assert.deepStrictEqual(await settled(after(REPLY), 'yes go with recs, and why 12 files?', recs), [RECOMMENDED, []]);
  });

  test('case 31: two questions that each ask for a commit are two commits; two that each ask for a ship, one ship', async () => {
    const twice = (act) => text(`- **1.1 ${act} the api work?**`, `- **2.1 ${act} the site work?**`);
    for (const [act, wanted] of [['Commit', ['commit', 'commit']], ['Ship', ['ship']]]) {
      assert.deepStrictEqual(await settled(after(twice(act)), 'yes', DOWN, twice(act)), [wanted, []], act);
    }
  });

  test('a plain yes answers a question too long for its ask to hold, wherever the cut falls', async () => {
    for (const pad of [283, 284, 285, 286, 287, 288]) {
      const words = `Commit ${'x'.repeat(pad)} and the notes?`;
      const held = recorded(passesOf(), [ask('3.1', 'commit', { words })]);
      assert.deepStrictEqual(await settled(held, 'yes', DOWN, `- **3.1 ${words}**`), [['commit'], []], `${pad} letters`);
    }
  });

  test('plainYes reads only a message of yes words and fillers, and none with nothing new to answer', async () => {
    const { plainYes } = mods('answers');
    const open = await openIn(after(COMMIT));
    const lines = open.map(({ line }) => line);
    for (const message of ['yes', 'yep', 'sure', 'approved', 'go for it', 'lets do it', 'sounds good', 'ok please go ahead', 'go with the recommendations']) {
      assert.deepStrictEqual(plainYes(message, open, COMMIT), { approved: lines, refused: [] }, message);
    }
    for (const message of ['ok', 'thanks', 'please', 'all', 'both', 'yes 3.1', 'yes but later', 'no', 'maybe']) {
      assert.strictEqual(plainYes(message, open, COMMIT), null, message);
    }
    assert.strictEqual(plainYes('yes', await openIn(stopped(after(COMMIT), TESTS)), TESTS), null, 'an older ask alone');
    assert.strictEqual(plainYes('yes', await openIn(recorded(passesOf(), [PASS_24], { asked: false })), ''), null, 'a qa item alone');
  });
});

describe('answers: an answer that names something', () => {
  const ITEM_102 = '- **102. Want me to commit the 40 staged files on main, with no push?**';
  const QA = text('- **24. [app#33](url) [qa]: the header overlaps on mobile:** it holds.', '- **25. [app#34](url) [qa]: the footer overlaps on mobile:** it holds.');
  const both = () => recorded(passesOf(), [PASS_24, PASS_25], { asked: false });
  // A qa item 22 beside item 24, whose question is 24.1.
  const MIXED = text('- **22. [app#33](url) [qa]: the header overlaps on mobile:** it holds.', '- **24. The files:** 12 are staged.', '  - **24.1 Commit the 12 files?**');
  const mixed = () => recorded(passesOf(), [passAsk('22', 33), ask('24.1', 'commit', { words: 'Commit the 12 files?' })]);

  const THREE = text(PAIR, '- **5.1 Push it?**');
  // A question the kit records nothing of, beside one it does and beside two.
  const HALF_PAIR = text(COMMIT, '- **4.1 Shall I run the tests?**');
  const PAIR_AND_HALF = text(PAIR, '- **5.1 Shall I run the tests?**');
  // A qa item 4 whose issue is number 10, alone and beside a question 10.
  const ITEM_4 = '- **4. [app#10](url) [qa]: the header overlaps on mobile:** it holds.';
  const item4 = () => recorded(passesOf(), [passAsk('4', 10)], { asked: false });
  const ITEM_4_AND_10 = text(ITEM_4, '- **10. Commit the 12 files?**');
  const item4And10 = () => recorded(passesOf(), [passAsk('4', 10), ask('10', 'commit', { words: 'Commit the 12 files?' })]);
  const PAIR_AND_QA = text(PAIR, ITEM_4);
  const pairAndQa = () => recorded(passesOf(), [ask('3.1', 'commit', { words: 'Commit the 12 files?' }), ask('4.1', 'deploy', { words: 'Deploy to production?' }), passAsk('4', 10)]);
  const TWICE = text('- **1.1 Commit the 12 files?**', '- **1.1 Deploy to production?**');
  const NOTED = text('- **102. Commit the 12 files?**', '  - **102.1 The newsletter:** it stays in the folder.');

  // Each short answer: the passes it answers, the agent's reply, his message, then the grants and the asks left.
  const SHORT = [
    [() => after(ITEM_102), ITEM_102, '102 yes', ['commit'], []],
    [() => after(ITEM_102), ITEM_102, '102.1 yes', ['commit'], []],
    [() => after(TWO_IN_FIVE), TWO_IN_FIVE, '5 yes', ['commit', 'deploy', 'ship:no-deploy'], ['push 6.1 new']],
    [() => after(REPLY), REPLY, '5.1 yes', ['commit'], BUT_5_1],
    [() => after(REPLY), REPLY, '5.1 a', ['commit'], BUT_5_1],
    [() => after(REPLY), REPLY, '5.1 b', ['commit', 'push'], BUT_5_1],
    [() => after(REPLY), REPLY, '5.1 d', [], BUT_5_1],
    [() => after(REPLY), REPLY, '5.1 no', [], BUT_5_1],
    [() => after(REPLY), REPLY, '5.1 and 6.1 yes, 7.1 no', ['commit', 'file', 'me/there'], []],
    [() => after(REPLY), REPLY, '5.1 yes\n6.1 yes\n7.1 no', ['commit', 'file', 'me/there'], []],
    [() => after(REPLY), REPLY, 'all yes except 7.1', ['commit', 'file', 'me/there'], null],
    [() => after(REPLY), REPLY, 'all yes but 7.1', ['commit', 'file', 'me/there'], null],
    [() => after(REPLY), REPLY, '7.1 no, the rest yes', ['commit', 'file', 'me/there'], []],
    [() => after(REPLY), REPLY, '7.1 no, everything else yes', ['commit', 'file', 'me/there'], []],
    [() => after(REPLY), REPLY, '5.1 b, the rest yes', ['commit', 'deploy', 'file', 'me/there', 'push', 'ship:no-deploy'], []],
    [both, QA, '24 pass', ['pass me/app#33'], ['pass 25 new']],
    [both, QA, '24 looks great', ['pass me/app#33'], ['pass 25 new']],
    [both, QA, '24 yes', ['pass me/app#33'], ['pass 25 new']],
    [both, QA, '33 pass', ['pass me/app#33'], ['pass 25 new']],
    [both, QA, '24 pass and 25 pass', ['pass me/app#33', 'pass me/app#34'], []],
    [both, QA, 'both pass', ['pass me/app#33', 'pass me/app#34'], []],
    [() => after(COMMIT), 'The tests are green.', 'yes', ['commit'], []],
    [mixed, MIXED, '22 pass, 24.1 yes', ['commit', 'pass me/app#33'], []],
    [mixed, MIXED, '22 pass\n24.1 yes', ['commit', 'pass me/app#33'], []],
    ...['both yes', 'yes both', 'yes to both', 'yes, both'].map((message) => [() => after(PAIR), PAIR, message, ['commit', 'deploy', 'ship:no-deploy'], []]),
    [() => after(HALF_PAIR), HALF_PAIR, 'both yes', ['commit'], []],
    [item4, ITEM_4, '10 yes', ['pass me/app#10'], []],
  ];
  for (const [passes, agent, message, grants, asks] of SHORT) {
    test(`cases 27, 30, 75b, 78, 83 and 87: ${JSON.stringify(message)} is settled with no model asked`, async () => {
      const { passes: next, calls } = await answered(passes(), message, { reader: DOWN, agent });
      assert.deepStrictEqual([grantsOf(next), calls], [grants, 0]);
      if (asks !== null) assert.deepStrictEqual(asksOf(next), asks, 'the asks left');
    });
  }

  for (const [what, passes, agent, message] of [
    ['a question beside the answer', () => after(REPLY), REPLY, '5.1 yes and why 12 files?'],
    ['a question mark', () => after(REPLY), REPLY, '5.1 yes?'],
    ['a word outside the short form', both, QA, '24 looks great, 25 FIX'],
    ['a word that fits a qa item alone', () => after(REPLY), REPLY, '5.1 looks good'],
    ['a number nothing open has', () => after(REPLY), REPLY, '9.1 yes'],
    ['a number nothing open has beside one that has', () => after(REPLY), REPLY, '5.1 yes, 9.1 yes'],
    ...['both yes', 'yes both', 'yes to both', 'yes, both'].map((message) => ['"both" over three questions', () => after(THREE), THREE, message]),
    ['"both" over two asks and a question the kit did not record', () => after(PAIR_AND_HALF), PAIR_AND_HALF, 'both yes'],
    ['"both" over two asks and a qa item', pairAndQa, PAIR_AND_QA, 'both yes'],
    ['a question and an issue sharing the number', item4And10, ITEM_4_AND_10, '10 yes'],
    ['a plain item and an issue sharing the number', item4, text(ITEM_4, '- **10. The build:** green.'), '10 yes'],
    ['two questions sharing the number', () => after(TWICE), TWICE, '1.1 yes'],
    ['a plain note under the number', () => after(NOTED), NOTED, '102.1 yes'],
    ['another question the agent asked last', () => after(COMMIT), 'Shall I run the tests again?', 'yes'],
  ]) {
    test(`cases 30, 75b, 83 and 87: ${JSON.stringify(message)} goes to the model, ${what}, and grants nothing where it fails`, async () => {
      const held = passes();
      const { passes: next, calls } = await answered(held, message, { reader: DOWN, agent });
      assert.ok(calls > 0, 'the model was asked');
      // Every ask waits, one to ship with its deploy left out, since nobody read what he says of it.
      assert.deepStrictEqual([grantsOf(next), asksOf(next)], [[], asksOf(held).map((line) => line.replace(/^ship /, 'ship:no-deploy ')).sort()]);
    });
  }

  test('case 75c: a yes the model hears to one half of a filing on a named repo is a yes to both, unless he refused the other', async () => {
    const asked = '- **6.1 File it on me/there?**';
    const [filing, creation] = [/permission to file an issue/, /permission to make a new issue/];
    const message = 'yes file it on me/there, and why was it refused?';
    for (const approve of [filing, creation]) {
      assert.deepStrictEqual(await settled(after(asked), message, { approve }, asked), [['file', 'me/there'], []], String(approve));
    }
    assert.deepStrictEqual((await settled(after(asked), 'yes file it, but not on me/there', { approve: filing, refuse: creation }, asked))[0], ['file'], 'the repo refused');
  });

  test('"dont file it" takes back the whole filing, its repo too, where the model says no to the word file alone', async () => {
    const asked = '- **6.1 File it on me/there?**';
    assert.deepStrictEqual(await settled(after(asked), 'dont file it', { file: 0, no: ['file'] }, asked), [[], []]);
  });

  test('case 34: a yes beside the word itself for the same question grants one commit', async () => {
    const asked = '- **5.1 Commit the 12 files?**';
    assert.deepStrictEqual(await settled(after(asked), '5.1 yes commit', { approve: /question 5\.1\]/, commit: 1 }, asked), [['commit'], []]);
  });

  test('case 39: an answer to one item leaves the question beside it as it was', async () => {
    const held = recorded(passesOf(), [ask('5.1', 'commit', { words: 'Commit the 12 files?' }), PASS_24]);
    assert.deepStrictEqual(await settled(held, '24 looks great, nice work', { approve: /item 24\]/ }, '- **5.1 Commit the 12 files?**'), [['pass me/app#33'], ['commit 5.1 new']]);
  });

  test('case 40: an older ask is granted by a yes that names its work', async () => {
    const older = stopped(after(COMMIT), TESTS);
    assert.deepStrictEqual((await settled(older, 'yes do that commit', { ...APPROVES_ALL, commit: 1 }, TESTS))[0], ['commit']);
  });

  test('case 41: a yes with a condition after it is a yes', async () => {
    assert.deepStrictEqual(await settled(after(COMMIT), 'yes, but fix the typo first', APPROVES_ALL, COMMIT), [['commit'], []]);
  });

  test('case 46: "dont push" takes back the held commit and the push ask, and leaves the commit ask', async () => {
    const held = stopped(passesOf({ ship: 'commit' }), text('- **5.1 Commit the 12 files?**', '- **6.1 Push it?**'));
    assert.deepStrictEqual(await settled(held, 'dont push', { push: 0, no: ['push'] }, 'Commit the 12 files? Push it?'), [[], ['commit 5.1 new']]);
  });

  test('case 49: a yes to "Ship it?" is the one word ship, as his own order is', async () => {
    const asked = '- **5.1 Ship it?**';
    assert.strictEqual((await answered(after(asked), 'yes', { agent: asked })).passes.ship, 'ship');
  });

  test('case 53: a yes to "Run triage?" opens triage until his next message', async () => {
    const asked = '- **5.1 Run triage?**';
    const { passes } = await answered(after(asked), 'yes', { agent: asked });
    assert.deepStrictEqual(grantsOf(passes), ['triage'], 'after the yes');
    assert.deepStrictEqual(grantsOf((await answered(passes, 'hello there', {})).passes), [], 'after his next message');
  });

  test('case 62: the good shape is asked at choice a alone, and "yes" commits', async () => {
    const good = text(COMMIT, '  - **a. Yes, commit them** (Recommended)', '  - b. No, wait');
    assert.deepStrictEqual(asksOf(after(good)), ['commit 3.1a new'], 'the ask');
    assert.deepStrictEqual(await settled(after(good), 'yes', DOWN, good), [['commit'], []], 'the yes');
  });
});

describe('answers: every yes and no is about one item', () => {
  // Each act as a question or a qa item of the reply asks for it: its line, given its number and place, and what a yes to it grants.
  const ACT = {
    file: { line: (at, i) => `- **${at} File it on me/r${i}?**`, grants: (i) => ['file', `me/r${i}`] },
    pass: { line: (at, i) => `- **${at}. [app#${90 + i}](url) [qa]: the header overlaps on mobile:** it holds.`, grants: (i) => [`pass me/app#${90 + i}`] },
    ...Object.fromEntries(Object.entries({ commit: 'Commit the 12 files', push: 'Push it', deploy: 'Deploy to production' })
      .map(([act, words]) => [act, { line: (at) => `- **${at} ${words}?**`, grants: () => [act] }])),
  };
  // What he says of items a, b and c, its last two words beside a no to c: one the act's own, one a delay.
  const SAID = [
    (a, b, c) => `yes to all except ${c}`,
    (a, b, c) => `all but ${c}`,
    (a, b, c) => `${a} yes, ${b} yes, ${c} no`,
    (a, b, c) => `${a} and ${b} yes, ${c} no`,
    (a, b, c) => `${a} yes\n${b} yes\n${c} no`,
    (a, b, c) => `${c} no\n${b} yes\n${a} yes`,
    (a, b, c, act) => `${a} yes, ${b} yes, ${c} no dont ${act} it`,
    (a, b, c, act) => `${c} no dont ${act} it\n${a} yes\n${b} yes`,
    (a, b, c) => `${a} yes\n${c} no, not yet\n${b} yes`,
    (a, b, c) => `${a} and ${b} yes, ${c} wait on that`,
  ];

  for (const acts of [
    ...Object.keys(ACT).map((act) => [act, act, act]), ['file', 'commit', 'push'], ['pass', 'deploy', 'commit'], ['push', 'pass', 'deploy'], ['commit', 'file', 'pass'],
  ]) {
    test(`case 13: three asks, ${acts.join(', ')}: however he says yes to the first two and no to the third, those two open and the third does not`, async () => {
      const at = acts.map((act, i) => (act === 'pass' ? `6${i}` : `6${i}.1`));
      const reply = text(...acts.map((act, i) => ACT[act].line(at[i], i)));
      const held = recorded(passesOf(), acts.flatMap((act, i) => {
        if (act === 'pass') return [passAsk(at[i], 90 + i)];
        const words = ACT[act].line(at[i], i).slice(`- **${at[i]} `.length, -2);
        return [ask(at[i], act, { words }), ...(act === 'file' ? [ask(at[i], 'create', { target: `me/r${i}`, words })] : [])];
      }), { asked: acts.some((act) => act !== 'pass') });
      const line = (i) => `\\[(?:question|item) ${at[i].replace('.', '\\.')}\\]`;
      // Right for each item, with the third's word among its noes.
      const reader = { approve: new RegExp(`${line(0)}|${line(1)}`), refuse: new RegExp(line(2)), no: ['pass', 'deploy'].includes(acts[2]) ? [] : [acts[2]] };
      // One deploy is good for every ask of it, and opens every step before it too unless he turns the commit down.
      const opens = [0, 1].flatMap((i) => ACT[acts[i]].grants(i)).filter((grant, i, all) => grant !== 'deploy' || all.indexOf(grant) === i);
      const wanted = [...opens, ...(opens.includes('deploy') && acts[2] !== 'commit' ? ['ship:no-deploy'] : [])].sort();
      for (const say of SAID) {
        const message = say(...at, acts[2]);
        assert.deepStrictEqual((await settled(held, message, reader, reply))[0], wanted, message);
      }
    });
  }

  // One reply of five acts, and one of two lettered questions.
  const MIX = text('- **60.1 File it on me/a?**', '- **61.1 Commit the 12 files?**', '- **62.1 Push it?**', '- **63.1 Deploy to production?**');
  const LETTERED = text(question('5.1', 'Commit the 12 files?', 'a. Yes, commit them', 'b. Commit and push'), question('6.1', 'Deploy to production?', 'a. Yes, deploy it', 'b. Wait'));
  const QA_THREE = text(...[24, 25, 26].map((n) => `- **${n}. [app#${n + 9}](url) [qa]: the header overlaps on mobile:** it holds.`));
  const qaThree = () => recorded(passesOf(), [24, 25, 26].map((n) => passAsk(String(n), n + 9)), { asked: false });
  const BUT_63 = { approve: /question 6[012]\.1/, refuse: /question 63\.1/ };
  // The right answer to each message: what the model approves of it opens, whatever stands around it.
  for (const [message, reader, grants, reply = MIX, held = () => after(reply)] of [
    ['63.1 no the rest yes', BUT_63, ['commit', 'file', 'me/a', 'push']],
    ['yes to all 63.1 no', BUT_63, ['commit', 'file', 'me/a', 'push']],
    ['60.1 yes 61.1 yes 62.1 yes 63.1 no dont deploy', BUT_63, ['commit', 'file', 'me/a', 'push']],
    ['yes to all except 63.1\ndont deploy', { ...BUT_63, deploy: 'stay' }, ['commit', 'file', 'me/a', 'push']],
    ['61.1/62.1 yes, 63.1 no', { ...BUT_63, approve: /question 6[12]\.1/ }, ['commit', 'push']],
    ['yes 61.1 yes 62.1 no 63.1', { ...BUT_63, approve: /question 6[12]\.1/ }, ['commit', 'push']],
    ['61.1 yes what does 62.1 do?', { approve: /question 61\.1/ }, ['commit']],
    ['61.1 no problem go ahead', { approve: /question 61\.1/ }, ['commit']],
    ['5.1 y\n6.1 n', { approve: /5\.1, choice a/, refuse: /6\.1|choice b/ }, ['commit'], LETTERED],
    ['24 fix works\n26 no it loads twice', { approve: /item 24/, refuse: /item 26/ }, ['pass me/app#33'], QA_THREE, qaThree],
    ['24-26 pass, nice', { approve: /item 2[456]/ }, ['pass me/app#33', 'pass me/app#34', 'pass me/app#35'], QA_THREE, qaThree],
    ...['lgtm', 'yse', 'yes thats fine', 'yes and stop asking me', 'yes, the docs can wait'].map((message) => [message, APPROVES_ALL, ['commit'], COMMIT]),
    ['63.1 yes\ndont break the deploy this time lol', { approve: /question 63\.1/ }, ['deploy', 'ship:no-deploy']],
    ['all of them work now', { approve: /item 2[456]/ }, ['pass me/app#33', 'pass me/app#34', 'pass me/app#35'], QA_THREE, qaThree],
    ['8.1 no\n9.1 yes\n8.1 actually yes too', { approve: /question [89]\.1/ }, ['commit', 'push'], '- **8.1 Commit the 12 files?**\n- **9.1 Push it?**'],
    ['5.1 b sounds risky go with a', { approve: /5\.1, choice a/, refuse: /choice b/ }, ['commit'], LETTERED],
  ]) {
    test(`cases 16, 18 and 20: ${JSON.stringify(message)} opens what the model approves of it`, async () => {
      assert.deepStrictEqual((await settled(held(), message, reader, reply))[0], grants);
    });
  }

  test('case 15: a yes the model does not approve opens nothing, though its line is only a yes', async () => {
    for (const message of ['3.1 yes\nactually wait on that', '4.1 yes\nno', 'ask me again tomorrow:\n3.1 yes', '3.1 yes\n4.1 yes\nhold off']) {
      for (const reader of [{ refuse: /./ }, {}]) assert.deepStrictEqual((await settled(after(PAIR), message, reader, PAIR))[0], [], `${message}, ${JSON.stringify(reader)}`);
    }
  });

  const GAPS = text('- **60. The gaps:** three.', ...['a', 'b', 'c'].map((name, i) => `  - **60.${i + 1} File it on me/${name}?**`));
  const TWO = text('- **5.1 Commit the 12 files?**', '- **7.1 Commit the notes?**');
  const BOTH = '- **5.1 Commit and push the harness work now?**';
  const SHIP = text('- **1.1 Ship it?**', '- **2.1 Commit the notes?**');
  for (const [what, reply, message, reader, grants, asks] of [
    ['a no to an item of another reply', GAPS, '60 file\n52 no dont file it', { approve: /question 60\./, file: 1, no: ['file'] }, ['file', 'file', 'file', 'me/a', 'me/b', 'me/c'], []],
    ['a no to another commit', TWO, '5.1 commit it\n7.1 no dont commit that', {
      approve: /5\.1/, refuse: /7\.1/, commit: 1, no: ['commit'],
    }, ['commit'], []],
    ['a no to one of its own acts', BOTH, '5.1 yes but dont push', { approve: /git commit/, refuse: /git push/, no: ['push'] }, ['commit'], []],
    ['a no to its item and a yes to it', GAPS, '60 no but 60.1 yes, and why three?', { approve: /60\.1/, refuse: /60\.[23]/ }, ['file', 'me/a'], []],
    ['a no to the deploy on another item\'s line', SHIP, '1.1 yes\n2.1 no, dont deploy that', { approve: /1\.1/, refuse: /2\.1/ }, ['ship'], []],
    ['a no to the deploy with no item, on the items\' own line', SHIP, 'ship it. 1 yes, 2 no, dont deploy', { approve: /1\.1/, refuse: /2\.1/, deploy: 'stay' }, ['ship:no-deploy'], []],
    ['a no to the deploy the model heard', SHIP, '1.1 yes but dont deploy\n2.1 no', { approve: /1\.1/, refuse: /2\.1/, deploy: 'stay' }, ['ship:no-deploy'], []],
    ['a no to the deploy the model heard, approving the deploy too', PAIR, 'yes but dont deploy', { ...APPROVES_ALL, deploy: 'stay' }, ['commit'], []],
    ['a no to the deploy the model heard, approving it as the lower choice too', question('5.1', 'What next?', 'a. Deploy to production', 'b. Commit the 12 files'), '5.1 b but dont deploy', { ...APPROVES_ALL, deploy: 'stay' }, ['commit'], []],
  ]) {
    test(`case 12: ${what}: ${JSON.stringify(message)}`, async () => {
      assert.deepStrictEqual(await settled(after(reply), message, reader, reply), [grants, asks]);
    });
  }

  test('a no to the deploy beside an item he passes takes it from the ship he gave before, and nothing else', async () => {
    const held = recorded(passesOf({ ship: 'commit\nship' }), [PASS_24], { asked: false });
    assert.deepStrictEqual((await settled(held, '24 pass, dont deploy yet', { approve: /item 24/, pass: 1, deploy: 'stay' }, ''))[0], ['commit', 'pass me/app#33', 'ship:no-deploy']);
  });
});

describe('answers: a yes he gave that nothing used yet', () => {
  test('case 19: a no beside it goes to the model, which alone is told of that yes; a yes beside it is settled as ever', async () => {
    const reply = text('- **7. The release:** ready.', '  - **7.1 Commit the 12 files?**', '  - **7.2 Push it?**', '- **8.1 Deploy to production?**');
    const open = (await openIn(after(reply))).map((entry) => (entry.act === 'commit' ? { ...entry, line: 'commit', when: '-', isGrant: true } : entry));
    const { shortAnswer } = mods('answers');
    for (const message of ['7 no', 'all no', 'everything no', '7.2 no', 'all yes but 7']) assert.strictEqual(shortAnswer(message, open, reply), null, message);
    assert.deepStrictEqual(shortAnswer('7.2 yes', open, reply).approved, open.filter(({ act }) => act === 'push').map(({ line }) => line));
  });
});

describe('answers: with nothing of the agent\'s open', () => {
  test('case 45: his own orders grant as they did', async () => {
    const table = [['commit', DOWN, ['commit']], ['ship it', { ship: 1 }, ['ship']], ['file 7 and 9', { file: 2, issue: 0 }, ['file', 'file']]];
    for (const [message, reader, wanted] of table) assert.deepStrictEqual(await settled(passesOf(), message, reader, ''), [wanted, []], message);
  });

  test('case 48: an ask line of the old shape is gone after his next message and granted nothing', async () => {
    const { passes } = await answered(passesOf({ repos: 'ask me/there file the ruling' }), 'yes', { reader: APPROVES_ALL });
    assert.strictEqual(passes.repos || null, null);
  });
});
