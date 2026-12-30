// Tests for hooks/mods/triggers.js, how each owner word is heard, and wordsIn(prompt, read, skip, names, open, isListed,
// agentSaid): a word's alone line counts it with no read, any other mention or an open line asks the reader once, the fake
// `read` here recording each call and answering as the case says; a repo name grants the same way, its bare line with no
// read, the repo it means found at the prompt (test/mods/user-prompt-submit.test.ts); and a finding of the reply he answers
// is a line the reader judges beside the open ones. The wrapped blocks a message loses come out through frame.js's unwrapped (its own cases: test/hooks/checkpoint.test.js). The
// reader itself: test/hooks/owner-reader.test.js; a prompt that is not the owner's: test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mods, counts, said: answered, heard, movingClock, WORDS, ORDER_WORDS,
} = require('../lib/mods-inputs');
const {
  SHIP_CHATS, chatName, chatted, shipOpens, question, passesOf, stopped, openIn, answered: answeredOver,
} = require('../lib/asks-world');
const { issueLink, readerReply } = require('../lib/mod-fixtures.mjs');

// The seam's no answer, its reason as the reader gives it.
const NO_ANSWER = { why: 'the time limit' };

/** A fake reader answering `answer` and keeping each call's arguments. */
const reader = (answer) => {
  const calls = [];
  const read = async (prompt, words) => {
    calls.push([prompt, words]);
    return answer;
  };
  return { read, calls };
};

/** What wordsIn resolves for the message, and the calls its reader saw. */
const wordsOf = async (prompt, answer = NO_ANSWER, skip = undefined) => {
  const r = reader(answer);
  return { got: await heard(prompt, r.read, { skip }), calls: r.calls };
};

/** The words the reader was asked about for the message, [] when it was not asked. */
const askedOf = async (prompt) => {
  const { calls } = await wordsOf(prompt, answered());
  return calls.length ? calls[0][1] : [];
};

const mentions = (word, prompt) => {
  const re = mods('triggers').TRIGGERS[word].mention;
  re.lastIndex = 0;
  return re.test(prompt);
};

describe('triggers: the table', () => {
  test('nine words, six of them orders, each a mention and an alone pattern, an unanswered reminder counting 1 and an unanswered order 0', async () => {
    const { TRIGGERS } = mods('triggers');
    const { ORDER_WORDS: orders } = mods('acts');
    assert.deepStrictEqual(Object.keys(TRIGGERS).sort(), WORDS.toSorted(), 'the words');
    assert.deepStrictEqual(orders.toSorted(), ORDER_WORDS.toSorted(), 'the order words');
    for (const word of WORDS) {
      assert.ok(TRIGGERS[word].mention instanceof RegExp, `${word}: a mention pattern`);
      assert.ok(TRIGGERS[word].alone instanceof RegExp, `${word}: an alone pattern`);
    }
    const unheard = Object.fromEntries(WORDS.map((w) => [w, TRIGGERS[w].unheard]));
    assert.deepStrictEqual(unheard, counts({ pass: 1, compact: 1, issue: 1 }), 'each word\'s count when the reader gives no answer');
  });

  test('ONCE: ship, deploy and triage are the order words one message orders at most once', () => {
    assert.deepStrictEqual(mods('acts').ONCE, ['ship', 'deploy', 'triage']);
  });
});

describe('triggers: a word\'s mention', () => {
  test('case 1: the whole word anywhere is a mention; a word joined by - or /, or part of a longer word, is none', () => {
    for (const [word, prompt] of [['file', 'file it'], ['file', 'which file changed?'], ['file', 'Findings: file it'], ['ship', 'ship the code']]) {
      assert.strictEqual(mentions(word, prompt), true, `${JSON.stringify(prompt)} mentions ${word}`);
    }
    for (const prompt of ['profile it', 'i want both repos shipped', 'it was committed already', 'pre-commit, commit-msg and pre-push', 'the commit/ship step']) {
      for (const word of ORDER_WORDS) assert.strictEqual(mentions(word, prompt), false, `${JSON.stringify(prompt)} mentions no ${word}`);
    }
  });

  test('pass: the whole word is a mention the reader is asked about; a longer word or one joined by - is none', async () => {
    for (const prompt of ['591 pass', 'did the tests pass', 'pass the session id to the hook']) {
      assert.ok((await askedOf(prompt)).includes('pass'), `${JSON.stringify(prompt)} asks about pass`);
    }
    for (const prompt of ['it passed', 'the password is wrong', 'bypass the cache', 'a pass-through mode']) {
      assert.deepStrictEqual(await askedOf(prompt), [], `${JSON.stringify(prompt)} asks about nothing`);
    }
  });

  test('compact: the compaction phrases are a mention the reader is asked about; context without its followers is none', async () => {
    const heard = [
      'Can I compact?', 'my context is running out', 'context window is full', 'the context is low',
      'we are running out of context here', 'I am running low on context', 'almost out of context, what next', 'clear the chat',
      'clear this chat', 'new chat', 'fresh session', 'start over', 'can I close this chat now?', 'close the chat', 'leave this chat',
    ];
    for (const prompt of heard) assert.ok((await askedOf(prompt)).includes('compact'), `${JSON.stringify(prompt)} asks about compact`);
    for (const prompt of ['ship the release when CI is green', 'in this context, follow the steps below', 'the context of the bug is issue #12']) {
      assert.ok(!(await askedOf(prompt)).includes('compact'), `${JSON.stringify(prompt)} asks nothing about compact`);
    }
  });

  test('issue: #N, a queue phrase and a bare 2 to 4 digit number are a mention the reader is asked about; a phrase inside a longer word is none', async () => {
    const heard = [
      'ok go now, work on the issues we discussed', '#42', 'we do 878 880 and 879', "Let's finish up these issues",
      'what is in the batch', 'the open items', 'let\u{2019}s do it', 'keep going', 'next one',
      'work the backlog', 'do issue twelve', 'look at the issues', 'grab the next issue', 'go now', 'lets do it',
      'check my task list', 'clear the queue', 'show the board', 'do 215', 'port 8080 is taken',
    ];
    for (const prompt of heard) assert.ok((await askedOf(prompt)).includes('issue'), `${JSON.stringify(prompt)} asks about issue`);
    const silent = ['ship the release when CI is green', 'version 1.2.3', 'a1234b', 'does the framework only run on mac', 'I presume this is fine', 'this api is discontinued'];
    for (const prompt of silent) assert.ok(!(await askedOf(prompt)).includes('issue'), `${JSON.stringify(prompt)} asks nothing about issue`);
  });

  test('issue: go or batch as a whole word is a mention the reader is asked about; a longer word is none', async () => {
    for (const prompt of ['go on batch 2', 'go ahead', 'start batch 3']) {
      assert.ok((await askedOf(prompt)).includes('issue'), `${JSON.stringify(prompt)} asks about issue`);
    }
    for (const prompt of ['batched writes', 'the gopher is fine', 'a cargo build', 'the context is fine', 'resolve it', 'counts', 'computing', 'construct', 'the country', 'cutting', 'it remains', 'contribute to it', 'they resemble']) {
      assert.ok(!(await askedOf(prompt)).includes('issue'), `${JSON.stringify(prompt)} asks nothing about issue`);
    }
  });

  test('a misspelling from the owner\'s history is a mention of its word, and alone on its line counts it with no read', async () => {
    const table = [
      ['ship', 'sihp the fix'], ['ship', 'realease 4'], ['commit', 'ocmmit the docs'], ['commit', 'cmmit both'], ['file', 'fiel it'],
      ['pass', '604 apss'], ['compact', 'can i comapct'], ['compact', 'cpmact now'], ['compact', 'checkppint pls'],
      ['issue', 'contnue pls'], ['issue', 'cotninue please'], ['issue', 'ok contineu'], ['issue', 'contine now'], ['issue', 'next bathc'], ['issue', 'abtch 2'],
    ];
    for (const [word, prompt] of table) assert.ok((await askedOf(prompt)).includes(word), `${JSON.stringify(prompt)} asks about ${word}`);
    for (const [word, prompt] of [['ship', 'sihp'], ['commit', 'ocmmit'], ['compact', 'comapct'], ['issue', 'contnue']]) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts[word], got.outcome, calls], [1, 'bare', []], `${JSON.stringify(prompt)} counts ${word} bare`);
    }
    for (const prompt of ['batch', 'bathc']) assert.deepStrictEqual(await askedOf(prompt), ['issue'], `${JSON.stringify(prompt)} alone asks the reader, like batch`);
  });

  test('issue: "ok go 2" is a mention the reader is asked about; "gone 2" and "ago 2" mention nothing', async () => {
    assert.deepStrictEqual(await askedOf('ok go 2'), ['issue'], '"ok go 2" asks about issue');
    for (const prompt of ['gone 2', 'ago 2']) {
      const { got, calls } = await wordsOf(prompt, answered({ issue: 1 }));
      assert.deepStrictEqual([got.counts, calls], [counts(), []], `${JSON.stringify(prompt)}: nothing counted, no read`);
    }
  });
});

