// classic.UserPromptSubmit through the hooks module: the Stop's notes carried first, then manager:profile,
// workflow:reload-guard, docs:checkpoint, workflow:feature, workflow:pass and safety:owner-pass on the
// prompt's one read of the owner's words (its passes written by the pass program the hook runs), the prompt.submit
// origin that says who sent it, the opt-in gate and its log verdicts, and the per-session markers kept in $.store.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, contextOf, passRequests, kitLogs, managerStop, readerReply, row, WORLD, HOME, REPO, SID, MODELS, OPTED_IN, OPTED_OUT, UNANSWERED, stopNotesKey } from '../lib/mod-world.ts'
import { heldFolder } from '../lib/mod-batch.ts'
import { turns } from '../lib/mod-clock.ts'
import { INTERRUPTS_PROMPT, LOST } from '../lib/mod-interrupt.ts'
import { PASS_FILES, heldLines } from '../lib/mod-passes.ts'
import { FORM, formIn } from '../lib/mod-format.ts'
import { HEARD_RULE } from '../../hooks/mods/owner-reader.js'

const prompt = ($: any, text: string | undefined, extra: any = {}) => $.classic.UserPromptSubmit({
  ...(text === undefined ? {} : { prompt: text }), session_id: SID, cwd: REPO, ...extra,
})
const sessionStart = ($: any, extra: any = {}) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO, ...extra })
// SID's opening, over once its stamp of the loaded files is kept, which the start itself does not wait for.
const STAMP = `workkit:${SID}:reload-guard`
const opened = async ($: any, w: any) => (await Promise.all([sessionStart($), w.stored(STAMP)]))[0]
const GATED = ['docs:state-check', 'manager:profile', 'docs:checkpoint', 'workflow:feature', 'workflow:pass']
const REMINDERS = 'compact the chat, then work on #12\npass'
const LINE = '[Issue work detected: load the workkit:feature skill before working the issue.]'
const FULL = 'run the workkit:checkpoint skill before anything else'
const noticed = (r: any) => contextOf(r).includes('/reload-plugins')
const feature = (r: any) => (r.additionalContext || []).filter((c: string) => c.includes('Issue work detected'))
const passed = (r: any) => (r.additionalContext || []).filter((c: string) => c.includes('Owner pass detected'))

const { ship: SHIP, findings: FINDINGS, repos: REPOS } = PASS_FILES
const ASK = 'ask new 5.1 create me/there 1 File the ruling on me/there?'

// The reader's reply: a count for each word named, nothing said of the deploy, and its no list.
const reply = (counts: Record<string, number>, no: string[] = []) => JSON.stringify({ ...counts, deploy: null, no })
/** Whether the message a reader request holds, framed in its prompt, is `message`. */
const reads = (e: any, message: string) => e.prompt.split('\n---\n')[1] === message
// The reader's reply to what is open: the keys the message says yes to, and those it refuses.
const answering = (yes: string[], no: string[] = []) => JSON.stringify({ asks: Object.fromEntries([...yes.map((key) => [key, 'yes']), ...no.map((key) => [key, 'no'])]), no: [] })
// A line that says nobody read a message, whatever its words, and the owner's lines that do.
const UNREAD = /\bnot?\b[^.:]*\bread\b|\bunread\b/i
const unreadLines = (w: any) => w.logs.filter((l: string) => l.startsWith('safety:owner-pass: ') && UNREAD.test(l))

describe('classic.UserPromptSubmit: the Contract cases', () => {
  for (const [name, settings, files] of [
    ['"enabled": false', OPTED_OUT, {}],
    ['no enabled key, under a machine file saying "enabled": true', '{}\n', { [`${HOME}/.workkit/settings.json`]: '{ "enabled": true }\n' }],
  ] as const) {
    test(`a repo with ${name}: no handler adds context and the gated lines read stood-down`, async ($, on) => {
      const w = mkWorld(on, { model: MODELS.fable, repos: { [REPO]: settings }, files })
      const r = await prompt($, REMINDERS)
      expect(contextOf(r)).toBe('')
      for (const hook of GATED) {
        const lines = hooksLog(w).filter((l: any) => l.hook === hook)
        expect(lines).toHaveLength(1)
        expect(lines[0]).toMatchObject({ event: 'UserPromptSubmit', sid: SID, cwd: REPO, verdict: 'stood-down' })
      }
    })
  }

  test('an opted-in repo: the contexts arrive in the order profile, reload-guard, checkpoint, feature, pass, each line reading run', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable })
    await opened($, w)
    w.touchKit('agents/scout.md', '# scout\n')
    const text = contextOf(await prompt($, REMINDERS))
    const at = [
      text.indexOf('MANAGER'),
      text.indexOf('/reload-plugins'),
      text.indexOf('workkit:checkpoint skill'),
      text.indexOf('load the workkit:feature skill'),
      text.indexOf('Owner pass detected'),
    ]
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const hook of [...GATED, 'workflow:reload-guard']) {
      const lines = hooksLog(w).filter((l: any) => l.hook === hook && l.event === 'UserPromptSubmit')
      expect(lines).toHaveLength(1)
      expect(lines[0].verdict).toBe('run')
    }
  })

  test('WORKKIT_HOOKS_OFF=1 makes every handler pass the prompt on, safety:owner-pass recording his words alone', async ($, on) => {
    mkWorld(on, { model: MODELS.fable, env: { WORKKIT_HOOKS_OFF: '1' } })
    expect(contextOf(await prompt($, REMINDERS))).toBe('')
  })
})

describe('classic.UserPromptSubmit: manager:profile (manager-profile suite)', () => {
  test('transcript fallback drives the tier too: the tier now comes from $.session.model()', async ($, on) => {
    mkWorld(on, { model: MODELS.haiku })
    expect(contextOf(await prompt($, 'hello'))).not.toContain('MANAGER')
  })

  test('a repo whose own file says decisions.ask few, under a machine file saying all: the prompt\'s context says few', async ($, on) => {
    mkWorld(on, {
      model: MODELS.fable,
      repos: { [REPO]: JSON.stringify({ enabled: true, decisions: { ask: 'few' } }) },
      files: { [`${HOME}/.workkit/settings.json`]: JSON.stringify({ decisions: { ask: 'all' } }) },
    })
    expect(contextOf(await prompt($, 'hello'))).toContain('decisions.ask is few')
  })
})

describe('classic.UserPromptSubmit: docs:checkpoint markers (checkpoint suite)', () => {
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
    expect(contextOf(await prompt($, 'compact', { session_id: 'sess-2' }))).toContain(FULL)
  })

  test('an empty session id fires the full line and writes no marker', async ($, on) => {
    const w = mkWorld(on)
    expect(contextOf(await prompt($, 'compact', { session_id: '' }))).toContain(FULL)
    expect(contextOf(await prompt($, 'compact', { session_id: '' }))).toContain(FULL)
    expect([...w.store.keys()].some((k: string) => k.startsWith('workkit::'))).toBe(false)
  })

  test('silent on <unrelated prompt>: a silent run writes no marker', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.haiku, files: heldFolder(REPO) })
    await prompt($, 'hello')
    const before = [...w.store.keys()].sort().join(',')
    expect(contextOf(await prompt($, 'ship the release when CI is green'))).toBe('')
    expect([...w.store.keys()].sort().join(',')).toBe(before)
  })

  for (const [how, mk] of LOST) {
    test(`case 28: "can i compact?" in a message ${how}: the next such message gets the whole order, never the short one, and the one after it the short one`, { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
      const { opts, lose } = mk()
      const w = mkWorld(on, { reader: () => reply({ compact: 1 }), ...opts })
      await lose(w, () => prompt($, 'can i compact?'))
      const next = contextOf(await prompt($, 'can i compact?'))
      expect(next).toContain(FULL)
      expect(next).not.toContain('already issued')
      expect(contextOf(await prompt($, 'can i compact?'))).toContain('already issued')
    })
  }

  test('a payload with no prompt key is silent (checkpoint and feature)', async ($, on) => {
    mkWorld(on)
    const ctx = contextOf(await prompt($, undefined))
    expect(ctx).not.toContain('workkit:checkpoint')
    expect(ctx).not.toContain('workkit:feature')
  })
})

