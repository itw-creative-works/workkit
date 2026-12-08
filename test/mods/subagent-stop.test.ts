// safety:background-guard's record and its subagent stop through the hooks module. A Bash call fires tool.call
// (the subagent's `agentId` on it), then classic.PostToolUse (its `agent_id`); a result carrying a
// `backgroundTaskId` records the task under that agent in the session's store, one key per task,
// `background:<task id>`, holding `{ agent, left }`. classic.SubagentStop sends the agent back while its task is in `background_tasks`,
// and marks the task left behind at that same stop.
// The verdicts on their facts are test/hooks/background-guard.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, ranIntoBackground, agentStop, blockOf, SID } from '../lib/mod-world.ts'
import { BG_TASK as TASK, BG_MAIN as OTHER } from '../lib/mod-fixtures.mjs'

const PREFIX = `workkit:${SID}:background:`
const AGENT = 'agent-a'

const ranByAgent = ($: any, w: any) => ranIntoBackground($, w, { command: TASK.command, agent: AGENT, taskId: TASK.id })
const ranByMain = ($: any, w: any) => ranIntoBackground($, w, { command: OTHER.command, agent: null, taskId: OTHER.id, background: true })

// Each task's record in the session's store, by its task id.
const recorded = (w: any): Record<string, any> => Object.fromEntries([...w.store.keys()]
  .filter((k: string) => k.startsWith(PREFIX)).map((k: string) => [k.slice(PREFIX.length), w.store.get(k)]))

describe('safety:background-guard: the record', () => {
  test('a subagent\'s Bash call whose result carries a background task id: the task is recorded under that agent', async ($, on) => {
    const w = mkWorld(on)
    await ranByAgent($, w)
    expect(recorded(w)[TASK.id]?.agent).toBe(AGENT)
    expect(recorded(w)[TASK.id]?.left).not.toBe(true)
  })

  test('two subagents each record a task: both records are there, each under its own agent', async ($, on) => {
    const w = mkWorld(on)
    const SECOND = { id: 'bg-8', command: 'npm test -- test/other.test.js' }
    await Promise.all([
      ranByAgent($, w),
      ranIntoBackground($, w, { command: SECOND.command, agent: 'agent-b', taskId: SECOND.id }),
    ])
    expect(recorded(w)[TASK.id]?.agent).toBe(AGENT)
    expect(recorded(w)[SECOND.id]?.agent).toBe('agent-b')
  })

  test('the main chat\'s own background task is never recorded', async ($, on) => {
    const w = mkWorld(on)
    await ranByAgent($, w)
    await ranByMain($, w)
    expect(Object.keys(recorded(w))).toEqual([TASK.id])
  })
})

describe('classic.SubagentStop: safety:background-guard', () => {
  test('a task recorded under the agent and still in background_tasks: the stop is blocked with one reason naming its description, and the task is marked left behind at that stop', async ($, on) => {
    const w = mkWorld(on)
    await ranByAgent($, w)
    const block = blockOf(await agentStop($, AGENT, [OTHER, TASK]))
    expect(block).toContain(TASK.description)
    expect(block).not.toContain(OTHER.description)
    expect(recorded(w)[TASK.id]).toMatchObject({ agent: AGENT, left: true })
  })

  test('the same stop with stop_hook_active: it passes, and the task stays marked as left behind', async ($, on) => {
    const w = mkWorld(on)
    await ranByAgent($, w)
    expect(blockOf(await agentStop($, AGENT, [TASK]))).toContain(TASK.description)
    expect(blockOf(await agentStop($, AGENT, [TASK], true))).toBeNull()
    expect(recorded(w)[TASK.id]).toMatchObject({ agent: AGENT, left: true })
  })

  test('a task recorded under the agent and no longer in background_tasks: the stop passes and the record is dropped', async ($, on) => {
    const w = mkWorld(on)
    await ranByAgent($, w)
    expect(recorded(w)[TASK.id]?.agent).toBe(AGENT)
    expect(blockOf(await agentStop($, AGENT, [OTHER]))).toBeNull()
    expect(TASK.id in recorded(w)).toBe(false)
  })
})
