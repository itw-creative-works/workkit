// safety:owner-pass's ask, from the question to the yes, through the hooks module: at the manager's stop each
// permission the final reply asks for lands in its pass, its repo, batch or issue resolved, the model asked only
// about a question the plain match left (classic.Stop); at the next prompt his yes turns it into its grant, as his own
// word for the act does with no ask, the owner sees what it opened, and the agent is told what he said yes to and what
// still waits (classic.UserPromptSubmit). What counts as an ask: test/hooks/asks.test.js and ask-reader.test.js; what
// each answer settles: test/hooks/answers.test.js.

import { test, expect, describe } from '../lib/mod-testing.ts'
import {
  mkWorld, managerStop, passRequests, contextOf, hooksLog, row, issueLink, readerReply, planBatch, planIssue,
  WORLD, HOME, REPO, SID, MODELS, OPTED_OUT,
} from '../lib/mod-world.ts'
import { BATCH_LIST, batchList, heldFolder, planFile } from '../lib/mod-batch.ts'
import { PASS_FILES, heldLines as held } from '../lib/mod-passes.ts'
import { FORM, formIn } from '../lib/mod-format.ts'
import { INTERRUPTING, INTERRUPTS_PROMPT, INTERRUPTS_STOP } from '../lib/mod-interrupt.ts'

const prompt = ($: any, text: string) => $.classic.UserPromptSubmit({ prompt: text, session_id: SID, cwd: REPO } as any)
/** The world after a first owner message: an empty ship pass, and his message before the reply. */
const mkChat = (on: any, { files = {}, ...opts }: any = {}) => mkWorld(on, { messages: [row.user()], files: { [PASS_FILES.ship]: '', ...files }, ...opts })
const openedLines = (w: any) => w.logs.filter((l: string) => l.startsWith('safety:owner-pass: your yes opened'))
const gitConfig = (slug: string) => `[remote "origin"]\n\turl = https://github.com/${slug}.git\n`
/** The files that put the repo acme/<name> on the roster. */
const rostered = (name: string) => ({
  [`${HOME}/.workkit/.repos.json`]: JSON.stringify({ repos: { [`${WORLD}/${name}`]: 'enabled' } }), [`${WORLD}/${name}/.git/config`]: gitConfig(`acme/${name}`),
})
/** The first `n` parts of each line a pass holds, sorted: an ask's number and act at 4, its target at 5. */
const heads = (w: any, pass: string, n: number) => held(w, pass).map((l) => l.split(' ').slice(0, n).join(' ')).sort()

const COMMIT = '- **5.1 Commit the 12 files?**\n  - **a. Yes, commit them** (Recommended)\n  - b. No, wait'
const DEPLOY = '- **7.1 Deploy to production?**'
/** What his "deploy" opens in the ship pass, sorted: one deploy and every step before it. */
const DEPLOYING = ['deploy', 'ship:no-deploy']
const UNLOCKED = [
  '- **1.1 Create the private repo me/list?**',
  '- **2.1 Enable workkit here?**',
  `- **3.1 Post this reply on ${issueLink('acme/app', 12)}?**`,
  '- **4.1 Raise batch.maxSize to 60?**',
  '- **5.1 Publish the dashboard?**',
].join('\n')

