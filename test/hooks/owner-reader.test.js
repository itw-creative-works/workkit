// Tests for hooks/mods/owner-reader.js, the reader of the owner's words: readerAnswer(text, words), the counts and
// noes of a reply that is exactly one object (null for anything else); readerRequest(prompt, words), the request; and
// ownerReader(complete, log), the seam that asks once more on no answer. The call through the hooks module:
// test/mods/user-prompt-submit.test.ts.

const { describe, test, expect } = require('../lib/harness');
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
    for (const [text, wanted] of table) expect(answer(text), `the reply ${JSON.stringify(text)}`).toEqual(wanted);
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
    for (const text of texts) expect(answer(text), `the reply ${JSON.stringify(text)}`).toBe(null);
  });

  test('case 63: the words pass and compact: {"pass":2,"compact":0,"no":[]} gives pass 2 and compact 0', () => {
    const got = mods('owner-reader').readerAnswer('{"pass":2,"compact":0,"no":[]}', ['pass', 'compact']);
    expect(got, 'the reminder words\' counts').toEqual(said({ pass: 2 }));
  });
});

describe('owner-reader: readerRequest', () => {
  test('case 43: the request\'s prompt is the owner\'s message whole and unchanged, and it carries a time limit', () => {
    const message = 'Don\u{2019}t SHIP yet\n  581 pass, 582 yes ship  \n';
    const request = mods('owner-reader').readerRequest(message, ['ship']);
    expect(textOf(request.prompt), 'the prompt').toBe(message);
    expect(Number.isInteger(request.timeoutMs) && request.timeoutMs > 0, `a time limit, got ${JSON.stringify(request.timeoutMs)}`).toBe(true);
  });

  test('case 62: the system text\'s fixed rules hold a meaning line for each of the eight words, the 22 commit example and the what\'s next one; the words asked about follow them', () => {
    const systemOf = (words) => textOf(mods('owner-reader').readerRequest('22 commit', words).system);
    const one = systemOf(['commit']);
    const two = systemOf(['pass', 'compact']);
    let shared = 0;
    while (shared < one.length && one[shared] === two[shared]) shared += 1;
    const rules = one.slice(0, shared);
    const lines = rules.split('\n');
    for (const opening of ['- file:', '- ship:', '- commit:', '- push:', '- pass:', '- compact:', '- issue:', '- next:']) {
      expect(lines.filter((l) => l.startsWith(opening)), `one meaning line opens with ${opening}`).toHaveLength(1);
    }
    expect(rules.includes('22 commit'), 'the rules carry the 22 commit example').toBe(true);
    expect(lines, 'the rules carry the what\'s next example, answering next').toContain('"what\'s next" -> {"next":1,"no":[]}');
    expect(one.slice(shared), 'after the rules, the word asked about').toContain('commit');
    for (const word of ['pass', 'compact']) expect(two.slice(shared), `after the rules, ${word}`).toContain(word);
  });
});

describe('owner-reader: ownerReader asks once more', () => {
  test('a first try with an answer is the answer, with one call and no log line', async () => {
    const r = readerOver(replied('{"commit":1,"no":[]}'));
    expect(await r.read('22 commit', ['commit']), 'the answer').toEqual(said({ commit: 1 }));
    expect([r.requests.length, r.logs.length], 'one call, no log line').toEqual([1, 0]);
  });

  test('no answer on the first try and an answer on the second: the second try\'s answer, two calls, no log line', async () => {
    for (const first of [unanswered('api-error'), unanswered('aborted'), replied('yes, commit it')]) {
      const r = readerOver(first, replied('{"commit":1,"no":[]}'));
      expect(await r.read('22 commit', ['commit']), `the answer after ${JSON.stringify(first)}`).toEqual(said({ commit: 1 }));
      expect(r.requests.length, 'asked twice').toBe(2);
      expect(r.logs, 'no log line').toEqual([]);
    }
  });

  test('no answer twice: { why } with the second try\'s reason, two calls, and one log line only then', async () => {
    const r = readerOver(unanswered('api-error'), unanswered('aborted'));
    const got = await r.read('22 commit', ['commit']);
    expect(Object.keys(got), 'no counts, only why').toEqual(['why']);
    expect(got.why, 'the second try\'s reason').toContain('aborted');
    expect([r.requests.length, r.logs.length], 'asked twice, one log line').toEqual([2, 1]);
  });

  test('one 8-second limit covers both tries: a first try that fails at once leaves the second nearly all of it', async () => {
    const r = clockedReader([1000, 1005]);
    const got = await r.read('22 commit', ['commit']);
    expect(r.requests.map((q) => q.timeoutMs), 'each try\'s limit').toEqual([8000, 7995]);
    expect([got.why, r.logs.length], 'the second try\'s reason, one log line').toEqual(['try 2', 1]);
  });

  test('a first try that used the limit up, or left under one second, is the only call, and the reason is its own', async () => {
    for (const end of [9000, 8200]) {
      const r = clockedReader([1000, end]);
      const got = await r.read('22 commit', ['commit']);
      expect(r.requests.length, `one call, the first try ending at ${end}`).toBe(1);
      expect([got.why, r.logs.length], 'the first try\'s reason, one log line').toEqual(['try 1', 1]);
    }
  });

  test('a call that rejects is no answer: asked again, and { why } after a second', async () => {
    const r = readerOver();
    const complete = async (request) => {
      r.requests.push(request);
      throw new Error('socket hang up');
    };
    const got = await mods('owner-reader').ownerReader(complete, (line) => r.logs.push(line))('ship the code', ['ship']);
    expect(got.why, 'the rejection\'s reason').toContain('socket hang up');
    expect([r.requests.length, r.logs.length], 'asked twice, one log line').toEqual([2, 1]);
  });
});
