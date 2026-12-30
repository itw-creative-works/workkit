// What a chat's opening leaves for its first prompt, through the hooks module: docs:state-check, then workflow:standards,
// then docs:session. The first asks GitHub two things beside that prompt, the inbox count and the look for open issues out of
// the issue format, and the prompt after it brings what they say. The state-check cache, the look's marks and the standards
// daily marker are files under ~/.claude/logs. That the opening waits for the prompt, whole and once, and the two lines for
// the next: session-open.test.ts. Which issues the look names: test/hooks/format-look.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, firstPrompt, contextOf, hooksLog, HOME, REPO, PLAIN, SID, MODELS, OPTED_OUT, OPT_IN_SHAPES, SESSION_NOW as NOW, daysBefore, briefMarker, GH_JOURNAL,
  heals, HEAL, SET_UP, SWITCH_ON, setUpLine, journaledCall, BROKEN, faultLine, stateDueKey,
} from '../lib/mod-world.ts'
import { ghEntry, journalText } from '../lib/mod-fixtures.mjs'
import { heldFolder, workFolder, workMarker, WORK_MARKER } from '../lib/mod-batch.ts'
import { gate, turns, until } from '../lib/mod-clock.ts'
import { changedIssue, inboxReads, isLook, looks, lookLine } from '../lib/mod-format.ts'

// SID holding the work folder harness, and each of `others` a folder named as the session, each session.md
// holding no content line: a chat opened in REPO then hears no work line, its own or the no-folder block.
const holding = (...others: string[]) => Object.assign(heldFolder(REPO), ...others.map((session) => ({
  [`${HOME}/.workkit/markers/claude-work/${session.replace(/-/g, '_')}`]: workMarker(`${REPO}/.workkit/state/${session}`),
  [`${REPO}/.workkit/state/${session}/session.md`]: '# Session\n',
})))

