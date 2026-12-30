// classic.UserPromptSubmit through the hooks module: workflow:batch adds the plan's context line as the last context
// entry: the batch in hand, its direction by status, and the **[<work> • Batch N/M • <name> • `<status>`]** instruction, read
// at each prompt from the batch.json of the work folder the chat holds, whichever chat holds it. With every batch complete,
// the entry says so and suggests nothing; an empty plan has no entry. A prompt also runs `start`, of 30 seconds at most and
// beside it, so its line is the plan as it stands and the next prompt's the plan as that run left it, when the refresh marker is
// absent or more than ten minutes old and the plan is not empty: a session's first prompt is its first catch-up. The plan's
// rules on their own: test/hooks/batch.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, planBatch, planIssue, kitLogs, feedRequests, feedAnswer,
  HOME, REPO, SID, MODELS, OPTED_IN, SESSION_NOW,
} from '../lib/mod-world.ts'
import {
  planFile, planPath, heldFolder, workFolder, workMarker, batchList, WORK_MARKER, BATCH_LIST, BATCH_FRESH,
} from '../lib/mod-batch.ts'
import { gate, turns, until } from '../lib/mod-clock.ts'
import { isRun } from '../lib/mod-programs.ts'

// A prompt that also loads the workkit:feature skill, so the batch line has a context before it, and that no model reads,
// so the world's clock stands where the case set it.
const prompt = ($: any, session = SID) => $.classic.UserPromptSubmit({ prompt: 'continue', session_id: session, cwd: REPO } as any)
const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO } as any)
const contexts = (r: any): string[] => (Array.isArray(r?.additionalContext) ? r.additionalContext : [])
const batchLines = (r: any) => contexts(r).filter((c) => c.startsWith('workkit batch:'))
const ownerLines = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('workflow:batch'))
const freshWrites = (w: any) => w.fsOps.filter((o: any) => o.op === 'write' && o.path === BATCH_FRESH)
const freshTime = (w: any) => Number((w.files.get(BATCH_FRESH) ?? '').trim())
// A prompt waits for neither: resolved once its refresh run has started, and once the owner has read that run's line.
const started = (w: any) => until(() => feedRequests(w).length > 0)
const told = (w: any) => until(() => ownerLines(w).length > 0)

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
const FIRST_OF_THREE = `workkit batch: **[harness • Batch 1/3 • ${GATES[0]} • \`building\`]** ${GATES[1]}: repo#12, repo#13. It is the batch in hand: build its issues in parallel groups and park them together. Put **[harness • Batch 1/3 • ${GATES[0]} • \`building\`]** ${TAIL}`
const FIRST_COMPLETE = planFile(REPO, described(...GATES, 'complete', planIssue(12), planIssue(13)), ...THREE.slice(1))
const SECOND_OF_THREE = `workkit batch: **[harness • Batch 2/3 • ${DOCS[0]} • \`waiting\`]** ${DOCS[1]}: repo#14. ${WAITS} Put **[harness • Batch 2/3 • ${DOCS[0]} • \`waiting\`]** ${TAIL}`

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

  test('no plan file and a refresh marker eleven minutes old: no start run, the marker as it was, and no batch context', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { ...heldFolder(REPO), [BATCH_FRESH]: ELEVEN_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([])
    await turns(20)
    expect(feedRequests(w)).toEqual([])
    expect(freshWrites(w), 'the marker').toEqual([])
  })

  test('every batch complete, the refresh marker eleven minutes old: one start run, and the context is the every-batch-complete line with no suggestion', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, planBatch('first', 'complete', planIssue(12)), planBatch('second', 'complete', planIssue(14))), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
    })
    expect(batchLines(await prompt($))).toEqual([`workkit batch: **[harness • Batch 2/2 • second • \`complete\`]** repo#14. Every batch of the plan is complete. Put **[harness • Batch 2/2 • second • \`complete\`]** ${TAIL}`])
    await started(w)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO) }])
  })

  test('the plan file rewritten between two prompts: the second prompt\'s line is the new file\'s', async ($, on) => {
    const w = mkWorld(on, { files: planFile(REPO, ...THREE) })
    expect(batchLines(await prompt($)), 'the first prompt').toEqual([FIRST_OF_THREE])
    const rewritten = planFile(REPO, described(...GATES, 'complete', planIssue(12), planIssue(13)), ...THREE.slice(1), planBatch('fourth', 'waiting', planIssue(16)))
    w.files.set(planPath(REPO), rewritten[planPath(REPO)])
    expect(batchLines(await prompt($)), 'the second prompt').toEqual([`workkit batch: **[harness • Batch 2/4 • ${DOCS[0]} • \`waiting\`]** ${DOCS[1]}: repo#14. ${WAITS} Put **[harness • Batch 2/4 • ${DOCS[0]} • \`waiting\`]** ${TAIL}`])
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
    expect(batchLines(await prompt($))[0]).toContain('**[harness • Batch 1/3 • c • `building`]**')
    expect(feedRequests(w)).toEqual([{ op: 'line', folder: workFolder(REPO), session: SID, n: 1, id: 'uc' }])
  })

  test('a, b, c listed and the line naming a under its own number 1: the feed is not run', async ($, on) => {
    const w = world(on, {}, { ...A, status: 'building' }, B, C)
    expect(batchLines(await prompt($))[0]).toContain('**[harness • Batch 1/3 • a • `building`]**')
    expect(feedRequests(w)).toEqual([])
  })

  test('the line run exits non-zero: one owner line that the list was not updated, the context still given, and the next prompt runs it again', async ($, on) => {
    const w = world(on, { line: feedAnswer(null, 1, 'batch: the plan is locked\n') }, { ...C, status: 'building' }, A, B)
    expect(batchLines(await prompt($))[0]).toContain('**[harness • Batch 1/3 • c • `building`]**')
    expect(ownerLines(w)).toEqual(['workflow:batch: the session\'s batch list was not updated (batch: the plan is locked)'])
    await prompt($)
    expect(feedRequests(w).map((r: any) => r.op)).toEqual(['line', 'line'])
  })
})

