// tool.call Edit/Write through the hooks module: safety:work-guard on FILE_GUARDS. A chat holding no work folder
// is refused its first Edit or Write in an opted-in repo before the tool runs, its subagent told to report to the
// manager; a chat holding a folder in any opted-in repo writes freely, a read runs free, and a repo that has not
// opted in, a write under the repo's own .workkit/ and a call with no session id are never judged by it. The guard's
// own cases: test/hooks/work-guard.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, TOOL_SPY, WORLD, REPO, OPTED_IN, denyOf } from '../lib/mod-world.ts'
import { heldFolder } from '../lib/mod-batch.ts'
import { refusalMiss, agentRefusal } from '../lib/mod-fixtures.mjs'

const OTHER = `${WORLD}/other`
const FILE = `${REPO}/src/a.js`

const editFile = ($: any, file: string) => $.tool.call({ tool: 'Edit', file_path: file, old_string: 'a', new_string: 'b' } as any)
const writeFile = ($: any, file: string) => $.tool.call({ tool: 'Write', file_path: file, content: 'x' } as any)

/** Asserts each of <files>, edited in turn, ran with no refusal. */
const runs = async ($: any, w: any, files: string[]) => {
  for (const [i, file] of files.entries()) {
    await editFile($, file)
    expect(denyOf(w, i), file).toBeNull()
    expect(w.toolRan?.file_path, file).toBe(file)
  }
}

describe('tool.call Edit/Write: safety:work-guard', () => {
  test('a chat holding no work folder: an Edit and a Write in the opted-in repo are each refused before they run, naming the file', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await editFile($, FILE)
    await writeFile($, FILE)
    expect(w.toolRan).toBeUndefined()
    for (const i of [0, 1]) expect(refusalMiss(denyOf(w, i), `writing ${FILE}`)).toBeNull()
  })

  test('a chat holding no work folder: a Read and a Grep in the opted-in repo run', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: { [FILE]: 'a\n' } })
    await $.tool.call({ tool: 'Read', file_path: FILE } as any)
    expect(denyOf(w, 0)).toBeNull()
    expect(w.toolRan?.tool).toBe('Read')
    await $.tool.call({ tool: 'Grep', pattern: 'a', path: REPO } as any)
    expect(denyOf(w, 1)).toBeNull()
    expect(w.toolRan?.tool).toBe('Grep')
  })

  test('a chat holding the work folder harness here: the Edit runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: heldFolder(REPO) })
    await runs($, w, [FILE])
  })

  test('a chat holding a work folder in another opted-in repo: an Edit here runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN }, files: heldFolder(OTHER) })
    await runs($, w, [FILE])
  })

  test('a chat holding no work folder: an Edit in a repo that has not opted in runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_IN, [OTHER]: null } })
    await runs($, w, [`${OTHER}/src/a.js`])
  })

  test('a chat holding no work folder: an Edit of .workkit/settings.json and of the add-on .workkit/agents/worker.md runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await runs($, w, [`${REPO}/.workkit/settings.json`, `${REPO}/.workkit/agents/worker.md`])
  })

  test('a chat holding no work folder: an Edit of home/.workkit/settings.json, a .workkit/ below the repo root, is refused before it runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    const file = `${REPO}/home/.workkit/settings.json`
    await editFile($, file)
    expect(w.toolRan).toBeUndefined()
    expect(refusalMiss(denyOf(w, 0), `writing ${file}`)).toBeNull()
  })

  test('a subagent of a chat holding no work folder: its Edit is refused before it runs, telling it to report to the manager', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await $.tool.call({ tool: 'Edit', file_path: FILE, old_string: 'a', new_string: 'b', agentId: 'agent-1' } as any)
    expect(w.toolRan).toBeUndefined()
    expect(denyOf(w, 0)).toBe(agentRefusal(`writing ${FILE}`))
  })

  test('a call with no session id: an Edit in the opted-in repo runs', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { sessionId: '' })
    await runs($, w, [FILE])
  })
})
