// classic.UserPromptSubmit through the hooks module: workflow:batch adds the plan's context line as the last context
// entry: the batch in hand, the direction, the next batch not parked, and the [Batch N/M] instruction, read from
// .workkit/agents/batch.json at each prompt and the same for every session of the repo. Every batch parked, no line.
// A prompt also runs `start`, waited for up to 8 seconds, when the plan has a batch in hand and the refresh marker is
// absent or more than ten minutes old. The plan's rules on their own: test/hooks/batch.test.js.

import { test, expect, describe } from 'claude-code/testing'
import {
  mkWorld, planFile, planPath, planBatch, planIssue, kitLogs, feedRequests, feedAnswer,
  BATCH_HOME, BATCH_FRESH, REPO, SID, MODELS, OPTED_IN, SESSION_NOW,
} from '../lib/mod-world.ts'

// A prompt that also loads the workkit:feature skill, so the batch line has a context before it.
const prompt = ($: any, session = SID) => $.classic.UserPromptSubmit({ prompt: 'work on #12', session_id: session, cwd: REPO } as any)
const contexts = (r: any): string[] => (Array.isArray(r?.additionalContext) ? r.additionalContext : [])
const batchLines = (r: any) => contexts(r).filter((c) => c.startsWith('workkit batch:'))
const ownerLines = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('workflow:batch'))
const freshWrites = (w: any) => w.fsOps.filter((o: any) => o.op === 'write' && o.path === BATCH_FRESH)
const freshTime = (w: any) => Number((w.files.get(BATCH_FRESH) ?? '').trim())

const NOW = SESSION_NOW
const ELEVEN_MINUTES_AGO = `${NOW - 660000}`
const NINE_MINUTES_AGO = `${NOW - 540000}`

const THREE = [
  planBatch('first', false, planIssue(12), planIssue(13)),
  planBatch('second', false, planIssue(14)),
  planBatch('third', false, planIssue(15)),
]
const FIRST_OF_THREE = 'workkit batch: [Batch 1/3] first: repo#12, repo#13. The plan is the order of your issue work: this batch first, its issues built in parallel groups and parked together; then [Batch 2/3] second: repo#14. Put [Batch 1/3] on its own line at the top of your reply, under the stamp line when your output style opens with one.'
const FIRST_PARKED = planFile(REPO, planBatch('first', true, planIssue(12), planIssue(13)), ...THREE.slice(1))
const SECOND_OF_THREE = 'workkit batch: [Batch 2/3] second: repo#14. The plan is the order of your issue work: this batch first, its issues built in parallel groups and parked together; then [Batch 3/3] third: repo#15. Put [Batch 2/3] on its own line at the top of your reply, under the stamp line when your output style opens with one.'

describe('classic.UserPromptSubmit: workflow:batch', () => {
  test('a plan of three batches none parked: the last context is the [Batch 1/3] line, naming the batch, the direction and [Batch 2/3] next', async ($, on) => {
    mkWorld(on, { model: MODELS.fable, files: planFile(REPO, ...THREE) })
    const all = contexts(await prompt($))
    expect(all.length).toBeGreaterThan(1)
    expect(all[all.length - 1]).toBe(FIRST_OF_THREE)
  })

  test('batch 1 parked: the line is [Batch 2/3], naming [Batch 3/3] next', async ($, on) => {
    mkWorld(on, { files: FIRST_PARKED })
    expect(batchLines(await prompt($))).toEqual([SECOND_OF_THREE])
  })

  test('no plan file: no batch line', async ($, on) => {
    mkWorld(on)
    expect(batchLines(await prompt($))).toEqual([])
  })

  test('every batch parked, the refresh marker eleven minutes old: no batch line, no run started and no marker written', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, planBatch('first', true, planIssue(12)), planBatch('second', true, planIssue(14))), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
    })
    expect(batchLines(await prompt($))).toEqual([])
    expect(feedRequests(w)).toEqual([])
    expect(freshWrites(w)).toEqual([])
  })

  test('the plan file rewritten between two prompts: the second prompt\'s line is the new file\'s', async ($, on) => {
    const w = mkWorld(on, { files: planFile(REPO, ...THREE) })
    expect(batchLines(await prompt($)), 'the first prompt').toEqual([FIRST_OF_THREE])
    const rewritten = planFile(REPO, planBatch('first', true, planIssue(12), planIssue(13)), ...THREE.slice(1), planBatch('fourth', false, planIssue(16)))
    w.files.set(planPath(REPO), rewritten[planPath(REPO)])
    expect(batchLines(await prompt($)), 'the second prompt').toEqual(['workkit batch: [Batch 2/4] second: repo#14. The plan is the order of your issue work: this batch first, its issues built in parallel groups and parked together; then [Batch 3/4] third: repo#15. Put [Batch 2/4] on its own line at the top of your reply, under the stamp line when your output style opens with one.'])
  })
})

