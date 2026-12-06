// engine.create through the hooks module: the kit adds the workkit noun to $, so a plugin that depends
// on the kit calls its marker helpers. A test's own $ carries only the engine's event nouns, so the noun
// is called from a consumer plugin's $, seated above the kit. Each method's own rows: test/hooks/markers.test.js.

import { test, expect, describe } from 'claude-code/testing'
import { mkWorld, REPO, SID } from '../lib/mod-world.ts'

// A plugin beside the kit: its session start answers what $.workkit.batchHomePath answered, without
// passing on, so the kit's own session start never runs.
const CONSUMER = {
  name: 'consumer',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.SessionStart', async ($: any) => {
      const place = { sessionId: 'sess-wire', env: { HOME: '/home/tester' }, platform: 'linux' }
      return { additionalContext: [await $.workkit.batchHomePath(place)] }
    })
  },
}

const BATCH_HOME = '/home/tester/.workkit/markers/claude-batch-home/sess_wire'

const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, cwd: REPO })

// The consumer's answer: the batch home's path.
const answers = async ($: any) => {
  const [home] = (await start($)).additionalContext
  expect(home).toBe(BATCH_HOME)
}

describe('engine.create: the $.workkit noun', () => {
  test('$.workkit is on a consumer\'s $, and batchHomePath answers the batch home across the engine as plain data', { plugins: [CONSUMER] }, async ($, on) => {
    mkWorld(on)
    await answers($)
  })

  test('given HOOK_DISABLE=1, $.workkit is still on $', { plugins: [CONSUMER] }, async ($, on) => {
    mkWorld(on, { env: { HOOK_DISABLE: '1' } })
    await answers($)
  })
})
