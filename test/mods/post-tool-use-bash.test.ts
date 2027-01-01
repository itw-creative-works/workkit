// tool.call then classic.PostToolUse (Bash) through the hooks module, POST_BASH_GUARDS, which never
// blocks: tool.call keeps the call's record in the session's store, every journal of the gh journal folder with
// its length in name order, and the Post hook, or PostToolUseFailure for a call that failed, reads the lines each
// journal gained past it, oldest first, by the engine's ranged reads, never the command text, and drops the
// record. workflow:snapshot's take, add and drop through the snapshot.js command, and
// workflow:public-mirror's public/mirror.js after a status edit in a paired repo, each through $.process.run;
// docs:change-tracker last, and the owner line each guard's `say`, else its context. The plans' own cases:
// test/hooks/workflow-snapshot.test.js, public-mirror.test.js and test/mods/guards-change-tracker.test.ts.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, firstPrompt, hooksLog, contextOf, GH_JOURNAL as JOURNAL, REPO, REPO_SHA1, HOME, SID, OPTED_IN, OPTED_OUT, heals, starts, SET_UP, SWITCH_ON, setUpLine, madeLine,
  HEAL, BROKEN, faultLine, WORLD, sha1Of,
} from '../lib/mod-world.ts'
import { ghEntry, journalText } from '../lib/mod-fixtures.mjs'

const TMP = `${WORLD}/tmp`
// The snapshot folder of the session repo: HOME's .cache/workkit/snapshot, the SHA-1 of the root.
const SNAP = `${HOME}/.cache/workkit/snapshot/${REPO_SHA1}`
const LIVE = { [`${SNAP}/tree/src/x.js`]: 'module.exports = 1;\n', [`${SNAP}/head`]: `${'c'.repeat(40)}\n`, [`${SNAP}/issues`]: '5\n' }
const OTHER = `${WORLD}/other`
// The second repo's gh journal, keyed by the SHA-1 of its root.
const OTHER_JOURNAL = `${HOME}/.workkit/markers/claude-gh-journal/${await sha1Of(OTHER)}`
// The store name of tool use toolu_1's record, in the session's store.
const RECORD = `workkit:${SID}:call:toolu_1`
const journalsOf = (w: any) => w.store.get(RECORD)?.journals
const issue = (number: number, ...labels: string[]) => ({ number, labels: labels.map((name) => ({ name })) })

// The journal line each gh write leaves.
const CLAIM = (n: number) => ghEntry({ numbers: [n], add: ['status:building'] })
// A Bash call whose gh writes no command parser sees: a script runs them.
const SCRIPTED = 'bash scripts/flip.sh'

const call = ($: any, command: string) => $.tool.call({ tool: 'Bash', command, description: 'x', tool_use_id: 'toolu_1' })
const journaledAt = (w: any, path: string, ...entries: any[]) => w.files.set(path, `${w.files.get(path) ?? ''}${journalText(...entries)}`)
const journaled = (w: any, ...entries: any[]) => journaledAt(w, JOURNAL, ...entries)
const after = ($: any, command: string, extra: any = {}) => $.classic.PostToolUse({
  tool_name: 'Bash', tool_input: { command }, tool_response: {}, tool_use_id: 'toolu_1', session_id: SID, cwd: REPO, ...extra,
})

/**
 * One Bash call as a session makes it: tool.call with `command`, the call's gh writes appending
 * `entries` to the journal, then classic.PostToolUse for the same tool use.
 */
const ran = async ($: any, w: any, command: string, ...entries: any[]) => {
  await call($, command)
  journaled(w, ...entries)
  return after($, command)
}
// Each gh journal the module read, once, in the order first read.
const journalsRead = (w: any) => [...new Set(w.fsOps
  .filter((o: any) => o.op === 'read' && o.path.startsWith(`${HOME}/.workkit/markers/claude-gh-journal/`)).map((o: any) => o.path))]
// Every start of a tool the engine's file calls stand in for, by its argv.
const fileToolStarts = (w: any) => w.calls.filter((c: any) => ['tail', 'wc', 'rm', 'mkdir'].includes(c.argv[0].split('/').pop())).map((c: any) => c.argv)
const world = (on: any, opts: any = {}) => mkWorld(on, { env: { TMPDIR: TMP }, ...opts })

// Each snapshot.js run as [mode, root, ...args], with its init; the repo a take reads its issues in (`--repo=`) left
// out, the engine's own cases reading it back (test/hooks/workflow-snapshot.test.js).
const snapshotRuns = (w: any) => w.runs('/workflow/lib/snapshot.js').map((c: any) => {
  const at = c.argv.findIndex((a: string) => a.endsWith('/workflow/lib/snapshot.js'))
  return { args: c.argv.slice(at + 1).filter((a: string) => !a.startsWith('--repo=')), init: c.init }
})
const modes = (w: any) => snapshotRuns(w).map((r: any) => r.args[0])

