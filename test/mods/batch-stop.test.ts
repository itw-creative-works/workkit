// classic.Stop through the hooks module: workflow:batch sends the manager back once when its final reply
// (`last_assistant_message`) does not hold the plan's `[Batch N/M <status>]` line anywhere, its block naming the line,
// a plan whose every batch is complete included. A stop already continued (stop_hook_active), an empty plan and a
// stop with no final message pass. The plan's rules on their own: test/hooks/batch.test.js.

import { test, expect, describe } from 'claude-code/testing'
import { mkWorld, managerStop, blockOf, planFile, planBatch, planIssue, REPO } from '../lib/mod-world.ts'

// Batch 1 of two is waiting and batch 2 building, so the line is batch 2's: [Batch 2/2 building].
const WORKING = planFile(REPO, planBatch('first', 'waiting', planIssue(12)), planBatch('second', 'building', planIssue(14)))
const REPLY = 'Parked #14 at qa; the verifier runs next.'

describe('classic.Stop: workflow:batch', () => {
  for (const [what, reply] of [['without the line', REPLY], ['holding only the waiting batch\'s line, [Batch 1/2 waiting]', `[Batch 1/2 waiting]\n${REPLY}`]]) {
    test(`batch 1 waiting and batch 2 building, a final reply ${what}: the stop is blocked, the block naming [Batch 2/2 building]`, async ($, on) => {
      const w = mkWorld(on, { files: WORKING })
      const block = blockOf(await managerStop($, w, reply))
      expect(block).toContain('workflow:batch')
      expect(block).toContain('[Batch 2/2 building]')
    })
  }

  test('batch 1 waiting and batch 2 building, a reply holding [Batch 2/2 building]: it passes', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    expect(blockOf(await managerStop($, w, `[Batch 2/2 building]\n${REPLY}`))).toBeNull()
  })

  test('the stop it continued, stop_hook_active true, the line still missing: it passes', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    expect(blockOf(await managerStop($, w, REPLY))).toContain('[Batch 2/2 building]')
    expect(blockOf(await managerStop($, w, REPLY, true))).toBeNull()
  })

  test('the line anywhere in the final reply, mid-line below the top: it passes', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    expect(blockOf(await managerStop($, w, `Done.\n\nThe queue: [Batch 2/2 building] holds #14.\n${REPLY}`))).toBeNull()
  })

  test('three batches all complete, a reply without the line: the stop is blocked once, the block naming [Batch 3/3 complete]', async ($, on) => {
    const done = planFile(REPO, planBatch('first', 'complete', planIssue(12)), planBatch('second', 'complete', planIssue(14)), planBatch('third', 'complete', planIssue(15)))
    const w = mkWorld(on, { files: done })
    expect(blockOf(await managerStop($, w, REPLY))).toContain('[Batch 3/3 complete]')
    expect(blockOf(await managerStop($, w, REPLY, true)), 'the stop it continued').toBeNull()
  })

  test('no plan file, the empty plan: a reply with no line passes', async ($, on) => {
    const w = mkWorld(on, { files: {} })
    expect(blockOf(await managerStop($, w, REPLY))).toBeNull()
  })

  test('a stop with no final message: it passes', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    expect(blockOf(await managerStop($, w))).toBeNull()
  })
})
