// workflow:next through the hooks module: at each prompt in an opted-in repo the next-step program's line
// becomes a `workkit next:` context entry, and after the manager's stop, which does not wait for it, the line is one
// owner line, below the stop's notes; a program that fails is one `workflow:next:` line there. The stop's run asks GitHub
// for the open issues and the session's store keeps what it heard; a prompt's run is handed that and asks nobody. No line, a
// repo not opted in and a stop already continued add nothing. The program: test/scripts/ship-next.test.js; the gatherer on
// its own: test/hooks/next.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, managerStop, kitLogs, feedRequests, nextAnswer, nextRequests, planBatch, planIssue, OPEN_ISSUES, REPO, SID, OPTED_IN, OPTED_OUT,
} from '../lib/mod-world.ts'
import { planFile, workFolder, WORK_MARKER } from '../lib/mod-batch.ts'
import { gate, turns, until } from '../lib/mod-clock.ts'
import { isRun, requestOf } from '../lib/mod-programs.ts'

// The two programs a prompt starts, each by its folder and name.
const FEED = 'batch/feed.js'
const NEXT = 'ship/next.js'

const LINE = 'Next: commit (4 files changed), then push, release, deploy'
// The entry's words are test/hooks/next.test.js's; this suite checks only that the program's line opens it.
const headOf = (line: string) => `workkit next: ${line}. `
const PRINTS = nextAnswer(LINE)
const FAILS = { exitCode: 1, stderr: 'next: package.json does not parse as JSON\n' }
const REPLY = 'Parked #12 at qa; the verifier runs next.'
// A plan whose building batch's line the reply lacks, so the stop holds workflow:batch's note.
const UNLINED = planFile(REPO, planBatch('batch names and ids', 'building', planIssue(12)))
const NOTE = "workflow:batch: the reply did not hold **[harness • Batch 1/1 • batch names and ids • `building`]**, the plan's line at this stop."

// What GitHub answers a stop, and the program over that: a stop's run hears FIVE, a prompt's prints the line of what it is handed.
const FIVE = { repo: 'acme/repo', numbers: [12, 13, 20, 21, 22], high: [20] }
const FROM_FIVE = 'Next: plan a batch from 5 open issues (1 high priority)'
const HEARS = (request: any) => {
  if (!('open' in request)) return nextAnswer(LINE, FIVE)
  return nextAnswer(request.open ? FROM_FIVE : LINE, request.open)
}

const prompt = ($: any) => $.classic.UserPromptSubmit({ prompt: 'what is left', session_id: SID, cwd: REPO } as any)
/** The manager's stop, over once its program is too: every stop that runs it keeps what it heard. */
const stopped = async ($: any, w: any) => {
  const kept = w.stored(OPEN_ISSUES)
  await managerStop($, w, REPLY)
  await kept
}
const contexts = (r: any): string[] => (Array.isArray(r?.additionalContext) ? r.additionalContext : [])
const nextEntries = (r: any) => contexts(r).filter((c) => c.startsWith('workkit next:'))
/** Whether a prompt holds one entry, the one of `line`. */
const saysNext = (r: any, line = LINE) => nextEntries(r).length === 1 && nextEntries(r)[0].startsWith(headOf(line))
const nextLogs = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('Next:') || l.startsWith('workflow:next'))
/** Resolves once the owner has read a stop's line. */
const printed = (w: any) => until(() => nextLogs(w).length > 0)

