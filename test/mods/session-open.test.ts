// A chat's opening through the hooks module, and the first prompt after it: classic.SessionStart starts no program and leaves
// its event in the session's store, and the first classic.UserPromptSubmit, whoever sent it, runs what the opening left, once:
// the setup and the take ahead of its own hooks, the rest beside them. Two of its lines, the inbox count and the look for
// issues out of the format, wait for GitHub, so nobody waits for them and the next prompt brings them. A prompt that hands
// nothing on leaves all it carried for the next. A compaction runs the steps at once. What each step does:
// session-start.test.ts and crew.test.ts; the folder it takes: work-hook.test.ts; PATH: session-path.test.ts; a kit or plugin
// changed in between: user-prompt-submit.test.ts.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, firstPrompt, managerStop, journaledCall, contextOf, hooksLog, kitLogs, heals, stopNotesKey, stateDueKey, nextRequests, planBatch, planIssue, ghEntry,
  OPEN_ISSUES, HOME, REPO, SID, OPTED_IN, HEAL, SET_UP, SWITCH_ON, SESSION_NOW as NOW,
} from '../lib/mod-world.ts'
import { heldFolder, planPath, workFolder, workMarker, WORK_MARKER } from '../lib/mod-batch.ts'
import { gate, turns, until } from '../lib/mod-clock.ts'
import { changedIssue, inboxReads, isAsked, isLook, looks } from '../lib/mod-format.ts'
import { interruptAt, INTERRUPTS_PROMPT, LOST } from '../lib/mod-interrupt.ts'
import { isRun } from '../lib/mod-programs.ts'

// The take's program, then those of the prompt's own hooks: the passes, the batch refresh and the next step.
const FEED = '/workflow/work/feed.js'
const PASSES = '/workflow/identity/pass-write.js'
const REFRESH = '/workflow/batch/feed.js'
const NEXT = '/workflow/ship/next.js'
const isHeal = (argv: string[]) => argv.some((a) => a.endsWith('/standards.js')) && !argv.some((a) => a.startsWith('--'))
const TRANSCRIPT = `${HOME}/.claude/projects/-w-repo/sess-1.jsonl`
const CREW = `${HOME}/.workkit/markers/claude-crew-record/sess_1`
// The store names of SID's waiting opening and of its stamp of the kit's files.
const WAITING = `workkit:${SID}:start`
const STAMP = `workkit:${SID}:reload-guard`
const HOLDS = 'workkit: this chat holds the work folder harness. Say "continue" to resume its queue'
// A plugin's checkout with a release, so a version asked at the opening would be a program.
const DEV = '/w/dev'

const chat = { session_id: SID, cwd: REPO, transcript_path: TRANSCRIPT }
const open = ($: any, source = 'startup') => $.classic.SessionStart({ source, ...chat } as any)
const prompt = ($: any, text = 'hello') => $.classic.UserPromptSubmit({ prompt: text, ...chat } as any)
const end = ($: any) => $.session.end({ reason: 'other', sessionId: SID, resume: {} } as any)

/**
 * A chat back at its work folder harness, `held` or released, in a world where each step of an opening has a line to say;
 * `more` is the world's own options.
 */
const mkOpening = (on: any, { held = false, env = {}, files = {}, ...more }: any = {}) => mkWorld(on, {
  now: NOW,
  env: { PATH: '/usr/bin:/bin', CLAUDE_CODE_PLUGIN_DIRS: DEV, ...env },
  version: { version: '2.1.327', base: '2.1.327' },
  gh: { issues: [{ number: 1 }], changed: [changedIssue(12, { without: '## Done' })] },
  standards: { heal: HEAL },
  repos: { [REPO]: OPTED_IN, [DEV]: null },
  tags: { [DEV]: 'v1.0.0' },
  files: {
    [WORK_MARKER]: workMarker(workFolder(REPO), held),
    [`${workFolder(REPO)}/session.md`]: '# Session\n\n## Active\n\n- #12: mid-build\n',
    [`${DEV}/.claude-plugin/plugin.json`]: '{ "name": "dev", "version": "1.0.0" }',
    [`${REPO}/CLAUDE.md`]: '# Rules\n\nUse tabs.\n',
    ...files,
  },
  ...more,
})

