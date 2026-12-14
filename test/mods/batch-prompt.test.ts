// classic.UserPromptSubmit through the hooks module: workflow:batch adds the plan's context line as the last context
// entry: the batch in hand, its direction by status, and the [Batch N/M • <name> • <status>] instruction, read
// from .workkit/state/batch.json at each prompt and the same for every session of the repo. With every batch complete,
// the entry says so and suggests nothing; an empty plan has no entry. A prompt also runs `start`, waited for up to 8 seconds,
// when the refresh marker is absent or more than ten minutes old, an empty plan's prompt too, so a session's first prompt is its first catch-up. The plan's rules on their own: test/hooks/batch.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, planFile, planPath, planBatch, planIssue, kitLogs, feedRequests, feedAnswer,
  BATCH_HOME, BATCH_FRESH, REPO, SID, MODELS, OPTED_IN, SESSION_NOW,
} from '../lib/mod-world.ts'
import { BATCH_LIST, batchList } from '../lib/mod-fixtures.mjs'

// A prompt that also loads the workkit:feature skill, so the batch line has a context before it.
const prompt = ($: any, session = SID) => $.classic.UserPromptSubmit({ prompt: 'work on #12', session_id: session, cwd: REPO } as any)
const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO } as any)
const contexts = (r: any): string[] => (Array.isArray(r?.additionalContext) ? r.additionalContext : [])
const batchLines = (r: any) => contexts(r).filter((c) => c.startsWith('workkit batch:'))
const ownerLines = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('workflow:batch'))
const freshWrites = (w: any) => w.fsOps.filter((o: any) => o.op === 'write' && o.path === BATCH_FRESH)
const freshTime = (w: any) => Number((w.files.get(BATCH_FRESH) ?? '').trim())

const NOW = SESSION_NOW
const ELEVEN_MINUTES_AGO = `${NOW - 660000}`
const NINE_MINUTES_AGO = `${NOW - 540000}`

/** A batch named `name` carrying `description`, as the plan file holds one. */
const described = (name: string, description: string, status: string, ...issues: any[]) => ({ ...planBatch(name, status, ...issues), description })

// Three batches, each named and described in range, so no naming sentence joins their lines.
const GATES = ['the gate fixes here', 'each gate reads its own marker file'] as const
const DOCS = ['the docs pass here', 'every doc quotes the new batch line'] as const
const CUT = ['the release cut here', 'the release ships with its changelog entry'] as const
const THREE = [
  described(...GATES, 'building', planIssue(12), planIssue(13)),
  described(...DOCS, 'waiting', planIssue(14)),
  described(...CUT, 'waiting', planIssue(15)),
]
const TAIL = 'on its own line at the top of your reply, under the stamp line when your output style opens with one.'
const WAITS = 'It waits for the owner\'s go: write the Spec of each of its issues still at status:inbox, then run workkit batch show and ask for the go (workkit batch go <n>); build none of it before then.'
const FIRST_OF_THREE = `workkit batch: [Batch 1/3 • ${GATES[0]} • building] ${GATES[1]}: repo#12, repo#13. It is the batch in hand: build its issues in parallel groups and park them together. Put [Batch 1/3 • ${GATES[0]} • building] ${TAIL}`
const FIRST_COMPLETE = planFile(REPO, described(...GATES, 'complete', planIssue(12), planIssue(13)), ...THREE.slice(1))
const SECOND_OF_THREE = `workkit batch: [Batch 2/3 • ${DOCS[0]} • waiting] ${DOCS[1]}: repo#14. ${WAITS} Put [Batch 2/3 • ${DOCS[0]} • waiting] ${TAIL}`

describe('classic.UserPromptSubmit: workflow:batch', () => {
  test('a plan of three batches, the first building: the last context is batch 1\'s building line, naming the batch and its direction, with no Next: sentence', async ($, on) => {
    mkWorld(on, { model: MODELS.fable, files: planFile(REPO, ...THREE) })
    const all = contexts(await prompt($))
    expect(all.length).toBeGreaterThan(1)
    expect(all[all.length - 1]).toBe(FIRST_OF_THREE)
  })

  test('batch 1 complete: the line is batch 2\'s, which waits for the go', async ($, on) => {
    mkWorld(on, { files: FIRST_COMPLETE })
    expect(batchLines(await prompt($))).toEqual([SECOND_OF_THREE])
  })

  test('no plan file and a refresh marker eleven minutes old: one start run, the marker holds the prompt\'s time, and no batch context', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { [BATCH_FRESH]: ELEVEN_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO }])
    expect(freshTime(w), 'the marker').toBe(NOW)
  })

  test('every batch complete, the refresh marker eleven minutes old: one start run, and the context is the every-batch-complete line with no suggestion', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, planBatch('first', 'complete', planIssue(12)), planBatch('second', 'complete', planIssue(14))), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
    })
    expect(batchLines(await prompt($))).toEqual([`workkit batch: [Batch 2/2 • second • complete] repo#14. Every batch of the plan is complete. Put [Batch 2/2 • second • complete] ${TAIL}`])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO }])
  })

  test('the plan file rewritten between two prompts: the second prompt\'s line is the new file\'s', async ($, on) => {
    const w = mkWorld(on, { files: planFile(REPO, ...THREE) })
    expect(batchLines(await prompt($)), 'the first prompt').toEqual([FIRST_OF_THREE])
    const rewritten = planFile(REPO, described(...GATES, 'complete', planIssue(12), planIssue(13)), ...THREE.slice(1), planBatch('fourth', 'waiting', planIssue(16)))
    w.files.set(planPath(REPO), rewritten[planPath(REPO)])
    expect(batchLines(await prompt($)), 'the second prompt').toEqual([`workkit batch: [Batch 2/4 • ${DOCS[0]} • waiting] ${DOCS[1]}: repo#14. ${WAITS} Put [Batch 2/4 • ${DOCS[0]} • waiting] ${TAIL}`])
  })
})