describe('classic.Stop: what the final reply asks for', () => {
  test('cases 14 and 15: a reply that asks to commit puts one new ask line in the ship pass with no model asked, and the same reply again keeps one', async ($, on) => {
    const w = mkChat(on)
    for (let i = 0; i < 2; i++) {
      await managerStop($, w, COMMIT)
      expect(held(w, 'ship')).toHaveLength(1)
      expect(held(w, 'ship')[0].startsWith('ask new 5.1a commit - 1 ')).toBe(true)
    }
    expect(w.modelCalls).toHaveLength(0)
  })

  test('case 9: a roster name becomes its slug, a repo off the roster stays as given, and a name that is neither asks for no creation', async ($, on) => {
    const w = mkChat(on, { files: rostered('omega') })
    await managerStop($, w, '- **1.1 File it on omega?**\n- **2.1 Open a pull request on planet/list?**\n- **3.1 File it on nowhere?**')
    expect(heads(w, 'repos', 5)).toEqual(['ask new 1.1 create acme/omega', 'ask new 2.1 create planet/list'])
  })

  test('case 74b: "Ship workkit?" asks for a ship with workkit on the roster, no model asked; "Ship tomorrow?", whose word is no repo, goes to the model, which records the ship', async ($, on) => {
    const w = mkChat(on, { files: rostered('workkit'), reader: () => '{"q1":{"yes":[{"act":"ship"}]}}' })
    await managerStop($, w, '- **1.1 Ship workkit?**')
    expect([heads(w, 'ship', 4), w.modelCalls.length]).toEqual([['ask new 1.1 ship'], 0])
    await managerStop($, w, '- **2.1 Ship tomorrow?**')
    expect([heads(w, 'ship', 4).filter((l) => l.startsWith('ask new ')), w.modelCalls.length]).toEqual([['ask new 2.1 ship'], 1])
  })

  test('case 79: "File it on the field notes repo?" asks for the creation on the repo of the folder field-notes', async ($, on) => {
    const w = mkChat(on, { files: rostered('field-notes'), reader: () => '{"q1":{"yes":[{"act":"file"},{"act":"create","target":"field notes"}]}}' })
    await managerStop($, w, '- **1.1 File it on the field notes repo?**')
    expect(heads(w, 'repos', 5)).toEqual(['ask new 1.1 create acme/field-notes'])
  })

  test('case 79: "Push acme?" with a folder acme-web, its name cut short, is no push of the plain match: it goes to the model', async ($, on) => {
    const w = mkChat(on, { files: rostered('acme-web'), reader: () => '{"q1":{"yes":[]}}' })
    await managerStop($, w, '- **2.1 Push acme?**')
    expect([held(w, 'ship'), w.modelCalls.length]).toEqual([[], 1])
  })

  test('case 91: "Enable workkit in `me/new`?", a repo off the roster, asks to enable it', async ($, on) => {
    const w = mkChat(on)
    await managerStop($, w, '- **1.1 Enable workkit in `me/new`?**')
    expect(heads(w, 'marks', 5)).toEqual(['ask new 1.1 enable me/new'])
  })

  test('case 89: "Ship workkit 0.116.2?" asks for a ship; a path that only looks like a repo asks for nothing', async ($, on) => {
    const w = mkChat(on, { files: rostered('workkit') })
    await managerStop($, w, '- **1.1 Ship docs/hooks.md?**\n- **2.1 Enable src/lib?**')
    expect([held(w, 'ship'), held(w, 'marks')]).toEqual([[], []])
    await managerStop($, w, '- **1.1 Ship workkit 0.116.2?**')
    expect(heads(w, 'ship', 4)).toEqual(['ask new 1.1 ship'])
  })

  test('case 19: a creation on the session\'s own repo or its public pair asks for none; one on the home repo does, from its own session too', async ($, on) => {
    const w = mkChat(on, {
      repos: { [REPO]: '{ "enabled": true, "public": "acme/public" }\n' },
      files: { [`${REPO}/.git/config`]: gitConfig('acme/repo'), [`${HOME}/.workkit/settings.json`]: JSON.stringify({ site: { repo: 'me/home' } }) },
    })
    await managerStop($, w, '- **1.1 File it on acme/repo?**\n- **2.1 File it on acme/public?**')
    expect(held(w, 'repos')).toEqual([])
    await managerStop($, w, '- **3.1 File it on me/home?**')
    expect(heads(w, 'repos', 5)).toEqual(['ask new 3.1 create me/home'])
  })

  test('case 20: a go on a batch is asked by its id in the session\'s list; a number the list lacks asks for nothing', async ($, on) => {
    const batches = [{ id: 'id-one', ...planBatch('first small batch', 'building', planIssue(12)) }, { id: 'id-two', ...planBatch('second small batch', 'waiting', planIssue(14)) }]
    const w = mkChat(on, { files: { ...planFile(REPO, ...batches), [BATCH_LIST]: batchList(REPO, ...batches) } })
    await managerStop($, w, '- **1.1 Go on batch 9?**')
    expect(held(w, 'marks')).toEqual([])
    await managerStop($, w, '- **1.1 Go on batch 2?**')
    expect(heads(w, 'marks', 5)).toEqual(['ask new 1.1 go id-two'])
  })

  test('case 21: a session with no ship pass file gets none from a commit question', async ($, on) => {
    const w = mkWorld(on, { messages: [row.user()] })
    await managerStop($, w, COMMIT)
    expect(w.files.has(PASS_FILES.ship)).toBe(false)
  })

  test('case 22: a reply that asks for nothing runs no pass program', async ($, on) => {
    const w = mkChat(on)
    await managerStop($, w, 'The tests are green.')
    expect(passRequests(w)).toEqual([])
  })

  test('case 23: in a repo that did not opt in, "Enable workkit here?" is asked for in the marks pass', async ($, on) => {
    const w = mkChat(on, { repos: { [REPO]: OPTED_OUT } })
    await managerStop($, w, '- **2.1 Enable workkit here?**')
    expect(held(w, 'marks')).toHaveLength(1)
    expect(held(w, 'marks')[0]).toMatch(/^ask new 2\.1 enable \S*repo 1 /)
  })

  test('a pass program that fails at the stop is one owner line with its why', async ($, on) => {
    const w = mkChat(on, { passWrite: { exitCode: 1, stderr: 'pass-write: the ship pass could not be written\n' } })
    await managerStop($, w, COMMIT)
    const lines = w.logs.filter((l: string) => l.startsWith('safety:owner-pass:'))
    expect(lines).toHaveLength(1)
    for (const part of ['pass-write: the ship pass could not be written', '5.1a "Commit the 12 files?', '"commit" alone']) expect(lines[0]).toContain(part)
  })
})

describe('classic.Stop: a question the plain match left, read by the model', () => {
  test('case 1: its ask lands with the roster name its item holds resolved, and "yes" opens the filing there', async ($, on) => {
    const w = mkChat(on, { files: rostered('omega'), reader: () => '{"q1":{"a":[{"act":"file","target":"omega"}],"b":[]}}' })
    await managerStop($, w, '- **6. The parser bug:** it belongs to omega.\n  - **6.1 May I file it there?**\n    - **a. Yes** (Recommended)\n    - b. No')
    expect([heads(w, 'findings', 4), heads(w, 'repos', 5)]).toEqual([['ask new 6.1a file'], ['ask new 6.1a create acme/omega']])
    await prompt($, 'yes')
    expect([held(w, 'findings'), held(w, 'repos')]).toEqual([['file'], ['acme/omega']])
  })

  test('a choice the plain match recorded and the model names too is one ask, beside the one it left', async ($, on) => {
    const w = mkChat(on, { reader: () => '{"q1":{"a":[{"act":"commit"}],"b":[{"act":"commit"}],"c":[]}}' })
    await managerStop($, w, '- **5.1 Commit the 12 files?**\n  - **a. Yes, commit them** (Recommended)\n  - b. Commit the harness half and leave the newsletter\n  - c. No, wait')
    expect(heads(w, 'ship', 4)).toEqual(['ask new 5.1a commit', 'ask new 5.1b commit'])
  })

  test('a question that recommends another choice than a. records nothing, whatever the model names', async ($, on) => {
    const w = mkChat(on, { reader: () => '{"q1":{"a":[{"act":"commit"}],"b":[{"act":"commit"},{"act":"push"}]}}' })
    await managerStop($, w, '- **5.1 Should I commit the icons and the two label fixes?**\n  - a. Commit them now\n  - **b. Commit and push them** (Recommended)')
    expect(held(w, 'ship')).toEqual([])
  })

  test('case 6: no answer from any try records what the plain match found, and one owner line names the other question', async ($, on) => {
    const other = 'Deploy the new header and leave the old footer?'
    const w = mkChat(on)
    await managerStop($, w, `- **5.1 Commit the 12 files?**\n- **6.1 ${other}**`)
    expect(heads(w, 'ship', 4)).toEqual(['ask new 5.1 commit'])
    expect(w.logs.filter((l: string) => l.includes(other))).toHaveLength(1)
  })
})

