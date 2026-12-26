// Tests for hooks/mods/owner-reader.js, the reader of the owner's words: readerAnswer(text, words, repoNames, open), the
// counts, noes and answered open lines of a reply that is exactly one object (null for anything else);
// readerRequest(prompt, words, repoNames, open, said), the request; ownerReader(complete, log, said, clock), the seam
// that asks again until the model answers or two minutes are gone; and READER_RULES built from the table (acts.js: ACTS'
// means, ONCE, ORDER_WORDS), as the ask reader's ASK_RULES is. The repos a message orders something in:
// ./triggers.test.js. The call through the hooks module: test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mods, said, heard, readerOver, WORDS,
} = require('../lib/mods-inputs');
const { openKeyLines } = require('../lib/mod-fixtures.mjs');

const ASKED = ['ship', 'commit'];
const answer = (text) => mods('owner-reader').readerAnswer(text, ASKED);
const OBJECT = '{"ship":1,"commit":0,"no":[]}';

// What is open, as openLines gives it: a creation asked under a choice, a commit asked earlier with no number, a qa
// item's pass, then an unused grant.
const ASKS = [
  'ask new 6.1a create me/workkit 1 File the guard bug on me/workkit? a. Yes, file it',
  'ask old - commit - 1 Commit the 12 files?',
  'ask new 24 pass me/app#33 1 [app#33](url) [qa]: the header overlaps on mobile',
];
const OPEN = [...ASKS, 'me/web'].flatMap((line) => mods('owner-pass').openLines(line));

/** A request's text as the model is sent it: a string, or its blocks' texts joined. */
const textOf = (part) => (typeof part === 'string' ? part : part.map((b) => b.text).join(''));

/** What `$.model.complete` resolves: a reply's text, or a call with no answer for `reason`. */
const replied = (text) => ({ isAnswered: true, text });
const unanswered = (reason) => ({ isAnswered: false, reason });

/** ownerReader with nothing the agent said, for readerOver. */
const owner = (complete, log, clock) => mods('owner-reader').ownerReader(complete, log, '', clock);

describe('owner-reader: readerAnswer', () => {
  test('case 41: the one object, bare or fenced, gives its counts held to 9, a left-out count 0, its no list held to the asked words, and a no beside its count, since they may be about two items', () => {
    const table = [
      [OBJECT, said({ ship: 1 })],
      [`\`\`\`json\n${OBJECT}\n\`\`\``, said({ ship: 1 })],
      ['{"ship":1}', said({ ship: 1 })],
      ['{"no":["ship"]}', said({}, ['ship'])],
      ['{"ship":12,"commit":0,"no":[]}', said({ ship: 9 })],
      ['{"ship":0,"commit":0,"no":["commit","pass"]}', said({}, ['commit'])],
      ['{"ship":1,"commit":0,"push":3,"no":[]}', said({ ship: 1 })],
      ['{"ship":1,"no":["ship"]}', said({ ship: 1 }, ['ship'])],
    ];
    for (const [text, wanted] of table) assert.deepStrictEqual(answer(text), wanted, `the reply ${JSON.stringify(text)}`);
  });

  test('the deploy, asked about, is answered go, stay or null: an order, a no and nothing; its key missing or any other value is no answer, and one not asked about is not read', () => {
    const answerOf = (reply, words = ['ship', 'deploy']) => mods('owner-reader').readerAnswer(JSON.stringify(reply), words);
    const table = [
      [{ ship: 1, deploy: 'go' }, said({ ship: 1, deploy: 1 })],
      [{ ship: 1, deploy: 'stay' }, said({ ship: 1 }, ['deploy'])],
      [{ ship: 1, deploy: null }, said({ ship: 1 })],
      [{ ship: 1, deploy: 'null' }, said({ ship: 1 })],
      [{ ship: 1, deploy: null, no: ['deploy'] }, said({ ship: 1 }, ['deploy'])],
      [{ ship: 1 }, null],
      [{ ship: 1, deploy: 1 }, null],
      [{ ship: 1, deploy: 'later' }, null],
    ];
    for (const [reply, wanted] of table) assert.deepStrictEqual(answerOf(reply), wanted, JSON.stringify(reply));
    for (const deploy of ['go', 'stay']) assert.deepStrictEqual(answerOf({ ship: 1, deploy }, ['ship']), said({ ship: 1 }), `${deploy}, not asked`);
  });

  test('case 42: no object, an empty text, words before or after the object, two objects, an object for a count, or a count that is no whole number from 0 up, gives null', () => {
    const texts = [
      'yes, they want to ship',
      '',
      `Here is what the message orders: ${OBJECT}`,
      `${OBJECT}\nThat is the answer.`,
      `${OBJECT}\n${OBJECT}`,
      '{"ship":{"count":1},"commit":0,"no":[]}',
      '{"ship":1.5,"commit":0,"no":[]}',
      '{"ship":-1,"commit":0,"no":[]}',
      '{"ship":"1","commit":0,"no":[]}',
      '{"ship":null}',
      '{"ship":1,"no":null}',
    ];
    for (const text of texts) assert.strictEqual(answer(text), null, `the reply ${JSON.stringify(text)}`);
  });

  test('case 63: the words pass and compact: {"pass":2,"compact":0,"no":[]} gives pass 2 and compact 0', () => {
    const got = mods('owner-reader').readerAnswer('{"pass":2,"compact":0,"no":[]}', ['pass', 'compact']);
    assert.deepStrictEqual(got, said({ pass: 2 }), 'the reminder words\' counts');
  });
});