describe('workflow:next: a pending step', () => {
  test('the prompt\'s context holds the workkit next entry for the program\'s line', async ($, on) => {
    mkWorld(on, { next: PRINTS })
    expect(saysNext(await prompt($))).toBe(true)
  })

  test('case 25: a first prompt whose batch refresh is still out: the program runs beside it, and the prompt has its entry', async ($, on) => {
    const refresh = gate()
    const w = mkWorld(on, { next: PRINTS, files: UNLINED, holds: (what: any) => (isRun(what, FEED) ? refresh.out : undefined) })
    expect(saysNext(await prompt($))).toBe(true)
    await until(() => feedRequests(w).length > 0)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO) }])
    refresh.open()
  })

  test('the manager\'s stop logs the line once, after the stop\'s notes', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, files: UNLINED })
    await managerStop($, w, REPLY)
    await printed(w)
    const logs = kitLogs(w)
    expect(nextLogs(w)).toEqual([LINE])
    expect(logs.indexOf(NOTE)).toBeGreaterThan(-1)
    expect(logs.indexOf(LINE)).toBeGreaterThan(logs.indexOf(NOTE))
  })

  test('a program that fails: the stop logs that the next step was not read, with its last stderr line', async ($, on) => {
    const w = mkWorld(on, { next: FAILS })
    await managerStop($, w, REPLY)
    await printed(w)
    expect(nextLogs(w)).toEqual(['workflow:next: the next step was not read (next: package.json does not parse as JSON)'])
  })

  for (const [what, ms, line] of [
    ['takes 29 seconds: its line comes, since nothing waits for it', 29_000, LINE],
    ['is past its 30-second limit: the stop logs that the next step was not read', Infinity, 'workflow:next: the next step was not read (node was still running after 30000ms)'],
  ] as const) {
    test(`a stop's program that ${what}`, async ($, on) => {
      const w = mkWorld(on, { next: PRINTS, runTakes: (argv: string[]) => (isRun(argv, NEXT) ? ms : 0) })
      await managerStop($, w, REPLY)
      await printed(w)
      expect(nextLogs(w)).toEqual([line])
      expect(w.elapsed()).toBe(Math.min(ms, 30_000))
    })
  }
})

describe('workflow:next: the open issues a prompt counts', () => {
  test('case 18: a stop that heard five open issues: it keeps them with the repo\'s root, and the next prompt\'s program is handed those five, so nothing of that prompt asks GitHub', async ($, on) => {
    const w = mkWorld(on, { next: HEARS })
    await stopped($, w)
    expect(w.store.get(OPEN_ISSUES)).toEqual({ root: REPO, open: FIVE })
    expect(saysNext(await prompt($), FROM_FIVE)).toBe(true)
    expect(nextRequests(w)).toEqual([{ folder: null }, { folder: null, open: FIVE }])
    expect(w.ghCalls()).toEqual([])
  })

  for (const [what, heard] of [
    ['with no stop yet', []],
    ['whose last stop GitHub did not answer, though the one before it heard five', [nextAnswer(LINE, FIVE), PRINTS]],
    ['whose last stop\'s program failed, though the one before it heard five', [nextAnswer(LINE, FIVE), FAILS]],
  ] as const) {
    test(`case 19: a chat ${what}: the prompt's program is told that nothing was heard, never left to ask, and its line comes`, async ($, on) => {
      const answers = [...heard]
      const w = mkWorld(on, { next: (request: any) => ('open' in request ? PRINTS : answers.shift()) })
      for (const _ of heard) await stopped($, w)
      expect(saysNext(await prompt($))).toBe(true)
      expect(nextRequests(w).at(-1)).toEqual({ folder: null, open: null })
    })
  }

  test('case 20: a stop whose question to GitHub is slow: the stop is over and his next message is read without it; once the answer is there the line is printed once, and the message after counts by it', async ($, on) => {
    const github = gate()
    const w = mkWorld(on, { next: HEARS, holds: (what: any) => (isRun(what, NEXT) && !('open' in requestOf(what.at(-1))) ? github.out : undefined) })
    await managerStop($, w, REPLY)
    await until(() => nextRequests(w).length > 0)
    // Claude Code would hold his message back while a run is going.
    expect(w.runsGoing).toEqual([])
    expect(saysNext(await prompt($))).toBe(true)
    expect(nextLogs(w)).toEqual([])
    const kept = w.stored(OPEN_ISSUES)
    github.open()
    await Promise.all([kept, printed(w)])
    expect(saysNext(await prompt($), FROM_FIVE)).toBe(true)
    expect(nextRequests(w).at(-1)).toEqual({ folder: null, open: FIVE })
    expect(nextLogs(w)).toEqual([LINE])
  })

  /** A world whose stops' runs are each held at a gate of its own, `let(i)` the i-th's, and answered with `answers` in the order they are let go. */
  const mkSlowStops = (on: any, ...answers: any[]) => {
    const gates = answers.map(() => gate())
    let runs = 0
    const w = mkWorld(on, { next: () => answers.shift(), holds: (what: any) => (isRun(what, NEXT) ? gates[runs++].out : undefined) })
    const asked = (n: number) => until(() => nextRequests(w).length === n)
    return { w, asked, letGo: (i: number) => gates[i].open() }
  }
  const NEWER = 'Next: push (1 commit), then release'
  const ONE = { repo: 'acme/repo', numbers: [30], high: [] }

  for (const [what, older] of [['answers', nextAnswer(LINE, FIVE)], ['fails', FAILS]] as const) {
    test(`a stop whose run ${what} after a newer stop's did: its list is not kept and the owner reads the newer line alone`, async ($, on) => {
      const { w, asked, letGo } = mkSlowStops(on, nextAnswer(NEWER, ONE), older)
      for (const n of [1, 2]) {
        await managerStop($, w, REPLY)
        await asked(n)
      }
      letGo(1)
      await printed(w)
      letGo(0)
      await turns(20)
      expect(w.store.get(OPEN_ISSUES)).toEqual({ root: REPO, open: ONE })
      expect(nextLogs(w)).toEqual([NEWER])
    })
  }

  test('a stop another plugin sends back, continued while GitHub still has its question: what it heard is kept and its line comes', async ($, on) => {
    const { w, asked, letGo } = mkSlowStops(on, nextAnswer(LINE, FIVE))
    await managerStop($, w, REPLY)
    await asked(1)
    await managerStop($, w, REPLY, true)
    letGo(0)
    await printed(w)
    expect(w.store.get(OPEN_ISSUES)).toEqual({ root: REPO, open: FIVE })
    expect(nextLogs(w)).toEqual([LINE])
  })
})