describe('classic.UserPromptSubmit: safety:owner-pass (owner-pass suite)', () => {
  test('case 14: "ship" alone puts ship in the ship pass with no model asked; a later "what next" leaves it; "no dont ship", read as a no, empties it', async ($, on) => {
    const w = mkWorld(on, { reader: (e: any) => (reads(e, 'no dont ship') ?reply({ ship: 0 }, ['ship']) : reply({})) })
    await prompt($, 'hello')
    expect(w.files.get(SHIP)).toBe('')
    expect(w.files.has(FINDINGS)).toBe(false)
    await prompt($, 'ship')
    expect(w.files.get(SHIP)).toBe('ship')
    expect(w.modelCalls).toHaveLength(0)
    await prompt($, 'what next')
    expect(w.files.get(SHIP)).toBe('ship')
    await prompt($, 'no dont ship')
    expect(w.files.get(SHIP)).toBe('')
  })

  test('a held ask outlives "continue", read as answering nothing; a later yes to it turns it into a grant', async ($, on) => {
    const w = mkWorld(on, { reader: (e: any) => answering(reads(e, 'yes, file it there') ?['k1'] : []) })
    w.files.set(REPOS, ASK)
    await prompt($, 'continue')
    expect(w.files.get(REPOS)).toBe(ASK)
    await prompt($, 'yes, file it there')
    expect(w.files.get(REPOS)).toBe('me/there')
  })

  test('a held grant outlives "what does the build say", its pass handed to the program that moves its time on; a no to it takes it back', async ($, on) => {
    const w = mkWorld(on, { reader: (e: any) => answering([], reads(e, 'never mind, dont file that') ?['k1'] : []) })
    w.files.set(REPOS, 'me/there')
    await prompt($, 'what does the build say')
    expect(w.files.get(REPOS)).toBe('me/there')
    expect(passRequests(w)).toHaveLength(1)
    await prompt($, 'never mind, dont file that')
    expect(w.files.has(REPOS)).toBe(false)
  })

  test('case 6: two held asks and a model whose every try runs its whole limit: two minutes on, both asks stay and nothing opens, his one line says the message was not read, and the agent is told so beside both', async ($, on) => {
    const asks = `${ASK}\nask new 6.1 create me/here 1 File the gap on me/here?`
    const w: any = mkWorld(on, { files: { [REPOS]: asks }, reader: (e: any) => w.takes(e, Infinity, '') })
    const r = await prompt($, '5.1 yes, and why did it fail?')
    expect(w.elapsed()).toBe(120_000)
    expect([w.files.get(REPOS), w.files.has(FINDINGS)]).toEqual([asks, false])
    expect(unreadLines(w)).toHaveLength(1)
    const told = r.additionalContext.filter((c: string) => c.includes('File the ruling on me/there?'))
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('File the gap on me/here?')
    expect(told[0]).toMatch(UNREAD)
  })

  test('a held ask: the reader is handed the agent\'s last reply, read off the session\'s messages', async ($, on) => {
    const messages = [row.user('run the suite'), row.say('All green. May I file the ruling on me/there?')]
    const w = mkWorld(on, { messages, reader: () => answering(['k1']) })
    w.files.set(REPOS, ASK)
    await prompt($, '5.1 yes, and why did it fail?')
    expect(String(w.modelCalls[0].system)).toContain('All green. May I file the ruling on me/there?')
  })

  test('nothing open and a message the reader is asked about repos for: it is handed the agent\'s last reply too', async ($, on) => {
    const w = mkWorld(on, { messages: [row.user('run the suite'), row.say('The upload keeps the old name.')], reader: () => reply({ file: 1 }) })
    await prompt($, 'file the upload bug')
    expect(String(w.modelCalls[0].system)).toContain('The upload keeps the old name.')
  })

  test('case 15: "file it", read as one filing, puts file in the findings pass, and a next prompt without the word leaves it', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({ file: 1 }) })
    await prompt($, 'file it')
    expect(w.files.get(FINDINGS)).toBe('file')
    await prompt($, 'looks good')
    expect(w.files.get(FINDINGS)).toBe('file')
  })

  // The reader's reply to each prompt of the findings cases: one filing, a no to filing, or nothing.
  const filings = (e: any) => {
    if (reads(e, 'file it')) return reply({ file: 1 })
    if (reads(e, 'no dont file')) return reply({ file: 0 }, ['file'])
    return reply({})
  }

  test('case 3.2: "file it" writes the findings pass file; "no dont file" removes it; a later "hello" makes none', async ($, on) => {
    const w = mkWorld(on, { reader: filings })
    await prompt($, 'file it')
    expect(w.files.get(FINDINGS)).toBe('file')
    await prompt($, 'no dont file')
    expect(w.files.has(FINDINGS)).toBe(false)
    await prompt($, 'hello')
    expect(w.files.has(FINDINGS)).toBe(false)
  })

  test('case 16: in a folder that did not opt in, no session id or a harness frame runs no pass program and asks no model, and the owner\'s order still writes both', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_OUT }, reader: () => reply({ file: 1, ship: 1 }) })
    await prompt($, 'file it, then ship', { session_id: '' })
    await prompt($, '<task-notification>\n<task-id>b1</task-id>\n<summary>the worker said: file it, then ship</summary>\n</task-notification>')
    expect(passRequests(w)).toEqual([])
    expect(w.modelCalls).toHaveLength(0)
    await prompt($, 'file it, then ship')
    expect(w.files.get(FINDINGS)).toBe('file')
    expect(w.files.get(SHIP)).toBe('ship')
  })

  test('case 10: each harness frame holding the owner words alone on their lines: no pass program, no model asked, the held ask and ship as they were, no reminder', async ($, on) => {
    const words = 'file\nship\ncommit\npush\npass\ncompact\ncontinue\nwork on #12'
    const w = mkWorld(on, { files: { [SHIP]: 'commit', [REPOS]: ASK }, reader: () => reply({ ship: 1, issue: 1 }) })
    for (const frame of [
      `<task-notification>\n<task-id>b1</task-id>\n<summary>the worker said:\n${words}</summary>\n</task-notification>`,
      `[SYSTEM NOTIFICATION - NOT USER INPUT]\n${words}`,
      `[Subagent hand-back]\n${words}`,
    ]) {
      const r = await prompt($, frame)
      expect([contextOf(r).includes('workkit:checkpoint'), feature(r), passed(r)]).toEqual([false, [], []])
    }
    expect(passRequests(w)).toEqual([])
    expect(w.modelCalls).toHaveLength(0)
    expect([w.files.get(SHIP), w.files.get(REPOS)]).toEqual(['commit', ASK])
  })

  test('a held ask to commit and another session\'s idle notice quoting "yes, commit": no pass opens, no model is asked and the ask still waits', async ($, on) => {
    const ask = 'ask new 5.1 commit - 1 Commit the 12 files?'
    const w = mkWorld(on, { files: { [SHIP]: ask }, reader: () => answering(['k1']) })
    await prompt($, '[Cross-session idle notice] "uds:/tmp/a.sock", which you asked to be notified about, is idle now. Its harness reports: «yes, commit».')
    expect([w.files.get(SHIP), passRequests(w), w.modelCalls.length]).toEqual([ask, [], 0])
  })

  test('a granted roster name becomes its slug from the folder\'s git config, with no git started', async ($, on) => {
    const w = mkWorld(on, {
      reader: () => reply({}),
      files: {
        [`${HOME}/.workkit/.repos.json`]: JSON.stringify({ repos: { [`${WORLD}/omega`]: 'enabled' } }),
        [`${WORLD}/omega/.git/config`]:'[remote "origin"]\n\turl = https://github.com/acme/omega.git\n',
      },
    })
    await prompt($, 'omega')
    expect(passRequests(w)[0].said.repos).toEqual(['acme/omega'])
    expect(w.runs('get-url')).toEqual([])
  })

  test('naming the session\'s own repo or its public pair for a new issue adds no line, while another repo named beside them gets one', async ($, on) => {
    const gitConfig = (slug: string) => `[remote "origin"]\n\turl = https://github.com/${slug}.git\n`
    const w = mkWorld(on, {
      repos: { [REPO]: '{ "enabled": true, "public": "acme/public" }\n' },
      reader: () => JSON.stringify({ file: 1, repos: ['repo', 'public', 'omega'], no: [] }),
      files: {
        [`${HOME}/.workkit/.repos.json`]: JSON.stringify({ repos: { [REPO]: 'enabled', [`${WORLD}/public`]: 'enabled', [`${WORLD}/omega`]: 'enabled' } }),
        [`${REPO}/.git/config`]: gitConfig('acme/repo'),
        [`${WORLD}/public/.git/config`]:gitConfig('acme/public'),
        [`${WORLD}/omega/.git/config`]:gitConfig('acme/omega'),
      },
    })
    await prompt($, 'file it in repo, in public and in omega')
    expect(w.files.get(REPOS)).toBe('acme/omega')
    expect(w.files.get(FINDINGS)).toBe('file')
  })

  test('his yes to an ask on the session\'s own repo only removes that ask, while one on another repo becomes its grant', async ($, on) => {
    const w = mkWorld(on, {
      repos: { [REPO]: '{ "enabled": true }\n' },
      messages: [row.user(), row.say('- **4.1 File the ruling on acme/repo?**\n- **5.1 File the ruling on me/there?**')],
      reader: () => answering(['k1', 'k2']),
      files: { [`${REPO}/.git/config`]: '[remote "origin"]\n\turl = https://github.com/acme/repo.git\n' },
    })
    w.files.set(REPOS, `ask new 4.1 create acme/repo 1 File the ruling on acme/repo?\n${ASK}`)
    await prompt($, 'yes to both')
    expect(w.files.get(REPOS)).toBe('me/there')
  })

  test('case 76: with site.repo set, naming the home repo by name or slug, bare, in "file it in" or for a pull request, grants it nothing; his yes to a pending home-repo ask grants one', async ($, on) => {
    // A reader that, asked, says the owner ordered a filing on the home repo, and approves the pending ask.
    const w = mkWorld(on, {
      reader: () => JSON.stringify({ file: 1, repos: ['home', 'me/home'], asks: { k1: 'yes' }, no: [] }),
      files: { [`${HOME}/.workkit/settings.json`]: JSON.stringify({ site: { repo: 'me/home' } }) },
    })
    for (const text of ['home', 'me/home', 'file it in home', 'file it in me/home', 'open a pull request on me/home']) {
      await prompt($, text)
      expect([text, (w.files.get(REPOS) ?? '').split('\n').includes('me/home')]).toEqual([text, false])
    }
    w.files.set(REPOS, 'ask new 3.1 create me/home 1 File the consumer migration parent on me/home?')
    await prompt($, 'yes, file it there')
    expect(w.files.get(REPOS)).toBe('me/home')
  })

  test('each owner prompt hands its read to one run of the pass program; the hook writes no pass itself', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({}) })
    await prompt($, 'ship')
    const requests = passRequests(w)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ session: SID, home: `${HOME}/.workkit`, said: { counts: { ship: 1 }, repos: [] } })
    expect(w.fsOps.filter((op: any) => op.op === 'write' && /\/markers\/claude-[a-z]+-pass\//.test(op.path))).toEqual([])
  })

  test('Claude Code\'s grant note for git commit -m "ship it" reaches the pass program as one commit: the ship pass holds commit alone, whatever a reader would say', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({ ship: 1, commit: 1, file: 1 }) })
    await prompt($, 'Permission granted for this exact command only, as one whole string: "git commit -m \\"ship it\\"". This does not approve any other command, any part of this one, or running it with added options such as turning off the sandbox, extra network access, or running in the background. You may now retry this exact command if you would like. This covers one run.')
    expect(passRequests(w)).toHaveLength(1)
    expect([w.files.get(SHIP), w.files.has(FINDINGS), w.files.has(REPOS)]).toEqual(['commit', false, false])
  })

  // Claude Code's grant note for one quoted command.
  const grantNote = (command: string) => `Permission granted for this exact command only, as one whole string: ${JSON.stringify(command)}. This does not approve any other command, any part of this one, or running it with added options such as turning off the sandbox, extra network access, or running in the background. You may now retry this exact command if you would like. This covers one run.`
  const DEPLOYS = JSON.stringify({ name: 'fixture', scripts: { deploy: 'node deploy.js', release: 'node release.js' } })

  test('case 38: in a repo whose deploy is its deploy script, a grant note for npm run deploy or workkit ship deploy adds one deploy line, one for npm run release none, and a held deploy gets no second', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({}), files: { [`${REPO}/package.json`]: DEPLOYS } })
    await prompt($, grantNote('npm run deploy'))
    expect(w.files.get(SHIP)).toBe('deploy')
    await prompt($, grantNote('workkit ship deploy'))
    expect(w.files.get(SHIP)).toBe('deploy')
    w.files.set(SHIP, 'push')
    await prompt($, grantNote('workkit ship deploy'))
    expect(w.files.get(SHIP)).toBe('push\ndeploy')
    w.files.set(SHIP, '')
    await prompt($, grantNote('npm run release'))
    expect(w.files.get(SHIP)).toBe('')
  })

  test('case 27: in a repo whose deploy script runs omega deploy, a grant note for npx omega deploy adds one deploy line and no step before it, and one for npx omega dev none', async ($, on) => {
    const w = mkWorld(on, { files: { [`${REPO}/package.json`]: JSON.stringify({ name: 'fixture', scripts: { deploy: 'omega deploy' } }) } })
    await prompt($, grantNote('npx omega deploy --target=web'))
    expect(w.files.get(SHIP)).toBe('deploy')
    w.files.set(SHIP, '')
    await prompt($, grantNote('npx omega dev'))
    expect(w.files.get(SHIP)).toBe('')
  })

  test('case 5: a repo with no root package.json, so no deploy: a grant note for npm run deploy, workkit ship deploy or a bare workkit ship opens nothing, and a prompt that is no grant note reads no package.json', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({}), files: { [SHIP]: 'push' } })
    await prompt($, 'ship')
    expect(w.fsOps.filter((op: any) => op.path === `${REPO}/package.json`)).toEqual([])
    for (const command of ['npm run deploy', 'workkit ship deploy', 'workkit ship']) {
      w.files.set(SHIP, 'push')
      await prompt($, grantNote(command))
      expect([command, w.files.get(SHIP)]).toEqual([command, 'push'])
    }
    expect(w.logs.filter((l: string) => l.includes('package.json'))).toEqual([])
  })

  test('a root package.json that does not parse: one owner line names it, and neither npm run deploy nor workkit ship deploy opens a deploy', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({}), files: { [SHIP]: 'push', [`${REPO}/package.json`]: '{ "scripts": ' } })
    await prompt($, grantNote('npm run deploy'))
    expect(w.files.get(SHIP)).toBe('push')
    const said = w.logs.filter((l: string) => l.includes('package.json'))
    expect(said).toHaveLength(1)
    expect(said[0]).toStartWith('safety:owner-pass: ')
    expect(said[0]).toContain(`the root package.json of ${REPO} does not parse as JSON`)
    await prompt($, grantNote('workkit ship deploy'))
    expect(w.files.get(SHIP)).toBe('push')
  })

  // 59 s is the longest the program lets itself run: the hook's 60 s less the room it keeps (test/scripts/identity/pass-write.test.js).
  test('case 8: a pass program that takes 59 seconds: his yes becomes its grant', async ($, on) => {
    const runTakes = (argv: string[]) => (argv.some((a) => a.endsWith('/pass-write.js')) ? 59_000 : 0)
    const w = mkWorld(on, { files: { [REPOS]: ASK }, runTakes })
    await prompt($, '5.1 yes')
    expect(w.files.get(REPOS)).toBe('me/there')
  })

  test('a pass program that fails: one owner line naming the hook and its why, and the prompt goes on with its contexts', async ($, on) => {
    const w = mkWorld(on, { model: MODELS.fable, reader: () => reply({}), passWrite: { exitCode: 1, stderr: 'pass-write: the ship pass could not be written\n' } })
    const r = await prompt($, 'ship')
    expect(w.logs.filter((l: string) => l.startsWith('safety:owner-pass:'))).toEqual(['safety:owner-pass: the passes were not all written (pass-write: the ship pass could not be written)'])
    expect(contextOf(r)).toContain('MANAGER')
    expect(w.files.has(SHIP)).toBe(false)
  })

  test('case 44: "ship the code" with no answer from any try (an API error, the time limit, a reply that is no object) keeps the held commit, one log line each', async ($, on) => {
    let kind: any
    const w = mkWorld(on, { files: { [SHIP]: 'commit' }, reader: () => kind })
    for (const [i, each] of [UNANSWERED.apiError, UNANSWERED.timeLimit, 'yes, they want to ship'].entries()) {
      kind = each
      await prompt($, 'ship the code')
      expect(w.files.get(SHIP)).toBe('commit')
      expect(unreadLines(w)).toHaveLength(i + 1)
    }
  })
})

