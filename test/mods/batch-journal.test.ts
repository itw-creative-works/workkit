// tool.call then classic.PostToolUse (Bash) through the hooks module: workflow:batch on POST_BASH_GUARDS. The
// call's gh journal lines become events (a claim, a leave, a park), each with its line's time and under the session that
// ran gh, its last field, and the hook hands them to the kit's program, workflow/batch/feed.js, in one `events` request with the
// chain's session and the work folder the session holds; the hook writes no plan itself. A run that fails is one owner line,
// as is each note a done run answers. The program: test/scripts/batch/feed.test.js; the rules: test/hooks/batch.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, journaledCall, journalText, planBatch, planIssue, ghEntry, kitLogs, feedRequests, feedAnswer,
  GH_JOURNAL, WORLD, HOME, REPO, SID, OPTED_IN,
} from '../lib/mod-world.ts'
import { planFile, planPath, workFolder } from '../lib/mod-batch.ts'

const OTHER = `${WORLD}/other`
// SID holding REPO's work folder, whose plan holds one building batch.
const PLAN = planFile(REPO, planBatch('first', 'building', planIssue(12), planIssue(13)))
const flip = (n: number, label: string, repo = 'acme/repo') => ghEntry({ repo, numbers: [n], add: [label] })
const planWrites = (w: any) => w.fsOps.filter((o: any) => o.op === 'write' && o.path.endsWith('/batch.json'))
const batchLines = (w: any) => kitLogs(w).filter((l: string) => l.startsWith('workflow:batch'))
const LOCKED = `batch: the plan lock at ${HOME}/.workkit/.batch.lock was not free; nothing was written`

describe('classic.PostToolUse Bash: workflow:batch hands the call\'s events to the program', () => {
  test('a claim, a qa flip of the batch\'s last issue and a close: the program runs once with claim, park and park, each with its line\'s time, the session and its work folder, and the hook writes no plan', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    // journaledCall stamps every line with the world's clock, so this call's lines, each of its own time, are laid by hand.
    const use = { tool_name: 'Bash', tool_input: { command: 'bash scripts/flip.sh' }, tool_response: {}, tool_use_id: 'toolu_timed', session_id: SID, cwd: REPO }
    await $.tool.call({ tool: 'Bash', ...use.tool_input, description: 'x', tool_use_id: use.tool_use_id } as any)
    w.files.set(GH_JOURNAL, journalText(
      { ...flip(14, 'status:building'), ms: w.now + 100 }, { ...flip(13, 'status:qa'), ms: w.now + 200 }, ghEntry({ sub: 'close', numbers: [12], ms: w.now + 300 }),
    ))
    await $.classic.PostToolUse(use as any)
    expect(feedRequests(w)).toEqual([{
      op: 'events',
      folder: workFolder(REPO),
      session: SID,
      events: [
        { repo: 'acme/repo', number: 14, kind: 'claim', session: SID, ms: w.now + 100 },
        { repo: 'acme/repo', number: 13, kind: 'park', session: SID, ms: w.now + 200 },
        { repo: 'acme/repo', number: 12, kind: 'park', session: SID, ms: w.now + 300 },
      ],
    }])
    expect(planWrites(w)).toEqual([])
    expect(w.files.get(planPath(REPO))).toBe(PLAN[planPath(REPO)])
  })

  test('a chat holding other\'s work folder, its project a repo that has not opted in: a park from other moves other\'s plan', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null, [OTHER]: OPTED_IN }, files: planFile(OTHER, planBatch('first', 'building', planIssue(13, 'acme/other'))) })
    await journaledCall($, w, ghEntry({ repo: 'acme/other', cwd: OTHER, numbers: [13], add: ['status:qa'] }))
    expect(feedRequests(w)).toMatchObject([{ op: 'events', folder: workFolder(OTHER), events: [{ repo: 'acme/other', number: 13, kind: 'park' }] }])
  })

  test('a chat holding other\'s work folder, its shell in a repo that has not opted in: a park run there with --repo acme/other moves other\'s plan', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null, [OTHER]: OPTED_IN }, files: planFile(OTHER, planBatch('first', 'building', planIssue(13, 'acme/other'))) })
    await journaledCall($, w, ghEntry({ repo: 'acme/other', cwd: REPO, numbers: [13], add: ['status:qa'] }))
    expect(feedRequests(w)).toMatchObject([{ op: 'events', folder: workFolder(OTHER), events: [{ repo: 'acme/other', number: 13, kind: 'park' }] }])
  })

  test('a park from a repo that has not opted in, the chat holding no folder: the program is not run', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null, [OTHER]: OPTED_IN } })
    await journaledCall($, w, ghEntry({ repo: 'acme/other', cwd: REPO, numbers: [13], add: ['status:qa'] }))
    expect(feedRequests(w)).toEqual([])
  })

  test('a call adding status:specced to a listed issue, one with no status label or a comment, or one that journaled nothing: the program is not run', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    await journaledCall($, w, flip(12, 'status:specced'))
    await journaledCall($, w, flip(12, 'priority:high'), ghEntry({ sub: 'comment', numbers: [13] }))
    await journaledCall($, w)
    expect(feedRequests(w)).toEqual([])
  })

  test('a call adding status:inbox to a listed issue: no event, the program is not run, and the plan\'s text is the same', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    await journaledCall($, w, flip(13, 'status:inbox'))
    expect(feedRequests(w)).toEqual([])
    expect(w.files.get(planPath(REPO))).toBe(PLAN[planPath(REPO)])
  })

  test('each event carries the session that ran gh: another session\'s, or null for none, beside the chain\'s own session', async ($, on) => {
    const w = mkWorld(on, { files: PLAN })
    await journaledCall($, w, ghEntry({ numbers: [14], add: ['status:building'], session: 'sess-2' }), ghEntry({ numbers: [20], add: ['status:building'], session: '' }))
    expect(feedRequests(w)).toMatchObject([{
      session: SID,
      events: [{ number: 14, kind: 'claim', session: 'sess-2' }, { number: 20, kind: 'claim', session: null }],
    }])
  })
})