// A line of each step of an opening, then the first lines a prompt adds of its own, each kind in the order it is said.
const LINES = {
  floor: 'the kit\'s hooks need', inbox: '1 open status:inbox issue.', disk: 'git mv CLAUDE.md AGENTS.md', look: 'FORMAT:', heal: 'issue forms: installed', notes: '#12: mid-build',
  stop: 'at your last stop', profile: 'You are the MANAGER', folder: 'workkit work: ', reload: '/reload-plugins', plugin: 'dev updated from 1.0.0, v1.0.0 to 1.0.0, v1.1.0 since this session started',
}
// Those the first prompt brings, and the two GitHub answers, which the next one does.
const STEPS = ['floor', 'disk', 'heal', 'notes']
const DUE = ['inbox', 'look']
/** The file the folder's inbox count is kept in, the only one there. */
const countFile = (w: any) => [...w.files.keys()].find((path: string) => path.startsWith(`${HOME}/.claude/logs/state-check/`)) as string
/** Resolves once GitHub answered both questions of a chat's first prompt, SID's unless `sid` names another. */
const answered = (w: any, sid = SID) => until(() => w.store.has(stateDueKey(sid)))
/** Which of those lines a result's context holds, in its order, one repeated named twice. */
const said = (r: any) => (r?.additionalContext ?? []).flatMap((c: string) => Object.entries(LINES).filter(([, line]) => c.includes(line)).map(([name]) => name))
/** The lines the owner reads. */
const shown = (w: any) => kitLogs(w).filter((l: string) => !w.debug.includes(l))
/** How often each step of an opening ran. */
const ran = (w: any) => ({
  take: w.runs(FEED).length, heal: heals(w).length, upkeep: w.runs('workkit.js').length, cleanup: w.runs('leftovers.js').length, inbox: inboxReads(w).length, look: looks(w).length,
})
const ONCE = { take: 1, heal: 1, upkeep: 1, cleanup: 1, inbox: 1, look: 1 }