describe('classic.UserPromptSubmit: his yes to what the reply asked', () => {
  const REPLY = [
    '- **5.1 Commit the 12 files?**', '  - **a. Commit the 12 files** (Recommended)', '  - b. Commit and push',
    '- **6.1 File it on me/there?**', '- **7.1 Deploy to production?**',
  ].join('\n')

  test('cases 24 and 60: "yes" grants choice a of every question with no model asked, and one owner line names each grant with its number', async ($, on) => {
    const w = mkChat(on)
    await managerStop($, w, REPLY)
    await prompt($, 'yes')
    expect([held(w, 'ship').sort(), held(w, 'findings'), held(w, 'repos').filter((l) => l.includes('/'))]).toEqual([['commit', ...DEPLOYING], ['file'], ['me/there']])
    expect(w.modelCalls).toHaveLength(0)
    expect(openedLines(w)).toHaveLength(1)
    for (const opened of ['commit (5.1a)', 'file (6.1)', 'create (6.1)', 'deploy (7.1)']) expect(openedLines(w)[0]).toContain(opened)
    expect(openedLines(w)[0]).not.toContain('push')
  })

  test('cases 3 and 75: "yes" to a request beside a question the model reads as ordering nothing grants the request alone, with no model asked at the prompt', async ($, on) => {
    const w = mkChat(on, { reader: () => '{"q1":{"yes":[]}}' })
    await managerStop($, w, '- **5.1 Commit the 12 files?**\n- **6.1 Push the spacing further?**')
    const atStop = w.modelCalls.length
    await prompt($, 'yes')
    expect([held(w, 'ship'), atStop, w.modelCalls.length]).toEqual([['commit'], 1, 1])
  })

  test('case 4: filings on three repos asked at 36.1, 39.1 and 40.1, a long message answering each among lines about other things, and a model that takes 30 seconds: the first two open once each and the third is refused', async ($, on) => {
    const w: any = mkChat(on, {
      reader: (e: any) => w.takes(e, 30_000, readerReply(e, { file: 2, approve: /question (?:36|39)\.1\]/, refuse: /question 40\.1\]/ })),
    })
    await managerStop($, w, [
      '- **36. The retry loop:** it never ends.', '  - **36.1 File it on me/fetcher?**',
      '- **39. The empty page:** a new shop shows none.', '  - **39.1 File it on me/shop?**',
      '- **40. The old theme:** nobody uses it.', '  - **40.1 File it on me/themes?**',
    ].join('\n'))
    await prompt($, [
      'the header still jumps on my phone', '36 yes file them', 'the spacing on the cards is much better',
      '39 yes file it', 'i looked at the export page and it loads fast now', '40 drop it',
    ].join('\n'))
    expect([held(w, 'findings'), held(w, 'repos').sort()]).toEqual([['file', 'file'], ['me/fetcher', 'me/shop']])
  })

  test('case 12: "60 file" on one line and "52 no dont file it" on another, the model naming file among its noes: each filing of item 60 opens', async ($, on) => {
    const w: any = mkChat(on, { reader: (e: any) => readerReply(e, { file: 1, approve: /question 60\./, no: ['file'] }) })
    await managerStop($, w, '- **60. The gaps:** three.\n  - **60.1 File it on me/a?**\n  - **60.2 File it on me/b?**\n  - **60.3 File it on me/c?**')
    await prompt($, '60 file\n52 no dont file it')
    expect([held(w, 'findings'), held(w, 'repos').sort()]).toEqual([['file', 'file', 'file'], ['me/a', 'me/b', 'me/c']])
  })

  for (const earlier of ['I ran the tests and they pass', '## Result', '- fixed the thing']) {
    test(`a turn that said ${JSON.stringify(earlier)} before a final reply opening with a plain question: "yes" grants it with no model asked`, async ($, on) => {
      const w = mkChat(on, { messages: [row.user(), row.say(earlier), row.tool('Read', { file_path: '/x' }), row.result()] })
      await managerStop($, w, 'Want me to commit the 12 files?')
      await prompt($, 'yes')
      expect([held(w, 'ship'), w.modelCalls.length]).toEqual([['commit'], 0])
    })
  }

  // A chat whose model hears a yes to everything in a message that says yes, and in no other, unless `reader` answers it.
  const hearsYes = (e: any) => readerReply(e, /\byes\b/.test(e.prompt.split('\n---\n')[1]) ? { approve: /./ } : {})
  // `typed` submits the owner's message as
  // Claude Code delivers it, the classic event inside prompt.submit's own chain, his message then in the transcript. A
  // message starts a turn, which runs until managerStop. `between` is what happens after he typed it and before it is
  // delivered: the reply the running turn ends on, or a function.
  const mkTyping = ($: any, on: any, reader: (e: any) => any = hearsYes) => {
    const w = mkChat(on, { reader })
    let next: string | (() => Promise<void>) = ''
    on('prompt.submit', async (_: any, e: any) => {
      const between = next
      if (typeof between === 'function') await between()
      else if (between) await managerStop($, w, between)
      await prompt($, e.text)
      w.messages.push(row.user(e.text))
      return { text: e.text }
    })
    w.typed = async (text: string, between: string | (() => Promise<void>) = '') => {
      next = between
      await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
    }
    return w
  }

  for (const text of ['yes', '5.1 yes']) {
    test(`case 76: "${text}" typed over a running turn whose stop then asks to commit grants nothing and the ask waits; the next yes grants it`, async ($, on) => {
      const w = mkTyping($, on)
      await w.typed('hello there')
      await w.typed(text, COMMIT)
      expect(heads(w, 'ship', 4)).toEqual(['ask new 5.1a commit'])
      expect(openedLines(w)).toEqual([])
      await w.typed('yes')
      expect(held(w, 'ship')).toEqual(['commit'])
    })
  }

  test('case 76: a yes typed while the stop\'s model read runs, so after he saw the reply, and delivered once that stop ended: it opens the ask the stop records', async ($, on) => {
    let typing: Promise<void> | undefined
    let stopEnded!: () => void
    const ended = new Promise<void>((done) => { stopEnded = done })
    const w: any = mkTyping($, on, async (e: any) => {
      if (typing) return readerReply(e, { approve: /./ })
      let seen!: () => void
      const typed = new Promise<void>((done) => { seen = done })
      typing = w.typed('yes', async () => { seen(); await ended })
      await typed
      return '{"q1":{"yes":[{"act":"commit"}]}}'
    })
    await w.typed('hello there')
    await managerStop($, w, '- **4.1 Want me to commit the 120 changed files in `shop-web`, without pushing?**')
    stopEnded()
    await typing
    expect(held(w, 'ship')).toEqual(['commit'])
  })

  test('case 76: the hooks module loaded mid-turn, so a yes is the first it hears of that turn: the ask its stop makes waits', async ($, on) => {
    const w = mkTyping($, on)
    await w.typed('yes', COMMIT)
    expect(heads(w, 'ship', 4)).toEqual(['ask new 5.1a commit'])
  })

  for (const [which, first, last] of [['first', COMMIT, 'The tests are green.'], ['last', 'The tests are green.', COMMIT]]) {
    test(`case 76: a yes typed over a turn another hook's stop block continued, its ${which} stop asking to commit: the ask waits`, async ($, on) => {
      const w = mkTyping($, on)
      await w.typed('hello there')
      await w.typed('yes', async () => {
        await managerStop($, w, first)
        await managerStop($, w, last, true)
      })
      expect(heads(w, 'ship', 4)).toEqual(['ask new 5.1a commit'])
    })
  }

  test('case 76: a yes typed over a running turn that asks nothing still answers the ask he had seen before it', async ($, on) => {
    const w = mkTyping($, on)
    await managerStop($, w, COMMIT)
    // The message that starts the running turn, which answers nothing.
    await w.typed('hello there')
    await w.typed('5.1 yes', 'The tests are green.')
    expect(held(w, 'ship')).toEqual(['commit'])
  })

  for (const [when, over] of [['over it too', 'The tests are green.'], ['once it has ended', undefined]] as const) {
    test(`case 90: an ask in reply 1, another message typed over turn 2, then "yes" ${when}, and turn 2's stop asks nothing: reply 1's ask is granted`, async ($, on) => {
      const w = mkTyping($, on)
      await managerStop($, w, COMMIT)
      await w.typed('hello there')
      await w.typed('look at the docs too')
      if (over === undefined) await managerStop($, w, 'The tests are green.')
      await w.typed('yes', over)
      expect(held(w, 'ship')).toEqual(['commit'])
    })
  }

  test('case 90: both messages typed over turn 2 and delivered once it has ended, the yes last: reply 1\'s ask is granted', async ($, on) => {
    const w = mkTyping($, on)
    await managerStop($, w, COMMIT)
    await w.typed('hello there')
    await w.typed('yes', async () => {
      await managerStop($, w, 'The tests are green.')
      await w.typed('look at the docs too')
    })
    expect(held(w, 'ship')).toEqual(['commit'])
  })

  test('case 90: turn 2 started by a task notification, with no message of his before the yes typed over it: reply 1\'s ask is granted', async ($, on) => {
    const w = mkTyping($, on)
    await managerStop($, w, COMMIT)
    const notice = '<task-notification>\n<task-id>b1</task-id>\n<summary>the tests ended</summary>\n</task-notification>'
    await prompt($, notice)
    w.messages.push(row.user(notice))
    await w.typed('yes', 'The tests are green.')
    expect(held(w, 'ship')).toEqual(['commit'])
  })

  test('case 76: a message and then "yes" typed over turn 2, turn 2 asks to deploy and the message\'s own turn asks nothing: the yes opens no deploy', async ($, on) => {
    const w = mkTyping($, on)
    await w.typed('hello there')
    await w.typed('yes', async () => {
      await managerStop($, w, DEPLOY)
      await w.typed('look at the docs too')
      await managerStop($, w, 'The docs say the same.')
    })
    expect(heads(w, 'ship', 4)).toEqual(['ask new 7.1 deploy'])
  })

  test('case 90: the same two messages over a turn whose stop does ask: the yes opens nothing and that ask waits', async ($, on) => {
    const w = mkTyping($, on)
    await w.typed('hello there')
    await w.typed('look at the docs too')
    await w.typed('yes', COMMIT)
    expect(heads(w, 'ship', 4)).toEqual(['ask new 5.1a commit'])
  })

  // A chat with an open commit ask, whose model says yes to it while another event leaves the ask's line as `aged` makes it.
  const readWhile = async ($: any, on: any, aged: (line: string) => string) => {
    const w: any = mkChat(on, {
      reader: (e: any) => {
        w.files.set(PASS_FILES.ship, aged(held(w, 'ship')[0]))
        return readerReply(e, { approve: /question 5\.1/ })
      },
    })
    await managerStop($, w, COMMIT)
    await prompt($, '5.1 yes, and why 12 files?')
    return w
  }

  for (const [how, aged] of [
    ['from new to old', (line: string) => line.replace('ask new 5.1a', 'ask old 5.1a')],
    ['from new to old, its number gone', (line: string) => line.replace('ask new 5.1a', 'ask old -')],
  ] as const) {
    test(`an ask a stop aged ${how} while his yes was read: one commit, the ask gone, and one line saying so`, async ($, on) => {
      const w = await readWhile($, on, aged)
      expect(held(w, 'ship')).toEqual(['commit'])
      expect(openedLines(w)).toHaveLength(1)
      expect(openedLines(w)[0]).toContain('commit')
    })
  }

  test('an ask gone from its pass while his yes was read: the line he is told agrees with what the pass holds', async ($, on) => {
    const w = await readWhile($, on, () => '')
    expect(openedLines(w)).toHaveLength(held(w, 'ship').length)
  })

  test('case 60: a message that approves nothing has no such line', async ($, on) => {
    const w = mkChat(on, { reader: (e: any) => readerReply(e) })
    await managerStop($, w, REPLY)
    await prompt($, 'what does the build say')
    expect(openedLines(w)).toEqual([])
  })

  test('case 54: a yes to a go on a batch is held in the marks pass and hands the feature reminder over', async ($, on) => {
    const w = mkChat(on, { files: { [PASS_FILES.marks]: 'ask new 8.1 go id-two 1 Go on batch 2?' } })
    const ctx = contextOf(await prompt($, 'yes'))
    expect(held(w, 'marks')).toEqual(['go id-two'])
    expect(ctx).toContain('load the workkit:feature skill')
  })

  test('cases 11 and 55: a qa item is asked under its number; "24 looks great" holds its pass and hands the pass reminder over', async ($, on) => {
    const w = mkChat(on, { reader: (e: any) => readerReply(e, { approve: /item 24\]/ }) })
    await managerStop($, w, `- **24. ${issueLink('acme/app', 33)} [qa]: the header overlaps on mobile:** it holds at every width now.`)
    const ctx = contextOf(await prompt($, '24 looks great'))
    expect(held(w, 'marks')).toEqual(['pass acme/app#33'])
    expect(ctx).toContain('the owner passed 1 item(s)')
  })

  test('cases 12 and 56: a yes to each ask nothing locks is held until his next message, over a task notification', async ($, on) => {
    const w = mkChat(on)
    await managerStop($, w, UNLOCKED)
    await prompt($, 'yes')
    const marks = held(w, 'marks').sort()
    expect(marks.map((l) => l.split(' ')[0])).toEqual(['cap', 'enable', 'reply', 'repo', 'site'])
    for (const mark of ['cap batch.maxSize', 'repo me/list', 'reply acme/app#12', 'site -']) expect(marks).toContain(mark)
    expect(marks[1]).toMatch(/^enable \S*repo$/)
    await prompt($, '<task-notification>\n<task-id>b1</task-id>\n<summary>yes</summary>\n</task-notification>')
    expect(held(w, 'marks').sort()).toEqual(marks)
    await prompt($, 'hello there')
    expect([held(w, 'marks'), w.modelCalls.length]).toEqual([[], 0])
  })
})