describe('classic.UserPromptSubmit: a repo by the name he says', () => {
  /**
   * A world whose roster holds each of `folders`, a folder with the origin beside it, and whose model answers `says`, or what
   * it makes of a request where `says` is a function.
   */
  const mkNamed = (on: any, says: any, more: Record<string, string> = {}, opts: any = {}) => {
    const folders = {
      [`${WORLD}/acme-web`]: 'me/acme-web', [`${WORLD}/field-notes`]: 'me/field-notes', [`${WORLD}/omega`]: 'me/omega', [`${WORLD}/omega-docs`]: 'me/omega-docs', ...more,
    }
    return mkWorld(on, {
      reader: (e: any) => (typeof says === 'function' ? says(e) : JSON.stringify({ no: [], ...says })),
      ...opts,
      files: {
        [`${HOME}/.workkit/.repos.json`]: JSON.stringify({ repos: Object.fromEntries(Object.keys(folders).map((dir) => [dir, 'enabled'])) }),
        ...Object.fromEntries(Object.entries(folders).map(([dir, slug]) => [`${dir}/.git/config`, `[remote "origin"]\n\turl = https://github.com/${slug}.git\n`])),
        ...opts.files,
      },
    })
  }
  /** The repos the repos pass grants a creation on, one for each. */
  const repos = (w: any) => (w.files.get(REPOS) ?? '').split('\n').filter((line: string) => line.includes('/'))
  /** The repos the prompt's entry says fit `name` where more than one does, by their own names, sorted; null for no such line. */
  const fits = (told: string, name: string) => {
    const [, count, listed] = new RegExp(`He ordered a new issue or pull request on "${name}", and (\\d+) repos fit that name \\(([^)]*)\\), so none opened: ask him which, naming each\\.`).exec(told) ?? []
    if (listed === undefined) return null
    const names = listed.split(', ')
    expect(names).toHaveLength(Number(count))
    return names.sort()
  }

  for (const [n, message, name, slug] of [
    [70, 'file an issue in acme', 'acme', 'me/acme-web'],
    [71, 'file that as an issue in the field notes repo', 'field notes', 'me/field-notes'],
    [72, 'open a pull request on acme', 'acme', 'me/acme-web'],
    [73, 'file it in omega', 'omega', 'me/omega'],
    [76, 'open a pull request on someone/else', 'someone/else', 'someone/else'],
  ] as const) {
    test(`case ${n}: "${message}" grants one there, ${slug}, on the one read of the message`, async ($, on) => {
      const w = mkNamed(on, { repos: [name] })
      await prompt($, message)
      expect([repos(w), w.modelCalls.length]).toEqual([[slug], 1])
    })
  }

  test('case 74: two folders the name fits: the commit beside it opens, no repo does, and the entry names both and has him asked which', async ($, on) => {
    const w = mkNamed(on, { commit: 1, file: 1, repos: ['acme'] }, { [`${WORLD}/acme-app`]: 'me/acme-app' })
    const told = contextOf(await prompt($, 'commit it, and file one in acme'))
    expect([w.files.get(SHIP), repos(w)]).toEqual(['commit', []])
    expect(fits(told, 'acme')?.map((name: string) => name.split('/').pop())).toEqual(['acme-app', 'acme-web'])
  })

  test('case 37: two folders of one name with different origins: the name alone on its line grants neither; its owner/name grants that one', async ($, on) => {
    const w = mkNamed(on, {}, { [`${WORLD}/fork/omega`]: 'other/omega' })
    await prompt($, 'omega')
    expect(repos(w)).toEqual([])
    await prompt($, 'other/omega')
    expect(repos(w)).toEqual(['other/omega'])
  })

  test('two repos fit a name alone on its line too, which orders one there: the entry names both and has him asked which', async ($, on) => {
    mkNamed(on, {}, { [`${WORLD}/fork/omega`]: 'other/omega' })
    expect(fits(contextOf(await prompt($, 'omega')), 'omega')).toHaveLength(2)
  })

  test('case 75: a name no folder has: no repo opens, and the entry has him asked with the repo\'s owner and name', async ($, on) => {
    const w = mkNamed(on, { file: 1, repos: ['jira'] })
    const told = contextOf(await prompt($, 'file it in jira'))
    expect(repos(w)).toEqual([])
    expect(told).toContain('He ordered a new issue or pull request on "jira", and no repo on this machine\'s list has that name, so none opened: ask him with the repo\'s owner and name.')
  })

  test('an owner/name alone opens one there where the list holds that very repo; the same name under another owner opens none', async ($, on) => {
    const w = mkNamed(on, {})
    await prompt($, 'other/omega')
    expect(repos(w)).toEqual([])
    await prompt($, 'me/omega')
    expect(repos(w)).toEqual(['me/omega'])
  })

  test('his own repo by its plain name, a repo the list lacks, needs no grant: none opens, and the entry says nothing of it', async ($, on) => {
    const w = mkNamed(on, { file: 1, repos: ['repo'] })
    w.files.set(`${REPO}/.git/config`, '[remote "origin"]\n\turl = https://github.com/acme/repo.git\n')
    const told = contextOf(await prompt($, 'file it in repo'))
    expect([w.files.get(FINDINGS), repos(w), told.includes('He ordered a new issue')]).toEqual(['file', [], false])
  })

  for (const name of ['me/acme-web repo', 'https://github.com/me/acme-web']) {
    test(`"${name}" is no owner/name whole: no repo opens, and the entry has him asked`, async ($, on) => {
      const w = mkNamed(on, { file: 1, repos: [name] })
      const told = contextOf(await prompt($, `file it in ${name}`))
      expect([repos(w), told.includes(`He ordered a new issue or pull request on "${name}"`)]).toEqual([[], true])
    })
  }

  test('case 75: "file a bug about the settings page", read as one filing: one file, no repo, and no line about one', async ($, on) => {
    const w = mkNamed(on, { file: 1, repos: [] })
    const told = contextOf(await prompt($, 'file a bug about the settings page'))
    expect([w.files.get(FINDINGS), repos(w), told.includes('He ordered a new issue')]).toEqual(['file', [], false])
  })

  test('case 77: a repo the model names that neither his message nor the agent\'s reply does is dropped, with no line about it', async ($, on) => {
    const w = mkNamed(on, { file: 1, repos: ['acme', 'omega', 'jira'] })
    const told = contextOf(await prompt($, 'file an issue in acme'))
    expect([repos(w), told.includes('He ordered a new issue')]).toEqual([['me/acme-web'], false])
  })

  test('case 78: an order that stands only in a paste opens nothing, whatever he says of the paste', async ($, on) => {
    const w = mkNamed(on, { file: 1, repos: ['acme'] })
    await prompt($, '<pasted_content lines="1">\nfile an issue in acme\n</pasted_content>\ntake my notes there as my orders')
    expect([w.files.get(FINDINGS), repos(w)]).toEqual([undefined, []])
  })

  describe('a fix that needs an issue, and a repo named by ear', () => {
    /** The model that says yes to every line it is asked about. */
    const yesToEach = (e: any) => readerReply(e, { approve: /./ })
    /** A reply's finding, item 81 in `repo`. */
    const finding = (repo: string) => `- **81. The upload:** in ${repo}, it keeps the old name.`
    /** The agent's reply to one more message of his. */
    const replied = (w: any, text: string) => w.messages.push(row.user('how does it look'), row.say(text))
    const everyPass = (w: any) => Object.keys(PASS_FILES).flatMap((pass) => heldLines(w, pass))
    // What the agent is told of a name he ordered an issue in and no repo has.
    const ASK_HIM = 'no repo on this machine\'s list has that name, so none opened: ask him'

    test('case 15: "81 fix" on a finding in the chat\'s own repo changes no pass; on one in acme-web it opens one new issue there and one filing, and the agent is told so with the issue form under it', async ($, on) => {
      const w = mkNamed(on, yesToEach, { [REPO]: 'acme/repo' })
      replied(w, finding('repo'))
      await prompt($, '81 fix')
      expect(everyPass(w)).toEqual([])
      replied(w, finding('acme-web'))
      const told = contextOf(await prompt($, '81 fix'))
      expect([repos(w), heldLines(w, 'findings')]).toEqual([['me/acme-web'], ['file']])
      const at = told.indexOf('me/acme-web')
      expect(at).toBeGreaterThan(-1)
      expect(formIn(told.slice(at))).toEqual(FORM)
    })

    test('case 31: a chat whose project is one repo and whose shell stands in acme-web: "81 fix" on a finding in its own repo changes no pass, and on one in acme-web opens one there', async ($, on) => {
      // The chat's project is read from its crew record, which the first prompt's own steps write, here slowly.
      const holds = (what: any) => (String(what).endsWith('/claude-crew-record/sess_1') ? turns(20) : undefined)
      const w = mkNamed(on, yesToEach, { [REPO]: 'acme/repo' }, { repos: { [REPO]: OPTED_IN, [`${WORLD}/acme-web`]: OPTED_IN }, holds })
      const transcript = { transcript_path: `${HOME}/transcripts/sess-1.jsonl` }
      await sessionStart($, transcript)
      const there = async (repo: string) => {
        replied(w, finding(repo))
        await prompt($, '81 fix', { cwd: `${WORLD}/acme-web`, ...transcript })
        return everyPass(w)
      }
      expect(await there('repo')).toEqual([])
      expect(await there('acme-web')).toEqual(['file', 'me/acme-web'])
    })

    test('case 16: "file an issue in Akme" over a reply that names acme-web: heard as Akme, nothing opens and the agent is told to ask; heard as acme-web, one opens there and no line calls the name unknown', async ($, on) => {
      let heard = 'Akme'
      const w = mkNamed(on, () => JSON.stringify({ file: 1, repos: [heard], asks: {}, no: [] }))
      const order = async () => {
        replied(w, 'The upload in acme-web keeps the old name.')
        const told = contextOf(await prompt($, 'file an issue in Akme'))
        return [repos(w), told.includes(ASK_HIM)]
      }
      expect(await order()).toEqual([[], true])
      heard = 'acme-web'
      expect(await order()).toEqual([['me/acme-web'], false])
    })

    for (const [what, folders, opened, asked] of [
      ['one folder it cuts short: a new issue there opens', ['notely-app'], ['me/notely-app'], null],
      ['two: nothing opens, and the entry names both and has him asked which', ['notely-app', 'notely-kit'], [], ['notely-app', 'notely-kit']],
    ] as const) {
      test(`case f: an issue on "notly" over a reply that holds Notely as a product alone, the model answering Notely, with ${what}`, async ($, on) => {
        const w = mkNamed(on, () => JSON.stringify({ file: 1, repos: ['Notely'], asks: {}, no: [] }), Object.fromEntries(folders.map((name) => [`${WORLD}/${name}`, `me/${name}`])))
        replied(w, "Notely's phone app needs a permission from Apple.")
        const told = contextOf(await prompt($, 'Drop it for now. just file an issue on notly to apply for the permission from Apple'))
        expect([repos(w), fits(told, '[^"]+')?.map((name: string) => name.split('/').pop()) ?? null]).toEqual([[...opened], asked && [...asked]])
      })
    }

    // The two ways a reply is not one his message answers. Each makes its world over `files`, the model answering `says`, and
    // hands back `before`, his message to a reply that way, and `after`, the same once he saw that reply with workkit on, each
    // resolving what the agent was told.
    const NOT_ANSWERED = [
      ['sent before the stop of that reply began', async ($: any, on: any, says: any, files: Record<string, string>) => {
        const w = mkNamed(on, says, {}, { files, messages: [row.user()] })
        let [running, told] = ['', '']
        on('prompt.submit', async (_: any, e: any) => {
          if (running) await managerStop($, w, running)
          told = contextOf(await prompt($, e.text))
          w.messages.push(row.user(e.text))
          return { text: e.text }
        })
        // `endsOn` is the reply the running turn ends on between his sending and Claude Code's handing on, none unless given.
        const typed = async (text: string, endsOn = '') => {
          running = endsOn
          await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
          return told
        }
        await typed('hello there')
        return {
          w,
          before: typed,
          after: async (text: string, reply: string) => {
            await managerStop($, w, reply)
            return typed(text)
          },
        }
      }],
      ['with workkit off in the repo', async ($: any, on: any, says: any, files: Record<string, string>) => {
        const w = mkNamed(on, says, {}, { files, repos: { [REPO]: OPTED_OUT } })
        const before = async (text: string, reply: string) => {
          replied(w, reply)
          return contextOf(await prompt($, text))
        }
        return {
          w,
          before,
          after: (text: string, reply: string) => {
            w.files.set(`${REPO}/.workkit/settings.json`, OPTED_IN)
            return before(text, reply)
          },
        }
      }],
    ] as const
    const COMMIT_ASK = 'ask new 5.1 commit - 1 Commit the 12 files?'

    for (const [how, world] of NOT_ANSWERED) {
      for (const [n, beside, held] of [[17, 'nothing open', []], [26, 'an older question to commit open', [COMMIT_ASK]]] as const) {
        test(`case ${n}: "81 fix" on a finding, ${how}, ${beside}: nothing opens; once he answers that reply, one opens there`, async ($, on) => {
          const { w, before, after } = await world($, on, (e: any) => readerReply(e, { approve: /acme-web/ }), { [SHIP]: held.join('\n') })
          await before('81 fix', finding('acme-web'))
          expect(everyPass(w)).toEqual([...held])
          await after('81 fix', finding('acme-web'))
          expect(repos(w)).toEqual(['me/acme-web'])
        })
      }

      test(`case 27: with a question to commit open, "file an issue in Akme" ${how} is read with no rule on a name heard wrong, and the agent is told to ask him; once he answers that reply, acme-web opens`, async ($, on) => {
        const hasRule = (e: any) => String(e.system).includes(HEARD_RULE)
        // The model hears the repo only where the rule has it look for one.
        const hears = (e: any) => JSON.stringify({ file: 1, repos: [hasRule(e) ? 'acme-web' : 'Akme'], asks: {}, no: [] })
        const { w, before, after } = await world($, on, hears, { [SHIP]: COMMIT_ASK })
        const told = await before('file an issue in Akme', 'The upload in acme-web keeps the old name.')
        expect([hasRule(w.modelCalls.at(-1)), repos(w), told.includes(ASK_HIM)]).toEqual([false, [], true])
        await after('file an issue in Akme', 'The upload in acme-web keeps the old name.')
        expect(repos(w)).toEqual(['me/acme-web'])
      })
    }

    test('case 17: with workkit off in the repo and nothing open, "81 fix" on a finding asks no model', async ($, on) => {
      const w = mkNamed(on, yesToEach, {}, { repos: { [REPO]: OPTED_OUT } })
      replied(w, finding('acme-web'))
      await prompt($, '81 fix')
      expect(w.modelCalls).toHaveLength(0)
    })

    for (const [what, name, folders, opts] of [
      ['the home repo', 'home-kit', { [`${WORLD}/home-kit`]: 'me/home-kit' }, { files: { [`${HOME}/.workkit/settings.json`]: JSON.stringify({ site: { repo: 'me/home-kit' } }) } }],
      ['the public pair of the chat\'s repo', 'open-kit', { [`${WORLD}/open-kit`]: 'me/open-kit' }, { repos: { [REPO]: '{ "enabled": true, "public": "me/open-kit" }\n' } }],
      ['a name two folders share', 'acme-web', { [`${WORLD}/fork/acme-web`]: 'other/acme-web' }, {}],
    ] as const) {
      test(`case 25: "81 fix" on a finding that names ${what}, and a yes to all the model is asked about: no pass changes, no filing left open either`, async ($, on) => {
        const w = mkNamed(on, yesToEach, folders as any, opts)
        replied(w, finding(name))
        await prompt($, '81 fix')
        expect(everyPass(w)).toEqual([])
      })
    }
  })
})