describe('a chat opened and written in', () => {
  for (const source of ['startup', 'resume', 'clear', 'fork']) {
    test(`cases 1 and 2: a start of source ${source} runs no program, adds no context and shows no line; the prompt after it leads with what the start said, in its order, and the owner reads the one line`, async ($, on) => {
      const w = mkOpening(on)
      w.store.set(stopNotesKey(), ['a note'])
      expect(contextOf(await open($, source))).toBe('')
      expect([w.calls, shown(w)]).toEqual([[], []])
      expect(w.store.get(WAITING)).toEqual({ source, cwd: REPO, transcript: TRANSCRIPT, previous: null, at: NOW })
      // Last its own, with no line that the chat holds no folder: the prompt's hooks read what the take left.
      expect(said(await prompt($))).toEqual([...STEPS, 'stop', 'profile'])
      expect(shown(w)).toEqual([HOLDS])
      expect(JSON.parse(w.files.get(CREW)).transcript).toBe(TRANSCRIPT)
    })
  }

  test('cases 3 and 21: GitHub answers before the first prompt is over: it leaves its two lines out all the same, the second brings them alone, the third neither, none of the steps runs again, and each hook logged the start once', async ($, on) => {
    let isFirst = true
    const w: any = mkOpening(on, { holds: (what: any) => (isFirst && isRun(what, NEXT) ? answered(w) : undefined) })
    await open($)
    expect(said(await prompt($))).toEqual([...STEPS, 'profile'])
    isFirst = false
    expect(ran(w)).toEqual(ONCE)
    expect(said(await prompt($))).toEqual([...DUE, 'profile'])
    expect(said(await prompt($))).toEqual(['profile'])
    expect(ran(w)).toEqual(ONCE)
    expect(shown(w)).toEqual([HOLDS])
    const logged = hooksLog(w).filter((l: any) => l.event === 'SessionStart').map((l: any) => l.hook)
    expect(logged).toContain('workflow:reload-guard')
    expect(logged).toHaveLength(new Set(logged).size)
  })

  test('case 4: a /clear\'s start served by a module since reloaded, its event waiting in the store: the first prompt brings the steps\' lines, the cleared session\'s folder among them, and the second GitHub\'s two', async ($, on) => {
    const cleared = `${HOME}/.workkit/markers/claude-work/sess_0`
    const w = mkOpening(on, { files: { [cleared]: workMarker(workFolder(REPO), false) } })
    w.files.delete(WORK_MARKER)
    w.store.set(WAITING, { source: 'clear', cwd: REPO, transcript: null, previous: 'sess-0', at: NOW })
    expect(said(await prompt($)).slice(0, STEPS.length)).toEqual(STEPS)
    expect(w.files.get(WORK_MARKER)).toBe(workMarker(workFolder(REPO)))
    expect(w.store.has(WAITING)).toBe(false)
    await answered(w)
    expect(said(await prompt($))).toEqual([...DUE, 'profile'])
  })

  test('case 10: a chat opened and closed with no prompt, its folder still held as a killed editor leaves it: no file but the hooks log changed, and that by the end alone, no program ran and the store holds nothing of it', async ($, on) => {
    const w = mkOpening(on, { held: true })
    const before = Object.fromEntries(w.files)
    const stamped = w.stored(STAMP)
    await open($)
    await stamped
    await end($)
    const { [`${HOME}/.workkit/hooks.log`]: _, ...after } = Object.fromEntries(w.files) as Record<string, string>
    expect(after).toEqual(before as Record<string, string>)
    expect(hooksLog(w).filter((l: any) => l.event === 'SessionStart' || (l.hook === 'workflow:crew' && l.verdict === 'run'))).toEqual([])
    expect(w.calls).toEqual([])
    expect(w.sessionKeys(SID)).toEqual([])
  })

  test('case 11: a repo workkit sets itself up in: the first prompt\'s own hooks already run as in an opted-in one', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: null }, files: SWITCH_ON, standards: { state: 'undecided', heal: SET_UP } })
    await open($)
    expect(heals(w)).toHaveLength(0)
    const r = await prompt($, 'compact')
    expect(heals(w)).toHaveLength(1)
    expect(said(r)).toContain('folder')
    expect(contextOf(r)).toContain('run the workkit:checkpoint skill before anything else')
  })

  for (const [who, text, origin] of [
    ['the harness', 'hello', { kind: 'plugin', name: 'harness' }],
    ['an agent', '[Subagent hand-back]\nDONE: the tests pass.', { kind: 'composer' }],
  ] as const) {
    test(`case 13: the first prompt is one of ${who}: the steps run at it`, async ($, on) => {
      const w = mkOpening(on)
      let r: any
      on('prompt.submit', async (_: any, e: any) => { r = await prompt($, e.text); return { text: e.text } })
      await open($)
      await $.prompt.submit({ text, wait: false, origin } as any)
      expect(said(r)).toEqual([...STEPS, 'profile'])
      await answered(w)
      expect(ran(w)).toEqual(ONCE)
    })
  }
})

