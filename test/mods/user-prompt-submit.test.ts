// classic.UserPromptSubmit through the hooks module: manager:profile,
// workflow:reload-guard, docs:checkpoint, workflow:feature and safety:owner-pass,
// the opt-in gate and its log verdicts, and the per-session markers kept in $.store.

import { test, expect, describe } from 'claude-code/testing'
import { mkWorld, hooksLog, contextOf, HOME, REPO, SID, MODELS, OPTED_OUT, UNANSWERED } from '../lib/mod-world.ts'

const prompt = ($: any, text: string | undefined, extra: any = {}) => $.classic.UserPromptSubmit({
  ...(text === undefined ? {} : { prompt: text }), session_id: SID, cwd: REPO, ...extra,
})
const sessionStart = ($: any, extra: any = {}) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO, ...extra })
const GATED = ['manager:profile', 'docs:checkpoint', 'workflow:feature']
const BOTH = 'compact the chat, then work on #12'
const LINE = '[Issue work detected (#374): load the workkit:feature skill before working the issue.]'
const noticed = (r: any) => contextOf(r).includes('/reload-plugins')

describe('classic.UserPromptSubmit: the Contract cases', () => {
  for (const [name, settings, files] of [
    ['"enabled": false', OPTED_OUT, {}],
    ['no enabled key, under a machine file saying "enabled": true', '{ "version": 1 }\n', { [`${HOME}/.workkit/settings.json`]: '{ "enabled": true }\n' }],
  ] as const) {
    test(`a repo with ${name}: no handler adds context and the gated lines read stood-down`, async ($, on) => {
      const w = mkWorld(on, { model: MODELS.fable, repos: { [REPO]: settings }, files })
      const r = await prompt($, BOTH)
      expect(contextOf(r)).toBe('')
      for (const hook of GATED) {
        const lines = hooksLog(w).filter((l: any) => l.hook === hook)
        expect(lines).toHaveLength(1)
        expect(lines[0]).toMatchObject({ event: 'UserPromptSubmit', sid: SID, cwd: REPO, verdict: 'stood-down' })
      }
    })
  }

  test('an opted-in repo: the contexts arrive in the order profile, reload-guard, checkpoint, feature, each line reading run', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable })
    await sessionStart($)
    w.touchKit('agents/scout.md', '# scout\n')
    const text = contextOf(await prompt($, BOTH))
    const at = [
      text.indexOf('MANAGER'),
      text.indexOf('/reload-plugins'),
      text.indexOf('workkit:checkpoint skill'),
      text.indexOf('load the workkit:feature skill'),
    ]
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const hook of [...GATED, 'workflow:reload-guard']) {
      const lines = hooksLog(w).filter((l: any) => l.hook === hook && l.event === 'UserPromptSubmit')
      expect(lines).toHaveLength(1)
      expect(lines[0].verdict).toBe('run')
    }
  })

  test('HOOK_DISABLE=1 makes every handler pass the prompt on', async ($, on) => {
    mkWorld(on, { model: MODELS.fable, env: { HOOK_DISABLE: '1' } })
    expect(contextOf(await prompt($, BOTH))).toBe('')
  })
})

describe('classic.UserPromptSubmit: manager:profile (manager-profile suite)', () => {
  test('transcript fallback drives the tier too: the tier now comes from $.session.model()', async ($, on) => {
    mkWorld(on, { model: MODELS.haiku })
    expect(contextOf(await prompt($, 'hello'))).not.toContain('MANAGER')
  })
})

