// Tests for hooks/mods/owner-reader.js, the reader of the owner's words: readerAnswer(text, words, repoNames), the counts,
// noes and repos of a reply that is exactly one object (null for anything else); readerRequest(prompt, words,
// repoNames), the request; and
// ownerReader(complete, log), the seam that asks once more on no answer. The call through the hooks module:
// test/mods/user-prompt-submit.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, said } = require('../lib/mods-inputs');

const ASKED = ['ship', 'commit'];
const answer = (text) => mods('owner-reader').readerAnswer(text, ASKED);
const OBJECT = '{"ship":1,"commit":0,"no":[]}';

/** A request's text as the model is sent it: a string, or its blocks' texts joined. */
const textOf = (part) => (typeof part === 'string' ? part : part.map((b) => b.text).join(''));

/** What `$.model.complete` resolves: a reply's text, or a call with no answer for `reason`. */
const replied = (text) => ({ isAnswered: true, text });
const unanswered = (reason) => ({ isAnswered: false, reason });

/** ownerReader over a fake complete answering `replies` in turn, keeping each request and each log line. */
const readerOver = (...replies) => {
  const requests = [];
  const logs = [];
  const complete = async (request) => {
    requests.push(request);
    return replies[requests.length - 1];
  };
  return { read: mods('owner-reader').ownerReader(complete, (line) => logs.push(line)), requests, logs };
};

/** ownerReader whose fake clock reads `times` in turn, over a complete that never answers. */
const clockedReader = (times) => {
  const requests = [];
  const logs = [];
  const complete = async (request) => {
    requests.push(request);
    return unanswered(`try ${requests.length}`);
  };
  const now = () => times.shift();
  return { read: mods('owner-reader').ownerReader(complete, (line) => logs.push(line), now), requests, logs };
};

