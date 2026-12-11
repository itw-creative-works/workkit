// Tests for hooks/mods/triggers.js, the one table of owner words, and wordsIn(prompt, read, skip, names): a word's alone
// line counts it with no read, any other mention asks the reader once, the fake `read` here recording each call and
// answering as the case says; a repo name grants the same way, its bare line with no read. A frame or an empty prompt
// matches nothing. The reader itself: test/hooks/owner-reader.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mods, counts, said: answered, WORDS, ORDER_WORDS,
} = require('../lib/mods-inputs');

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
  return { got: await mods('triggers').wordsIn(prompt, r.read, skip), calls: r.calls };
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
  test('eight words in the table\'s order, triage after push, each a mention and an alone pattern, an unanswered reminder counting 1 and an unanswered order 0', async () => {
    const { TRIGGERS, ORDER_WORDS: orders } = mods('triggers');
    assert.deepStrictEqual(Object.keys(TRIGGERS), ['file', 'ship', 'commit', 'push', 'triage', 'pass', 'compact', 'issue'], 'the words, in order');
    assert.deepStrictEqual(orders, ['file', 'ship', 'commit', 'push', 'triage'], 'the order words');
    for (const word of WORDS) {
      assert.ok(TRIGGERS[word].mention instanceof RegExp, `${word}: a mention pattern`);
      assert.ok(TRIGGERS[word].alone instanceof RegExp, `${word}: an alone pattern`);
    }
    const unanswered = Object.fromEntries(WORDS.map((w) => [w, TRIGGERS[w].unanswered]));
    assert.deepStrictEqual(unanswered, counts({ pass: 1, compact: 1, issue: 1 }), 'each word\'s count when the reader gives no answer');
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
      'clear this chat', 'new chat', 'fresh session', 'start over',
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
      ['ship', 'sihp it'], ['ship', 'realease it'], ['commit', 'ocmmit this'], ['commit', 'cmmit that'], ['file', 'fiel it'],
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
    const table = [['ship', 'ship'], ['Ship.', 'ship'], ['commit!', 'commit'], ['/workkit:ship', 'ship'], ['/workkit:ship minor', 'ship'], ['/ship', 'ship']];
    for (const [prompt, word] of table) {
      const { got, calls } = await wordsOf(prompt);
      assert.deepStrictEqual(got.counts, counts({ [word]: 1 }), `${JSON.stringify(prompt)} counts one ${word}`);
      assert.strictEqual(got.outcome, 'bare', `${JSON.stringify(prompt)}: the outcome`);
      assert.deepStrictEqual(calls, [], `${JSON.stringify(prompt)}: no read`);
    }
  });

  test('case 3: "581 pass" on one line and "ship" alone on the next: ship 1 from the bare line, the reader asked only about the other line\'s words', async () => {
    const message = '581 pass\nship';
    for (const answer of [answered({ pass: 1 }), NO_ANSWER]) {
      const { got, calls } = await wordsOf(message, answer);
      assert.strictEqual(got.counts.ship, 1, `ship with the reader answering ${JSON.stringify(answer)}`);
      assert.deepStrictEqual(calls, [[message, ['pass', 'issue']]], 'one read, the whole message and the words of the line that is no alone line');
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
    assert.deepStrictEqual(shipped.calls, [['ship the code', ['ship']]], 'one read, the whole message and the word it mentions');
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
    const both = await wordsOf('ok commit and push', answered({ commit: 1, push: 1 }));
    assert.deepStrictEqual(both.got.counts, counts({ commit: 1, push: 1 }), '"ok commit and push" gives a commit and a push');
    assert.deepStrictEqual(both.calls.map(([, words]) => words), [['commit', 'push']], 'the reader is asked about commit and push');
    const shipped = await wordsOf('581 pass, 582 yes ship', answered({ ship: 1, pass: 1 }));
    assert.strictEqual(shipped.got.counts.ship, 1, '"581 pass, 582 yes ship" gives a ship');
    assert.deepStrictEqual(shipped.calls.map(([, words]) => words), [['ship', 'pass', 'issue']], 'asked about every word mentioned, in the table\'s order');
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
      assert.deepStrictEqual(calls, [['ship\nwhich commit broke it', ['commit']]], 'the reader is asked once, about commit');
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
    const bare = await mods('triggers').wordsIn('compact\nactually dont compact yet', replying('{"compact":0,"no":["compact"]}'));
    assert.deepStrictEqual([bare.counts, bare.noes], [counts({ compact: 1 }), []], 'a bare "compact" line, then a no');
    const counted = await mods('triggers').wordsIn('591 doesn\'t pass, 592 pass', replying('{"pass":1,"issue":0,"no":["pass"]}'));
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
  // Each word alone on its line, and an issue mention.
  const SAID = ['file', 'ship', 'commit', 'push', 'pass', 'compact', 'continue', 'work on #12'];
  const frames = (word) => [
    `<task-notification>\n<task-id>b1</task-id>\n<summary>the worker said:\n${word}</summary>\n</task-notification>`,
    `[SYSTEM NOTIFICATION - NOT USER INPUT]\n${word}`,
    `[Subagent hand-back]\n${word}`,
  ];

  test('case 10: a harness frame that holds a word, or an empty prompt, counts nothing, its outcome none, and asks no reader', async () => {
    for (const prompt of [...SAID.flatMap(frames), '']) {
      const { got, calls } = await wordsOf(prompt, answered({ ship: 1, file: 1, compact: 1, issue: 1 }));
      assert.deepStrictEqual([got.counts, got.noes, got.outcome], [counts(), [], 'none'], `${JSON.stringify(prompt)} counts nothing`);
      assert.deepStrictEqual(calls, [], `${JSON.stringify(prompt)}: no read`);
    }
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
    const message = 'commit this\n<pasted_content lines="2">\nship\npass\n</pasted_content>';
    const { got, calls } = await wordsOf(message, answered({ commit: 1 }));
    assert.deepStrictEqual(calls, [['commit this\n', ['commit']]], 'one read, about commit, the block absent');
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

  test('a mention of release asks the reader about ship: "release it" answered 1 counts ship 1; "should we release" and "the release job failed" answered 0 count 0 and open no pass', async () => {
    const table = [['release it', 1, 'ship'], ['should we release', 0, ''], ['the release job failed', 0, '']];
    for (const [prompt, n, pass] of table) {
      const { got, calls } = await wordsOf(prompt, answered({ ship: n }));
      assert.deepStrictEqual(calls, [[prompt, ['ship']]], `${JSON.stringify(prompt)}: one read, about ship`);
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

  test('"no release" is a ship option, never a no to ship: "ship" then "no release" counts ship 1 with no read and opens the pass; "skip release" alone is no mention', async () => {
    const { got, calls } = await wordsOf('ship\nno release', answered({ ship: 0 }, ['ship']));
    assert.deepStrictEqual([got.counts, calls], [counts({ ship: 1 }), []], 'ship 1, no read');
    assert.strictEqual(shipPass(got), 'ship', 'the ship pass');
    assert.strictEqual(mentions('ship', 'skip release'), false, '"skip release" mentions no ship');
    const skipped = await wordsOf('skip release', answered({ ship: 1 }));
    assert.deepStrictEqual([skipped.got.counts, skipped.calls], [counts(), []], '"skip release": nothing counted, no read');
  });
});

describe('triggers: the repo names', () => {
  // The names wordsIn is handed, as repoNames gives them.
  const NAMES = [{ name: 'workkit', dir: '/repos/workkit' }, { name: 'omega', dir: '/repos/omega' }];

  /** A granted name as wordsIn or the reader lists it, a plain name or a { name } entry. */
  const nameOf = (entry) => (typeof entry === 'string' ? entry : entry.name);

  /** What wordsIn resolves for the message under `names`, each read's three arguments, and the granted names sorted. */
  const grantsOf = async (prompt, answer = NO_ANSWER, names = NAMES) => {
    const calls = [];
    const read = async (...args) => {
      calls.push(args);
      return answer;
    };
    const got = await mods('triggers').wordsIn(prompt, read, undefined, names);
    assert.ok(Array.isArray(got.repos), `${JSON.stringify(prompt)}: repos is a list, got ${JSON.stringify(got.repos)}`);
    return { got, calls, repos: got.repos.map(nameOf).sort() };
  };

  test('case 35: a bare line of names grants each with no read; a name inside a sentence asks the reader with it among the repo names; a name joined by - or / or inside a longer word is none', async () => {
    for (const [prompt, wanted] of [['workkit', ['workkit']], ['workkit and omega.', ['omega', 'workkit']]]) {
      const { calls, repos } = await grantsOf(prompt);
      assert.deepStrictEqual([repos, calls], [wanted, []], `${JSON.stringify(prompt)}: granted with no read`);
    }
    const { calls } = await grantsOf('comment on workkit#619 with that', answered());
    assert.strictEqual(calls.length, 1, 'the sentence asks the reader once');
    assert.ok((calls[0][2] || []).map(nameOf).includes('workkit'), `the reader is asked about workkit, got ${JSON.stringify(calls[0][2])}`);
    for (const prompt of ['my-workkit-fork', 'workkit/', 'the workkits']) {
      const { calls: none, repos } = await grantsOf(prompt, answered());
      assert.deepStrictEqual([repos, none], [[], []], `${JSON.stringify(prompt)}: no name, no read`);
    }
  });

  test('case 36: the reader\'s repos are granted beside a bare line\'s; an unanswered read keeps only the bare line\'s name', async () => {
    const message = 'workkit\ncomment on omega#3 with that';
    const read = await grantsOf(message, answered({}, [], ['omega']));
    assert.deepStrictEqual(read.repos, ['omega', 'workkit'], 'the bare line and the reader\'s answer');
    const unanswered = await grantsOf(message, NO_ANSWER);
    assert.deepStrictEqual(unanswered.repos, ['workkit'], 'no answer: the bare line alone');
  });

  test('case 37: two roster folders named omega with different origins: omega alone grants neither, ITW-Creative-Works/omega grants that one', async () => {
    const files = { '/w/home/.workkit/.repos.json': JSON.stringify({ repos: { '/w/a/omega': 'enabled', '/w/b/omega': 'enabled' } }) };
    const names = await mods('optin').repoNames({ HOME: '/w/home' }, async (p) => files[p] ?? null);
    const bare = await grantsOf('omega', answered(), names);
    assert.deepStrictEqual(bare.got.repos, [], 'a name two folders share grants neither');
    const slug = await grantsOf('ITW-Creative-Works/omega', answered(), names);
    assert.strictEqual(slug.got.repos.length, 1, `the slug form grants one, got ${JSON.stringify(slug.got.repos)}`);
    const [granted] = slug.got.repos;
    const spelled = typeof granted === 'string' ? granted : granted.slug;
    assert.strictEqual(String(spelled).toLowerCase(), 'itw-creative-works/omega', `the grant is that slug, got ${JSON.stringify(granted)}`);
  });
});

describe('triggers: the owner\'s answer to the agent\'s ask', () => {
  const ASKS = [{ slug: 'me/there', what: 'comment the ruling on #5' }];

  /** What wordsIn resolves for the message with `asks` pending, and each read's four arguments. */
  const answerTo = async (prompt, answer, asks = ASKS) => {
    const calls = [];
    const read = async (...args) => {
      calls.push(args);
      return answer;
    };
    return { got: await mods('triggers').wordsIn(prompt, read, undefined, [], asks), calls };
  };

  test('with an ask pending, a yes in any words, which mentions no word, goes to the reader with the asks, and its approval is the message\'s', async () => {
    const { got, calls } = await answerTo('sure, do it', answered({}, [], [], true));
    assert.strictEqual(calls.length, 1, 'the reader asked once');
    assert.deepStrictEqual(calls[0], ['sure, do it', [], [], ASKS], 'the whole message, no word, no name, the asks');
    assert.strictEqual(got.approved, true, 'approved');
    assert.strictEqual(got.outcome, 'read', 'read');
  });

  test('with an ask pending, a yes holding go also asks the reader about issue, in the same one read', async () => {
    const { calls } = await answerTo('sure, go ahead', answered({ issue: 0 }, [], [], true));
    assert.deepStrictEqual([calls.length, calls[0][1]], [1, ['issue']], 'one read, asked about issue');
  });

  test('a no, or a message the reader says does not answer the ask, approves nothing', async () => {
    for (const prompt of ['no, keep it here', 'why does it need that repo?']) {
      const { got } = await answerTo(prompt, answered({}, [], [], false));
      assert.strictEqual(got.approved, false, `${JSON.stringify(prompt)}: not approved`);
    }
  });

  test('an unanswered read approves nothing; a bare yes line is no approval without the reader', async () => {
    for (const prompt of ['yes', 'go ahead and do it']) {
      const { got, calls } = await answerTo(prompt, NO_ANSWER);
      assert.strictEqual(calls.length, 1, `${JSON.stringify(prompt)}: the reader was asked`);
      assert.deepStrictEqual([got.approved, got.outcome], [false, 'unanswered'], `${JSON.stringify(prompt)}: no approval`);
    }
  });

  test('with no ask pending a message mentioning nothing asks no reader, and a reader\'s stray approval is ignored', async () => {
    const quiet = await answerTo('sure, do it', answered({}, [], [], true), []);
    assert.deepStrictEqual([quiet.calls.length, quiet.got.approved, quiet.got.outcome], [0, false, 'none'], 'no read, no approval');
    const mentioned = await answerTo('ship it', answered({ ship: 1 }, [], [], true), []);
    assert.strictEqual(mentioned.got.approved, false, 'a reader answering approved with no ask pending approves nothing');
  });
});
