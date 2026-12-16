// The write guards over work folders, through the hooks module: docs:session-guard judges each
// .workkit/state/<work>/session.md by its own caps, and safety:workkit-guard refuses an Edit of the flat
// .workkit/state/session.md and of a work folder's session.md another chat holds, while the chat's own passes; a
// hold whose marker was last written over a day ago is no chat's.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, TOOL_SPY, denyOf, HOME, REPO, SID } from '../lib/mod-world.ts'

const MARKERS = `${HOME}/.workkit/markers/claude-work`
// A marker's key spells `-` as `_`.
const OWN = `${MARKERS}/sess_1`
const OTHER = `${MARKERS}/sessB`
const notesOf = (work: string) => `${REPO}/.workkit/state/${work}/session.md`
const markerText = (work: string) => `${JSON.stringify({ folder: `${REPO}/.workkit/state/${work}`, held: true })}\n`
const notes = (n: number) => ['# Session', '', '## Active', ...Array.from({ length: n }, (_, i) => `- #${i}: a queued entry.`), '', '## Queue', '', '## Notes', ''].join('\n')

const written = ($: any, file: string) => $.classic.PostToolUse({
  tool_name: 'Write', tool_input: { file_path: file, content: '' }, tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO,
} as any)
const edit = ($: any, file: string) => $.tool.call({ tool: 'Edit', file_path: file, old_string: 'a', new_string: 'b' } as any)

describe('docs:session-guard: a work folder\'s session.md', () => {
  test('harness at 41 content lines beside docs at 30: a write of docs passes, a write of harness is bounced naming 41', async ($, on) => {
    mkWorld(on, { files: { [notesOf('harness')]: notes(41), [notesOf('docs')]: notes(30), [OWN]: markerText('harness') } })
    expect((await written($, notesOf('docs'))).block).toBeUndefined()
    expect((await written($, notesOf('harness'))).block ?? '').toContain('41 content lines')
  })
})

describe('safety:workkit-guard: the session.md a chat may edit', () => {
  test('the chat holding harness: an Edit of .workkit/state/session.md is refused naming a work folder, of docs\'s held by sessB refused naming that chat, of its own harness passed', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: { [notesOf('harness')]: notes(2), [notesOf('docs')]: notes(2), [OWN]: markerText('harness'), [OTHER]: markerText('docs') } })
    await edit($, `${REPO}/.workkit/state/session.md`)
    await edit($, notesOf('docs'))
    expect(w.toolRan).toBeUndefined()
    expect(denyOf(w, 0) ?? '').toMatch(/\.workkit\/state\/(harness|<work>)\/session\.md/)
    expect(denyOf(w, 1) ?? '').toContain('sessB')
    await edit($, notesOf('harness'))
    expect(denyOf(w, 2)).toBeNull()
    expect(w.toolRan?.file_path).toBe(notesOf('harness'))
  })

  test('harness held by two fresh markers, sess_1\'s written first: the holder is the last in name order, sess_1, as the work verbs read it, so its Edit passes', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: { [notesOf('harness')]: notes(2), [OWN]: markerText('harness'), [OTHER]: markerText('harness') } })
    await edit($, notesOf('harness'))
    expect(denyOf(w, 0)).toBeNull()
  })

  test('docs held by sessB, whose marker was last written 25 hours ago: an Edit of docs\'s session.md is refused as held by no chat', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = mkWorld(on, { files: { [notesOf('harness')]: notes(2), [notesOf('docs')]: notes(2), [OWN]: markerText('harness'), [OTHER]: markerText('docs') } })
    w.mtimes.set(OTHER, w.now - 25 * 3600e3)
    await edit($, notesOf('docs'))
    expect(denyOf(w, 0) ?? '').toContain('held by no chat')
  })
})