describe('owner-reader: readerRequest', () => {
  test('case 43: the request\'s prompt holds the owner\'s message whole and unchanged, between two lines that frame it as data, and it carries a time limit', () => {
    const message = 'Don\u{2019}t SHIP yet\n  581 pass, 582 yes ship  \n';
    const request = mods('owner-reader').readerRequest(message, ['ship']);
    assert.strictEqual(textOf(request.prompt).split('\n---\n')[1], message, 'the prompt');
    assert.strictEqual(Number.isInteger(request.timeoutMs) && request.timeoutMs > 0, true, `a time limit, got ${JSON.stringify(request.timeoutMs)}`);
  });

  test('the prompt names every key the reply needs and no other: the words asked about and "no", "repos" where the message may order something in a repo, "asks" with something open', async () => {
    /** The keys the request for one message names, `open` the lines open at it, as wordsIn asks for one. */
    const keysOf = async (message, open = []) => {
      const { read, requests } = readerOver(owner, () => replied('{"deploy":null,"asks":{},"no":[]}'));
      await heard(message, read, { open });
      const after = textOf(requests[0].prompt).split('\n---\n')[2];
      return [...new Set(after.match(/"(?:file|ship|commit|push|deploy|triage|pass|compact|issue|no|repos|asks)"/g).map((key) => key.slice(1, -1)))].sort();
    };
    assert.deepStrictEqual(await keysOf('go on, and did the deploy work?'), ['deploy', 'issue', 'no']);
    assert.deepStrictEqual(await keysOf('file the parser bug in omega', OPEN), ['asks', 'file', 'no', 'repos']);
  });

  test('with something open, the prompt ends on each open line\'s key and where the owner saw it, a grant as already given, so each is judged for itself', () => {
    const { prompt } = mods('owner-reader').readerRequest('yes', [], [], OPEN);
    assert.deepStrictEqual(textOf(prompt).split('\n---\n')[2].match(/k\d \([^)]+\)/g), [
      `k1 (${OPEN[0].act}, question 6.1, choice a)`, `k2 (${OPEN[1].act}, no number, asked earlier)`, `k3 (${OPEN[2].act}, item 24)`, `k4 (${OPEN[3].act}, already given)`,
    ]);
  });

  test('an ask of the newest reply is told as asked earlier where the agent\'s last words ask something else', () => {
    const toldAs = (said) => /k1 \([^)]+\)/.exec(textOf(mods('owner-reader').readerRequest('ok do it', [], [], [OPEN[0]], said).prompt))[0];
    assert.ok(!toldAs('').includes('asked earlier'), `the agent said nothing since, got: ${toldAs('')}`);
    assert.ok(toldAs('One test is red. Shall I fix that test now?').includes('asked earlier'), 'another question');
  });

  test('case 20: an item of the newest reply to check is never told as asked earlier for a question beside it', () => {
    const reply = '- **24. [app#33](url) [qa]: the header overlaps on mobile:** it holds.\n- **30.1 Should the header be blue?**';
    assert.match(textOf(mods('owner-reader').readerRequest('it works now, and 30.1 yes', [], [], [OPEN[2]], reply).prompt), /k1 \(pass, item 24\)/);
  });

  test('the prompt\'s last line keeps a deploy he leaves out beside a yes to ship among what he says of the deploy', () => {
    const lastOf = (line) => textOf(mods('owner-reader').readerRequest('1.1 yes but dont deploy', ['deploy'], [], mods('owner-pass').openLines(line)).prompt).split('\n---\n')[2];
    assert.ok(lastOf('ask new 1.1 ship - 1 Ship it?').includes('"stay"'), 'an ask to ship');
    assert.ok(!lastOf('ask new 1.1 commit - 1 Commit it?').includes('"stay"'), 'no ask to ship');
  });

  test('case 62: the system text\'s fixed rules hold one meaning line for each of the nine owner words (WORDS), deploy among them, and the 22 commit example; the words asked about follow them', () => {
    const systemOf = (words) => textOf(mods('owner-reader').readerRequest('22 commit', words).system);
    const one = systemOf(['commit']);
    const two = systemOf(['pass', 'compact']);
    let shared = 0;
    while (shared < one.length && one[shared] === two[shared]) shared += 1;
    const rules = one.slice(0, shared);
    const lines = rules.split('\n');
    for (const opening of WORDS.map((word) => `- ${word}:`)) {
      assert.strictEqual(lines.filter((l) => l.startsWith(opening)).length, 1, `one meaning line opens with ${opening}`);
    }
    assert.strictEqual(rules.includes('22 commit'), true, 'the rules carry the 22 commit example');
    assert.ok(one.slice(shared).includes('commit'), 'after the rules, the word asked about');
    for (const word of ['pass', 'compact']) assert.ok(two.slice(shared).includes(word), `after the rules, ${word}`);
  });

  test('the rules grant a repo only for a new issue or pull request there: an order to comment on its issue grants none, an order to file or open a pull request there grants it', () => {
    const lines = mods('owner-reader').READER_RULES.split('\n');
    assert.ok(lines.includes('"post that ruling on the omega issue" -> {"repos":[],"no":[]}'), 'a comment order grants no repo');
    assert.ok(lines.includes('"close the omega issue as done" -> {"repos":[],"no":[]}'), 'a close order grants no repo');
    assert.ok(lines.includes('"file in workkit, not omega" -> {"file":1,"repos":["workkit"],"no":[]}'), 'a file order grants the repo');
    assert.ok(lines.includes('"open a pull request on omega" -> {"repos":["omega"],"no":[]}'), 'a pull request order grants the repo');
  });

  /** The system text after the fixed rules, for a message with `open` lines and the agent's words `agent`. */
  const afterRules = (open, agent) => {
    const { readerRequest, READER_RULES } = mods('owner-reader');
    const system = textOf(readerRequest('sure', [], [], open, agent).system);
    assert.ok(system.startsWith(READER_RULES), 'the rules come first');
    return system.slice(READER_RULES.length);
  };

  test('each open line follows the rules under its key: an ask with what it permits, where he saw it, whether it was asked earlier and its words, a grant as one already given', () => {
    assert.deepStrictEqual(openKeyLines(afterRules(OPEN, '')), [
      'k1. The agent asked for permission to make a new issue or pull request in me/workkit [question 6.1, choice a]: File the guard bug on me/workkit? a. Yes, file it',
      'k2. The agent asked for permission to make a git commit [no number, asked earlier]: Commit the 12 files?',
      'k3. The agent asked for permission to record that me/app#33 passed the person\'s check [item 24]: [app#33](url) [qa]: the header overlaps on mobile',
      'k4. The person already gave permission to make a new issue or pull request in me/web, not used yet',
    ]);
  });

  test('the agent\'s words follow the list; with none, the line says the agent said nothing', () => {
    const spoken = afterRules(OPEN, 'The docs are done.\nMay I file it on me/workkit?');
    const words = spoken.indexOf('The docs are done.\nMay I file it on me/workkit?');
    assert.ok(words > spoken.indexOf('me/web'), `the words after the list's last line, got: ${spoken}`);
    const silent = afterRules(OPEN, '');
    assert.ok(silent.includes('The agent said nothing just before this message.'), `the line for no words, got: ${silent}`);
  });

  test('with nothing open, neither a list nor the agent\'s words are in the system text', () => {
    const after = afterRules([], 'May I file it on me/workkit?');
    assert.deepStrictEqual(openKeyLines(after), [], 'no keyed line');
    assert.doesNotMatch(after, /May I file it|The agent said nothing/, 'nothing of what the agent said');
  });
});