describe('the two lines GitHub must answer first', () => {
  test('case 21: GitHub answers neither question until two prompts are over: neither brings a line of them, the third brings both, the one after none, and each was asked once', async ($, on) => {
    const github = gate()
    const w = mkOpening(on, { holds: (what: any) => (isAsked(what) ? github.out : undefined) })
    await open($)
    expect(said(await prompt($))).toEqual([...STEPS, 'profile'])
    await until(() => inboxReads(w).length + looks(w).length === 2)
    // Claude Code would hold his next message back while a run is going.
    expect(w.runsGoing).toEqual([])
    expect(said(await prompt($))).toEqual(['profile'])
    github.open()
    await answered(w)
    expect(said(await prompt($))).toEqual([...DUE, 'profile'])
    expect(said(await prompt($))).toEqual(['profile'])
    expect(ran(w)).toEqual(ONCE)
  })

  test('case 23: a first prompt whose turn empties the inbox: neither it nor the next says a count, and the next still brings the look\'s line', async ($, on) => {
    const w = mkOpening(on)
    await open($)
    expect(said(await prompt($))).toEqual([...STEPS, 'profile'])
    await answered(w)
    w.gh.issues = []
    await journaledCall($, w, ghEntry({ numbers: [1], add: ['status:specced'], remove: ['status:inbox'] }))
    const next = await prompt($)
    expect(said(next)).toEqual(['look', 'profile'])
    expect(contextOf(next)).not.toContain('status:inbox')
  })

  test('a next prompt 31 minutes after GitHub answered, past the time a count stands for another chat: it brings both lines all the same', async ($, on) => {
    const w = mkOpening(on)
    await open($)
    await prompt($)
    await answered(w)
    w.mtimes.set(countFile(w), NOW)
    w.passes(31 * 60_000)
    expect(said(await prompt($))).toEqual([...DUE, 'profile'])
  })

  test('a turn that moves the inbox while GitHub\'s count is still on its way: that count is told to nobody, so the next chat\'s first prompt asks again', async ($, on) => {
    const github = gate()
    const w = mkOpening(on, { holds: (what: any) => (Array.isArray(what) && what.includes('status:inbox') ? github.out : undefined) })
    await open($)
    await prompt($)
    await until(() => inboxReads(w).length === 1)
    await journaledCall($, w, ghEntry({ numbers: [1], add: ['status:specced'], remove: ['status:inbox'] }))
    github.open()
    await answered(w)
    expect(said(await prompt($))).toEqual(['look', 'profile'])
    await firstPrompt($, { session_id: 'sess-2' })
    await until(() => inboxReads(w).length > 1)
  })

  test('a chat a killed editor left with GitHub\'s answers in the store, opened again: its first prompt tells none of them and counts no open issue', async ($, on) => {
    const w = mkOpening(on)
    w.store.set(stateDueKey(), { cwd: REPO, isCounted: false, format: 'FORMAT: 1 open issue is not in the issue format: #9.' })
    w.store.set(OPEN_ISSUES, { root: REPO, open: { repo: 'acme/repo', numbers: [9], high: [] } })
    await open($, 'resume')
    expect(said(await prompt($))).toEqual([...STEPS, 'profile'])
    expect(nextRequests(w)).toMatchObject([{ open: null }])
  })
})

