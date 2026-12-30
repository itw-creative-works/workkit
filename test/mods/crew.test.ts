// workflow:crew through the hooks module: a chat's first prompt, each one after it and classic.Stop write the
// session's crew record (markers/claude-crew-record/<session>) in every folder, and session.end ends it. A chat
// opened and not written in has none: session-open.test.ts. The merge, the record's spelling and its failed write: test/hooks/crew.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, firstPrompt, hooksLog, contextOf, kitLogs, HOME, REPO, PLAIN, SID, MODELS } from '../lib/mod-world.ts'

// SID's record in the machine folder; a record's key spells `-` as `_`.
const CREW_DIR = `${HOME}/.workkit/markers/claude-crew-record`
const CREW = `${CREW_DIR}/sess_1`
const TRANSCRIPT = `${HOME}/.claude/projects/-w-repo/sess-1.jsonl`

// A chat opened in `cwd` and sent its first prompt there.
const start = ($: any, cwd = REPO) => firstPrompt($, { cwd, transcript_path: TRANSCRIPT })
const prompt = ($: any, text = 'go on') => $.classic.UserPromptSubmit({ prompt: text, session_id: SID, cwd: REPO, transcript_path: TRANSCRIPT } as any)
const stop = ($: any, extra: any = {}) => $.classic.Stop({
  hook_event_name: 'Stop', session_id: SID, cwd: REPO, transcript_path: TRANSCRIPT, stop_hook_active: false, ...extra,
} as any)
const end = ($: any) => $.session.end({ reason: 'other', sessionId: SID, resume: {} } as any)

// The record as the file holds it, parsed; null for no file.
const record = (w: any) => (w.files.has(CREW) ? JSON.parse(w.files.get(CREW)) : null)
const crewWrites = (w: any) => w.fsOps.filter((o: any) => o.op === 'write' && o.path === CREW)
const crewFires = (w: any) => hooksLog(w).filter((l: any) => l.hook === 'workflow:crew')
const crewLines = (w: any) => kitLogs(w).filter((l: string) => l.includes('workflow:crew'))

describe('a chat opened and written in: workflow:crew', () => {
  test('a transcript_path in an opted-in repo: the record holds the session id, the project root, the model and that transcript, and the hooks log reads one run', async ($, on) => {
    const sub = `${REPO}/src`
    const w = mkWorld(on, { cwd: sub, root: REPO })
    await start($, sub)
    expect(record(w)).toEqual({ session: SID, cwd: REPO, transcript: TRANSCRIPT, model: MODELS.opus, effort: null })
    expect(crewFires(w)).toMatchObject([{ event: 'UserPromptSubmit', sid: SID, verdict: 'run' }])
  })

  test('a folder no opted-in repo holds: the record is written all the same and the verdict is run', async ($, on) => {
    const w = mkWorld(on, { cwd: PLAIN })
    await start($, PLAIN)
    expect(record(w)).toEqual({ session: SID, cwd: PLAIN, transcript: TRANSCRIPT, model: MODELS.opus, effort: null })
    expect(crewFires(w)).toMatchObject([{ event: 'UserPromptSubmit', verdict: 'run' }])
  })
})

describe('classic.UserPromptSubmit: workflow:crew', () => {
  test('a prompt whose record is missing writes it again; a prompt whose record is current writes nothing to it', async ($, on) => {
    const w = mkWorld(on)
    await start($)
    w.files.delete(CREW)
    await prompt($)
    expect(record(w)).toEqual({ session: SID, cwd: REPO, transcript: TRANSCRIPT, model: MODELS.opus, effort: null })
    w.fsOps.length = 0
    await prompt($)
    expect(crewWrites(w)).toEqual([])
  })

  test('a record write that fails: one $.ui.log line names workflow:crew, and the prompt\'s context arrives as the other hooks gave it', async ($, on) => {
    const w = mkWorld(on, { unwritable: [CREW_DIR] })
    const r = await prompt($, 'compact')
    expect(crewLines(w)).toHaveLength(1)
    expect(contextOf(r)).toContain('run the workkit:checkpoint skill before anything else')
    expect(contextOf(r)).not.toContain('workflow:crew')
  })
})

describe('classic.Stop: workflow:crew', () => {
  test('a Stop carrying effort high: the record\'s effort is high; a later Stop with no effort leaves it high', async ($, on) => {
    const w = mkWorld(on)
    await start($)
    await stop($, { effort: { level: 'high' } })
    expect(record(w)?.effort).toBe('high')
    await stop($)
    expect(record(w)?.effort).toBe('high')
  })
})

describe('session.end: workflow:crew', () => {
  test('the session\'s record is empty', async ($, on) => {
    const w = mkWorld(on)
    await start($)
    await end($)
    expect(w.files.get(CREW)).toBe('')
  })
})

describe('workflow:crew under WORKKIT_HOOKS_OFF=1', () => {
  test('start, a prompt, a stop and the end: no record is written and no workflow:crew line is logged', async ($, on) => {
    const w = mkWorld(on, { env: { WORKKIT_HOOKS_OFF: '1' } })
    await start($)
    await prompt($)
    await stop($, { effort: { level: 'high' } })
    await end($)
    expect(crewWrites(w)).toEqual([])
    expect(crewFires(w)).toEqual([])
    expect(crewLines(w)).toEqual([])
  })
})