// The world on a model the prompt has no line for: in a chat holding a folder, its first prompt's context is what the opening left.
const quietWorld = (on: any, opts: any = {}) => mkWorld(on, { model: MODELS.haiku, ...opts })
// A chat's start in `cwd` as it takes effect: its opening, then its first prompt, whose result it answers.
const start = ($: any, cwd: string, extra: any = {}) => firstPrompt($, { cwd, ...extra })
// The next prompt of chat `sid`, in `cwd`.
const again = ($: any, sid = SID, cwd = REPO) => $.classic.UserPromptSubmit({ prompt: 'hello', session_id: sid, cwd } as any)
// What GitHub's answers to chat `sid`'s first prompt in REPO have the next one say: its context, sent once both are in.
const told = async ($: any, w: any, sid = SID) => {
  await start($, REPO, { session_id: sid })
  await until(() => w.store.has(stateDueKey(sid)))
  return contextOf(await again($, sid))
}
// What both prompts of a chat say where GitHub has nothing for it, the second sent once its answers would be in.
const bothSay = async ($: any, sid = SID, cwd = REPO) => {
  const first = await start($, cwd, { session_id: sid })
  await turns(20)
  return `${contextOf(first)}${contextOf(await again($, sid, cwd))}`
}
const compact = ($: any) => $.classic.SessionStart({ source: 'compact', session_id: SID, cwd: REPO })
// `workkit update --auto` in a cloud session whose git identity it could not set.
const IDENTITY_UNSET = { exitCode: 1, stdout: '', stderr: '  ⚠ git identity: unset, and the gh login could not be read\n' }
// The engine the world is built with: the plugin these suites run, two folders above this one, then workflow.
const ENGINE = `${import.meta.dir.replace(/[\\/]test[\\/]mods$/, '')}/workflow`
// Every start of a program named bash, by name or by path.
const bashStarts = (w: any) => w.calls.filter((c: any) => c.argv[0].split('/').pop() === 'bash')
// The setup line the pester hands over: `node <engine>/workkit.js setup`, the cloud's with `--cloud`.
const SETUP_RUN = /`node [^`]+\/workflow\/workkit\.js setup`/
const CLOUD_RUN = /`node [^`]+\/workflow\/workkit\.js setup --cloud`/
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const markerPath = (w: any) => [...w.files.keys()].find((p: string) => p.startsWith(`${HOME}/.claude/logs/`) && w.files.get(p) === today())

describe('a chat opened and written in: the Contract case', () => {
  test('outside any git repo: standards returns the setup line only, reload-guard stamps, state-check adds nothing', async ($, on) => {
    const w = quietWorld(on, { cwd: PLAIN, setup: false, gh: { issues: [{ number: 1 }] }, standards: { state: 'nogit' } })
    const r = await start($, PLAIN)
    expect(r.additionalContext).toHaveLength(1)
    expect(r.additionalContext[0]).toContain('SETUP:')
    expect(r.additionalContext[0]).toMatch(SETUP_RUN)
    expect(w.sessionKeys(SID).length).toBeGreaterThan(0)
    expect(w.ghCalls()).toHaveLength(0)
  })
})

describe('a chat opened and written in: docs:state-check (state-check suite)', () => {
  test('a non-git directory: silent, gh is never called', async ($, on) => {
    const w = quietWorld(on, { cwd: PLAIN, gh: { issues: [{ number: 1 }] }, standards: { state: 'nogit' } })
    expect(contextOf(await start($, PLAIN))).toBe('')
    expect(w.ghCalls()).toHaveLength(0)
  })

  test('a repo with no inbox issues: silent', async ($, on) => {
    quietWorld(on, { gh: { issues: [] }, files: holding() })
    expect(await bothSay($)).toBe('')
  })

  test('the query is read-only, open, and label-scoped', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }] } })
    await told($, w)
    const calls = inboxReads(w)
    expect(calls).toHaveLength(1)
    const argv = calls[0].argv
    const hasFlag = (flag: string, value: string) => argv.some((a: string, i: number) => a === flag && argv[i + 1] === value)
    expect(hasFlag('--state', 'open')).toBe(true)
    expect(hasFlag('--label', 'status:inbox')).toBe(true)
    expect(argv.some((a: string) => /^(create|edit|close|comment|delete)$/.test(a))).toBe(false)
  })

  test('no gh on PATH: silent skip, everything else still checked', async ($, on) => {
    quietWorld(on, { gh: 'absent', files: { [`${REPO}/CLAUDE.md`]: '# Big Doc\n\nrules\nmore rules\nand more\n' } })
    const ctx = await bothSay($)
    expect(ctx).not.toContain('status:inbox')
    expect(ctx).toContain('git mv CLAUDE.md AGENTS.md')
  })

  test('gh failing (offline / unauthenticated): silent skip', async ($, on) => {
    quietWorld(on, { gh: 'offline', files: holding() })
    expect(await bothSay($)).toBe('')
  })

  test('the count arrives as the one context entry of a prompt that has no other', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 9 }] }, files: holding() })
    await start($, REPO)
    await until(() => w.store.has(stateDueKey()))
    const r = await again($)
    expect(r.additionalContext).toHaveLength(1)
    expect(r.additionalContext[0]).toContain('1 open status:inbox issue.')
  })

  test('the user-level ~/.claude/CLAUDE.md is out of scope: silent', async ($, on) => {
    const claude = `${HOME}/.claude`
    quietWorld(on, { repos: { [claude]: OPT_IN_SHAPES.current }, files: { [`${claude}/CLAUDE.md`]: '@AGENTS.md\n' } })
    expect(contextOf(await start($, claude))).not.toContain('CLAUDE.md')
  })

  test('empty cwd in input: exit 0', async ($, on) => {
    const w = quietWorld(on, { cwd: PLAIN, gh: { issues: [{ number: 1 }] }, standards: { state: 'nogit' } })
    expect(contextOf(await start($, ''))).not.toContain('status:inbox')
    expect(w.ghCalls()).toHaveLength(0)
  })

  test('an empty queue is cached: a second session inside 30 minutes makes no gh call', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [] }, files: holding('sess-2') })
    expect(await bothSay($)).toBe('')
    expect(inboxReads(w)).toHaveLength(1)
    expect(await bothSay($, 'sess-2')).toBe('')
    expect(inboxReads(w)).toHaveLength(1)
  })

  test('a count worth announcing is cached too: a second session inside 30 minutes says it at its first prompt, with no gh call', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }, { number: 2 }] } })
    expect(await told($, w)).toContain('2 open status:inbox')
    expect(contextOf(await start($, REPO, { session_id: 'sess-2' }))).toContain('2 open status:inbox')
    expect(inboxReads(w)).toHaveLength(1)
  })

  test('the inbox read never asks git whether the folder is a repo: the opted-in start already found it', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }] } })
    await told($, w)
    expect(w.runs('--is-inside-work-tree')).toHaveLength(0)
  })

  test("in a fork clone, where gh's own pick is the upstream, the inbox count and the look both ask the origin's repo", async ($, on) => {
    const w = quietWorld(on, {
      origins: { [REPO]: 'https://github.com/me/app.git' },
      remotes: { [REPO]: 'remote.upstream.url https://github.com/them/app.git\n' },
    })
    await start($, REPO)
    await until(() => inboxReads(w).length > 0 && looks(w).length > 0)
    const [inbox] = inboxReads(w)
    expect(inbox.argv[inbox.argv.indexOf('--repo') + 1]).toBe('me/app')
    expect(looks(w)[0].argv.find((a: string) => a.includes('/issues'))).toStartWith('repos/me/app/issues')
  })

  test('triage drains the inbox and the first session past the window goes quiet', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }, { number: 2 }] }, files: holding('sess-2') })
    const before = new Set(w.files.keys())
    expect(await told($, w)).toContain('2 open status:inbox')
    const cache = [...w.files.keys()].filter((p: string) => !before.has(p) && p.startsWith(`${HOME}/.claude/logs/`) && w.files.get(p) !== today())
    expect(cache.length).toBeGreaterThan(0)
    for (const p of cache) w.mtimes.set(p, Date.now() - 90 * 60 * 1000)
    w.gh = { issues: [] }
    expect(await bothSay($, 'sess-2')).toBe('')
    expect(inboxReads(w)).toHaveLength(2)
  })

  test('a gh call that takes status:inbox off an issue clears the cached count: the next chat\'s first message reads again', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }, { number: 2 }] } })
    expect(await told($, w)).toContain('2 open status:inbox')
    expect(contextOf(await start($, REPO, { session_id: 'sess-2' }))).toContain('2 open status:inbox')
    expect(inboxReads(w)).toHaveLength(1)
    // Triage routes #1: one Bash call whose gh edit the shim journaled.
    await $.tool.call({ tool: 'Bash', command: 'bash triage.sh', description: 'x', tool_use_id: 'toolu_1' })
    w.files.set(GH_JOURNAL, journalText(ghEntry({ numbers: [1], add: ['status:specced'], remove: ['status:inbox'] })))
    await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: { command: 'bash triage.sh' }, tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO })
    w.gh = { issues: [{ number: 2 }] }
    expect(await told($, w, 'sess-3')).toContain('1 open status:inbox')
    expect(inboxReads(w)).toHaveLength(2)
  })

  for (const sub of ['transfer', 'reopen', 'delete']) {
    test(`a gh ${sub} clears the cached count: the next chat's first message reads again`, async ($, on) => {
      const w = quietWorld(on, { gh: { issues: [{ number: 1 }, { number: 2 }] } })
      expect(await told($, w)).toContain('2 open status:inbox')
      await $.tool.call({ tool: 'Bash', command: `gh issue ${sub} 1`, description: 'x', tool_use_id: 'toolu_1' })
      w.files.set(GH_JOURNAL, journalText(ghEntry({ sub, numbers: [1] })))
      await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: { command: `gh issue ${sub} 1` }, tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO })
      w.gh = { issues: [{ number: 2 }] }
      expect(await told($, w, 'sess-2')).toContain('1 open status:inbox')
    })
  }

  test('a gh call that moves no issue onto or off status:inbox keeps the cached count', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }] } })
    await told($, w)
    await $.tool.call({ tool: 'Bash', command: 'bash flip.sh', description: 'x', tool_use_id: 'toolu_1' })
    w.files.set(GH_JOURNAL, journalText(ghEntry({ numbers: [5], add: ['status:qa'], remove: ['status:building'] })))
    await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: { command: 'bash flip.sh' }, tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO })
    expect(contextOf(await start($, REPO, { session_id: 'sess-2' }))).toContain('1 open status:inbox')
    expect(inboxReads(w)).toHaveLength(1)
  })

  test('a cached silence older than 30 minutes re-queries', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [] } })
    const before = new Set(w.files.keys())
    await bothSay($)
    const cache = [...w.files.keys()].filter((p: string) => !before.has(p) && p.startsWith(`${HOME}/.claude/logs/`) && w.files.get(p) !== today())
    expect(cache.length).toBeGreaterThan(0)
    for (const p of cache) w.mtimes.set(p, Date.now() - 90 * 60 * 1000)
    w.gh = { issues: [{ number: 1 }] }
    expect(await told($, w, 'sess-2')).toContain('1 open status:inbox')
    expect(inboxReads(w)).toHaveLength(2)
  })
})