describe('workflow:next: the repo the line is read in', () => {
  const OTHER = '/w/other'
  // SID holding other's work folder, whose plan holds one building batch.
  const THEIRS = planFile(OTHER, planBatch('their batch names', 'building', planIssue(7, 'acme/other')))
  const nextRuns = (w: any) => w.runs('/workflow/ship/next.js').map((c: any, i: number) => ({ cwd: c.init.cwd, folder: nextRequests(w)[i].folder }))

  test('the chat holding other\'s folder, its project a repo that has not opted in: the prompt\'s entry and the stop\'s line, each read in other with its folder', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, repos: { [REPO]: null, [OTHER]: OPTED_IN }, files: THEIRS })
    expect(saysNext(await prompt($))).toBe(true)
    await managerStop($, w, REPLY)
    await printed(w)
    expect(nextLogs(w)).toEqual([LINE])
    expect(nextRuns(w)).toEqual([{ cwd: OTHER, folder: workFolder(OTHER) }, { cwd: OTHER, folder: workFolder(OTHER) }])
  })

  test('the chat holding other\'s folder, its project an opted-in repo: the line is read in other, never in the project\'s repo', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN }, files: THEIRS })
    await prompt($)
    await stopped($, w)
    expect(nextRuns(w).map((r: any) => r.cwd)).toEqual([OTHER, OTHER])
  })

  test('case 19: a last stop in other, which heard five there, the chat\'s next message in its project\'s repo: the program there is handed none of them', async ($, on) => {
    const w = mkWorld(on, { next: HEARS, repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN }, files: THEIRS })
    await stopped($, w)
    expect(w.store.get(OPEN_ISSUES)).toEqual({ root: OTHER, open: FIVE })
    // The chat gave other's folder back.
    w.files.delete(WORK_MARKER)
    expect(saysNext(await prompt($))).toBe(true)
    expect(nextRuns(w).at(-1)).toEqual({ cwd: REPO, folder: null })
    expect(nextRequests(w).at(-1).open).toBeNull()
  })

  test('a chat holding no folder in an opted-in repo: the line is read in the project\'s repo, handed no folder', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS })
    await prompt($)
    await stopped($, w)
    expect(nextRuns(w)).toEqual([{ cwd: REPO, folder: null }, { cwd: REPO, folder: null }])
  })
})

describe('workflow:next: nothing added', () => {
  test('nothing pending, the program answering no line: no context entry and no stop line', async ($, on) => {
    const w = mkWorld(on)
    expect(nextEntries(await prompt($))).toEqual([])
    await stopped($, w)
    await turns(20)
    expect(nextLogs(w)).toEqual([])
  })

  test('a repo not opted in: no context entry, no stop line and no run of the program', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS, repos: { [REPO]: OPTED_OUT } })
    expect(nextEntries(await prompt($))).toEqual([])
    await managerStop($, w, REPLY)
    await turns(20)
    expect(nextLogs(w)).toEqual([])
    expect(w.runs('/workflow/ship/next.js')).toEqual([])
  })

  test('a stop already continued: no stop line', async ($, on) => {
    const w = mkWorld(on, { next: PRINTS })
    await managerStop($, w, REPLY, true)
    await turns(20)
    expect(nextLogs(w)).toEqual([])
  })
})
