// tool.call Edit/Write and Read/Grep through the hooks module: FILE_GUARDS on
// Edit and Write (safety:vendor-guard, then safety:capture-guard) and
// READ_GUARDS on Read and Grep (safety:capture-guard), the first deny ending
// the chain. The event is the tool's input with `tool`, no `cwd`: a relative
// path is the session's.
// The verdicts' own cases are test/hooks/vendor-guard.test.js, generated.test.js and capture-guard/.

import { test, expect, describe } from '../lib/mod-testing.ts'
import { mkWorld, hooksLog, toolSpied, TOOL_SPY, WORLD, REPO, HOME, OPTED_IN } from '../lib/mod-world.ts'
import { CAPTURE_READ as READ } from '../lib/mod-fixtures.mjs'
import { heldFolder } from '../lib/mod-batch.ts'

const NOW = 1800000000000
const TMPDIR = `${WORLD}/tmp`
const CAPTURE = `${REPO}/.workkit/capture.md`

const TAIL = 'Edit the SOURCE, not the output; a bug in a dependency gets fixed upstream, never patched in place.'
const VENDOR = (file: string, why: string) => `vendor-guard: BLOCKED edit to ${file}: ${why} ${TAIL}`
const NODE_MODULES = 'node_modules/ is installed output.'
const OUTPUT_DIR = 'a dist/ or build/ directly under a package root is generated output.'
const LOCKFILE = 'lockfiles are owned by their package managers.'
const MINIFIED = 'a minified file is generated output.'
const CALLER = "a workflow named workkit-* is workkit's, never an agent's edit, and workkit rewrites it; put the repo's own CI commands in hooks.beforeInstall or hooks.afterInstall, and its Windows runs in ci.windows, in .workkit/settings.json."
const MARKED = '.gitattributes marks it linguist-generated.'
const IGNORED = 'the file is gitignored: generated/runtime files are not hand-edited (designed exceptions: _attic/, .workkit/, .env*).'
const REWRITE = (route: string) => `capture-guard: BLOCKED rewriting .workkit/capture.md: its entries are cleared only by the triage drain, and no drain is running.\nRun the workkit:triage skill, which records the marker this guard checks, and clear it there. Adding entries is never the agent's at all: ${route}`
const ROUTE_OFF = 'say findings in chat under 🧭 Findings instead, one bullet each, for the owner to answer file or drop; file nothing on your own.'

const call = ($: any, tool: string, input: any) => $.tool.call({ tool, ...input } as any)
const writeFile = ($: any, file: string) => call($, 'Write', { file_path: file, content: 'x' })
const editFile = ($: any, file: string) => call($, 'Edit', { file_path: file, old_string: 'a', new_string: 'b' })
const readFile = ($: any, file: string) => call($, 'Read', { file_path: file })
const denyOf = (w: any, i = 0) => (typeof toolSpied(w)[i]?.deny === 'string' ? toolSpied(w)[i].deny.replace(/\n$/, '') : null)
const fired = (w: any, hook: string) => hooksLog(w).filter((l: any) => l.hook === hook).map((l: any) => l.verdict)
// The git runs of one read the world saw (`check-attr`, `check-ignore`), each `{ argv, init }`.
const gitReads = (w: any, sub: string) => w.calls.filter((c: any) => c.argv[0] === 'git' && c.argv.includes(sub))

// A world with the clock fixed and the markers' TMPDIR, the chat holding a work folder, so safety:work-guard passes each write.
const world = (on: any, opts: any = {}) => {
  const files = { [CAPTURE]: '# capture\n\n- a private thought\n', ...heldFolder(REPO), ...(opts.files || {}) }
  return mkWorld(on, { now: NOW, ...opts, env: { TMPDIR, ...(opts.env || {}) }, files })
}