describe('classic.UserPromptSubmit: workflow:batch, two sessions in one repo', () => {
  // The plan of THREE in the work folder, held by `session` alone; a marker's key spells `-` as `_`.
  const heldBy = (session: string) => ({
    ...Object.fromEntries(Object.entries(planFile(REPO, ...THREE)).filter(([path]) => path !== WORK_MARKER)),
    [`${HOME}/.workkit/markers/claude-work/${session.replace(/-/g, '_')}`]: workMarker(workFolder(REPO)),
  })

  for (const session of [SID, 'sess-2']) {
    test(`session ${session} holding the work folder: the same batch 1 building line and its direction`, async ($, on) => {
      mkWorld(on, { sessionId: session, files: heldBy(session) })
      expect(batchLines(await prompt($, session))).toEqual([FIRST_OF_THREE])
    })
  }
})

describe('classic.UserPromptSubmit: workflow:batch, the refresh', () => {
  /** A chat on the plan THREE whose refresh answers once `answer()`, leaving batch 1 complete; `files` are the world's others. */
  const mkSlow = (on: any, files: any = {}) => {
    const refresh = gate()
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, ...THREE), ...files },
      feed: { start: { ...feedAnswer({}), writes: FIRST_COMPLETE } },
      holds: (what: any) => (isRun(what, '/workflow/batch/feed.js') ? refresh.out : undefined),
    })
    const answer = async () => {
      refresh.open()
      await until(() => w.files.get(planPath(REPO)) === FIRST_COMPLETE[planPath(REPO)])
    }
    return { w, answer }
  }

  test('case 25: a refresh marker eleven minutes old and a refresh slow to answer: one start run, which neither the prompt nor his next message waits for, its line the plan as it stands; the marker holds the prompt\'s time, and the next prompt\'s line is the plan as the run left it', async ($, on) => {
    const { w, answer } = mkSlow(on, { [BATCH_FRESH]: ELEVEN_MINUTES_AGO })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    await started(w)
    expect(w.runsGoing).toEqual([])
    await answer()
    expect(batchLines(await prompt($))).toEqual([SECOND_OF_THREE])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO) }])
    expect(freshTime(w), 'the marker').toBe(NOW)
  })

  test('case 25: a session start with no refresh marker on disk, then its first prompt: the same, and no owner line for an answer with no notes', async ($, on) => {
    const { w, answer } = mkSlow(on)
    await start($)
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    await answer()
    expect(batchLines(await prompt($))).toEqual([SECOND_OF_THREE])
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO), session: SID }])
    expect(freshTime(w), 'the marker').toBe(NOW)
    expect(ownerLines(w)).toEqual([])
  })

  test('the first prompt\'s start answering a note: one owner line, workflow:batch: and the note', async ($, on) => {
    const note = 'GitHub could not be read for 2 planned issues (repo#12, repo#13), so their batches stay as they are. If one is gone: workkit batch remove <owner/name>#<n>'
    const w = mkWorld(on, { now: NOW, files: planFile(REPO, ...THREE), feed: { start: feedAnswer({ notes: [note] }) } })
    await start($)
    expect(ownerLines(w), 'none at the session start').toEqual([])
    await prompt($)
    await told(w)
    expect(ownerLines(w)).toEqual([`workflow:batch: ${note}`])
  })

  test('a plan file that is not a plan and a refresh marker eleven minutes old: one start run, the marker holds the prompt\'s time, and no batch context', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { ...heldFolder(REPO), [planPath(REPO)]: '{ "batches": [\n', [BATCH_FRESH]: ELEVEN_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([])
    await started(w)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO), session: SID }])
    expect(freshTime(w), 'the marker').toBe(NOW)
  })

  test('a plan file that is not a plan and a refresh marker nine minutes old: no run and no batch context', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { ...heldFolder(REPO), [planPath(REPO)]: '{ "batches": [\n', [BATCH_FRESH]: NINE_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([])
    await turns(20)
    expect(feedRequests(w)).toEqual([])
  })

  test('a second prompt inside ten minutes of the one that started the run: no second run', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: ELEVEN_MINUTES_AGO } })
    await prompt($)
    await started(w)
    await prompt($)
    await turns(20)
    expect(feedRequests(w)).toMatchObject([{ op: 'start', folder: workFolder(REPO) }])
  })

  test('a refresh marker nine minutes old: no run started, and the marker as it was', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: NINE_MINUTES_AGO } })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    await turns(20)
    expect(feedRequests(w)).toEqual([])
    expect(freshWrites(w)).toEqual([])
  })

  test('a refresh run that exits non-zero: one owner line that the plan was not updated, carrying the program\'s line, and the context unchanged', async ($, on) => {
    const FAILED = `batch: EACCES: permission denied, open '${planPath(REPO)}'`
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
      feed: { start: feedAnswer(null, 1, `${FAILED}\n`) },
    })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    await told(w)
    expect(ownerLines(w)).toHaveLength(1)
    expect(ownerLines(w)[0]).toContain('the plan was not updated')
    expect(ownerLines(w)[0]).toContain(FAILED)
  })

  test('a refresh whose answer breaks the hook, its notes no list: one debug line names the hook, as any failure of its own does, and the prompt has its line', async ($, on) => {
    const w = mkWorld(on, { now: NOW, files: planFile(REPO, ...THREE), feed: { start: feedAnswer({ notes: 5 }) } })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    await started(w)
    await turns(20)
    expect(w.debug.filter((l: string) => l.startsWith('workflow:batch: '))).toHaveLength(1)
  })

  test('a refresh run past the 30-second limit of a run nothing waits for: one owner line that the plan was not updated, and the context is the file as it stands', async ($, on) => {
    const w = mkWorld(on, {
      now: NOW,
      files: { ...planFile(REPO, ...THREE), [BATCH_FRESH]: ELEVEN_MINUTES_AGO },
      runTakes: (argv: string[]) => (isRun(argv, '/workflow/batch/feed.js') ? Infinity : 0),
    })
    expect(batchLines(await prompt($))).toEqual([FIRST_OF_THREE])
    await told(w)
    expect(ownerLines(w)).toHaveLength(1)
    expect(ownerLines(w)[0]).toStartWith('workflow:batch: the plan was not updated (')
    expect(w.elapsed()).toBe(30_000)
  })
})

