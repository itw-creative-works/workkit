// workflow:next through the hooks module: at each prompt in an opted-in repo the next-step program's line
// becomes a `workkit next:` context entry, and at the manager's stop the line is one owner line, after the
// stop's notes and before a message he sent meanwhile is read; a program that fails is one `workflow:next:` line at the
// stop. Each prompt and each stop asks by a run of its own, handed the chat's work folder alone; a prompt's starts only once
// its batch refresh has ended, since it reads the files that refresh writes. No line, a repo not opted in and a stop already
// continued add nothing. The program: test/scripts/ship-next.test.js; the gatherer on its own: test/hooks/next.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, managerStop, kitLogs, feedRequests, nextAnswer, nextRequests, planBatch, planIssue, WORLD, REPO, SID, OPTED_IN, OPTED_OUT,
} from '../lib/mod-world.ts'
import { planFile, workFolder } from '../lib/mod-batch.ts'
import { gate, pauseOf, turns, until } from '../lib/mod-clock.ts'
import { PASS_PROGRAM, isRun } from '../lib/mod-programs.ts'
import { PASS_FILES, heldLines } from '../lib/mod-passes.ts'

// The two programs a prompt starts, each by its folder and name.
const FEED = 'batch/feed.js'
const NEXT = 'ship/next.js'

const LINE = 'Next: commit (4 files changed), then push, release, deploy'
// The entry's words are test/hooks/next.test.js's; this suite checks only that the program's line opens it.
const headOf = (line: string) => `workkit next: ${line}. `
const PRINTS = nextAnswer(LINE)
const REPLY = 'Parked #12 at qa; the verifier runs next.'
// A plan whose building batch's line the reply lacks, so the stop holds workflow:batch's note.
const UNLINED = planFile(REPO, planBatch('batch names and ids', 'building', planIssue(12)))
const NOTE = "workflow:batch: the reply did not hold **[harness • Batch 1/1 • batch names and ids • `building`]**, the plan's line at this stop."

const prompt = ($: any, text = 'what is left') => $.classic.UserPromptSubmit({ prompt: text, session_id: SID, cwd: REPO } as any)
const contexts = (r: any): string[] => (Array.isArray(r?.additionalContext) ? r.additionalContext : [])
const nextEntries = (r: any) => contexts(r).filter((c) => c.startsWith('workkit next:'))
/** Whether a prompt holds one entry, the one of `line`. */
const saysNext = (r: any, line = LINE) => nextEntries(r).length === 1 && nextEntries(r)[0].startsWith(headOf(line))
const nextLogs = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('Next:') || l.startsWith('workflow:next'))

describe('workflow:next: a pending step', () => {
  test('the prompt\'s context holds the workkit next entry for the program\'s line', async ($, on) => {
    mkWorld(on, { next: PRINTS })
    expect(saysNext(await prompt($))).toBe(true)
  })

  test('case 25: a first prompt whose batch refresh is slow: the program starts once it has ended, never beside it', async ($, on) => {
    const refresh = gate()
    const w = mkWorld(on, { next: PRINTS, files: UNLINED, holds: (what: any) => (isRun(what, FEED) ? refresh.out : undefined) })
    const sent = prompt($)
    await until(() => feedRequests(w).length > 0)
    await turns(20)
    expect(nextRequests(w)).toEqual([])
    refresh.open()
    expect(saysNext(await sent)).toBe(true)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO) }])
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

  test('a program that never ends: the stop is over at the limit of 8 seconds, logging that the next step was not read', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, runTakes: (argv: string[]) => (isRun(argv, NEXT) ? Infinity : 0) })
    await managerStop($, w, REPLY)
    expect(nextLogs(w)).toHaveLength(1)
    expect(nextLogs(w)[0]).toStartWith('workflow:next: the next step was not read (')
    expect(w.elapsed()).toBe(8_000)
  })
})

