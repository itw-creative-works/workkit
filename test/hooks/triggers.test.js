// Tests for hooks/mods/triggers.js, the one table of owner words, and wordsIn(prompt, read, skip): a word's alone line
// counts it with no read, any other mention asks the reader once, the fake `read` here recording each call and answering
// as the case says. A frame or an empty prompt matches nothing. The reader itself: test/hooks/owner-reader.test.js.

const { describe, test, expect } = require('../lib/harness');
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
  test('eight words in the table\'s order, next after issue, each a mention and an alone pattern, an unanswered reminder (next included) counting 1 and an unanswered order 0', async () => {
    const { TRIGGERS, ORDER_WORDS: orders } = mods('triggers');
    expect(Object.keys(TRIGGERS), 'the words, in order').toEqual(['file', 'ship', 'commit', 'push', 'pass', 'compact', 'issue', 'next']);
    expect(orders, 'the order words').toEqual(['file', 'ship', 'commit', 'push']);
    for (const word of WORDS) {
      expect(TRIGGERS[word].mention instanceof RegExp && TRIGGERS[word].alone instanceof RegExp, `${word}: a mention and an alone pattern`).toBe(true);
    }
    const unanswered = Object.fromEntries(WORDS.map((w) => [w, TRIGGERS[w].unanswered]));
    expect(unanswered, 'each word\'s count when the reader gives no answer').toEqual(counts({ pass: 1, compact: 1, issue: 1, next: 1 }));
    const { got, calls } = await wordsOf('so what\'s left for today', NO_ANSWER);
    expect([got.counts, got.outcome, calls.length], 'a next mention the reader gives no answer for').toEqual([counts({ next: 1 }), 'unanswered', 1]);
  });
});

describe('triggers: a word\'s mention', () => {
  test('case 1: the whole word anywhere is a mention; a word joined by - or /, or part of a longer word, is none', () => {
    for (const [word, prompt] of [['file', 'file it'], ['file', 'which file changed?'], ['file', 'Findings: file it'], ['ship', 'ship the code']]) {
      expect(mentions(word, prompt), `${JSON.stringify(prompt)} mentions ${word}`).toBe(true);
    }
    for (const prompt of ['profile it', 'i want both repos shipped', 'it was committed already', 'pre-commit, commit-msg and pre-push', 'the commit/ship step']) {
      for (const word of ORDER_WORDS) expect(mentions(word, prompt), `${JSON.stringify(prompt)} mentions no ${word}`).toBe(false);
    }
  });

  test('pass: the whole word is a mention the reader is asked about; a longer word or one joined by - is none', async () => {
    for (const prompt of ['591 pass', 'did the tests pass', 'pass the session id to the hook']) {
      expect(await askedOf(prompt), `${JSON.stringify(prompt)} asks about pass`).toContain('pass');
    }
    for (const prompt of ['it passed', 'the password is wrong', 'bypass the cache', 'a pass-through mode']) {
      expect(await askedOf(prompt), `${JSON.stringify(prompt)} asks about nothing`).toEqual([]);
    }
  });

  test('compact: the compaction phrases are a mention the reader is asked about; context without its followers is none', async () => {
    const heard = [
      'Can I compact?', 'my context is running out', 'context window is full', 'the context is low',
      'we are running out of context here', 'I am running low on context', 'almost out of context, what next', 'clear the chat',
      'clear this chat', 'new chat', 'fresh session', 'start over',
    ];
    for (const prompt of heard) expect(await askedOf(prompt), `${JSON.stringify(prompt)} asks about compact`).toContain('compact');
    for (const prompt of ['ship the release when CI is green', 'in this context, follow the steps below', 'the context of the bug is issue #12']) {
      expect(await askedOf(prompt), `${JSON.stringify(prompt)} asks nothing about compact`).not.toContain('compact');
    }
  });

  test('issue: #N, a queue phrase and a bare 2 to 4 digit number are a mention the reader is asked about; a phrase inside a longer word is none', async () => {
    const heard = [
      'ok go now, work on the issues we discussed', '#42', 'we do 878 880 and 879', "Let's finish up these issues",
      'what is in the batch', 'the open items', 'let\u{2019}s do it', 'keep going', 'next one',
      'work the backlog', 'do issue twelve', 'look at the issues', 'grab the next issue', 'go now', 'lets do it',
      'check my task list', 'clear the queue', 'show the board', 'do 215', 'port 8080 is taken',
    ];
    for (const prompt of heard) expect(await askedOf(prompt), `${JSON.stringify(prompt)} asks about issue`).toContain('issue');
    const silent = ['ship the release when CI is green', 'version 1.2.3', 'a1234b', 'does the framework only run on mac', 'I presume this is fine', 'this api is discontinued'];
    for (const prompt of silent) expect(await askedOf(prompt), `${JSON.stringify(prompt)} asks nothing about issue`).not.toContain('issue');
  });

  test('issue: "ok go 2" is a mention the reader is asked about; "gone 2" and "ago 2" mention nothing', async () => {
    expect(await askedOf('ok go 2'), '"ok go 2" asks about issue').toEqual(['issue']);
    for (const prompt of ['gone 2', 'ago 2']) {
      const { got, calls } = await wordsOf(prompt, answered({ issue: 1 }));
      expect([got.counts, calls], `${JSON.stringify(prompt)}: nothing counted, no read`).toEqual([counts(), []]);
    }
  });

  test('next: "ok whats next?" asks the reader about next and not about issue; "continue" still counts issue with no read', async () => {
    expect(await askedOf('ok whats next?'), '"ok whats next?" asks about next alone').toEqual(['next']);
    const { got, calls } = await wordsOf('continue');
    expect([got.counts, calls], '"continue": issue 1, no read').toEqual([counts({ issue: 1 }), []]);
  });

  test('next: "what now", "what\'s left" and "what next" inside a longer line ask the reader about next alone, never issue', async () => {
    for (const prompt of ['ok what now?', 'so what\'s left for today', 'ok what next then']) {
      expect(await askedOf(prompt), `${JSON.stringify(prompt)} asks about next alone`).toEqual(['next']);
    }
  });
});

