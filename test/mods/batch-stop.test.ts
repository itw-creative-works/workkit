// classic.Stop through the hooks module: workflow:batch notes a final reply (`last_assistant_message`) that does not
// hold the plan's `[Batch N/M • <status>]` line, as the plan reads at the stop: one owner line, the same line in the
// session's stop-notes key, never a block. A stop already continued (stop_hook_active), an empty plan and a stop with
// no final message note nothing. The plan's rules on their own: test/hooks/batch.test.js.

import { test, expect, describe } from 'claude-code/testing'
import { mkWorld, managerStop, blockOf, planFile, planBatch, planIssue, stopNotesKey, REPO } from '../lib/mod-world.ts'

// A complete batch, a building one and a waiting one: the line is [Batch 2/3 • building].
const WORKING = planFile(REPO, planBatch('done', 'complete', planIssue(9)), planBatch('first', 'building', planIssue(12)), planBatch('second', 'waiting', planIssue(14)))
const REPLY = 'Parked #12 at qa; the verifier runs next.'
const NOTES = stopNotesKey()
const note = (line: string) => `workflow:batch: the reply did not hold ${line}, the plan's line at this stop.`
const batchLines = (w: any) => w.logs.filter((l: string) => l.startsWith('workflow:batch:'))

describe('classic.Stop: workflow:batch, the note', () => {
  test('a plan at [Batch 2/3 • building] and a final reply without it: no block, the note logged, stop-notes holding it', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    const r = await managerStop($, w, REPLY)
    expect(blockOf(r)).toBeNull()
    expect(batchLines(w)).toEqual([note('[Batch 2/3 • building]')])
    expect(w.store.get(NOTES)).toEqual([note('[Batch 2/3 • building]')])
  })

  // A park in the same turn moved the plan on: the note names the plan's line at the stop, as any other miss.
  test('a reply holding [Batch 4/8 • building] while the plan at the stop reads [Batch 5/8 • building]: the note naming [Batch 5/8 • building]', async ($, on) => {
    const done = [1, 2, 3, 4].map((n) => planBatch(`done ${n}`, 'complete', planIssue(n)))
    const rest = [6, 7, 8].map((n) => planBatch(`later ${n}`, 'waiting', planIssue(n)))
    const w = mkWorld(on, { files: planFile(REPO, ...done, planBatch('fifth', 'building', planIssue(5)), ...rest) })
    expect(blockOf(await managerStop($, w, `[Batch 4/8 • building]\n${REPLY}`))).toBeNull()
    expect(batchLines(w)).toEqual([note('[Batch 5/8 • building]')])
    expect(w.store.get(NOTES)).toEqual([note('[Batch 5/8 • building]')])
  })

  test('a reply holding the line without its bullet, [Batch 2/3 building]: the note naming [Batch 2/3 • building]', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    await managerStop($, w, `[Batch 2/3 building]\n${REPLY}`)
    expect(batchLines(w)).toEqual([note('[Batch 2/3 • building]')])
  })

  test('three batches all complete and a reply without the line: the note naming [Batch 3/3 • complete]', async ($, on) => {
    const done = planFile(REPO, planBatch('first', 'complete', planIssue(12)), planBatch('second', 'complete', planIssue(14)), planBatch('third', 'complete', planIssue(15)))
    const w = mkWorld(on, { files: done })
    await managerStop($, w, REPLY)
    expect(batchLines(w)).toEqual([note('[Batch 3/3 • complete]')])
  })
})

describe('classic.Stop: workflow:batch, no note', () => {
  for (const [what, files, reply, active] of [
    ['a reply holding the plan\'s line', WORKING, `[Batch 2/3 • building]\n${REPLY}`, false],
    ['the line mid-line below the top of the reply', WORKING, `Done.\n\nThe queue: [Batch 2/3 • building] holds #12.\n${REPLY}`, false],
    ['no plan file, the empty plan', {}, REPLY, false],
    ['a stop with no final message', WORKING, undefined, false],
    ['stop_hook_active true, the line missing', WORKING, REPLY, true],
  ] as const) {
    test(`${what}: no note, no owner line, no block`, async ($, on) => {
      const w = mkWorld(on, { files })
      const r = await managerStop($, w, reply, active)
      expect(blockOf(r)).toBeNull()
      expect(batchLines(w)).toEqual([])
      expect(w.store.has(NOTES)).toBe(false)
    })
  }
})
