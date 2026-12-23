// Tests for hooks/mods/ask-reader.js, the model's read of the questions the plain match left: the asks
// askReader(complete, clock) gives for them, as the stop puts them together with the plain match's (asksRead in
// test/lib/asks-world.js), what his yes to one opens, and what happens when the model gives no answer. The model is a
// fake whose answer a case states (orders in test/lib/asks-world.js), so these hold what the kit does with an answer;
// what the real model answers is test/live/owner-reader.live.test.js. The questions left: ./asks.test.js; the stop
// through the hooks module: test/mods/owner-asks.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, readerOver } = require('../lib/mods-inputs');
const {
  LEFT, question, passesOf, stopped, orders, asksRead, stoppedRead, answered, grantsOf, asksOf,
} = require('../lib/asks-world');

const ICON_ORDERS = orders(['a', 'commit'], ['a', 'push'], ['b', 'commit'], ['c']);
const THERE_ORDERS = orders(['a', 'file', { target: 'me/parser' }], ['b']);
const HALF = 'Commit the harness half and leave the newsletter?';

/** Each ask as `<act> <at>`, sorted. */
const named = (asks) => asks.map(({ act, at }) => `${act} ${at}`).sort();

/** What his `message` to the read `reply` opens, and how often the model was asked at the prompt. */
const opened = async (reply, says, message) => {
  const { passes, calls } = await answered(await stoppedRead(passesOf(), reply, says), message, { agent: reply });
  return { grants: grantsOf(passes), calls };
};

describe('ask-reader: his yes opens what the choice orders, and nothing else', () => {
  const ANSWERED = [
    ['case 1: choice a. of a commit and a push', LEFT.icons, ICON_ORDERS, ['yes', '4.1 yes'], ['commit', 'push']],
    ['case 1: choice b. alone', LEFT.icons, ICON_ORDERS, ['4.1 b', 'b'], ['commit']],
    ['case 1: a commit that rules out the push, with no choices', LEFT.bare, orders(['yes', 'commit']), ['yes', '4.1 yes'], ['commit']],
    ['case 2: the two acts of four steps', LEFT.steps, orders(['a', 'commit'], ['a', 'merge'], ['a', 'deploy'], ['a', 'refresh'], ['b', 'commit'], ['c']), ['yes', '4.1 yes'], ['commit', 'deploy', 'ship:no-deploy']],
  ];
  for (const [name, reply, says, messages, grants] of ANSWERED) {
    for (const message of messages) {
      test(`${name}: "${message}" opens ${grants.join(' and ')}, with no model asked at the prompt`, async () => {
        assert.deepStrictEqual(await opened(reply, says, message), { grants, calls: 0 });
      });
    }
  }

  test('case 1: the repo the item over the question names is its target: "May I file it there?" is a filing and a creation there', async () => {
    const asks = await asksRead(LEFT.there, THERE_ORDERS);
    assert.deepStrictEqual(named(asks), ['create 6.1a', 'file 6.1a'], 'the asks');
    assert.strictEqual(asks.find((ask) => ask.act === 'create').target, 'me/parser', 'the repo');
  });

  test('case 7: a filing on two repos is one creation on each, and "yes" opens both', async () => {
    const reply = '- **4.1 May I file the download bug on `me/fetcher`, and the folder bug on `me/workshop`?**';
    const says = orders(['yes', 'file', { target: 'me/fetcher' }], ['yes', 'file', { target: 'me/workshop' }]);
    const creations = (await asksRead(reply, says)).filter((ask) => ask.act === 'create').map(({ target, count }) => [target, count]);
    assert.deepStrictEqual(creations.sort(), [['me/fetcher', 1], ['me/workshop', 1]], 'the creations asked for');
    assert.deepStrictEqual((await opened(reply, says, 'yes')).grants, ['file', 'file', 'me/fetcher', 'me/workshop'], 'what yes opens');
  });

  test('case 7: a commit and a push of two repos are each one ask worth two, and "yes" opens two of each', async () => {
    const reply = '- **4.1 Want me to commit and push the work in me/app and me/site?**';
    const says = orders(...['commit', 'push'].flatMap((act) => ['me/app', 'me/site'].map((target) => ['yes', act, { target }])));
    assert.deepStrictEqual((await asksRead(reply, says)).map(({ act, count }) => [act, count]).sort(), [['commit', 2], ['push', 2]], 'the asks');
    assert.deepStrictEqual((await opened(reply, says, 'yes')).grants, ['commit', 'commit', 'push', 'push'], 'what yes opens');
  });

  test('case 7: a commit in one repo and a push of two are worth the repos each act names, one commit and two pushes, and "yes" opens those', async () => {
    const reply = '- **4.1 Should I commit the fix in app, then push app and site?**';
    const says = orders(['yes', 'commit', { target: 'app' }], ...['app', 'site'].map((target) => ['yes', 'push', { target }]));
    assert.deepStrictEqual((await asksRead(reply, says)).map(({ act, count }) => [act, count]).sort(), [['commit', 1], ['push', 2]], 'the asks');
    assert.deepStrictEqual((await opened(reply, says, 'yes')).grants, ['commit', 'push', 'push'], 'what yes opens');
  });

  test('case 7: a filing the model names twice, once with its repo and once without, is one filing and one creation there', async () => {
    const reply = '- **4.1 May I file the crash on me/app?**';
    const says = orders(['yes', 'file', { target: 'me/app' }], ['yes', 'file']);
    assert.deepStrictEqual((await asksRead(reply, says)).map(({ act, target, count }) => [act, target, count]).sort(), [['create', 'me/app', 1], ['file', '-', 1]], 'the asks');
    assert.deepStrictEqual((await opened(reply, says, 'yes')).grants, ['file', 'me/app'], 'what yes opens');
  });

  // The live model names the one filing twice in about half its answers, the second with its count or without.
  test('case 1: "File three issues now" opens three, also where the model names that filing twice', async () => {
    const reply = question('4.1', 'How should these three gaps get issues?', 'a. File three issues now and park each for your check', 'b. Leave them with no issue');
    const three = ['a', 'file', { count: 3 }];
    for (const says of [orders(three, ['b']), orders(three, three, ['b']), orders(three, ['a', 'file'], ['b'])]) {
      assert.deepStrictEqual((await opened(reply, says, 'yes')).grants, ['file', 'file', 'file'], says);
    }
  });
});

