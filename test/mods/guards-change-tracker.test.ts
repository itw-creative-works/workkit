// tool.call then classic.PostToolUse (Bash) through the hooks module: docs:change-tracker, last on POST_BASH_GUARDS.
// A call whose gh journal lines park, block or close an issue, with uncommitted code or unfiled entries in the call's
// folder's opted-in repo, gets the nag as the call's context (the reason line, then the nag) and one owner line, the
// reason alone; the fingerprint's SHA-1 kept in the repo root's change-tracker marker in the machine folder, and
// silence on a state already nagged about. The verdict's own cases are test/hooks/change-tracker.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, kitLogs, GH_JOURNAL, HOME, REPO, REPO_SHA1, PLAIN, SID, SESSION_NOW, OPTED_IN, OPTED_OUT } from '../lib/mod-world.ts'
import { ghEntry, journalText } from '../lib/mod-fixtures.mjs'

const PROMPT = 'The working tree has uncommitted code/config changes. (fixture prompt.md)'
// The marker of REPO: the change-tracker folder plus the SHA-1 of the root.
const STATE = `${HOME}/.workkit/markers/claude-change-tracker/${REPO_SHA1}`
// The SHA-1 of the fingerprint text: the status line, then the diff.
const SHA1 = '468c05de032a1c9f6bac49ad51f161109d50e722'
const CODE = 'Change tracker: uncommitted code changes detected.'
const ENTRIES = 'Change tracker: unfiled entries detected.'
const FINDINGS_OFF = 'FINDINGS: findings.file is off. Build a finding that belongs to the issue in hand into it; say every other finding in chat under **🧭 Findings**, one bullet each in the cold-reader line, for the owner to answer file or drop. File nothing on your own.'
const FINDINGS_ON = 'FINDINGS: findings.file is on. File each finding outside the issue in hand as a `status:inbox` issue and print the `Filed:` trail for what you filed. If GitHub cannot be reached, put the finding in chat and stop there. The owner decides.'
const BOARD = "BOARD: PROGRESS.md still exists in this repo. Migrate it to issues (recipe: the workkit plugin's docs/project-state.md § Migration), then delete the file. Until that happens, keep it true this turn."
const INBOX = (n: number) => `INBOX: ${n} unfiled entries in ${REPO}/INBOX.md. Surface the count to the user and offer the workkit:triage skill. Filing stays deliberate: never empty the inbox as a side effect.`
const SCRATCH = (n: number) => `SCRATCH: ${n} unfiled entries in ${REPO}/.workkit/capture.md. Surface the count and offer the workkit:triage skill. Filing stays deliberate: never drain the local capture file as a side effect.`
const DIFF = (to: string) => `diff --git a/app.js b/app.js\n--- a/app.js\n+++ b/app.js\n@@ -1 +1 @@\n-one\n+${to}\n`

// The journal line of each kind of call.
const line = (over: any) => ghEntry({ ms: SESSION_NOW + 1500, numbers: [12], ...over })
const QA = line({ add: ['status:qa'] })
const BLOCKED = line({ add: ['status:blocked'] })
const CLOSE = line({ sub: 'close' })
const CLAIM = line({ add: ['status:building'] })
const COMMENT = line({ sub: 'comment' })
const SCRIPTED = 'bash scripts/flip.sh'

let calls = 0
/**
 * One Bash call as a session makes it: tool.call, the call's gh writes appending `entries` to the journal, then
 * classic.PostToolUse (classic.PostToolUseFailure with `failed`) from `cwd`, for another session with `session`.
 */
const ran = async ($: any, w: any, entries: any[], { cwd = REPO, failed = false, session = SID }: any = {}) => {
  calls += 1
  const id = `toolu_ct${calls}`
  await $.tool.call({ tool: 'Bash', command: SCRIPTED, description: 'x', tool_use_id: id } as any)
  w.files.set(GH_JOURNAL, `${w.files.get(GH_JOURNAL) ?? ''}${journalText(...entries.map((e: any) => ({ ...e, session })))}`)
  const event = { tool_name: 'Bash', tool_input: { command: SCRIPTED }, tool_use_id: id, session_id: session, cwd }
  return failed
    ? $.classic.PostToolUseFailure({ ...event, error: 'Exit code 1' } as any)
    : $.classic.PostToolUse({ ...event, tool_response: {} } as any)
}

// The nag a call's result carried: the context entry opening with a reason line; null for none.
const nagOf = (r: any) => (r?.additionalContext ?? []).find((c: string) => c.includes('Change tracker:')) ?? null
const parked = async ($: any, w: any, opts: any = {}) => nagOf(await ran($, w, [QA], opts))