describe('classic.UserPromptSubmit: his own word for an act, with no ask before it', () => {
  test('case 8: "deploy" alone on its line opens the deploy and every step before it in the ship pass, with no model asked', async ($, on) => {
    const w = mkChat(on)
    await prompt($, 'deploy')
    expect([held(w, 'ship').sort(), w.modelCalls.length]).toEqual([DEPLOYING, 0])
  })

  test('his no to a deploy reaches the ship pass: a yes to a ship without it, "ship" beside a no no model read, and a later no to it, each leave ship:no-deploy', async ($, on) => {
    const w = mkChat(on)
    await managerStop($, w, '- **4.1 Ship it without the deploy?**')
    await prompt($, 'yes')
    expect(held(w, 'ship')).toEqual(['ship:no-deploy'])
    await prompt($, "ship\nbut don't deploy")
    expect(held(w, 'ship')).toEqual(['ship:no-deploy'])
    await prompt($, 'ship')
    expect(held(w, 'ship')).toEqual(['ship'])
    await prompt($, "actually don't deploy")
    expect(held(w, 'ship')).toEqual(['ship:no-deploy'])
  })
})

describe('WORKKIT_HOOKS_OFF=1: his words still recorded, for the deploy check no switch stands aside', () => {
  const OFF = { env: { WORKKIT_HOOKS_OFF: '1' } }

  test('case 33: "deploy" alone opens the deploy grant in the ship pass, with no model asked and no hooks-log line', async ($, on) => {
    const w = mkChat(on, OFF)
    await prompt($, 'deploy')
    expect([held(w, 'ship').sort(), w.modelCalls.length, hooksLog(w)]).toEqual([DEPLOYING, 0, []])
  })

  test('case 33: a first owner message leaves the empty ship pass, a reply asking to deploy records its ask, and his "yes" opens it', async ($, on) => {
    const w = mkWorld(on, { ...OFF, messages: [row.user()] })
    await prompt($, 'hello there')
    expect(w.files.get(PASS_FILES.ship)).toBe('')
    await managerStop($, w, DEPLOY)
    expect(heads(w, 'ship', 4)).toEqual(['ask new 7.1 deploy'])
    await prompt($, 'yes')
    expect(held(w, 'ship').sort()).toEqual(DEPLOYING)
  })
})

