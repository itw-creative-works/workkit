// Tests for hooks/mods/stops.js, the wait of the owner's prompt (duringPrompt): for a stop still running (duringStop), and
// for his prompt before it. A pause is a stand-in's, so no case waits. The prompt and the stop through the hooks module, a
// message sent while the stop reads: test/mods/owner-asks.test.ts.

const assert = require('node:assert/strict');
const { setImmediate: turn } = require('node:timers/promises');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const GOING = new AbortController().signal;

/** One prompt that only waits, `clock` its own. */
const waited = (clock) => mods('stops').duringPrompt((take) => take(clock));

/**
 * How many pauses the wait takes while a stop runs. `atPause(n, stop)` is called in the n-th one, `stop.ends()` ending the
 * stop and `stop.fails()` making it throw; one still running after the wait is ended.
 */
const pausesOf = async (atPause = () => {}, signal = GOING) => {
  const stop = {};
  const ran = mods('stops').duringStop(() => new Promise((done, fail) => { Object.assign(stop, { ends: done, fails: () => fail(new Error('the stop failed')) }); })).catch(() => {});
  let pauses = 0;
  await waited({
    signal,
    sleep: async () => {
      pauses += 1;
      atPause(pauses, stop);
      await turn();
    },
  });
  stop.ends();
  await ran;
  return pauses;
};

describe('stops: the prompt waits for the stop still running', () => {
  for (const how of ['ends', 'fails']) {
    test(`a stop that ${how} in the third pause ends the wait there`, async () => {
      assert.strictEqual(await pausesOf((n, stop) => { if (n === 3) stop[how](); }), 3);
    });
  }

  test('his interrupt ends the wait, the stop still running', async () => {
    const stopping = new AbortController();
    assert.strictEqual(await pausesOf((n) => { if (n === 2) stopping.abort(); }, stopping.signal), 2);
  });

  test('a stop that never ends holds the prompt no longer than one can take: two minutes of reading and two runs of a minute', async () => {
    assert.strictEqual(await pausesOf(), 240);
  });

  test('with no stop running there is no pause', async () => {
    await waited({ signal: GOING, sleep: () => assert.fail('a pause') });
  });
});

describe('stops: his prompts are read one after the other, in the order he sent them', () => {
  /** One prompt whose part, once its turn is there, runs until `ends` or `fails`; `began` whether it runs. */
  const sent = (signal = GOING) => {
    const prompt = { began: false };
    prompt.over = mods('stops').duringPrompt(async (take) => {
      await take({ signal, sleep: () => turn() });
      prompt.began = true;
      await new Promise((done, fail) => { Object.assign(prompt, { ends: done, fails: () => fail(new Error('the part failed')) }); });
    }).catch(() => {});
    return prompt;
  };
  /** Enough turns of the loop for any prompt that may begin to begin. */
  const settle = async () => { for (let i = 0; i < 20; i += 1) await turn(); };

  for (const how of ['ends', 'fails']) {
    test(`case 19: the second waits for the whole of the first, which ${how}; one sent after both waits for none`, async () => {
      const [first, second] = [sent(), sent()];
      await settle();
      assert.deepStrictEqual([first.began, second.began], [true, false], 'the first alone runs');
      first[how]();
      await first.over;
      await settle();
      assert.strictEqual(second.began, true, 'then the second');
      second.ends();
      await second.over;
      await waited({ signal: GOING, sleep: () => assert.fail('a pause') });
    });
  }

  test('his interrupt ends the wait of the second, the first still going, and the third then waits for the first alone', async () => {
    const stopping = new AbortController();
    const [first, second, third] = [sent(), sent(stopping.signal), sent()];
    await settle();
    stopping.abort();
    await settle();
    assert.deepStrictEqual([second.began, third.began], [true, false], 'the second let go');
    second.ends();
    first.ends();
    await settle();
    assert.strictEqual(third.began, true, 'the third');
    third.ends();
    await third.over;
  });
});