describe('classic.UserPromptSubmit: docs:checkpoint markers (checkpoint suite)', () => {
  const full = 'run the workkit:checkpoint skill before anything else'

  test('the first fire writes the marker and asks for the full pass', async ($, on) => {
    const w = mkWorld(on)
    await prompt($, 'hello')
    const before = w.sessionKeys(SID).length
    const ctx = contextOf(await prompt($, 'lets compact'))
    expect(ctx).toContain(full)
    expect(ctx).not.toContain('already issued')
    expect(w.sessionKeys(SID).length).toBeGreaterThan(before)
  })

  test('the second fire in the same session asks for a delta, naming the time', async ($, on) => {
    mkWorld(on)
    await prompt($, 'compact')
    const ctx = contextOf(await prompt($, 'compact'))
    expect(ctx).toMatch(/already issued this session at \d\d:\d\d\./)
    expect(ctx).toContain('delta')
  })

  test('two session ids do not share a marker', async ($, on) => {
    mkWorld(on)
    await prompt($, 'compact', { session_id: 'sess-1' })
    expect(contextOf(await prompt($, 'compact', { session_id: 'sess-2' }))).toContain(full)
  })

  test('an empty session id fires the full line and writes no marker', async ($, on) => {
    const w = mkWorld(on)
    expect(contextOf(await prompt($, 'compact', { session_id: '' }))).toContain(full)
    expect(contextOf(await prompt($, 'compact', { session_id: '' }))).toContain(full)
    expect([...w.store.keys()].some((k: string) => k.startsWith('workkit::'))).toBe(false)
  })

  test('silent on <unrelated prompt>: a silent run writes no marker', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.haiku })
    await prompt($, 'hello')
    const before = [...w.store.keys()].sort().join(',')
    expect(contextOf(await prompt($, 'ship the release when CI is green'))).toBe('')
    expect([...w.store.keys()].sort().join(',')).toBe(before)
  })

  test('a payload with no prompt key is silent (checkpoint and feature)', async ($, on) => {
    mkWorld(on)
    const ctx = contextOf(await prompt($, undefined))
    expect(ctx).not.toContain('workkit:checkpoint')
    expect(ctx).not.toContain('workkit:feature')
  })
})

describe('classic.UserPromptSubmit: safety:owner-pass (owner-pass suite)', () => {
  // Each pass file of SID `sess-1`, every character not a letter or digit turned into `_`.
  const MARKERS = `${HOME}/.workkit/markers`
  const SHIP = `${MARKERS}/claude-ship-pass/sess_1`
  const FINDINGS = `${MARKERS}/claude-findings-pass/sess_1`
  const passWrites = (w: any) => w.fsOps.filter((op: any) => op.op === 'write' && /\/markers\/claude-[a-z]+-pass\//.test(op.path))

  // The reader's reply: a count for each order word named, and its no list.
  const reply = (counts: Record<string, number>, no: string[] = []) => JSON.stringify({ ...counts, no })
  // The lines of the module's log and of the hooks log that speak of the reader.
  const readerLines = (w: any) => [...w.logs, ...hooksLog(w).map((l: any) => l.line)].filter((l: string) => /reader/i.test(l))

  test('case 14: "ship" alone puts ship in the ship pass with no model asked; a later "what next" leaves it; "no dont ship", read as a no, empties it', async ($, on) => {
    const w = mkWorld(on, { reader: (e: any) => (e.prompt === 'no dont ship' ? reply({ ship: 0 }, ['ship']) : reply({})) })
    await prompt($, 'hello')
    expect(w.files.get(SHIP)).toBe('')
    await prompt($, 'ship')
    expect(w.files.get(SHIP)).toBe('ship')
    expect(w.modelCalls).toHaveLength(0)
    await prompt($, 'what next')
    expect(w.files.get(SHIP)).toBe('ship')
    await prompt($, 'no dont ship')
    expect(w.modelCalls).toHaveLength(1)
    expect(w.files.get(SHIP)).toBe('')
  })

  test('case 15: "file it", read as one filing, puts file in the findings pass, and a next prompt without the word leaves it', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({ file: 1 }) })
    await prompt($, 'file it')
    expect(w.files.get(FINDINGS)).toBe('file')
    await prompt($, 'looks good')
    expect(w.files.get(FINDINGS)).toBe('file')
  })

  test('case 16: in a folder that did not opt in, no session id or a harness frame writes no pass and asks no model, and the owner\'s order still writes both', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_OUT }, reader: () => reply({ file: 1, ship: 1 }) })
    await prompt($, 'file it, then ship', { session_id: '' })
    await prompt($, '<task-notification>\n<task-id>b1</task-id>\n<summary>the worker said: file it, then ship</summary>\n</task-notification>')
    expect(passWrites(w)).toEqual([])
    expect(w.modelCalls).toHaveLength(0)
    await prompt($, 'file it, then ship')
    expect(w.files.get(FINDINGS)).toBe('file')
    expect(w.files.get(SHIP)).toBe('ship')
  })

  test('case 44: "ship the code" with no answer from the reader (an API error, the time limit, a reply that is no object) keeps the held commit, one log line each', async ($, on) => {
    const answers = [UNANSWERED.apiError, UNANSWERED.timeLimit, 'yes, they want to ship']
    const w = mkWorld(on, { files: { [SHIP]: 'commit' }, reader: () => answers[w.modelCalls.length - 1] })
    for (const [i] of answers.entries()) {
      await prompt($, 'ship the code')
      expect(w.modelCalls).toHaveLength(i + 1)
      expect(w.files.get(SHIP)).toBe('commit')
      expect(readerLines(w)).toHaveLength(i + 1)
    }
  })
})

