// Tests for hooks/mods/asks.js: asksIn(reply), the permissions a final reply asks the owner for, each ask its number,
// its act and its target as written, and none for words that are no plain request; unreadQuestions(reply), the questions
// naming an act that match leaves to the model (./ask-reader.test.js); itemsIn(reply), its numbered items; and askLine and
// askOf, the line a pass holds one as. What a reply's asks do to the passes (asksText in hooks/mods/owner-pass.js, through askEdits) is here too, over the
// passes of test/lib/asks-world.js. The owner's answer: ./answers.test.js; the stop itself: test/mods/owner-asks.test.ts;
// the docs' own examples: test/docs/permission-examples.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { issueLink } = require('../lib/mod-fixtures.mjs');
const {
  question, NOT_ORDERS, asQuestion, asChoice, REQUESTS, passesOf, stopped, asksOf, answered, grantsOf,
} = require('../lib/asks-world');

const text = (...lines) => lines.join('\n');
const asksIn = (reply) => mods('asks').asksIn(reply);

/** The reply's asks as `<act> <at>`, sorted, `-` for no number. */
const askedFor = (reply) => asksIn(reply).asks.map(({ act, at }) => `${act} ${at || '-'}`).sort();

/** The reply's one ask of `act`. */
const askFor = (reply, act) => {
  const asks = asksIn(reply).asks.filter((ask) => ask.act === act);
  assert.strictEqual(asks.length, 1, `one ${act} ask in ${JSON.stringify(reply)}, got: ${JSON.stringify(asksIn(reply).asks)}`);
  return asks[0];
};

const FILES = question('5.1', 'Commit the 12 files?', 'a. Commit the 12 files', 'b. Commit and push', 'c. Ship it', 'd. Wait');
const HALF = 'Commit the harness half and leave the newsletter?';

