// workflow:work through the hooks module: a chat's first prompt, or a compaction, runs the take (workflow/work/feed.js, op
// start) before any hook reads .workkit/state/, and runs none for a chat with no marker to go by; then docs:session injects the held
// folder's session.md and names it to the owner, or, holding none, lists the repo's work folders and the two verbs; each
// prompt says the chat holds none, and runs the marker keep when the marker is more than an hour old; session.end runs
// the release, and a /clear's start hands the take the session this module last served. Every take is handed the chat's transcript, which tells a
// fork's old chat, and the moment the chat was opened. A folder held in another repo is held wherever the chat works. The program is the world's stand-in here: each case says what it leaves on disk (the marker), as the
// real one does, else the world plays it (workFeedRun); its own take, release and keep: test/scripts/work/feed.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, firstPrompt, contextOf, denyOf, hooksLog, managerStop, WORLD, HOME, OPTED_IN, REPO, SESSION_NOW as NOW, SID, TOOL_SPY } from '../lib/mod-world.ts'

const FEED = '/workflow/work/feed.js'
const MARKERS = `${HOME}/.workkit/markers/claude-work`
// A marker's key spells `-` as `_`.
const OWN = `${MARKERS}/sess_1`
const NEXT = `${MARKERS}/sess_2`
const OTHER = `${MARKERS}/sessB`
const folderOf = (work: string) => `${REPO}/.workkit/state/${work}`
const notesOf = (work: string) => `${folderOf(work)}/session.md`
const HOLDS = (work: string) => `workkit: this chat holds the work folder ${work}. Say "continue" to resume its queue`
const HOLDS_NONE = 'workkit: this chat holds no work folder yet; its first edit or new issue takes a released one that fits or starts one, and says which'
const HOUR = 3600e3
// A second opted-in repo, whose work folder a chat of REPO may hold.
const LIB = `${WORLD}/lib`
const BOTH = { [REPO]: OPTED_IN, [LIB]: OPTED_IN }
const LIB_TOOLS = `${LIB}/.workkit/state/tools`
const toolsMarker = (held = true) => `${JSON.stringify({ folder: LIB_TOOLS, held })}\n`

const sessionDoc = (...active: string[]) => ['# Session', '', '## Active', ...active.map((l) => `- ${l}`), '', '## Queue', '', '## Notes', ''].join('\n')
const HARNESS = { [notesOf('harness')]: sessionDoc('#12: the harness hooks, mid-build') }
const DOCS = { [notesOf('docs')]: sessionDoc('#30: the docs pass') }
const NOTES = { [notesOf('notes')]: sessionDoc('#40: the notes sweep') }
const TOOLS = { [`${LIB_TOOLS}/session.md`]: sessionDoc('#50: the lib tools') }

/** A marker's text: the chat at `work`'s folder, holding it or not. */
const markerText = (work: string, held = true) => `${JSON.stringify({ folder: folderOf(work), held })}\n`

// A chat's start as it takes effect: its opening, then its first prompt, whose result it answers. `open` is the opening alone.
const start = ($: any, source = 'startup', session = SID, extra = {}) => firstPrompt($, { source, session_id: session, ...extra })
const open = ($: any, source = 'startup', session = SID, extra = {}) => $.classic.SessionStart({ source, session_id: session, cwd: REPO, ...extra } as any)
const prompt = ($: any, session = SID) => $.classic.UserPromptSubmit({ prompt: 'go on', session_id: session, cwd: REPO } as any)
const end = ($: any, reason = 'other', session = SID) => $.session.end({ reason, sessionId: session, resume: {} } as any)

/**
 * The world, its work program answered here: `act(w, request)` leaves on disk what the case's program run leaves,
 * then the run answers `{}`. `seen` holds each program request and each read under the repo's .workkit/state/, in order.
 */