describe('case 5: a first prompt that hands nothing on', () => {
  /**
   * The world of a chat whose first prompt he interrupted while the program `isAt` tells by its argv ran, all of that prompt
   * over since: the program answered after him, or, a heal at `isCut`, was ended with no answer. GitHub had answered its two
   * questions before that heal did, unless `isAsking` is false. `later` is what a heal run since then answers, the first one's
   * report unless given; `more` is mkOpening's.
   */
  const interrupted = async ($: any, on: any, isAt: (argv: string[], w: any) => boolean, { isCut = false, isAsking = true, later, ...more }: any = {}) => {
    const early = interruptAt((what, w) => Array.isArray(what) && isAt(what, w))
    const holds = async (what: any) => {
      if (isAsking && Array.isArray(what) && isHeal(what)) await answered(w)
      return early.opts.holds(what)
    }
    const w: any = mkOpening(on, { ...more, holds })
    await open($)
    const { heal } = w.standards
    const cutsHeal = () => { if (isCut) w.standards.heal = { dies: 'signal' } }
    expect(said(await early.lose(w, () => prompt($), cutsHeal))).toEqual([])
    w.standards.heal = later ?? heal
    return w
  }
  // A heal of a repo healed already: it has nothing to report.
  const NOTHING_LEFT = { exitCode: 0, stdout: '', stderr: '' }
  // A repo workkit sets up at that prompt, the setup's heal the one his interrupt ends, before anything there is asked of GitHub.
  const SETTING_UP = { isCut: true, isAsking: false, repos: { [REPO]: null }, files: SWITCH_ON, standards: { state: 'undecided', heal: SET_UP } }

  for (const [what, isAt, more] of [
    ['the heal runs, which that ends', isHeal, { isCut: true }],
    ['the heal runs, which answers all the same', isHeal, {}],
    ['the upkeep runs, the heal over', (argv: string[]) => argv.some((a) => a.endsWith('/workkit.js')), { later: NOTHING_LEFT }],
    ['the day is marked, the heal over', (argv: string[], w: any) => argv.includes('get-url') && w.runs('leftovers.js').length > 0, { later: NOTHING_LEFT }],
  ] as const) {
    test(`his interrupt while ${what}: the next prompt brings every line of the steps, GitHub's two among them since they are in, and the one after none`, { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
      await interrupted($, on, isAt, more)
      expect(said(await prompt($))).toEqual([...STEPS, ...DUE, 'profile'])
      expect(said(await prompt($))).toEqual(['profile'])
    })
  }

  test('his interrupt while workkit sets the repo up, which that ends: the next prompt brings every line of the steps, the one after GitHub\'s two, and the one after that none', { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
    const w = await interrupted($, on, isHeal, SETTING_UP)
    expect(said(await prompt($))).toEqual([...STEPS, 'profile'])
    await answered(w)
    expect(said(await prompt($))).toEqual([...DUE, 'profile'])
    expect(said(await prompt($))).toEqual(['profile'])
  })

  for (const [how, isCut] of [['which that ends', true], ['which GitHub answers all the same', false]] as const) {
    test(`case 24: his interrupt while the two questions are out, ${how}: the next prompt asks both again, the one after it brings their lines, and the one after that none`, { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
      const github = gate()
      const early = interruptAt((what) => isRun(what, NEXT), (w) => inboxReads(w).length + looks(w).length === 2)
      const w = mkOpening(on, { holds: (what: any) => (isAsked(what) ? github.out : early.opts.holds(what)) })
      const { gh } = w
      await open($)
      await early.lose(w, () => prompt($), () => { if (isCut) w.gh = 'offline'; github.open() })
      await turns(20)
      w.gh = gh
      expect(said(await prompt($))).toEqual([...STEPS, 'profile'])
      await answered(w)
      expect(said(await prompt($))).toEqual([...DUE, 'profile'])
      expect(said(await prompt($))).toEqual(['profile'])
      expect(ran(w)).toEqual({ ...ONCE, inbox: 2, look: 2 })
    })
  }

  test('his interrupt once the heal had answered, while the next step\'s program runs: the next prompt brings the heal\'s line with no second heal, upkeep or cleanup', { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
    const w = await interrupted($, on, (argv) => isRun(argv, NEXT), { later: NOTHING_LEFT })
    expect(said(await prompt($))).toEqual([...STEPS, ...DUE, 'profile'])
    expect(ran(w)).toMatchObject({ heal: 1, upkeep: 1, cleanup: 1 })
  })

  test('his interrupt while workkit sets the repo up, then the chat closed: its crew record, written by that prompt, is taken away', { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
    const w = await interrupted($, on, isHeal, SETTING_UP)
    expect(JSON.parse(w.files.get(CREW)).session).toBe(SID)
    await end($)
    expect(w.files.get(CREW)).toBe('')
  })

  test('a first prompt a hook beneath blocks: the next brings every line of the steps, none of them run twice, and the one after none', async ($, on) => {
    const answers: any = { UserPromptSubmit: { block: 'Not here.' } }
    const w = mkOpening(on, { answers })
    await open($)
    expect((await prompt($)).block).toBe('Not here.')
    delete answers.UserPromptSubmit
    await answered(w)
    expect(said(await prompt($))).toEqual([...STEPS, ...DUE, 'profile'])
    expect(ran(w)).toEqual(ONCE)
    expect(said(await prompt($))).toEqual(['profile'])
  })
})