describe('owner-reader: the rules built from the tables', () => {
  /** The one line of `rules` that opens `- <word>: `, the space telling `ship` from `ship:no-deploy`. */
  const meaningLine = (rules, word) => {
    const lines = rules.split('\n').filter((line) => line.startsWith(`- ${word}: `));
    assert.strictEqual(lines.length, 1, `one meaning line for ${word}, got: ${JSON.stringify(lines)}`);
    return lines[0];
  };

  /** The owner words (WORDS) a line names, each as a whole word. */
  const named = (line) => WORDS.filter((word) => new RegExp(`\\b${word}\\b`).test(line));

  test('case 43: each order word\'s meaning line, in READER_RULES and in the ask reader\'s ASK_RULES, is ACTS\' means of it', () => {
    const { ACTS, ORDER_WORDS } = mods('acts');
    const rules = { READER_RULES: mods('owner-reader').READER_RULES, ASK_RULES: mods('ask-reader').ASK_RULES };
    for (const word of ORDER_WORDS) {
      for (const [name, text] of Object.entries(rules)) {
        assert.strictEqual(meaningLine(text, word), `- ${word}: ${ACTS[word].means()}`, `${name}: the ${word} line`);
      }
    }
  });

  test('READER_RULES\' 0-or-1 line names the words of ONCE, and its no line the order words, no reminder word in either, nor the deploy, whose answer has its own three lines', () => {
    const { ONCE, ORDER_WORDS } = mods('acts');
    const lines = mods('owner-reader').READER_RULES.split('\n');
    const once = lines.filter((line) => line.includes(' are 0 or 1'));
    const noes = lines.filter((line) => line.startsWith('"no" holds'));
    assert.deepStrictEqual([once.length, noes.length], [1, 1], `one line of each, got: ${JSON.stringify([...once, ...noes])}`);
    const counted = WORDS.filter((word) => word !== 'deploy');
    assert.deepStrictEqual(named(once[0]), counted.filter((word) => ONCE.includes(word)), `the 0-or-1 line: ${once[0]}`);
    assert.deepStrictEqual(named(noes[0]), counted.filter((word) => ORDER_WORDS.includes(word)), `the no line: ${noes[0]}`);
    assert.deepStrictEqual(['- "go":', '- "stay":', '- null:'].map((opening) => lines.filter((line) => line.startsWith(opening)).length), [1, 1, 1], 'a line for each answer');
  });

  test('ONCE is the order words whose act carries what one order of it covers (ACTS\' once), and the 0-or-1 line gives each it names that reason', () => {
    const { ACTS, ONCE, ORDER_WORDS } = mods('acts');
    assert.deepStrictEqual(ONCE, ORDER_WORDS.filter((word) => typeof ACTS[word].once === 'string'), 'ONCE');
    const line = mods('owner-reader').READER_RULES.split('\n').find((each) => each.includes(' are 0 or 1'));
    for (const word of ONCE.filter((each) => each !== 'deploy')) {
      const reason = new RegExp(`\\bone ${word} (?:covers )?${mods('text').escapeRegex(String(ACTS[word].once))}[,.]`);
      assert.match(line, reason, `${word}'s reason, ACTS' ${JSON.stringify(ACTS[word].once)}`);
    }
  });
});