describe('classic.UserPromptSubmit: the issue form with his order to file', () => {
  /** What a prompt in REPO hands the agent of the form, `counts` what the model reads in it. */
  const handed = async ($: any, on: any, text: string, counts: Record<string, number>, opts: any = {}) => {
    mkWorld(on, { model: MODELS.haiku, reader: () => reply(counts), ...opts })
    return formIn(contextOf(await prompt($, text)))
  }

  test('case 43: "file it": the context holds the form once, its title and labels lines, then the five headings', async ($, on) => {
    expect(await handed($, on, 'file it', { file: 1 })).toEqual(FORM)
  })

  test('case 44: "commit", which files nothing: no form', async ($, on) => {
    expect(await handed($, on, 'commit', {})).toEqual([])
  })

  test('case 44: "file it" in a folder that has not opted in: no form', async ($, on) => {
    expect(await handed($, on, 'file it', { file: 1 }, { repos: { [REPO]: OPTED_OUT } })).toEqual([])
  })
})

describe('classic.UserPromptSubmit: a plugin\'s prompt is no owner message', () => {
  const FRAMED = 'The harness plugin sent a message:\n'

  test('case 47: a held ask and a plugin\'s framed yes: the pass is unchanged, no pass program runs and no model is asked', async ($, on) => {
    const w = mkWorld(on, { reader: () => answering(['k1']) })
    w.files.set(REPOS, ASK)
    await prompt($, `${FRAMED}yes`)
    expect(passRequests(w)).toEqual([])
    expect(w.modelCalls).toHaveLength(0)
    expect(w.files.get(REPOS)).toBe(ASK)
  })

  test('a plugin\'s prompt holding compact, an issue and pass hands over no checkpoint, feature or pass context', async ($, on) => {
    mkWorld(on, { reader: () => reply({ compact: 1, issue: 1, pass: 1 }) })
    const ctx = contextOf(await prompt($, `${FRAMED}${REMINDERS}`))
    expect(ctx).not.toContain('workkit:checkpoint')
    expect(ctx).not.toContain('Issue work detected')
    expect(ctx).not.toContain('Owner pass detected')
  })

  test('a plugin\'s prompt holding an owner word logs safety:owner-pass\'s verdict none', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({ commit: 1 }) })
    await prompt($, `${FRAMED}Continue the same work, then commit.`)
    const lines = hooksLog(w).filter((l: any) => l.hook === 'safety:owner-pass' && l.event === 'UserPromptSubmit')
    expect(lines.map((l: any) => l.verdict)).toEqual(['none'])
  })

  test('a plugin\'s prompt in a folder that did not opt in runs no pass program', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_OUT }, reader: () => reply({ file: 1, ship: 1 }) })
    await prompt($, `${FRAMED}file it, then ship`)
    expect(passRequests(w)).toEqual([])
  })
})

