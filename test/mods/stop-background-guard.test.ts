// classic.Stop through the hooks module: safety:background-guard names a task a subagent left behind (its own first
// stop found the task still in `background_tasks`) while the task still runs, one line with its id and description,
// and passes with stop_hook_active. A task the main chat started is never named.
// The agent's half is test/mods/subagent-stop.test.ts; the verdict on its facts test/hooks/background-guard.test.js.

import { test, expect, describe } from 'claude-code/testing'
import { mkWorld, ranIntoBackground, agentStop, blockOf, REPO, SID } from '../lib/mod-world.ts'
import { BG_TASK as TASK, BG_MAIN as MAIN } from '../lib/mod-fixtures.mjs'

const AGENT = 'agent-a'

const stop = ($: any, live: any[], active = false) => $.classic.Stop({
  hook_event_name: 'Stop', session_id: SID, cwd: REPO, stop_hook_active: active, background_tasks: live,
} as any)

// The agent's foreground call put in the background at its timeout, then its one stop with the task still
// running: the stop is sent back, and no second stop comes (a hand-back ends the agent there).
const leftBehind = async ($: any, w: any) => {
  await ranIntoBackground($, w, { command: TASK.command, agent: AGENT, taskId: TASK.id })
  return blockOf(await agentStop($, AGENT, [TASK]))
}

const naming = (block: string | null, task: any) => (block ?? '').split('\n').filter((l) => l.includes(task.id) && l.includes(task.description))

describe('classic.Stop: safety:background-guard', () => {
  test('a subagent\'s first stop with its task running, no second stop: the main chat\'s stop, the task still in background_tasks, is blocked with one line naming its id and description', async ($, on) => {
    const w = mkWorld(on)
    expect(await leftBehind($, w)).toContain(TASK.description)
    expect(naming(blockOf(await stop($, [TASK])), TASK)).toHaveLength(1)
  })

  test('the stop it continued, with stop_hook_active: it passes', async ($, on) => {
    const w = mkWorld(on)
    await leftBehind($, w)
    expect(naming(blockOf(await stop($, [TASK])), TASK)).toHaveLength(1)
    expect(blockOf(await stop($, [TASK], true))).toBeNull()
  })

  test('named once: a later stop, the task still in background_tasks, is not blocked for it again', async ($, on) => {
    const w = mkWorld(on)
    await leftBehind($, w)
    expect(naming(blockOf(await stop($, [TASK])), TASK)).toHaveLength(1)
    expect(blockOf(await stop($, [TASK])) ?? '').not.toContain(TASK.id)
  })

  test('a background task the main chat started: never named, beside a left task that is', async ($, on) => {
    const w = mkWorld(on)
    await leftBehind($, w)
    await ranIntoBackground($, w, { command: MAIN.command, agent: null, taskId: MAIN.id, background: true })
    const block = blockOf(await stop($, [MAIN, TASK]))
    expect(naming(block, TASK)).toHaveLength(1)
    expect(block).not.toContain(MAIN.id)
    expect(block).not.toContain(MAIN.description)
  })
})
