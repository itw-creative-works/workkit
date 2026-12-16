// workflow:next through the hooks module: at each prompt in an opted-in repo the next-step program's line
// becomes a `workkit next:` context entry, and at the manager's stop the line is one owner line, after the
// stop's notes; a program that fails is one `workflow:next:` line at the stop. A first prompt starts the program only
// once its batch refresh has ended, since it reads the files that refresh writes. No line, a repo not opted in
// and a stop already continued add nothing. The gatherers on their own: test/hooks/next.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, managerStop, kitLogs, feedRequests, planBatch, planIssue, REPO, SID, OPTED_IN, OPTED_OUT } from '../lib/mod-world.ts'
import { planFile, workFolder } from '../lib/mod-batch.ts'

// The two programs a prompt starts, each by its folder and name.
const FEED = 'batch/feed.js'
const NEXT = 'ship/next.js'

const LINE = 'Next: commit (4 files changed), then push, release, deploy'
// The entry's words are test/hooks/next.test.js's; this suite checks only that the program's line opens it.
const ENTRY_HEAD = `workkit next: ${LINE}. `
const PRINTS = { stdout: `${LINE}\n` }
const REPLY = 'Parked #12 at qa; the verifier runs next.'
// A plan whose building batch's line the reply lacks, so the stop holds workflow:batch's note.
const UNLINED = planFile(REPO, planBatch('batch names and ids', 'building', planIssue(12)))
const NOTE = "workflow:batch: the reply did not hold **[harness • Batch 1/1 • batch names and ids • `building`]**, the plan's line at this stop."

const prompt = ($: any) => $.classic.UserPromptSubmit({ prompt: 'what is left', session_id: SID, cwd: REPO } as any)
const contexts = (r: any): string[] => (Array.isArray(r?.additionalContext) ? r.additionalContext : [])
const nextEntries = (r: any) => contexts(r).filter((c) => c.startsWith('workkit next:'))
const nextLogs = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('Next:') || l.startsWith('workflow:next'))

describe('workflow:next: a pending step', () => {
  test('the prompt\'s context holds the workkit next entry for the program\'s line', async ($, on) => {
    mkWorld(on, { next: PRINTS })
    expect(nextEntries(await prompt($)).map((e) => e.startsWith(ENTRY_HEAD))).toEqual([true])
  })

  test('a first prompt: the program starts after the batch refresh it reads has ended, never beside it', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, files: UNLINED })
    await prompt($)
    const programs = w.calls.map((c: any) => c.argv.find((a: string) => a.endsWith(FEED) || a.endsWith(NEXT))).filter(Boolean)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO) }])
    expect(programs.map((p: string) => p.split('/').slice(-2).join('/'))).toEqual([FEED, NEXT])
  })

  test('the manager\'s stop logs the line once, after the stop\'s notes', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, files: UNLINED })
    await managerStop($, w, REPLY)
    const logs = kitLogs(w)
    expect(nextLogs(w)).toEqual([LINE])
    expect(logs.indexOf(NOTE)).toBeGreaterThan(-1)
    expect(logs.indexOf(LINE)).toBeGreaterThan(logs.indexOf(NOTE))
  })

  test('a program that fails: the stop logs that the next step was not read, with its last stderr line', async ($, on) => {
    const w = mkWorld(on, { next: { exitCode: 1, stderr: 'next: package.json does not parse as JSON\n' } })
    await managerStop($, w, REPLY)
    expect(nextLogs(w)).toEqual(['workflow:next: the next step was not read (next: package.json does not parse as JSON)'])
  })
})

describe('workflow:next: the repo the line is read in', () => {
  const OTHER = '/w/other'
  // SID holding other's work folder, whose plan holds one building batch.
  const THEIRS = planFile(OTHER, planBatch('their batch names', 'building', planIssue(7, 'acme/other')))
  const nextRuns = (w: any) => w.runs('/workflow/ship/next.js').map((c: any) => ({ cwd: c.init.cwd, folder: c.argv.at(-1) }))

  test('the chat holding other\'s folder, its project a repo that has not opted in: the prompt\'s entry and the stop\'s line, each read in other with its folder', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, repos: { [REPO]: null, [OTHER]: OPTED_IN }, files: THEIRS })
    expect(nextEntries(await prompt($)).map((e) => e.startsWith(ENTRY_HEAD))).toEqual([true])
    await managerStop($, w, REPLY)
    expect(nextLogs(w)).toEqual([LINE])
    expect(nextRuns(w)).toEqual([{ cwd: OTHER, folder: workFolder(OTHER) }, { cwd: OTHER, folder: workFolder(OTHER) }])
  })

  test('the chat holding other\'s folder, its project an opted-in repo: the line is read in other, never in the project\'s repo', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN }, files: THEIRS })
    await prompt($)
    await managerStop($, w, REPLY)
    expect(nextRuns(w).map((r: any) => r.cwd)).toEqual([OTHER, OTHER])
  })

  test('a chat holding no folder in an opted-in repo: the line is read in the project\'s repo, handed no folder', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS })
    await prompt($)
    await managerStop($, w, REPLY)
    expect(w.runs('/workflow/ship/next.js').map((c: any) => [c.init.cwd, c.argv.at(-1).endsWith(NEXT)])).toEqual([[REPO, true], [REPO, true]])
  })
})

describe('workflow:next: nothing added', () => {
  test('nothing pending, the program printing no line: no context entry and no stop line', async ($, on) => {
    const w = mkWorld(on)
    expect(nextEntries(await prompt($))).toEqual([])
    await managerStop($, w, REPLY)
    expect(nextLogs(w)).toEqual([])
  })

  test('a repo not opted in: no context entry, no stop line and no run of the program', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, repos: { [REPO]: OPTED_OUT } })
    expect(nextEntries(await prompt($))).toEqual([])
    await managerStop($, w, REPLY)
    expect(nextLogs(w)).toEqual([])
    expect(w.runs('/workflow/ship/next.js')).toEqual([])
  })

  test('a stop already continued: no stop line', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS })
    await managerStop($, w, REPLY, true)
    expect(nextLogs(w)).toEqual([])
  })
})