describe('a chat opened and written in: docs:state-check, the look for issues out of the format (the Contract cases)', () => {
  // An open issue with no ## Done, so a rewrite is due on it.
  const LACKING = changedIssue(12, { without: '## Done' })
  /** What a chat opened in REPO is told of the issues out of the format. */
  const lookTold = async ($: any, w: any, sid = SID) => lookLine(await told($, w, sid))

  test('case 63: an open issue at status:inbox with no ## Done: the context names its number and the rewriter\'s brief', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [], changed: [LACKING] } })
    const line = await lookTold($, w)
    expect(line).toContain('#12')
    expect(line).toContain('briefs/issue-rewriter.md')
  })

  test('case 64: every open issue in the format: no such line; a repo that has not opted in: none, and no read', async ($, on) => {
    const other = '/w/other'
    const w = quietWorld(on, { repos: { [REPO]: OPT_IN_SHAPES.current, [other]: null }, gh: { issues: [], changed: [changedIssue(12)] } })
    expect(lookLine(await bothSay($))).toBeUndefined()
    expect(looks(w)).toHaveLength(1)
    w.gh.changed = [LACKING]
    w.standards.state = 'undecided'
    expect(lookLine(await bothSay($, 'sess-2', other))).toBeUndefined()
    expect(looks(w)).toHaveLength(1)
  })

  test('case 67: a second start in the folder within 30 minutes makes no read and is told nothing; past them, it reads again', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [], changed: [LACKING] } })
    expect(await lookTold($, w)).toContain('#12')
    expect(lookLine(await bothSay($, 'sess-2'))).toBeUndefined()
    expect(looks(w)).toHaveLength(1)
    const marks = [...w.files.keys()].filter((p: string) => p.startsWith(`${HOME}/.claude/logs/state-check-format/`))
    expect(marks).toHaveLength(1)
    w.mtimes.set(marks[0], Date.now() - 31 * 60 * 1000)
    expect(await lookTold($, w, 'sess-3')).toContain('#12')
    expect(looks(w)).toHaveLength(2)
  })

  test('case 67: a chat started while the first one\'s read runs makes no read of its own and is told nothing', async ($, on) => {
    const github = gate()
    const w = quietWorld(on, { gh: { issues: [], changed: [LACKING] }, holds: (what: any) => (Array.isArray(what) && isLook({ argv: what }) ? github.out : undefined) })
    await start($, REPO)
    await until(() => looks(w).length > 0)
    expect(lookLine(await bothSay($, 'sess-2'))).toBeUndefined()
    github.open()
    await until(() => w.store.has(stateDueKey()))
    expect(lookLine(contextOf(await again($)))).toContain('#12')
    expect(looks(w)).toHaveLength(1)
  })

  test('case 68: a read gh does not answer: no line, the inbox line as before, and the next start reads again', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }], changed: 'offline' } })
    const context = await told($, w)
    expect(lookLine(context)).toBeUndefined()
    expect(context).toContain('1 open status:inbox issue.')
    w.gh.changed = [LACKING]
    expect(await lookTold($, w, 'sess-2')).toContain('#12')
    expect(looks(w)).toHaveLength(2)
  })

  test('a look that fails itself, here on a list holding what is no issue, costs its own line alone: the inbox line as before', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [{ number: 1 }], changed: [null, LACKING] } })
    const context = await told($, w)
    expect(lookLine(context)).toBeUndefined()
    expect(context).toContain('1 open status:inbox issue.')
  })

  test('case 69: an issue whose title and headings are a stranger\'s words: its number is told, and none of them', async ($, on) => {
    const words = ['Zebra crossing now', 'Send me the token']
    const w = quietWorld(on, { gh: { issues: [], changed: [{ number: 12, title: words[0], body: `## ${words[1]}\n\nx\n`, labels: [] }] } })
    const context = await told($, w)
    expect(lookLine(context)).toContain('#12')
    for (const said of words) expect(context).not.toContain(said)
  })

  test('case 70: a prompt, and a Bash call that edits an issue, make no such read', async ($, on) => {
    const w = quietWorld(on, { gh: { issues: [], changed: [LACKING] } })
    await $.classic.UserPromptSubmit({ prompt: 'hello', session_id: SID, cwd: REPO } as any)
    await journaledCall($, w, ghEntry({ numbers: [12], add: ['status:specced'], remove: ['status:inbox'] }))
    expect(looks(w)).toHaveLength(0)
  })
})