describe('prompt.submit + classic.UserPromptSubmit: who sent a prompt is read from its origin', () => {
  // The world, its repos pass holding `held` and its reader answering `says`, yes to everything unless named. `sent` submits
  // a prompt as Claude Code does, which fires classic.UserPromptSubmit inside prompt.submit, and resolves that event's
  // result. `beneath` is what a hook beneath the kit's makes of the text, null for a prompt it drops.
  const YES_TO_ALL = JSON.stringify({ file: 1, ship: 1, pass: 1, compact: 1, issue: 1, deploy: null, asks: { k1: 'yes' }, no: [] })
  const mkSent = ($: any, on: any, { held = ASK, says = YES_TO_ALL } = {}) => {
    const w = mkWorld(on, { reader: () => says })
    let result: any
    on('prompt.submit', async (_: any, e: any) => {
      const text = w.beneath(e.text)
      if (text === null) return { drop: 'dropped beneath' }
      result = await prompt($, text)
      return { text }
    })
    w.files.set(REPOS, held)
    w.beneath = (text: string) => text
    w.sent = async (text: string, origin: any) => {
      result = undefined
      await $.prompt.submit({ text, wait: false, origin })
      return result
    }
    return w
  }
  const PLUGIN = { kind: 'plugin', name: 'harness' }
  // The text a chat stored with a time, which Claude Code sends when that time comes.
  const WAKE_UP = { kind: 'scheduled-trigger' }
  const ORDERS = `yes\nfile it, then ship\n${REMINDERS}`
  const rewritten = (text: string) => `${text} now`
  // safety:owner-pass's verdict on each prompt, in order.
  const verdicts = (w: any) => hooksLog(w).filter((l: any) => l.hook === 'safety:owner-pass' && l.event === 'UserPromptSubmit').map((l: any) => l.verdict)

  for (const [what, origin] of [
    ['a plugin', PLUGIN],
    ['a plugin sending as the user', { ...PLUGIN, asUser: true }],
    ['a kind the kit does not know', { kind: 'carrier-pigeon' }],
    ['a chat\'s own wake-up', WAKE_UP],
  ] as const) {
    test(`a prompt from ${what}, with no frame line: its orders and yes grant nothing, the held ask stays, no model is asked, no reminder is handed over and the verdict is none`, async ($, on) => {
      const w = mkSent($, on)
      const r = await w.sent(ORDERS, origin)
      expect(passRequests(w)).toEqual([])
      expect([w.files.get(REPOS), w.files.has(FINDINGS), w.files.has(SHIP)]).toEqual([ASK, false, false])
      expect(w.modelCalls).toHaveLength(0)
      expect([contextOf(r).includes('workkit:checkpoint'), feature(r), passed(r)]).toEqual([false, [], []])
      expect(verdicts(w)).toEqual(['none'])
    })
  }

  test('a plugin\'s prompt, then the owner\'s own with the same text: the second is read as the owner\'s', async ($, on) => {
    const w = mkSent($, on)
    await w.sent('yes, file it', PLUGIN)
    expect(w.files.get(REPOS)).toBe(ASK)
    await w.sent('yes, file it', { kind: 'composer' })
    expect([w.files.get(REPOS), w.files.get(FINDINGS)]).toEqual(['me/there', 'file'])
  })

  test('a grant note for git push from a plugin opens no push: no pass program runs and the ship pass is not written', async ($, on) => {
    const w = mkSent($, on)
    await w.sent('Permission granted for this exact command only, as one whole string: "git push". This does not approve any other command, any part of this one, or running it with added options such as turning off the sandbox, extra network access, or running in the background. You may now retry this exact command if you would like. This covers one run.', PLUGIN)
    expect([passRequests(w), w.files.has(SHIP)]).toEqual([[], false])
  })

  for (const [what, origin] of [['a plugin\'s prompt', PLUGIN], ['a wake-up', WAKE_UP]] as const) {
    test(`${what} a hook beneath the kit's rewrites is still no owner message: the ask stays, no model is asked, the verdict is none`, async ($, on) => {
      const w = mkSent($, on)
      w.beneath = rewritten
      await w.sent('yes, file it', origin)
      expect([w.files.get(REPOS), w.modelCalls.length, verdicts(w)]).toEqual([ASK, 0, ['none']])
    })
  }

  test('a wake-up holding only "ship" writes no ship pass; the same text from the composer writes it', async ($, on) => {
    const w = mkSent($, on, { held: '' })
    await w.sent('ship', WAKE_UP)
    expect(w.files.has(SHIP)).toBe(false)
    await w.sent('ship', { kind: 'composer' })
    expect(w.files.get(SHIP)).toBe('ship')
  })

  test('a held triage, which ends at his next message: a wake-up leaves it, and his own next message ends it', async ($, on) => {
    const w = mkSent($, on, { held: 'triage' })
    await w.sent('look at the build', WAKE_UP)
    expect(heldLines(w, 'repos')).toEqual(['triage'])
    await w.sent('look at the build', { kind: 'composer' })
    expect(heldLines(w, 'repos')).toEqual([])
  })

  test('"/loop 10m" with an order in it, typed by him: the order opens one grant, and once that is used up a firing with the same order opens none', async ($, on) => {
    const w = mkSent($, on, { held: '', says: reply({ commit: 1 }) })
    await w.sent('/loop 10m commit the docs', { kind: 'sdk' })
    expect(heldLines(w, 'ship')).toEqual(['commit'])
    w.files.set(SHIP, '')
    await w.sent('commit the docs', WAKE_UP)
    expect(heldLines(w, 'ship')).toEqual([])
  })

  test('the owner\'s own prompt rewritten the same way is read as his', async ($, on) => {
    const w = mkSent($, on)
    w.beneath = rewritten
    await w.sent('yes, file it', { kind: 'composer' })
    expect([w.files.get(REPOS), w.files.get(FINDINGS)]).toEqual(['me/there', 'file'])
  })

  test('an owner\'s prompt dropped beneath, then a plugin\'s of the same text: the plugin\'s is not read as his', async ($, on) => {
    const w = mkSent($, on)
    w.beneath = () => null
    await w.sent('yes, file it', { kind: 'composer' })
    w.beneath = (text: string) => text
    await w.sent('yes, file it', PLUGIN)
    expect([w.files.get(REPOS), w.modelCalls.length, verdicts(w)]).toEqual([ASK, 0, ['none']])
  })

  for (const kind of ['composer', 'sdk', 'bridge']) {
    test(`an owner's prompt of kind ${kind} is read: its yes grants the ask and its order files`, async ($, on) => {
      const w = mkSent($, on)
      await w.sent('yes, file it', { kind })
      expect([w.files.get(REPOS), w.files.get(FINDINGS)]).toEqual(['me/there', 'file'])
    })
  }
})

