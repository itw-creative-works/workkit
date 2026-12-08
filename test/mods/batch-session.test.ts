// workflow:batch at a session's edges through the hooks module. classic.SessionStart writes the session's plan
// marker (markers/claude-batch-home/<session>) and runs the kit's program, workflow/batch/feed.js, with `start`
// unless the plan reads and holds no batch, writing the refresh marker with its time when it runs it; each note of
// its answer is one owner line. session.end
// ends the marker and starts no program.
// A repo that has not opted in: no part of the hook runs the program or reads or writes its plan.
// The program's catch-up: test/scripts/batch/feed.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, managerStop, journaledCall, blockOf, planFile, planPath, planBatch, planIssue, BATCH_HOME, BATCH_FRESH, ghEntry, kitLogs,
  feedRequests, feedAnswer, REPO, SID, OPTED_OUT, SESSION_NOW,
} from '../lib/mod-world.ts'

const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO } as any)
const end = ($: any) => $.session.end({ reason: 'other', sessionId: SID, resume: {} } as any)
const prompt = ($: any) => $.classic.UserPromptSubmit({ prompt: 'go on', session_id: SID, cwd: REPO } as any)
const batchLogs = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('workflow:batch'))
// A marker is ended by writing it empty, so an empty one is gone.
const markerText = (w: any) => (w.files.get(BATCH_HOME) ?? '').trim()

const PLAN = planFile(REPO, planBatch('first', 'building', planIssue(12)), planBatch('second', 'waiting', planIssue(14)))

describe('classic.SessionStart: workflow:batch', () => {
  test('a plan holding a batch: the marker holds the repo root of the project root, and the program runs start for the session and that root', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    await start($)
    expect(markerText(w)).toBe(REPO)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO, session: SID }])
  })

  test('a start that runs start: the refresh marker holds the start\'s time, and a prompt inside ten minutes of it starts no run', async ($, on) => {
    const w = mkWorld(on, { now: SESSION_NOW, files: PLAN })
    await start($)
    expect(Number((w.files.get(BATCH_FRESH) ?? '').trim()), 'the refresh marker').toBe(SESSION_NOW)
    await prompt($)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO, session: SID }])
  })

  test('a plan holding no batch: the marker is written and the program is not run', async ($, on) => {
    const w = mkWorld(on, { files: planFile(REPO) })
    await start($)
    expect(markerText(w)).toBe(REPO)
    expect(feedRequests(w)).toEqual([])
  })

  test('no plan file, the empty plan: the marker is written and the program is not run', async ($, on) => {
    const w = mkWorld(on)
    await start($)
    expect(markerText(w)).toBe(REPO)
    expect(feedRequests(w)).toEqual([])
  })

  test('a plan file that is not a plan: the program still runs start, to say why', async ($, on) => {
    const w = mkWorld(on, { files: { [planPath(REPO)]: '{ "batches": [\n' } })
    await start($)
    expect(markerText(w)).toBe(REPO)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO, session: SID }])
  })

  test('an answer carrying two notes: one owner line each, workflow:batch: and the note', async ($, on) => {
    const notes = [
      'GitHub could not be read for repo#12; its batch stays as it is. If the issue is gone: workkit batch remove acme/repo#12',
      'GitHub could not be read for repo#14; its batch stays as it is. If the issue is gone: workkit batch remove acme/repo#14',
    ]
    const w = mkWorld(on, { files: PLAN, feed: { start: feedAnswer({ notes }) } })
    await start($)
    expect(batchLogs(w)).toEqual([
      'workflow:batch: GitHub could not be read for repo#12; its batch stays as it is. If the issue is gone: workkit batch remove acme/repo#12',
      'workflow:batch: GitHub could not be read for repo#14; its batch stays as it is. If the issue is gone: workkit batch remove acme/repo#14',
    ])
  })

  test('an answer with no notes: no workflow:batch line', async ($, on) => {
    const w = mkWorld(on, { files: PLAN, feed: { start: feedAnswer({}) } })
    await start($)
    expect(batchLogs(w)).toEqual([])
  })
})

describe('session.end: workflow:batch', () => {
  test('the marker is ended and no program is started', async ($, on) => {
    const w = mkWorld(on, { files: { [BATCH_HOME]: `${REPO}\n`, ...PLAN } })
    await end($)
    expect(markerText(w)).toBe('')
    // The opt-in gate's git read is the one start.
    expect(w.calls.filter((c: any) => c.argv[0] !== 'git')).toEqual([])
    expect(w.files.get(planPath(REPO))).toBe(PLAN[planPath(REPO)])
  })
})

describe('workflow:batch in a repo that has not opted in', () => {
  test('start, a prompt, a claim, a stop and the end: the program never runs, its plan is never read or written, no marker names it, no line and no block', async ($, on) => {
    const plan = planFile(REPO, planBatch('first', 'building', planIssue(12)))
    const w = mkWorld(on, { repos: { [REPO]: OPTED_OUT }, files: plan })
    await start($)
    const asked = await prompt($)
    await journaledCall($, w, ghEntry({ numbers: [20], add: ['status:building'] }))
    const stopped = await managerStop($, w, 'Parked #12 at qa.')
    await end($)
    expect(feedRequests(w)).toEqual([])
    expect(w.fsOps.filter((o: any) => o.path === planPath(REPO))).toEqual([])
    expect(markerText(w)).toBe('')
    expect(w.files.get(planPath(REPO))).toBe(plan[planPath(REPO)])
    expect((asked?.additionalContext ?? []).filter((c: string) => c.startsWith('workkit batch:'))).toEqual([])
    expect(blockOf(stopped)).toBeNull()
  })
})
