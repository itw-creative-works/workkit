// tool.call Edit/Write through the hooks module: safety:workkit-guard on FILE_GUARDS. The top of a
// participating repo's .workkit/ is a closed list (settings.json, capture.md, agents/, logs/): a Write
// that makes any other entry there is refused, naming the homes under agents/ and logs/, and an Edit or
// Write of the batch plan is refused, naming workkit batch. A deeper .workkit, the machine folder and a
// repo that has not opted in are never judged.

import { test, expect, describe } from 'claude-code/testing'
import { mkWorld, hooksLog, TOOL_SPY, REPO, HOME, OPTED_IN, denyOf } from '../lib/mod-world.ts'

const OTHER = '/w/other'

const writeFile = ($: any, file: string) => $.tool.call({ tool: 'Write', file_path: file, content: 'x' } as any)
const fired = (w: any) => hooksLog(w).filter((l: any) => l.hook === 'safety:workkit-guard').map((l: any) => l.verdict)

/** Asserts each of <files>, written in turn, ran with no refusal. */
const passes = async ($: any, w: any, files: string[]) => {
  for (const [i, file] of files.entries()) {
    await writeFile($, file)
    expect(denyOf(w, i), file).toBeNull()
    expect(w.toolRan?.file_path, file).toBe(file)
  }
}

describe('tool.call Write: safety:workkit-guard', () => {
  test('a Write naming .workkit/decisions.md, relative or whole: refused before it runs, the refusal naming .workkit/agents/ and .workkit/logs/', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await writeFile($, '.workkit/decisions.md')
    await writeFile($, `${REPO}/.workkit/decisions.md`)
    expect(w.toolRan).toBeUndefined()
    for (const i of [0, 1]) {
      const deny = denyOf(w, i) ?? ''
      expect(deny).toContain('.workkit/agents/')
      expect(deny).toContain('.workkit/logs/')
    }
    expect(fired(w)).toEqual(['run', 'run'])
  })

  test('an Edit and a Write of .workkit/agents/batch.json: each refused before it runs, the refusal naming workkit batch and its verbs show, add, remove', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await $.tool.call({ tool: 'Edit', file_path: `${REPO}/.workkit/agents/batch.json`, old_string: '[]', new_string: '[1]' } as any)
    await writeFile($, `${REPO}/.workkit/agents/batch.json`)
    expect(w.toolRan).toBeUndefined()
    for (const i of [0, 1]) {
      const deny = denyOf(w, i) ?? ''
      expect(deny.startsWith('workkit-guard: BLOCKED ')).toBe(true)
      expect(deny).toContain('workkit batch alone (show, add, remove)')
    }
  })

  test('a Write under agents/held/<number>/, to agents/session.md or to settings.json: not refused', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await passes($, w, [`${REPO}/.workkit/agents/held/276/park.sh`, `${REPO}/.workkit/agents/session.md`, `${REPO}/.workkit/settings.json`])
  })

  test('a .workkit deeper in the tree, the machine folder, and a repo that has not opted in: not judged', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_IN, [OTHER]: null } })
    await passes($, w, [`${REPO}/sub/.workkit/x.md`, `${HOME}/.workkit/x.md`, `${OTHER}/.workkit/decisions.md`])
  })

  test('a repo whose logs.dir is .workkit/runs: a Write naming .workkit/runs/x.log is not refused', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: '{ "enabled": true, "logs": { "dir": ".workkit/runs" } }\n' } })
    await passes($, w, [`${REPO}/.workkit/runs/x.log`])
  })

  test('a session in a repo that has not opted in: its own .workkit/decisions.md is not judged', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null } })
    await passes($, w, [`${REPO}/.workkit/decisions.md`])
  })
})