describe('ask-reader: a ship that leaves its deploy out', () => {
  const reply = question('4.1', 'What next?', 'a. Ship it, no deploy', 'b. Ship it', 'c. Wait');

  for (const [what, says] of [
    ['named by the model', orders(['a', 'ship:no-deploy'], ['b', 'ship'], ['c'])],
    ['a plain ship to the model, the choice\'s own words saying no to the deploy', orders(['a', 'ship'], ['b', 'ship'], ['c'])],
  ]) {
    test(`choice a., ${what}: his yes opens every stage but the deploy, and choice b. the whole ship`, async () => {
      assert.deepStrictEqual(named(await asksRead(reply, says)), ['ship 4.1b', 'ship:no-deploy 4.1a'], 'the asks');
      assert.deepStrictEqual(await opened(reply, says, 'yes'), { grants: ['ship:no-deploy'], calls: 0 }, 'yes');
      assert.deepStrictEqual(await opened(reply, says, '4.1 b'), { grants: ['ship'], calls: 0 }, '4.1 b');
    });
  }

  test('a question that names the deploy: an answer the model reads as a ship with no deploy beside it leaves the deploy out, and one it reads as both opens both', async () => {
    const both = question('4.1', 'Should I ship it and deploy the site too?', 'a. Yes, both', 'b. Just ship', 'c. Wait');
    const says = orders(['a', 'ship'], ['a', 'deploy'], ['b', 'ship'], ['c']);
    assert.deepStrictEqual(named(await asksRead(both, says)), ['deploy 4.1a', 'ship 4.1a', 'ship:no-deploy 4.1b'], 'the asks');
    assert.deepStrictEqual(await opened(both, says, '4.1 b'), { grants: ['ship:no-deploy'], calls: 0 }, '4.1 b');
  });

  test('a sibling answer that deploys: the plain ship beside it leaves the deploy out, whichever of the two read it, and one whose sibling leaves the deploy out runs it', async () => {
    const choices = (first) => question('4.1', 'How far should this go?', `a. ${first}`, 'b. Ship to npm', 'c. Commit');
    const says = (...first) => orders(...first.map((act) => ['a', act]), ['b', 'ship'], ['c', 'commit']);
    assert.deepStrictEqual(named(await asksRead(choices('Ship everything, the deploy included'), says('ship', 'deploy'))), ['commit 4.1c', 'deploy 4.1a', 'ship 4.1a', 'ship:no-deploy 4.1b'], 'the model');
    assert.deepStrictEqual(named(await asksRead(choices('Ship everything but production'), says('ship:no-deploy'))), ['commit 4.1c', 'ship 4.1b', 'ship:no-deploy 4.1a'], 'left out beside it');
  });

  test('a name no roster holds is no repo of it: "Ship Friday without the deploy?" is the model\'s to read, as "Ship Friday?" is', async () => {
    assert.deepStrictEqual(await asksRead('- **4.1 Ship Friday without the deploy?**', orders(['yes'])), []);
  });
});