describe('owner-reader: the answer to what is open', () => {
  const [WORKKIT, COMMIT, , GRANT] = OPEN.map(({ line }) => line);
  const answerTo = (text) => mods('owner-reader').readerAnswer(text, [], [], OPEN);
  /** The lines a reply approves and refuses. */
  const linesOf = (text) => {
    const { approved, refused } = answerTo(text);
    return { approved, refused };
  };

  test('a yes to the first ask approves its line, a no to the second refuses its, and null answers none', () => {
    assert.deepStrictEqual(linesOf('{"asks":{"k1":"yes","k2":"no","k3":null},"no":[]}'), { approved: [WORKKIT], refused: [COMMIT] });
  });

  test('with lines open, a reply with no verdicts is no answer, so it is asked again; with none open, whatever it says of them is not read', () => {
    assert.strictEqual(answerTo('{"no":[]}'), null);
    for (const asks of ['', '"asks":null,', '"asks":[],']) assert.deepStrictEqual(answer(`{${asks}"ship":1,"no":[]}`), said({ ship: 1 }), asks);
  });

  test('a key outside the list, and a yes to a grant, are dropped; a no to a grant takes it back', () => {
    assert.deepStrictEqual(linesOf('{"asks":{"k1":"yes","k4":"yes","k9":"no"},"no":[]}'), { approved: [WORKKIT], refused: [] }, 'dropped');
    assert.deepStrictEqual(linesOf('{"asks":{"k4":"no"},"no":[]}'), { approved: [], refused: [GRANT] }, 'the grant taken back');
  });

  test('case 19: a grant that still has its ask\'s number is told under it, and a no to it takes back one line for each it was worth', () => {
    const { readerRequest, readerAnswer } = mods('owner-reader');
    const given = [{
      line: 'commit', act: 'commit', target: '-', at: '7.1', when: '-', count: 2, words: 'Commit both repos?', isGrant: true,
    }];
    const { system, prompt } = readerRequest('7.1 no', [], [], given);
    assert.ok(openKeyLines(system).join('\n').includes('[question 7.1'), `the list, got: ${openKeyLines(system)}`);
    assert.match(prompt, /k1 \(commit, question 7\.1, already given\)/, 'the last line');
    assert.deepStrictEqual(readerAnswer('{"asks":{"k1":"no"},"no":[]}', [], [], given).refused, ['commit', 'commit']);
  });

  test('case 44: an asks that is no object of verdicts makes the reply no answer', () => {
    for (const value of ['true', 'false', '"k1"', 'null', '["k1"]', '{"k1":1}', '{"k1":true}', '{"k1":"maybe"}']) {
      assert.strictEqual(answerTo(`{"asks":${value},"no":[]}`), null, `asks as ${value}`);
    }
  });

  test('ownerReader hands the open lines and the agent\'s words to the request, and the open lines to the answer', async () => {
    const { read, requests } = readerOver(
      (complete, log, clock) => mods('owner-reader').ownerReader(complete, log, 'May I file it on me/workkit?', clock),
      [replied('{"asks":{"k1":"yes"},"no":[]}')],
    );
    const got = await read('6.1 yes, and why did it fail?', [], [], OPEN);
    assert.deepStrictEqual(got.approved, [WORKKIT], 'the approval read back');
    const system = textOf(requests[0].system);
    const after = system.slice(mods('owner-reader').READER_RULES.length);
    assert.ok(after.includes('File the guard bug'), `the ask in the request, got: ${after}`);
    assert.ok(after.includes('May I file it on me/workkit?'), `the agent's words in the request, got: ${after}`);
  });
});