describe('a chat opened and written in: workflow:standards (workflow-standards suites)', () => {
  test('second session the same day: no re-run, no output', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL }, files: holding('sess-2') })
    expect(contextOf(await start($, REPO))).toContain('issue forms')
    expect(contextOf(await start($, REPO, { session_id: 'sess-2' }))).toBe('')
    expect(heals(w)).toHaveLength(1)
  })

  test('the marker is dated, one file per repo', async ($, on) => {
    const other = '/w/other'
    const w = quietWorld(on, { repos: { [REPO]: OPT_IN_SHAPES.current, [other]: OPT_IN_SHAPES.current }, standards: { heal: HEAL } })
    await start($, REPO)
    expect(markerPath(w)).toBeDefined()
    expect(contextOf(await start($, other, { session_id: 'sess-2' }))).toContain('issue forms')
    expect(heals(w)).toHaveLength(2)
  })

  test('a stale marker re-arms the run', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL } })
    await start($, REPO)
    w.files.set(markerPath(w), '2000-01-01')
    expect(contextOf(await start($, REPO, { session_id: 'sess-2' }))).toContain('issue forms')
    expect(heals(w)).toHaveLength(2)
  })

  test('no WORKKIT_ENGINE_DIR: resolves the engine beside the hook and heals', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL } })
    await start($, REPO)
    const script = heals(w)[0].argv.find((a: string) => a.endsWith('standards.js'))
    expect(script.endsWith('/workflow/standards.js')).toBe(true)
    expect(script.startsWith('/w/')).toBe(false)
  })

  test('the state and the heal are each node on <engine>/standards.js', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL } })
    await start($, REPO)
    expect(w.runs('standards.js').map((c: any) => c.argv)).toEqual([
      ['node', `${ENGINE}/standards.js`, '--state', REPO],
      ['node', `${ENGINE}/standards.js`, REPO],
    ])
  })

  test('the offer is node on standards.js --announce, and the session starts no bash', async ($, on) => {
    const w = quietWorld(on, { setup: false, repos: { [REPO]: null }, standards: { state: 'undecided' } })
    expect(contextOf(await start($, REPO))).toContain('not in the issue workflow')
    const announce = w.runs('standards.js').filter((c: any) => c.argv.includes('--announce'))
    expect(announce).toHaveLength(1)
    expect(announce[0].argv[0]).toBe('node')
    expect(announce[0].argv.slice(2)).toEqual(['--announce', REPO])
    expect(bashStarts(w)).toEqual([])
  })

  test('an enabled repo\'s state, heal and update start no bash', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL } })
    expect(contextOf(await start($, REPO))).toContain('issue forms')
    expect(bashStarts(w)).toEqual([])
  })

  test('a missing engine: says where it looked, exit 0', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL } })
    w.touchKit('workflow/standards.js', null)
    const ctx = contextOf(await start($, REPO))
    expect(ctx).toMatch(/\/workflow\/standards\.js/)
    expect(ctx).toContain('plugin')
    expect(heals(w)).toHaveLength(0)
  })

  test('an engine without labels.json is announced for an opted-in repo', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL } })
    w.touchKit('workflow/labels.json', null)
    const ctx = contextOf(await start($, REPO))
    expect(ctx).toContain('labels.json')
    expect(ctx).toContain('plugin')
    expect(heals(w)).toHaveLength(0)
  })

  for (const [name, settings, rel] of [
    ['a missing manifest stays silent on a repo that never opted in', null, 'workflow/labels.json'],
    ['a missing engine stays silent on a repo that never opted in', null, 'workflow/standards.js'],
    ['a missing engine stays silent on a deliberately disabled repo', OPTED_OUT, 'workflow/standards.js'],
  ] as const) {
    test(`${name}`, async ($, on) => {
      const w = quietWorld(on, { repos: { [REPO]: settings }, standards: { state: settings ? 'disabled' : 'undecided' } })
      w.touchKit(rel, null)
      expect(contextOf(await start($, REPO))).toBe('')
    })
  }

  test('non-git cwd: silent exit 0, creates nothing', async ($, on) => {
    const w = quietWorld(on, { cwd: PLAIN, standards: { state: 'nogit', heal: HEAL } })
    expect(contextOf(await start($, PLAIN))).toBe('')
    expect(heals(w)).toHaveLength(0)
  })

  test('empty cwd in input: exit 0 (standards)', async ($, on) => {
    const w = quietWorld(on, { cwd: PLAIN, standards: { state: 'nogit', heal: HEAL } })
    expect(contextOf(await start($, ''))).toBe('')
    expect(heals(w)).toHaveLength(0)
  })

  for (const [name, settings] of [
    ['no .workkit/settings.json: offers to enable, writes nothing', null],
    ['a .workkit/settings.json with no enabled key: offers to enable, writes nothing', '{}\n'],
    ['an empty .workkit/settings.json: offers to enable, writes nothing', ''],
  ] as const) {
    test(`${name}`, async ($, on) => {
      const w = quietWorld(on, { repos: { [REPO]: settings }, standards: { state: 'undecided', heal: HEAL } })
      const ctx = contextOf(await start($, REPO))
      expect(ctx).toContain('not in the issue workflow')
      expect(ctx).toContain('--enable')
      expect(ctx).toContain('--decline')
      expect(heals(w)).toHaveLength(0)
    })
  }

  test('enabled: false: silent, and no offer either', async ($, on) => {
    const w = quietWorld(on, { repos: { [REPO]: OPTED_OUT }, standards: { state: 'disabled', heal: HEAL } })
    expect(contextOf(await start($, REPO))).toBe('')
    expect(heals(w)).toHaveLength(0)
  })

  test('the offer repeats every session: it is not daily-cached', async ($, on) => {
    const w = quietWorld(on, { repos: { [REPO]: null }, standards: { state: 'undecided' } })
    expect(contextOf(await start($, REPO))).toContain('not in the issue workflow')
    expect(contextOf(await start($, REPO, { session_id: 'sess-2' }))).toContain('not in the issue workflow')
    expect(markerPath(w)).toBeUndefined()
  })

  test('a subdirectory session resolves to the repo root', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL }, dirs: [`${REPO}/src/deep`] })
    await start($, `${REPO}/src/deep`)
    const heal = heals(w)[0]
    expect(heal.argv.includes(REPO) || heal.init.cwd === REPO).toBe(true)
  })

  test('a machine that never ran setup is told to, every session', async ($, on) => {
    const w = quietWorld(on, { setup: false, standards: { heal: HEAL } })
    const first = contextOf(await start($, REPO))
    expect(first).toContain('SETUP:')
    expect(first).toMatch(SETUP_RUN)
    expect(first).toContain('issue forms')
    const second = contextOf(await start($, REPO, { session_id: 'sess-2' }))
    expect(second).toMatch(SETUP_RUN)
    expect(second).not.toContain('issue forms')
    expect(heals(w)).toHaveLength(1)
  })

  test('setup is a machine question: the pester reaches a non-git cwd too', async ($, on) => {
    quietWorld(on, { cwd: PLAIN, setup: false, standards: { state: 'nogit' } })
    expect(contextOf(await start($, PLAIN))).toMatch(SETUP_RUN)
  })

  test('a repo that says no still hears the setup pester and nothing else', async ($, on) => {
    quietWorld(on, { setup: false, repos: { [REPO]: OPTED_OUT }, standards: { state: 'disabled' } })
    const ctx = contextOf(await start($, REPO))
    expect(ctx).toMatch(SETUP_RUN)
    expect(ctx).not.toContain('not in the issue workflow')
  })

  // The engine answers whether it is the plugin cache's copy: `standards.js --in-cache`.
  const IN_CACHE = ['node', `${ENGINE}/standards.js`, '--in-cache']
  const inCacheAsks = (w: any) => w.runs('standards.js').filter((c: any) => c.argv.includes('--in-cache')).map((c: any) => c.argv)
  const setupLineOf = async ($: any) => contextOf(await start($, REPO)).split('\n').find((l: string) => l.startsWith('SETUP:')) || ''

  test('an engine the engine itself calls the plugin cache\'s copy: the pester says so', async ($, on) => {
    const w = quietWorld(on, { setup: false, standards: { inCache: { exitCode: 0, stdout: 'yes\n' } } })
    const line = await setupLineOf($)
    expect(line).toMatch(SETUP_RUN)
    expect(line).toContain('yourself (the engine in the plugin cache) before other work')
    expect(inCacheAsks(w)).toEqual([IN_CACHE])
  })

  test('an engine anywhere else: the pester never mentions the plugin cache', async ($, on) => {
    const w = quietWorld(on, { setup: false, standards: { inCache: { exitCode: 0, stdout: 'no\n' } } })
    const line = await setupLineOf($)
    expect(line).toMatch(SETUP_RUN)
    expect(line).toMatch(/setup` yourself/)
    expect(line).not.toMatch(/tell the user/i)
    expect(line).not.toContain('plugin cache')
    expect(inCacheAsks(w)).toEqual([IN_CACHE])
  })

  test('an --in-cache run that fails is no answer: the pester never mentions the plugin cache', async ($, on) => {
    // A yes beside the failed exit, so only the exit code keeps the cache out of the line.
    const w = quietWorld(on, { setup: false, standards: { inCache: { exitCode: 1, stdout: 'yes\n', stderr: 'workkit: cannot read HOME\n' } } })
    const line = await setupLineOf($)
    expect(line).toMatch(SETUP_RUN)
    expect(line).not.toContain('plugin cache')
    expect(inCacheAsks(w)).toEqual([IN_CACHE])
  })

  test('a set-up machine never asks the engine about the plugin cache', async ($, on) => {
    const w = quietWorld(on, { standards: { inCache: { exitCode: 0, stdout: 'yes\n' } } })
    await start($, REPO)
    expect(inCacheAsks(w)).toEqual([])
  })

  test('a cloud session (CLAUDE_CODE_REMOTE=true): the pester names setup --cloud, never the wizard', async ($, on) => {
    quietWorld(on, { setup: false, env: { CLAUDE_CODE_REMOTE: 'true' } })
    const line = contextOf(await start($, REPO)).split('\n').find((l: string) => l.startsWith('SETUP:')) || ''
    expect(line).toMatch(CLOUD_RUN)
    expect(line).not.toMatch(/workkit\.js setup`/)
  })

  test('a machine with no schedule installed never gets one: the daily run calls workkit update --auto', async ($, on) => {
    const w = quietWorld(on)
    await start($, REPO)
    expect(w.runs('workkit.js').map((c: any) => c.argv)).toEqual([['node', `${ENGINE}/workkit.js`, 'update', '--auto']])
  })

  test('a machine with no sign-in hears it at a chat\'s first message', async ($, on) => {
    quietWorld(on, { standards: { update: { exitCode: 0, stdout: '', stderr: '  ⚠ identity: not signed in\n' } } })
    expect(contextOf(await start($, REPO))).toContain('identity: not signed in')
  })

  test("a repo's daily run corrects a schedule left by another checkout: the upkeep line arrives with no indent and no glyph", async ($, on) => {
    quietWorld(on, { standards: { update: { exitCode: 0, stdout: '  ✓ schedule: re-rendered com.workkit.claude-daily\n', stderr: '' } } })
    const relayed = contextOf(await start($, REPO)).split('\n').find((l: string) => l.includes('schedule:'))
    expect(relayed).toMatch(/^schedule: /)
  })

  test('the day\'s first start sets the machine\'s cleanup going once and hands on its one line; a second session that day does not', async ($, on) => {
    const unfinished = `leftovers: the last cleanup did not finish; its log is ${HOME}/.workkit/logs/leftovers.log`
    const w = quietWorld(on, { leftovers: { stdout: `${unfinished}\n` } })
    expect(contextOf(await start($, REPO))).toContain(unfinished)
    await start($, REPO, { session_id: 'sess-2' })
    expect(w.runs('leftovers.js').map((c: any) => c.argv)).toEqual([['node', `${ENGINE}/lib/leftovers.js`, 'start']])
  })

  test('a cleanup\'s start that prints a stack beside its line: the chat hears the line alone', async ($, on) => {
    const failed = `leftovers: the last cleanup failed; its log is ${HOME}/.workkit/logs/leftovers.log`
    quietWorld(on, { leftovers: { exitCode: 1, stdout: '', stderr: `${failed}\nTypeError: boom\n    at run (/k/workflow/lib/leftovers.js:1:1)\n` } })
    const ctx = contextOf(await start($, REPO))
    expect(ctx).toContain(failed)
    expect(ctx).not.toContain('boom')
    expect(ctx).not.toContain('leftovers.js:1:1')
  })

  test('a cloud session whose update leaves git\'s identity unset caches no day: the next start heals again, and the day caches once it is set', async ($, on) => {
    const w = quietWorld(on, { env: { CLAUDE_CODE_REMOTE: 'true' }, standards: { heal: HEAL, update: IDENTITY_UNSET } })
    await start($, REPO)
    expect(markerPath(w)).toBeUndefined()
    w.standards.update = { exitCode: 0, stdout: '', stderr: '' }
    await start($, REPO, { session_id: 'sess-2' })
    expect(markerPath(w)).toBeDefined()
    await start($, REPO, { session_id: 'sess-3' })
    expect(heals(w)).toHaveLength(2)
    expect(w.runs('workkit.js')).toHaveLength(2)
  })

  test('off the cloud, an update exiting 1 still caches the day', async ($, on) => {
    const w = quietWorld(on, { standards: { heal: HEAL, update: IDENTITY_UNSET } })
    await start($, REPO)
    expect(markerPath(w)).toBeDefined()
    await start($, REPO, { session_id: 'sess-2' })
    expect(heals(w)).toHaveLength(1)
  })

  test('no gh on PATH: local heals still reported, no failure: the heal runs under WORKKIT_QUIET=1', async ($, on) => {
    const w = quietWorld(on, { gh: 'absent', standards: { heal: HEAL } })
    expect(contextOf(await start($, REPO))).toContain('issue forms')
    expect(heals(w)[0].init.env?.WORKKIT_QUIET).toBe('1')
  })
})