describe('classic.UserPromptSubmit: workflow:feature markers (workflow-feature suite)', () => {
  const feature = (r: any) => (r.additionalContext || []).filter((c: string) => c.includes('Issue work detected'))

  test('a bare number fires and leaves no marker', async ($, on) => {
    mkWorld(on)
    expect(feature(await prompt($, 'port 8080'))).toEqual([LINE])
    expect(feature(await prompt($, 'continue'))).toEqual([LINE])
  })

  test('a bare number then a strong line in one session fires twice', async ($, on) => {
    mkWorld(on)
    expect(feature(await prompt($, 'port 8080'))).toEqual([LINE])
    expect(feature(await prompt($, 'work on #374'))).toEqual([LINE])
    expect(feature(await prompt($, 'continue'))).toEqual([])
  })

  test('a task notification holding "work on #12" prints nothing; the owner\'s line fires', async ($, on) => {
    mkWorld(on)
    const notice = '<task-notification>\n<task-id>b1</task-id>\n<summary>the worker said: work on #12</summary>\n</task-notification>'
    expect(feature(await prompt($, notice))).toEqual([])
    expect(feature(await prompt($, 'work on #12'))).toEqual([LINE])
  })

  test('the first fire in a session prints the line, the second prints nothing', async ($, on) => {
    mkWorld(on)
    expect(feature(await prompt($, 'work on #12'))).toEqual([LINE])
    expect(feature(await prompt($, 'continue'))).toEqual([])
  })

  test('a different session id fires again', async ($, on) => {
    mkWorld(on)
    await prompt($, 'work on #12', { session_id: 'sess-1' })
    expect(feature(await prompt($, 'work on #12', { session_id: 'sess-2' }))).toEqual([LINE])
  })

  test('an empty session id fires the full line every time and writes no marker', async ($, on) => {
    const w = mkWorld(on)
    for (let i = 0; i < 2; i++) expect(feature(await prompt($, 'work on #12', { session_id: '' }))).toEqual([LINE])
    expect([...w.store.keys()].some((k: string) => k.startsWith('workkit::'))).toBe(false)
  })
})

