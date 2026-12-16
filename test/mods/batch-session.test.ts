// workflow:batch at a session's edges through the hooks module. classic.SessionStart runs no batch program and
// writes no refresh marker, since the first prompt's refresh catches the plan up (test/mods/batch-prompt.test.ts);
// session.end starts no batch program. The work folder's take and release: test/mods/work-hook.test.ts.
// A repo that has not opted in: no part of the hook runs the program or reads or writes its plan.
// The program's catch-up: test/scripts/batch/feed.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, managerStop, journaledCall, blockOf, planBatch, planIssue, ghEntry,
  feedRequests, REPO, SID, OPTED_OUT,
} from '../lib/mod-world.ts'
import { planFile, planPath, heldFolder, workFolder, WORK_MARKER, BATCH_FRESH } from '../lib/mod-batch.ts'

const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO } as any)
const end = ($: any) => $.session.end({ reason: 'other', sessionId: SID, resume: {} } as any)
const prompt = ($: any) => $.classic.UserPromptSubmit({ prompt: 'go on', session_id: SID, cwd: REPO } as any)

const PLAN = planFile(REPO, planBatch('first', 'building', planIssue(12)), planBatch('second', 'waiting', planIssue(14)))

describe('classic.SessionStart: workflow:batch', () => {
  test('a held work folder whose plan holds a batch: no batch program runs and no refresh marker is written', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    await start($)
    expect(feedRequests(w)).toEqual([])
    expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path === BATCH_FRESH)).toEqual([])
  })

  test('a held work folder whose plan file is not a plan: no batch program runs', async ($, on) => {
    const w = mkWorld(on, { files: { ...heldFolder(REPO), [planPath(REPO)]: '{ "batches": [\n' } })
    await start($)
    expect(feedRequests(w)).toEqual([])
  })
})

describe('session.end: workflow:batch', () => {
  test('no batch program is started and the plan is as it was', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    await end($)
    expect(feedRequests(w)).toEqual([])
    expect(w.files.get(planPath(REPO))).toBe(PLAN[planPath(REPO)])
  })
})

describe('workflow:batch in a repo that has not opted in', () => {
  test('start, a prompt, a claim, a stop and the end: the program never runs, its plan is never read or written, no work marker names it, no line and no block', async ($, on) => {
    const plan = { [`${workFolder(REPO)}/session.md`]: '# Session\n', [planPath(REPO)]: JSON.stringify({ batches: [planBatch('first', 'building', planIssue(12))] }, null, 2) }
    const w = mkWorld(on, { repos: { [REPO]: OPTED_OUT }, files: plan })
    await start($)
    const asked = await prompt($)
    await journaledCall($, w, ghEntry({ numbers: [20], add: ['status:building'] }))
    const stopped = await managerStop($, w, 'Parked #12 at qa.')
    await end($)
    expect(feedRequests(w)).toEqual([])
    expect(w.fsOps.filter((o: any) => o.path === planPath(REPO))).toEqual([])
    expect(w.files.has(WORK_MARKER)).toBe(false)
    expect(w.files.get(planPath(REPO))).toBe(plan[planPath(REPO)])
    expect((asked?.additionalContext ?? []).filter((c: string) => c.startsWith('workkit batch:'))).toEqual([])
    expect(blockOf(stopped)).toBeNull()
  })
})