describe('owner-reader: readerAnswer', () => {
  test('case 41: the one object, bare or fenced, gives its counts held to 9, a left-out count 0, its no list held to the asked words, and a no over its own count', () => {
    const table = [
      [OBJECT, said({ ship: 1 })],
      [`\`\`\`json\n${OBJECT}\n\`\`\``, said({ ship: 1 })],
      ['{"ship":1}', said({ ship: 1 })],
      ['{"no":["ship"]}', said({}, ['ship'])],
      ['{"ship":12,"commit":0,"no":[]}', said({ ship: 9 })],
      ['{"ship":0,"commit":0,"no":["commit","pass"]}', said({}, ['commit'])],
      ['{"ship":1,"commit":0,"push":3,"no":[]}', said({ ship: 1 })],
      ['{"ship":1,"no":["ship"]}', said({}, ['ship'])],
    ];
    for (const [text, wanted] of table) assert.deepStrictEqual(answer(text), wanted, `the reply ${JSON.stringify(text)}`);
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

  test('case 36: asked about workkit and omega, the repos list keeps the names asked about, a left-out list none, and a repos that is no list is no answer', () => {
    const repos = (text) => mods('owner-reader').readerAnswer(text, [], ['workkit', 'omega']);
    assert.deepStrictEqual(repos('{"repos":["workkit"],"no":[]}').repos, ['workkit'], 'the name asked about');
    assert.deepStrictEqual(repos('{"repos":["nope"]}').repos, [], 'a name not asked about dropped');
    assert.deepStrictEqual(repos('{"no":[]}').repos, [], 'repos left out: none');
    assert.strictEqual(repos('{"repos":"workkit"}'), null, 'a repos that is no list');
  });
});

describe('owner-reader: readerRequest', () => {
  test('case 43: the request\'s prompt is the owner\'s message whole and unchanged, and it carries a time limit', () => {
    const message = 'Don\u{2019}t SHIP yet\n  581 pass, 582 yes ship  \n';
    const request = mods('owner-reader').readerRequest(message, ['ship']);
    assert.strictEqual(textOf(request.prompt), message, 'the prompt');
    assert.strictEqual(Number.isInteger(request.timeoutMs) && request.timeoutMs > 0, true, `a time limit, got ${JSON.stringify(request.timeoutMs)}`);
  });

  test('case 62: the system text\'s fixed rules hold a meaning line for each of the eight words and the 22 commit example; the words and the repo names asked about follow them', () => {
    const systemOf = (words, names) => textOf(mods('owner-reader').readerRequest('22 commit', words, names).system);
    const one = systemOf(['commit']);
    const two = systemOf(['pass', 'compact']);
    let shared = 0;
    while (shared < one.length && one[shared] === two[shared]) shared += 1;
    const rules = one.slice(0, shared);
    const lines = rules.split('\n');
    for (const opening of ['- file:', '- ship:', '- commit:', '- push:', '- triage:', '- pass:', '- compact:', '- issue:']) {
      assert.strictEqual(lines.filter((l) => l.startsWith(opening)).length, 1, `one meaning line opens with ${opening}`);
    }
    assert.strictEqual(rules.includes('22 commit'), true, 'the rules carry the 22 commit example');
    assert.ok(one.slice(shared).includes('commit'), 'after the rules, the word asked about');
    for (const word of ['pass', 'compact']) assert.ok(two.slice(shared).includes(word), `after the rules, ${word}`);
    const named = systemOf(['commit'], ['omega']);
    assert.strictEqual(named.slice(0, shared), rules, 'the same rules with a repo name asked about');
    assert.ok(named.slice(shared).includes('omega'), 'after the rules, the repo name asked about');
  });

  test('the rules grant a repo only for a new issue or pull request there: an order to comment on its issue grants none, an order to file or open a pull request there grants it', () => {
    const lines = mods('owner-reader').READER_RULES.split('\n');
    assert.ok(lines.includes('"post that ruling on the omega issue" -> {"repos":[],"no":[]}'), 'a comment order grants no repo');
    assert.ok(lines.includes('"close the omega issue as done" -> {"repos":[],"no":[]}'), 'a close order grants no repo');
    assert.ok(lines.includes('"file in workkit, not omega" -> {"file":1,"repos":["workkit"],"no":[]}'), 'a file order grants the repo');
    assert.ok(lines.includes('"open a pull request on omega" -> {"repos":["omega"],"no":[]}'), 'a pull request order grants the repo');
  });

  test('a pending ask is listed after the rules with its repo and what the agent wants to do there', () => {
    const system = textOf(mods('owner-reader').readerRequest('sure', [], [], [{ slug: 'me/there', what: 'comment the ruling on #5' }]).system);
    const after = system.slice(mods('owner-reader').READER_RULES.length);
    assert.ok(after.includes('me/there: comment the ruling on #5'), `the ask after the rules, got: ${after}`);
  });
});

describe('owner-reader: the answer to the agent\'s ask', () => {
  const ASKS = [{ slug: 'me/there', what: 'comment' }];
  const approval = (text, asks = ASKS) => mods('owner-reader').readerAnswer(text, [], [], asks);

  test('approved true with an ask pending is the approval; false or left out is none; with no ask pending a true approves nothing', () => {
    assert.strictEqual(approval('{"approved":true,"no":[]}').approved, true, 'a yes');
    assert.strictEqual(approval('{"approved":false,"no":[]}').approved, false, 'a no');
    assert.strictEqual(approval('{"no":[]}').approved, false, 'left out');
    assert.strictEqual(approval('{"approved":true,"no":[]}', []).approved, false, 'no ask pending');
  });

  test('approved as a list is the yes to those asked repos alone, in the asks\' spelling and order, any letter case; a list naming no ask is none', () => {
    const two = [{ slug: 'me/workkit', what: 'comment' }, { slug: 'me/omega', what: 'comment' }];
    assert.deepStrictEqual(approval('{"approved":["ME/Workkit"],"no":[]}', two).approved, ['me/workkit'], 'one of two');
    assert.deepStrictEqual(approval('{"approved":["me/omega","me/workkit"],"no":[]}', two).approved, ['me/workkit', 'me/omega'], 'both');
    assert.strictEqual(approval('{"approved":["me/other"],"no":[]}', two).approved, false, 'a repo nobody asked about');
    assert.strictEqual(approval('{"approved":[],"no":[]}', two).approved, false, 'an empty list');
  });

  test('an approved that is neither a boolean nor a list of strings is no answer', () => {
    for (const text of ['{"approved":"yes"}', '{"approved":1}', '{"approved":null}', '{"approved":[1]}']) assert.strictEqual(approval(text), null, text);
  });

  test('ownerReader hands the asks to the request and the answer', async () => {
    const r = readerOver(replied('{"approved":true,"no":[]}'));
    const got = await r.read('ok do it', [], [], ASKS);
    assert.strictEqual(got.approved, true, 'the approval read back');
    assert.ok(textOf(r.requests[0].system).includes('me/there: comment'), 'the ask in the request');
  });
});

describe('owner-reader: ownerReader asks once more', () => {
  test('a first try with an answer is the answer, with one call and no log line', async () => {
    const r = readerOver(replied('{"commit":1,"no":[]}'));
    assert.deepStrictEqual(await r.read('22 commit', ['commit']), said({ commit: 1 }), 'the answer');
    assert.deepStrictEqual([r.requests.length, r.logs.length], [1, 0], 'one call, no log line');
  });

  test('no answer on the first try and an answer on the second: the second try\'s answer, two calls, no log line', async () => {
    for (const first of [unanswered('api-error'), unanswered('aborted'), replied('yes, commit it')]) {
      const r = readerOver(first, replied('{"commit":1,"no":[]}'));
      assert.deepStrictEqual(await r.read('22 commit', ['commit']), said({ commit: 1 }), `the answer after ${JSON.stringify(first)}`);
      assert.strictEqual(r.requests.length, 2, 'asked twice');
      assert.deepStrictEqual(r.logs, [], 'no log line');
    }
  });

  test('no answer twice: { why } with the second try\'s reason, two calls, and one log line only then', async () => {
    const r = readerOver(unanswered('api-error'), unanswered('aborted'));
    const got = await r.read('22 commit', ['commit']);
    assert.deepStrictEqual(Object.keys(got), ['why'], 'no counts, only why');
    assert.ok(got.why.includes('aborted'), 'the second try\'s reason');
    assert.deepStrictEqual([r.requests.length, r.logs.length], [2, 1], 'asked twice, one log line');
  });

  test('one 8-second limit covers both tries: a first try that fails at once leaves the second nearly all of it', async () => {
    const r = clockedReader([1000, 1005]);
    const got = await r.read('22 commit', ['commit']);
    assert.deepStrictEqual(r.requests.map((q) => q.timeoutMs), [8000, 7995], 'each try\'s limit');
    assert.deepStrictEqual([got.why, r.logs.length], ['try 2', 1], 'the second try\'s reason, one log line');
  });

  test('a first try that used the limit up, or left under one second, is the only call, and the reason is its own', async () => {
    for (const end of [9000, 8200]) {
      const r = clockedReader([1000, end]);
      const got = await r.read('22 commit', ['commit']);
      assert.strictEqual(r.requests.length, 1, `one call, the first try ending at ${end}`);
      assert.deepStrictEqual([got.why, r.logs.length], ['try 1', 1], 'the first try\'s reason, one log line');
    }
  });

  test('a call that rejects is no answer: asked again, and { why } after a second', async () => {
    const r = readerOver();
    const complete = async (request) => {
      r.requests.push(request);
      throw new Error('socket hang up');
    };
    const got = await mods('owner-reader').ownerReader(complete, (line) => r.logs.push(line))('ship the code', ['ship']);
    assert.ok(got.why.includes('socket hang up'), 'the rejection\'s reason');
    assert.deepStrictEqual([r.requests.length, r.logs.length], [2, 1], 'asked twice, one log line');
  });
});