describe('classic.PostToolUse Bash: workflow:snapshot, the Contract cases', () => {
  test('given a claim of #5 journaled by the call, then snapshot.js take <root> 5 ran and nothing was denied: the loader routes workflow:snapshot, its 600s timeout', async ($, on) => {
    const w = world(on, { gh: { issues: [issue(5, 'status:building')] } })
    const r = await ran($, w, SCRIPTED, CLAIM(5))
    expect(r?.block).toBeUndefined()
    const runs = snapshotRuns(w)
    expect(runs.map((x: any) => x.args[0])).toEqual(['take'])
    expect(runs[0].args[1]).toBe(REPO)
    expect(runs[0].args.slice(2)).toContain('5')
    expect(runs[0].init.timeoutMs).toBe(600000)
    expect(hooksLog(w).filter((l: any) => l.hook === 'workflow:snapshot').map((l: any) => l.verdict)).toEqual(['run'])
  })

  test('case 1: a claim journaled before this call\'s record is not read again: the record holds the journal and its length, the take records #5 alone', async ($, on) => {
    const before = journalText(CLAIM(4))
    const w = world(on, { gh: { issues: [issue(4, 'status:building'), issue(5, 'status:building')] }, files: { [JOURNAL]: before } })
    await call($, SCRIPTED)
    expect(journalsOf(w)).toEqual([{ journal: JOURNAL, bytes: before.length }])
    journaled(w, CLAIM(5))
    await after($, SCRIPTED)
    expect(w.store.has(RECORD)).toBe(false)
    const runs = snapshotRuns(w)
    expect(runs.map((x: any) => x.args[0])).toEqual(['take'])
    expect(runs[0].args.slice(2)).toEqual(['5'])
  })

  test('case 1: a claim in the command whose gh write journaled nothing (the write failed), the journal folder empty: the record holds no journals, no snapshot run', async ($, on) => {
    const w = world(on, { gh: { issues: [issue(5, 'status:building')] } })
    const command = 'gh issue edit 5 --add-label status:building'
    await call($, command)
    expect(journalsOf(w)).toEqual([])
    const r = await after($, command)
    expect(r?.block).toBeUndefined()
    expect(snapshotRuns(w)).toEqual([])
  })

  test('a call that cd\'d into another repo: the Post reads the journal that grew, the session repo\'s, not the Post cwd\'s', async ($, on) => {
    const w = world(on, { repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN }, gh: { issues: [issue(5, 'status:building')] } })
    await call($, `cd ${OTHER} && ${SCRIPTED}`)
    journaled(w, CLAIM(5))
    await after($, `cd ${OTHER} && ${SCRIPTED}`, { cwd: OTHER })
    expect(journalsRead(w)).toEqual([JOURNAL])
    expect(fileToolStarts(w)).toEqual([])
    expect(snapshotRuns(w).map((x: any) => x.args)).toEqual([['take', REPO, '5']])
  })

  test('case 1.6: classic.PostToolUseFailure: a Bash call that failed after its gh write landed still takes the write\'s claim, and its record is dropped', async ($, on) => {
    const w = world(on, { gh: { issues: [issue(5, 'status:building')] } })
    const command = `${SCRIPTED} && false`
    await call($, command)
    journaled(w, CLAIM(5))
    const r = await $.classic.PostToolUseFailure({
      tool_name: 'Bash', tool_input: { command }, tool_use_id: 'toolu_1', error: 'Exit code 1', session_id: SID, cwd: REPO,
    })
    expect(r?.block).toBeUndefined()
    const runs = snapshotRuns(w)
    expect(runs.map((x: any) => x.args[0])).toEqual(['take'])
    expect(runs[0].args.slice(2)).toEqual(['5'])
    expect(w.store.has(RECORD)).toBe(false)
  })

  test('given a close journaled while #6 waits at qa, then drop ran for the root: the engine judges it', async ($, on) => {
    const w = world(on, { files: LIVE, gh: { issues: [issue(6, 'status:qa')] } })
    const r = await ran($, w, SCRIPTED, ghEntry({ sub: 'close', numbers: [5] }))
    expect(r?.block).toBeUndefined()
    const runs = snapshotRuns(w)
    expect(runs.map((x: any) => x.args[0])).toEqual(['drop'])
    expect(runs[0].args[1]).toBe(REPO)
  })
})