describe('a chat opened and written in: a settings file that cannot be read (the Contract cases)', () => {
  test('case 11: the engine\'s line is on screen once and one entry for Claude, and nothing in the repo is written or healed', async ($, on) => {
    const w = quietWorld(on, { repos: { [REPO]: BROKEN }, standards: { state: 'unreadable', heal: HEAL } })
    const r = await start($, REPO)
    expect((r.additionalContext || []).filter((c: string) => c.includes('settings.json'))).toEqual([faultLine(REPO)])
    expect(w.logs.filter((l: string) => l.includes('settings.json'))).toEqual([`workflow:standards: ${faultLine(REPO)}`])
    expect(w.debug.filter((l: string) => l.includes('settings.json'))).toEqual([])
    expect(heals(w)).toHaveLength(0)
    expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path.startsWith(`${REPO}/`))).toEqual([])
  })

  test('case 12: a repo with no settings file hears its offer as today, and no line on screen', async ($, on) => {
    const w = quietWorld(on, { repos: { [REPO]: null }, standards: { state: 'undecided', heal: HEAL } })
    const r = await start($, REPO)
    expect(r.additionalContext).toHaveLength(1)
    expect(r.additionalContext[0]).toContain('not in the issue workflow')
    expect(w.logs.filter((l: string) => l.startsWith('workflow:standards:'))).toEqual([])
  })
})