const mkWorkWorld = (on: any, opts: any, act: (w: any, request: any) => void = () => {}) => {
  const seen: any[] = []
  const wrapped = (name: string, handler: any, ...rest: any[]) => {
    if (name === 'process.run') {
      return on(name, async ($: any, e: any) => {
        const at = e.argv.findIndex((a: string) => a.endsWith(FEED))
        if (at < 0) return handler($, e)
        const request = JSON.parse(e.argv[at + 1])
        seen.push({ request })
        act(w, request)
        return { value: { exitCode: 0, stdout: '{}\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      }, ...rest)
    }
    if (['fs.read', 'fs.list', 'fs.exists', 'fs.stat'].includes(name)) {
      return on(name, async ($: any, e: any) => {
        if (String(e.path).replace(/\\/g, '/').includes('/.workkit/state/')) seen.push({ read: e.path })
        return handler($, e)
      }, ...rest)
    }
    return on(name, handler, ...rest)
  }
  const w = mkWorld(wrapped, opts)
  return { w, seen, requests: () => seen.filter((s) => s.request).map((s) => s.request) }
}

/** The context's lines that list `work` as `state` (`released` or `held by another chat`). */
const listed = (ctx: string, work: string, state: string) => ctx.split('\n').filter((l) => l.includes(`${work} [${state}]: `))

describe('workflow:work at a chat\'s first message', () => {
  test('a chat with no marker beside one free folder: no program runs, no marker is written, it holds none, and its start lists harness as released with its Active line', async ($, on) => {
    const w = mkWorld(on, { files: HARNESS })
    const ctx = contextOf(await start($))
    expect(w.runs(FEED)).toEqual([])
    expect([...w.files.keys()].filter((p: string) => p.startsWith(`${MARKERS}/`))).toEqual([])
    expect(ctx).not.toContain('SESSION STATE')
    expect(listed(ctx, 'harness', 'released').some((l) => l.includes('#12: the harness hooks, mid-build'))).toBe(true)
    expect(w.logs).toContain(HOLDS_NONE)
  })

  test('a --resume whose released marker names harness: the take runs before any read of .workkit/state/, the folder\'s session.md is injected, and the owner line names harness', async ($, on) => {
    const { w, seen, requests } = mkWorkWorld(on, { files: { ...HARNESS, [OWN]: markerText('harness', false) } }, (world, r) => { if (r.op === 'start') world.files.set(OWN, markerText('harness')) })
    const ctx = contextOf(await start($, 'resume'))
    expect(requests().map((r: any) => r.op)).toEqual(['start'])
    const take = seen.findIndex((s) => s.request)
    const firstRead = seen.findIndex((s) => s.read)
    expect(firstRead).toBeGreaterThan(take)
    expect(ctx).toContain('#12: the harness hooks, mid-build')
    expect(w.logs).toContain(HOLDS('harness'))
  })

  test('two released folders: no file injected, both listed with their Active lines and the two verbs, and the owner line says it holds none', async ($, on) => {
    const { w } = mkWorkWorld(on, { files: { ...HARNESS, ...DOCS } })
    const ctx = contextOf(await start($))
    expect(ctx).not.toContain('SESSION STATE')
    expect(listed(ctx, 'harness', 'released').some((l) => l.includes('#12: the harness hooks, mid-build'))).toBe(true)
    expect(listed(ctx, 'docs', 'released').some((l) => l.includes('#30: the docs pass'))).toBe(true)
    expect(ctx).toContain('workkit work take')
    expect(ctx).toContain('workkit work new')
    expect(w.logs).toContain(HOLDS_NONE)
  })

  test('one folder held by another chat and none released: the start lists harness as held by another chat', async ($, on) => {
    mkWorkWorld(on, { files: { ...HARNESS, [OTHER]: markerText('harness') } })
    expect(listed(contextOf(await start($)), 'harness', 'held by another chat')).toHaveLength(1)
  })

  test('a state folder that cannot be read, harness inside it: the start never says the repo has no work folder', async ($, on) => {
    mkWorkWorld(on, { files: HARNESS, unreadable: [`${REPO}/.workkit/state`] })
    expect(contextOf(await start($))).not.toContain('The repo has no work folder yet.')
  })

  test('a /clear with docs and notes released: the end runs the release as a /clear\'s, and the next session\'s take is handed the session this module last served, whose harness notes it injects', async ($, on) => {
    const { requests } = mkWorkWorld(on, { files: { ...HARNESS, ...DOCS, ...NOTES, [OWN]: markerText('harness') } }, (world, r) => {
      if (r.op === 'end') world.files.set(OWN, markerText('harness', false))
      if (r.op === 'start' && r.previous === SID) world.files.set(NEXT, markerText('harness'))
    })
    await start($)
    await end($, 'clear')
    const ctx = contextOf(await start($, 'clear', 'sess-2'))
    expect(requests().map((r: any) => r.op)).toEqual(['start', 'end', 'start'])
    expect(requests()[1].clear).toBe(true)
    expect(requests()[2].previous).toBe(SID)
    expect(ctx).toContain('#12: the harness hooks, mid-build')
  })

  test('a /clear whose end never ran, harness still held by the cleared session, docs and notes released: the new session holds harness, and the cleared marker reads held: false', async ($, on) => {
    const w = mkWorld(on, { files: { ...HARNESS, ...DOCS, ...NOTES, [OWN]: markerText('harness') } })
    await start($)
    await start($, 'clear', 'sess-2')
    expect(w.files.get(NEXT)).toBe(markerText('harness'))
    expect(w.files.get(OWN)).toBe(markerText('harness', false))
    expect(w.logs).toContain(HOLDS('harness'))
  })

  test('a /clear start that is the first event this module serves, so no cleared session is known: no program runs, and the new session holds none', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { files: { ...HARNESS, [OWN]: markerText('harness', false) } })
    await start($, 'clear', 'sess-2')
    expect(requests()).toEqual([])
    expect(w.logs).toContain(HOLDS_NONE)
  })

  // A module that served no start of the chat is one loaded by a reload since.
  test('a chat holding harness, whose prompt is the first event this module serves, docs free beside it: the session after its /clear holds harness', async ($, on) => {
    const w = mkWorld(on, { files: { ...HARNESS, ...DOCS, [OWN]: markerText('harness') } })
    await prompt($)
    await end($, 'clear')
    await start($, 'clear', 'sess-2')
    expect(w.files.get(NEXT)).toBe(markerText('harness'))
    expect(w.logs).toContain(HOLDS('harness'))
  })

  test('a chat holding tools of lib starts in the repo beside its one released harness: it keeps tools, its marker as it was, injects tools\'s notes, and the owner line names tools in lib', async ($, on) => {
    const w = mkWorld(on, { repos: BOTH, files: { ...HARNESS, ...TOOLS, [OWN]: toolsMarker() } })
    const ctx = contextOf(await start($))
    expect(w.files.get(OWN)).toBe(toolsMarker())
    expect(ctx).toContain('#50: the lib tools')
    expect(w.logs).toContain(HOLDS('tools in lib'))
  })

  test('a compaction of the chat holding harness: its notes injected again and the owner line names harness', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { files: { ...HARNESS, ...DOCS, [OWN]: markerText('harness'), [OTHER]: markerText('docs') } })
    const ctx = contextOf(await open($, 'compact'))
    expect(requests().map((r: any) => r.op)).toEqual(['start'])
    expect(ctx).toContain('#12: the harness hooks, mid-build')
    expect(ctx).not.toContain('#30: the docs pass')
    expect(w.logs).toContain(HOLDS('harness'))
  })

  test('a --resume whose folder another chat took meanwhile: the chat holds none, the start names the chat holding harness now and lists it as held by another chat', async ($, on) => {
    const { w } = mkWorkWorld(on, { files: { ...HARNESS, [OWN]: markerText('harness', false), [OTHER]: markerText('harness') } })
    const ctx = contextOf(await start($, 'resume'))
    expect(ctx.split('\n')).toContain('The work folder harness this chat held is held now by the chat sessB.')
    expect(listed(ctx, 'harness', 'held by another chat')).toHaveLength(1)
    expect(w.logs).toContain(HOLDS_NONE)
  })

  test('a /clear of the chat holding harness, whose folder holds only the seed, with docs released beside it: the new session holds harness again', async ($, on) => {
    const w = mkWorld(on, { files: { [notesOf('harness')]: sessionDoc(), ...DOCS, [OWN]: markerText('harness') } })
    await start($)
    await end($, 'clear')
    await start($, 'clear', 'sess-2')
    expect(w.files.get(NEXT)).toBe(markerText('harness'))
    expect(w.logs).toContain(HOLDS('harness'))
  })

  test('a start whose event carries transcript_path: the take is handed it as transcript; one without: null', async ($, on) => {
    const { requests } = mkWorkWorld(on, { files: { ...HARNESS, [OWN]: markerText('harness', false) } })
    const transcript = `${HOME}/.claude/projects/repo/sess-1.jsonl`
    await start($, 'resume', SID, { transcript_path: transcript })
    // Stated, since the testing kit fills a transcript_path left out with an empty one.
    await start($, 'startup', SID, { transcript_path: undefined })
    expect(requests().map((r: any) => r.transcript)).toEqual([transcript, null])
  })
})

