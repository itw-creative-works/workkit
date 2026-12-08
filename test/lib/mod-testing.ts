// The wiring suites' one door to claude-code/testing: every test runs under TEST_WAIT,
// never the testing kit's own 5 s, so load alone fails no test that is right and a hang
// still fails, naming itself. test/scripts/mod-testing.test.js holds that no other file imports it.
import { test as kitTest, expect, describe, mock } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import { TEST_WAIT } from './mod-fixtures.mjs'

export { expect, describe, mock }

/**
 * The testing kit's `test`, its limit TEST_WAIT unless the case's own options name one.
 * @param name - The test's name.
 * @param options - The case's options (`plugins` and the rest), or its body when it has none.
 * @param body - The test's body, `($, on)` as the kit hands it, when options come first.
 */
export const test = (name: string, options: Record<string, unknown> | TestBody, body?: TestBody) => (
  typeof options === 'function'
    ? kitTest(name, { timeoutMs: TEST_WAIT }, options)
    : kitTest(name, { timeoutMs: TEST_WAIT, ...options }, body)
)
