// tool.call on a GitHub tool that is not gh, an MCP server's or a cloud session's own, through the hooks module:
// safety:spec-guard on ISSUE_TOOL_GUARDS. A tool whose own name writes an issue, its title or its body is refused before
// it runs on a repo that takes part; any other GitHub tool, a chat whose repo has not opted in, and a call the handler
// fails on, run unjudged. Which repos take part: test/hooks/issue-tools.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, TOOL_SPY, REPO, OPTED_OUT, denyOf } from '../lib/mod-world.ts'

/** A call of the GitHub server's `name` naming the session's own repo, acme/repo. */
const github = ($: any, name: string, input: any = {}) => $.tool.call({ tool: `mcp__github__${name}`, owner: 'acme', repo: 'repo', ...input } as any)
const judged = (w: any) => hooksLog(w).filter((l: any) => l.hook === 'safety:spec-guard').map((l: any) => l.verdict)

describe('tool.call on a GitHub tool: safety:spec-guard', () => {
  for (const name of ['issue_write', 'create_issue', 'update_issue', 'update_issue_title', 'update_issue_body']) {
    test(`case 60: ${name} on the chat's repo is refused before it runs, naming gh issue create and gh issue edit`, { plugins: [TOOL_SPY] }, async ($, on) => {
      const w = mkWorld(on)
      await github($, name, { title: 'x', body: 'y' })
      expect(w.toolRan).toBeUndefined()
      for (const said of ['spec-guard: BLOCKED', name, 'gh issue create', 'gh issue edit']) expect(denyOf(w)).toContain(said)
      expect(judged(w)).toEqual(['run'])
    })
  }

  for (const [name, input] of [['add_issue_comment', { issue_number: 7, body: 'x' }], ['sub_issue_write', { method: 'add', issue_number: 7, sub_issue_id: 9 }]] as const) {
    test(`case 61: ${name}, a comment or a sub-issue link, runs and is never judged`, { plugins: [TOOL_SPY] }, async ($, on) => {
      const w = mkWorld(on)
      await github($, name, input)
      expect(denyOf(w)).toBeNull()
      expect(w.toolRan?.tool).toBe(`mcp__github__${name}`)
      expect(judged(w)).toEqual([])
    })
  }

  test('case 61: issue_write in a chat whose repo has not opted in runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_OUT } })
    await github($, 'issue_write', { title: 'x', body: 'y' })
    expect(denyOf(w)).toBeNull()
    expect(w.toolRan?.tool).toBe('mcp__github__issue_write')
    expect(judged(w)).toEqual(['stood-down'])
  })

  test('a handler that fails before the check, here with no folder of the session to read, lets the call run, one owner line saying it ran unjudged', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { cwdFails: true })
    await github($, 'issue_write', { title: 'x', body: 'y' })
    expect(denyOf(w)).toBeNull()
    expect(w.toolRan?.tool).toBe('mcp__github__issue_write')
    expect(w.logs.filter((l: string) => l.startsWith('safety:spec-guard: ') && l.endsWith(', so it ran unjudged'))).toHaveLength(1)
  })
})
