// classic.Stop through the hooks module: workflow:batch notes a final reply (`last_assistant_message`) that does not
// hold the plan's ``**[<work> • Batch N/M • <name> • `<status>`]**`` line, as the plan reads at the stop: one owner line, the same line
// in the session's stop-notes key, never a block. A stop already continued (stop_hook_active), an empty plan and a stop
// with no final message note nothing. The plan's rules on their own: test/hooks/batch.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, managerStop, blockOf, planBatch, planIssue, stopNotesKey, feedRequests, WORLD, REPO, SID, OPTED_IN } from '../lib/mod-world.ts'
import { planFile, heldFolder, workFolder, batchList, BATCH_LIST } from '../lib/mod-batch.ts'

// A complete batch, a building one and a waiting one in the work folder harness: the line is batch 2's.
const WORKING = planFile(REPO, planBatch('done', 'complete', planIssue(9)), planBatch('batch names and ids', 'building', planIssue(12)), planBatch('second', 'waiting', planIssue(14)))
const LINE = '**[harness • Batch 2/3 • batch names and ids • `building`]**'
const REPLY = 'Parked #12 at qa; the verifier runs next.'
const NOTES = stopNotesKey()
const note = (line: string) => `workflow:batch: the reply did not hold ${line}, the plan's line at this stop.`
const batchLines = (w: any) => w.logs.filter((l: string) => l.startsWith('workflow:batch:'))

describe('classic.Stop: workflow:batch, the note', () => {
  test('a plan at batch 2 building and a final reply without its line: no block, the note logged, stop-notes holding it', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    const r = await managerStop($, w, REPLY)
    expect(blockOf(r)).toBeNull()
    expect(batchLines(w)).toEqual([note(LINE)])
    expect(w.store.get(NOTES)).toEqual([note(LINE)])
  })

  // A park in the same turn moved the plan on: the note names the plan's line at the stop, as any other miss.
  test('a reply holding batch 4\'s line while the plan at the stop reads batch 5 building: the note naming batch 5\'s line', async ($, on) => {
    const done = [1, 2, 3, 4].map((n) => planBatch(`done ${n}`, 'complete', planIssue(n)))
    const rest = [6, 7, 8].map((n) => planBatch(`later ${n}`, 'waiting', planIssue(n)))
    const w = mkWorld(on, { files: planFile(REPO, ...done, planBatch('fifth', 'building', planIssue(5)), ...rest) })
    expect(blockOf(await managerStop($, w, `**[harness • Batch 4/8 • done 4 • \`building\`]**\n${REPLY}`))).toBeNull()
    expect(batchLines(w)).toEqual([note('**[harness • Batch 5/8 • fifth • `building`]**')])
    expect(w.store.get(NOTES)).toEqual([note('**[harness • Batch 5/8 • fifth • `building`]**')])
  })

  test('a reply holding the line without its last bullet: the note naming the plan\'s line', async ($, on) => {
    const w = mkWorld(on, { files: WORKING })
    await managerStop($, w, `**[harness • Batch 2/3 • batch names and ids \`building\`]**\n${REPLY}`)
    expect(batchLines(w)).toEqual([note(LINE)])
  })

  test('three batches all complete and a reply without the line: the note naming **[harness • Batch 3/3 • third • `complete`]**', async ($, on) => {
    const done = planFile(REPO, planBatch('first', 'complete', planIssue(12)), planBatch('second', 'complete', planIssue(14)), planBatch('third', 'complete', planIssue(15)))
    const w = mkWorld(on, { files: done })
    await managerStop($, w, REPLY)
    expect(batchLines(w)).toEqual([note('**[harness • Batch 3/3 • third • `complete`]**')])
  })
})

describe('classic.Stop: workflow:batch, the session\'s list', () => {
  const A = { id: 'ua', ...planBatch('a', 'waiting', planIssue(1)) }
  const B = { id: 'ub', ...planBatch('b', 'waiting', planIssue(2)) }
  const C = { id: 'uc', ...planBatch('c', 'waiting', planIssue(3)) }

  test('a, b, c listed, the plan at the stop c building, a, b, and a reply without the line: the note, and the feed is told the line printed 1 for c', async ($, on) => {
    const w = mkWorld(on, { files: { ...planFile(REPO, { ...C, status: 'building' }, A, B), [BATCH_LIST]: batchList(REPO, A, B, C) } })
    await managerStop($, w, REPLY)
    expect(batchLines(w)).toEqual([note('**[harness • Batch 1/3 • c • `building`]**')])
    expect(feedRequests(w)).toEqual([{ op: 'line', folder: workFolder(REPO), session: SID, n: 1, id: 'uc' }])
  })

  test('the same plan and list, and a reply holding the line: no note, and the feed is told all the same', async ($, on) => {
    const w = mkWorld(on, { files: { ...planFile(REPO, { ...C, status: 'building' }, A, B), [BATCH_LIST]: batchList(REPO, A, B, C) } })
    await managerStop($, w, `**[harness • Batch 1/3 • c • \`building\`]**\n${REPLY}`)
    expect(batchLines(w)).toEqual([])
    expect(feedRequests(w)).toEqual([{ op: 'line', folder: workFolder(REPO), session: SID, n: 1, id: 'uc' }])
  })

  test('a, b, c listed and the line naming a under its own number 1: the feed is not run', async ($, on) => {
    const w = mkWorld(on, { files: { ...planFile(REPO, { ...A, status: 'building' }, B, C), [BATCH_LIST]: batchList(REPO, A, B, C) } })
    await managerStop($, w, REPLY)
    expect(batchLines(w)).toEqual([note('**[harness • Batch 1/3 • a • `building`]**')])
    expect(feedRequests(w)).toEqual([])
  })
})

describe('classic.Stop: workflow:batch, the held folder\'s repo', () => {
  test('the chat holding other\'s work folder, its project a repo that has not opted in: the note naming other\'s plan\'s line', async ($, on) => {
    const OTHER = `${WORLD}/other`
    const w = mkWorld(on, { repos: { [REPO]: null, [OTHER]: OPTED_IN }, files: planFile(OTHER, planBatch('their batch names', 'building', planIssue(7, 'acme/other'))) })
    await managerStop($, w, REPLY)
    expect(batchLines(w)).toEqual([note('**[harness • Batch 1/1 • their batch names • `building`]**')])
  })
})

describe('classic.Stop: workflow:batch, no note', () => {
  for (const [what, files, reply, active] of [
    ['a reply holding the plan\'s line', WORKING, `${LINE}\n${REPLY}`, false],
    ['the line mid-line below the top of the reply', WORKING, `Done.\n\nThe queue: ${LINE} holds #12.\n${REPLY}`, false],
    ['no plan file, the empty plan', heldFolder(REPO), REPLY, false],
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
