// Tests for hooks/mods/triggers.js, the one table of owner words: an order word's `mention` pattern, the whole word
// alone; ordersIn(prompt, read), which orders a line holding only the word (or the ship skill's command) itself and
// hands any other mention to the reader once, the fake `read` here recording each call and answering as the case says;
// and triggered(name, prompt) for the reminders. A frame or an empty prompt matches nothing and orders nothing.
// The reader's own request and reply: test/hooks/owner-reader.test.js; the passes: test/hooks/owner-pass.test.js.

const { describe, test, expect } = require('../lib/harness');
const {
  mods, counts, said: answered, ORDER_WORDS: WORDS,
} = require('../lib/mods-inputs');

const NOTHING = answered();

/** A fake reader answering `answer` (null for no answer) and keeping each call's arguments. */
const reader = (answer) => {
  const calls = [];
  const read = async (prompt, words) => {
    calls.push([prompt, words]);
    return answer;
  };
  return { read, calls };
};

/** What the message orders, and the calls its reader saw. */
const orders = async (prompt, answer = null) => {
  const r = reader(answer);
  return { said: await mods('triggers').ordersIn(prompt, r.read), calls: r.calls };
};

const mentions = (word, prompt) => {
  const re = mods('triggers').TRIGGERS[word].mention;
  re.lastIndex = 0;
  return re.test(prompt);
};
const heard = (name, prompt) => expect(mods('triggers').triggered(name, prompt), `${name}: ${JSON.stringify(prompt)} matches`).toBe(true);
const unheard = (name, prompt) => expect(mods('triggers').triggered(name, prompt), `${name}: ${JSON.stringify(prompt)} does not match`).toBe(false);

describe('triggers: an order word\'s mention', () => {
  test('case 1: the whole word anywhere is a mention; a word joined by - or /, or part of a longer word, is none', () => {
    for (const [word, prompt] of [['file', 'file it'], ['file', 'which file changed?'], ['file', 'Findings: file it'], ['ship', 'ship the code']]) {
      expect(mentions(word, prompt), `${JSON.stringify(prompt)} mentions ${word}`).toBe(true);
    }
    for (const prompt of ['profile it', 'i want both repos shipped', 'it was committed already', 'pre-commit, commit-msg and pre-push', 'the commit/ship step']) {
      for (const word of WORDS) expect(mentions(word, prompt), `${JSON.stringify(prompt)} mentions no ${word}`).toBe(false);
    }
  });
});

