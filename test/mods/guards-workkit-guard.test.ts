// tool.call Edit/Write through the hooks module: safety:workkit-guard on FILE_GUARDS. The top of a
// participating repo's .workkit/ is a closed list (settings.json, capture.md, agents/, state/, logs/): a
// Write that makes any other entry there is refused, naming the homes under state/ and logs/; inside
// agents/ only a kit agent's <name>.md is written; an Edit or Write of a work folder's batch plan is refused, naming
// workkit batch. A deeper .workkit, the machine folder and a repo that has not opted in are never judged.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, contextOf, TOOL_SPY, WORLD, REPO, HOME, SID, OPTED_IN, denyOf } from '../lib/mod-world.ts'
import { heldFolder, planPath, workFolder } from '../lib/mod-batch.ts'

const OTHER = `${WORLD}/other`
const CALLER = `${REPO}/.github/workflows/workkit-checks.yml`
// The kit's own checkout: its top holds the kit's command, KIT_FILE (workflow/lib/repo.js,
// which this runtime cannot load), the file isKitCheckout reads; the chat holds a work folder, so safety:work-guard passes a write outside .workkit/.
const KIT_CHECKOUT = { files: { [`${REPO}/workflow/workkit.js`]: '\n', ...heldFolder(REPO) } }

/**
 * The refusal of a Write or Edit of <file>, the heal's caller: safety:vendor-guard's, first in the chain, giving
 * safety:workkit-guard's reason for a workflow named workkit-*, so it still names where a repo's own CI commands go.
 */
const callerRefusal = (file: string) => `vendor-guard: BLOCKED edit to ${file}: a workflow named workkit-* is workkit's, never an agent's edit, and workkit rewrites it; put the repo's own CI commands in hooks.beforeInstall or hooks.afterInstall, and its Windows runs in ci.windows, in .workkit/settings.json. Edit the SOURCE, not the output; a bug in a dependency gets fixed upstream, never patched in place.`

const editFile = ($: any, file: string) => $.tool.call({ tool: 'Edit', file_path: file, old_string: 'a', new_string: 'b' } as any)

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
  test('a Write naming .workkit/decisions.md, relative or whole: refused before it runs, the refusal naming the closed list, .workkit/state/ and .workkit/logs/', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await writeFile($, '.workkit/decisions.md')
    await writeFile($, `${REPO}/.workkit/decisions.md`)
    expect(w.toolRan).toBeUndefined()
    for (const i of [0, 1]) {
      const deny = denyOf(w, i) ?? ''
      expect(deny).toContain('settings.json, capture.md, agents, state and logs')
      expect(deny).toContain('.workkit/state/')
      expect(deny).toContain('.workkit/logs/')
    }
    expect(fired(w)).toEqual(['run', 'run'])
  })

  test('a Write of .workkit/agents/notes.md, session.md or aside/276/park.sh, and of foo.md the kit ships no agent for: each refused before it runs, naming the work folder the chat holds', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    const files = ['notes.md', 'session.md', 'aside/276/park.sh', 'foo.md'].map((rel) => `${REPO}/.workkit/agents/${rel}`)
    for (const file of files) await writeFile($, file)
    expect(w.toolRan).toBeUndefined()
    for (const [i, file] of files.entries()) {
      expect(denyOf(w, i)).toBe(`workkit-guard: BLOCKED writing ${file}: .workkit/agents/ holds the repo's add-ons alone, one <name>.md per kit agent, and it is committed; agent scratch goes in the work folder the chat holds, .workkit/state/<work>/ (a chat holding none takes one first), and a set-aside folder in .workkit/state/<work>/aside/<number>/, the issue number alone.`)
    }
  })

  test('an Edit and a Write of a work folder\'s .workkit/state/harness/batch.json: each refused before it runs, the refusal naming the command workkit batch and no verb', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: heldFolder(REPO) })
    const file = planPath(REPO)
    await $.tool.call({ tool: 'Edit', file_path: file, old_string: '[]', new_string: '[1]' } as any)
    await writeFile($, file)
    expect(w.toolRan).toBeUndefined()
    for (const i of [0, 1]) {
      expect(denyOf(w, i)).toBe(`workkit-guard: BLOCKED writing ${file}: the batch plan is written by workkit batch alone; run it instead of editing the file.`)
    }
  })

  test('a Write under the held work folder\'s aside/<number>/, to the session.md of the work folder the chat holds, to the add-on agents/worker.md or to settings.json: not refused', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: heldFolder(REPO) })
    await passes($, w, [`${workFolder(REPO)}/aside/276/park.sh`,`${workFolder(REPO)}/session.md`, `${REPO}/.workkit/agents/worker.md`, `${REPO}/.workkit/settings.json`])
  })

  test('a .workkit deeper in the tree, the machine folder, and a repo that has not opted in: not judged (the chat holds a work folder, so safety:work-guard passes the deeper one)', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_IN, [OTHER]: null }, files: heldFolder(REPO) })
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

describe('tool.call Edit/Write: safety:workkit-guard on a workflow named workkit-*', () => {
  test('an Edit and a Write of .github/workflows/workkit-checks.yml: each refused before it runs, the refusal whole', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on)
    await editFile($, CALLER)
    await writeFile($, CALLER)
    expect(w.toolRan).toBeUndefined()
    for (const i of [0, 1]) expect(denyOf(w, i)).toBe(callerRefusal(CALLER))
  })

  test('the kit\'s own checkout: an Edit of its workkit-checks.yml refused the same, an Edit of its ci.yml passes', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, KIT_CHECKOUT)
    await editFile($, CALLER)
    expect(denyOf(w, 0)).toBe(callerRefusal(CALLER))
    expect(w.toolRan).toBeUndefined()
    const ci = `${REPO}/.github/workflows/ci.yml`
    await editFile($, ci)
    expect(denyOf(w, 1)).toBeNull()
    expect(w.toolRan?.file_path).toBe(ci)
  })

  test('the kit\'s own checkout: a Write of the caller\'s template, workflow/templates/github-workflows/workkit-checks.yml, passes', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, KIT_CHECKOUT)
    await passes($, w, [`${REPO}/workflow/templates/github-workflows/workkit-checks.yml`])
  })

  test('a repo that has not opted in: a Write of its .github/workflows/workkit-checks.yml passes', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null } })
    await passes($, w, [CALLER])
  })

  test('a Bash call that rewrites .github/workflows/workkit-checks.yml, the heal run from Bash: it runs, and safety:script-write names nothing', async ($, on) => {
    const w = mkWorld(on, { files: { [CALLER]: 'name: workkit checks\n' } })
    const command = 'workkit heal'
    await $.tool.call({ tool: 'Bash', command, description: 'x', tool_use_id: 'toolu_1' } as any)
    expect(w.toolRan?.command).toBe(command)
    w.files.set(CALLER, 'name: workkit checks\non:\n  pull_request:\n')
    w.mtimes.set(CALLER, Date.now() + 1000)
    w.status[REPO] = ' M .github/workflows/workkit-checks.yml\n'
    const r = await $.classic.PostToolUse({
      tool_name: 'Bash', tool_input: { command }, tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO,
    })
    expect(r?.block).toBeUndefined()
    expect(contextOf(r)).toBe('')
  })
})