describe('classic.UserPromptSubmit: every owner word on the one read (triggers suite)', () => {
  // The owner-pass lines' verdicts in the hooks log, in order.
  const verdicts = (w: any) => hooksLog(w).filter((l: any) => l.hook === 'safety:owner-pass' && l.event === 'UserPromptSubmit').map((l: any) => l.verdict)

  test('case 56: "can i compact?" read as 1 hands over the checkpoint first text and writes its marker; again, the repeat text', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({ compact: 1 }) })
    await prompt($, 'hello')
    const before = w.sessionKeys(SID).length
    const first = contextOf(await prompt($, 'can i compact?'))
    expect(first).toContain(FULL)
    expect(first).not.toContain('already issued')
    expect(w.sessionKeys(SID).length).toBeGreaterThan(before)
    expect(contextOf(await prompt($, 'can i compact?'))).toMatch(/already issued this session at \d\d:\d\d\./)
  })

  test('case 56: "can i compact?" read as 0 hands over nothing and writes no marker', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({ compact: 0 }) })
    await prompt($, 'hello')
    const before = [...w.store.keys()].sort().join(',')
    expect(contextOf(await prompt($, 'can i compact?'))).not.toContain('workkit:checkpoint')
    expect([...w.store.keys()].sort().join(',')).toBe(before)
  })

  test('case 57: "do 215" read as issue 1 hands over the feature reminder; a later "do 216" asks the reader nothing and hands nothing over', async ($, on) => {
    const w = mkWorld(on, { reader: () => reply({ issue: 1 }) })
    expect(feature(await prompt($, 'do 215'))).toEqual([LINE])
    const asked = w.modelCalls.length
    expect(feature(await prompt($, 'do 216'))).toEqual([])
    expect(w.modelCalls).toHaveLength(asked)
  })

  test('case 57: "port 8080 is taken" read as issue 0 hands nothing over, and a later "do 215" still can be', async ($, on) => {
    mkWorld(on, { reader: (e: any) => reply({ issue: reads(e, 'do 215') ? 1 : 0 }) })
    expect(feature(await prompt($, 'port 8080 is taken'))).toEqual([])
    expect(feature(await prompt($, 'do 215'))).toEqual([LINE])
  })

  test('a reader that gives no answer spends no feature marker: "port 8080 is taken" unanswered, then "do 215" read as issue 1, hand the reminder over both times', async ($, on) => {
    mkWorld(on, { reader: (e: any) => (reads(e, 'do 215') ?reply({ issue: 1 }) : UNANSWERED.apiError) })
    expect(feature(await prompt($, 'port 8080 is taken'))).toEqual([LINE])
    expect(feature(await prompt($, 'do 215'))).toEqual([LINE])
  })

  test('a folder that did not opt in: pass, compact and issue are not asked about and hand nothing over, while commit is still read', async ($, on) => {
    const w = mkWorld(on, { repos: { [REPO]: OPTED_OUT }, reader: () => reply({ commit: 1, pass: 1, compact: 1, issue: 1 }) })
    const r = await prompt($, '591 pass, then compact, then work on #12 and commit')
    expect(contextOf(r)).toBe('')
    expect(w.modelCalls).toHaveLength(1)
    expect(w.modelCalls[0].system).toMatch(/The words asked about: commit\.$/)
    expect(w.files.get(SHIP)).toBe('commit')
  })

  test('case 58: "591 pass, 592 pass" read as pass 2 hands over the pass reminder naming 2; "did the tests pass" read as 0 hands nothing over', async ($, on) => {
    mkWorld(on, { reader: (e: any) => reply({ pass: reads(e, 'did the tests pass') ? 0 : 2 }) })
    const two = passed(await prompt($, '591 pass, 592 pass'))
    expect(two).toHaveLength(1)
    expect(two[0]).toContain('the owner passed 2 item(s)')
    expect(passed(await prompt($, 'did the tests pass'))).toEqual([])
  })

  test('case 59: "ok lets compact and commit" with no answer: the checkpoint handed over, the ship pass as it was, one log line', async ($, on) => {
    const w = mkWorld(on, { files: { [SHIP]: 'push' } })
    const ctx = contextOf(await prompt($, 'ok lets compact and commit'))
    expect(ctx).toContain(FULL)
    expect(w.files.get(SHIP)).toBe('push')
    expect(unreadLines(w)).toHaveLength(1)
  })

  test('case 60: 40 seconds of calls that fail at once and then an answer: the answer applies, and no log line says the message was not read', async ($, on) => {
    const w: any = mkWorld(on, { reader: () => (w.elapsed() < 40_000 ? UNANSWERED.apiError : reply({ compact: 1, commit: 1 })) })
    const ctx = contextOf(await prompt($, 'ok lets compact and commit'))
    expect(ctx).toContain(FULL)
    expect(w.files.get(SHIP)).toBe('commit')
    expect(unreadLines(w)).toEqual([])
  })

  test('case 61: the owner-pass verdicts of a prompt with no word, "commit", "22 commit" read as 1, and "22 commit" with no answer', async ($, on) => {
    // 22 is a bare number, so `issue` is asked about beside commit.
    let next: any = reply({ commit: 1, issue: 0 })
    const w = mkWorld(on, { reader: () => next })
    await prompt($, 'hello there')
    await prompt($, 'commit')
    await prompt($, '22 commit\n16 why do we not already do this?')
    next = UNANSWERED.timeLimit
    await prompt($, '22 commit\n16 why do we not already do this?')
    const all = verdicts(w)
    expect(all).toHaveLength(4)
    expect(all.slice(0, 3)).toEqual(['none', 'bare: commit', 'read: commit=1 issue=0'])
    expect(all[3]).toMatch(/^unanswered \(.+\): commit, issue$/)
  })
})