describe('a stop that still reads, with what he does meanwhile', () => {
  // 7.1 is the plain match's, 8.1 the model's.
  const TWO = '- **7.1 Commit the 9 files?**\n- **8.1 Deploy the new header and leave the old footer?**'
  const DEPLOYS = '{"q1":{"yes":[{"act":"deploy"}]}}'
  const ownerLines = (w: any) => w.logs.filter((l: string) => l.startsWith('safety:owner-pass:'))
  /** A waiting prompt's pause of a second, as the world ran it. */
  const isWait = ({ argv }: any) => argv[2] === 'setTimeout(() => {}, 1000)'
  /** Resolves once `list`, the world's `calls` or `logs`, takes an entry `isIt` holds for. */
  const taken = (list: any[], isIt: (entry: any) => boolean) => new Promise<void>((done) => {
    const push = list.push.bind(list)
    Object.defineProperty(list, 'push', { value: (...entries: any[]) => { if (entries.some(isIt)) done(); return push(...entries) } })
  })

  /** The world once he sent `message` while the stop on TWO still read 8.1, the model answering in the prompt's first pause. */
  const sentMeanwhile = async ($: any, on: any, message: string, opts: any = {}) => {
    let sent: Promise<any> | undefined
    const w: any = mkChat(on, {
      ...opts,
      reader: async (e: any) => {
        if (sent) return readerReply(e)
        const waits = taken(w.calls, isWait)
        sent = prompt($, message)
        await Promise.race([waits, sent])
        return DEPLOYS
      },
    })
    await managerStop($, w, TWO)
    return { w, r: await sent }
  }

  for (const [message, grants, left] of [
    ['7.1 yes', ['commit'], ['ask new 8.1 deploy']], ['8.1 yes', DEPLOYING, ['ask new 7.1 commit']], ['yes', ['commit', ...DEPLOYING], []],
  ] as const) {
    test(`case 10: "${message}" sent while the stop still reads 8.1 opens what it opens after it`, async ($, on) => {
      const { w } = await sentMeanwhile($, on, message)
      expect(held(w, 'ship').filter((l) => !l.startsWith('ask ')).sort()).toEqual([...grants])
      expect(heads(w, 'ship', 4).filter((l) => l.startsWith('ask '))).toEqual([...left])
    })
  }

  for (const [act, at, question] of [['commit', '7.1', 'Commit the 9 files?'], ['deploy', '8.1', 'Deploy to production?'], ['ship', '9.1', 'Ship it?']]) {
    test(`case 19: "${at} yes, and why did it fail?" and then "${at} no", both sent while the stop still reads: his last word wins, and no ${act} is open`, async ($, on) => {
      const sent: Promise<any>[] = []
      const w: any = mkChat(on, {
        reader: async (e: any) => {
          if (sent.length === 0) {
            const waits = taken(w.calls, isWait)
            sent.push(prompt($, `${at} yes, and why did it fail?`), prompt($, `${at} no`))
            await waits
            return '{"q1":{"yes":[]}}'
          }
          return readerReply(e, e.prompt.includes('why did it fail') ? { approve: new RegExp(`\\[question ${at}\\]`) } : { refuse: new RegExp(`\\[question ${at}, already given\\]`) })
        },
      })
      await managerStop($, w, `- **${at} ${question}**\n- **6.1 Push the spacing further?**`)
      await Promise.all(sent)
      expect(openedLines(w)).toHaveLength(1)
      expect(held(w, 'ship')).toEqual([])
    })
  }

  test('case 10: that message carries the stop\'s notes', async ($, on) => {
    const { r } = await sentMeanwhile($, on, 'hello there', { files: planFile(REPO, planBatch({ id: 'b1', issues: [planIssue(1, 'building')] })) })
    expect(contextOf(r)).toContain('at your last stop')
  })

  test('case 10: a hand-back that arrives while the stop still reads waits for nothing', async ($, on) => {
    const w: any = mkChat(on, { reader: async () => { await prompt($, '<task-notification>\n<task-id>a1</task-id>\n</task-notification>'); return DEPLOYS } })
    await managerStop($, w, TWO)
    expect(w.calls.filter(isWait)).toHaveLength(0)
  })

  /** A world whose model never answers, his interrupt coming while it runs; `told` resolves at the first owner line of the kit's. */
  const mkInterrupted = (on: any) => {
    const w: any = mkChat(on, { files: { [INTERRUPTING]: '' }, reader: () => { w.files.delete(INTERRUPTING); return new Promise(() => {}) } })
    w.told = taken(w.logs, (line) => line.startsWith('safety:owner-pass:'))
    return w
  }

  test('case 11: his interrupt while the stop still reads: 7.1 stays recorded and "7.1 yes" opens it, no further try, and one line names 8.1 and the word that opens it', { plugins: [INTERRUPTS_STOP] }, async ($, on) => {
    const w = mkInterrupted(on)
    await managerStop($, w, TWO)
    await w.told
    expect(heads(w, 'ship', 4)).toEqual(['ask new 7.1 commit'])
    expect(w.modelCalls).toHaveLength(1)
    await prompt($, '7.1 yes')
    expect(held(w, 'ship')).toEqual(['commit'])
    const lines = ownerLines(w).filter((l: string) => !openedLines(w).includes(l))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('8.1 "Deploy the new header and leave the old footer?" ("deploy" alone')
  })

  test('his interrupt while his message is read: no further try, nothing opens, the ask waits, and one line says so', { plugins: [INTERRUPTS_PROMPT] }, async ($, on) => {
    const w = mkInterrupted(on)
    await managerStop($, w, COMMIT)
    await prompt($, '5.1 yes, and why 12 files?')
    await w.told
    expect([heads(w, 'ship', 4), w.modelCalls.length]).toEqual([['ask new 5.1a commit'], 1])
    expect(ownerLines(w)).toHaveLength(1)
  })
})