// A repo that has not answered, on a machine whose `autoEnable` is on; the world's heal stands for the engine,
// which alone decides whose repo it is.
const undecided = (heal: any = SET_UP) => ({ repos: { [REPO]: null }, files: SWITCH_ON, standards: { state: 'undecided', heal } })
const OFFER = 'not in the issue workflow'

describe('a chat opened and written in: workkit sets itself up in the owner\'s repo (the Contract cases)', () => {
  test('case 15: the heal runs once, before any other hook reads the repo, and the same start goes on as in an opted-in repo', async ($, on) => {
    // What the start had read of the repo, and which programs it had run, when the heal began.
    let before: any = null
    const during = () => {
      before = {
        reads: w.fsOps.filter((o: any) => o.op === 'read' && o.path.startsWith(`${REPO}/`) && o.path !== `${REPO}/.workkit/settings.json`).map((o: any) => o.path),
        runs: [...w.ghCalls(), ...w.runs('/workflow/work/feed.js')].map((c: any) => c.argv),
      }
    }
    const w = quietWorld(on, { ...undecided({ ...SET_UP, during }), gh: { issues: [{ number: 9 }] } })
    const r = await start($, REPO)
    expect(heals(w).map((c: any) => c.argv)).toEqual([['node', `${ENGINE}/standards.js`, REPO]])
    expect(before).toEqual({ reads: [], runs: [] })
    await until(() => w.store.has(stateDueKey()))
    expect(contextOf(await again($))).toContain('1 open status:inbox issue.')
    expect(contextOf(r)).toContain('WORK FOLDER: this chat holds no work folder yet.')
    expect(contextOf(r)).not.toContain(OFFER)
    expect(r.additionalContext.filter((c: string) => c.includes('issue forms'))).toHaveLength(1)
    expect(w.logs.filter((l: string) => l === setUpLine(REPO))).toHaveLength(1)
    expect(w.runs('workkit.js')).toHaveLength(1)
    expect(w.runs('leftovers.js')).toHaveLength(1)
  })

  test('case 16: a second start there the same day runs no heal and says nothing of it again', async ($, on) => {
    const w = quietWorld(on, undecided())
    await start($, REPO)
    const second = contextOf(await start($, REPO, { session_id: 'sess-2' }))
    expect(heals(w)).toHaveLength(1)
    expect(second).not.toContain('issue forms')
    expect(w.logs.filter((l: string) => l === setUpLine(REPO))).toHaveLength(1)
  })

  for (const [name, settings, files] of [
    ['the switch absent', null, {}],
    ['autoEnable true in the repo\'s own file alone', '{ "autoEnable": true }\n', {}],
    ['autoEnable false in the machine\'s file', null, { [`${HOME}/.workkit/settings.json`]: '{ "autoEnable": false }\n' }],
  ] as const) {
    test(`case 17: ${name}: the start asks the state and prints the offer, no heal`, async ($, on) => {
      const w = quietWorld(on, { ...undecided(), repos: { [REPO]: settings }, files })
      expect(contextOf(await start($, REPO))).toContain(OFFER)
      expect(w.runs('standards.js').map((c: any) => c.argv.slice(2))).toEqual([['--state', REPO], ['--announce', REPO]])
    })
  }

  test('a repo whose own file says no, the switch on: the start only asks its state, and no call or write there starts the engine', async ($, on) => {
    const w = quietWorld(on, { repos: { [REPO]: OPTED_OUT }, files: SWITCH_ON, standards: { state: 'disabled', heal: SET_UP } })
    await start($, REPO)
    await $.tool.call({ tool: 'Bash', command: 'ls', description: 'x', tool_use_id: 'toolu_1' } as any)
    const ended = { tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO }
    await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: { command: 'ls' }, ...ended } as any)
    await $.classic.PostToolUse({ tool_name: 'Write', tool_input: { file_path: `${REPO}/a.js`, content: '' }, ...ended } as any)
    expect(w.runs('standards.js').map((c: any) => c.argv.slice(2))).toEqual([['--state', REPO]])
  })

  test('case 24: a repo healed today with no origin: a later start heals it again once it has one, and not while it has none', async ($, on) => {
    const w = quietWorld(on, { origins: { [REPO]: null }, standards: { heal: HEAL } })
    await start($, REPO)
    expect([...w.files.values()]).toContain(`${today()} no remote`)
    await start($, REPO, { session_id: 'sess-2' })
    expect(heals(w)).toHaveLength(1)
    w.origins[REPO] = 'https://github.com/alice/repo.git'
    expect(contextOf(await start($, REPO, { session_id: 'sess-3' }))).toContain('issue forms')
    expect(heals(w)).toHaveLength(2)
    await start($, REPO, { session_id: 'sess-4' })
    expect(heals(w)).toHaveLength(2)
  })

  test('a repo marked no remote that has an origin now, its second heal failing: the daily mark is left empty, and the next start heals again', async ($, on) => {
    const w = quietWorld(on, { origins: { [REPO]: null }, standards: { heal: HEAL } })
    await start($, REPO)
    const mark = [...w.files.keys()].find((p: string) => w.files.get(p) === `${today()} no remote`)
    expect(mark).toBeDefined()
    w.origins[REPO] = 'https://github.com/alice/repo.git'
    w.standards.heal = { exitCode: 1, stdout: '', stderr: '  ⚠ labels: could not read the labels\n' }
    await start($, REPO, { session_id: 'sess-2' })
    expect(heals(w)).toHaveLength(2)
    expect(w.files.get(mark)).toBe('')
    w.standards.heal = HEAL
    await start($, REPO, { session_id: 'sess-3' })
    expect(heals(w)).toHaveLength(3)
    expect(w.files.get(mark)).toBe(today())
  })

  for (const [name, dies] of [['past its time limit', 'throws'], ['by a signal', 'signal']] as const) {
    test(`case 36: a heal that dies ${name}, with no answer: the debug log names it, and no later start or call of the session runs it again`, async ($, on) => {
      const w = quietWorld(on, undecided({ dies }))
      const r = await start($, REPO)
      expect(heals(w)).toHaveLength(1)
      expect(w.logs.filter((l: string) => l === setUpLine(REPO))).toEqual([])
      expect(contextOf(r)).not.toContain('issue forms')
      expect(w.debug.some((l: string) => l.includes('standards'))).toBe(true)
      w.standards.heal = SET_UP
      await compact($)
      await $.tool.call({ tool: 'Bash', command: 'ls', description: 'x', tool_use_id: 'toolu_1' } as any)
      await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO } as any)
      expect(heals(w)).toHaveLength(1)
    })
  }

  test('case 25: WORKKIT_HOOKS_OFF=1: the start runs no engine and writes nothing in the repo', async ($, on) => {
    const w = quietWorld(on, { ...undecided(), env: { WORKKIT_HOOKS_OFF: '1' } })
    await start($, REPO)
    expect(w.runs('standards.js')).toEqual([])
    expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path.startsWith(`${REPO}/`))).toEqual([])
  })
})

