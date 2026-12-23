// engine.create through the hooks module: the kit adds the workkit noun to $, so a plugin that depends
// on the kit calls its marker helpers. A test's own $ carries only the engine's event nouns, so the noun
// is called from a consumer plugin's $, seated above the kit. Each method's own rows: test/hooks/markers.test.js, and
// test/hooks/checkpoint.test.js for ownerOrigin, ownerPrompt and unwrapped.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, REPO, SID } from '../lib/mod-world.ts'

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

const WORK_MARKER = '/home/tester/.workkit/markers/claude-work/sess_wire'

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
})