describe('workflow:work between a chat\'s opening and its first prompt (the Contract cases)', () => {
  test('case 7: a /clear of the chat holding harness, compacted before any prompt: the new session holds harness, and the prompt after takes nothing', async ($, on) => {
    const w = mkWorld(on, { files: { ...HARNESS, ...DOCS, [OWN]: markerText('harness') } })
    await start($)
    await end($, 'clear')
    await open($, 'clear', 'sess-2')
    await open($, 'compact', 'sess-2')
    expect(w.files.get(NEXT)).toBe(markerText('harness'))
    const takes = w.runs(FEED).length
    await prompt($, 'sess-2')
    expect(w.runs(FEED)).toHaveLength(takes)
  })

  test('case 7: a chat restarted at harness and cleared twice with no prompt in between: the session after holds harness', async ($, on) => {
    const w = mkWorld(on, { files: { ...HARNESS, ...DOCS, [OWN]: markerText('harness', false) } })
    await open($, 'resume')
    await end($, 'clear')
    await open($, 'clear', 'sess-2')
    await end($, 'clear', 'sess-2')
    await start($, 'clear', 'sess-3')
    expect(w.files.get(`${MARKERS}/sess_3`)).toBe(markerText('harness'))
    expect(w.logs).toContain(HOLDS('harness'))
  })

  // The chat of docs runs in a Claude Code of its own, so here its marker says whether it was written in yet.
  for (const [turn, written] of [['first', false], ['second', true]] as const) {
    test(`case 8: the chats of harness and docs restarted together, harness's written in ${turn}: it holds harness, and docs is as its own chat left it`, async ($, on) => {
      const w = mkWorld(on, { files: { ...HARNESS, ...DOCS, [OWN]: markerText('harness', false), [OTHER]: markerText('docs', false) } })
      await open($, 'resume')
      expect(w.files.get(OWN)).toBe(markerText('harness', false))
      w.files.set(OTHER, markerText('docs', written))
      await prompt($)
      expect([w.files.get(OWN), w.files.get(OTHER)]).toEqual([markerText('harness'), markerText('docs', written)])
    })
  }

  test('case 9: a fork first written in two hours after it was opened: the take is handed its transcript and the moment of the opening', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { now: NOW, files: HARNESS })
    const transcript = `${HOME}/.claude/projects/repo/sess-1.jsonl`
    await open($, 'fork', SID, { transcript_path: transcript })
    w.passes(2 * HOUR)
    await prompt($)
    expect(requests()).toMatchObject([{ op: 'start', session: SID, transcript, at: NOW }])
  })
})