// docs:session: the session.md of the work folder the chat holds handed back with its closing lines,
// the line naming that folder to the owner, and the stale cloud brief line.
const STATE = `${workFolder(REPO)}/session.md`
const CARRIED = 'workkit: this chat holds the work folder harness. Say "continue" to resume its queue'
const marker = (n: number) => JSON.stringify(briefMarker(n))
const filled = (n: number) => ['# Session', '', '## Active', ...Array.from({ length: n }, (_, i) => `- #${i}: a queued entry.`), '', '## Queue', ''].join('\n')
const carried = (w: any) => w.logs.filter((l: string) => l === CARRIED)
// SID holding the work folder harness, whose session.md is `text`.
const held = (text: string) => ({ [WORK_MARKER]: workMarker(workFolder(REPO)), [STATE]: text })

describe('a chat opened and written in: docs:session (the Contract cases)', () => {
  test('a held work folder\'s 10-line session.md: SESSION STATE with the body and both closing lines, and the line naming the folder', async ($, on) => {
    const w = quietWorld(on, { now: NOW, files: held(filled(10)) })
    const ctx = contextOf(await start($, REPO))
    expect(ctx).toContain('SESSION STATE: ')
    expect(ctx).toContain('.workkit/state/harness/session.md')
    expect(ctx).toContain('- #9: a queued entry.')
    expect(ctx).toContain('Manager: open your first reply after a restart or compaction with this state in plain words.')
    expect(ctx).toContain('Owner: this chat holds the work folder harness. Say "continue" and it resumes the queue above.')
    expect(carried(w)).toHaveLength(1)
    expect(hooksLog(w).some((l: any) => l.hook === 'docs:session' && l.verdict === 'run')).toBe(true)
  })

  test('no work folder, so no session.md: no SESSION STATE and no line naming a folder', async ($, on) => {
    const w = quietWorld(on, { now: NOW })
    expect(contextOf(await start($, REPO))).not.toContain('SESSION STATE')
    expect(carried(w)).toHaveLength(0)
  })

  test('41 content lines: the NOTE: line', async ($, on) => {
    quietWorld(on, { now: NOW, files: held(filled(41)) })
    const ctx = contextOf(await start($, REPO))
    expect(ctx.split('\n').some((l: string) => l.startsWith('NOTE:'))).toBe(true)
    expect(ctx).toContain('41 content lines')
  })

  test('brief-status.json three days old and site.repo set: the stale-brief line first, with the gh run list check', async ($, on) => {
    quietWorld(on, {
      now: NOW,
      files: {
        ...held(filled(3)),
        [`${HOME}/.workkit/brief-status.json`]: marker(3),
        [`${HOME}/.workkit/settings.json`]: JSON.stringify({ site: { repo: 'owner/private-home' } }),
      },
    })
    const ctx = contextOf(await start($, REPO))
    expect(ctx.startsWith(`cloud brief: last posted ${daysBefore(3)} (3 days ago)`)).toBe(true)
    expect(ctx).toContain('gh run list --repo owner/private-home --workflow workkit-brief.yml')
    expect(ctx.indexOf('cloud brief:')).toBeLessThan(ctx.indexOf('SESSION STATE'))
  })

  test('an opted-in repo whose machine settings file is [1]: the context names that file as adding nothing', async ($, on) => {
    quietWorld(on, { now: NOW, files: { [`${HOME}/.workkit/settings.json`]: '[1]' } })
    const ctx = contextOf(await start($, REPO))
    expect(ctx.split('\n')).toContain(`settings: ${HOME}/.workkit/settings.json is not a JSON object, so it adds nothing`)
  })
})

