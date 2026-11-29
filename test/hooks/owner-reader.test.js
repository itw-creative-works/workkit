// Tests for hooks/mods/owner-reader.js, the reader of the owner's order words: readerAnswer(text, words), the orders
// and noes of a reply that is exactly one object (a code fence around it allowed; null for anything else), and
// readerRequest(prompt, words), the `$.model.complete` request. The call through the hooks module:
// test/mods/user-prompt-submit.test.ts.

const { describe, test, expect } = require('../lib/harness');
const { mods, said } = require('../lib/mods-inputs');

const ASKED = ['ship', 'commit'];
const answer = (text) => mods('owner-reader').readerAnswer(text, ASKED);
const OBJECT = '{"ship":1,"commit":0,"no":[]}';

/** A request's text as the model is sent it: a string, or its blocks' texts joined. */
const textOf = (part) => (typeof part === 'string' ? part : part.map((b) => b.text).join(''));

describe('owner-reader: readerAnswer', () => {
  test('case 41: the one object, bare or fenced, gives its counts held to 9, a left-out count 0, its no list held to the order words, and a no over its own count', () => {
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
});

describe('owner-reader: readerRequest', () => {
  test('case 43: the request\'s prompt is the owner\'s message whole and unchanged, and it carries a time limit', () => {
    const message = 'Don\u{2019}t SHIP yet\n  581 pass, 582 yes ship  \n';
    const request = mods('owner-reader').readerRequest(message, ['ship']);
    expect(textOf(request.prompt), 'the prompt').toBe(message);
    expect(Number.isInteger(request.timeoutMs) && request.timeoutMs > 0, `a time limit, got ${JSON.stringify(request.timeoutMs)}`).toBe(true);
  });
});
