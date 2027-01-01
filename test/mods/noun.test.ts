// engine.create through the hooks module: the kit adds the workkit noun to $, so a plugin that depends
// on the kit calls its marker helpers. A test's own $ carries only the engine's event nouns, so the noun
// is called from a consumer plugin's $, seated above the kit. Each method's own rows: test/hooks/markers.test.js, and
// test/hooks/checkpoint.test.js for ownerOrigin, ownerPrompt and unwrapped.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, HOME, REPO, SID } from '../lib/mod-world.ts'

// A plugin beside the kit: its session start answers what $.workkit.workMarkerPath answered, without
// passing on, so the kit's own session start never runs. Each consumer spells its call in full, its
// env included, since the engine runs a plugin from its own text and refuses $.workkit used as a value.
const CONSUMER = {
  name: 'consumer',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => {
      const place = { sessionId: 'sess-wire', env: { HOME: '/home/tester' }, platform: 'linux' }
      return { additionalContext: [await $.workkit.workMarkerPath(place)] }
    })
  },
}

// The same plugin handing over a moved machine folder.
const MOVED_CONSUMER = {
  name: 'consumer',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => {
      const place = { sessionId: 'sess-wire', env: { HOME: '/home/tester', WORKKIT_USER_DIR: '/w/moved' }, platform: 'linux' }
      return { additionalContext: [await $.workkit.workMarkerPath(place)] }
    })
  },
}

// The same plugin handing over the retired name for it.
const RETIRED_CONSUMER = {
  name: 'consumer',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => {
      const place = { sessionId: 'sess-wire', env: { HOME: '/home/tester', WORKFLOW_HOME: '/w/moved' }, platform: 'linux' }
      return { additionalContext: [await $.workkit.workMarkerPath(place)] }
    })
  },
}

// The same plugin answering what $.workkit.sessionFile answered for a work folder.
const SESSION_READER = {
  name: 'consumer',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => ({ additionalContext: [await $.workkit.sessionFile({ folder: '/r/.workkit/state/harness' })] }))
  },
}

// The same plugin asking the kit's rules its own hooks read, each answer plain data, all of them as one JSON text.
const RULE_READER = {
  name: 'consumer',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => {
      const writes = await $.workkit.writesOf({ words: ['bash', '-c', 'workkit issue create me/app; git push'] })
      const answers = [
        await $.workkit.orderCovers({ held: 'deploy', words: ['workkit', 'ship', 'deploy'] }),
        writes.map((write: { kind: string }) => write.kind),
        await $.workkit.buildingIssues({ text: '[{"number":5,"labels":[{"name":"status:building"}],"body":"b5"}]' }),
        await $.workkit.ownerPrompt({ text: 'ship it', origin: null }),
        await $.workkit.unwrapped({ text: 'ok\n<notes>x</notes>' }),
        await $.workkit.codeFamily({ path: 'tools/run.py' }),
      ]
      return { additionalContext: [JSON.stringify(answers)] }
    })
  },
}

// A plugin of the kit's own tier, since one seated above it reaches no hook of the kit's, having it run a program: the
// stream read to its end, then the run it answers.
const RUNNER = {
  name: 'consumer',
  tier: 'user' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => {
      const child = $.workkit.runBeside({ argv: ['git', 'rev-parse', '--show-toplevel'], cwd: '/w/repo', timeoutMs: 120000 })
      for await (const _ of child);
      return { additionalContext: [JSON.stringify(await child.result)] }
    })
  },
}

// A plugin of that same tier putting holds on the list of what keeps the computer awake, or letting them go: a case's
// file says which, and its one answer is the method's, or what the call rejected with.
const HOLDER = {
  name: 'consumer',
  tier: 'user' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => {
      const { holds, ids } = JSON.parse(await $.fs.read('/w/ask.json'))
      const asked = holds ? $.workkit.holdAwake({ holds }) : $.workkit.letSleep({ ids })
      const answer = await asked.catch((err: Error) => ({ rejected: err.message }))
      return { additionalContext: [JSON.stringify(answer ?? null)] }
    })
  },
}