describe('owner-reader: a finding of the reply he answers, and a repo named by ear', () => {
  const { openLines } = mods('owner-pass');
  const NAMES = [{ name: 'acme-web', dir: '/repos/acme-web' }];
  const UPLOAD = '- **81. The upload:** in acme-web, it keeps the old name.';
  // The finding as wordsIn hands it on.
  const TOLD = {
    line: 'told 81 acme-web', act: 'create', target: 'acme-web', at: '81', when: '-', count: 1, words: 'The upload: in acme-web, it keeps the old name.', isGrant: false, isTold: true,
  };

  /** What wordsIn resolves for his `message` to the reply `agent`, with `open` lines, and each request its model got, the model answering `reply`. */
  const readOver = async (agent, message, reply, open = []) => {
    const { read, requests } = readerOver((complete, log, clock) => mods('owner-reader').ownerReader(complete, log, agent, clock), () => replied(JSON.stringify(reply)));
    return { got: await heard(message, read, { names: NAMES, open, agent }), requests };
  };

  test('case 9: a finding\'s line is in the request under its key, with its item and words, and the rules on such lines come with it alone', () => {
    const { readerRequest, ITEM_RULES } = mods('owner-reader');
    const { system, prompt } = readerRequest('81 fix', [], [], [OPEN[0], TOLD]);
    assert.strictEqual(openKeyLines(textOf(system))[1], 'k2. An item that names acme-web [item 81]: The upload: in acme-web, it keeps the old name.');
    assert.match(textOf(prompt).split('\n---\n')[2], /k2 \(told, item 81\)/, 'the last line');
    assert.ok(textOf(system).includes(ITEM_RULES), 'the rules beside a finding');
    assert.ok(!textOf(readerRequest('81 fix', [], [], [OPEN[0]]).system).includes(ITEM_RULES), 'no finding, no rules on one');
  });

  test('case 10: with nothing open, a message asked about for its repos takes the agent\'s words along, and the rule on a name heard wrong; with no words of the agent\'s, no such rule', async () => {
    const { HEARD_RULE } = mods('owner-reader');
    const said = 'The upload in acme-web keeps the old name.';
    const systemOver = async (agent) => textOf((await readOver(agent, 'file an issue in Akme', { file: 1, repos: [], no: [] })).requests[0].system);
    const spoken = await systemOver(said);
    assert.deepStrictEqual([spoken.includes(said), spoken.includes(HEARD_RULE)], [true, true], 'the agent spoke');
    assert.ok(!(await systemOver('')).includes(HEARD_RULE), 'the agent said nothing');
  });

  test('case 11: "yes" and "all yes" answer the question alone, with no model, so the finding beside it opens nothing; "81 yes" goes to the model, which judges the finding', async () => {
    const reply = `${UPLOAD}\n- **90.1 Commit the 12 files?**`;
    const ask = 'ask new 90.1 commit - 1 Commit the 12 files?';
    const over = (message) => readOver(reply, message, { issue: 0, asks: { k1: null, k2: 'yes' }, no: [] }, openLines(ask));
    for (const message of ['yes', 'all yes']) {
      const { got, requests } = await over(message);
      assert.deepStrictEqual([requests.length, got.approved, got.repos], [0, [ask], []], message);
    }
    const { got, requests } = await over('81 yes');
    assert.deepStrictEqual([requests.length, got.approved, got.repos], [1, [], ['acme-web']], '81 yes');
  });

  test('case 30: "81 yes" and "81.1 yes" to a finding\'s own "File it?", which names no repo, open one issue in the repo the finding names, and one filing', async () => {
    const ask = 'ask new 81.1 file - 1 File it?';
    for (const message of ['81 yes', '81.1 yes']) {
      const { got } = await readOver(`${UPLOAD}\n  - **81.1 File it?**`, message, { issue: 0, asks: { k1: 'yes', k2: 'yes' }, no: [] }, openLines(ask));
      assert.deepStrictEqual([got.repos, got.counts, got.approved], [['acme-web'], said({ file: 1 }).counts, [ask]], message);
    }
  });
});