describe('triggers: wordsIn', () => {
  test('case 2: a message that mentions no word counts nothing, its outcome none, and the reader is not asked', async () => {
    for (const prompt of ['what is next', 'whats next?', 'so what\'s left for today', 'the shipping label', 'it was committed already']) {
      const { got, calls } = await wordsOf(prompt, answered({ ship: 1 }));
      assert.deepStrictEqual(got.counts, counts(), `${JSON.stringify(prompt)} counts nothing`);
      assert.deepStrictEqual(got.noes, [], `${JSON.stringify(prompt)}: no noes`);
      assert.strictEqual(got.outcome, 'none', `${JSON.stringify(prompt)}: the outcome`);
      assert.deepStrictEqual(calls, [], `${JSON.stringify(prompt)}: no read`);
    }
  });

  test('case 3: a line holding only the word, or the ship skill\'s command first on its line, counts it once with no read, its outcome bare', async () => {
    const table = [['ship', 'ship'], ['Ship.', 'ship'], ['commit!', 'commit'], ['/workkit:ship', 'ship'], ['/ship', 'ship']];
    for (const [prompt, word] of table) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual(got.counts, counts({ [word]: 1 }), `${JSON.stringify(prompt)} counts one ${word}`);
      assert.strictEqual(got.outcome, 'bare', `${JSON.stringify(prompt)}: the outcome`);
      assert.deepStrictEqual(calls, [], `${JSON.stringify(prompt)}: no read`);
    }
    const minor = await wordsOf('/workkit:ship minor', NO_ANSWER);
    assert.deepStrictEqual([minor.got.counts, minor.calls], [counts({ ship: 1 }), [['/workkit:ship minor', ['deploy']]]], 'what follows the command is read for the deploy alone');
  });

  test('case 3: "581 pass" on one line and "ship" alone on the next: ship 1 from the bare line, the reader asked only about the deploy and the other line\'s words', async () => {
    const message = '581 pass\nship';
    for (const answer of [answered({ pass: 1 }), NO_ANSWER]) {
      const { got, calls } = await wordsOf(message, answer);
      assert.strictEqual(got.counts.ship, 1, `ship with the reader answering ${JSON.stringify(answer)}`);
      assert.deepStrictEqual(calls.map(([text, words]) => [text, words.toSorted()]), [[message, ['deploy', 'issue', 'pass']]], 'one read, the whole message, the deploy and the words of the line that is no alone line');
    }
  });

  test('/compact first on its line, whatever follows, counts compact once with no read', async () => {
    for (const prompt of ['/compact', '/compact keep the issue list']) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts, calls], [counts({ compact: 1 }), []], `${JSON.stringify(prompt)}: compact 1, no read`);
    }
  });

  test('"pass?" alone is a question: it goes to the reader, and counts what the reader answers', async () => {
    const { got, calls } = await wordsOf('pass?', answered());
    assert.strictEqual(got.counts.pass, 0, '"pass?" read as 0');
    assert.deepStrictEqual(calls, [['pass?', ['pass']]], 'one read, about pass');
  });

  test('"Pass!", and "continue" or "Resume." for issue, alone on a line count once with no read', async () => {
    const table = [['Pass!', 'pass'], ['continue', 'issue'], ['Resume.', 'issue']];
    for (const [prompt, word] of table) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual(got.counts, counts({ [word]: 1 }), `${JSON.stringify(prompt)} counts one ${word}`);
      assert.deepStrictEqual(calls, [], `${JSON.stringify(prompt)}: no read`);
    }
  });

  test('a go line, "go" alone or with batch numbers, counts issue 1 with no read', async () => {
    for (const prompt of ['go', 'go 2', 'go 2 3', 'Go 1.']) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts, got.outcome, calls], [counts({ issue: 1 }), 'bare', []], `${JSON.stringify(prompt)}: issue 1, bare, no read`);
    }
  });

  test('case 4: any other mention goes to the reader once, with the whole message and the words it mentions; an answer is the count, outcome read', async () => {
    const shipped = await wordsOf('ship the code', answered({ ship: 1 }));
    assert.deepStrictEqual(shipped.got.counts, counts({ ship: 1 }), '"ship the code" read as a ship');
    assert.strictEqual(shipped.got.outcome, 'read', 'the outcome of an answer');
    assert.deepStrictEqual(shipped.calls, [['ship the code', ['ship', 'deploy']]], 'one read, the whole message, the word it mentions and the deploy a ship runs');
    const asked = await wordsOf('should we ship', answered());
    assert.deepStrictEqual(asked.got.counts, counts(), '"should we ship" read as nothing');
    assert.strictEqual(asked.got.outcome, 'read', 'an answer of nothing is still read');
  });

  test('case 4: no answer from the reader: an order word counts 0, the outcome is unanswered and why is the reader\'s reason', async () => {
    const { got } = await wordsOf('should we ship', NO_ANSWER);
    assert.deepStrictEqual(got.counts, counts(), '"should we ship" with no answer');
    assert.deepStrictEqual(got.noes, [], 'no noes');
    assert.strictEqual(got.outcome, 'unanswered', 'the outcome');
    assert.strictEqual(got.why, 'the time limit', 'the reader\'s reason');
  });

  test('case 5: the reader\'s counts are the counts: two filings, a commit and a push, a ship among other words', async () => {
    const filed = await wordsOf('file 7 and 9', answered({ file: 2 }));
    assert.deepStrictEqual(filed.got.counts, counts({ file: 2 }), '"file 7 and 9" gives two filings');
    const both = await wordsOf('commit the docs and push', answered({ commit: 1, push: 1 }));
    assert.deepStrictEqual(both.got.counts, counts({ commit: 1, push: 1 }), '"commit the docs and push" gives a commit and a push');
    assert.deepStrictEqual(both.calls.map(([, words]) => words), [['commit', 'push']], 'the reader is asked about commit and push');
    const shipped = await wordsOf('581 pass, 582 yes ship', answered({ ship: 1, pass: 1 }));
    assert.strictEqual(shipped.got.counts.ship, 1, '"581 pass, 582 yes ship" gives a ship');
    assert.deepStrictEqual(shipped.calls.map(([, words]) => words.toSorted()), [['deploy', 'issue', 'pass', 'ship']], 'asked about every word mentioned, and the deploy');
  });

  test('a line of step words alone, or with small words that add nothing ("it", "now"), counts each with no model asked, as if each stood alone on its line; any other word on it sends it to the reader', async () => {
    const whole = { commit: 1, push: 1, ship: 1, deploy: 1 };
    for (const [message, expected] of [['commit, push, release, deploy', whole], ['commit push release and deploy.', whole], ['Commit and push', { commit: 1, push: 1 }], ['ship, then deploy!', { ship: 1, deploy: 1 }], ['ship it', { ship: 1 }], ['ok ship it all now.', { ship: 1 }], ["let's commit this and push it", { commit: 1, push: 1 }], ['deploy it please', { deploy: 1 }]]) {
      const { got, calls } = await wordsOf(message, null);
      assert.deepStrictEqual([got.counts, got.noDeploy, got.outcome, calls.length], [counts(expected), false, 'bare', 0], message);
    }
    for (const message of ['ship it?', 'just ship', 'dont ship it', 'commit, push, no deploy', 'commit or push', 'ship, deploy later', 'commit and push?']) {
      assert.strictEqual((await wordsOf(message, answered({}))).calls.length, 1, message);
    }
  });

  test('case 6: the reader\'s no is the message\'s no, and counts nothing', async () => {
    const { got } = await wordsOf('no dont ship', answered({}, ['ship']));
    assert.deepStrictEqual(got.counts, counts(), '"no dont ship"');
    assert.deepStrictEqual(got.noes, ['ship'], 'the no');
  });

  test('case 7: a line holding only "ship" and another mentioning commit: ship 1, commit 0, one read, answered or not', async () => {
    for (const answer of [answered(), NO_ANSWER]) {
      const { got, calls } = await wordsOf('ship\nwhich commit broke it', answer);
      assert.deepStrictEqual(got.counts, counts({ ship: 1 }), `the bare ship counted, the mention not, the reader answering ${JSON.stringify(answer)}`);
      assert.deepStrictEqual(calls, [['ship\nwhich commit broke it', ['commit', 'deploy']]], 'the reader is asked once, about commit and the deploy');
    }
  });

  test('case 47: a no wins over a bare line and over the reader\'s own count: ship 0, the no kept', async () => {
    const bare = await wordsOf('ship\nactually dont ship', answered({}, ['ship']));
    assert.deepStrictEqual([bare.got.counts, bare.got.noes], [counts(), ['ship']], 'a bare "ship" line, then "actually dont ship"');
    const counted = await wordsOf('ship it, no wait dont ship', answered({ ship: 1 }, ['ship']));
    assert.deepStrictEqual([counted.got.counts, counted.got.noes], [counts(), ['ship']], 'the reader counting a ship and saying no to it');
  });

  test('a no naming a reminder word is not kept and zeroes nothing: a bare line and the reader\'s count stand', async () => {
    const replying = (text) => async (prompt, words) => mods('owner-reader').readerAnswer(text, words);
    const bare = await heard('compact\nactually dont compact yet', replying('{"compact":0,"no":["compact"]}'));
    assert.deepStrictEqual([bare.counts, bare.noes], [counts({ compact: 1 }), []], 'a bare "compact" line, then a no');
    const counted = await heard('591 doesn\'t pass, 592 pass', replying('{"pass":1,"issue":0,"no":["pass"]}'));
    assert.deepStrictEqual([counted.counts, counted.noes], [counts({ pass: 1 }), []], 'the reader counting a pass and naming it in no');
  });

  test('case 50: "22 commit" with a question on a second line goes to the reader once, whole, and its answer counts the commit', async () => {
    const message = '22 commit\n16 why do we not already do this? it looks like an easy check';
    const { got, calls } = await wordsOf(message, answered({ commit: 1 }));
    assert.strictEqual(got.counts.commit, 1, 'the commit');
    assert.deepStrictEqual(calls, [[message, ['commit', 'issue']]], 'one read, the whole message, the words its lines mention (22 and 16 are issue mentions)');
    const skipped = await wordsOf(message, answered({ commit: 1 }), ['issue']);
    assert.deepStrictEqual(skipped.calls, [[message, ['commit']]], 'with issue skipped, asked only about commit');
  });

  test('case 51: "compact" or "Compact?" alone counts 1 with no read; a mention counts what the reader answers', async () => {
    for (const prompt of ['compact', 'Compact?']) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts.compact, calls.length], [1, 0], `${JSON.stringify(prompt)}: compact 1, no read`);
    }
    const asked = await wordsOf('can i compact?', answered({ compact: 1 }));
    assert.strictEqual(asked.got.counts.compact, 1, '"can i compact?" read as 1');
    const told = await wordsOf('i want to start a new chat but continue the harness work.. so what do we do?', answered());
    assert.strictEqual(told.got.counts.compact, 0, 'a new chat described, read as 0');
  });

  test('case 52: a message mentioning commit, a compact word and #12 asks the reader once, about all three in the table\'s order', async () => {
    const message = 'commit this, then compact, then work on #12';
    const { calls } = await wordsOf(message, answered());
    assert.deepStrictEqual(calls, [[message, ['commit', 'compact', 'issue']]], 'one read, every word mentioned');
  });

  test('case 53: commit and a compact word with no answer: commit 0, compact 1, outcome unanswered', async () => {
    const { got } = await wordsOf('ok lets compact and commit', NO_ANSWER);
    assert.deepStrictEqual(got.counts, counts({ compact: 1 }), 'the order word orders nothing, the reminder still fires');
    assert.strictEqual(got.outcome, 'unanswered', 'the outcome');
    assert.strictEqual(got.why, 'the time limit', 'the reader\'s reason');
  });

  test('case 54: a skipped word is not matched and not asked: "do 215" with issue skipped counts nothing', async () => {
    for (const prompt of ['do 215', 'continue']) {
      const { got, calls } = await wordsOf(prompt, answered({ issue: 1 }), ['issue']);
      assert.deepStrictEqual(got.counts, counts(), `${JSON.stringify(prompt)} with issue skipped`);
      assert.deepStrictEqual(calls, [], `${JSON.stringify(prompt)}: no read`);
    }
  });

  test('case 55: "pass" alone counts 1 with no read; "591 pass" and "pass the session id to the hook" count what the reader answers', async () => {
    const bare = await wordsOf('pass');
    assert.deepStrictEqual([bare.got.counts.pass, bare.calls.length], [1, 0], '"pass" alone');
    const passed = await wordsOf('591 pass', answered({ pass: 1 }));
    assert.strictEqual(passed.got.counts.pass, 1, '"591 pass" read as 1');
    const handed = await wordsOf('pass the session id to the hook', answered());
    assert.strictEqual(handed.got.counts.pass, 0, '"pass the session id to the hook" read as 0');
  });
});