describe('ask-reader: an answer can only name what is there', () => {
  for (const [what, entry] of [
    ['an act that is none', ['a', 'merge']],
    ['a pass', ['a', 'pass', { target: 'me/app#33' }]],
    ['a letter the question lacks', ['e', 'push']],
    ['a question it was not asked about', ['a', 'push', { question: 2 }]],
    ['a repo no text names', ['a', 'create', { target: 'me/elsewhere' }]],
  ]) {
    test(`case 4: ${what} is dropped and the rest kept`, async () => {
      assert.deepStrictEqual(named(await asksRead(LEFT.icons, orders(['a', 'commit'], ['b'], ['c'], entry))), ['commit 4.1a']);
    });
  }
});

describe('ask-reader: what the model is asked, and no answer', () => {
  /** askReader over a model answering `replies` in turn (readerOver), with what it was asked. */
  const askOver = (replies) => readerOver((complete, log, clock) => mods('ask-reader').askReader(complete, clock), replies);
  const left = (reply) => mods('asks').unreadQuestions(reply);

  test('case 1: the model is given the question, its choices and the item over it', async () => {
    const { read, requests } = askOver([{ isAnswered: true, text: THERE_ORDERS }]);
    await read(left(LEFT.there));
    const given = `${requests[0].system}\n${requests[0].prompt}`;
    for (const words of ['May I file it there?', 'Yes, with the crash log', 'No, keep it here', 'me/parser']) assert.ok(given.includes(words), `${words} in: ${given}`);
  });

  test('case 3: an answer that names no act is an answer: nothing recorded, no second try and no question lost', async () => {
    const { read, requests } = askOver([{ isAnswered: true, text: orders(['yes']) }]);
    assert.deepStrictEqual(await read(left('- **4.1 Push the spacing further?**')), { asks: [], lost: [] }, 'what it read');
    assert.strictEqual(requests.length, 1, 'one try');
  });

  const COMMITS = { isAnswered: true, text: orders(['yes', 'commit']) };
  test('case 7: a first try that fails, its 60 seconds gone or no answer in it, and a second that answers: the ask is read and no question lost', async () => {
    for (const first of [{ ...COMMITS, takes: 61_000 }, { isAnswered: true, text: 'It asks for a commit.' }]) {
      const { read, requests } = askOver([first, COMMITS]);
      const { asks, lost } = await read(left(LEFT.bare));
      assert.deepStrictEqual([named(asks), lost, requests.length], [['commit 4.1'], [], 2], `after ${JSON.stringify(first)}`);
    }
  });

  test('a first try that answers just inside its 60 seconds is the answer, with one call', async () => {
    const { read, requests } = askOver([{ ...COMMITS, takes: 59_000 }]);
    assert.deepStrictEqual([named((await read(left(LEFT.bare))).asks), requests.length], [['commit 4.1'], 1]);
  });

  /** The owner's line for the question `asked` once no try answered it, the question taken out of it. */
  const failedLine = async (asked) => {
    const { asks, lost } = await askOver([]).read(left(`- **4.1 ${asked}**`));
    assert.deepStrictEqual([asks, lost.length], [[], 1], 'no ask, one question lost');
    const line = mods('ask-reader').lostLine(lost);
    assert.ok(line.includes(asked), `the question, in: ${line}`);
    return line.replace(asked, '');
  };

  test('case 6: no answer from any try is no ask, and one line names the question and the word that opens it', async () => {
    assert.match(await failedLine(HALF), /\bcommit\b/, 'the word beside the question');
  });

  test('case 6: for a filing on another repo the line names the word that opens it with that repo', async () => {
    const rest = await failedLine('May I file the crash on me/app?');
    assert.match(rest, /\bfile\b/, `the word, in: ${rest}`);
    assert.match(rest, /\bapp\b/, `the repo beside the word, in: ${rest}`);
  });
});