describe('workflow:next: what GitHub has at each message', () => {
  test('case 18: five open issues at a first message, a sixth filed after the reply: the first counts five and the next six, each by a run of its own that is handed the folder alone', async ($, on) => {
    const planFrom = (count: number) => `Next: plan a batch from ${count} open issues`
    let count = 5
    const w = mkWorld(on, { next: () => nextAnswer(planFrom(count)) })
    expect(saysNext(await prompt($), planFrom(5))).toBe(true)
    await managerStop($, w, REPLY)
    count = 6
    expect(saysNext(await prompt($), planFrom(6))).toBe(true)
    expect(nextRequests(w)).toEqual([{ folder: null }, { folder: null }, { folder: null }])
  })

  test('case 20: a stop whose question to GitHub is slow, and a message he sends meanwhile: the line is printed once, and the message is read after it', async ($, on) => {
    const github = gate()
    const isPause = (what: any) => Array.isArray(what) && pauseOf(what) !== null
    // What the owner had read of it as the message went on to Claude.
    let above: string[] = []
    const w: any = mkWorld(on, {
      next: PRINTS,
      holds: (what: any) => {
        if (what === 'classic.UserPromptSubmit') above = nextLogs(w)
        return isPause(what) || (isRun(what, NEXT) && nextRequests(w).length === 1) ? github.out : undefined
      },
    })
    const stopping = managerStop($, w, REPLY)
    await until(() => nextRequests(w).length === 1)
    const sent = prompt($)
    // The message pauses while the stop is not over.
    await Promise.race([until(() => w.calls.some(({ argv }: any) => isPause(argv))), sent])
    github.open()
    await Promise.all([stopping, sent])
    expect(above).toEqual([LINE])
    expect(nextLogs(w)).toEqual([LINE])
  })
})

describe('workflow:next: a step his yes covers already', () => {
  test('case 6: his yes to the commit in this very message: the program runs beside the read of it, and the entry says the yes is kept', async ($, on) => {
    const passes = gate()
    const w = mkWorld(on, { next: PRINTS, files: { [PASS_FILES.ship]: '' }, holds: (what: any) => (isRun(what, PASS_PROGRAM) ? passes.out : undefined) })
    passes.open()
    await managerStop($, w, '- **5.1 Commit the 4 files?**')
    const before = nextRequests(w).length
    const slow = gate()
    passes.out = slow.out
    const sent = prompt($, 'yes')
    await until(() => nextRequests(w).length > before)
    await turns(20)
    expect(heldLines(w, 'ship')).not.toContain('commit')
    slow.open()
    const [entry] = nextEntries(await sent)
    expect(entry).toStartWith(`${headOf(LINE)}His yes to the commit is kept`)
  })

  test('case 7: a stop with that yes kept: the line as ever', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, files: { [PASS_FILES.ship]: 'commit' } })
    await managerStop($, w, REPLY)
    expect(nextLogs(w)).toEqual([LINE])
  })
})

describe('workflow:next: the repo the line is read in', () => {
  const OTHER = `${WORLD}/other`
  // SID holding other's work folder, whose plan holds one building batch.
  const THEIRS = planFile(OTHER, planBatch('their batch names', 'building', planIssue(7, 'acme/other')))
  const nextRuns = (w: any) => w.runs('/workflow/ship/next.js').map((c: any, i: number) => ({ cwd: c.init.cwd, folder: nextRequests(w)[i].folder }))

  test('the chat holding other\'s folder, its project a repo that has not opted in: the prompt\'s entry and the stop\'s line, each read in other with its folder', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, repos: { [REPO]: null, [OTHER]: OPTED_IN }, files: THEIRS })
    expect(saysNext(await prompt($))).toBe(true)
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
    expect(nextRuns(w)).toEqual([{ cwd: REPO, folder: null }, { cwd: REPO, folder: null }])
  })
})

describe('workflow:next: nothing added', () => {
  test('nothing pending, the program answering no line: no context entry and no stop line', async ($, on) => {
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