describe('workflow:work: the order a chat holding none gets', () => {
  test('the start\'s block, the prompt\'s line and a refused edit each say to take a folder or start one, asking the owner nothing', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: { ...HARNESS, ...DOCS } })
    // The first prompt brings both, the start's block and its own line.
    const said = (await start($)).additionalContext as string[]
    const block = said.find((c) => c.startsWith('WORK FOLDER: '))
    const line = said.find((c) => c.startsWith('workkit work: '))
    await $.tool.call({ tool: 'Edit', file_path: `${REPO}/src/a.js`, old_string: 'a', new_string: 'b' } as any)
    for (const [where, text] of [['the start', block], ['the prompt', line], ['the edit', denyOf(w, 0)]]) {
      expect(text, where).toContain('else start one (workkit work new <work>), asking the owner nothing, then tell the owner')
    }
  })
})

describe('workflow:work at a prompt', () => {
  const holdsNone = (ctx: string) => ctx.includes('holds no work folder') && ctx.includes('workkit work take') && ctx.includes('workkit work new')

  test('a chat holding none: each prompt carries the no-folder line, until a verb leaves it holding harness', async ($, on) => {
    const { w } = mkWorkWorld(on, { files: { ...HARNESS, ...DOCS } })
    expect(holdsNone(contextOf(await prompt($)))).toBe(true)
    expect(holdsNone(contextOf(await prompt($)))).toBe(true)
    w.files.set(OWN, markerText('harness'))
    expect(contextOf(await prompt($))).not.toContain('holds no work folder')
  })

  test('a chat holding none beside docs\'s plan held by another chat: no batch line', async ($, on) => {
    const plan = { batches: [{ name: 'the docs pass work', description: 'the batch this work folder plans here', status: 'building', issues: [{ repo: 'acme/repo', number: 30 }] }] }
    mkWorkWorld(on, { files: { ...DOCS, [`${folderOf('docs')}/batch.json`]: JSON.stringify(plan), [OTHER]: markerText('docs') } })
    const r = await prompt($)
    expect((r?.additionalContext ?? []).filter((c: string) => c.startsWith('workkit batch:'))).toEqual([])
  })

  test('a held marker two hours old: the prompt runs the keep; one written 30 minutes ago: no keep; one another chat\'s take turned held: false: no keep, and the no-folder line', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { files: { ...HARNESS, [OWN]: markerText('harness') } })
    w.mtimes.set(OWN, w.now - 2 * HOUR)
    await prompt($)
    expect(requests().map((r: any) => r.op)).toEqual(['keep'])
    w.mtimes.set(OWN, w.now - HOUR / 2)
    await prompt($)
    expect(requests()).toHaveLength(1)
    w.files.set(OWN, markerText('harness', false))
    w.mtimes.set(OWN, w.now - 2 * HOUR)
    const ctx = contextOf(await prompt($))
    expect(requests()).toHaveLength(1)
    expect(holdsNone(ctx)).toBe(true)
  })

  test('a chat holding tools of lib, its project the repo: no no-folder line, and a marker two hours old is kept', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { repos: BOTH, files: { ...HARNESS, ...TOOLS, [OWN]: toolsMarker() } })
    w.mtimes.set(OWN, w.now - 2 * HOUR)
    const ctx = contextOf(await prompt($))
    expect(ctx).not.toContain('holds no work folder')
    expect(requests().map((r: any) => r.op)).toEqual(['keep'])
  })

  test('a chat holding tools of lib, its project a repo that has not opted in: a marker two hours old is kept from lib\'s root, and no no-folder line', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { repos: { [REPO]: null, [LIB]: OPTED_IN }, files: { ...TOOLS, [OWN]: toolsMarker() } })
    w.mtimes.set(OWN, w.now - 2 * HOUR)
    const ctx = contextOf(await prompt($))
    expect(ctx).not.toContain('holds no work folder')
    expect(requests()).toMatchObject([{ op: 'keep', root: LIB }])
  })

  test('a chat holding tools of a lib that has not opted in, its project opted in: no keep, and the no-folder line, since that folder counts as none', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { repos: { [REPO]: OPTED_IN, [LIB]: null }, files: { ...TOOLS, [OWN]: toolsMarker() } })
    w.mtimes.set(OWN, w.now - 2 * HOUR)
    const ctx = contextOf(await prompt($))
    expect(requests()).toEqual([])
    expect(holdsNone(ctx)).toBe(true)
  })
})