describe('a closing question that repeats a numbered one: one ask, at the number', () => {
  const GAP = '- **15. The gap:** the check misses a moved file.';
  const COMMIT = question('8.1', 'Commit the theme work and the two label fixes?', 'a. Yes, commit it', 'b. Wait');
  // Each question is its own request, so the fake answers each by its words: `[words, answer]` pairs, orders' answers.
  const byQuestion = (...pairs) => async ({ prompt }) => ({ isAnswered: true, text: pairs.find(([words]) => prompt.includes(words))[1] });

  /** What his `message` opens once the stop recorded `reply`, the model at the prompt approving the lines `approve` matches. */
  const openedBy = async (reply, says, message, approve) => {
    const passes = await stoppedRead(passesOf(), reply, says);
    return grantsOf((await answered(passes, message, { agent: reply, reader: approve && { approve, file: 1 } })).passes);
  };

  test('case 1: a numbered filing the plain match leaves and its closing repeat record one filing and one creation, at the number, and each yes opens one of each', async () => {
    const reply = `${GAP}\n  - **15.1 File the gap on Acme-Works/kit as one new issue?**\n    - **a. Yes, file it** (Recommended)\n    - b. Drop it\n\nWant me to file the gap as one new issue on Acme-Works/kit?`;
    const says = byQuestion(['File the gap on', orders(['a', 'file', { target: 'Acme-Works/kit' }], ['b'])]);
    assert.deepStrictEqual(named(await asksRead(reply, says)), ['create 15.1a', 'file 15.1a'], 'the asks');
    for (const [message, approve] of [['yes', null], ['15.1 yes file it', /question 15\.1/]]) {
      assert.deepStrictEqual(await openedBy(reply, says, message, approve), ['Acme-Works/kit', 'file'], message);
    }
  });

  test('case 2: a numbered commit the plain match leaves and its closing repeat record one commit, at the number', async () => {
    const reply = `${COMMIT}\n\nWant me to commit the theme work and the two label fixes?`;
    const says = byQuestion(['Commit the theme', orders(['a', 'commit'], ['b'])], ['Want me to commit', orders(['yes', 'commit'])]);
    assert.deepStrictEqual(named(await asksRead(reply, says)), ['commit 8.1a'], 'the asks');
    assert.deepStrictEqual(await openedBy(reply, says, 'yes'), ['commit'], 'what yes opens');
  });

  test('case 3: a closing question that adds a push records the commit at the number and the push at itself', async () => {
    const reply = `${COMMIT}\n\nWant me to commit the theme work and the two label fixes, then push them?`;
    const says = byQuestion(['Commit the theme', orders(['a', 'commit'], ['b'])], ['Want me to commit', orders(['yes', 'commit'], ['yes', 'push'])]);
    assert.deepStrictEqual(named(await asksRead(reply, says)), ['commit 8.1a', 'push -'], 'the asks');
    assert.deepStrictEqual(await openedBy(reply, says, 'yes'), ['commit', 'push'], 'what yes opens');
  });

  test('case 14: a closing question after a numbered one that names no act keeps no number: a plain yes opens it, and a yes to the number is the model\'s to place, which opens it only where the model says so', async () => {
    for (const [reply, says, approve, grants] of [
      ['- **3.1 Clean up the loader?**\n\nWant me to file the cleanup as one new issue on Acme-Works/kit?', orders(['yes', 'file', { target: 'Acme-Works/kit' }]), /\[no number\]/, ['Acme-Works/kit', 'file']],
      ['- **3.1 Should the header be blue?**\n\nWant me to deploy it now?', orders(['yes', 'deploy']), /none/, []],
    ]) {
      assert.deepStrictEqual([...new Set((await asksRead(reply, says)).map(({ at }) => at))], ['-'], 'its place');
      assert.deepStrictEqual(await openedBy(reply, says, '3.1 yes', approve), grants, '3.1 yes');
      assert.notDeepStrictEqual(await openedBy(reply, says, 'yes'), [], 'yes');
    }
  });

  test('case 10: the plain match\'s asks written first and the whole set in their place leave each ask once, the reply\'s own new and numbered, an older one aged once, its number its own still', async () => {
    const older = stopped(passesOf(), '- **3.1 Push it?**\n- **4.1 File it on me/there?**');
    const reply = '- **7.1 Commit the 12 files?**\n- **8.1 Deploy the new header and leave the old footer?**\n\nWant me to file the gap on Acme-Works/kit?';
    const says = byQuestion(['Deploy the new', orders(['yes', 'deploy'])], ['Want me to file', orders(['yes', 'file', { target: 'Acme-Works/kit' }])]);
    assert.deepStrictEqual(asksOf(await stoppedRead(older, reply, says)), [
      'commit 7.1 new', 'create - new', 'create 4.1 old', 'deploy 8.1 new', 'file - new', 'file 4.1 old', 'push 3.1 old',
    ]);
  });
});
