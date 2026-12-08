// tool.call Bash through the hooks module: safety:background-guard on the Bash chain. A call carrying the
// subagent's `agentId` that sets `run_in_background` is refused before it runs; the main chat's (no `agentId`)
// runs, as does a subagent's foreground call. A repo that has not opted in stands the guard down.
// The verdict on its facts is test/hooks/background-guard.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, TOOL_SPY, REPO, denyOf } from '../lib/mod-world.ts'

const COMMAND = 'npm test -- test/long.test.js'

// A Bash call as Claude Code makes one, from the subagent `agentId` names, or the main chat with none.
const bash = ($: any, { agentId, background }: { agentId?: string, background: boolean }) => $.tool.call({
  tool: 'Bash', command: COMMAND, description: 'x', run_in_background: background, ...(agentId ? { agentId } : {}),
} as any)

const verdicts = (w: any) => hooksLog(w).filter((l: any) => l.hook === 'safety:background-guard').map((l: any) => l.verdict)
const refused = (w: any) => denyOf(w)?.startsWith('background-guard: BLOCKED this command:') ?? false

describe('tool.call Bash: safety:background-guard', () => {
  test('a subagent\'s call with run_in_background: refused before it runs, its run line logged',{ plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await bash($, { agentId: 'agent-a', background: true })
    expect(refused(w)).toBe(true)
    expect(w.toolRan).toBeUndefined()
    expect(verdicts(w)).toEqual(['run'])
  })

  test('the main chat\'s call with run_in_background: runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await bash($, { background: true })
    expect(denyOf(w)).toBeNull()
    expect(w.toolRan?.command).toBe(COMMAND)
  })

  test('a subagent\'s call in the foreground: runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await bash($, { agentId: 'agent-a', background: false })
    expect(denyOf(w)).toBeNull()
    expect(w.toolRan?.command).toBe(COMMAND)
  })

  test('a repo that has not opted in: the guard stands down, the subagent\'s background call runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null } })
    await bash($, { agentId: 'agent-a', background: true })
    expect(denyOf(w)).toBeNull()
    expect(w.toolRan?.command).toBe(COMMAND)
    expect(verdicts(w)).toEqual(['stood-down'])
  })
})