describe('workflow:work at a first message whose project has not opted in', () => {
  test('the start takes nothing, yet is remembered: a /clear\'s start after the repo opts in and the chat takes harness hands the take that session', async ($, on) => {
    const { w, requests } = mkWorkWorld(on, { repos: { [REPO]: null }, files: { ...HARNESS } })
    await start($)
    expect(requests()).toEqual([])
    w.files.set(`${REPO}/.workkit/settings.json`, OPTED_IN)
    w.files.set(OWN, markerText('harness'))
    await start($, 'clear', 'sess-2')
    expect(requests()).toMatchObject([{ op: 'start', previous: SID }])
  })

  test('a chat with no marker: a startup runs nothing, and a resume and a fork each run the take with no root, since the chat they were forked from may hold a folder of lib', async ($, on) => {
    const { requests } = mkWorkWorld(on, { repos: { [REPO]: null, [LIB]: OPTED_IN }, files: { ...TOOLS, [OTHER]: toolsMarker() } })
    await start($, 'startup')
    expect(requests()).toEqual([])
    await start($, 'resume', 'sess-2')
    await start($, 'fork', 'sess-3')
    expect(requests()).toMatchObject([{ op: 'start', session: 'sess-2' }, { op: 'start', session: 'sess-3' }])
    expect(requests().map((r: any) => r.root)).toEqual([undefined, undefined])
  })

  test('a /clear of the chat holding tools of lib: the new session holds tools, the cleared marker reads held: false, and tools\'s notes are injected with the owner line naming tools in lib', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null, [LIB]: OPTED_IN }, files: { ...TOOLS, [OWN]: toolsMarker() } })
    await start($)
    const ctx = contextOf(await start($, 'clear', 'sess-2'))
    expect(w.files.get(NEXT)).toBe(toolsMarker())
    expect(w.files.get(OWN)).toBe(toolsMarker(false))
    expect(ctx).toContain('#50: the lib tools')
    expect(w.logs.filter((l: string) => l.startsWith('workkit: this chat holds'))).toEqual([HOLDS('tools in lib'), HOLDS('tools in lib')])
  })

  test('a --resume of the chat holding tools of lib: tools\'s notes are injected and docs:session logs run', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null, [LIB]: OPTED_IN }, files: { ...TOOLS, [OWN]: toolsMarker() } })
    expect(contextOf(await start($, 'resume'))).toContain('#50: the lib tools')
    expect(hooksLog(w).find((l: any) => l.hook === 'docs:session')?.verdict).toBe('run')
  })

  test('a chat holding tools of a lib that has not opted in, its project opted in: no notes injected, and the start lists the repo\'s folders as holding none', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_IN, [LIB]: null }, files: { ...HARNESS, ...DOCS, ...TOOLS, [OWN]: toolsMarker() } })
    const ctx = contextOf(await start($, 'resume'))
    expect(ctx).not.toContain('#50: the lib tools')
    expect(listed(ctx, 'harness', 'released')).toHaveLength(1)
    expect(w.logs).toContain(HOLDS_NONE)
  })
})