describe('classic.PreToolUse Edit/Write: safety:vendor-guard, then safety:capture-guard', () => {
  test('given a Write to node_modules/x.js: the deny with vendor-guard\'s text, and capture-guard did not run', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await writeFile($, `${REPO}/node_modules/x.js`)
    expect(denyOf(w)).toBe(VENDOR(`${REPO}/node_modules/x.js`, NODE_MODULES))
    expect(w.toolRan).toBeUndefined()
    expect(fired(w, 'safety:vendor-guard')).toEqual(['run'])
    expect(fired(w, 'safety:capture-guard')).toEqual([])
  })

  test('RELATIVE vendor paths blocked: a relative path is the session folder\'s', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await writeFile($, 'node_modules/foo/index.js')
    expect(denyOf(w)).toBe(VENDOR(`${REPO}/node_modules/foo/index.js`, NODE_MODULES))
  })

  test('gitignored file in a repo: exit 2: git check-ignore asked in the file\'s repo', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on, { ignored: [`${REPO}/generated.json`, `${REPO}/.env`] })
    await writeFile($, `${REPO}/generated.json`)
    expect(denyOf(w)).toBe(VENDOR(`${REPO}/generated.json`, IGNORED))
    expect(w.calls.some((c: any) => c.argv[0] === 'git' && c.argv.includes('check-ignore'))).toBe(true)
  })

  test('.env is allowed even though gitignored, and a tracked file in a repo too', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on, { ignored: [`${REPO}/generated.json`, `${REPO}/.env`] })
    await writeFile($, `${REPO}/.env`)
    await writeFile($, `${REPO}/src.js`)
    expect(denyOf(w, 0)).toBeNull()
    expect(denyOf(w, 1)).toBeNull()
    expect(w.toolRan?.file_path).toBe(`${REPO}/src.js`)
  })

  test('src/test/suites/build/ is committed source; build/ at the repo root still bounces: the kinds read off the tree', { plugins: [TOOL_SPY] }, async ($, on) => {
    const suite = `${REPO}/packages/foo/src/test/suites/build/x.test.js`
    const w = world(on, {
      files: {
        [`${REPO}/package.json`]: '{}\n',
        [`${REPO}/build/keep.txt`]: '',
        [`${REPO}/packages/foo/package.json`]: '{}\n',
        [suite]: 'test()\n',
      },
    })
    await writeFile($, suite)
    expect(denyOf(w, 0)).toBeNull()
    await writeFile($, `${REPO}/build/out.js`)
    expect(denyOf(w, 1)).toBe(VENDOR(`${REPO}/build/out.js`, OUTPUT_DIR))
  })

  test('an Edit of the capture file with no marker: vendor-guard passes it, capture-guard refuses the rewrite', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await editFile($, CAPTURE)
    expect(denyOf(w)).toBe(REWRITE(ROUTE_OFF))
    expect(fired(w, 'safety:vendor-guard')).toEqual(['run'])
    expect(fired(w, 'safety:capture-guard')).toEqual(['run'])
  })

  // git cannot start in a folder that does not exist yet, so the gate asks from one that does.
  test('a Write into a dist/ that does not exist yet is still blocked by vendor-guard', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await writeFile($, `${REPO}/dist/new.js`)
    expect(denyOf(w)).toBe(VENDOR(`${REPO}/dist/new.js`, OUTPUT_DIR))
    expect(fired(w, 'safety:vendor-guard')).toEqual(['run'])
  })

  test('a Write into a new source folder still runs both guards', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await writeFile($, `${REPO}/src/new/file.js`)
    expect(denyOf(w)).toBeNull()
    expect(fired(w, 'safety:vendor-guard')).toEqual(['run'])
    expect(fired(w, 'safety:capture-guard')).toEqual(['run'])
  })

  test('a Write through a linked node_modules/ package is judged as typed: blocked, the typed path named', { plugins: [TOOL_SPY] }, async ($, on) => {
    const typed = `${REPO}/node_modules/p/index.js`
    const w = world(on, {
      files: { [`${REPO}/packages/p/index.js`]: 'module.exports = 1\n' },
      links: { [`${REPO}/node_modules/p`]: `${REPO}/packages/p` },
    })
    await writeFile($, typed)
    expect(denyOf(w)).toBe(VENDOR(typed, NODE_MODULES))
  })
})

