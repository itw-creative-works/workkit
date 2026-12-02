// Tests for workflow:next's logic, nextContext(count) in hooks/mods/next.js, on the next count of the prompt's
// one read: a count above 0 hands over the plan's steps. Which messages count next: test/hooks/triggers.test.js;
// the context on every prompt and the stand-down outside an opted-in repo: test/mods/user-prompt-submit.test.ts.

const { describe, test, expect } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

const LINE = '[Owner asks what is next: run workkit batch fill, naming each other repo this session works in (workkit batch fill <owner/name>...), then workkit batch show. Answer from the plan: every batch in plan order with its status. Join related batches of one issue with workkit batch add <issue> --batch <n>. Start a batch only on the owner\'s go (workkit batch go <n>). Put the [Batch N/M status] line workkit batch show prints last on its own line at the top of your reply.]';

describe('workflow-next: the next count', () => {
  test('a next count above 0 hands over exactly the one line', () => {
    for (const count of [1, 2]) expect(textOf(mods('next').nextContext(count)), `count ${count}: the line, whole`).toBe(LINE);
  });

  test('a next count of 0 hands over null', () => {
    expect(mods('next').nextContext(0), 'no next asked for').toBe(null);
  });
});