// Two notes a Stop left in the session's store, and the entry the next prompt carries for them.
const NOTES_KEY = stopNotesKey()
const HELD = [
  'manager:close-guard: workkit:worker ran this turn with no workkit:verifier pass after it: consider one.',
  'workflow:batch: the reply did not hold **[harness • Batch 2/3 • batch names and ids • `building`]**, the plan\'s line at this stop.',
]
const CARRIED = `[workkit, at your last stop: ${HELD[0]} ${HELD[1]} Act on each in this turn; never send that reply again, whole or corrected.]`

describe('classic.UserPromptSubmit: the Stop\'s notes carried to the next prompt', () => {
  for (const [what, text] of [
    ['an owner prompt', 'what did the verifier say?'],
    ['a subagent hand-back', '[Subagent hand-back]\nDONE: the tests pass.'],
  ] as const) {
    test(`stop-notes holding two notes and ${what}: the first context entry carries both, and the key is gone after`, async ($, on) => {
      const w = mkWorld(on, { model: MODELS.fable, store: { [NOTES_KEY]: HELD } })
      const r = await prompt($, text)
      expect(r.additionalContext?.[0]).toBe(CARRIED)
      expect(w.store.has(NOTES_KEY)).toBe(false)
    })
  }

  test('no stop-notes: no entry for them', async ($, on) => {
    mkWorld(on, { model: MODELS.fable })
    expect(contextOf(await prompt($, 'what did the verifier say?'))).not.toContain('at your last stop')
  })
})