describe('owner-reader: ownerReader waits for an answer', () => {
  const MESSAGE = '6.1 yes, then commit both repos';
  const ANSWER = '{"commit":2,"asks":{"k1":"yes"},"no":[]}';
  const COUNTED = said({ commit: 2 }, [], [], [ASKS[0]]);

  test('a first try that answers just inside its 60 seconds is the answer, with one call and no log line', async () => {
    const r = readerOver(owner, [{ ...replied(ANSWER), takes: 59_000 }]);
    assert.deepStrictEqual(await r.read(MESSAGE, ['commit'], [], OPEN), COUNTED, 'the answer');
    assert.deepStrictEqual([r.requests.length, r.logs.length], [1, 0], 'one call, no log line');
  });

  const LATE = { ...replied('{"commit":1,"no":[]}'), takes: 61_000 };
  for (const [way, replies] of [
    ['a first try that ends in an API error', [unanswered('api-error'), replied(ANSWER)]],
    ['a first try with an empty reply', [unanswered('empty-reply'), replied(ANSWER)]],
    ['a first try with prose in place of the answer', [replied('Yes, he wants both commits.'), replied(ANSWER)]],
    ['a first try whose 60 seconds ran out', [LATE, replied(ANSWER)]],
    ['a first try whose call rejects', [new Error('socket hang up'), replied(ANSWER)]],
    ['40 seconds of tries that each fail at once', (at) => (at < 40_000 ? unanswered('api-error') : replied(ANSWER))],
  ]) {
    test(`case 5: ${way}, then an answer: the message counts in full, with no log line`, async () => {
      const r = readerOver(owner, replies);
      assert.deepStrictEqual(await r.read(MESSAGE, ['commit'], [], OPEN), COUNTED, 'the later try\'s answer');
      assert.deepStrictEqual(r.logs, [], 'no log line');
    });
  }

  test('his interrupt during a pause ends the read at once: no further try, and no answer, so nothing opens', async () => {
    const interrupt = new AbortController();
    const cut = { signal: interrupt.signal, sleep: async () => interrupt.abort() };
    const r = readerOver((complete, log, clock) => owner(complete, log, { ...clock, ...cut }), [unanswered('api-error'), replied(ANSWER)]);
    assert.deepStrictEqual(Object.keys(await r.read(MESSAGE, ['commit'], [], OPEN)), ['why'], 'no counts and no ask, only why');
    assert.strictEqual(r.requests.length, 1, 'no try after it');
  });

  test('a reply that leaves the deploy out, asked about, is asked once more', async () => {
    const r = readerOver(owner, [replied('{"issue":1,"no":[]}'), replied('{"deploy":null,"issue":1,"no":[]}')]);
    assert.deepStrictEqual(await r.read('go on', ['deploy', 'issue']), said({ issue: 1 }), 'the second try\'s answer');
    assert.deepStrictEqual([r.requests.length, r.logs.length], [2, 0], 'asked twice, no log line');
  });

  for (const [when, takes] of [['after 25 seconds', 25_000], ['at once', 0]]) {
    test(`case 6: tries that each fail ${when} go on until two minutes are gone, and no longer: a bounded number of them, { why } alone, and one log line`, async () => {
      const r = readerOver(owner, () => ({ ...unanswered('api-error'), takes }));
      assert.deepStrictEqual(Object.keys(await r.read('22 commit', ['commit'])), ['why'], 'no counts, only why');
      assert.ok(r.elapsed() > 100_000 && r.elapsed() <= 120_000, `the read's end, got ${r.elapsed()}`);
      assert.ok(r.requests.length <= 20, `the tries, got ${r.requests.length}`);
      assert.strictEqual(r.logs.length, 1, 'one log line');
    });
  }

  test('case 9: an answer that names 40 open lines is read whole: his yes to all of them counts for each', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `ask new ${i + 1}.1 file - 1 File gap ${i + 1}?`);
    const reply = JSON.stringify({ asks: Object.fromEntries(lines.map((_, i) => [`k${i + 1}`, 'yes'])), no: [] });
    const r = readerOver(owner, [replied(reply)]);
    const got = await r.read('all yes, and which one is worst?', [], [], lines.flatMap((line) => mods('owner-pass').openLines(line)));
    assert.deepStrictEqual(got.approved, lines);
  });
});
