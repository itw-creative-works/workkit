// classic.Stop through the hooks module: safety:background-guard notes a task a subagent left behind (its own first
// stop found the task still in `background_tasks`) while the task still runs: one owner line with its id and
// description, the same line in the session's stop-notes key, never a block; the task is dropped from the record then.
// A stop already continued (stop_hook_active) notes nothing. A task the main chat started is never named.
// The agent's half is test/mods/subagent-stop.test.ts; the verdict on its facts test/hooks/background-guard.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, ranIntoBackground, agentStop, blockOf, stopNotesKey, REPO, SID } from '../lib/mod-world.ts'
import { BG_TASK as TASK, BG_MAIN as MAIN } from '../lib/mod-fixtures.mjs'

const AGENT = 'agent-a'
const NOTES = stopNotesKey()
const RECORD = `workkit:${SID}:background:${TASK.id}`

const stop = ($: any, live: any[], active = false) => $.classic.Stop({
  hook_event_name: 'Stop', session_id: SID, cwd: REPO, stop_hook_active: active, background_tasks: live,
} as any)

// The agent's foreground call put in the background at its timeout, then its one stop with the task still
// running: the stop is sent back, and no second stop comes (a hand-back ends the agent there).
const leftBehind = async ($: any, w: any) => {
  await ranIntoBackground($, w, { command: TASK.command, agent: AGENT, taskId: TASK.id })
  return blockOf(await agentStop($, AGENT, [TASK]))
}

// The owner lines the guard logged from `from` on.
const guardLines = (w: any, from = 0) => w.logs.slice(from).filter((l: string) => l.startsWith('background-guard:'))
const naming = (lines: string[], task: any) => lines.filter((l) => l.includes(task.id) && l.includes(task.description))

describe('classic.Stop: safety:background-guard', () => {
  test('a task left behind still in background_tasks at the manager\'s stop: no block, one owner line naming its id and description, the line in stop-notes, the task dropped from the record', async ($, on) => {
    const w = mkWorld(on)
    await leftBehind($, w)
    expect(w.store.has(RECORD), 'recorded before the stop').toBe(true)
    const from = w.logs.length
    const r = await stop($, [TASK])
    expect(blockOf(r)).toBeNull()
    const lines = guardLines(w, from)
    expect(naming(lines, TASK)).toHaveLength(1)
    expect(lines).toHaveLength(1)
    expect(w.store.get(NOTES)).toEqual(lines)
    expect(w.store.has(RECORD)).toBe(false)
  })

  test('the same with stop_hook_active true: no note, and a task gone from the list is still dropped', async ($, on) => {
    const w = mkWorld(on)
    await leftBehind($, w)
    expect(w.store.has(RECORD), 'recorded before the stop').toBe(true)
    const from = w.logs.length
    await stop($, [], true)
    expect(guardLines(w, from)).toEqual([])
    expect(w.store.has(NOTES)).toBe(false)
    expect(w.store.has(RECORD)).toBe(false)
  })

  test('named once: a later stop, the task still in background_tasks, says nothing of it again', async ($, on) => {
    const w = mkWorld(on)
    await leftBehind($, w)
    await stop($, [TASK])
    const from = w.logs.length
    await stop($, [TASK])
    expect(guardLines(w, from)).toEqual([])
  })

  test('a background task the main chat started: never named, beside a left task that is', async ($, on) => {
    const w = mkWorld(on)
    await leftBehind($, w)
    await ranIntoBackground($, w, { command: MAIN.command, agent: null, taskId: MAIN.id, background: true })
    const from = w.logs.length
    await stop($, [MAIN, TASK])
    const lines = guardLines(w, from)
    expect(naming(lines, TASK)).toHaveLength(1)
    expect(lines.join('\n')).not.toContain(MAIN.id)
    expect(lines.join('\n')).not.toContain(MAIN.description)
  })
})