describe('classic.PreToolUse Edit/Write: safety:vendor-guard reads the generated marks', () => {
  const ATTRS = `${REPO}/.gitattributes`
  const DEMO = `${REPO}/site/demo/app.js`

  test('case 13: an Edit or Write of site/demo/app.js under site/demo/** linguist-generated is denied naming the mark; with the line gone the same edit passes', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on, { files: { [ATTRS]: 'site/demo/** linguist-generated\n', [DEMO]: 'x\n' } })
    await writeFile($, DEMO)
    await editFile($, DEMO)
    expect(denyOf(w, 0)).toBe(VENDOR(DEMO, MARKED))
    expect(denyOf(w, 1)).toBe(VENDOR(DEMO, MARKED))
    expect(w.toolRan).toBeUndefined()
    w.files.set(ATTRS, '')
    await editFile($, DEMO)
    expect(denyOf(w, 2)).toBeNull()
    expect(w.toolRan?.file_path).toBe(DEMO)
  })

  test('case 14: an Edit of lib/app.min.js or .github/workflows/workkit-checks.yml is denied naming its reason; vendor/lib.rb under vendor/** -linguist-vendored passes', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on, { files: { [ATTRS]: 'vendor/** -linguist-vendored\n' } })
    await editFile($, `${REPO}/lib/app.min.js`)
    await editFile($, `${REPO}/.github/workflows/workkit-checks.yml`)
    await editFile($, `${REPO}/vendor/lib.rb`)
    expect(denyOf(w, 0)).toBe(VENDOR(`${REPO}/lib/app.min.js`, MINIFIED))
    expect(denyOf(w, 1)).toBe(VENDOR(`${REPO}/.github/workflows/workkit-checks.yml`, CALLER))
    expect(denyOf(w, 2)).toBeNull()
    expect(w.toolRan?.file_path).toBe(`${REPO}/vendor/lib.rb`)
  })

  test('case 29: an Edit of Cargo.lock is denied naming the lockfile reason; Cargo.lock -linguist-generated lets it through', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await editFile($, `${REPO}/Cargo.lock`)
    expect(denyOf(w, 0)).toBe(VENDOR(`${REPO}/Cargo.lock`, LOCKFILE))
    w.files.set(ATTRS, 'Cargo.lock -linguist-generated\n')
    await editFile($, `${REPO}/Cargo.lock`)
    expect(denyOf(w, 1)).toBeNull()
    expect(w.toolRan?.file_path).toBe(`${REPO}/Cargo.lock`)
  })

  test('case 15: the read of the marks failing: the Write is denied naming the read and its failure, and the tool does not run', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on, { attrFails: { exitCode: 128, stderr: 'fatal: bad attributes\n' } })
    await writeFile($, `${REPO}/src/app.js`)
    const deny = denyOf(w) ?? ''
    expect(deny.startsWith(`vendor-guard: BLOCKED edit to ${REPO}/src/app.js: git could not read whether it is generated output (`)).toBe(true)
    expect(deny.endsWith('). Fix git, then edit again.')).toBe(true)
    for (const text of ['check-attr', '128', 'fatal: bad attributes']) expect(deny).toContain(text)
    expect(w.toolRan).toBeUndefined()
  })

  test('case 16: an Edit of _attic/dist/x.js or _attic/node_modules/a.js passes with no read of the marks or of the ignores', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await editFile($, `${REPO}/_attic/dist/x.js`)
    await editFile($, `${REPO}/_attic/node_modules/a.js`)
    expect(denyOf(w, 0)).toBeNull()
    expect(denyOf(w, 1)).toBeNull()
    expect(gitReads(w, 'check-attr')).toEqual([])
    expect(gitReads(w, 'check-ignore')).toEqual([])
  })

  test('case 17: a Write into site/demo/new/, not made yet, under the mark is denied, the marks read at the root git names from site/demo, the nearest folder there, the path from the root on stdin; a gitignored path under a folder not made yet is denied as gitignored', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on, { files: { [ATTRS]: 'site/demo/** linguist-generated\n', [DEMO]: 'x\n' }, ignored: [`${REPO}/out/`] })
    const fresh = `${REPO}/site/demo/new/x.js`
    await writeFile($, fresh)
    expect(denyOf(w, 0)).toBe(VENDOR(fresh, MARKED))
    expect(gitReads(w, 'check-attr').map((c: any) => [c.init.cwd, c.init.stdin])).toEqual([[REPO, 'site/demo/new/x.js\0']])
    await writeFile($, `${REPO}/out/new/x.txt`)
    expect(denyOf(w, 1)).toBe(VENDOR(`${REPO}/out/new/x.txt`, IGNORED))
  })
})

describe('classic.PreToolUse Read/Grep: safety:capture-guard', () => {
  test('reading the user capture file with no marker: exit 2: from an opted-in session folder', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on, { files: { [`${HOME}/.workkit/capture.md`]: '- a thought\n' } })
    await readFile($, `${HOME}/.workkit/capture.md`)
    expect(denyOf(w)).toBe(READ)
  })

  test('a Grep whose path is the .workkit directory: exit 2', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await call($, 'Grep', { pattern: 'salary', path: `${REPO}/.workkit` })
    expect(denyOf(w)).toBe(READ)
  })

  test('a .workkit Grep where no capture file exists: exit 0', { plugins: [TOOL_SPY] }, async ($, on) => {
    const bare = `${WORLD}/bare`
    const w = world(on, {
      repos: { [REPO]: OPTED_IN, [bare]: OPTED_IN },
      cwd: bare,
      files: { [`${bare}/.workkit/state/session.md`]: '# Session\n' },
    })
    await call($, 'Grep', { pattern: 'salary', path: `${bare}/.workkit` })
    expect(denyOf(w)).toBeNull()
    expect(w.toolRan?.pattern).toBe('salary')
  })

  test('a broad repo-wide Grep: exit 0: no path is the session folder', { plugins: [TOOL_SPY] }, async ($, on) => {
    const w = world(on)
    await call($, 'Grep', { pattern: 'salary' })
    expect(denyOf(w)).toBeNull()
    expect(w.toolRan?.pattern).toBe('salary')
  })
})