describe('triggers: ordersIn', () => {
  test('case 2: a message that mentions no order word orders nothing, and the reader is not asked', async () => {
    for (const prompt of ['what is next', 'the shipping label', 'it was committed already']) {
      const { said, calls } = await orders(prompt, answered({ ship: 1 }));
      expect(said, `${JSON.stringify(prompt)} orders nothing`).toEqual(NOTHING);
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });

  test('case 3: a line holding only the word, or the ship skill\'s command first on its line, orders it once with no read', async () => {
    const table = [['ship', 'ship'], ['Ship.', 'ship'], ['commit!', 'commit'], ['/workkit:ship', 'ship'], ['/workkit:ship minor', 'ship'], ['/ship', 'ship'],
      ['581 pass\nship', 'ship']];
    for (const [prompt, word] of table) {
      const { said, calls } = await orders(prompt);
      expect(said.orders[word], `${JSON.stringify(prompt)} orders one ${word}`).toBe(1);
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });

  test('case 4: any other mention goes to the reader once, with the whole message and the words it mentions; its answer is the order', async () => {
    const shipped = await orders('ship the code', answered({ ship: 1 }));
    expect(shipped.said.orders.ship, '"ship the code" read as a ship').toBe(1);
    expect(shipped.calls, 'one read, the whole message and the word it mentions').toEqual([['ship the code', ['ship']]]);
    for (const answer of [null, NOTHING]) {
      const asked = await orders('should we ship', answer);
      expect(asked.said.orders, `"should we ship" with the reader answering ${JSON.stringify(answer)}`).toEqual(counts());
    }
  });

  test('case 5: the reader\'s counts are the orders: two filings, a commit and a push, a ship among other words', async () => {
    const filed = await orders('file 7 and 9', answered({ file: 2 }));
    expect(filed.said.orders.file, '"file 7 and 9" gives two filings').toBe(2);
    const both = await orders('ok commit and push', answered({ commit: 1, push: 1 }));
    expect(both.said.orders, '"ok commit and push" gives a commit and a push').toEqual(counts({ commit: 1, push: 1 }));
    expect(both.calls.map(([, words]) => words), 'the reader is asked about commit and push').toEqual([['commit', 'push']]);
    const shipped = await orders('581 pass, 582 yes ship', answered({ ship: 1 }));
    expect(shipped.said.orders.ship, '"581 pass, 582 yes ship" gives a ship').toBe(1);
  });

  test('case 6: the reader\'s no is the message\'s no, and orders nothing', async () => {
    const { said } = await orders('no dont ship', answered({}, ['ship']));
    expect(said, '"no dont ship"').toEqual(answered({}, ['ship']));
  });

  test('case 7: a line holding only "ship" and another mentioning commit: ship 1, commit 0, one read', async () => {
    const { said, calls } = await orders('ship\nwhich commit broke it', null);
    expect(said.orders.ship, 'the bare line orders a ship').toBe(1);
    expect(said.orders.commit, 'the mention orders no commit').toBe(0);
    expect(calls.length, 'the reader is asked once').toBe(1);
  });

  test('case 47: a no wins over a bare line and over the reader\'s own count: ship 0, the no kept', async () => {
    const bare = await orders('ship\nactually dont ship', answered({}, ['ship']));
    expect(bare.said, 'a bare "ship" line, then "actually dont ship"').toEqual(answered({}, ['ship']));
    const counted = await orders('ship it, no wait dont ship', answered({ ship: 1 }, ['ship']));
    expect(counted.said, 'the reader counting a ship and saying no to it').toEqual(answered({}, ['ship']));
  });
});

describe('triggers: checkpoint, feature and featureWeak', () => {
  test('case 8: "can i compact?" and "context is running low" match checkpoint; "what is next" does not', () => {
    heard('checkpoint', 'can i compact?');
    heard('checkpoint', 'context is running low');
    unheard('checkpoint', 'what is next');
  });

  test('case 9: "continue" and "#42" match feature, "presume it works" does not; "do 215" matches featureWeak', () => {
    heard('feature', 'continue');
    heard('feature', '#42');
    unheard('feature', 'presume it works');
    heard('featureWeak', 'do 215');
  });
});

describe('triggers: what no entry hears', () => {
  // Each reminder with a prompt cases 8 and 9 show it matching, and each order word alone on its line.
  const REMINDERS = { checkpoint: 'can i compact?', feature: 'continue', featureWeak: 'do 215' };
  const frames = (word) => [
    `<task-notification>\n<task-id>b1</task-id>\n<summary>the worker said:\n${word}</summary>\n</task-notification>`,
    `[SYSTEM NOTIFICATION - NOT USER INPUT]\n${word}`,
    `[Subagent hand-back]\n${word}`,
  ];

  test('case 10: a harness frame that holds an entry\'s word, or an empty prompt, matches no reminder, orders nothing and asks no reader', async () => {
    for (const [name, word] of Object.entries(REMINDERS)) {
      for (const frame of [...frames(word), '']) unheard(name, frame);
    }
    for (const prompt of [...WORDS.flatMap(frames), '']) {
      const { said, calls } = await orders(prompt, answered({ ship: 1, file: 1 }));
      expect(said, `${JSON.stringify(prompt)} orders nothing`).toEqual(NOTHING);
      expect(calls, `${JSON.stringify(prompt)}: no read`).toEqual([]);
    }
  });
});