describe('classic.PostToolUse Bash: workflow:batch, a program run that fails', () => {
  test('a run that exits non-zero: one owner line starting workflow:batch, carrying the program\'s line', async ($, on) => {
    const w = mkWorld(on, { files: PLAN, feed: { events: feedAnswer(null, 1, `${LOCKED}\n`) } })
    await journaledCall($, w, flip(13, 'status:qa'))
    expect(batchLines(w)).toHaveLength(1)
    expect(batchLines(w)[0]).toContain(LOCKED)
    expect(planWrites(w)).toEqual([])
  })

  test('a run that cannot start: one owner line starting workflow:batch', async ($, on) => {
    const w = mkWorld(on, { files: PLAN, feed: { events: 'unstarted' } })
    await journaledCall($, w, flip(13, 'status:qa'))
    expect(batchLines(w)).toHaveLength(1)
  })
})

describe('classic.PostToolUse Bash: workflow:batch, the notes of a run that did its work', () => {
  const NOTE = 'GitHub could not be read for repo#12; its batch stays as it is. If the issue is gone: workkit batch remove acme/repo#12'

  test('an answer carrying one note: one owner line, workflow:batch: and the note', async ($, on) => {
    const w = mkWorld(on, { files: PLAN, feed: { events: feedAnswer({ notes: [NOTE] }) } })
    await journaledCall($, w, flip(13, 'status:qa'))
    expect(batchLines(w)).toEqual([`workflow:batch: ${NOTE}`])
  })

  test('an answer with no notes: no workflow:batch line', async ($, on) => {
    const w = mkWorld(on, { files: PLAN, feed: { events: feedAnswer({}) } })
    await journaledCall($, w, flip(13, 'status:qa'))
    expect(batchLines(w)).toEqual([])
  })
})

describe('classic.PostToolUse Bash: workflow:batch, a journal line\'s repo', () => {
  const twoRepos = (on: any) => mkWorld(on, {
    repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN },
    files: PLAN,
  })

  test('a line with no repo takes the repo gh acts on from its folder, its origin there', async ($, on) => {
    const w = twoRepos(on)
    await journaledCall($, w, ghEntry({ repo: '', cwd: OTHER, numbers: [7], add: ['status:qa'] }))
    expect(feedRequests(w)).toMatchObject([{ events: [{ repo: 'acme/other', number: 7, kind: 'park' }] }])
  })

  test('a line with no repo from a fork clone takes the repo gh acts on there, its upstream, never its origin', async ($, on) => {
    const w = mkWorld(on, {
      repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN },
      files: PLAN,
      remotes: { [OTHER]: 'remote.upstream.url https://github.com/acme/upstream.git\n' },
    })
    await journaledCall($, w, ghEntry({ repo: '', cwd: OTHER, numbers: [7], add: ['status:qa'] }))
    expect(feedRequests(w)).toMatchObject([{ events: [{ repo: 'acme/upstream', number: 7, kind: 'park' }] }])
  })

  test('a line with neither repo nor folder takes the call\'s folder', async ($, on) => {
    const w = twoRepos(on)
    await journaledCall($, w, ghEntry({ repo: '', cwd: '', numbers: [7], add: ['status:qa'] }))
    expect(feedRequests(w)).toMatchObject([{ events: [{ repo: 'acme/repo', number: 7, kind: 'park' }] }])
  })
})