describe('classic.UserPromptSubmit: workflow:batch, two sessions in one repo', () => {
  for (const session of [SID, 'sess-2']) {
    test(`session ${session}: the same [Batch 1/3] line, its direction and its next batch`, async ($, on) => {
      mkWorld(on, { sessionId: session, files: planFile(REPO, ...THREE) })
      expect(batchLines(await prompt($, session))).toEqual([FIRST_OF_THREE])
    })
  }
})

describe('classic.UserPromptSubmit: workflow:batch, the refresh', () => {
  test('a refresh marker eleven minutes old: one start run with the 8-second limit, the marker holds the prompt\'s time, and the context is the plan as the run left it', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
      feed: { start: { ...feedAnswer({}), writes: FIRST_PARKED } },
    })
    expect(batchLines(await prompt($))).toEqual([SECOND_OF_THREE])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO }])
    expect(w.runs('/workflow/batch/feed.js')[0].init.timeoutMs, 'the limit').toBe(8000)
    expect(freshTime(w), 'the marker').toBe(NOW)
  })

  test('a second prompt inside ten minutes of the one that started the run: no second run', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: ELEVEN_MINUTES_AGO } })
    await prompt($)
    await prompt($)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO }])
  })

  test('a refresh marker nine minutes old: no run started, and the marker as it was', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: NINE_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    expect(feedRequests(w)).toEqual([])
    expect(freshWrites(w)).toEqual([])
  })

  test('a refresh run that exits non-zero: one owner line that the plan was not updated, carrying the program\'s line, and the context unchanged', async ($, on) => {
    const FAILED = 'batch: EACCES: permission denied, open \'/w/repo/.workkit/agents/batch.json\''
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
      feed: { start: feedAnswer(null, 1, `${FAILED}\n`) },
    })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    expect(ownerLines(w)).toHaveLength(1)
    expect(ownerLines(w)[0]).toContain('the plan was not updated')
    expect(ownerLines(w)[0]).toContain(FAILED)
  })

  test('a refresh run past the 8-second limit: one owner line that the plan was not updated, and the context is the file as it stands', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
      feed: { start: 'timedOut' },
    })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    expect(ownerLines(w)).toEqual(['workflow:batch: the plan was not updated (timed out)'])
  })
})

describe('classic.UserPromptSubmit: workflow:batch, the session\'s project root', () => {
  test('the shell standing in another opted-in repo: the line and the marker are the project root\'s, never the folder\'s', async ($, on) => {
    const OTHER = '/w/other'
    const w = mkWorld(on, {
      cwd: OTHER,
      root: REPO,
      repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN },
      files: { ...planFile(REPO, ...THREE), ...planFile(OTHER, planBatch('theirs', false, planIssue(7, 'acme/other'))) },
    })
    const lines = batchLines(await $.classic.UserPromptSubmit({ prompt: 'go on', session_id: SID, cwd: OTHER } as any))
    expect(lines).toEqual([FIRST_OF_THREE])
    expect(w.files.get(BATCH_HOME)).toBe(`${REPO}\n`)
  })
})

describe('classic.UserPromptSubmit: workflow:batch, the session\'s marker', () => {
  for (const [what, files] of [['no marker on the disk', {}], ['an ended marker', { [BATCH_HOME]: '' }], ['a marker naming another root', { [BATCH_HOME]: '/w/other\n' }]] as const) {
    test(`${what}: the prompt writes the repo root of the session's project root`, async ($, on) => {
      const w = mkWorld(on, { files })
      await prompt($)
      expect(w.files.get(BATCH_HOME)).toBe(`${REPO}\n`)
    })
  }

  test('the marker already right: the prompt writes nothing to it', async ($, on) => {
    const w = mkWorld(on, { files: { [BATCH_HOME]: `${REPO}\n` } })
    await prompt($)
    expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path === BATCH_HOME)).toEqual([])
  })
})