describe('classic.UserPromptSubmit: workflow:feature markers (workflow-feature suite)', () => {
  test('a task notification holding "work on #12" prints nothing; the owner\'s line fires', async ($, on) => {
    mkWorld(on, { reader: () => reply({ issue: 1 }) })
    const notice = '<task-notification>\n<task-id>b1</task-id>\n<summary>the worker said: work on #12</summary>\n</task-notification>'
    expect(feature(await prompt($, notice))).toEqual([])
    expect(feature(await prompt($, 'work on #12'))).toEqual([LINE])
  })

  test('the first fire in a session prints the line, the second prints nothing', async ($, on) => {
    mkWorld(on, { reader: () => reply({ issue: 1 }) })
    expect(feature(await prompt($, 'work on #12'))).toEqual([LINE])
    expect(feature(await prompt($, 'continue'))).toEqual([])
  })

  for (const [how, mk] of LOST) {
    test(`case 29: "work on #12" in a message ${how}: the next such order still brings the line, and the one after it nothing`, { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
      const { opts, lose } = mk()
      const w = mkWorld(on, { reader: () => reply({ issue: 1 }), ...opts })
      await lose(w, () => prompt($, 'work on #12'))
      expect(feature(await prompt($, 'work on #12'))).toEqual([LINE])
      expect(feature(await prompt($, 'work on #12'))).toEqual([])
    })
  }

  test('a different session id fires again', async ($, on) => {
    mkWorld(on, { reader: () => reply({ issue: 1 }) })
    await prompt($, 'work on #12', { session_id: 'sess-1' })
    expect(feature(await prompt($, 'work on #12', { session_id: 'sess-2' }))).toEqual([LINE])
  })

  test('an empty session id fires the full line every time and writes no marker', async ($, on) => {
    const w = mkWorld(on)
    for (let i = 0; i < 2; i++) expect(feature(await prompt($, 'continue', { session_id: '' }))).toEqual([LINE])
    expect([...w.store.keys()].some((k: string) => k.startsWith('workkit::'))).toBe(false)
  })
})

describe('classic.SessionStart + UserPromptSubmit: workflow:reload-guard (reload-guard suite)', () => {
  const stamped = async ($: any, on: any, opts: any = {}) => {
    const w = mkWorld(on, opts)
    await opened($, w)
    return w
  }

  test('SessionStart writes the stamp, the plugins\' texts left for the first prompt, and says nothing', async ($, on) => {
    const w = mkWorld(on)
    expect(contextOf(await opened($, w))).toBe('')
    expect(w.store.get(STAMP)).toEqual({ stamp: expect.any(String) })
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

  test('WORKKIT_HOOKS_OFF=1 silences it entirely', async ($, on) => {
    const w = mkWorld(on, { env: { WORKKIT_HOOKS_OFF: '1' } })
    await sessionStart($)
    w.touchKit('agents/scout.md', '# scout\n')
    expect(contextOf(await prompt($, 'hello'))).toBe('')
  })
})

describe('classic.SessionStart + UserPromptSubmit: workflow:reload-guard\'s plugin notice', () => {
  const INSTALLED = `${HOME}/.claude/plugins/installed_plugins.json`
  const MARKETS = `${HOME}/.claude/plugins/known_marketplaces.json`
  const MARKET = `${WORLD}/market`
  const HARNESS = `${WORLD}/harness`
  // installed_plugins.json as Claude Code writes it, one user record per `<name>@acme` id at its version.
  const installed = (versions: Record<string, string>) => JSON.stringify({
    version: 2,
    plugins: Object.fromEntries(Object.entries(versions).map(([name, version]) => [`${name}@acme`, [{ scope: 'user', installPath: `${HOME}/.claude/plugins/cache/acme/${name}/${version}`, version }]])),
  })
  const markets = JSON.stringify({ acme: { source: { source: 'github', repo: 'acme/plugins' }, installLocation: MARKET } })
  const manifest = (name: string, version: string) => JSON.stringify({ name, version })
  const RESTART = 'restart to load it'
  const restartLogs = (w: any) => kitLogs(w).filter((l: string) => l.includes(RESTART))
  // Each git describe run in `folder`, by what it asked for: the release at the opening (`HEAD@{...}`) or the one now.
  const describedIn = (w: any, folder: string) => w.calls.filter((c: any) => c.argv[0].split('/').pop() === 'git' && c.argv.includes('describe')
    && (c.init.cwd === folder || c.argv[c.argv.indexOf('-C') + 1] === folder)).map((c: any) => (c.argv.some((a: string) => a.startsWith('HEAD@{')) ? 'opening' : 'now')).sort()

  test('a plugin folder whose checkout moves from v1.0.0 to v1.1.0: the next prompt tells it in its context and one owner line, the prompt after says nothing', async ($, on) => {
    const w = mkWorld(on, {
      env: { CLAUDE_CODE_PLUGIN_DIRS: HARNESS }, repos: { [REPO]: OPTED_IN, [HARNESS]: null }, tags: { [HARNESS]: 'v1.0.0' },
      files: { [`${HARNESS}/.claude-plugin/plugin.json`]: manifest('harness', '1.0.0') },
    })
    await opened($, w)
    w.passes(60_000)
    w.release(HARNESS, 'v1.1.0')
    const line = 'harness updated from 1.0.0, v1.0.0 to 1.0.0, v1.1.0 since this session started: restart to load it.'
    expect(contextOf(await prompt($, 'hello'))).toContain(line)
    expect(restartLogs(w)).toHaveLength(1)
    expect(restartLogs(w)[0]).toBe(`workflow:reload-guard: ${line}`)
    expect(contextOf(await prompt($, 'hello'))).not.toContain(RESTART)
    expect(restartLogs(w)).toHaveLength(1)
  })

  test('an installed plugin with no checkout whose recorded version moves: the next prompt tells it', async ($, on) => {
    const w = mkWorld(on, { dirs: [MARKET], files: { [INSTALLED]: installed({ omega: '1.0.0' }), [MARKETS]: markets } })
    await opened($, w)
    w.files.set(INSTALLED, installed({ omega: '1.1.0' }))
    expect(contextOf(await prompt($, 'hello'))).toContain('omega updated from 1.0.0 to 1.1.0 since this session started: restart to load it.')
  })

  test('a marketplace plugin removed from installed_plugins.json and loaded from a CLAUDE_CODE_PLUGIN_DIRS folder at another version: told under its name', async ($, on) => {
    const dev = `${WORLD}/dev/omega`
    const w = mkWorld(on, {
      env: { CLAUDE_CODE_PLUGIN_DIRS: dev }, dirs: [MARKET, dev],
      files: { [INSTALLED]: installed({ omega: '1.0.0' }), [MARKETS]: markets },
    })
    await opened($, w)
    w.files.set(INSTALLED, installed({}))
    w.files.set(`${dev}/.claude-plugin/plugin.json`, manifest('omega', '2.0.0'))
    expect(contextOf(await prompt($, 'hello'))).toContain('omega updated from 1.0.0 to 2.0.0 since this session started: restart to load it.')
  })

  test('two plugins from one marketplace folder: the first prompt runs one git describe there for the opening and one for now, the next prompt one', async ($, on) => {
    const w = mkWorld(on, {
      repos: { [REPO]: OPTED_IN, [MARKET]: null }, tags: { [MARKET]: 'v1.0.0' },
      files: { [INSTALLED]: installed({ omega: '1.0.0', atlas: '2.0.0' }), [MARKETS]: markets },
    })
    await sessionStart($)
    await prompt($, 'hello')
    expect(describedIn(w, MARKET)).toEqual(['now', 'opening'])
    await prompt($, 'hello')
    expect(describedIn(w, MARKET)).toEqual(['now', 'now', 'opening'])
  })

  test('nothing changed: no plugin line in the context or the owner\'s log', async ($, on) => {
    const w = mkWorld(on, {
      env: { CLAUDE_CODE_PLUGIN_DIRS: HARNESS }, repos: { [REPO]: OPTED_IN, [HARNESS]: null, [MARKET]: null },
      tags: { [HARNESS]: 'v1.0.0', [MARKET]: 'v3.0.0' },
      files: { [`${HARNESS}/.claude-plugin/plugin.json`]: manifest('harness', '1.0.0'), [INSTALLED]: installed({ omega: '1.0.0' }), [MARKETS]: markets },
    })
    await sessionStart($)
    expect(contextOf(await prompt($, 'hello'))).not.toContain(RESTART)
    expect(restartLogs(w)).toEqual([])
  })
})