describe('triggers: what no entry hears', () => {
  test('case 10: an empty prompt counts nothing, its outcome none, and asks no reader', async () => {
    const { got, calls } = await wordsOf('', answered({ ship: 1, file: 1, compact: 1, issue: 1 }));
    assert.deepStrictEqual([got.counts, got.noes, got.outcome, calls], [counts(), [], 'none', []]);
  });

  test('case 10: the owner\'s paste is no frame: a word alone on a line after it still counts', async () => {
    const { got } = await wordsOf('<pasted_content lines="2">\nline one\nline two\n</pasted_content>\ncompact');
    assert.deepStrictEqual(got.counts, counts({ compact: 1 }), 'the compact line after a paste');
  });

  test('a line inside a block wrapped in a tag pair, a paste included, is no bare line and no mention', async () => {
    for (const block of ['<pasted_content lines="2">\nship\npass\n</pasted_content>', '<notes>\nship\npass\n</notes>']) {
      const { got, calls } = await wordsOf(`ok\n${block}`, answered({ ship: 1, pass: 1 }));
      assert.deepStrictEqual([got.counts, got.outcome, calls], [counts(), 'none', []], `"ok" and the block ${JSON.stringify(block)}`);
    }
    const open = await wordsOf('ok <notes>\nship');
    assert.deepStrictEqual(open.got.counts, counts({ ship: 1 }), 'a tag with no closing pair is left as typed');
  });

  test('a wrapped block inside a wrapped block is taken out whole: a line after the inner closer is no bare line', async () => {
    const message = 'look\n<pasted_content>x<pasted_content>y</pasted_content>ship\nz</pasted_content>';
    const { got, calls } = await wordsOf(message, answered({ ship: 1 }));
    assert.deepStrictEqual([got.counts, got.outcome, calls], [counts(), 'none', []], 'the nested paste, its ship line inside the outer block');
  });

  test('a tag name matches its closer in any letter case', async () => {
    const message = 'x <Pasted_Content>\nship\n</pasted_content>';
    const { got, calls } = await wordsOf(message, answered({ ship: 1 }));
    assert.deepStrictEqual([got.counts, got.outcome, calls], [counts(), 'none', []], 'a paste opened in mixed case, closed in lower case');
  });

  test('the owner\'s line between two wrapped blocks stays', async () => {
    const message = '<pasted_content>a</pasted_content>\nship\n<pasted_content>b</pasted_content>';
    const { got, calls } = await wordsOf(message, answered());
    assert.deepStrictEqual([got.counts, got.outcome, calls], [counts({ ship: 1 }), 'bare', []], 'the bare ship between two pastes');
  });

  test('the reader is sent the owner\'s own text, every wrapped block taken out', async () => {
    const message = 'commit the docs\n<pasted_content lines="2">\nship\npass\n</pasted_content>';
    const { got, calls } = await wordsOf(message, answered({ commit: 1 }));
    assert.deepStrictEqual(calls, [['commit the docs\n', ['commit']]], 'one read, about commit, the block absent');
    assert.deepStrictEqual(got.counts, counts({ commit: 1 }), 'the commit alone');
  });
});