describe('classic.UserPromptSubmit: workflow:batch, the session\'s project root', () => {
  test('the shell standing in another opted-in repo with a plan of its own: the line is the held work folder\'s plan, never the folder\'s repo\'s', async ($, on) => {
    const OTHER = '/w/other'
    const theirs = Object.entries(planFile(OTHER, planBatch('theirs', 'building', planIssue(7, 'acme/other')))).filter(([path]) => path !== WORK_MARKER)
    mkWorld(on, {
      cwd: OTHER,
      root: REPO,
      repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN },
      files: { ...Object.fromEntries(theirs), ...planFile(REPO, ...THREE) },
    })
    const lines = batchLines(await $.classic.UserPromptSubmit({ prompt: 'go on', session_id: SID, cwd: OTHER } as any))
    expect(lines).toEqual([FIRST_OF_THREE])
  })

  test('the project a repo that has not opted in, the chat holding an opted-in repo\'s work folder: the line is that folder\'s plan', async ($, on) => {
    const PLAIN_REPO = '/w/plainrepo'
    mkWorld(on, {
      cwd: PLAIN_REPO,
      repos: { [REPO]: OPTED_IN, [PLAIN_REPO]: null },
      files: planFile(REPO, ...THREE),
    })
    const lines = batchLines(await $.classic.UserPromptSubmit({ prompt: 'go on', session_id: SID, cwd: PLAIN_REPO } as any))
    expect(lines).toEqual([FIRST_OF_THREE])
  })

  test('the chat holding the work folder of a repo that has not opted in, its project opted in: no batch line', async ($, on) => {
    const PLAIN_REPO = '/w/plainrepo'
    mkWorld(on, {
      repos: { [REPO]: OPTED_IN, [PLAIN_REPO]: null },
      files: planFile(PLAIN_REPO, ...THREE),
    })
    expect(batchLines(await prompt($))).toEqual([])
  })
})