describe('classic.UserPromptSubmit: workflow:batch, the session\'s list', () => {
  const A = { id: 'ua', ...planBatch('a', 'waiting', planIssue(1)) }
  const B = { id: 'ub', ...planBatch('b', 'waiting', planIssue(2)) }
  const C = { id: 'uc', ...planBatch('c', 'waiting', planIssue(3)) }

  // A fresh refresh marker, so the one run a prompt can make is the line's.
  const world = (on: any, feed: any, ...batches: any[]) => mkWorld(on, {
    now: NOW,
    feed,
    files: { ...planFile(REPO, ...batches), [BATCH_LIST]: batchList(REPO, A, B, C), [BATCH_FRESH]: NINE_MINUTES_AGO },
  })

  test('a, b, c listed and the plan now c building, a, b: the line prints Batch 1/3 for c, and the feed is told it printed 1 for c', async ($, on) => {
    const w = world(on, {}, { ...C, status: 'building' }, A, B)
    expect(batchLines(await prompt($))[0]).toContain('[Batch 1/3 • c • building]')
    expect(feedRequests(w)).toEqual([{ op: 'line', home: REPO, session: SID, n: 1, id: 'uc' }])
  })

  test('a, b, c listed and the line naming a under its own number 1: the feed is not run', async ($, on) => {
    const w = world(on, {}, { ...A, status: 'building' }, B, C)
    expect(batchLines(await prompt($))[0]).toContain('[Batch 1/3 • a • building]')
    expect(feedRequests(w)).toEqual([])
  })

  test('the line run exits non-zero: one owner line that the list was not updated, the context still given, and the next prompt runs it again', async ($, on) => {
    const w = world(on, { line: feedAnswer(null, 1, 'batch: the plan is locked\n') }, { ...C, status: 'building' }, A, B)
    expect(batchLines(await prompt($))[0]).toContain('[Batch 1/3 • c • building]')
    expect(ownerLines(w)).toEqual(['workflow:batch: the session\'s batch list was not updated (batch: the plan is locked)'])
    await prompt($)
    expect(feedRequests(w).map((r: any) => r.op)).toEqual(['line', 'line'])
  })
})

describe('classic.UserPromptSubmit: workflow:batch, two sessions in one repo', () => {
  for (const session of [SID, 'sess-2']) {
    test(`session ${session}: the same batch 1 building line and its direction`, async ($, on) => {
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

  test('a session start with no refresh marker on disk, then its first prompt: one start run with the 8-second limit, the marker holds the prompt\'s time, and the context is the plan as the run left it', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: planFile(REPO, ...THREE),
      feed: { start: { ...feedAnswer({}), writes: FIRST_COMPLETE } },
    })
    await start($)
    expect(batchLines(await prompt($))).toEqual([SECOND_OF_THREE])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO, session: SID }])
    expect(w.runs('/workflow/batch/feed.js')[0].init.timeoutMs, 'the limit').toBe(8000)
    expect(freshTime(w), 'the marker').toBe(NOW)
    expect(ownerLines(w), 'an answer with no notes').toEqual([])
  })

  test('the first prompt\'s start answering a note: one owner line, workflow:batch: and the note', async ($, on) => {
    const note = 'GitHub could not be read for 2 planned issues (repo#12, repo#13), so their batches stay as they are. If one is gone: workkit batch remove <owner/name>#<n>'
    const w = mkWorld(on, { now: NOW, files: planFile(REPO, ...THREE), feed: { start: feedAnswer({ notes: [note] }) } })
    await start($)
    expect(ownerLines(w), 'none at the session start').toEqual([])
    await prompt($)
    expect(ownerLines(w)).toEqual([`workflow:batch: ${note}`])
  })

  test('a plan file that is not a plan and a refresh marker eleven minutes old: one start run, the marker holds the prompt\'s time, and no batch context', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { [planPath(REPO)]: '{ "batches": [\n', [BATCH_FRESH]: ELEVEN_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', home: REPO, session: SID }])
    expect(freshTime(w), 'the marker').toBe(NOW)
  })

  test('a plan file that is not a plan and a refresh marker nine minutes old: no run and no batch context', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { [planPath(REPO)]: '{ "batches": [\n', [BATCH_FRESH]: NINE_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([])
    expect(feedRequests(w)).toEqual([])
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
    const FAILED = 'batch: EACCES: permission denied, open \'/w/repo/.workkit/state/batch.json\''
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