// Session folder in REPO (A); OTHER (B) a second opted-in repo; DECLINED (C) a repo whose settings do not opt in.
// Each journal is keyed by the SHA-1 of its repo's root, as the shim writes it.
const TWO = { repos: { [REPO]: OPTED_IN, [OTHER]: OPTED_IN } }
const DECLINED = `${WORLD}/declined`
const DECLINED_JOURNAL = `${HOME}/.workkit/markers/claude-gh-journal/${await sha1Of(DECLINED)}`
const CLAIM_B = (n: number, over: any = {}) => ghEntry({ numbers: [n], add: ['status:building'], repo: 'acme/other', cwd: OTHER, ...over })
const INTO_B = `cd ${OTHER} && gh issue edit 7 --add-label status:building`
const takes = (w: any) => snapshotRuns(w).map((x: any) => x.args)

describe('classic.PostToolUse Bash: every journal of the gh journal folder', () => {
  test('case 1: cd <B> && gh issue edit 7, B\'s journal gaining the claim: the take runs for B with #7, from B\'s root', async ($, on) => {
    const w = world(on, { ...TWO, files: { [OTHER_JOURNAL]: '' } })
    await call($, INTO_B)
    journaledAt(w, OTHER_JOURNAL, CLAIM_B(7))
    const r = await after($, INTO_B)
    expect(r?.block).toBeUndefined()
    expect(takes(w)).toEqual([['take', OTHER, '7']])
    expect(snapshotRuns(w)[0].init.cwd).toBe(OTHER)
  })

  test('case 2: A\'s and B\'s journals each gaining a claim in one call, B\'s the older: both are read, B\'s first, and the record is dropped', async ($, on) => {
    const w = world(on, TWO)
    const command = `gh issue edit 5 --add-label status:building && ${INTO_B}`
    await call($, command)
    journaled(w, CLAIM(5))
    journaledAt(w, OTHER_JOURNAL, CLAIM_B(7, { ms: CLAIM(5).ms - 1000 }))
    await after($, command)
    expect(takes(w)).toEqual([['take', OTHER, '7'], ['take', REPO, '5']])
    expect(w.store.has(RECORD)).toBe(false)
  })

  test('case 3: B\'s claim of #6 held before the call is not read, the take records #7 alone, and A\'s journal, which did not grow, is never read', async ($, on) => {
    const w = world(on, { ...TWO, files: { [JOURNAL]: journalText(CLAIM(4)), [OTHER_JOURNAL]: journalText(CLAIM_B(6)) } })
    await call($, INTO_B)
    journaledAt(w, OTHER_JOURNAL, CLAIM_B(7))
    await after($, INTO_B)
    expect(takes(w)).toEqual([['take', OTHER, '7']])
    expect(journalsRead(w)).toEqual([OTHER_JOURNAL])
  })

  test('case 4: bash scripts/flip.sh, no cd in the text, its write landing in B\'s journal: the take runs for B with #7', async ($, on) => {
    const w = world(on, TWO)
    await call($, SCRIPTED)
    journaledAt(w, OTHER_JOURNAL, CLAIM_B(7))
    await after($, SCRIPTED)
    expect(takes(w)).toEqual([['take', OTHER, '7']])
  })

  test('case 5: B\'s journal, absent before the call and the mark holding A\'s alone, holds one claim after it: the line is read from its start', async ($, on) => {
    const w = world(on, { ...TWO, files: { [JOURNAL]: journalText(CLAIM(4)) } })
    await call($, INTO_B)
    journaledAt(w, OTHER_JOURNAL, CLAIM_B(7))
    await after($, INTO_B)
    expect(takes(w)).toEqual([['take', OTHER, '7']])
  })

  test('case 6: C\'s journal gaining a claim of #3 from C\'s root, C a repo that has not opted in: the line is dropped and no snapshot run is made', async ($, on) => {
    const w = world(on, { repos: { [REPO]: OPTED_IN, [DECLINED]: OPTED_OUT } })
    const command = `cd ${DECLINED} && gh issue edit 3 --add-label status:building`
    await call($, command)
    journaledAt(w, DECLINED_JOURNAL, ghEntry({ numbers: [3], add: ['status:building'], repo: 'acme/declined', cwd: DECLINED }))
    await after($, command)
    expect(snapshotRuns(w)).toEqual([])
  })

  test('case 7: a folder of two journals: the record names both in name order, each with its length', async ($, on) => {
    const [a, b] = [journalText(CLAIM(4)), journalText(CLAIM_B(6))]
    const w = world(on, { ...TWO, files: { [OTHER_JOURNAL]: b, [JOURNAL]: a } })
    await call($, INTO_B)
    const both = [{ journal: JOURNAL, bytes: a.length }, { journal: OTHER_JOURNAL, bytes: b.length }]
    // A journal's name is its root's SHA-1, so which comes first is the drive's to say.
    expect(journalsOf(w)).toEqual(JOURNAL < OTHER_JOURNAL ? both : both.reverse())
  })

  test('case 1.5: a call made while no journal exists keeps a record of no journals, and the repo\'s first journal, which the call writes, is read from its start', async ($, on) => {
    const w = world(on, { gh: { issues: [issue(5, 'status:building')] } })
    await call($, SCRIPTED)
    expect(journalsOf(w)).toEqual([])
    journaled(w, CLAIM(5))
    await after($, SCRIPTED)
    expect(takes(w)).toEqual([['take', REPO, '5']])
  })

  test('case 1.3: between the call and its Post the store holds the record, after them it does not; no tail, wc, rm or mkdir starts, and the claim is taken', async ($, on) => {
    const before = journalText(CLAIM(4))
    const w = world(on, { gh: { issues: [issue(4, 'status:building'), issue(5, 'status:building')] }, files: { [JOURNAL]: before } })
    await call($, SCRIPTED)
    expect(w.store.get(RECORD)).toMatchObject({ root: REPO, journals: [{ journal: JOURNAL, bytes: before.length }] })
    journaled(w, CLAIM(5))
    await after($, SCRIPTED)
    expect(w.store.has(RECORD)).toBe(false)
    expect(fileToolStarts(w)).toEqual([])
    expect(takes(w)).toEqual([['take', REPO, '5']])
  })

  test('case 1.8: a Bash call safety:capture-guard refuses keeps its record until session.end, which leaves no key of the session', async ($, on) => {
    const w = world(on, { files: { [`${REPO}/.workkit/capture.md`]: '# capture\n' } })
    await call($, 'cat .workkit/capture.md')
    expect(w.toolRan).toBeUndefined()
    expect(w.store.has(RECORD)).toBe(true)
    await $.session.end({ reason: 'other', sessionId: SID, resume: {} } as any)
    expect(w.sessionKeys(SID)).toEqual([])
  })

  test('case 8: the session folder in C, bash scripts/flip.sh landing a claim from B\'s root in B\'s journal: the take runs for B with #7', async ($, on) => {
    const w = world(on, { repos: { [OTHER]: OPTED_IN, [DECLINED]: OPTED_OUT }, cwd: DECLINED })
    await call($, SCRIPTED)
    journaledAt(w, OTHER_JOURNAL, CLAIM_B(7))
    await after($, SCRIPTED, { cwd: DECLINED })
    expect(takes(w)).toEqual([['take', OTHER, '7']])
  })
})

