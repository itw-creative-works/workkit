// Tests for safety:background-guard's logic in hooks/mods/background-guard.js: backgroundCallVerdict refuses a
// subagent's Bash call that asks to run in the background, backgroundStopVerdict sends a subagent back while a
// task recorded under it still runs, and backgroundLeftVerdict notes, at the main chat's stop, a task left behind
// that still runs, never sending the main chat back. `live` is the stop event's `background_tasks`; `owned` and `left` hold task ids. The wiring
// (the store, the events, the opt-in gate) is test/mods/guards-background-guard.test.ts, subagent-stop.test.ts and
// stop-background-guard.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');
const { BG_TASK: TASK, BG_MAIN: OTHER } = require('../lib/mod-fixtures.mjs');

const guard = () => mods('background-guard');

const call = (facts) => guard().backgroundCallVerdict(facts);
const atAgentStop = (facts) => guard().backgroundStopVerdict({ owned: [], live: [], active: false, ...facts });
const atMainStop = (facts) => guard().backgroundLeftVerdict({ left: [], live: [], active: false, ...facts });

describe('background-guard: a Bash call that asks to run in the background', () => {
  test('from a subagent: refused, saying to run it in the foreground with a timeout long enough to finish', async () => {
    const deny = (await call({ background: true, agent: 'agent-a' }))?.deny ?? null;
    assert.ok(typeof deny === 'string' && deny.startsWith('background-guard: BLOCKED this command:'), `refused, got: ${deny}`);
    assert.match(deny, /foreground/i, 'it says where to run it instead');
    assert.match(deny, /timeout/i, 'and to give it time to end');
  });

  test('from the main chat: not refused', async () => {
    assert.strictEqual(textOf(await call({ background: true, agent: null })), '', 'no deny');
  });

  test('a subagent\'s call that does not ask for the background: not refused', async () => {
    assert.strictEqual(textOf(await call({ background: false, agent: 'agent-a' })), '', 'no deny');
  });
});

describe('background-guard: a subagent stops', () => {
  test('a task recorded under it and still running: the stop is blocked with one reason naming the task\'s description, and the task is marked left behind at that stop', async () => {
    const verdict = await atAgentStop({ owned: [TASK.id], live: [OTHER, TASK] });
    const block = textOf(verdict);
    assert.ok(block.includes(TASK.description), 'the reason names the task');
    assert.ok(!block.includes(OTHER.description), 'and no task it does not own');
    assert.deepStrictEqual(verdict.left, [TASK.id], 'marked at this first stop, no second stop needed');
  });

  test('the same stop with stop_hook_active: it passes, and the task stays marked left behind', async () => {
    const verdict = await atAgentStop({ owned: [TASK.id], live: [TASK], active: true });
    assert.strictEqual(textOf(verdict), '', 'no block');
    assert.deepStrictEqual(verdict.left, [TASK.id], 'still marked');
  });

  test('its task no longer running, another agent\'s still running: it passes', async () => {
    assert.strictEqual(textOf(await atAgentStop({ owned: [TASK.id], live: [OTHER] })), '', 'no block');
  });
});

describe('background-guard: the main chat stops', () => {
  test('a task left behind and still running: one note naming its id and description, the task dropped; the main chat\'s own task unnamed', async () => {
    const verdict = await atMainStop({ left: [TASK.id], live: [TASK, OTHER] });
    assert.strictEqual(verdict.note, 'background-guard: a subagent stopped while a command it started still ran, and it still runs: bg-7 (npm test -- the long suite). Stop it (TaskStop), or say why it runs.', 'the note says the subagent stopped, never that it finished');
    assert.ok(verdict.drop.includes(TASK.id), 'named once: dropped from the record');
  });

  test('the same stop with stop_hook_active: no note, and a task gone from the list is still dropped', async () => {
    const verdict = await atMainStop({ left: [TASK.id, 'bg-8'], live: [TASK], active: true });
    assert.strictEqual(verdict.note, null, 'no note');
    assert.ok(verdict.drop.includes('bg-8'), 'the task gone from the list');
  });

  test('a task left behind that has since ended: no note, and it is dropped', async () => {
    const verdict = await atMainStop({ left: [TASK.id], live: [OTHER] });
    assert.strictEqual(verdict.note, null, 'no note');
    assert.ok(verdict.drop.includes(TASK.id), 'gone from the list');
  });
});