describe('triggers: triage and checkpoint', () => {
  test('case 38: triage alone, /workkit:triage or /triage counts triage 1 with no read; triage-guard and triaged mention none; checkpoint alone or its command counts compact 1', async () => {
    for (const prompt of ['triage', '/workkit:triage', '/triage']) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts, calls], [counts({ triage: 1 }), []], `${JSON.stringify(prompt)}: triage 1, no read`);
    }
    for (const prompt of ['triage-guard', 'triaged']) assert.strictEqual(mentions('triage', prompt), false, `${JSON.stringify(prompt)} mentions no triage`);
    for (const prompt of ['checkpoint', '/workkit:checkpoint', '/checkpoint']) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts, calls], [counts({ compact: 1 }), []], `${JSON.stringify(prompt)}: compact 1, no read`);
    }
  });
});

describe('triggers: release, read as ship', () => {
  /** The ship pass a message's words leave over no pass file. */
  const shipPass = (got) => mods('owner-pass').passText('ship', null, got);

  test('"release" or "Release." alone on its line: ship 1 with no read, its outcome bare, and the ship pass opens with ship', async () => {
    for (const prompt of ['release', 'Release.']) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts, got.outcome, calls], [counts({ ship: 1 }), 'bare', []], `${JSON.stringify(prompt)}: ship 1, bare, no read`);
      assert.strictEqual(shipPass(got), 'ship', `${JSON.stringify(prompt)}: the ship pass`);
    }
  });

  test('a mention of release asks the reader about ship: "release the fix" answered 1 counts ship 1; "should we release" and "the release job failed" answered 0 count 0 and open no pass', async () => {
    const table = [['release the fix', 1, 'ship'], ['should we release', 0, ''], ['the release job failed', 0, '']];
    for (const [prompt, n, pass] of table) {
      const { got, calls } = await wordsOf(prompt, answered({ ship: n }));
      assert.deepStrictEqual(calls, [[prompt, ['ship', 'deploy']]], `${JSON.stringify(prompt)}: one read, about ship and its deploy`);
      assert.strictEqual(got.counts.ship, n, `${JSON.stringify(prompt)}: ship`);
      assert.strictEqual(shipPass(got), pass, `${JSON.stringify(prompt)}: the ship pass`);
    }
  });

  test('"released" or "pre-release": no mention, no read, nothing counted', async () => {
    for (const prompt of ['released', 'pre-release']) {
      assert.strictEqual(mentions('ship', prompt), false, `${JSON.stringify(prompt)} mentions no ship`);
      const { got, calls } = await wordsOf(prompt, answered({ ship: 1 }));
      assert.deepStrictEqual([got.counts, calls], [counts(), []], `${JSON.stringify(prompt)}: nothing counted, no read`);
    }
  });

  test('"no release" is a ship option, never a no to ship: "ship" then "no release" is read for the deploy alone, so a no to ship there changes nothing; "skip release" alone is no mention', async () => {
    const got = await heard('ship\nno release', async (prompt, words) => mods('owner-reader').readerAnswer('{"deploy":null,"no":["ship"]}', words));
    assert.deepStrictEqual([got.counts, got.noes], [counts({ ship: 1 }), []], 'ship 1, no no');
    assert.strictEqual(shipPass(got), 'ship', 'the ship pass');
    assert.strictEqual(mentions('ship', 'skip release'), false, '"skip release" mentions no ship');
    const skipped = await wordsOf('skip release', answered({ ship: 1 }));
    assert.deepStrictEqual([skipped.got.counts, skipped.calls], [counts(), []], '"skip release": nothing counted, no read');
  });
});

describe('triggers: deploy', () => {
  /** The ship pass's lines, sorted, after a message over `held`. */
  const heldAfter = (held, got) => mods('owner-pass').passText('ship', held, got).split('\n').filter(Boolean).sort();

  test('case 8: "deploy" or "Deploy." alone on its line: one deploy with no read, and the pass holds it and every step before it', async () => {
    for (const prompt of ['deploy', 'Deploy.']) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual([got.counts.deploy, got.outcome, calls], [1, 'bare', []], `${JSON.stringify(prompt)}: deploy 1, bare, no read`);
      assert.deepStrictEqual(heldAfter(null, got), ['deploy', 'ship:no-deploy'], `${JSON.stringify(prompt)}: the ship pass`);
    }
  });

  test('case 8: a mention of deploy asks the reader: "deploy the site" opens one deploy and every step before it, "commit the docs and deploy" a commit beside them, "should we deploy" none, and "dont deploy" takes a held one back', async () => {
    const table = [
      ['deploy the site', null, answered({ deploy: 1 }), ['deploy'], ['deploy', 'ship:no-deploy']],
      ['commit the docs and deploy', null, answered({ commit: 1, deploy: 1 }), ['commit', 'deploy'], ['commit', 'deploy', 'ship:no-deploy']],
      ['should we deploy', null, answered(), ['deploy'], []],
      ['dont deploy', 'deploy', answered({}, ['deploy']), ['deploy'], []],
    ];
    for (const [prompt, held, answer, asked, wanted] of table) {
      const { got, calls } = await wordsOf(prompt, answer);
      assert.deepStrictEqual(calls.map(([text, words]) => [text, [...words].sort()]), [[prompt, asked]], `${JSON.stringify(prompt)}: one read, about ${asked}`);
      assert.deepStrictEqual(heldAfter(held, got), wanted, `${JSON.stringify(prompt)}: the ship pass`);
    }
  });

  test('every form of deploy is a mention the reader is asked about, and counts what it answers', async () => {
    for (const prompt of ['it deployed already', 'the deployment is slow', 'dont redeploy', 'no-deploy please', 'skip the deploys']) {
      const { got, calls } = await wordsOf(prompt, answered());
      assert.deepStrictEqual(calls.map(([, words]) => words.includes('deploy')), [true], `${JSON.stringify(prompt)}: one read, about deploy`);
      assert.strictEqual(got.counts.deploy, 0, `${JSON.stringify(prompt)}: nothing counted`);
    }
  });
});