// An opted-in repo whose .workkit/ is gitignored, the prompt in the kit, app.js edited.
const world = (on: any, opts: any = {}) => mkWorld(on, {
  now: SESSION_NOW,
  status: { [REPO]: ' M app.js\n' },
  diff: { [REPO]: DIFF('two') },
  ignored: [`${REPO}/.workkit/`],
  ...opts,
  // Read at each call, so a case can move the engine's session between calls.
  get sessionId() { return opts.sessionId },
  kit: { 'hooks/mods/change-tracker/prompt.md': PROMPT, ...(opts.kit || {}) },
  files: { [`${REPO}/app.js`]: 'two\n', ...(opts.files || {}) },
})

describe('classic.PostToolUse Bash: docs:change-tracker, the Contract cases', () => {
  test('a call whose journal line adds status:qa, uncommitted code in the opted-in repo: the context opens with the reason and holds the nag, the owner line is the reason alone', async ($, on) => {
    const w = world(on)
    const r = await ran($, w, [QA])
    const nag = nagOf(r)
    expect(nag?.startsWith(CODE)).toBe(true)
    expect(nag).toContain(PROMPT)
    const owner = kitLogs(w).filter((l: string) => l.includes('Change tracker:'))
    expect(owner).toEqual([CODE])
    expect(kitLogs(w).filter((l: string) => l.includes(PROMPT))).toEqual([])
    expect(r?.block).toBeUndefined()
  })

  for (const [what, entry] of [['a close line', CLOSE], ['an edit adding status:blocked', BLOCKED]] as const) {
    test(`${what}: the same nag`, async ($, on) => {
      const w = world(on)
      const nag = nagOf(await ran($, w, [entry]))
      expect(nag?.startsWith(CODE)).toBe(true)
      expect(nag).toContain(PROMPT)
    })
  }

  for (const [what, entries] of [['a line adding status:building', [CLAIM]], ['a comment line', [COMMENT]], ['no journal line', []]] as const) {
    test(`${what}: no nag, nothing written`, async ($, on) => {
      const w = world(on)
      expect(nagOf(await ran($, w, [...entries]))).toBeNull()
      expect(w.files.has(STATE)).toBe(false)
    })
  }

  test('a second park call over the same tree: no nag, and the repo root\'s marker holds the fingerprint', async ($, on) => {
    const w = world(on)
    expect(await parked($, w)).toContain(CODE)
    expect(w.files.get(STATE)).toBe(`${SHA1}\n`)
    expect(await parked($, w)).toBeNull()
    expect(w.files.get(STATE)).toBe(`${SHA1}\n`)
  })

  for (const [what, status] of [['a clean tree', {}], ['a docs-only change', { [REPO]: ' M docs/notes.md\n' }]] as const) {
    test(`${what}: no nag`, async ($, on) => {
      const w = world(on, { status, diff: {} })
      expect(await parked($, w)).toBeNull()
    })
  }

  // The park is the session repo's, so the chain runs; the tracker judges the repo of the folder the call ended in.
  test('the call\'s folder in a repo that has not opted in: no nag', async ($, on) => {
    const other = '/w/other'
    const w = world(on, {
      repos: { [REPO]: OPTED_IN, [other]: OPTED_OUT },
      status: { [REPO]: ' M app.js\n', [other]: ' M app.js\n' },
      files: { [`${other}/app.js`]: 'two\n' },
    })
    expect(await parked($, w, { cwd: other })).toBeNull()
  })

  test('prompt.md missing: one owner line naming its path, and no nag', async ($, on) => {
    const w = world(on, { kit: { 'hooks/mods/change-tracker/prompt.md': null } })
    expect(await parked($, w)).toBeNull()
    expect(kitLogs(w).filter((l: string) => l.includes('hooks/mods/change-tracker/prompt.md'))).toHaveLength(1)
  })

  test('the same call failing after its journal line (classic.PostToolUseFailure): the same nag', async ($, on) => {
    const w = world(on)
    const nag = await parked($, w, { failed: true })
    expect(nag?.startsWith(CODE)).toBe(true)
    expect(nag).toContain(PROMPT)
  })
})

