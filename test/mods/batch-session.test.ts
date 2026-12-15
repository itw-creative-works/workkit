// workflow:batch at a session's edges through the hooks module. classic.SessionStart writes the session's plan
// marker (markers/claude-batch-home/<session>) and nothing else: it runs no program and writes no refresh marker,
// since the first prompt's refresh catches the plan up (test/mods/batch-prompt.test.ts). session.end
// ends the marker and starts no program.
// A repo that has not opted in: no part of the hook runs the program or reads or writes its plan.
// The program's catch-up: test/scripts/batch/feed.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, managerStop, journaledCall, blockOf, planBatch, planIssue, ghEntry,
  feedRequests, REPO, SID, OPTED_OUT,
} from '../lib/mod-world.ts'
import { planFile, planPath, BATCH_HOME, BATCH_FRESH } from '../lib/mod-batch.ts'

const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO } as any)
const end = ($: any) => $.session.end({ reason: 'other', sessionId: SID, resume: {} } as any)
const prompt = ($: any) => $.classic.UserPromptSubmit({ prompt: 'go on', session_id: SID, cwd: REPO } as any)
// A marker is ended by writing it empty, so an empty one is gone.
const markerText = (w: any) => (w.files.get(BATCH_HOME) ?? '').trim()

const PLAN = planFile(REPO, planBatch('first', 'building', planIssue(12)), planBatch('second', 'waiting', planIssue(14)))

describe('classic.SessionStart: workflow:batch', () => {
  test('a plan holding a batch: the marker holds the repo root of the project root, no program runs and no refresh marker is written', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    await start($)
    expect(markerText(w)).toBe(REPO)
    expect(feedRequests(w)).toEqual([])
    expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path === BATCH_FRESH)).toEqual([])
  })

  test('a plan file that is not a plan: the marker is written and no program runs', async ($, on) => {
    const w = mkWorld(on, { files: { [planPath(REPO)]: '{ "batches": [\n' } })
    await start($)
    expect(markerText(w)).toBe(REPO)
    expect(feedRequests(w)).toEqual([])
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