describe('triggers: a ship and its deploy', () => {
  /** What his `message` over the ship pass `ship` leaves open of a ship's publish and deploy, the model answering `says`, null for one that never answers. */
  const opensAfter = async (message, says, ship = '') => shipOpens(await chatted({ ship, message }, says));

  for (const chat of SHIP_CHATS) {
    test(`${chatName(chat)}${chat.opens ? '' : ', a deploy he gave before taken back too'}`, async () => {
      assert.deepStrictEqual(shipOpens(await chatted(chat, chat.says)), [true, chat.opens]);
      if (!chat.opens) assert.deepStrictEqual(shipOpens(await chatted({ ...chat, ship: `${chat.ship ?? ''}\ndeploy` }, chat.says)), [true, false], 'over a held deploy');
    });
  }

  test('no answer about the deploy, the reader down, its key missing or its value unreadable: only a message of order words alone or of short answers still opens one', async () => {
    const unsaid = (says) => async (request) => {
      const { deploy, ...reply } = JSON.parse(readerReply(request, says));
      return { isAnswered: true, text: JSON.stringify(reply) };
    };
    for (const chat of SHIP_CHATS) {
      for (const [how, reader] of [['the reader down', null], ['the key missing', unsaid(chat.says)], ['the value unreadable', { ...chat.says, deploy: 1 }]]) {
        assert.strictEqual(shipOpens(await chatted(chat, reader))[1], chat.opens && chat.isPlain === true, `${chatName(chat)}, but ${how}`);
      }
    }
  });

  test('the deploy is asked about wherever a ship is in play beside text of his own, a ship he gave and nothing used among them, and nowhere else', async () => {
    const asked = async (ship, message) => {
      const seen = [];
      await chatted({ ship, message }, async (request) => {
        seen.push(/The words asked about: (.*)\./.exec(request.system)[1]);
        return { isAnswered: true, text: '{"deploy":null,"no":[]}' };
      });
      return seen;
    };
    for (const [ship, message, wanted] of [
      ['ship', 'thanks, looks good', ['deploy']], ['', 'ship\nthanks', ['deploy']], ['', '/ship minor', ['deploy']], ['', 'ship the code', ['ship, deploy']],
      ['ship', 'ship', []], ['ship\nshipped /a', 'thanks, looks good', []], ['ship:no-deploy', 'thanks, looks good', []], ['commit', 'thanks, looks good', []],
    ]) assert.deepStrictEqual(await asked(ship, message), wanted, `${JSON.stringify(message)} over ${JSON.stringify(ship)}`);
    const { passes } = await answeredOver(passesOf(), 'commit');
    assert.strictEqual((await answeredOver(passes, 'thanks, looks good')).calls, 0, 'after a commit he ordered, whose repos pass holds a ship step word');
  });

  test('a no that breaks before "deploy" alone on the next line, the reader down: nothing opens', async () => {
    assert.deepStrictEqual(await opensAfter("ship, but don't\ndeploy", null), [false, false], 'a ship');
    assert.deepStrictEqual(await opensAfter("please don't\ndeploy", null), [false, false], 'a deploy alone');
  });

  test('a question about the deploy takes nothing from a ship he gave before, but where nobody read it', async () => {
    assert.deepStrictEqual(await opensAfter('did the deploy finish?', {}, 'ship'), [true, true], 'read');
    assert.deepStrictEqual(await opensAfter('did the deploy finish?', null, 'ship'), [true, false], 'the reader down');
  });

  test('"just ship" to a question that asks for both opens no deploy, whether the reader refuses that one, leaves it, or gives the ship alone; "ship it" to one that asks for the deploy alone opens both', async () => {
    for (const says of [{ approve: /to ship/, refuse: /to deploy/ }, { approve: /to ship/ }, {}]) {
      const chat = { reply: '- **1.1 Ship and deploy?**', message: 'just ship' };
      assert.deepStrictEqual(shipOpens(await chatted(chat, { ship: 1, ...says })), [true, false], `the reader answering ${JSON.stringify(Object.keys(says))}`);
    }
  });

  test('after "ship it, don\'t deploy" a later plain ship opens the deploy, whatever question still waits', async () => {
    const reply = '- **1.1 Ship and deploy?**';
    for (const first of [{ ship: 1, deploy: 'stay', approve: /to ship/, refuse: /to deploy/ }, { ship: 1, deploy: 'stay' }]) {
      const before = await chatted({ reply, message: "ship it, don't deploy" }, first);
      assert.deepStrictEqual(shipOpens(before), [true, false], 'his no');
      for (const [message, says] of [['ship', {}], ['ship it', { ship: 1 }]]) {
        assert.deepStrictEqual(shipOpens((await answeredOver(before, message, { reader: says })).passes), [true, true], message);
      }
    }
  });

  test('a held ship and a no to a push: production\'s takes the deploy alone, a plain one every grant, a no to the deploy named beside it included', async () => {
    const after = async (message, says) => (await chatted({ ship: 'ship', message }, says)).ship;
    assert.strictEqual(await after("actually don't push to production", { no: ['push'], deploy: 'stay' }), 'ship:no-deploy', 'production\'s, the reader naming both');
    for (const deploy of [null, 'stay']) assert.strictEqual(await after("don't push", { no: ['push'], deploy }), '', `a plain one, the reader answering ${deploy} on the deploy`);
    assert.strictEqual(await after("don't push and don't deploy", { no: ['push'], deploy: 'stay' }), '', 'both noes');
  });

  test('his no to a question that asks to deploy is one too: the ship he gave before opens no deploy, and choosing another answer of that question refuses nothing', async () => {
    const after = async (reply, message) => shipOpens((await answeredOver(stopped(passesOf({ ship: 'ship' }), reply), message, { agent: reply })).passes);
    const plain = '- **4.1 Deploy to production?**';
    const lettered = question('4.1', 'Deploy to production?', 'a. Yes, deploy it', 'b. Wait');
    const either = question('4.1', 'What next?', 'a. Commit it', 'b. Deploy');
    for (const [reply, message, opens] of [[plain, '4.1 no', false], [lettered, '4.1 b', false], [plain, '4.1 yes', true], [either, 'yes', true]]) {
      assert.deepStrictEqual(await after(reply, message), [true, opens], `${JSON.stringify(message)} to ${reply}`);
    }
  });

  test('a no to the deploy while a question to ship waits: a later yes to that question opens no deploy', async () => {
    const reply = '- **4.1 Ship it?**';
    const { passes } = await answeredOver(stopped(passesOf(), reply), "don't deploy", { agent: reply, reader: { deploy: 'stay' } });
    assert.deepStrictEqual(shipOpens((await answeredOver(passes, '4.1 yes', { agent: 'The tests are running.' })).passes), [true, false]);
  });
});