describe('a later message that never reaches Claude', () => {
  for (const [how, mk] of [...LOST, ['he stops while the next step\'s program runs', () => interruptAt((what) => isRun(what, NEXT))]] as const) {
    test(`case 26: a message ${how}, carrying a stop's note, a changed kit file, a plugin's new release and GitHub's two lines: the next brings all four, the one after none, and the owner reads the plugin's line once`, { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
      const { opts, lose } = mk()
      const w = mkOpening(on, opts)
      await open($)
      await prompt($)
      await answered(w)
      w.store.set(stopNotesKey(), ['a note'])
      w.touchKit('agents/scout.md', '# scout\n')
      w.passes(60_000)
      w.release(DEV, 'v1.1.0')
      await lose(w, () => prompt($))
      expect(said(await prompt($))).toEqual(['stop', ...DUE, 'profile', 'reload', 'plugin'])
      expect(said(await prompt($))).toEqual(['profile'])
      expect(shown(w).filter((l: string) => l.includes(LINES.plugin))).toHaveLength(1)
    })
  }

  for (const isBlocked of [false, true]) {
    test(`case 27: a second note a stop adds while a message with the first is on its way${isBlocked ? ', which a hook beneath then blocks: the next message brings both' : ': the next message brings the second alone'}, and the one after it neither`, async ($, on) => {
      const answers: any = {}
      let meanwhile: (() => Promise<any>) | null = null
      const holds = (what: any) => {
        if (what !== 'classic.UserPromptSubmit' || !meanwhile) return undefined
        const run = meanwhile
        meanwhile = null
        return run()
      }
      const w = mkWorld(on, { answers, holds, files: heldFolder(REPO) })
      // A stop on a plan whose one batch is `name`, its reply without that batch's line: the note names the batch.
      const stopOn = (name: string) => {
        w.files.set(planPath(REPO), JSON.stringify({ batches: [planBatch(name, 'building', planIssue(12))] }))
        return managerStop($, w, 'Parked #12 at qa.')
      }
      const noted = (r: any) => {
        const notes = (r.additionalContext ?? []).find((c: string) => c.includes(LINES.stop)) ?? ''
        return ['first', 'second'].filter((name) => notes.includes(`• ${name} •`))
      }
      await stopOn('first')
      meanwhile = () => stopOn('second')
      if (isBlocked) answers.UserPromptSubmit = { block: 'Not here.' }
      const r = await prompt($)
      if (!isBlocked) expect(noted(r)).toEqual(['first'])
      delete answers.UserPromptSubmit
      expect(noted(await prompt($))).toEqual(isBlocked ? ['first', 'second'] : ['second'])
      expect(noted(await prompt($))).toEqual([])
    })
  }
})