// The ask's program beneath the kit, run either way, its answer the ask that could not hold: words only it says.
const REFUSING_ASK = {
  name: 'refusing-ask',
  tier: 'append' as const,
  register(on: any) {
    const isAsk = (e: any) => e.argv.some((word: string) => word.endsWith('/awake/awake.js'))
    const said = '{"held":false,"isSupported":true,"why":"the list cannot be written"}\n'
    on('process.run', async (_: any, e: any, next: any) => {
      const ran = await next(e)
      return isAsk(e) ? { value: { ...ran.value, exitCode: 0, stdout: said, stderr: '' } } : ran
    })
    on('process.spawn', async function* (_: any, e: any, next: any) {
      if (!isAsk(e)) return yield* next(e)
      for await (const _piece of next(e));
      yield { stream: 'stdout', text: said }
      return { value: { code: 0, signal: null } }
    })
  },
}

const WORK_MARKER = '/home/tester/.workkit/markers/claude-work/sess_wire'

const AWAKE = `${HOME}/.workkit/awake`
const holdPath = (id: string) => `${AWAKE}/holds/${id}.json`

// A chat's hold and its scheduled wake's.
const CHAT = { id: 'claude-1', what: 'Claude chat in repo', quiet: { paths: ['/w/chat.jsonl'], minutes: 120 }, screen: true }
const WAKE = { id: 'claude-1-7', what: "A chat's scheduled wake", until: Date.now() + 900_000 }

/** The files of a list holding `holds`, a running manager's record beside them, and `ask`, what the holder asks. */
const listOf = (holds: any[], ask: any) => ({
  '/w/ask.json': JSON.stringify(ask),
  [`${AWAKE}/manager.json`]: '{}\n',
  ...Object.fromEntries(holds.map((hold) => [holdPath(hold.id), `${JSON.stringify({ ...hold, owner: '4242-87211', since: Date.now() - 60_000 })}\n`])),
})

const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO })

// The consumer's one answer.
const answers = async ($: any, want: string) => {
  const [answer] = (await start($)).additionalContext
  expect(answer).toBe(want)
}

describe('engine.create: the $.workkit noun', () => {
  test('$.workkit is on a consumer\'s $, and workMarkerPath answers the session\'s work marker across the engine as plain data', { plugins: [CONSUMER] }, async ($, on) => {
    mkWorld(on)
    await answers($, WORK_MARKER)
  })

  test('given WORKKIT_HOOKS_OFF=1, $.workkit is still on $', { plugins: [CONSUMER] }, async ($, on) => {
    mkWorld(on, { env: { WORKKIT_HOOKS_OFF: '1' } })
    await answers($, WORK_MARKER)
  })

  test('given WORKKIT_USER_DIR in the env handed over, the marker path is under it', { plugins: [MOVED_CONSUMER] }, async ($, on) => {
    mkWorld(on)
    await answers($, '/w/moved/markers/claude-work/sess_wire')
  })

  test('given the retired WORKFLOW_HOME in the env handed over, the marker path stays under HOME', { plugins: [RETIRED_CONSUMER] }, async ($, on) => {
    mkWorld(on)
    await answers($, WORK_MARKER)
  })

  test('sessionFile answers a work folder\'s session.md', { plugins: [SESSION_READER] }, async ($, on) => {
    mkWorld(on)
    await answers($, '/r/.workkit/state/harness/session.md')
  })

  test('the rules a consumer\'s hooks ask (orderCovers, writesOf, buildingIssues, ownerPrompt, unwrapped, codeFamily) answer across the engine as plain data', { plugins: [RULE_READER] }, async ($, on) => {
    mkWorld(on)
    await answers($, JSON.stringify([true, ['record', 'write'], [{ number: 5, body: 'b5' }], true, 'ok\n', 'hash']))
  })

  for (const [what, env] of [['', {}], [', under WORKKIT_HOOKS_OFF=1 too', { WORKKIT_HOOKS_OFF: '1' }]] as const) {
    test(`runBeside runs a consumer's program in its folder and answers its run, with no $.process.run going, which would hold his next message back${what}`, { plugins: [RUNNER] }, async ($, on) => {
      const going: number[] = []
      const w: any = mkWorld(on, { env, holds: (argv: any) => { if (Array.isArray(argv)) going.push(w.runsGoing.length) } })
      await answers($, JSON.stringify({ exitCode: 0, stdout: `${REPO}\n`, stderr: '' }))
      expect(going).toEqual([0])
    })
  }

  test('a program past the consumer\'s own limit is ended there and answered as a run that did not finish', { plugins: [RUNNER] }, async ($, on) => {
    const w = mkWorld(on, { runTakes: () => Infinity })
    await answers($, JSON.stringify({ exitCode: 1, stdout: '', stderr: 'git was still running after 120000ms', isStarted: false }))
    expect(w.elapsed()).toBe(120_000)
  })
})