describe('triggers: the repo names', () => {
  // The names wordsIn is handed, as repoNames gives them.
  const NAMES = [{ name: 'workkit', dir: '/repos/workkit' }, { name: 'omega', dir: '/repos/omega' }];

  /** A granted name as wordsIn or the reader lists it, a plain name or a { name } entry. */
  const nameOf = (entry) => (typeof entry === 'string' ? entry : entry.name);

  /**
   * What wordsIn resolves for the message under NAMES, the model behind the reader answering `reply`, null for one that
   * never does, with the open lines of the repos pass `held`; each request the model was sent; and the granted names,
   * lowered and sorted.
   */
  const grantsOf = async (prompt, reply = null, held = '') => {
    const requests = [];
    const complete = async (request) => {
      requests.push(request);
      return reply === null ? { isAnswered: false, reason: 'api-error' } : { isAnswered: true, text: JSON.stringify({ no: [], ...reply }) };
    };
    const read = mods('owner-reader').ownerReader(complete, () => {}, '', movingClock());
    const got = await heard(prompt, read, { names: NAMES, open: mods('owner-pass').openLines(held) });
    return { got, requests, repos: got.repos.map((entry) => nameOf(entry).toLowerCase()).sort() };
  };
  /** Whether the first request asks for the repos the message orders something in. */
  const asksRepos = ([request]) => request?.prompt.split('\n---\n')[2].includes('"repos"') === true;

  test('case 35: a bare line of names grants each with no read; a name inside a sentence asks the reader for the repos; a name joined by - or / or inside a longer word is none', async () => {
    for (const [prompt, wanted] of [['workkit', ['workkit']], ['workkit and omega.', ['omega', 'workkit']]]) {
      const { requests, repos } = await grantsOf(prompt);
      assert.deepStrictEqual([repos, requests], [wanted, []], `${JSON.stringify(prompt)}: granted with no read`);
    }
    assert.strictEqual(asksRepos((await grantsOf('comment on workkit#619 with that', {})).requests), true, 'the sentence asks the reader');
    for (const prompt of ['my-workkit-fork', 'workkit/', 'the workkits']) {
      const { requests, repos } = await grantsOf(prompt, {});
      assert.deepStrictEqual([repos, requests], [[], []], `${JSON.stringify(prompt)}: no name, no read`);
    }
  });

  test('the reader is asked for the repos wherever a message speaks of filing, or makes an issue or a pull request, with no name the kit knows in it; an order that makes neither asks for none', async () => {
    for (const prompt of ['file the parser bug', 'open a pull request on the docs one', 'make an issue for it over there']) {
      assert.strictEqual(asksRepos((await grantsOf(prompt, {})).requests), true, prompt);
    }
    for (const prompt of ['commit the docs', 'open the settings page and commit']) assert.strictEqual(asksRepos((await grantsOf(prompt, {})).requests), false, prompt);
  });

  test('case 36: the reader\'s repos are granted beside a bare line\'s, one for each new issue there, no more than one message can order; an unanswered read keeps only the bare line\'s name, and so does a repos that is no list', async () => {
    const message = 'workkit\ncomment on omega#3 with that';
    assert.deepStrictEqual((await grantsOf(message, { repos: ['omega'] })).repos, ['omega', 'workkit'], 'the bare line and the reader\'s answer');
    for (const reply of [null, { repos: 'omega' }]) assert.deepStrictEqual((await grantsOf(message, reply)).repos, ['workkit'], `the bare line alone, the model answering ${JSON.stringify(reply)}`);
    const three = await grantsOf('file 3 issues in omega for these', { file: 3, repos: ['omega', 'omega', 'omega'] });
    assert.deepStrictEqual(three.repos, ['omega', 'omega', 'omega'], 'case 22: three ordered there');
    assert.strictEqual((await grantsOf('file them all in omega', { file: 9, repos: Array(40).fill('omega') })).repos.length, 9, 'forty');
  });

  test('case 22: a name alone on its line orders one there at least: the reader\'s own count, an approved ask or the other spelling of the repo adds the bare line none', async () => {
    const message = 'omega\nfile 3 issues in omega for these';
    const three = await grantsOf(message, { file: 3, repos: ['omega', 'omega', 'omega'] });
    assert.deepStrictEqual(three.repos, ['omega', 'omega', 'omega'], 'three ordered in words');
    const none = await grantsOf(message, {});
    assert.deepStrictEqual(none.repos, ['omega'], 'the reader counts none: the bare line alone');
    const spelled = await grantsOf('me/omega\nmake one in omega for this', { repos: ['omega'] });
    assert.strictEqual(spelled.repos.length, 1, `one repo, spelled two ways, got: ${spelled.repos}`);
    const agent = '- **9.1 File it on me/omega?**\n- **10.1 File the timeout bug as an issue on me/omega?**';
    const { passes } = await answeredOver(stopped(passesOf(), agent), '9.1 yes, 10.1 yes\nomega', { agent, names: NAMES, reader: { approve: /./ } });
    assert.strictEqual(passes.repos, 'me/omega\nme/omega', 'case 23: two asks approved, the name beside them');
  });

  test('a message that is one a/b and nothing else orders an item there where it is a repo of the list or one an open ask names; any other a/b orders none, and asks no model', async () => {
    assert.deepStrictEqual((await grantsOf('me/omega')).repos, ['me/omega'], 'on the list');
    for (const prompt of ['n/a', '24/7', 'yes/no', 'src/app', 'docs/readme.md', 'someone/else', 'other/omega']) {
      const { repos, requests } = await grantsOf(prompt);
      assert.deepStrictEqual([repos, requests], [[], []], prompt);
    }
    const ask = 'ask new 5.1 create someone/else 1 File the ruling on someone/else?';
    assert.deepStrictEqual((await grantsOf('Someone/Else', {}, ask)).repos, ['someone/else'], 'the repo asked for');
    assert.deepStrictEqual((await grantsOf('n/a', {}, ask)).repos, [], 'another a/b while that ask waits');
  });

  test('a message that is one a/b with an order word on a side is read as any line with a word, one read, and orders what the reader counts', async () => {
    for (const [prompt, reply, wanted] of [
      ['commit/push', { commit: 1, push: 1 }, { commit: 1, push: 1 }],
      ['ship/deploy', { ship: 1, deploy: 'go' }, { ship: 1, deploy: 1 }],
      ['Push/done.', { push: 1 }, { push: 1 }],
    ]) {
      const { got, requests, repos } = await grantsOf(prompt, { deploy: null, ...reply });
      assert.deepStrictEqual([got.counts, requests.length, repos], [counts(wanted), 1, []], prompt);
    }
  });

  test('a name the reader gives orders an item as he wrote it: the name where it stands alone, the whole owner/name where it stands only after an owner, none for a part of a longer name', async () => {
    const ordered = async (prompt, name = 'omega') => (await grantsOf(prompt, { file: 1, repos: [name] })).repos;
    for (const prompt of ['file it in omega-docs', 'file it in omega.docs', 'file it in my-omega', 'file it in me/omega_docs', 'file what example.com/omega says']) {
      assert.deepStrictEqual(await ordered(prompt), [], prompt);
    }
    for (const prompt of ['file it in omega.', 'file it in omega - the parser bug', 'file it in "omega"', 'file it in omega, as other/omega did']) {
      assert.deepStrictEqual(await ordered(prompt), ['omega'], prompt);
    }
    for (const [prompt, whole] of [
      ['file it in me/omega', 'me/omega'], ['File it in Me/Omega.', 'me/omega'], ['file an issue in other/omega', 'other/omega'],
      ['file it on https://github.com/other/omega/issues', 'other/omega'],
    ]) {
      for (const name of ['omega', whole]) assert.deepStrictEqual(await ordered(prompt, name), [whole], `${prompt}, the reader answering ${name}`);
    }
  });
});