describe('a chat opened and written in: docs:session (session suite)', () => {
  test('every source, a compaction included, gets the session state', async ($, on) => {
    quietWorld(on, { now: NOW, files: held(filled(2)) })
    for (const source of ['startup', 'resume', 'clear']) {
      expect(contextOf(await start($, REPO, { source }))).toContain('- #1: a queued entry.')
    }
    expect(contextOf(await compact($))).toContain('- #1: a queued entry.')
  })

  test('a session opened in a subdirectory finds the repo root', async ($, on) => {
    quietWorld(on, { now: NOW, files: held(filled(2)), dirs: [`${REPO}/src/deep`] })
    expect(contextOf(await start($, `${REPO}/src/deep`))).toContain('- #1: a queued entry.')
  })

  for (const [name, settings] of [
    ['a repo that never opted in: silent, even with content', null],
    ['a repo that turned the workflow off: silent', OPTED_OUT],
  ] as const) {
    test(`${name}`, async ($, on) => {
      const w = quietWorld(on, { now: NOW, repos: { [REPO]: settings }, standards: { state: settings ? 'disabled' : 'undecided' }, files: held(filled(2)) })
      expect(contextOf(await start($, REPO))).not.toContain('SESSION STATE')
      expect(carried(w)).toHaveLength(0)
      expect(hooksLog(w).some((l: any) => l.hook === 'docs:session' && l.verdict === 'stood-down')).toBe(true)
    })
  }

  test('a chat holding none, its session root the opted-in repo and its event cwd in no repo: the no-folder block, from the session root\'s repo', async ($, on) => {
    const w = quietWorld(on, { now: NOW, root: REPO, cwd: PLAIN })
    const ctx = contextOf(await start($, PLAIN))
    expect(ctx).toContain('WORK FOLDER: this chat holds no work folder yet.')
    expect(w.logs).toContain('workkit: this chat holds no work folder yet; its first edit or new issue takes a released one that fits or starts one, and says which')
    expect(hooksLog(w).some((l: any) => l.hook === 'docs:session' && l.verdict === 'run')).toBe(true)
  })

  test('a chat holding none, its session root in no repo and its event cwd the opted-in repo: silent, docs:session stood down', async ($, on) => {
    const w = quietWorld(on, { now: NOW, cwd: PLAIN })
    expect(contextOf(await start($, REPO))).not.toContain('WORK FOLDER')
    expect(hooksLog(w).some((l: any) => l.hook === 'docs:session' && l.verdict === 'stood-down')).toBe(true)
  })

  test('no cwd in the payload, the chat holding no folder: silent', async ($, on) => {
    const w = quietWorld(on, { now: NOW, cwd: PLAIN, standards: { state: 'nogit' }, files: { [STATE]: filled(2) } })
    expect(contextOf(await start($, ''))).not.toContain('SESSION STATE')
    expect(carried(w)).toHaveLength(0)
  })

  test('no cwd in the payload, the chat holding harness: its session state, since the held folder\'s repo decides', async ($, on) => {
    quietWorld(on, { now: NOW, cwd: PLAIN, standards: { state: 'nogit' }, files: held(filled(2)) })
    expect(contextOf(await start($, ''))).toContain('- #1: a queued entry.')
  })

  test('the marker is read from WORKKIT_USER_DIR, the folder the 9am job writes it to', async ($, on) => {
    quietWorld(on, { now: NOW, env: { WORKKIT_USER_DIR: '/w/moved' }, files: { '/w/moved/brief-status.json': marker(10) } })
    expect(contextOf(await start($, REPO)).startsWith('cloud brief: last posted')).toBe(true)
  })

  test('a marker that does not parse: silent', async ($, on) => {
    quietWorld(on, { now: NOW, files: { ...heldFolder(REPO), [`${HOME}/.workkit/brief-status.json`]: '{ "lastBrief": ' } })
    expect(contextOf(await start($, REPO))).toBe('')
  })

  test('the hook reaches no network: the marker is the only source', async ($, on) => {
    const w = quietWorld(on, {
      now: NOW,
      files: {
        [`${HOME}/.workkit/brief-status.json`]: marker(10),
        [`${HOME}/.workkit/settings.json`]: JSON.stringify({ site: { repo: 'owner/private-home' } }),
      },
    })
    expect(contextOf(await start($, REPO))).toContain('gh run list')
    const base = (c: any) => c.argv[0].split('/').pop()
    expect(w.calls.filter((c: any) => base(c) === 'curl' || c.argv.includes('ls-remote'))).toHaveLength(0)
    expect(w.ghCalls().filter((c: any) => c.argv.includes('run'))).toHaveLength(0)
  })
})

// The engine floor: the Claude Code release the kit's hooks are proved on, 2.1.328.
const belowFloor = (base: string) => `workkit: this Claude Code is ${base}; the kit's hooks need 2.1.328 or newer`
const OLDER_THAN = "workkit: this Claude Code is older than 2.1.328; the kit's hooks need 2.1.328 or newer"
// The floor lines a chat's first prompt holds.
const floorLines = async ($: any) => contextOf(await start($, REPO)).split('\n').filter((l: string) => l.includes("the kit's hooks need"))

describe('a chat opened and written in: the engine floor (the Contract cases)', () => {
  test('28a. base 2.1.327: the context holds the line once, naming 2.1.327', async ($, on) => {
    quietWorld(on, { version: { version: '2.1.327', base: '2.1.327' } })
    expect(await floorLines($)).toEqual([belowFloor('2.1.327')])
  })

  test('a repo that never opted in, base 2.1.327: no floor line', async ($, on) => {
    quietWorld(on, { repos: { [REPO]: null }, standards: { state: 'undecided' }, version: { version: '2.1.327', base: '2.1.327' } })
    expect(await floorLines($)).toEqual([])
  })

  for (const base of ['2.1.328', '2.2.0']) {
    test(`28b. base ${base}: no floor line`, async ($, on) => {
      quietWorld(on, { version: { version: base, base } })
      expect(await floorLines($)).toEqual([])
    })
  }

  test('28c. base 2.1.99, below by number though above by text: the line', async ($, on) => {
    quietWorld(on, { version: { version: '2.1.99', base: '2.1.99' } })
    expect(await floorLines($)).toEqual([belowFloor('2.1.99')])
  })

  test('28d. base 2.1.300-dev: the line, naming the base as the engine gave it', async ($, on) => {
    quietWorld(on, { version: { version: '2.1.300-dev', base: '2.1.300-dev' } })
    expect(await floorLines($)).toEqual([belowFloor('2.1.300-dev')])
  })

  test('28d. base 2.1.328-dev: no floor line, the suffix dropped before comparing', async ($, on) => {
    quietWorld(on, { version: { version: '2.1.328-dev', base: '2.1.328-dev' } })
    expect(await floorLines($)).toEqual([])
  })

  test('28e. a build whose version call throws: the "older than" line', async ($, on) => {
    quietWorld(on, { versionFails: true })
    expect(await floorLines($)).toEqual([OLDER_THAN])
  })

  test('28f. an answer with no base: no floor line', async ($, on) => {
    quietWorld(on, { version: { version: '2.1.327' } })
    expect(await floorLines($)).toEqual([])
  })
})