describe('workflow:work at a session end', () => {
  test('the chat holding harness ends: the release runs for it, as no /clear\'s', async ($, on) => {
    const { requests } = mkWorkWorld(on, { files: { ...HARNESS, [OWN]: markerText('harness') } })
    await end($)
    expect(requests()).toMatchObject([{ op: 'end', clear: false }])
  })

  test('the chat holding tools of lib ends in a repo that has not opted in: the release runs from lib\'s root', async ($, on) => {
    const { requests } = mkWorkWorld(on, { repos: { [REPO]: null, [LIB]: OPTED_IN }, files: { ...TOOLS, [OWN]: toolsMarker() } })
    await end($)
    expect(requests()).toMatchObject([{ op: 'end', root: LIB, clear: false }])
  })
})

describe('workflow:work and its siblings in the hooks log, the project a repo that has not opted in', () => {
  // The verdict each of `hooks` logged at `event`, in that order.
  const verdicts = (w: any, event: string, hooks: string[]) => hooks.map((hook) => hooksLog(w).find((l: any) => l.hook === hook && l.event === event)?.verdict)
  const LINES = ['workflow:work', 'workflow:next', 'workflow:batch']

  test('the chat holding tools of lib: its start, prompt and end each log run', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null, [LIB]: OPTED_IN }, files: { ...TOOLS, [OWN]: toolsMarker() } })
    await start($)
    await prompt($)
    await end($)
    expect([verdicts(w, 'SessionStart', ['workflow:work']), verdicts(w, 'UserPromptSubmit', LINES), verdicts(w, 'session.end', ['workflow:work'])])
      .toEqual([['run'], ['run', 'run', 'run'], ['run']])
  })

  test('a chat holding none in an opted-in project: workflow:work and workflow:next log run, workflow:batch stood-down at the prompt and the stop', async ($, on) => {
    const w = mkWorld(on, {})
    await prompt($)
    await managerStop($, w, 'Done.')
    expect([verdicts(w, 'UserPromptSubmit', LINES), verdicts(w, 'Stop', ['workflow:next', 'workflow:batch'])])
      .toEqual([['run', 'run', 'stood-down'], ['run', 'stood-down']])
  })

  test('a chat holding none: its start, prompt and end each log stood-down', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null } })
    await start($)
    await prompt($)
    await end($)
    expect([verdicts(w, 'SessionStart', ['workflow:work']), verdicts(w, 'UserPromptSubmit', LINES), verdicts(w, 'session.end', ['workflow:work'])])
      .toEqual([['stood-down'], ['stood-down', 'stood-down', 'stood-down'], ['stood-down']])
  })
})
