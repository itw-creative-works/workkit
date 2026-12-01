// Tests for safety:background-guard's logic in hooks/mods/background-guard.js: backgroundCallVerdict refuses a
// subagent's Bash call that asks to run in the background, backgroundStopVerdict sends a subagent back while a
// task recorded under it still runs, and backgroundLeftVerdict names, at the main chat's stop, a task left behind
// that still runs. `live` is the stop event's `background_tasks`; `owned` and `left` hold task ids. The wiring
// (the store, the events, the opt-in gate) is test/mods/guards-background-guard.test.ts, subagent-stop.test.ts and
// stop-background-guard.test.ts.

const { describe, test, expect } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');
const { BG_TASK: TASK, BG_MAIN: OTHER } = require('../lib/mod-fixtures.mjs');

const guard = () => mods('background-guard');

const call = (facts) => guard().backgroundCallVerdict(facts);
const atAgentStop = (facts) => guard().backgroundStopVerdict({ owned: [], live: [], active: false, ...facts });
const atMainStop = (facts) => guard().backgroundLeftVerdict({ left: [], live: [], active: false, ...facts });

describe('background-guard: a Bash call that asks to run in the background', () => {
  test('from a subagent: refused, saying to run it in the foreground with a timeout long enough to finish', async () => {
    const deny = (await call({ background: true, agent: 'agent-a' }))?.deny ?? null;
    expect(typeof deny === 'string' && deny.startsWith('background-guard: BLOCKED this command:'), `refused, got: ${deny}`).toBeTruthy();
    expect(deny, 'it says where to run it instead').toMatch(/foreground/i);
    expect(deny, 'and to give it time to end').toMatch(/timeout/i);
  });

  test('from the main chat: not refused', async () => {
    expect(textOf(await call({ background: true, agent: null })), 'no deny').toBe('');
  });

  test('a subagent\'s call that does not ask for the background: not refused', async () => {
    expect(textOf(await call({ background: false, agent: 'agent-a' })), 'no deny').toBe('');
  });
});

describe('background-guard: a subagent stops', () => {
  test('a task recorded under it and still running: the stop is blocked with one reason naming the task\'s description, and the task is marked left behind at that stop', async () => {
    const verdict = await atAgentStop({ owned: [TASK.id], live: [OTHER, TASK] });
    const block = textOf(verdict);
    expect(block, 'the reason names the task').toContain(TASK.description);
    expect(block, 'and no task it does not own').not.toContain(OTHER.description);
    expect(verdict.left, 'marked at this first stop, no second stop needed').toEqual([TASK.id]);
  });

  test('the same stop with stop_hook_active: it passes, and the task stays marked left behind', async () => {
    const verdict = await atAgentStop({ owned: [TASK.id], live: [TASK], active: true });
    expect(textOf(verdict), 'no block').toBe('');
    expect(verdict.left, 'still marked').toEqual([TASK.id]);
  });

  test('its task no longer running, another agent\'s still running: it passes', async () => {
    expect(textOf(await atAgentStop({ owned: [TASK.id], live: [OTHER] })), 'no block').toBe('');
  });
});

describe('background-guard: the main chat stops', () => {
  test('a task left behind and still running: blocked with one line naming its id and description; the main chat\'s own task unnamed', async () => {
    const block = textOf(await atMainStop({ left: [TASK.id], live: [TASK, OTHER] }));
    const naming = block.split('\n').filter((line) => line.includes(TASK.id) && line.includes(TASK.description));
    expect(naming.length, `one line names the task, got: ${block}`).toBe(1);
    expect(naming[0].startsWith('background-guard: a subagent stopped while a command it started still ran, and it still runs: '), `it says the subagent stopped, never that it finished, got: ${naming[0]}`).toBeTruthy();
    expect(naming[0].endsWith('. Stop it (TaskStop), or say why it runs.'), `it asks to stop it or say why, got: ${naming[0]}`).toBeTruthy();
    expect(block, 'the main chat\'s task is never named').not.toContain(OTHER.id);
    expect(block, 'nor its description').not.toContain(OTHER.description);
  });

  test('the same stop with stop_hook_active: it passes', async () => {
    expect(textOf(await atMainStop({ left: [TASK.id], live: [TASK], active: true })), 'no block').toBe('');
  });

  test('a task left behind that has since ended: nothing said', async () => {
    expect(textOf(await atMainStop({ left: [TASK.id], live: [OTHER] })), 'no block').toBe('');
  });
});