describe('the first prompt\'s own hooks beside the steps', () => {
  const PLAN = { [planPath(REPO)]: JSON.stringify({ batches: [planBatch('first', 'building', planIssue(12))] }) }
  // What a prompt leaves once its own hooks but the next line ran: the passes written, the plan's refresh started.
  const ownRan = (w: any) => w.runs(PASSES).length > 0 && w.runs(REFRESH).length > 0

  test('case 22: a count still fresh in its cache and a look for issues that is due, slow to answer, on a day already healed: the first prompt says the count and waits for no look, its own hooks run; the next brings the look\'s line alone', async ($, on) => {
    const github = gate()
    let isSlow = false
    const w = mkOpening(on, { files: PLAN, holds: (what: any) => (isSlow && Array.isArray(what) && isLook({ argv: what }) ? github.out : undefined) })
    // Another chat of the day ran the heal and counted the inbox; the folder's look is due again.
    await firstPrompt($, { session_id: 'sess-2' })
    await answered(w, 'sess-2')
    for (const path of [...w.files.keys()]) if (path.includes('/state-check-format/')) w.files.delete(path)
    w.calls.length = 0
    isSlow = true
    await open($)
    expect(said(await prompt($, 'compact'))).toEqual(['floor', 'inbox', 'disk', 'notes', 'profile'])
    await until(() => ownRan(w) && w.runs(NEXT).length > 0)
    github.open()
    await answered(w)
    expect(said(await prompt($))).toEqual(['look', 'profile'])
    expect(ran(w)).toMatchObject({ inbox: 0, look: 1 })
  })

  test('the day of the heal: the next step\'s program starts once the heal is over, though all the others ran beside it', async ($, on) => {
    let early = -1
    const w: any = mkOpening(on, {
      files: PLAN,
      holds: (what: any) => (Array.isArray(what) && isHeal(what)
        ? until(() => ownRan(w)).then(() => turns(20)).then(() => { early = w.runs(NEXT).length })
        : undefined),
    })
    await open($)
    expect(said(await prompt($, 'compact'))).toContain('heal')
    expect([early, w.runs(NEXT).length]).toEqual([0, 1])
  })

  test('the plugins\' releases at the opening slow to come: the compare waits for them, so a release since is told', async ($, on) => {
    const w: any = mkOpening(on, {
      holds: (what: any) => (Array.isArray(what) && what.some((a) => a.startsWith('HEAD@{')) ? until(() => w.runs(PASSES).length > 0).then(() => turns(20)) : undefined),
    })
    await open($)
    w.passes(60_000)
    w.release(DEV, 'v1.1.0')
    expect(contextOf(await prompt($))).toContain('dev updated from 1.0.0, v1.0.0 to 1.0.0, v1.1.0 since this session started')
  })
})

describe('a compaction', () => {
  test('cases 6 and 21: a start of source compact brings the steps\' lines at once, the crew record among what it leaves; the next prompt brings GitHub\'s two alone, and the one after none', async ($, on) => {
    const w = mkOpening(on)
    expect(said(await open($, 'compact'))).toEqual(STEPS)
    expect(shown(w)).toEqual([HOLDS])
    expect(JSON.parse(w.files.get(CREW)).transcript).toBe(TRANSCRIPT)
    await answered(w)
    expect(said(await prompt($))).toEqual([...DUE, 'profile'])
    expect(said(await prompt($))).toEqual(['profile'])
    expect(ran(w)).toEqual(ONCE)
  })

  test('case 6: a compaction with the opening still waiting: the steps run once, at it, and the next prompt runs none', async ($, on) => {
    const w = mkOpening(on)
    await open($)
    expect(said(await open($, 'compact'))).toEqual(STEPS)
    expect(w.store.has(WAITING)).toBe(false)
    await answered(w)
    expect(said(await prompt($))).toEqual([...DUE, 'profile'])
    expect(ran(w)).toEqual(ONCE)
    expect(shown(w)).toEqual([HOLDS])
  })
})

describe('case 14: WORKKIT_HOOKS_OFF=1', () => {
  const NONE = { take: 0, heal: 0, upkeep: 0, cleanup: 0, inbox: 0, look: 0 }

  test('a start and a prompt: no step runs, nothing is said, and no opening waits', async ($, on) => {
    const w = mkOpening(on, { env: { WORKKIT_HOOKS_OFF: '1' } })
    expect(contextOf(await open($))).toBe('')
    expect(w.store.has(WAITING)).toBe(false)
    expect(contextOf(await prompt($))).toBe('')
    expect([ran(w), shown(w)]).toEqual([NONE, []])
  })

  test('an opening left waiting from before the switch: a prompt runs no step, and the opening waits on', async ($, on) => {
    const w = mkOpening(on, { env: { WORKKIT_HOOKS_OFF: '1' } })
    const opening = { source: 'startup', cwd: REPO, transcript: TRANSCRIPT, previous: null, at: NOW }
    w.store.set(WAITING, opening)
    expect(contextOf(await prompt($))).toBe('')
    expect([ran(w), w.store.get(WAITING)]).toEqual([NONE, opening])
  })
})