// The session repo paired with a public issue repo in its committed settings.
const PAIRED = { [REPO]: '{ "enabled": true, "public": "acme/public" }\n' }
const mirrorRuns = (w: any) => w.runs('public/mirror.js')

describe('classic.PostToolUse Bash: workflow:public-mirror', () => {
  test('given a paired repo and a journaled edit adding status:qa to #12, then node public/mirror.js 12 ran from the root and nothing was denied', async ($, on) => {
    const w = world(on, { repos: PAIRED })
    const r = await ran($, w, SCRIPTED, ghEntry({ numbers: [12], add: ['status:qa'] }))
    expect(r?.block).toBeUndefined()
    const runs = mirrorRuns(w)
    expect(runs.length).toBe(1)
    expect(runs[0].argv.slice(-1)).toEqual(['12'])
    expect(runs[0].init.cwd).toBe(REPO)
  })
})

describe('classic.PostToolUse Bash: a write journaled during the call, by the session that made it', () => {
  // The session of another chat, which writes to the same journal while this chat's call runs.
  const THEIRS = { session: 'sess-2' }

  for (const [what, entry, files] of [
    ['a claim of #5', { ...CLAIM(5), ...THEIRS }, {}],
    ['a close of #5, a snapshot of #5 standing', ghEntry({ sub: 'close', numbers: [5], ...THEIRS }), LIVE],
  ] as const) {
    test(`${what}, by another chat: snapshot.js does not run`, async ($, on) => {
      const w = world(on, { files, gh: { issues: [issue(5, 'status:building')] } })
      await ran($, w, SCRIPTED, entry)
      expect(takes(w)).toEqual([])
    })
  }

  test('a claim of #5 that names no session: the take runs, as for the chat\'s own', async ($, on) => {
    const w = world(on, { gh: { issues: [issue(5, 'status:building')] } })
    await ran($, w, SCRIPTED, { ...CLAIM(5), session: '' })
    expect(takes(w)).toEqual([['take', REPO, '5']])
  })

  test('a claim of #5 by an agent of the chat, under the chat\'s session: the take runs', async ($, on) => {
    const w = world(on, { gh: { issues: [issue(5, 'status:building')] } })
    await $.tool.call({ tool: 'Bash', command: SCRIPTED, description: 'x', tool_use_id: 'toolu_1', agentId: 'agent-1' })
    journaled(w, CLAIM(5))
    await after($, SCRIPTED, { agent_id: 'agent-1', agent_type: 'workkit:worker' })
    expect(takes(w)).toEqual([['take', REPO, '5']])
  })

  test('an edit adding status:qa to #12 by another chat, the repo paired: public/mirror.js does not run', async ($, on) => {
    const w = world(on, { repos: PAIRED })
    await ran($, w, SCRIPTED, ghEntry({ numbers: [12], add: ['status:qa'], ...THEIRS }))
    expect(mirrorRuns(w)).toEqual([])
  })
})