describe('triggers: a fix that needs an issue, and a repo named by ear', () => {
  // The machine's list, kit the chat's own repo.
  const NAMES = ['kit', 'acme-web', 'omega', 'parser', 'notifly-app'].map((name) => ({ name, dir: `/repos/${name}` }));
  const UPLOAD = '- **81. The upload:** in acme-web, it keeps the old name.';
  const MENU = '- **82. The menu:** in parser, it closes on scroll.';

  /**
   * What wordsIn resolves for the message he answers `agent` with, the chat's issue reminder out already, and the lines its
   * reader was handed, null when it was not asked. `says` is that reader: its answer, given the lines.
   */
  const readOver = async (agent, message, says, open = []) => {
    let lines = null;
    const read = async (prompt, words, repoNames, handed) => {
      lines = handed.map(({ line }) => line);
      return says(lines);
    };
    const got = await heard(message, read, {
      skip: ['issue'], names: NAMES, own: ['kit'], open, agent,
    });
    return { got, lines };
  };
  const yesToAll = (lines) => answered({}, [], [], lines);

  test('case 2: a yes to the finding\'s line orders one new issue in the repo it names, and one filing; a no or no verdict orders nothing; neither is an answer to an ask', async () => {
    for (const [what, says, repos, filed] of [
      ['a yes', yesToAll, ['acme-web'], { file: 1 }],
      ['a no', (lines) => answered({}, [], [], [], lines), [], {}],
      ['no verdict', () => answered(), [], {}],
    ]) {
      const { got, lines } = await readOver(UPLOAD, '81 fix', says);
      assert.deepStrictEqual(lines, ['told 81 acme-web'], `${what}: the line the reader judged`);
      assert.deepStrictEqual([got.repos, got.counts, got.approved, got.refused], [repos, counts(filed), [], []], what);
    }
  });

  test('case 3: "81 fix, 82 fix" and a yes to both order two new issues, two in one repo where both findings name it', async () => {
    for (const [reply, repos] of [
      [`${UPLOAD}\n${MENU}`, ['acme-web', 'parser']],
      [`${UPLOAD}\n${MENU.replace('parser', 'acme-web')}`, ['acme-web', 'acme-web']],
    ]) {
      const { got } = await readOver(reply, '81 fix, 82 fix', yesToAll);
      assert.deepStrictEqual([got.repos.toSorted(), got.counts], [repos, counts({ file: 2 })], reply);
    }
  });

  test('case 4: an item that names two repos is a line for each, and a yes to both orders one issue, in the first it names', async () => {
    const { got, lines } = await readOver('- **81. The sync:** parser drops the date, so acme-web shows none.', '81 fix', yesToAll);
    assert.deepStrictEqual(lines.toSorted(), ['told 81 acme-web', 'told 81 parser']);
    assert.deepStrictEqual([got.repos, got.counts], [['parser'], counts({ file: 1 })]);
  });

  test('case 5: no line for an item that names only the chat\'s own repo, a repo off the list or none, or that opens with an issue\'s link; with no other line and no word of his, no model is asked', async () => {
    const unlined = [
      '- **81. The gate:** in kit, it reads the old branch.',
      '- **82. The gate:** in someone/else, it reads the old branch.',
      '- **83. The gate:** it reads the old branch.',
      `- **84. ${issueLink('me/acme-web', 5)} [inbox]: the logo in acme-web is blurry:** it is drawn twice.`,
    ];
    assert.deepStrictEqual((await readOver([...unlined, UPLOAD.replace('81', '85')].join('\n'), '81-85 fix', yesToAll)).lines, ['told 85 acme-web'], 'beside a finding of another repo');
    for (const [i, item] of unlined.entries()) {
      const { got, lines } = await readOver(item, `${81 + i} fix`, yesToAll);
      assert.deepStrictEqual([lines, got.outcome, got.repos], [null, 'none', []], item);
    }
  });

  test('case 6: an open question that files under the item\'s number in a named repo stands for it, so the item gets no line; beside one that names no repo, a yes to both is one issue and one filing', async () => {
    const asking = async (asked, message) => {
      const reply = `${UPLOAD}\n  - **81.1 ${asked}**\n${MENU}`;
      return readOver(reply, message, (lines) => yesToAll(lines.filter((line) => line.includes('81'))), await openIn(stopped(passesOf(), reply)));
    };
    const { lines } = await asking('File it on me/acme-web?', '81 fix');
    assert.deepStrictEqual(lines.filter((line) => line.startsWith('told')), ['told 82 parser'], 'the question names the repo');
    const { got } = await asking('File it?', '81 yes fix it');
    assert.deepStrictEqual([got.repos, got.counts, got.approved], [['acme-web'], counts({ file: 1 }), ['ask new 81.1 file - 1 File it?']], 'the question names none');
  });

  test('case 7: a read of a finding with no answer orders nothing, its outcome unanswered', async () => {
    const { got } = await readOver(UPLOAD, '81 fix', () => NO_ANSWER);
    assert.deepStrictEqual([got.repos, got.counts, got.outcome], [[], counts(), 'unanswered']);
  });

  test('case 8: a repo the reader answers counts where the reply names it, is dropped where neither he nor the reply does, and a name of his the list lacks is handed on as he wrote it', async () => {
    const says = () => answered({ file: 1 }, [], ['acme-web', 'omega', 'Akme']);
    const { got } = await readOver('The upload in acme-web keeps the old name.', 'file an issue in Akme', says);
    assert.deepStrictEqual(got.repos.toSorted(), ['Akme', 'acme-web']);
  });

  test('case 24: an item that links an issue of the repo it names, anywhere in its text, gets no line for that repo; one that links another repo\'s issue keeps its line', async () => {
    for (const [link, wanted] of [
      [` (${issueLink('me/acme-web', 5)})`, null], [' It is acme-web#5.', null], [' It is me/acme-web#5.', null],
      [' It is https://github.com/me/acme-web/issues/5.', null], ['\n  - It is acme-web#5.', null],
      [` ${issueLink('me/parser', 5)} caused it.`, ['told 81 acme-web']], [' It is like parser#5.', ['told 81 acme-web']],
    ]) assert.deepStrictEqual((await readOver(`${UPLOAD}${link}`, '81 fix', yesToAll)).lines, wanted, link);
  });

  test('case 28: a yes to more findings than one message can order opens nine, the most of any order, repos and filings alike', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => UPLOAD.replace('81', String(81 + i))).join('\n');
    const { got, lines } = await readOver(twelve, '81-92 fix', yesToAll);
    assert.strictEqual(lines.length, 12, 'a line for each');
    assert.deepStrictEqual([got.repos, got.counts], [Array(9).fill('acme-web'), counts({ file: 9 })]);
  });

  // The repo the reply names, by its product's name in one row, stands in his message only inside a longer name, but in the
  // last row, where he got it wrong.
  for (const [message, repo, heardAs, wanted] of [
    ['file an issue in omega-docs', 'omega', 'omega', []], ['file an issue in omega-docs', 'omega', 'omega-docs', ['omega-docs']],
    ['file it in acme-website', 'acme-web', 'acme-web', []], ['file it in acme-website', 'acme-web', 'acme-website', ['acme-website']],
    ['file it in acme-website', 'Acme', 'Acme', []],
    ['file an issue in note fly app', 'notifly-app', 'notifly-app', ['notifly-app']],
  ]) {
    test(`case 33: "${message}" over a reply that names ${repo}, the reader answering ${heardAs}, orders ${wanted.length ? `one in ${wanted}` : 'none'}`, async () => {
      const { got } = await readOver(`The fix is in ${repo}.`, message, () => answered({ file: 1 }, [], [heardAs]));
      assert.deepStrictEqual(got.repos, wanted);
    });
  }

  const FINAL = 'Findings:\n\n- **1. The upload:** in acme-web, it keeps the old name.';
  for (const [what, reply, repos] of [
    ['an earlier list\'s item 1 names another repo: the last one\'s opens', `The plan:\n\n1. Read how parser does it.\n2. Fix it here.\n\n${FINAL}`, ['acme-web']],
    ['an earlier list\'s item 1 links an issue of the repo: the last one, which links none, opens', `The plan:\n\n1. Close acme-web#5 first.\n\n${FINAL}`, ['acme-web']],
    ['an earlier list\'s item 1 names a repo and the last one none: nothing opens', `The plan:\n\n1. Read how parser does it.\n\n${FINAL.replace('in acme-web, ', '')}`, []],
    ['a step 1 under item 2 names another repo: item 1\'s own opens', `${FINAL}\n- **2. The date:** it is wrong. To see it:\n  1. Open the parser page.\n  2. Pick a day.`, ['acme-web']],
  ]) {
    test(`case 34: "1 fix" where ${what}`, async () => {
      const { got } = await readOver(reply, '1 fix', (lines) => yesToAll(lines.filter((line) => line.startsWith('told 1 '))));
      assert.deepStrictEqual([got.repos, got.counts], [repos, counts({ file: repos.length })]);
    });
  }
});