describe('classic.SessionStart + UserPromptSubmit: workflow:reload-guard (reload-guard suite)', () => {
  const stamped = async ($: any, on: any, opts: any = {}) => {
    const w = mkWorld(on, opts)
    await sessionStart($)
    return w
  }

  test('SessionStart writes the stamp and says nothing', async ($, on) => {
    const w = mkWorld(on)
    expect(contextOf(await sessionStart($))).toBe('')
    expect(w.sessionKeys(SID).length).toBeGreaterThan(0)
  })

  test('a second SessionStart re-stamps the current state', async ($, on) => {
    const w = await stamped($, on)
    w.touchKit('agents/worker.md')
    await sessionStart($)
    expect(noticed(await prompt($, 'hello'))).toBe(false)
  })

  test('rewriting hooks.json with identical wiring is not a change', async ($, on) => {
    const w = await stamped($, on)
    w.touchKit('hooks/hooks.json')
    expect(noticed(await prompt($, 'hello'))).toBe(false)
  })

  test('editing an existing hook script is not a change: those edits are already live', async ($, on) => {
    const w = await stamped($, on, { kit: { 'hooks/docs/state-check/run.sh': 'exit 0\n' } })
    w.touchKit('hooks/docs/state-check/run.sh', '# rewritten\nexit 0\n')
    expect(noticed(await prompt($, 'hello'))).toBe(false)
  })

  test('a FURTHER change nags again', async ($, on) => {
    const w = await stamped($, on)
    w.touchKit('hooks/hooks.json', '{ "hooks": { "Stop": [] } }\n')
    expect(noticed(await prompt($, 'hello'))).toBe(true)
    expect(noticed(await prompt($, 'hello'))).toBe(false)
    w.touchKit('hooks/hooks.json', '{ "hooks": { "Stop": [], "PreToolUse": [] } }\n')
    expect(noticed(await prompt($, 'hello'))).toBe(true)
  })

  for (const [name, change] of [
    ['a new agent file is a change, even though it has no previous mtime', (w: any) => w.touchKit('agents/scout.md', '# scout\n')],
    ['a new skill directory is a change', (w: any) => w.touchKit('skills/triage/SKILL.md', '# triage\n')],
    ['an edited agent file is a change', (w: any) => w.touchKit('agents/worker.md')],
    ['a removed agent file is a change', (w: any) => w.touchKit('agents/worker.md', null)],
  ] as const) {
    test(`${name}`, async ($, on) => {
      const w = await stamped($, on)
      change(w)
      expect(noticed(await prompt($, 'hello'))).toBe(true)
    })
  }

  // The module's files at any depth are load-time surfaces, a mods subfolder's included.
  for (const rel of ['hooks/mods/commit-gate/checks.js', 'hooks/mods/change-tracker/prompt.md']) {
    test(`an edited ${rel} triggers the reload notice`, async ($, on) => {
      const w = await stamped($, on, { kit: { [rel]: '// one\n' } })
      w.touchKit(rel, '// two\n')
      expect(noticed(await prompt($, 'hello'))).toBe(true)
    })
  }

  test('a second session started after the change is current, and hears nothing', async ($, on) => {
    const w = await stamped($, on)
    w.touchKit('agents/advisor.md', '# advisor\n')
    await sessionStart($, { session_id: 'sess-later' })
    expect(noticed(await prompt($, 'hello', { session_id: 'sess-later' }))).toBe(false)
    expect(noticed(await prompt($, 'hello'))).toBe(true)
  })

  test('no stamp at all: re-stamped silently, no phantom change', async ($, on) => {
    const w = mkWorld(on)
    expect(noticed(await prompt($, 'hello'))).toBe(false)
    expect(w.sessionKeys(SID).length).toBeGreaterThan(0)
    expect(noticed(await prompt($, 'hello'))).toBe(false)
  })

  test('no session id: exit 0, and nothing is written', async ($, on) => {
    const w = mkWorld(on)
    expect(noticed(await prompt($, 'hello', { session_id: '' }))).toBe(false)
    expect([...w.store.keys()].some((k: string) => k.startsWith('workkit::'))).toBe(false)
  })

  test('a checkout missing every surface: exit 0, silent', async ($, on) => {
    await stamped($, on, { kit: { 'hooks/hooks.json': null, 'agents/worker.md': null, 'skills/ship/SKILL.md': null } })
    expect(noticed(await prompt($, 'hello'))).toBe(false)
  })

  test('HOOK_DISABLE=1 silences it entirely', async ($, on) => {
    const w = mkWorld(on, { env: { HOOK_DISABLE: '1' } })
    await sessionStart($)
    w.touchKit('agents/scout.md', '# scout\n')
    expect(contextOf(await prompt($, 'hello'))).toBe('')
  })
})