describe('classic.UserPromptSubmit: every yes and every order of one message counts', () => {
  test('case 22: a yes to one filing on a repo and a second new issue ordered there in words open two there', async ($, on) => {
    const reader = (e: any) => readerReply(e, { approve: /\[question 9\.1\b/, file: 2, repos: ['omega'] } as any)
    const w = mkChat(on, { files: rostered('omega'), reader })
    await managerStop($, w, '- **9.1 File it on omega?**')
    await prompt($, '9 yes file\nand the listener should be an omega issue too')
    expect([held(w, 'findings'), held(w, 'repos')]).toEqual([['file', 'file'], ['acme/omega', 'acme/omega']])
  })

  test('case 22: a yes and an order on one repo are two grants he can take back: a no to both leaves none', async ($, on) => {
    const reader = (e: any) => readerReply(e, e.prompt.includes('9 yes') ? { approve: /\[question 9\.1\b/, repos: ['omega'] } as any : { refuse: /acme\/omega/ })
    const w = mkChat(on, { files: rostered('omega'), reader })
    await managerStop($, w, '- **9.1 File it on omega?**')
    await prompt($, '9 yes file\nand the listener should be an omega issue too')
    expect(held(w, 'repos')).toEqual(['acme/omega', 'acme/omega'])
    await prompt($, 'actually no omega issues')
    expect(held(w, 'repos')).toEqual([])
  })

  test('case 22: a yes to three issues on a repo and a fourth ordered there: a no to the fourth alone leaves the three', async ($, on) => {
    const reader = (e: any) => readerReply(e, e.prompt.includes('9 yes') ? { approve: /\[question 9\.1\b/, repos: ['omega'] } as any : { refuse: /acme\/omega, not used yet/ })
    const w = mkChat(on, { files: rostered('omega'), reader })
    await managerStop($, w, '- **9.1 File 3 issues on omega?**')
    await prompt($, '9 yes file\nand the listener should be an omega issue too')
    expect(held(w, 'repos')).toEqual(Array(4).fill('acme/omega'))
    await prompt($, 'not the listener one, skip that')
    expect(held(w, 'repos')).toEqual(Array(3).fill('acme/omega'))
  })

  test('case 24: asks at 11.1 and 18.1, then two replies of answers numbered 1 to 3: "11 yes, 18 yes" opens both, no model asked', async ($, on) => {
    const w = mkChat(on)
    await managerStop($, w, '- **11.1 File it on me/there?**\n- **18.1 Push the commit?**')
    for (let i = 0; i < 2; i++) await managerStop($, w, '- **1. Is it green?** Yes.\n- **2. Which one?** The first.\n- **3. Since when?** Today.')
    await prompt($, '11 yes, 18 yes')
    expect([held(w, 'findings'), held(w, 'repos').filter((l) => l.includes('/')), held(w, 'ship'), w.modelCalls.length]).toEqual([['file'], ['me/there'], ['push'], 0])
  })
})

// Outside a stop Claude Code hands his second message on once the first one's turn is over, or, after his interrupt, right
// behind it.
describe('classic.UserPromptSubmit: a yes he takes back by its number', () => {
  /** A chat whose commit ask at 7.1 he said yes to, the model refusing what `refuse` matches of any later message. */
  const yesAt71 = async ($: any, on: any, refuse: RegExp) => {
    const w = mkChat(on, { reader: (e: any) => readerReply(e, e.prompt.includes('7.1 yes') ? { approve: /\[question 7\.1\]/ } : { refuse }) })
    await managerStop($, w, '- **7.1 Commit the 9 files?**')
    await prompt($, '7.1 yes, and why 9 files?')
    expect(held(w, 'ship')).toEqual(['commit'])
    return w
  }

  for (const [when, reply] of [['once the turn of the first is over', 'The loader took three of them.'], ['right behind the first, no turn between', null]] as const) {
    test(`case 19: "7.1 yes, and why 9 files?" and then "7.1 no", handed on ${when}: the model finds the yes under its number, and no commit is open`, async ($, on) => {
      const w = await yesAt71($, on, /\[question 7\.1, already given\]/)
      if (reply !== null) await managerStop($, w, reply)
      await prompt($, '7.1 no')
      expect(held(w, 'ship')).toEqual([])
    })
  }

  test('a yes keeps its number only until a newer reply asks something of its own: a no to that reply\'s 7.1 takes the push alone', async ($, on) => {
    const w = await yesAt71($, on, /\[question 7\.1\b/)
    await managerStop($, w, '- **7.1 Push it?**')
    await prompt($, '7.1 no, and why now?')
    expect(held(w, 'ship')).toEqual(['commit'])
  })

  test('and past a newer reply whose items have other numbers: "7.1 no" after answers numbered 1 to 3 takes the commit back', async ($, on) => {
    const w = await yesAt71($, on, /\[question 7\.1, already given\]/)
    await managerStop($, w, '- **1. Is it green?** Yes.\n- **2. Which one?** The first.\n- **3. Since when?** Today.')
    await prompt($, '7.1 no')
    expect(held(w, 'ship')).toEqual([])
  })

  test('nor past a newer reply that has a 7.1 of its own, one the kit records nothing of too: a no to it leaves the commit', async ($, on) => {
    const w = await yesAt71($, on, /\[question 7\.1\b/)
    await managerStop($, w, '- **7.1 Should the header be blue?**')
    await prompt($, '7.1 no')
    expect(held(w, 'ship')).toEqual(['commit'])
  })

  for (const act of ['commit', 'ship']) {
    test(`"wait no" right after a yes to a closing question with no number takes the ${act} back`, async ($, on) => {
      const w = mkChat(on, { reader: (e: any) => readerReply(e, { refuse: /already gave permission/ }) })
      await managerStop($, w, `Everything is green. Want me to ${act} it?`)
      await prompt($, 'yes')
      expect(held(w, 'ship')).toEqual([act])
      await prompt($, 'wait no')
      expect(held(w, 'ship')).toEqual([])
    })
  }
})

describe('classic.UserPromptSubmit: what the agent is told of its asks', () => {
  /** The prompt's context entries that hold `words`. */
  const entries = (r: any, words: string) => (r.additionalContext ?? []).filter((c: string) => c.includes(words))

  test('case 59: an open ask is named as waiting, with its words', async ($, on) => {
    const w = mkChat(on, { reader: (e: any) => readerReply(e) })
    await managerStop($, w, COMMIT)
    const told = entries(await prompt($, 'what does the build say'), 'Commit the 12 files?')
    expect(told).toHaveLength(1)
    expect(told[0]).toMatch(/wait/i)
  })

  test('case 59: a yes is named as not used yet, one to a new repo as ending at his next message', async ($, on) => {
    const w = mkChat(on)
    await managerStop($, w, `${COMMIT}\n- **6.1 Create the private repo me/list?**`)
    const [told, ...more] = entries(await prompt($, 'yes'), 'me/list')
    expect(more).toEqual([])
    for (const said of [/git commit/, /not used|unused|nothing used/i, /next message/i]) expect(told).toMatch(said)
  })

  for (const [n, asked, form] of [['43', 'File it on me/there?', FORM], ['44', 'Open a pull request on me/there?', []]] as const) {
    test(`issue form case ${n}: "yes" to "${asked}" hands over ${form.length > 0 ? 'the form to fill in, once' : 'no form'}`, async ($, on) => {
      const w = mkChat(on, { model: MODELS.haiku })
      await managerStop($, w, `- **6.1 ${asked}**`)
      const told = await prompt($, 'yes')
      expect(held(w, 'repos')).toEqual(['me/there'])
      expect(formIn(contextOf(told))).toEqual([...form])
    })
  }

  const COMMITTING = 'make a git commit'
  const QA = `- **24. ${issueLink('acme/app', 33)} [qa]: the header overlaps on mobile:** it holds at every width now.`

  for (const [what, yes, told] of [['a commit', 'commit', COMMITTING], ['a push', 'push', 'git push']]) {
    test(`asked again, case 1: a yes to ${what} is told at each later message as never to be asked for again, until something used it`, async ($, on) => {
      const w = mkChat(on, { model: MODELS.haiku, files: { ...heldFolder(REPO), [PASS_FILES.ship]: yes }, reader: (e: any) => readerReply(e) })
      for (let i = 0; i < 2; i++) {
        const [entry, ...more] = entries(await prompt($, 'the header looks good now'), told)
        expect(more).toEqual([])
        expect(entry).toMatch(/He said yes earlier.*Never ask him for any of these again/)
      }
      w.files.set(PASS_FILES.ship, `used 4242-Sun_Dec_20_09:14:03_2026 - ${yes}`)
      expect(contextOf(await prompt($, 'the footer too'))).toBe('')
    })
  }

  test('asked again, case 1: a ship he gave is not told at a later message, since the run that uses it holds it to its end', async ($, on) => {
    mkChat(on, { model: MODELS.haiku, files: { ...heldFolder(REPO), [PASS_FILES.ship]: 'ship' }, reader: (e: any) => readerReply(e) })
    expect(contextOf(await prompt($, 'the header looks good now'))).toBe('')
  })

  test('a yes that waits, case g: the entry of "298 Yes, after we\'re done." holds the yes and has its step done first, and so does a later message\'s line of the yeses nothing used yet', async ($, on) => {
    const w = mkChat(on, { model: MODELS.haiku, files: heldFolder(REPO), reader: (e: any) => readerReply(e, { approve: /\[question 298\.1\]/ }) })
    await managerStop($, w, '- **298.1 Commit the 12 files?**')
    for (const message of ["298 Yes, after we're done.", 'the header looks good now']) {
      const [entry] = entries(await prompt($, message), COMMITTING)
      expect(entry).toMatch(/\bstep\b[^.]*\bdone\b/)
    }
  })

  test('asked again, case 2: a check he has not answered is told at each later message, alone or beside another ask, until he answers it', async ($, on) => {
    const w = mkChat(on, { model: MODELS.haiku, files: heldFolder(REPO), reader: (e: any) => readerReply(e) })
    await managerStop($, w, QA)
    for (let i = 0; i < 2; i++) {
      const [entry] = entries(await prompt($, 'what does the build say'), 'Still waiting for his answer')
      expect(entry).toContain('acme/app#33')
      expect(entry).toContain('Put each to him again')
    }
    await managerStop($, w, COMMIT)
    const [beside] = entries(await prompt($, 'what does the build say'), 'Still waiting for his answer')
    expect(beside).toContain('Commit the 12 files?')
    expect(beside).toContain('acme/app#33')
    const [, waiting] = contextOf(await prompt($, '24 pass')).split('Still waiting for his answer')
    expect(waiting).toContain('Commit the 12 files?')
    expect(waiting).not.toContain('acme/app#33')
  })

  test('asked again, case 3: a message no model could read leaves each ask to be put to him, the check too', async ($, on) => {
    const w = mkChat(on, { files: heldFolder(REPO) })
    await managerStop($, w, `${QA}\n${COMMIT}`)
    const [entry] = entries(await prompt($, '24 is fine by me and so is the other one'), 'No model could read his message')
    expect(entry).toContain('Commit the 12 files?')
    expect(entry).toContain('acme/app#33')
  })

  test('case 59: nothing open and nothing answered: no entry', async ($, on) => {
    mkChat(on, { model: MODELS.haiku, files: heldFolder(REPO) })
    expect(contextOf(await prompt($, 'hello there'))).toBe('')
  })

  // How the prompt's context says to run the deploy, each command it names once: the ship skill's one call, or the script.
  const SKILL = ['`workkit ship deploy`']
  const SCRIPT = ['`npm run deploy`', '`npm run release`']
  const named = (r: any) => [...new Set(contextOf(r).match(/`(?:npm run|npx|workkit ship)\b[^`]*`/g) ?? [])].sort()
  /** A chat whose prompt carries no entry but the asks', its model answering nothing but what `says` gives. */
  const mkQuiet = (on: any, { files = {}, says = {} }: any = {}) => mkChat(on, { model: MODELS.haiku, files: { ...heldFolder(REPO), ...files }, reader: (e: any) => readerReply(e, says) })

  for (const [what, asked, message] of [['his own "deploy"', '', 'deploy'], ['his yes to a question that asks for one', DEPLOY, 'yes']]) {
    test(`case 28: ${what}: its entry and each later message's send the agent to the ship skill with workkit ship deploy, until a deploy used the word`, async ($, on) => {
      const w = mkQuiet(on)
      if (asked) await managerStop($, w, asked)
      const told = await prompt($, message)
      expect(contextOf(told)).toContain('workkit:ship skill')
      expect([named(told), named(await prompt($, 'the header looks good now'))]).toEqual([SKILL, SKILL])
      w.files.set(PASS_FILES.ship, 'ship:no-deploy\nused 4242-Sun_Dec_20_09:14:03_2026 - deploy')
      expect(named(await prompt($, 'the footer too'))).toEqual([])
    })
  }

  test('case 29: "deploy, but don\'t push", which holds the deploy alone: the entry names the repo\'s own deploy script instead', async ($, on) => {
    const w = mkQuiet(on, { says: { deploy: 'go', no: ['push'] } })
    const told = await prompt($, "deploy, but don't push")
    expect([held(w, 'ship'), named(told)]).toEqual([['deploy'], SCRIPT])
  })

  test('case 29: a ship that ended with its deploy still open: the entry names the repo\'s own deploy script instead', async ($, on) => {
    mkQuiet(on, { files: { [PASS_FILES.ship]: `ship:no-deploy\nshipped ${REPO}\ndeploy` } })
    expect(named(await prompt($, 'the header looks good now'))).toEqual(SCRIPT)
  })

  for (const [what, asked, message] of [['his "ship" alone', '', 'ship'], ['his "commit" alone', '', 'commit'], ['a deploy question he has not answered', DEPLOY, 'what does the build say']]) {
    test(`case 30: ${what}: the entry names no command`, async ($, on) => {
      const w = mkQuiet(on)
      if (asked) await managerStop($, w, asked)
      const told = await prompt($, message)
      expect([contextOf(told).includes('Deploy to production?'), named(told)]).toEqual([asked !== '', []])
    })
  }
})