describe('classic.PostToolUse Bash: docs:change-tracker, the gathering', () => {
  test('a new edit behind an identical status line: nags again, the diff is read', async ($, on) => {
    const w = world(on)
    await parked($, w)
    const first = w.files.get(STATE)
    w.diffs[REPO] = DIFF('six')
    expect(await parked($, w)).toContain(CODE)
    expect(w.files.get(STATE)).not.toBe(first)
  })

  test('an untracked file rewritten in place: nags again, its content is read', async ($, on) => {
    const w = world(on, { status: { [REPO]: '?? lib.js\n' }, diff: {}, files: { [`${REPO}/lib.js`]: 'one\n' } })
    expect(await parked($, w)).toContain(CODE)
    w.files.set(`${REPO}/lib.js`, 'two\n')
    expect(await parked($, w)).toContain(CODE)
  })

  test('a new capture entry: nags again, the capture file read, its new entry re-arms the nag', async ($, on) => {
    const capture = `${REPO}/.workkit/capture.md`
    const w = world(on, { status: {}, diff: {}, files: { [capture]: '# capture\n> header\n\na finding\n' } })
    expect(await parked($, w)).toContain(SCRATCH(1))
    expect(await parked($, w)).toBeNull()
    w.files.set(capture, '# capture\n> header\n\na finding\nanother finding\n')
    expect(await parked($, w)).toContain(SCRATCH(2))
  })

  test('the memory is the repo\'s, not the session\'s', async ($, on) => {
    // Each call's tool.call and Post share one session, as the call's record in the session's store needs.
    const session = { sessionId: 'sess-a' }
    const w = world(on, session)
    expect(await parked($, w, { session: 'sess-a' })).toContain(CODE)
    session.sessionId = 'sess-b'
    expect(await parked($, w, { session: 'sess-b' })).toBeNull()
  })

  test('a repo whose .workkit/ git does not ignore still remembers: the second park call is silent', async ($, on) => {
    const w = world(on, { ignored: [] })
    expect(await parked($, w)).toContain(CODE)
    expect(await parked($, w)).toBeNull()
    expect(w.files.get(STATE)).toBe(`${SHA1}\n`)
  })

  test('a call from a subfolder with no .workkit/ of its own: the root\'s marker, so a park from the root is silent', async ($, on) => {
    const sub = `${REPO}/packages/api`
    const w = world(on, { cwd: sub, files: { [`${sub}/index.js`]: 'x\n' } })
    expect(await parked($, w, { cwd: sub })).toContain(CODE)
    expect(w.files.get(STATE)).toBe(`${SHA1}\n`)
    expect(await parked($, w)).toBeNull()
    expect([...w.files.keys()].filter((p: string) => p.startsWith(`${sub}/.workkit`))).toEqual([])
  })

  test('a markers folder that refuses the write: the nag all the same, and one owner line naming the marker\'s path', async ($, on) => {
    const w = world(on, { unwritable: [`${HOME}/.workkit/markers`] })
    expect(await parked($, w)).toContain(CODE)
    expect(w.files.has(STATE)).toBe(false)
    const said = kitLogs(w).filter((l: string) => l.startsWith('docs:change-tracker:'))
    expect(said).toHaveLength(1)
    expect(said[0].startsWith(`docs:change-tracker: the change tracker's fingerprint could not be written at ${STATE}: `)).toBe(true)
    expect(said[0]).toContain('EACCES')
  })

  test('the call\'s folder in no git repo: no nag', async ($, on) => {
    const w = world(on)
    expect(await parked($, w, { cwd: PLAIN })).toBeNull()
  })

  test('no findings.file key anywhere: the off line, nothing filed', async ($, on) => {
    const w = world(on)
    const nag = await parked($, w)
    expect(nag).toContain(FINDINGS_OFF)
    expect(nag).not.toContain('Filed')
  })

  test('findings.file true in the global file: the status:inbox line with the Filed trail', async ($, on) => {
    const w = world(on, { files: { '/w/home/.workkit/settings.json': JSON.stringify({ findings: { file: true } }) } })
    expect(await parked($, w)).toContain(FINDINGS_ON)
  })

  test('the board reminder rides along only while PROGRESS.md is present', async ($, on) => {
    const w = world(on)
    expect(await parked($, w)).not.toContain('BOARD:')
    w.files.set(`${REPO}/PROGRESS.md`, '# PROGRESS\n')
    w.diffs[REPO] = DIFF('six')
    expect(await parked($, w)).toContain(BOARD)
  })

  test('a clean tree: unfiled INBOX entries counted, a header-only INBOX silent', async ($, on) => {
    const w = world(on, { status: {}, diff: {}, files: { [`${REPO}/INBOX.md`]: '# INBOX\n> header line\n\nan idea\nanother note\n' } })
    const nag = await parked($, w)
    expect(nag?.startsWith(ENTRIES)).toBe(true)
    expect(nag).toContain(INBOX(2))
    w.files.set(`${REPO}/INBOX.md`, '# INBOX\n> Dump anything here.\n\n')
    expect(await parked($, w)).toBeNull()
  })

  test('a clean tree: scratch entries counted, a header-only capture file silent', async ($, on) => {
    const capture = `${REPO}/.workkit/capture.md`
    const w = world(on, { status: {}, diff: {}, files: { [capture]: '# capture\n> header\n\na finding\nan idea\n' } })
    const nag = await parked($, w)
    expect(nag?.startsWith(ENTRIES)).toBe(true)
    expect(nag).toContain(SCRATCH(2))
    w.files.set(capture, '# capture\n> dump anything here\n\n')
    expect(await parked($, w)).toBeNull()
  })

  // A park to status:qa asks no other guard on the chain for gh, so any gh start here would be the tracker's.
  test('the tracker never calls gh: a park call it nags on starts no gh', async ($, on) => {
    const w = world(on)
    expect(await parked($, w)).toContain(CODE)
    expect(w.ghCalls()).toHaveLength(0)
  })
})