describe('engine.create: $.workkit.holdAwake and $.workkit.letSleep', () => {
  // The manager of `w` gave its last sign of life `ms` ago.
  const beat = (w: any, ms: number) => w.mtimes.set(`${AWAKE}/manager.json`, w.now - ms)

  test('case 29: holds that stand under a manager alive a second ago are answered held, with no program started', { plugins: [HOLDER] }, async ($, on) => {
    const w = mkWorld(on, { files: listOf([CHAT, WAKE], { holds: [CHAT, WAKE] }) })
    beat(w, 1000)
    const { held, isSupported } = JSON.parse((await start($)).additionalContext[0])
    expect({ held, isSupported }).toEqual({ held: true, isSupported: true })
    expect(w.calls).toEqual([])
  })

  for (const [given, listed, silentMs] of [
    ['one of two holds is not on the list', [CHAT], 1000],
    ['both stand and the manager was last alive 31 seconds ago', [CHAT, WAKE], 31_000],
  ] as const) {
    test(`case 29: given ${given}, awake.js hold --json runs once with both holds, and its answer is the method's`, { plugins: [HOLDER, REFUSING_ASK] }, async ($, on) => {
      const w = mkWorld(on, { files: listOf([...listed], { holds: [CHAT, WAKE] }) })
      beat(w, silentMs)
      const answer = JSON.parse((await start($)).additionalContext[0])
      expect(w.calls).toHaveLength(1)
      const [program, ...words] = w.calls[0].argv.slice(1)
      expect(program).toMatch(/\/workflow\/awake\/awake\.js$/)
      expect([...words.slice(0, 2), JSON.parse(words[2])]).toEqual(['hold', '--json', { holds: [CHAT, WAKE] }])
      expect(answer).toEqual({ held: false, isSupported: true, why: 'the list cannot be written' })
    })
  }

  test('case 30: letSleep empties the file of the hold it names and writes nothing else, none for a hold that is not there, with no program started', { plugins: [HOLDER] }, async ($, on) => {
    const w = mkWorld(on, { files: listOf([CHAT, WAKE], { ids: [CHAT.id, 'claude-gone'] }) })
    beat(w, 1000)
    await start($)
    expect(w.files.get(holdPath(CHAT.id))).toBe('')
    const written = w.fsOps.filter((o: any) => o.op === 'write' && o.path.startsWith(`${AWAKE}/`)).map((o: any) => o.path)
    expect(written).toEqual([holdPath(CHAT.id)])
    expect(w.calls).toEqual([])
  })

  test('letSleep of a hold whose file cannot be written rejects with the reason', { plugins: [HOLDER] }, async ($, on) => {
    mkWorld(on, { files: listOf([CHAT], { ids: [CHAT.id] }), unwritable: [`${AWAKE}/holds`] })
    const answer = JSON.parse((await start($)).additionalContext[0])
    expect(answer?.rejected).toMatch(/EACCES: permission denied/)
  })

  test('holdAwake whose program cannot start answers not held, with why', { plugins: [HOLDER] }, async ($, on) => {
    mkWorld(on, { files: listOf([], { holds: [CHAT] }), absent: ['node'] })
    const answer = JSON.parse((await start($)).additionalContext[0])
    expect(answer?.held).toBe(false)
    expect(answer?.why).toMatch(/ENOENT/)
  })
})
