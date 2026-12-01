// classic.Stop through the hooks module: workflow:batch sends the manager back once when its final reply
// (`last_assistant_message`) does not hold the plan's `[Batch N/M]` line anywhere, its block naming the line.
// A stop already continued (stop_hook_active), a plan with every batch parked and a stop with no final
// message pass. The plan's rules on their own: test/hooks/batch.test.js.

import { test, expect, describe } from 'claude-code/testing'
import { mkWorld, managerStop, blockOf, planFile, planBatch, planIssue, REPO } from '../lib/mod-world.ts'

// Batch 1 of two is not parked, so the line is [Batch 1/2].
const WORKING = planFile(REPO, planBatch('first', false, planIssue(12)), planBatch('second', false, planIssue(14)))
const REPLY = 'Parked #12 at qa; the verifier runs next.'

describe('classic.Stop: workflow:batch', () => {
  for (const [what, reply] of [['without the line', REPLY], ['holding another batch\'s line', `[Batch 2/2]\n${REPLY}`]]) {
    test(`a final reply ${what}: the stop is blocked, the block naming [Batch 1/2]`, async ($, on) => {
      const w = mkWorld(on, { files: WORKING })
      const block = blockOf(await managerStop($, w, reply))
      expect(block).toContain('workflow:batch')
      expect(block).toContain('[Batch 1/2]')
    })
  }

  test('the stop it continued, stop_hook_active true, the line still missing: it passes', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    expect(blockOf(await managerStop($, w, REPLY))).toContain('[Batch 1/2]')
    expect(blockOf(await managerStop($, w, REPLY, true))).toBeNull()
  })

  test('the line anywhere in the final reply, mid-line below the top: it passes', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    expect(blockOf(await managerStop($, w, `Done.\n\nThe queue: [Batch 1/2] holds #12.\n${REPLY}`))).toBeNull()
  })

  for (const [what, files] of [['every batch parked', planFile(REPO, planBatch('first', true, planIssue(12)), planBatch('second', true, planIssue(14)))], ['no plan file', {}]] as const) {
    test(`${what}: a reply with no line passes`, async ($, on) => {
      const w = mkWorld(on, { files })
      expect(blockOf(await managerStop($, w, REPLY))).toBeNull()
    })
  }

  test('a stop with no final message: it passes', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    expect(blockOf(await managerStop($, w))).toBeNull()
  })
})