describe('classic.PostToolUse Bash: workflow:snapshot, the claim and the release', () => {
  test('a claim on a fork clone\'s upstream, the repo gh acts on there: the take names that repo, so its issues are read there', async ($, on) => {
    const w = world(on, { remotes: { [REPO]: 'remote.upstream.url https://github.com/acme/upstream.git\n' } })
    await ran($, w, SCRIPTED, ghEntry({ numbers: [5], add: ['status:building'], repo: 'acme/upstream' }))
    expect(w.runs('/workflow/lib/snapshot.js').map((c: any) => c.argv.slice(-4))).toEqual([['take', REPO, '--repo=acme/upstream', '5']])
  })

  test('a second claim while the snapshot is live adds its number and leaves the tree alone: stale answers live, add runs', async ($, on) => {
    const w = world(on, { files: LIVE, snapshot: { stale: { exitCode: 1 } } })
    await ran($, w, SCRIPTED, CLAIM(6))
    expect(modes(w)).not.toContain('take')
    const add = snapshotRuns(w).find((x: any) => x.args[0] === 'add')
    expect(add?.args.slice(1)).toEqual([REPO, '6'])
  })

  test('a claim after every recorded issue left building replaces the snapshot: stale answers stale, take runs', async ($, on) => {
    const w = world(on, { files: LIVE, snapshot: { stale: { exitCode: 0 } } })
    await ran($, w, SCRIPTED, CLAIM(6))
    expect(modes(w)).toContain('take')
    expect(modes(w)).not.toContain('add')
  })

  test('a failed GitHub read at a claim keeps the live snapshot and adds the number', async ($, on) => {
    const w = world(on, { files: LIVE, snapshot: { stale: { exitCode: 2 } } })
    await ran($, w, SCRIPTED, CLAIM(6))
    expect(modes(w)).not.toContain('take')
    expect(modes(w)).toContain('add')
  })

  test('a claim whose add fails, the snapshot gone by then: a take follows, so the claim ends with one and no notice', async ($, on) => {
    const w = world(on, { files: LIVE, snapshotDirs: { [REPO]: SNAP }, snapshot: { add: { exitCode: 1, stderr: `could not record the issues in ${SNAP}\n` } } })
    const r = await ran($, w, SCRIPTED, CLAIM(5))
    expect(snapshotRuns(w).map((x: any) => x.args)).toEqual([['add', REPO, '5'], ['take', REPO, '5']])
    expect(w.files.get(`${SNAP}/issues`)).toBe('5\n')
    expect(contextOf(r)).not.toContain('workflow:snapshot')
  })

  test('a re-claim of a recorded issue after a block keeps the first tree, the number once', async ($, on) => {
    const w = world(on, { files: LIVE, snapshot: { stale: { exitCode: 0 } } })
    await ran($, w, SCRIPTED, CLAIM(5))
    expect(modes(w)).not.toContain('take')
  })
})

// The session in NEW, a folder outside every repo until `git init` runs there; the world's heal stands for the
// engine, which alone decides whose repo it is.
const NEW = `${WORLD}/new`
const outside = (on: any, opts: any = {}) => world(on, {
  repos: { [REPO]: OPTED_IN }, cwd: NEW, dirs: [NEW], files: SWITCH_ON, standards: { state: 'undecided', heal: SET_UP }, ...opts,
})
const gitInit = (w: any, root: string) => {
  w.repos[root] = null
  w.files.set(`${root}/.git/HEAD`, 'ref: refs/heads/main\n')
}
const failedAfter = ($: any, command: string, extra: any = {}) => $.classic.PostToolUseFailure({
  tool_name: 'Bash', tool_input: { command }, tool_use_id: 'toolu_1', error: 'Exit code 1', session_id: SID, cwd: REPO, ...extra,
})
const healedRoots = (w: any) => heals(w).map((c: any) => c.argv.slice(2))
const reports = (r: any, text: string) => (r?.additionalContext ?? []).filter((c: string) => c.includes(text))

