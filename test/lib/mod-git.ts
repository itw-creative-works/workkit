// The git reads the world beneath the hooks module (mod-world.ts) answers from plain state: a touched-file list,
// the reads behind a commit the gate judges, and the attributes `check-attr` reads from a root's .gitattributes.

/** A run's answer as the engine's `$.process.run` gives one. */
export const ok = (stdout = '', stderr = '', exitCode = 0) => ({
  value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
})

// The git reads behind a touched-file list: `diff HEAD --name-only` from the
// status's tracked lines, and from `branch` (a root's `opts.branch` entry) the
// committed leg: `originHead`, `upstream`, `base` and `committed` (the paths
// `diff <base> HEAD --name-only` lists). Null for any other read.
export const touchedGit = (args: string[], branch: any, status: string | undefined) => {
  let sub = args
  while (sub[0] === '-c') sub = sub.slice(2)
  const list = (paths: string[]) => ok(paths.map((p) => `${p}${sub.includes('-z') ? '\0' : '\n'}`).join(''))
  if (branch && sub[0] === 'symbolic-ref') return branch.originHead ? ok(`${branch.originHead}\n`) : ok('', '', 1)
  if (branch && sub[0] === 'rev-parse' && sub.includes('@{u}')) return branch.upstream ? ok(`${branch.upstream}\n`) : ok('', 'fatal: no upstream configured\n', 128)
  if (branch && sub[0] === 'merge-base') return branch.base ? ok(`${branch.base}\n`) : ok('', '', 1)
  if (sub[0] !== 'diff' || !sub.includes('--name-only') || sub.includes('--cached') || sub.includes('--staged')) return null
  const revs = sub.slice(1).filter((a) => !a.startsWith('-'))
  if (revs.length === 2 && branch) return list(branch.committed || [])
  if (revs.length !== 1 || revs[0] !== 'HEAD' || status === undefined) return null
  return list(status.split('\n').filter((l) => l.length > 3 && !l.startsWith('?? ')).map((l) => l.slice(3)))
}

// The git reads behind a commit the gate judges, from `opts.git`: `staged`, `changed` (`diff [--cached] --name-only`,
// `added`/`deleted` their A and D), `headTime`, `blobs` by `HEAD:<path>` and `:<path>`, `conflicts` (the paths
// `ls-files --stage` answers with stages 1 to 3), `indexTree` (tree-hash.js -i's answer); `broken` makes the staged read
// resolve to nothing; `unstarted` makes the HEAD reads answer as a timed-out run. Null for any other read.
export const commitGit = (args: string[], git: any) => {
  let sub = args
  while (sub[0] === '-c') sub = sub.slice(2)
  const lines = (paths: string[]) => ok(paths.map((p) => `${p}${sub.includes('-z') ? '\0' : '\n'}`).join(''))
  const spec = sub.slice(1).filter((a) => !a.startsWith('-')).pop() ?? ''
  if (sub[0] === 'diff' && sub.includes('--name-only') && spec === '') {
    const cached = sub.includes('--cached') || sub.includes('--staged')
    if (cached && git.broken) return { value: undefined }
    const list: string[] = cached ? git.staged : git.changed
    const filter = (sub.find((a) => a.startsWith('--diff-filter=')) || '').slice('--diff-filter='.length)
    if (filter === 'A') return lines(list.filter((p) => git.added.includes(p)))
    if (filter === 'D') return lines(list.filter((p) => git.deleted.includes(p)))
    if (filter === 'd') return lines(list.filter((p) => !git.deleted.includes(p)))
    return lines(list)
  }
  const headRead = (sub[0] === 'log' && sub.includes('--format=%ct')) || (sub[0] === 'rev-parse' && sub.includes('--verify') && spec === 'HEAD')
  if (headRead && git.unstarted) return { value: { exitCode: 1, stdout: '', stderr: 'timed out', isStdoutTruncated: false, isStderrTruncated: false, isStarted: false } }
  if (sub[0] === 'log' && sub.includes('--format=%ct')) return ok(`${git.headTime}\n`)
  if (sub[0] === 'show' && spec.includes(':')) return spec in git.blobs ? ok(git.blobs[spec]) : ok('', `fatal: path '${spec}' does not exist\n`, 128)
  if (sub[0] === 'rev-parse' && sub.includes('--verify') && spec.includes(':')) return spec in git.blobs ? ok(`${'b'.repeat(40)}\n`) : ok('', '', 1)
  return null
}

// A .gitattributes pattern as git reads one: with no slash it matches a name at any depth, else the path
// from the root; `**` spans folders, `*` and `?` stay within one.
const GLOB: Record<string, string> = { '**/': '(?:.*/)?', '/**': '/.*', '**': '.*', '*': '[^/]*', '?': '[^/]' }
const attrPattern = (pattern: string) => {
  const body = pattern.replace(/^\//, '').split(/(\*\*\/|\/\*\*$|\*\*|\*|\?)/)
    .map((part) => GLOB[part] ?? part.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('')
  return new RegExp(pattern.includes('/') ? `^${body}$` : `(?:^|/)${body}$`)
}

// Each attribute a .gitattributes text gives the root-relative `rel`, the last matching line winning:
// `name` set, `-name` unset, `!name` unspecified, `name=value` that value.
const attrsOf = (text: string, rel: string) => {
  const found: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const [pattern, ...specs] = line.trim().split(/\s+/)
    if (!pattern || pattern.startsWith('#') || !attrPattern(pattern).test(rel)) continue
    for (const spec of specs) {
      const [, sign, name, value] = spec.match(/^([-!]?)([^=]+)(?:=(.*))?$/) as string[]
      found[name] = sign === '-' ? 'unset' : sign === '!' ? 'unspecified' : value ?? 'set'
    }
  }
  return found
}

/**
 * `check-attr -z --stdin <name>...` (`args` from `check-attr` on): each path on `stdin` with each name's value,
 * `<path>\0<name>\0<value>\0`, from `text`, the root's .gitattributes; `relOf(path)` is a stdin path from the root.
 */
export const checkAttr = (args: string[], stdin: string, text: string, relOf: (p: string) => string) => {
  const names = args.slice(1).filter((a) => !a.startsWith('-'))
  return ok(stdin.split('\0').filter(Boolean).map((p) => {
    const found = attrsOf(text, relOf(p))
    return names.map((name) => `${p}\0${name}\0${found[name] ?? 'unspecified'}\0`).join('')
  }).join(''))
}
