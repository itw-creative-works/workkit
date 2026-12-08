// classic.PostToolUse (Write) through the hooks module, where $.process.run answers a read whose
// output the engine cut (isStdoutTruncated): board-guard's index-copy read is a failed run, never
// the cut text judged as the whole file.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, REPO, SID } from '../lib/mod-world.ts'

const write = ($: any, filePath: string) => $.classic.PostToolUse({
  tool_name: 'Write',
  tool_input: { file_path: filePath, content: '' },
  tool_response: {},
  tool_use_id: 'toolu_1',
  session_id: SID,
  cwd: REPO,
})

const BULLETS_ON = JSON.stringify({ enabled: true, docs: { bullets: true } })
const prose = (n: number) => ['# Notes', ...Array.from({ length: n }, (_, i) => `Paragraph line ${i}, running text.`), ''].join('\n')

// The world's `on`, its process.run answers to `git show :<rel>` cut to their first `keep` lines and marked cut.
const cutShow = (on: any, rel: string, keep: number) => (name: string, handler: any, ...rest: any[]) => on(name, name !== 'process.run'
  ? handler
  : async ($: any, e: any) => {
    const r = await handler($, e)
    const isShow = e.argv.includes('show') && e.argv.includes(`:${rel}`)
    if (!isShow || !r || !r.value) return r
    return { value: { ...r.value, stdout: r.value.stdout.split('\n').slice(0, keep).join('\n'), isStdoutTruncated: true } }
  }, ...rest)

describe('classic.PostToolUse: a cut read is a failed run', () => {
  test('README.md holds 5 paragraph lines in the index and its read comes back cut to 2: a write leaving 5 is never bounced as 5 over 2, and the read is named failed', async ($, on) => {
    const w = mkWorld(cutShow(on, 'README.md', 3), { repos: { [REPO]: BULLETS_ON }, git: { blobs: { ':README.md': prose(5) } }, files: { [`${REPO}/README.md`]: prose(5) } })
    const r = await write($, `${REPO}/README.md`)
    expect(r.block ?? '').not.toContain('2 before')
    expect(w.logs.join('\n')).toContain('README.md: git could not read its staged copy')
  })
})