describe('classic.PostToolUse Bash: workkit sets itself up in the owner\'s repo (the Contract cases)', () => {
  for (const [event, ended] of [['PostToolUse', after], ['PostToolUseFailure', failedAfter]] as const) {
    test(`case 18: a call that began outside every repo and ended in one, ${event}: the heal runs there after the call's own checks, its report on the call`, async ($, on) => {
      const w = outside(on)
      await call($, 'git init')
      gitInit(w, NEW)
      // The same call claimed an issue of the opted-in REPO, so a check of the call's own runs.
      journaled(w, CLAIM(5))
      const r = await ended($, 'git init', { cwd: NEW })
      expect(healedRoots(w)).toEqual([[NEW]])
      const at = (suffix: string) => w.calls.findIndex((c: any) => c.argv.some((a: string) => a.endsWith(suffix)))
      expect(at('/workflow/lib/snapshot.js')).toBeGreaterThanOrEqual(0)
      expect(at('/workflow/standards.js')).toBeGreaterThan(at('/workflow/lib/snapshot.js'))
      expect(r?.block).toBeUndefined()
      expect(reports(r, 'issue forms')).toHaveLength(1)
      expect(w.logs.filter((l: string) => l === setUpLine(NEW))).toHaveLength(1)
    })
  }

  test('case 19: a call from an opted-in repo that only ends in another starts nothing there; the next call that begins there sets it up', async ($, on) => {
    const w = world(on, { repos: { [REPO]: OPTED_IN, [OTHER]: null }, files: SWITCH_ON, standards: { state: 'undecided', heal: SET_UP } })
    await call($, `cd ${OTHER} && git log`)
    await after($, `cd ${OTHER} && git log`, { cwd: OTHER })
    expect(w.runs('standards.js')).toEqual([])
    w.cwd = OTHER
    await call($, 'git log')
    await after($, 'git log', { cwd: OTHER })
    expect(healedRoots(w)).toEqual([[OTHER]])
  })

  // One call in OTHER, the session's own folder.
  const inOther = async ($: any) => {
    await call($, 'git log')
    return after($, 'git log', { cwd: OTHER })
  }
  const otherWorld = (on: any, heal: any) => world(on, { repos: { [OTHER]: null }, cwd: OTHER, files: SWITCH_ON, standards: { state: 'undecided', heal } })

  test('case 21: a heal that exits 1 and leaves the repo out: nothing is said, and the next call runs it again', async ($, on) => {
    const w = otherWorld(on, { exitCode: 1, stdout: '', stderr: `  ⚠ standards: ${OTHER} waits to be set up: a rebase is going in it\n` })
    expect(contextOf(await inOther($))).toBe('')
    expect(w.logs).toEqual([])
    w.standards.heal = SET_UP
    expect(reports(await inOther($), 'issue forms')).toHaveLength(1)
    expect(healedRoots(w)).toEqual([[OTHER], [OTHER]])
  })

  test('case 21: a heal that exits 0 and leaves the repo out, another person\'s: no later call of the session runs it', async ($, on) => {
    const w = otherWorld(on, { exitCode: 0, stdout: '', stderr: '  · this repo is not in the issue workflow\n' })
    await inOther($)
    expect(healedRoots(w)).toEqual([[OTHER]])
    await inOther($)
    await inOther($)
    expect(healedRoots(w)).toEqual([[OTHER]])
  })

  // OTHER's settings file does not parse, `autoEnable` on or off; the fault line a result carries, and those on screen.
  const brokenOther = (on: any, files: any, state = 'unreadable') => world(on, { repos: { [REPO]: OPTED_IN, [OTHER]: BROKEN }, files, standards: { state, heal: HEAL } })
  const onScreen = (w: any) => w.logs.filter((l: string) => l.includes(`${OTHER}/.workkit/settings.json`))

  for (const [name, files] of [['on', SWITCH_ON], ['off', {}]] as const) {
    test(`case 37: a chat that moves into a repo whose settings file does not parse, the switch ${name}: its line once on screen and once for Claude, none from a second call or a write there, and nothing written`, async ($, on) => {
      const w = brokenOther(on, files)
      w.cwd = OTHER
      expect(reports(await inOther($), 'settings.json')).toEqual([faultLine(OTHER)])
      expect(onScreen(w)).toEqual([`workflow:standards: ${faultLine(OTHER)}`])
      expect(reports(await inOther($), 'settings.json')).toEqual([])
      const wrote = await $.classic.PostToolUse({
        tool_name: 'Write', tool_input: { file_path: `${OTHER}/a.js`, content: '' }, tool_response: {}, tool_use_id: 'toolu_2', session_id: SID, cwd: OTHER,
      } as any)
      expect(reports(wrote, 'settings.json')).toEqual([])
      expect(onScreen(w)).toHaveLength(1)
      expect(healedRoots(w)).toEqual([])
      expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path.startsWith(`${OTHER}/`))).toEqual([])
    })
  }

  test('case 37: the home clone with a broken settings file: no line on screen, none for Claude, no offer, and the engine asked once', async ($, on) => {
    const w = brokenOther(on, SWITCH_ON, 'home')
    w.cwd = OTHER
    for (const _ of [1, 2]) expect((await inOther($)).additionalContext ?? []).toEqual([])
    expect(w.logs.filter((l: string) => l.startsWith('workflow:standards:'))).toEqual([])
    expect(w.calls.filter((c: any) => c.argv.includes(OTHER) && c.argv.some((a: string) => a.endsWith('standards.js'))).map((c: any) => c.argv.at(-2))).toEqual(['--state'])
  })

  test('case 37: the first prompt of a chat opened in that repo said the line: the first call there adds none', async ($, on) => {
    const w = brokenOther(on, SWITCH_ON)
    w.cwd = OTHER
    const started = await firstPrompt($, { cwd: OTHER })
    expect(reports(started, 'settings.json')).toEqual([faultLine(OTHER)])
    expect(reports(await inOther($), 'settings.json')).toEqual([])
    expect(onScreen(w)).toHaveLength(1)
  })

  test('case 22: a second call ending in the same repo while the heal runs: one heal, and the second says nothing', async ($, on) => {
    let second: any = null
    const w = outside(on, {
      standards: {
        state: 'undecided',
        heal: { ...SET_UP, during: async () => { second = await after($, 'ls', { cwd: NEW, tool_use_id: 'toolu_2' }) } },
      },
    })
    await call($, 'git init')
    await $.tool.call({ tool: 'Bash', command: 'ls', description: 'x', tool_use_id: 'toolu_2' })
    gitInit(w, NEW)
    const first = await after($, 'git init', { cwd: NEW })
    expect(healedRoots(w)).toEqual([[NEW]])
    expect(reports(first, 'issue forms')).toHaveLength(1)
    expect(reports(second, 'issue forms')).toHaveLength(0)
  })

  test('case 23: a repo set up with no remote is healed once more by the call that leaves it with an origin, and by none before or after', async ($, on) => {
    const w = outside(on)
    const inNew = async (command: string, then = () => {}) => {
      await call($, command)
      then()
      return after($, command, { cwd: NEW })
    }
    await inNew('git init', () => gitInit(w, NEW))
    await inNew('ls')
    expect(healedRoots(w)).toEqual([[NEW]])
    w.standards.heal = { exitCode: 0, stdout: '', stderr: '  ✓ labels: created 14\n' }
    const r = await inNew('gh repo create', () => { w.origins[NEW] = 'https://github.com/alice/new.git' })
    expect(healedRoots(w)).toEqual([[NEW], [NEW]])
    expect(reports(r, 'labels: created 14')).toHaveLength(1)
    await inNew('ls')
    await inNew('ls')
    expect(healedRoots(w)).toEqual([[NEW], [NEW]])
  })

  for (const [name, over] of [
    ['case 17: the switch off', { files: {} }],
    ['case 25: WORKKIT_HOOKS_OFF=1', { env: { TMPDIR: TMP, WORKKIT_HOOKS_OFF: '1' } }],
  ] as const) {
    test(`${name}: a git init in the session's folder starts no engine and writes nothing there`, async ($, on) => {
      const w = outside(on, over)
      await call($, 'git init')
      gitInit(w, NEW)
      await after($, 'git init', { cwd: NEW })
      expect(w.runs('standards.js')).toEqual([])
      expect(w.fsOps.filter((o: any) => o.op === 'write' && o.path.startsWith(`${NEW}/`))).toEqual([])
    })
  }
})

