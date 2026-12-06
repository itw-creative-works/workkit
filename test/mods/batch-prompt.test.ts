// classic.UserPromptSubmit through the hooks module: workflow:batch adds the plan's context line as the last context
// entry: the batch in hand, its direction by status, the next batch, and the [Batch N/M • <status>] instruction, read
// from .workkit/agents/batch.json at each prompt and the same for every session of the repo. With every batch complete,
// the entry asks for a suggestion and starts nothing; an empty plan has no entry. A prompt also runs `start`, waited for up to 8 seconds, when the plan holds a batch and the refresh marker
// is absent or more than ten minutes old. The plan's rules on their own: test/hooks/batch.test.js.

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
  planBatch('first', 'building', planIssue(12), planIssue(13)),
  planBatch('second', 'waiting', planIssue(14)),
  planBatch('third', 'waiting', planIssue(15)),
]
const TAIL = 'on its own line at the top of your reply, under the stamp line when your output style opens with one.'
const SUGGEST = 'Unless the owner\'s message gives work, suggest the next step and start none of it: a ship of what is parked, then the next batch you propose from the open issues, triaged, specced and grouped on the owner\'s word.'
const FIRST_OF_THREE = `workkit batch: [Batch 1/3 • building] first: repo#12, repo#13. It is the batch in hand: build its issues in parallel groups and park them together. Next: [Batch 2/3 • waiting] second: repo#14. Put [Batch 1/3 • building] ${TAIL}`
const FIRST_COMPLETE = planFile(REPO, planBatch('first', 'complete', planIssue(12), planIssue(13)), ...THREE.slice(1))
const SECOND_OF_THREE = `workkit batch: [Batch 2/3 • waiting] second: repo#14. It waits for the owner's go (workkit batch go 2): build none of it before then. Next: [Batch 3/3 • waiting] third: repo#15. Put [Batch 2/3 • waiting] ${TAIL}`

describe('classic.UserPromptSubmit: workflow:batch', () => {
  test('a plan of three batches, the first building: the last context is the [Batch 1/3 • building] line, naming the batch, its direction and [Batch 2/3 • waiting] next', async ($, on) => {
    mkWorld(on, { model: MODELS.fable, files: planFile(REPO, ...THREE) })
    const all = contexts(await prompt($))
    expect(all.length).toBeGreaterThan(1)
    expect(all[all.length - 1]).toBe(FIRST_OF_THREE)
  })

  test('batch 1 complete: the line is [Batch 2/3 • waiting], which waits for the go, naming [Batch 3/3 • waiting] next', async ($, on) => {
    mkWorld(on, { files: FIRST_COMPLETE })
    expect(batchLines(await prompt($))).toEqual([SECOND_OF_THREE])
  })

  test('no plan file: no batch context, no run started and no refresh marker written', async ($, on) => {
    const w = mkWorld(on, { now: NOW })
    expect(batchLines(await prompt($))).toEqual([])
    expect(feedRequests(w)).toEqual([])
    expect(freshWrites(w)).toEqual([])
  })

  test('every batch complete, the refresh marker eleven minutes old: one start run, and the context is the every-batch-complete line', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, planBatch('first', 'complete', planIssue(12)), planBatch('second', 'complete', planIssue(14))), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
    })
    expect(batchLines(await prompt($))).toEqual([`workkit batch: [Batch 2/2 • complete] second: repo#14. Every batch of the plan is complete. ${SUGGEST} Put [Batch 2/2 • complete] ${TAIL}`])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO }])
  })

  test('the plan file rewritten between two prompts: the second prompt\'s line is the new file\'s', async ($, on) => {
    const w = mkWorld(on, { files: planFile(REPO, ...THREE) })
    expect(batchLines(await prompt($)), 'the first prompt').toEqual([FIRST_OF_THREE])
    const rewritten = planFile(REPO, planBatch('first', 'complete', planIssue(12), planIssue(13)), ...THREE.slice(1), planBatch('fourth', 'waiting', planIssue(16)))
    w.files.set(planPath(REPO), rewritten[planPath(REPO)])
    expect(batchLines(await prompt($)), 'the second prompt').toEqual([`workkit batch: [Batch 2/4 • waiting] second: repo#14. It waits for the owner's go (workkit batch go 2): build none of it before then. Next: [Batch 3/4 • waiting] third: repo#15. Put [Batch 2/4 • waiting] ${TAIL}`])
  })
})

describe('classic.UserPromptSubmit: workflow:batch, two sessions in one repo', () => {
  for (const session of [SID, 'sess-2']) {
    test(`session ${session}: the same [Batch 1/3 • building] line, its direction and its next batch`, async ($, on) => {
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
      feed: { start: { ...feedAnswer({}), writes: FIRST_COMPLETE } },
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
      files: { ...planFile(REPO, ...THREE), ...planFile(OTHER, planBatch('theirs', 'building', planIssue(7, 'acme/other'))) },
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
