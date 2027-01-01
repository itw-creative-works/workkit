// agent.spawn through the hooks module: manager:resolver supplies a crew
// spawn's model from the ladder, the class and the session cap read off
// e.parentModel, passes everything else on, and refuses in advise mode.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, LADDER, DEFAULTS, WORLD, HOME, REPO, PLAIN, MODELS, OPTED_IN } from '../lib/mod-world.ts'

const FAST = LADDER.ladder[DEFAULTS.manager.tiers.fast as keyof typeof LADDER.ladder]
const settings = (manager: unknown) => JSON.stringify({ enabled: true, manager })

const spawn = ($: any, subagentType: string, extra: any = {}) => $.agent.spawn({
  tool_use_id: 'toolu_1',
  prompt: 'do the thing',
  description: 'a task',
  subagentType,
  parentModel: MODELS.fable,
  background: false,
  fork: false,
  ...extra,
})

describe('agent.spawn: the Contract cases', () => {
  test('workkit:worker with no model under a sonnet parent gets the sonnet alias (the session cap)', async ($, on) => {
    const w = mkWorld(on)
    await spawn($, 'workkit:worker', { parentModel: MODELS.sonnet })
    expect(w.spawned).toHaveLength(1)
    expect(w.spawned[0].model).toBe('sonnet')
    expect(hooksLog(w).some((l: any) => l.hook === 'manager:resolver' && l.verdict === 'run')).toBe(true)
  })

  test('workkit:scout under a fable parent gets the fast tier alias', async ($, on) => {
    const w = mkWorld(on)
    await spawn($, 'workkit:scout', { parentModel: MODELS.fable })
    expect(w.spawned[0].model).toBe(FAST)
  })

  test('five spawns fired at once each leave their line in the hooks log', async ($, on) => {
    const w = mkWorld(on)
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => spawn($, 'workkit:worker', { tool_use_id: `toolu_${id}` })))
    expect(hooksLog(w).map((l: any) => `${l.hook} ${l.event} ${l.verdict}`)).toEqual([
      'manager:resolver agent.spawn run', 'manager:resolver agent.spawn run', 'manager:resolver agent.spawn run',
      'manager:resolver agent.spawn run', 'manager:resolver agent.spawn run',
    ])
  })

  test('a spawn already carrying a model passes on unchanged', async ($, on) => {
    const w = mkWorld(on)
    await spawn($, 'workkit:worker', { model: 'haiku' })
    expect(w.spawned[0].model).toBe('haiku')
  })

  test('mode advise refuses a class spawn with the re-issue text naming the model and the class', async ($, on) => {
    const w = mkWorld(on, { files: { [`${HOME}/.workkit/settings.json`]: settings({ mode: 'advise' }) } })
    const r = await spawn($, 'workkit:scout')
    expect(typeof r.deny).toBe('string')
    expect(r.deny).toContain(FAST)
    expect(r.deny).toContain('scout')
    expect(w.spawned).toHaveLength(0)
  })
})

describe('agent.spawn: the debug log of WORKKIT_MANAGER_DEBUG=1', () => {
  test('case 18: a log that can be read keeps its line and gains one; one that cannot is not written, and the model is picked all the same', async ($, on) => {
    const log = `${WORLD}/tmp/claude-manager-resolver.log`
    const w = mkWorld(on, { env: { WORKKIT_MANAGER_DEBUG: '1', TMPDIR: `${WORLD}/tmp` }, files: { [log]: 'an older decision\n' } })
    await spawn($, 'workkit:worker')
    const kept = w.files.get(log) as string
    expect(kept.split('\n').slice(0, -1)).toEqual(['an older decision', expect.stringContaining('worker')])
    w.unreadable.add(log)
    w.fsOps.length = 0
    await spawn($, 'workkit:worker', { tool_use_id: 'toolu_2' })
    expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path === log)).toEqual([])
    expect(w.files.get(log)).toBe(kept)
    expect(w.spawned.map((s: any) => s.model)).toEqual(['opus', 'opus'])
  })
})