describe('classic.PostToolUse Bash: a plain folder the chat started in (the Contract cases)', () => {
  // A chat started in NEW, a folder in no repo; the world's `--start` stands for the engine.
  const ELSEWHERE = `${WORLD}/elsewhere`
  const HELD = `${NEW}/notes.txt`
  const chatInNew = async ($: any, on: any, files: any = SWITCH_ON) => {
    const w = world(on, {
      repos: { [REPO]: OPTED_IN }, cwd: NEW, root: NEW, dirs: [NEW, ELSEWHERE], files: { ...files, [HELD]: 'x\n' }, standards: { state: 'nogit' },
    })
    await firstPrompt($, { cwd: NEW })
    return w
  }

  for (const [event, ended] of [['PostToolUse', after], ['PostToolUseFailure', failedAfter]] as const) {
    test(`case 38: a call that leaves a new file in the folder, ${event}: the engine starts it once, the one line says both, and the report is on the call`, async ($, on) => {
      const w = await chatInNew($, on)
      await call($, 'npm create site')
      w.files.set(`${NEW}/index.html`, '<!doctype html>\n')
      const r = await ended($, 'npm create site', { cwd: NEW })
      expect(starts(w)).toEqual([NEW])
      expect(reports(r, 'issue forms')).toHaveLength(1)
      expect(w.logs.filter((l: string) => l.startsWith('workflow:standards:'))).toEqual([madeLine(NEW)])
      await call($, 'touch more.js')
      w.files.set(`${NEW}/more.js`, 'x\n')
      await after($, 'touch more.js', { cwd: NEW })
      expect(starts(w)).toEqual([NEW])
      expect(heals(w)).toHaveLength(0)
    })
  }

  for (const [name, did, cwd, files] of [
    ['case 40: a call that only reads', () => {}, NEW, SWITCH_ON],
    ['case 40: a call that changes a file that was there', (w: any) => w.files.set(HELD, 'y\n'), NEW, SWITCH_ON],
    ['case 40: a call that steps into another plain folder and writes there', (w: any) => w.files.set(`${ELSEWHERE}/index.html`, 'x\n'), ELSEWHERE, SWITCH_ON],
    ['case 41: a call that leaves a new file, the switch off', (w: any) => w.files.set(`${NEW}/index.html`, 'x\n'), NEW, {}],
  ] as const) {
    test(`${name}: no program of the engine starts`, async ($, on) => {
      const w = await chatInNew($, on, files)
      const before = w.runs('standards.js').length
      await call($, 'do it')
      did(w)
      await after($, 'do it', { cwd })
      expect(w.runs('standards.js')).toHaveLength(before)
    })
  }
})

