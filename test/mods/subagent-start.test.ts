// classic.SubagentStart through the hooks module: manager:addon stacks a
// personal add-on onto a workkit:<name> spawn. This event, one hook on it,
// also carries the hooks-log cases: where the line lands and the cap.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, contextOf, kitLogs, HOME, REPO, SID, OPTED_OUT } from '../lib/mod-world.ts'

const start = ($: any, agentType: string, cwd = REPO) => $.classic.SubagentStart({
  agent_id: 'agent-abc123', agent_type: agentType, session_id: SID, cwd,
})

describe('classic.SubagentStart: manager:addon', () => {
  test('workkit:verifier with an add-on gets the header and the text', async ($, on) => {
    const file = '/w/wh/agents/verifier.md'
    mkWorld(on, { env: { WORKKIT_USER_DIR: '/w/wh' }, files: { [file]: 'Always check the Windows lane.\nSecond line.\n' } })
    const r = await start($, 'workkit:verifier')
    const [header, ...body] = contextOf(r).split('\n')
    expect(header).toBe(`Personal add-on for workkit:verifier (from ${file}):`)
    expect(body.join('\n')).toBe('Always check the Windows lane.\nSecond line.')
  })

  test("each agent reads its own file, not a sibling's", async ($, on) => {
    mkWorld(on, { env: { WORKKIT_USER_DIR: '/w/wh' }, files: { '/w/wh/agents/verifier.md': 'verifier only', '/w/wh/agents/scout.md': 'scout only' } })
    const ctx = contextOf(await start($, 'workkit:scout'))
    expect(ctx).toContain('scout only')
    expect(ctx).not.toContain('verifier only')
  })

  test('with no WORKKIT_USER_DIR the add-on is read from ~/.workkit', async ($, on) => {
    mkWorld(on, { files: { [`${HOME}/.workkit/agents/worker.md`]: 'from the default home' } })
    expect(contextOf(await start($, 'workkit:worker'))).toContain('from the default home')
  })

  test('no add-on file: exit 0, no output', async ($, on) => {
    mkWorld(on, { env: { WORKKIT_USER_DIR: '/w/wh' }, files: { '/w/wh/agents/other.md': 'x' } })
    expect(contextOf(await start($, 'workkit:verifier'))).toBe('')
  })

  for (const type of ['Explore', 'verifier', 'other-plugin:verifier']) {
    test(`agent_type ${type} gets nothing, even with a matching file`, async ($, on) => {
      mkWorld(on, { env: { WORKKIT_USER_DIR: '/w/wh' }, files: { '/w/wh/agents/verifier.md': 'must not leak' } })
      expect(contextOf(await start($, type))).toBe('')
    })
  }

  test('an unreadable add-on exits non-zero naming the file: the agent runs as shipped', async ($, on) => {
    const file = '/w/wh/agents/verifier.md'
    mkWorld(on, { env: { WORKKIT_USER_DIR: '/w/wh' }, files: { [file]: 'locked away' }, unreadable: [file] })
    const r = await start($, 'workkit:verifier')
    expect(contextOf(r)).not.toContain('locked away')
    expect(r.block).toBeUndefined()
  })

  test('loader routes manager:addon: the fire leaves a run line', async ($, on) => {
    const w = mkWorld(on, { files: { [`${HOME}/.workkit/agents/scout.md`]: 'through the module' } })
    expect(contextOf(await start($, 'workkit:scout'))).toContain('through the module')
    const lines = hooksLog(w).filter((l: any) => l.hook === 'manager:addon')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ event: 'SubagentStart', sid: SID, cwd: REPO, verdict: 'run' })
    expect(lines[0].iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  })
})

// The repo's committed .workkit/agents/<name>.md, tried before the machine's agents/<name>.md.
const REPO_ADDON = `${REPO}/.workkit/agents/verifier.md`
const MACHINE_ADDON = '/w/wh/agents/verifier.md'
const WH = { WORKKIT_USER_DIR: '/w/wh' }