describe('agent.spawn: pass-through (manager-resolver suite)', () => {
  test('updatedInput preserves prompt and subagent_type, and allows', async ($, on) => {
    const w = mkWorld(on)
    const r = await spawn($, 'workkit:scout')
    expect(r.deny).toBeUndefined()
    expect(w.spawned[0].prompt).toBe('do the thing')
  })

  for (const type of ['Explore']) {
    test(`subagent_type ${type} spawns untouched`, async ($, on) => {
      const w = mkWorld(on)
      await spawn($, type)
      expect(w.spawned[0].model).toBeUndefined()
    })
  }

  test('missing ladder file fails open', async ($, on) => {
    const w = mkWorld(on)
    w.touchKit('hooks/manager/resources/ladder.json', null)
    await spawn($, 'workkit:worker')
    expect(w.spawned).toHaveLength(1)
    expect(w.spawned[0].model).toBeUndefined()
  })

  test('unparseable ladder fails open', async ($, on) => {
    const w = mkWorld(on, { kit: { 'hooks/manager/resources/ladder.json': 'not json {' } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBeUndefined()
  })

  test('WORKKIT_HOOKS_OFF=1 is a silent no-op', async ($, on) => {
    const w = mkWorld(on, { env: { WORKKIT_HOOKS_OFF: '1' } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBeUndefined()
  })
})

describe('agent.spawn: advise mode (manager-resolver suite)', () => {
  const advise = { [`${HOME}/.workkit/settings.json`]: settings({ mode: 'advise' }) }

  test('class spawn with the WRONG model blocks', async ($, on) => {
    const w = mkWorld(on, { files: advise })
    const r = await spawn($, 'workkit:scout', { model: 'opus' })
    expect(typeof r.deny).toBe('string')
    expect(w.spawned).toHaveLength(0)
  })

  test('class spawn already carrying the resolved model allows silently', async ($, on) => {
    const w = mkWorld(on, { files: advise })
    const r = await spawn($, 'workkit:scout', { model: FAST })
    expect(r.deny).toBeUndefined()
    expect(w.spawned[0].model).toBe(FAST)
  })

  test('non-class spawns still pass through in advise mode', async ($, on) => {
    const w = mkWorld(on, { files: advise })
    const r = await spawn($, 'Explore')
    expect(r.deny).toBeUndefined()
    expect(w.spawned[0].model).toBeUndefined()
  })

  test('a repo mode override switches the resolver to advise', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: settings({ mode: 'advise' }) } })
    const r = await spawn($, 'workkit:scout')
    expect(r.deny).toContain(FAST)
    expect(w.spawned).toHaveLength(0)
  })
})

describe('agent.spawn: the layers read off disk (manager-resolver suite)', () => {
  test('a repo tiers override moves the worker rung (git-resolved root)', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: settings({ tiers: { workhorse: 'sonnet' } }) } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('sonnet')
  })

  test('a subdirectory cwd resolves to the repo root', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: settings({ tiers: { workhorse: 'sonnet' } }) }, cwd: `${REPO}/src/deep` })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('sonnet')
  })

  test('a plain (non-git) cwd carries no repo layer: outside a repo the resolver stands down', async ($, on) => {
    const w = mkWorld(on, { cwd: PLAIN, files: { [`${PLAIN}/.workkit/settings.json`]: settings({ tiers: { workhorse: 'haiku' } }) } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBeUndefined()
    expect(hooksLog(w).some((l: any) => l.hook === 'manager:resolver' && l.verdict === 'stood-down')).toBe(true)
  })

  test('the user layer applies when the repo carries no settings', async ($, on) => {
    const w = mkWorld(on, { files: { [`${HOME}/.workkit/settings.json`]: settings({ tiers: { workhorse: 'haiku' } }) } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('haiku')
  })

  test('with no WORKKIT_MANAGER_USER_SETTINGS the user layer is the machine folder, WORKKIT_USER_DIR first', async ($, on) => {
    const w = mkWorld(on, {
      env: { WORKKIT_USER_DIR: `${WORLD}/wh` },
      files: {
        [`${WORLD}/wh/settings.json`]: settings({ tiers: { workhorse: 'haiku' } }),
        [`${HOME}/.workkit/settings.json`]: settings({ tiers: { workhorse: 'sonnet' } }),
      },
    })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('haiku')
  })

  test('the repo layer beats the user layer', async ($, on) => {
    const w = mkWorld(on, {
      repos: { [REPO]: settings({ tiers: { workhorse: 'sonnet' } }) },
      files: { [`${HOME}/.workkit/settings.json`]: settings({ tiers: { workhorse: 'haiku' } }) },
    })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('sonnet')
  })

  test('enabled: false passes a class spawn through untouched', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: settings({ enabled: false }) } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBeUndefined()
  })

  test('enabled: false in the user layer is overridable by the repo', async ($, on) => {
    const w = mkWorld(on, {
      repos: { [REPO]: settings({ enabled: true }) },
      files: { [`${HOME}/.workkit/settings.json`]: settings({ enabled: false }) },
    })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('opus')
  })

  test('unparseable repo settings decline the repo: the resolver stands down and the spawn passes through untouched', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: 'not json {' } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBeUndefined()
  })

  test('settings without a manager block contribute nothing', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_IN } })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('opus')
  })

  test('a user settings file with a severed tail still lets the repo layer win', async ($, on) => {
    const user = `${settings({ tiers: { workhorse: 'haiku' } })}{`
    const w = mkWorld(on, {
      repos: { [REPO]: settings({ tiers: { workhorse: 'sonnet' } }) },
      files: { [`${HOME}/.workkit/settings.json`]: user },
    })
    await spawn($, 'workkit:worker')
    expect(w.spawned[0].model).toBe('sonnet')
  })
})