// A park call in a repo with app.js edited and the change tracker's prompt in the kit, so docs:change-tracker nags.
const NAG = 'The working tree has uncommitted code/config changes. (fixture prompt.md)'
const REASON = 'Change tracker: uncommitted code changes detected.'
const PARK = ghEntry({ numbers: [12], add: ['status:qa'] })
const nagging = (on: any, opts: any = {}) => world(on, {
  status: { [REPO]: ' M app.js\n' },
  ignored: [`${REPO}/.workkit/`],
  kit: { 'hooks/mods/change-tracker/prompt.md': NAG },
  ...opts,
  files: { [`${REPO}/app.js`]: 'two\n', ...(opts.files || {}) },
})

describe('classic.PostToolUse Bash: the chain\'s order and its owner line', () => {
  test('docs:change-tracker runs after workflow:batch, and logs run under the event', async ($, on) => {
    const w = nagging(on)
    await ran($, w, SCRIPTED, PARK)
    const fired = hooksLog(w).filter((l: any) => l.event === 'PostToolUse')
    const order = fired.map((l: any) => l.hook)
    expect(order.indexOf('workflow:batch')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('docs:change-tracker')).toBeGreaterThan(order.indexOf('workflow:batch'))
    expect(fired.filter((l: any) => l.hook === 'docs:change-tracker').map((l: any) => l.verdict)).toEqual(['run'])
  })

  test('two notices on one call, the change tracker giving say: the owner line is script-write\'s context then the say, and Claude\'s context holds both contexts whole', async ($, on) => {
    const doc = '# Changelog\n\n## [Unreleased]\n\n### Added\n\n- [#4](https://github.com/o/r/issues/4) - A good entry.\n'
    const w = nagging(on, { lint: { exitCode: 1, stdout: '', stderr: 'issue-link: no issue link\n' }, files: { [`${REPO}/CHANGELOG.md`]: doc } })
    await call($, SCRIPTED)
    // The call rewrote the CHANGELOG with a bad entry, dated after it began.
    w.files.set(`${REPO}/CHANGELOG.md`, `${doc}\n- An entry with no issue link.\n`)
    w.mtimes.set(`${REPO}/CHANGELOG.md`, Date.now() + 1000)
    w.status[REPO] = ' M app.js\n M CHANGELOG.md\n'
    journaled(w, PARK)
    const r = await after($, SCRIPTED)
    const said = contextOf(r)
    expect(said).toContain(REASON)
    expect(said).toContain(NAG)
    expect(said).toContain('docs:changelog-guard')
    const owner = w.logs.filter((l: string) => l.includes(REASON))
    expect(owner).toHaveLength(1)
    expect(owner[0].endsWith(`\n${REASON}`)).toBe(true)
    const other = owner[0].slice(0, -(REASON.length + 1))
    expect(other).toContain('docs:changelog-guard')
    expect(said).toContain(other)
    expect(owner[0]).not.toContain(NAG)
  })
})
