// classic.SubagentStart through the hooks module: manager:addon stacks a
// personal add-on onto a workkit:<name> spawn. This event, one hook on it,
// also carries the hooks-log cases: where the line lands, the cap, and a log
// that cannot be read or is read while another chat writes it.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, contextOf, kitLogs, WORLD, HOME, REPO, SID, OPTED_OUT } from '../lib/mod-world.ts'
import { pauseOf } from '../lib/mod-clock.ts'

const start = ($: any, agentType: string, cwd = REPO) => $.classic.SubagentStart({
  agent_id: 'agent-abc123', agent_type: agentType, session_id: SID, cwd,
})

describe('classic.SubagentStart: manager:addon', () => {
  test('workkit:verifier with an add-on gets the header and the text', async ($, on) => {
    const file = `${WORLD}/wh/agents/verifier.md`
    mkWorld(on, { env: { WORKKIT_USER_DIR: `${WORLD}/wh` }, files: { [file]: 'Always check the Windows lane.\nSecond line.\n' } })
    const r = await start($, 'workkit:verifier')
    const [header, ...body] = contextOf(r).split('\n')
    expect(header).toBe(`Personal add-on for workkit:verifier (from ${file}):`)
    expect(body.join('\n')).toBe('Always check the Windows lane.\nSecond line.')
  })

  test("each agent reads its own file, not a sibling's", async ($, on) => {
    mkWorld(on, { env: { WORKKIT_USER_DIR: `${WORLD}/wh` }, files: { [`${WORLD}/wh/agents/verifier.md`]: 'verifier only', [`${WORLD}/wh/agents/scout.md`]: 'scout only' } })
    const ctx = contextOf(await start($, 'workkit:scout'))
    expect(ctx).toContain('scout only')
    expect(ctx).not.toContain('verifier only')
  })

  test('with no WORKKIT_USER_DIR the add-on is read from ~/.workkit', async ($, on) => {
    mkWorld(on, { files: { [`${HOME}/.workkit/agents/worker.md`]: 'from the default home' } })
    expect(contextOf(await start($, 'workkit:worker'))).toContain('from the default home')
  })

  test('no add-on file: exit 0, no output', async ($, on) => {
    mkWorld(on, { env: { WORKKIT_USER_DIR: `${WORLD}/wh` }, files: { [`${WORLD}/wh/agents/other.md`]: 'x' } })
    expect(contextOf(await start($, 'workkit:verifier'))).toBe('')
  })

  for (const type of ['Explore', 'verifier', 'other-plugin:verifier']) {
    test(`agent_type ${type} gets nothing, even with a matching file`, async ($, on) => {
      mkWorld(on, { env: { WORKKIT_USER_DIR: `${WORLD}/wh` }, files: { [`${WORLD}/wh/agents/verifier.md`]: 'must not leak' } })
      expect(contextOf(await start($, type))).toBe('')
    })
  }

  test('an unreadable add-on exits non-zero naming the file: the agent runs as shipped', async ($, on) => {
    const file = `${WORLD}/wh/agents/verifier.md`
    mkWorld(on, { env: { WORKKIT_USER_DIR: `${WORLD}/wh` }, files: { [file]: 'locked away' }, unreadable: [file] })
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
const MACHINE_ADDON = `${WORLD}/wh/agents/verifier.md`
const WH = { WORKKIT_USER_DIR: `${WORLD}/wh` }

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

const LOG = `${HOME}/.workkit/hooks.log`
/** How many of a world's first `runs` programs, all of them unless given, were a node that only waits. */
const waitsIn = (w: any, runs = w.calls.length) => w.calls.slice(0, runs).filter((c: any) => (pauseOf(c.argv) ?? 0) > 0).length
/** The world's log cut into its lines, each read of it so far as the waits before it (`reads`), and the count of its `writes`. */
const logOf = (w: any) => ({
  lines: (w.files.get(LOG) ?? '').split('\n').slice(0, -1),
  reads: w.fsOps.filter((o: any) => o.op === 'read' && o.path === LOG).map((o: any) => waitsIn(w, o.runs)),
  writes: w.fsOps.filter((o: any) => o.op === 'write' && o.path === LOG).length,
})
/** Whether a log line is one a fire of manager:addon left: its six fields. */
const isFire = (line: string) => line.split('\t').length === 6 && line.split('\t')[1] === 'manager:addon'

// Another chat writing the log while this one reads it, a plugin beneath the kit: the first read of the log answers the
// text the world holds at /w/first-read, every later one the log itself.
const MID_WRITE = {
  name: 'mid-write',
  tier: 'append' as const,
  register(on: any) {
    let reads = 0
    on('fs.read', async ($: any, e: any, next: any) => {
      const read = await next(e)
      if (!e.path.endsWith('/hooks.log')) return read
      reads += 1
      return reads === 1 ? { value: await $.fs.read('/w/first-read') } : read
    })
  },
}

describe('the hooks log is never written over by a bad read (the Contract cases)', () => {
  test('case 15: a log the engine refuses to read gets no write; with no log there, the line starts one', async ($, on) => {
    const w = mkWorld(on, { files: { [LOG]: 'old-1\nold-2\n' }, unreadable: [LOG] })
    await start($, 'workkit:scout')
    expect(logOf(w).writes).toBe(0)
    expect(logOf(w).lines).toEqual(['old-1', 'old-2'])
    w.unreadable.delete(LOG)
    w.files.delete(LOG)
    await start($, 'workkit:scout')
    expect(logOf(w).lines.map(isFire)).toEqual([true])
  })

  for (const [name, first] of [['comes back empty', ''], ['is cut in the middle of a line', 'old-1\nol']] as const) {
    test(`case 16: a log of three lines whose first read ${name}: it holds the three and the new one`, { plugins: [MID_WRITE] }, async ($, on) => {
      const w = mkWorld(on, { files: { [LOG]: 'old-1\nold-2\nold-3\n', '/w/first-read': first } })
      await start($, 'workkit:scout')
      const { lines, writes } = logOf(w)
      expect(lines.slice(0, 3)).toEqual(['old-1', 'old-2', 'old-3'])
      expect(lines.slice(3).map(isFire)).toEqual([true])
      expect(writes).toBe(1)
    })
  }

  test('case 17: a log that is really empty is read five times, a wait before each read after the first, then the line is written', async ($, on) => {
    const w = mkWorld(on, { files: { [LOG]: '' } })
    await start($, 'workkit:scout')
    expect(logOf(w).reads).toEqual([0, 1, 2, 3, 4])
    expect(logOf(w).lines.map(isFire)).toEqual([true])
  })

  test('case 17: a log that reads whole is read once, and nothing waits', async ($, on) => {
    const w = mkWorld(on, { files: { [LOG]: 'old-1\n' } })
    await start($, 'workkit:scout')
    expect(logOf(w).reads).toEqual([0])
    expect(waitsIn(w)).toBe(0)
    expect(logOf(w).lines).toHaveLength(2)
  })

  test('a log that really ends in the middle of a line keeps it, and the new line starts on one of its own', async ($, on) => {
    const w = mkWorld(on, { files: { [LOG]: 'old-1\nold-2' } })
    await start($, 'workkit:scout')
    expect(logOf(w).lines.slice(0, 2)).toEqual(['old-1', 'old-2'])
    expect(logOf(w).lines.slice(2).map(isFire)).toEqual([true])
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