describe('triggers: wordsIn', () => {
  test('case 2: a message that mentions no word counts nothing, its outcome none, and the reader is not asked', async () => {
    for (const prompt of ['what is next', 'the shipping label', 'it was committed already']) {
      const { got, calls } = await wordsOf(prompt, answered({ ship: 1 }));
      expect(got.counts, `${JSON.stringify(prompt)} counts nothing`).toEqual(counts());
      expect(got.noes, `${JSON.stringify(prompt)}: no noes`).toEqual([]);
      expect(got.outcome, `${JSON.stringify(prompt)}: the outcome`).toBe('none');
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });

  test('case 3: a line holding only the word, or the ship skill\'s command first on its line, counts it once with no read, its outcome bare', async () => {
    const table = [['ship', 'ship'], ['Ship.', 'ship'], ['commit!', 'commit'], ['/workkit:ship', 'ship'], ['/workkit:ship minor', 'ship'], ['/ship', 'ship']];
    for (const [prompt, word] of table) {
      const { got, calls } = await wordsOf(prompt);
      expect(got.counts, `${JSON.stringify(prompt)} counts one ${word}`).toEqual(counts({ [word]: 1 }));
      expect(got.outcome, `${JSON.stringify(prompt)}: the outcome`).toBe('bare');
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });

  test('case 3: "581 pass" on one line and "ship" alone on the next: ship 1 from the bare line, the reader asked only about the other line\'s words', async () => {
    const message = '581 pass\nship';
    for (const answer of [answered({ pass: 1 }), NO_ANSWER]) {
      const { got, calls } = await wordsOf(message, answer);
      expect(got.counts.ship, `ship with the reader answering ${JSON.stringify(answer)}`).toBe(1);
      expect(calls, 'one read, the whole message and the words of the line that is no alone line').toEqual([[message, ['pass', 'issue']]]);
    }
  });

  test('/compact first on its line, whatever follows, counts compact once with no read', async () => {
    for (const prompt of ['/compact', '/compact keep the issue list']) {
      const { got, calls } = await wordsOf(prompt);
      expect([got.counts, calls], `${JSON.stringify(prompt)}: compact 1, no read`).toEqual([counts({ compact: 1 }), []]);
    }
  });

  test('"pass?" alone is a question: it goes to the reader, and counts what the reader answers', async () => {
    const { got, calls } = await wordsOf('pass?', answered());
    expect(got.counts.pass, '"pass?" read as 0').toBe(0);
    expect(calls, 'one read, about pass').toEqual([['pass?', ['pass']]]);
  });

  test('"Pass!", and "continue" or "Resume." for issue, alone on a line count once with no read', async () => {
    const table = [['Pass!', 'pass'], ['continue', 'issue'], ['Resume.', 'issue']];
    for (const [prompt, word] of table) {
      const { got, calls } = await wordsOf(prompt);
      expect(got.counts, `${JSON.stringify(prompt)} counts one ${word}`).toEqual(counts({ [word]: 1 }));
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });

  test('a go line, "go" alone or with batch numbers, counts issue 1 with no read', async () => {
    for (const prompt of ['go', 'go 2', 'go 2 3', 'Go 1.']) {
      const { got, calls } = await wordsOf(prompt);
      expect([got.counts, got.outcome, calls], `${JSON.stringify(prompt)}: issue 1, bare, no read`).toEqual([counts({ issue: 1 }), 'bare', []]);
    }
  });

  test('next: a line holding only a next phrase, with or without its apostrophe or a closing ?, counts next 1 with no read', async () => {
    for (const prompt of ['what\'s next', 'whats next?', 'what next', 'what\'s left', 'what now', 'what\u{2019}s next']) {
      const { got, calls } = await wordsOf(prompt);
      expect([got.counts, got.outcome, calls], `${JSON.stringify(prompt)}: next 1, bare, no read`).toEqual([counts({ next: 1 }), 'bare', []]);
    }
  });

  test('case 4: any other mention goes to the reader once, with the whole message and the words it mentions; an answer is the count, outcome read', async () => {
    const shipped = await wordsOf('ship the code', answered({ ship: 1 }));
    expect(shipped.got.counts, '"ship the code" read as a ship').toEqual(counts({ ship: 1 }));
    expect(shipped.got.outcome, 'the outcome of an answer').toBe('read');
    expect(shipped.calls, 'one read, the whole message and the word it mentions').toEqual([['ship the code', ['ship']]]);
    const asked = await wordsOf('should we ship', answered());
    expect(asked.got.counts, '"should we ship" read as nothing').toEqual(counts());
    expect(asked.got.outcome, 'an answer of nothing is still read').toBe('read');
  });

  test('case 4: no answer from the reader: an order word counts 0, the outcome is unanswered and why is the reader\'s reason', async () => {
    const { got } = await wordsOf('should we ship', NO_ANSWER);
    expect(got.counts, '"should we ship" with no answer').toEqual(counts());
    expect(got.noes, 'no noes').toEqual([]);
    expect(got.outcome, 'the outcome').toBe('unanswered');
    expect(got.why, 'the reader\'s reason').toBe('the time limit');
  });

  test('case 5: the reader\'s counts are the counts: two filings, a commit and a push, a ship among other words', async () => {
    const filed = await wordsOf('file 7 and 9', answered({ file: 2 }));
    expect(filed.got.counts, '"file 7 and 9" gives two filings').toEqual(counts({ file: 2 }));
    const both = await wordsOf('ok commit and push', answered({ commit: 1, push: 1 }));
    expect(both.got.counts, '"ok commit and push" gives a commit and a push').toEqual(counts({ commit: 1, push: 1 }));
    expect(both.calls.map(([, words]) => words), 'the reader is asked about commit and push').toEqual([['commit', 'push']]);
    const shipped = await wordsOf('581 pass, 582 yes ship', answered({ ship: 1, pass: 1 }));
    expect(shipped.got.counts.ship, '"581 pass, 582 yes ship" gives a ship').toBe(1);
    expect(shipped.calls.map(([, words]) => words), 'asked about every word mentioned, in the table\'s order').toEqual([['ship', 'pass', 'issue']]);
  });

  test('case 6: the reader\'s no is the message\'s no, and counts nothing', async () => {
    const { got } = await wordsOf('no dont ship', answered({}, ['ship']));
    expect(got.counts, '"no dont ship"').toEqual(counts());
    expect(got.noes, 'the no').toEqual(['ship']);
  });

  test('case 7: a line holding only "ship" and another mentioning commit: ship 1, commit 0, one read, answered or not', async () => {
    for (const answer of [answered(), NO_ANSWER]) {
      const { got, calls } = await wordsOf('ship\nwhich commit broke it', answer);
      expect(got.counts, `the bare ship counted, the mention not, the reader answering ${JSON.stringify(answer)}`).toEqual(counts({ ship: 1 }));
      expect(calls, 'the reader is asked once, about commit').toEqual([['ship\nwhich commit broke it', ['commit']]]);
    }
  });

  test('case 47: a no wins over a bare line and over the reader\'s own count: ship 0, the no kept', async () => {
    const bare = await wordsOf('ship\nactually dont ship', answered({}, ['ship']));
    expect([bare.got.counts, bare.got.noes], 'a bare "ship" line, then "actually dont ship"').toEqual([counts(), ['ship']]);
    const counted = await wordsOf('ship it, no wait dont ship', answered({ ship: 1 }, ['ship']));
    expect([counted.got.counts, counted.got.noes], 'the reader counting a ship and saying no to it').toEqual([counts(), ['ship']]);
  });

  test('a no naming a reminder word is not kept and zeroes nothing: a bare line and the reader\'s count stand', async () => {
    const replying = (text) => async (prompt, words) => mods('owner-reader').readerAnswer(text, words);
    const bare = await mods('triggers').wordsIn('compact\nactually dont compact yet', replying('{"compact":0,"no":["compact"]}'));
    expect([bare.counts, bare.noes], 'a bare "compact" line, then a no').toEqual([counts({ compact: 1 }), []]);
    const counted = await mods('triggers').wordsIn('591 doesn\'t pass, 592 pass', replying('{"pass":1,"issue":0,"no":["pass"]}'));
    expect([counted.counts, counted.noes], 'the reader counting a pass and naming it in no').toEqual([counts({ pass: 1 }), []]);
  });

  test('case 50: "22 commit" with a question on a second line goes to the reader once, whole, and its answer counts the commit', async () => {
    const message = '22 commit\n16 why do we not already do this? it looks like an easy check';
    const { got, calls } = await wordsOf(message, answered({ commit: 1 }));
    expect(got.counts.commit, 'the commit').toBe(1);
    expect(calls, 'one read, the whole message, the words its lines mention (22 and 16 are issue mentions)').toEqual([[message, ['commit', 'issue']]]);
    const skipped = await wordsOf(message, answered({ commit: 1 }), ['issue']);
    expect(skipped.calls, 'with issue skipped, asked only about commit').toEqual([[message, ['commit']]]);
  });

  test('case 51: "compact" or "Compact?" alone counts 1 with no read; a mention counts what the reader answers', async () => {
    for (const prompt of ['compact', 'Compact?']) {
      const { got, calls } = await wordsOf(prompt);
      expect([got.counts.compact, calls.length], `${JSON.stringify(prompt)}: compact 1, no read`).toEqual([1, 0]);
    }
    const asked = await wordsOf('can i compact?', answered({ compact: 1 }));
    expect(asked.got.counts.compact, '"can i compact?" read as 1').toBe(1);
    const told = await wordsOf('i want to start a new chat but continue the harness work.. so what do we do?', answered());
    expect(told.got.counts.compact, 'a new chat described, read as 0').toBe(0);
  });

  test('case 52: a message mentioning commit, a compact word and #12 asks the reader once, about all three in the table\'s order', async () => {
    const message = 'commit this, then compact, then work on #12';
    const { calls } = await wordsOf(message, answered());
    expect(calls, 'one read, every word mentioned').toEqual([[message, ['commit', 'compact', 'issue']]]);
  });

  test('case 53: commit and a compact word with no answer: commit 0, compact 1, outcome unanswered', async () => {
    const { got } = await wordsOf('ok lets compact and commit', NO_ANSWER);
    expect(got.counts, 'the order word orders nothing, the reminder still fires').toEqual(counts({ compact: 1 }));
    expect(got.outcome, 'the outcome').toBe('unanswered');
    expect(got.why, 'the reader\'s reason').toBe('the time limit');
  });

  test('case 54: a skipped word is not matched and not asked: "do 215" with issue skipped counts nothing', async () => {
    for (const prompt of ['do 215', 'continue']) {
      const { got, calls } = await wordsOf(prompt, answered({ issue: 1 }), ['issue']);
      expect(got.counts, `${JSON.stringify(prompt)} with issue skipped`).toEqual(counts());
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });

  test('case 55: "pass" alone counts 1 with no read; "591 pass" and "pass the session id to the hook" count what the reader answers', async () => {
    const bare = await wordsOf('pass');
    expect([bare.got.counts.pass, bare.calls.length], '"pass" alone').toEqual([1, 0]);
    const passed = await wordsOf('591 pass', answered({ pass: 1 }));
    expect(passed.got.counts.pass, '"591 pass" read as 1').toBe(1);
    const handed = await wordsOf('pass the session id to the hook', answered());
    expect(handed.got.counts.pass, '"pass the session id to the hook" read as 0').toBe(0);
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
      expect([got.counts, got.noes, got.outcome], `${JSON.stringify(prompt)} counts nothing`).toEqual([counts(), [], 'none']);
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });

  test('case 10: the owner\'s paste is no frame: a word alone on a line after it still counts', async () => {
    const { got } = await wordsOf('<pasted_content lines="2">\nline one\nline two\n</pasted_content>\ncompact');
    expect(got.counts, 'the compact line after a paste').toEqual(counts({ compact: 1 }));
  });

  test('a line inside a block wrapped in a tag pair, a paste included, is no bare line and no mention', async () => {
    for (const block of ['<pasted_content lines="2">\nship\npass\n</pasted_content>', '<notes>\nship\npass\n</notes>']) {
      const { got, calls } = await wordsOf(`ok\n${block}`, answered({ ship: 1, pass: 1 }));
      expect([got.counts, got.outcome, calls], `"ok" and the block ${JSON.stringify(block)}`).toEqual([counts(), 'none', []]);
    }
    const open = await wordsOf('ok <notes>\nship');
    expect(open.got.counts, 'a tag with no closing pair is left as typed').toEqual(counts({ ship: 1 }));
  });

  test('a wrapped block inside a wrapped block is taken out whole: a line after the inner closer is no bare line', async () => {
    const message = 'look\n<pasted_content>x<pasted_content>y</pasted_content>ship\nz</pasted_content>';
    const { got, calls } = await wordsOf(message, answered({ ship: 1 }));
    expect([got.counts, got.outcome, calls], 'the nested paste, its ship line inside the outer block').toEqual([counts(), 'none', []]);
  });

  test('a tag name matches its closer in any letter case', async () => {
    const message = 'x <Pasted_Content>\nship\n</pasted_content>';
    const { got, calls } = await wordsOf(message, answered({ ship: 1 }));
    expect([got.counts, got.outcome, calls], 'a paste opened in mixed case, closed in lower case').toEqual([counts(), 'none', []]);
  });

  test('the owner\'s line between two wrapped blocks stays', async () => {
    const message = '<pasted_content>a</pasted_content>\nship\n<pasted_content>b</pasted_content>';
    const { got, calls } = await wordsOf(message, answered());
    expect([got.counts, got.outcome, calls], 'the bare ship between two pastes').toEqual([counts({ ship: 1 }), 'bare', []]);
  });

  test('the reader is sent the owner\'s own text, every wrapped block taken out', async () => {
    const message = 'commit this\n<pasted_content lines="2">\nship\npass\n</pasted_content>';
    const { got, calls } = await wordsOf(message, answered({ commit: 1 }));
    expect(calls, 'one read, about commit, the block absent').toEqual([['commit this\n', ['commit']]]);
    expect(got.counts, 'the commit alone').toEqual(counts({ commit: 1 }));
  });
});