describe('classic.SubagentStart: manager:addon, the repo layer', () => {
  test("a repo add-on and a machine add-on: the repo file's text under its header, none of the machine's", async ($, on) => {
    mkWorld(on, { env: WH, files: { [REPO_ADDON]: 'repo says check the lockfile\n', [MACHINE_ADDON]: 'machine says check Windows\n' } })
    const [header, ...body] = contextOf(await start($, 'workkit:verifier')).split('\n')
    expect(header).toBe(`Personal add-on for workkit:verifier (from ${REPO_ADDON}):`)
    expect(body.join('\n')).toBe('repo says check the lockfile')
  })

  test('only a repo add-on: its text under the repo path\'s header', async ($, on) => {
    mkWorld(on, { env: WH, files: { [REPO_ADDON]: 'repo only\n' } })
    const [header, ...body] = contextOf(await start($, 'workkit:verifier')).split('\n')
    expect(header).toBe(`Personal add-on for workkit:verifier (from ${REPO_ADDON}):`)
    expect(body.join('\n')).toBe('repo only')
  })

  test("a whitespace-only repo add-on: the machine file's text under the machine path's header", async ($, on) => {
    mkWorld(on, { env: WH, files: { [REPO_ADDON]: '  \n\n\t\n', [MACHINE_ADDON]: 'machine fallback\n' } })
    const [header, ...body] = contextOf(await start($, 'workkit:verifier')).split('\n')
    expect(header).toBe(`Personal add-on for workkit:verifier (from ${MACHINE_ADDON}):`)
    expect(body.join('\n')).toBe('machine fallback')
  })

  test("an unreadable repo add-on: named in the log, the machine file's text stacked, the spawn not blocked", async ($, on) => {
    const w = mkWorld(on, { env: WH, files: { [REPO_ADDON]: 'locked away', [MACHINE_ADDON]: 'machine fallback\n' }, unreadable: [REPO_ADDON] })
    const r = await start($, 'workkit:verifier')
    const [header, ...body] = contextOf(r).split('\n')
    expect(header).toBe(`Personal add-on for workkit:verifier (from ${MACHINE_ADDON}):`)
    expect(body.join('\n')).toBe('machine fallback')
    expect(r.block).toBeUndefined()
    expect(kitLogs(w)).toContain(`manager:addon: ${REPO_ADDON} exists but cannot be read; fix its permissions or remove it`)
  })

  test("the layers are per agent: a repo scout.md changes workkit:scout alone, workkit:verifier keeps the machine's", async ($, on) => {
    mkWorld(on, { env: WH, files: { [`${REPO}/.workkit/agents/scout.md`]: 'repo scout\n', [MACHINE_ADDON]: 'machine verifier\n' } })
    const verifier = contextOf(await start($, 'workkit:verifier'))
    expect(verifier).toContain('machine verifier')
    expect(verifier).not.toContain('repo scout')
    const scout = contextOf(await start($, 'workkit:scout'))
    expect(scout).toContain('repo scout')
    expect(scout).not.toContain('machine verifier')
  })

  test("a spawn from a subfolder reads the repo root's add-on", async ($, on) => {
    mkWorld(on, { env: WH, cwd: `${REPO}/src`, files: { [`${REPO}/.workkit/agents/scout.md`]: 'from the root\n' } })
    expect(contextOf(await start($, 'workkit:scout', `${REPO}/src`))).toContain('from the root')
  })

  test('a repo that is not a yes: no add-on from either layer, and the fire logs stood-down', async ($, on) => {
    const w = mkWorld(on, { env: WH, repos: { [REPO]: OPTED_OUT }, files: { [REPO_ADDON]: 'repo text\n', [MACHINE_ADDON]: 'machine text\n' } })
    expect(contextOf(await start($, 'workkit:verifier'))).toBe('')
    expect(hooksLog(w, WH.WORKKIT_USER_DIR).filter((l: any) => l.hook === 'manager:addon').map((l: any) => l.verdict)).toEqual(['stood-down'])
  })
})

describe('the hooks log', () => {
  test('a log at 10,001 lines is cut to its last 5,000 before the line is added', async ($, on) => {
    const old = Array.from({ length: 10001 }, (_, i) => `old-${i + 1}`)
    const w = mkWorld(on, { files: { [`${HOME}/.workkit/hooks.log`]: `${old.join('\n')}\n` } })
    await start($, 'workkit:scout')
    const lines = (w.files.get(`${HOME}/.workkit/hooks.log`) as string).split('\n').filter(Boolean)
    const kept = lines.filter((l: string) => l.startsWith('old-'))
    expect(kept).toHaveLength(5000)
    expect(kept[0]).toBe('old-5002')
    expect(kept[4999]).toBe('old-10001')
    expect(lines.slice(5000).every((l: string) => l.split('\t').length === 6)).toBe(true)
    expect(lines.length).toBeGreaterThan(5000)
  })
})
