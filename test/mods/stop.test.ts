// classic.Stop through the hooks module: manager:close-guard reads the turn off
// $.session.messages() and the model off $.session.model(). Every Stop finding is a note: one
// $.ui.log line, the same line added to the session's stop-notes key, the event passed on untouched.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, hooksLog, row, REPO, SID, MODELS, ranIntoBackground, agentStop, planBatch, planIssue, stopNotesKey,
} from '../lib/mod-world.ts'
import { planFile } from '../lib/mod-batch.ts'
import { BG_TASK as TASK } from '../lib/mod-fixtures.mjs'

const stop = ($: any, extra: any = {}) => $.classic.Stop({
  hook_event_name: 'Stop', session_id: SID, cwd: REPO, stop_hook_active: false, ...extra,
})
const edits = (n: number) => Array.from({ length: n }, () => [row.tool('Edit', { file_path: '/x', old_string: 'a', new_string: 'b' }), row.result()]).flat()
const spawn = (type: string) => [row.tool('Task', { subagent_type: type, prompt: 'brief' }), row.result()]
const guardLogs = (w: any) => w.logs.filter((l: string) => l.startsWith('manager:close-guard:'))
const RULE3 = (n: number) => `manager:close-guard: the frontier model made ${n} edits itself this turn with no worker spawn: implementation belongs with workkit:worker.`
const settings = (manager: unknown) => JSON.stringify({ enabled: true, manager })
const NOTES = stopNotesKey()
const notesOf = (w: any) => w.store.get(NOTES) ?? null
// The owner lines of the three Stop findings, in the order logged.
const FINDING = /^(manager:close-guard|background-guard|workflow:batch):/
const findings = (w: any, from = 0) => w.logs.slice(from).filter((l: string) => FINDING.test(l))
// A plan whose line is **[harness • Batch 2/2 • second • `building`]**, and a final reply without it.
const WORKING = planFile(REPO, planBatch('first', 'complete', planIssue(12)), planBatch('second', 'building', planIssue(14)))
const REPLY = 'Parked #14 at qa; the verifier runs next.'

describe('classic.Stop: the Contract cases', () => {
  test('stop_hook_active: true says nothing', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, messages: [row.user(), ...edits(6)] })
    await stop($, { stop_hook_active: true })
    expect(guardLogs(w)).toHaveLength(0)
    expect(w.reached.filter((e: string) => e === 'classic.Stop')).toHaveLength(1)
  })

  test('five edits after the last owner prompt, a frontier model and no spawn: the rule 3 line', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, messages: [row.user(), ...edits(5)] })
    await stop($)
    expect(guardLogs(w)).toEqual([RULE3(5)])
    expect(hooksLog(w).some((l: any) => l.hook === 'manager:close-guard' && l.verdict === 'run')).toBe(true)
  })

  test('WORKKIT_MANAGER_CLOSE_EDITS=2 and two edits: the line', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, env: { WORKKIT_MANAGER_CLOSE_EDITS: '2' }, messages: [row.user(), ...edits(2)] })
    await stop($)
    expect(guardLogs(w)).toEqual([RULE3(2)])
  })

  test('one Task spawn of workkit:worker and no verifier: the rule 4 line, the same line in stop-notes, no block and no context', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, messages: [row.user(), ...spawn('workkit:worker')] })
    const r = await stop($)
    const lines = guardLogs(w)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('verifier')
    expect(lines[0]).toContain('consider')
    expect(lines[0].endsWith('.')).toBe(true)
    expect(notesOf(w)).toEqual(lines)
    expect(r?.block).toBeUndefined()
    expect(r?.additionalContext).toBeUndefined()
  })

  test('manager.enabled: false in the repo settings: no line', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, repos: { [REPO]: settings({ enabled: false }) }, messages: [row.user(), ...edits(6)] })
    await stop($)
    expect(guardLogs(w)).toHaveLength(0)
  })
})

describe('classic.Stop: the answer and the gate', () => {
  test('the output never continues the turn: no block, no context, the event passed on once', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable })
    for (const [i, messages] of [[row.user(), ...edits(6)], [row.user(), ...spawn('worker')]].entries()) {
      w.messages = messages
      const r = await stop($)
      expect(guardLogs(w)).toHaveLength(i + 1)
      expect(r?.block).toBeUndefined()
      expect(r?.preventContinuation).toBeUndefined()
      expect(r?.additionalContext).toBeUndefined()
      expect(w.reached.filter((e: string) => e === 'classic.Stop')).toHaveLength(i + 1)
    }
  })

  test('WORKKIT_HOOKS_OFF=1 is a silent no-op but safety:owner-pass\'s ask record: no line logged, no stop-notes key, no hooks-log line, the event passed on', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, env: { WORKKIT_HOOKS_OFF: '1' }, files: WORKING, messages: [row.user(), ...edits(6)] })
    await stop($, { last_assistant_message: REPLY })
    expect(w.logs).toEqual([])
    expect(notesOf(w)).toBeNull()
    expect(hooksLog(w).filter((l: any) => l.hook === 'manager:close-guard')).toHaveLength(0)
    expect(w.reached.filter((e: string) => e === 'classic.Stop')).toHaveLength(1)
  })

  test('a repo that has not opted in: no line, and the fire logs stood-down', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, repos: { [REPO]: null }, messages: [row.user(), ...edits(6)] })
    await stop($)
    expect(guardLogs(w)).toHaveLength(0)
    expect(hooksLog(w).some((l: any) => l.hook === 'manager:close-guard' && l.verdict === 'stood-down')).toBe(true)
  })
})

describe('classic.Stop: every finding a note', () => {
  test('close-guard, background-guard and batch findings on one stop: three owner lines in that order, stop-notes holding them in that order, the event passed on once, untouched', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, files: WORKING, messages: [row.user(), ...spawn('workkit:worker')] })
    await ranIntoBackground($, w, { command: TASK.command, agent: 'agent-a', taskId: TASK.id })
    await agentStop($, 'agent-a', [TASK])
    const from = w.logs.length
    const r = await stop($, { last_assistant_message: REPLY, background_tasks: [TASK] })
    const lines = findings(w, from)
    expect(lines.map((l: string) => l.match(FINDING)?.[1])).toEqual(['manager:close-guard', 'background-guard', 'workflow:batch'])
    expect(lines[1]).toContain(TASK.id)
    expect(lines[2]).toContain('**[harness • Batch 2/2 • second • `building`]**')
    expect(notesOf(w)).toEqual(lines)
    expect(r?.block).toBeUndefined()
    expect(r?.additionalContext).toBeUndefined()
    expect(w.reached.filter((e: string) => e === 'classic.Stop')).toHaveLength(1)
  })

  test('stop-notes already holding a note: the stop\'s new note follows it', async ($, on) => {
    const older = 'workflow:batch: the reply did not hold **[harness • Batch 1/1 • batch names and ids • `building`]**, the plan\'s line at this stop.'
    const w = mkWorld(on, { model: MODELS.fable, store: { [NOTES]: [older] }, messages: [row.user(), ...spawn('workkit:worker')] })
    await stop($)
    expect(notesOf(w)).toEqual([older, ...guardLogs(w)])
    expect(guardLogs(w)).toHaveLength(1)
  })
})