describe('asks: asksIn, what a reply asks for', () => {
  const TABLE = [
    ['case 1: a commit with no push, as item 102', '- **102. Want me to commit the 40 staged files on main, with no push?**', ['commit 102']],
    ['case 2: each choice asks for the acts it names, and the one that waits for none', FILES, ['commit 5.1a', 'commit 5.1b', 'push 5.1b', 'ship 5.1c']],
    ['case 3: a choice opening with Yes takes the question\'s own act', question('7.1', 'Commit the staged files?', 'a. Yes', 'b. Yes, and push'), ['commit 7.1a', 'commit 7.1b', 'push 7.1b']],
    ['case 4: choices that neither say yes nor order an act leave the question asking for nothing', question('7.1', 'Commit the 12 files?', 'a. All of them', 'b. Only src'), []],
    ['case 5: a question about the commit hook', '- **1. Should the docs name the commit hook?**', []],
    ['case 5: a fix to the deploy script', '- **1. Shall I fix the deploy script\'s log line?**', []],
    ['case 5: which commit', '- **1. Which commit broke it?**', []],
    ['case 5: a choice that commits later', question('1.1', 'Run the tests first?', 'a. Yes, run them', 'b. No, commit later'), []],
    ['case 5: a choice that says not to commit', question('1.1', 'Run the tests first?', 'a. No, don\'t commit', 'b. Yes, run them'), []],
    ['cases 6 and 85: a No choice asks for the act it orders, under a question about leaving that act', question('8.1', 'Leave the commit for now?', 'a. Yes, leave it', 'b. No, commit now'), ['commit 8.1b']],
    ['case 85: a No choice that files, under a question about leaving it unfiled', question('8.1', 'Leave it unfiled?', 'a. Yes, leave it', 'b. No, file it'), ['file 8.1b']],
    ['case 85: a No choice that ships, under a question about leaving another thing', question('8.1', 'Leave the old icon?', 'a. Yes, leave it', 'b. No, ship it'), []],
    ['case 7: a question inside a code fence', text('```text', '- **1. Commit now?**', '```'), []],
    ['case 7: a question inside a quoted block', '> Commit now?', []],
    ['case 7: the owner\'s own question restated', '- **1. Commit now?**: yes, once the tests pass.', []],
    ['case 8: a deploy', '- **2.1 Deploy to production?**', ['deploy 2.1']],
    ['case 9: a filing on another repo is a filing and a creation', '- **3.1 File it on me/there?**', ['create 3.1', 'file 3.1']],
    ['a repo in backticks is the repo', '- **3.1 File it on `me/there`?**', ['create 3.1', 'file 3.1']],
    ['case 11: an item at qa asks for its pass', `- **24. ${issueLink('me/app', 33)} [qa]: the header overlaps on mobile:** it holds at every width now.`, ['pass 24']],
    ['case 11: an item at specced asks for nothing', `- **24. ${issueLink('me/app', 33)} [specced]: the header overlaps on mobile:** its Spec is written.`, []],
    ['case 12: "make" with no repo', '- **1. Make the header smaller?**', []],
    ['case 12: "publish" with no dashboard', '- **1. Publish the package?**', []],
    ['case 12: "raise" with no setting', '- **1. Raise the limit?**', []],
    ['case 13: agent:ok is never an ask', `- **1. Add agent:ok to ${issueLink('me/app', 5)}?**`, []],
    ['case 69: a deploy question whose choices stay and wait', question('4.1', 'Deploy to production?', 'a. Stay on staging', 'b. Today'), []],
    ['case 69: a push question whose choice a holds it', question('4.1', 'Push it?', 'a. Hold it until Monday'), []],
    ...['Watch the video, then say pass and ship', 'You review the diff and commit it', 'Let the other chat finish and push'].flatMap((words) => [
      [`case 70: an act after another verb, as choice a.: ${words}`, question('4.1', 'What next?', `a. ${words}`, 'b. Stop here'), []],
      [`case 70: an act after another verb, as a bare question: ${words}`, `- **4.1 ${words}?**`, []],
    ]),
    ['case 71: the owner\'s own question answered on its line, a real one after it', text('- **1. Can I ship now?** Not yet, the checks are red.', '- **2.1 Commit the 12 files?**'), ['commit 2.1']],
    ['case 71: a held order quoted under its token', '- [Held order 1: held] should i push it now?', []],
    ['case 72: a question quoted inside a sentence', 'The next reply will put "Commit it now?" to you.', []],
    ['case 72: a question in curly quotes', 'The rule says \u201cShip it?\u201d is your whole word for it.', []],
    ['a question inside an inline code span', 'The skill shows `Commit it now?` as its example.', []],
    ['a question inside an indented block', text('The skill shows this example:', '', '    Commit it now?', '', 'It is the good shape.'), []],
    ['case 73: the recommended choice is not a.', text('- **4.1 Commit the 12 files?**', '  - a. Yes, commit them', '  - **b. Yes, and push** (Recommended)'), []],
    ['an unnumbered question is asked under no number', 'The files are staged. Commit the 12 files?', ['commit -']],
  ];
  for (const [name, reply, wanted] of TABLE) {
    test(name, () => assert.deepStrictEqual(askedFor(reply), wanted));
  }

  test('cases 9, 10 and 12: each ask carries its target as written, and "3 issues" three grants', () => {
    const table = [
      ['create', 'File it on me/there?', /^me\/there$/],
      ['create', 'File it on `me/there`?', /^me\/there$/],
      ['create', 'Open a pull request on acme/list?', /^acme\/list$/],
      ['go', 'Go on batch 2?', /2$/],
      ['go', `Build ${issueLink('me/app', 12)} now?`, /app(#|\/issues\/)12/],
      ['repo', 'Create the private repo me/list?', /^me\/list$/],
      ['enable', 'Enable workkit here?', /here/],
      ['reply', `Post this reply on ${issueLink('me/app', 12)}?`, /app(#|\/issues\/)12/],
      ['cap', 'Raise batch.maxSize to 60?', /^batch\.maxSize$/],
    ];
    for (const [act, asked, target] of table) {
      const ask = askFor(`- **4.1 ${asked}**`, act);
      assert.match(String(ask.target), target, `the target of ${JSON.stringify(asked)}`);
      assert.strictEqual(ask.count, 1, `one grant for ${JSON.stringify(asked)}`);
    }
    askFor('- **4.1 Publish the dashboard?**', 'site');
    for (const act of ['file', 'create']) assert.strictEqual(askFor('- **4.1 File 3 issues on me/there?**', act).count, 3, `the ${act} count of three issues`);
  });

  test('case 7: "Commit and push app and site?" is worth two commits and two pushes, one for each repo, and "yes" opens all four', async () => {
    const reply = '- **4.1 Commit and push app and site?**';
    const worth = (act) => asksIn(reply).asks.filter((ask) => ask.act === act).reduce((sum, { count }) => sum + count, 0);
    assert.deepStrictEqual(['commit', 'push'].map(worth), [2, 2], 'the commits and the pushes asked for');
    const { passes } = await answered(stopped(passesOf(), reply), 'yes', { agent: reply });
    assert.deepStrictEqual(grantsOf(passes), ['commit', 'commit', 'push', 'push'], 'what yes opens');
  });

  test('case 11: a qa line is no question, so it ages no other ask; a question beside it is one', () => {
    const item = `- **24. ${issueLink('me/app', 33)} [qa]: the header overlaps on mobile:** it holds at every width now.`;
    assert.strictEqual(asksIn(item).asked, false, 'the item alone');
    assert.strictEqual(asksIn(text(item, FILES)).asked, true, 'the item beside a question');
  });
});

describe('asks: a request is read whole, or it is none', () => {
  for (const words of NOT_ORDERS) {
    test(`case 67: no ask, as a question or as choice a.: ${words}`, () => {
      for (const reply of [asQuestion(words), asChoice(words)]) assert.deepStrictEqual(askedFor(reply), [], reply);
    });
  }

  for (const [choice, ruledOut] of [
    ['Yes, commit but do not push', /./], ['Yes, but only commit', /./], ['Yes, without the push', /^push/],
  ]) {
    test(`case 68: "${choice}" asks for nothing it rules out`, () => {
      const asked = askedFor(question('4.1', 'Commit and push?', `a. ${choice}`, 'b. No, wait'));
      assert.deepStrictEqual(asked.filter((ask) => ruledOut.test(ask)), []);
    });
  }

  for (const [reply, wanted] of REQUESTS) {
    test(`case 74: an ask: ${reply.split('\n').slice(0, 2).join(' ')}`, () => assert.deepStrictEqual(askedFor(reply), wanted));
  }

  const SHAPES = [
    ['case 68: a yes that names one of the question\'s two acts asks for that one alone', question('4.1', 'Commit and push?', 'a. Yes, commit them', 'b. No, wait'), ['commit 4.1a']],
    ['two acts, each with its own object and ending', '- **4.1 Commit the 12 files and push them to main?**', ['commit 4.1', 'push 4.1']],
    ['case 74b: a sentence after the order adds no act', asChoice('Commit the 12 files. That also releases the commit already waiting.'), ['commit 4.1a']],
    ['case 74b: a sentence after the order that holds back another act', asChoice('Commit the 12 files. The push waits for Monday'), ['commit 4.1a']],
    ['case 74b: a sentence after the order that says no to an act of it', asChoice('Commit and push. Leave the push for tomorrow.'), []],
    ['a yes alone under a question that is no ask', question('4.1', HALF, 'a. Yes', 'b. No, wait'), []],
    ['a yes with its act under a question that is no ask', question('4.1', HALF, 'a. Yes, push it', 'b. No, wait'), []],
  ];
  for (const [name, reply, wanted] of SHAPES) test(name, () => assert.deepStrictEqual(askedFor(reply), wanted));
});

describe('asks: what stands around a request, and the nearest one that stays an ask', () => {
  /** A question whose recommended choice carries its tag inside its own words. */
  const tagged = (choice) => `- **4.1 What next?**\n  - a. ${choice}\n  - b. Stop here`;
  /** "<asked>" with "a. <choice>" under it. */
  const under = (asked, choice) => question('4.1', asked, `a. ${choice}`, 'b. No, wait');

  const AROUND = [
    ['80', '- **4.1 Once CI is green, shall I ship it?**', []],
    ['80', '- **4.1 If you pass 24, shall I deploy?**', []],
    ['80', '- **4.1 With CI red, should I push?**', []],
    ['80', '- **1.1 Next week:** Deploy to production?', []],
    ['80', '- **5. Once CI is green:** Shall I ship it?', []],
    ['80', '- **4.1 So, shall I ship it?**', ['ship 4.1']],
    ['80', '- **4.1 Ok, should I push?**', ['push 4.1']],
    ['80', '- **3.1 The commit:** Commit the 12 files?', ['commit 3.1']],
    ['81', tagged('Deploy (Recommended) to staging'), []],
    ['81', tagged('Ship it (Recommended), once CI is green'), []],
    ['81', tagged('Commit and push (Recommended) after you pass 24'), []],
    ['81', tagged('Commit and push (Recommended)'), ['commit 4.1a', 'push 4.1a']],
    ['81', tagged('Ship it (Recommended). Every check is green.'), ['ship 4.1a']],
    ['84', under('Deploy to production?', 'Yes, the staging site'), []],
    ['84', under('Ship it?', 'Yes, this week'), []],
    ['84', under('Push it?', 'Yes, the draft'), []],
    ['84', under('Ship it?', 'Yes, now'), ['ship 4.1a']],
    ['84', under('Commit the 4 files?', 'Yes, all 4'), ['commit 4.1a']],
    ['85', under('What should the button say?', 'Ship it'), []],
    ['85', under('Which step should the docs cover first?', 'Deploy'), []],
    ['85', under('Which type label fits?', 'Release'), []],
    ['85', under('What next?', 'Ship'), ['ship 4.1a']],
    ['85', under('What should I do?', 'Commit the 12 files'), ['commit 4.1a']],
    ['85', under('Which step should run?', 'Deploy'), ['deploy 4.1a']],
    ['86', '- **4.1 Commit it?** No, I would wait for CI.', []],
    ['86', 'Should I push it? I already did.', []],
    ['86', 'Ship it? Only once CI is green.', []],
    ['86', under('What next?', 'Ship it. Only once CI is green.'), []],
    ['86', under('Deploy it?', 'Yes. To staging, not production'), []],
    ['86', under('What next?', 'Commit it. The push waits for your word.'), ['commit 4.1a']],
    ['86', '- **4.1 Commit it?** The 12 files are staged.', ['commit 4.1']],
    ['89', '- **4.1 Commit batch 13 now?**', ['commit 4.1']],
    ['89', '- **4.1 Commit batches 7 to 10, with no push?**', ['commit 4.1']],
    ['89', '- **4.1 Commit and push batch 3?**', ['commit 4.1', 'push 4.1']],
    ['89', '- **4.1 Commit the 12 files as code only?**', ['commit 4.1']],
    ['91', under('What next?', 'Commit and push. The push needs your word.'), []],
    ['91', under('Deploy to production?', 'Yes. The staging site first.'), []],
    ['91', under('Commit and push?', 'Yes. The commit only.'), []],
    ['91', under('Commit and push?', 'Yes. CI is green.'), ['commit 4.1a', 'push 4.1a']],
    ['91', '- **4.1 Commit the 12 files?** CI is green.', ['commit 4.1']],
    ['91', under('Commit the 12 files?', 'Yes, commit them. You passed 24 and 25.'), ['commit 4.1a']],
    ['91', under('What next?', 'Ship it. Tests pass.'), ['ship 4.1a']],
    ['91', under('Commit and push?', 'Yes, the commit'), []],
    ['91', under('Commit and push?', 'Yes, please'), ['commit 4.1a', 'push 4.1a']],
    ['91', under('Should I label the button Commit or Push?', 'Commit'), []],
    ['91', under('When should we run the tests?', 'Commit'), []],
    ['91', under('Should I hide one of the buttons?', 'Deploy'), []],
    ['91', under('What should I do with the label?', 'Release'), []],
    ['91', under('What now?', 'Commit the 12 files'), ['commit 4.1a']],
    ['91', under('What should happen to the image fix now?', 'Commit it'), ['commit 4.1a']],
    ['91', question('4.1', 'Should I leave them alone for now?', 'a. Yes, leave them', 'b. No, commit them now'), ['commit 4.1b']],
    ['91', '- **3.1 The newsletter:** Commit the 12 files?', ['commit 3.1']],
    ['91', '- **5. After CI is green:**\n  - **5.1 Ship it?**', []],
    ['91', '- **5. The release:**\n  - **5.1 Ship it?**', ['ship 5.1']],
    ['91', '### Tomorrow\n- **5.1 Deploy to production?**', []],
    ['91', '### The site\n- **5.1 Deploy to production?**', ['deploy 5.1']],
  ];
  for (const [name, reply, wanted] of AROUND) {
    test(`case ${name}: ${wanted.length ? 'an ask' : 'no ask'}: ${reply.split('\n').slice(0, 2).join(' ')}`, () => assert.deepStrictEqual(askedFor(reply), wanted));
  }

  for (const [act, asked, verb] of [
    ['site', 'Publish the dashboard?', 'publish'], ['enable', 'Enable workkit here?', 'enable'], ['repo', 'Create the private repo me/list?', 'create'],
    ['reply', `Post this reply on ${issueLink('me/app', 12)}?`, 'post'], ['cap', 'Raise batch.maxSize to 60?', 'raise'], ['triage', 'Run triage?', 'run'],
    ['go', 'Start batch 2?', 'start'], ['create', 'Open a pull request on me/there?', 'open'],
  ]) {
    test(`"Yes, ${verb} it" under "${asked}" asks for that act on the question's own target`, () => {
      assert.deepStrictEqual(askedFor(under(asked, `Yes, ${verb} it`)), [`${act} 4.1a`]);
      assert.strictEqual(askFor(under(asked, `Yes, ${verb} it`), act).target, askFor(`- **4.1 ${asked}**`, act).target);
    });
  }

  test('"Yes, publish it later" asks for nothing', () => {
    assert.deepStrictEqual(askedFor(under('Publish the dashboard?', 'Yes, publish it later')), []);
  });

  for (const [name, reply, count] of [
    ['82', '- **4.1 File the 5 findings as one issue?**', 1],
    ['82', under('File the 2 findings?', 'Yes, file one issue for both'), 1],
    ['82', '- **4.1 File 5 issues?**', 5],
    ['89', under('File the 4 findings?', 'Yes, file all 4'), 4],
    ['91', '- **4.1 File the 9 gaps as 3 issues?**', 3],
    ['91', under('File the 15 findings?', 'Yes, file all 15'), 15],
    ['91', '- **4.1 File the step 7 finding?**', 1],
  ]) {
    test(`case ${name}: worth ${count}: ${reply.split('\n').slice(0, 2).join(' ')}`, () => assert.strictEqual(askFor(reply, 'file').count, count));
  }

  for (const [reply, count] of [
    [under('File the 4 findings on me/workkit?', 'Yes, file them as one issue'), 1],
    ['- **4.1 File the 4 findings on me/workkit?**', 4],
  ]) {
    test(`case 91: a filing and its repo are each worth ${count}: ${reply.split('\n').slice(0, 2).join(' ')}`, () => {
      assert.deepStrictEqual(['file', 'create'].map((act) => askFor(reply, act).count), [count, count]);
    });
  }
});

describe('asks: a ship that leaves its deploy out', () => {
  const under = (asked, ...choices) => question('4.1', asked, ...choices);
  const OUT = 'Ship it without the deploy?';

  const LEAVES = [
    ...[OUT, 'Ship it with no deploy?', 'Ship it without deploying?', 'Ship it with no deployments?', 'Ship it without pushing to production?']
      .map((asked) => [`- **4.1 ${asked}**`, ['ship:no-deploy 4.1']]),
    [under(OUT, 'a. Yes', 'b. No, wait'), ['ship:no-deploy 4.1a']],
    [under(OUT, 'a. Yes, ship it', 'b. Ship and deploy'), ['deploy 4.1b', 'ship 4.1b', 'ship:no-deploy 4.1a']],
    [under('Ship it?', 'a. Yes', 'b. Yes, without the deploy'), ['ship 4.1a', 'ship:no-deploy 4.1b']],
    [under('Ship and deploy?', 'a. Yes', 'b. Ship only'), ['deploy 4.1a', 'ship 4.1a', 'ship:no-deploy 4.1b']],
    // The deploy a sibling choice or the question offers is one the picked ship leaves.
    [under('What next?', 'a. Ship it and deploy', 'b. Ship it', 'c. Wait'), ['deploy 4.1a', 'ship 4.1a', 'ship:no-deploy 4.1b']],
    [under('What next?', 'a. Commit and push', 'b. Ship it', 'c. Deploy'), ['commit 4.1a', 'deploy 4.1c', 'push 4.1a', 'ship:no-deploy 4.1b']],
    [under('Deploy?', 'a. Yes, deploy', 'b. No, ship it', 'c. Wait'), ['deploy 4.1a', 'ship:no-deploy 4.1b']],
    // One a sibling leaves out is one it runs.
    [under('What next?', 'a. Ship it', 'b. Ship it without the deploy'), ['ship 4.1a', 'ship:no-deploy 4.1b']],
  ];
  for (const [reply, wanted] of LEAVES) {
    test(`an ask: ${reply.split('\n').join(' ')}`, () => assert.deepStrictEqual(askedFor(reply), wanted));
  }

  test('his yes to one opens every stage but the deploy, a deploy he gave before taken back; so does a ship he says in answer to it, where the reader names no ask, and his yes to a ship and to a deploy opens both', async () => {
    const opened = async (reply, message, { held = '', reader } = {}) => grantsOf((await answered(stopped(passesOf({ ship: held }), reply), message, { agent: reply, reader })).passes);
    assert.deepStrictEqual(await opened(`- **4.1 ${OUT}**`, 'yes'), ['ship:no-deploy'], 'yes');
    assert.deepStrictEqual(await opened(`- **4.1 ${OUT}**`, 'yes', { held: 'deploy' }), ['ship:no-deploy'], 'yes, over a held deploy');
    for (const approve of [null, /question 4\.1/]) {
      assert.deepStrictEqual(await opened(`- **4.1 ${OUT}**`, 'yes ship it', { reader: { ship: 1, approve } }), ['ship:no-deploy'], `"yes ship it", the reader approving ${approve}`);
    }
    assert.deepStrictEqual(await opened(`- **4.1 ${OUT}**`, 'yes ship it, and deploy', { reader: { ship: 1, deploy: 'go', approve: /question 4\.1/ } }), ['deploy', 'ship:no-deploy'], 'a deploy of his own beside it');
    assert.deepStrictEqual(await opened(`- **4.1 ${OUT}**\n- **5.1 Deploy to production?**`, 'yes'), ['deploy', 'ship:no-deploy'], 'a yes to both questions');
    assert.deepStrictEqual(await opened(`- **4.1 ${OUT}**`, 'no, ship it all', { reader: { ship: 1, refuse: /question 4\.1/ } }), ['ship'], 'a no to leaving it out, and a ship');
  });

  test('a question left waiting stays waiting: "4.1 yes" to a ship without the deploy leaves the ask to deploy beside it', async () => {
    const reply = `- **4.1 ${OUT}**\n- **5.1 Deploy to production?**`;
    const { passes } = await answered(stopped(passesOf(), reply), '4.1 yes', { agent: reply });
    assert.deepStrictEqual([grantsOf(passes), asksOf(passes)], [['ship:no-deploy'], ['deploy 5.1 new']]);
  });

  test('a yes to another question while one to ship without the deploy waits: the ship it opens leaves the deploy out, and choosing a whole ship over it opens both', async () => {
    const opened = async (reply, message) => grantsOf((await answered(stopped(passesOf(), reply), message, { agent: reply })).passes);
    assert.deepStrictEqual(await opened(`- **4.1 ${OUT}**\n- **5.1 Ship it?**`, '5.1 yes'), ['ship:no-deploy'], 'the other question');
    assert.deepStrictEqual(await opened(under('What next?', `a. ${OUT.replace('?', '')}`, 'b. Ship it'), '4.1 b'), ['ship'], 'the other choice');
  });

  for (const reply of [
    '- **4.1 Ship it?** The deploy waits for Monday.',
    '- **5. The release:** 3.2 is ready, its deploy waits.\n  - **5.1 Ship it?**',
    under('What next?', 'a. Ship it. The deployment stays yours to run.', 'b. Wait'),
    '- **4.1 Ship it? Production stays as it is.**',
    '- **4.1 Ship it? Nothing goes live.**',
    '- **5. The release:** the live site stays as it is until Monday.\n  - **5.1 Ship it?**',
    under('What next?', 'a. Ship it. Production stays as it is.', 'b. Wait'),
    under('What next?', 'a. Ship it', 'b. Ship everything, the deploy included'),
  ]) {
    test(`words around a ship that name the deploy or production leave the question to the model: ${reply.split('\n').join(' ')}`, () => {
      assert.deepStrictEqual([askedFor(reply), mods('asks').unreadQuestions(reply).length], [[], 1]);
    });
  }
});

describe('asks: unreadQuestions, what the plain match leaves to the model', () => {
  const unread = (reply) => mods('asks').unreadQuestions(reply);

  test('case 1: a question in another wording is left with its number, its words, its choices and the item over it', () => {
    const [asked, ...more] = unread(text('- **6. The parser bug:** it belongs to `me/parser`.', '  - **6.1 May I file it there?**', '    - a. Yes', '    - b. No'));
    assert.deepStrictEqual(more, [], 'one question');
    assert.deepStrictEqual([asked.at, asked.words, asked.choices], ['6.1', 'May I file it there?', [{ letter: 'a', words: 'Yes' }, { letter: 'b', words: 'No' }]]);
    assert.ok(asked.item.includes('me/parser'), `the item's text, got: ${asked.item}`);
  });

  test('case 1: a question with no choices is left with none', () => {
    assert.deepStrictEqual(unread(`- **4.1 ${HALF}**`).map(({ at, words, choices }) => [at, words, choices]), [['4.1', HALF, []]]);
  });

  test('one choice the plain match recorded and one it did not: the question is left whole', () => {
    const half = question('4.1', 'Commit the 12 files?', 'a. Yes, commit them', 'b. Commit the harness half and leave the newsletter', 'c. No, wait');
    assert.deepStrictEqual(unread(half).map(({ at, choices }) => [at, choices.map(({ letter }) => letter)]), [['4.1', ['a', 'b', 'c']]]);
  });

  for (const reply of [FILES, ...REQUESTS.map(([asked]) => asked)]) {
    test(`case 5: every choice that names an act is recorded, so nothing is left: ${reply.split('\n').slice(0, 2).join(' ')}`, () => {
      assert.deepStrictEqual(unread(reply), []);
    });
  }

  for (const [name, reply] of [
    ['a question that names no act', '- **4.1 Shall I rename the header?**'],
    ['a question inside a code fence', text('```text', `- **1. ${HALF}**`, '```')],
    ['a question inside a quoted block', `> ${HALF}`],
    ['a question inside a code span', `The skill shows \`${HALF}\` as its example.`],
    ['a question in quotation marks', `The rule says "${HALF}" is no plain request.`],
    ['the owner\'s own question with its answer', '- **1. Can I ship it once CI is green?** Not yet, the checks are red.'],
    ['a held order under its token', '- [Held order 1: held] should i push it once CI is green?'],
  ]) {
    test(`${name} is not left to the model`, () => assert.deepStrictEqual(unread(reply), []));
  }
});

describe('asks: itemsIn, the items of a reply his order can name', () => {
  test('an item by its whole number gives its words and those nested under it, never a question it asks; one that opens with an issue\'s link and a bullet with no number give none', () => {
    const [upload, menu, ...more] = mods('asks').itemsIn(text(
      '- **81. The upload:** in acme-web, it keeps the old name.',
      '  - The log there names each file twice.',
      '- **82. The menu:** in parser, it closes on scroll.',
      '  - **82.1 File it on me/parser?**',
      `- **83. ${issueLink('me/acme-web', 5)} [inbox]: the logo is blurry:** it is drawn twice.`,
      '- The footer: in acme-web, it overlaps.',
    ));
    assert.deepStrictEqual([upload.number, menu, more], ['81', { number: '82', words: 'The menu: in parser, it closes on scroll.' }, []]);
    for (const words of ['The upload: in acme-web, it keeps the old name.', 'The log there names each file twice.']) {
      assert.ok(upload.words.includes(words), `item 81's ${JSON.stringify(words)}, got: ${upload.words}`);
    }
  });
});

describe('asks: itemsIn, one item for each number', () => {
  const UPLOAD = '- **1. The upload:** in acme-web, it keeps the old name.';
  const UPLOADED = 'The upload: in acme-web, it keeps the old name.';
  const DATE = '- **2. The date:** it is wrong. To see it:';

  for (const [what, reply, wanted, numbers] of [
    ['two lists: the last item 1 counts, and the first list\'s item 2, which no later one replaces', text('The plan:', '', '1. Read how parser does it.', '2. Fix it here.', '', 'Findings:', '', UPLOAD), UPLOADED, ['1', '2']],
    ['the last item 1 names no repo: the earlier one, which does, is gone', text('1. Read how parser does it.', '', 'Findings:', '', '- **1. The upload:** it keeps the old name.'), 'The upload: it keeps the old name.', ['1']],
    ['steps numbered under item 2 are no items', text(UPLOAD, DATE, '  1. Open the page.', '  2. Pick a day.'), UPLOADED, ['1', '2']],
    ['an item under a bullet with no number is one', text('- Findings:', `  ${UPLOAD}`), UPLOADED, ['1']],
  ]) {
    test(`case 34: ${what}`, () => {
      const items = mods('asks').itemsIn(reply);
      assert.deepStrictEqual(items.map(({ number }) => number).toSorted(), numbers);
      assert.strictEqual(items.find(({ number }) => number === '1').words, wanted);
    });
  }
});

describe('asks: the line a pass holds an ask as', () => {
  const ASK = {
    at: '5.1b', act: 'create', target: 'me/there', count: 3, words: 'File 3 issues on me/there? b. Yes, all three',
  };
  const LINE = 'ask new 5.1b create me/there 3 File 3 issues on me/there? b. Yes, all three';

  test('askLine writes when, number, act, target, count and words, and askOf reads them back', () => {
    const { askLine, askOf } = mods('asks');
    assert.strictEqual(askLine(ASK, 'new'), LINE);
    const { when, ...read } = askOf(LINE);
    assert.strictEqual(when, 'new', 'when it was asked');
    for (const [key, value] of Object.entries(ASK)) assert.strictEqual(read[key], value, key);
  });

  test('askOf gives null for a grant, a word and the line\'s old shape', () => {
    for (const line of ['commit', 'me/there', 'pass me/app#33', 'ask me/there file the ruling']) assert.strictEqual(mods('asks').askOf(line), null, line);
  });

  test('a question with a choice of many words is one line, its words at most 300 characters', () => {
    const long = question('5.1', 'Commit the 12 files?', `a. Yes, commit them. ${'Each one is proved by its own suite. '.repeat(12).trim()}`, 'b. No, wait');
    const [line, ...rest] = (stopped(passesOf(), long).ship ?? '').split('\n');
    assert.deepStrictEqual(rest, [], 'one line');
    const words = line.split(' ').slice(6).join(' ');
    assert.ok(words.startsWith('Commit the 12 files?'), `the question's own words, got: ${words}`);
    assert.strictEqual(words.length <= 300, true, `held to 300 characters, got ${words.length}`);
  });
});

describe('asks: what a reply does to the asks already held', () => {
  const COMMIT = question('5.1', 'Commit the 12 files?', 'a. Yes, commit them', 'b. No, wait');
  const held = () => stopped(passesOf(), COMMIT);

  test('case 15: the same reply stopped twice holds one line', () => {
    assert.deepStrictEqual(asksOf(stopped(held(), COMMIT)), ['commit 5.1a new']);
  });

  test('case 16: a later reply asking to commit again replaces the ask with its own number', () => {
    assert.deepStrictEqual(asksOf(stopped(held(), '- **9.1 Commit the 12 files now?**')), ['commit 9.1 new']);
  });

  test('case 16: the same create question in the same words is one ask, in other words a second', () => {
    const filed = stopped(passesOf(), '- **3.1 File it on me/there?**');
    const creates = (passes) => asksOf(passes).filter((line) => line.startsWith('create'));
    assert.deepStrictEqual(creates(stopped(filed, '- **6.1 File it on me/there?**')), ['create 6.1 new'], 'the same words');
    assert.deepStrictEqual(creates(stopped(filed, '- **6.1 File these 2 issues on me/there?**')), ['create 3.1 old', 'create 6.1 new'], 'another question');
  });

  test('one reply asking "File it?" of two findings holds an ask for each', () => {
    const two = text('- **6. The guard bug:** it refuses a valid grant.', '  - **6.1 File it?**', '- **7. The docs gap:** a step is missing.', '  - **7.1 File it?**');
    assert.deepStrictEqual(asksOf(stopped(passesOf(), two)), ['file 6.1 new', 'file 7.1 new']);
  });

  test('case 17: a reply that asks any question turns a held ask old; one that asks none, or holds only a qa item, leaves it new', () => {
    assert.deepStrictEqual(asksOf(stopped(held(), 'Shall I run the tests?')), ['commit 5.1a old'], 'a question with no number');
    assert.deepStrictEqual(asksOf(stopped(held(), 'The tests are running.')), ['commit 5.1a new'], 'a status line');
    const item = `- **24. ${issueLink('me/app', 33)} [qa]: the header overlaps on mobile:** it holds at every width now.`;
    assert.strictEqual(asksOf(stopped(held(), item)).find((line) => line.startsWith('commit'))?.endsWith(' new'), true, 'a qa item alone');
  });

  test('case 18: a later reply that gives the item\'s number to something else takes the number off a held ask, and one that does not leaves it', () => {
    assert.deepStrictEqual(asksOf(stopped(held(), '- **5. The tests:** all green.')), ['commit - new'], 'its item 5 is another thing');
    assert.deepStrictEqual(asksOf(stopped(held(), '- **1. The tests:** all green.')), ['commit 5.1a new'], 'its one item is 1');
    assert.deepStrictEqual(asksOf(stopped(held(), 'All green.')), ['commit 5.1a new'], 'a reply with no numbers');
  });

  test('case 24: asks at 11.1 and 18.1 keep their numbers over two replies of answers numbered 1 to 3, and a later item 11 takes the first one\'s alone', () => {
    const both = stopped(passesOf(), '- **11.1 File it on me/there?**\n- **18.1 Push the commit?**');
    const answers = text('- **1. Is it green?** Yes.', '- **2. Which one?** The first.', '- **3. Since when?** Today.');
    const later = stopped(stopped(both, answers), answers);
    assert.deepStrictEqual(asksOf(later), ['create 11.1 new', 'file 11.1 new', 'push 18.1 new'], 'after the two replies');
    assert.deepStrictEqual(asksOf(stopped(later, '- **11. The logo:** drawn.')), ['create - new', 'file - new', 'push 18.1 new'], 'after an item 11');
  });

  test('case 21: a session with no ship pass file gets none from a commit question', () => {
    assert.strictEqual(stopped(passesOf({ ship: null }), COMMIT).ship, null);
  });
});