describe('triggers: the owner\'s answer to what is open', () => {
  const [ASK, GRANT] = ['ask new 5.1 create me/there 1 File the ruling on me/there?', 'me/web'];
  const openOf = (...lines) => mods('owner-pass').openLines(lines.join('\n'));
  const OPEN = openOf(ASK, GRANT);

  /** What wordsIn resolves for the message with `open` lines, and each read's arguments. */
  const answerTo = async (prompt, answer, open = OPEN) => {
    const calls = [];
    const read = async (...args) => {
      calls.push(args);
      return answer;
    };
    return { got: await heard(prompt, read, { open }), calls };
  };

  test('with something open, a message that mentions no word goes to the reader once with the open lines, and the lines it approves and refuses are the message\'s', async () => {
    const { got, calls } = await answerTo('sure, do it, and never mind web', answered({}, [], [], [ASK], [GRANT]));
    assert.deepStrictEqual(calls.map(([message, words, , open]) => [message, words, open]), [['sure, do it, and never mind web', [], OPEN]], 'one read: the whole message, no word, the open lines');
    assert.deepStrictEqual([got.approved, got.refused, got.outcome], [[ASK], [GRANT], 'read'], 'the answer');
  });

  test('with something open, a yes holding go also asks the reader about issue, in the same one read', async () => {
    const { calls } = await answerTo('sure, go ahead', answered({ issue: 0 }, [], [], [ASK]));
    assert.deepStrictEqual([calls.length, calls[0][1]], [1, ['issue']], 'one read, asked about issue');
  });

  test('with an ask open, a message that is nothing but a paste asks no reader, and the ask stays', async () => {
    const { got, calls } = await answerTo('<pasted_content lines="2">\nyes\nfile it\n</pasted_content>', answered({}, [], [], [ASK]));
    assert.deepStrictEqual(calls, [], 'no read');
    assert.strictEqual(mods('owner-pass').passText('repos', ASK, got), ASK, 'the pass after it');
  });

  test('an unanswered read approves and refuses nothing; a bare yes line is no approval without the reader', async () => {
    const { got, calls } = await answerTo('yes', NO_ANSWER);
    assert.strictEqual(calls.length, 1, 'the reader was asked');
    assert.deepStrictEqual([got.approved, got.refused, got.outcome], [[], [], 'unanswered'], 'no answer');
  });

  test('with nothing open, a message mentioning nothing asks no reader, and approves and refuses nothing', async () => {
    const { got, calls } = await answerTo('sure, do it', answered({}, [], [], [ASK], [GRANT]), []);
    assert.deepStrictEqual([calls.length, got.approved, got.refused, got.outcome], [0, [], [], 'none'], 'no read, no answer');
  });

  test('an approved ask of an owner word counts as that word, a go as issue and a pass as pass; the yes and the word itself for the same one are one', async () => {
    const line = (at, act, target = '-', count = 1) => `ask new ${at} ${act} ${target} ${count} ${act} it?`;
    const table = [
      ['two commits asked in two questions', [line('1.1', 'commit'), line('2.1', 'commit')], { commit: 2 }],
      ['a commit in each of two repos in one question', [line('1.1', 'commit', '-', 2)], { commit: 2 }],
      ['a push in each of two repos in one question, and one more asked', [line('1.1', 'push', '-', 2), line('2.1', 'push')], { push: 3 }],
      ['three filings in one question', [line('1.1', 'file', '-', 3)], { file: 3 }],
      ['more filings than one message orders', [line('1.1', 'file', '-', 9), line('2.1', 'file', '-', 9)], { file: 9 }],
      ['a go on a batch', [line('1.1', 'go', 'b1')], { issue: 1 }],
      ['a qa item\'s pass', [line('24', 'pass', 'me/app#33')], { pass: 1 }],
      ['triage', [line('1.1', 'triage')], { triage: 1 }],
      ['a deploy', [line('1.1', 'deploy')], { deploy: 1 }],
    ];
    for (const [what, lines, wanted] of table) {
      const { got } = await answerTo('yes to those', answered({}, [], [], lines), openOf(...lines));
      assert.deepStrictEqual(got.counts, counts(wanted), what);
    }
    const commit = line('1.1', 'commit');
    const both = await answerTo('1.1 yes commit', answered({ commit: 1 }, [], [], [commit]), openOf(commit));
    assert.deepStrictEqual(both.got.counts, counts({ commit: 1 }), 'a commit asked and ordered in one message');
  });

  test('a yes to a commit asked for two repos holds two commits, and a yes to a deploy, the word beside it or not, one deploy and every step before it', async () => {
    const [commits, deploy] = ['ask new 1.1 commit - 2 Commit me/app and me/web?', 'ask new 2.1 deploy - 1 Deploy to production?'];
    const whole = ['deploy', 'ship:no-deploy'];
    for (const [ask, answer, wanted] of [[commits, {}, ['commit', 'commit']], [deploy, {}, whole], [deploy, { deploy: 1 }, whole]]) {
      const { got } = await answerTo('yes to that one', answered(answer, [], [], [ask]), openOf(ask));
      assert.deepStrictEqual(mods('owner-pass').passText('ship', ask, got).split('\n').sort(), wanted, `${ask}, the order ${JSON.stringify(answer)}`);
    }
  });

  test('a word the reader says no to decides no ask: one it approved stays approved, and counts its word', async () => {
    const ask = 'ask new 6.1 push - 1 Push main?';
    const { got } = await answerTo('6.1 yes\n7.1 no dont push that', answered({}, ['push'], [], [ask]), openOf(ask));
    assert.deepStrictEqual([got.counts.push, got.approved, got.refused], [1, [ask], []]);
  });
});
