// The work feed program in the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites:
// `node <kit>/workflow/work/feed.js <request>` played on the world's files: the reads the kit's own decision
// asks for (workReads in hooks/mods/work.js) read from them, the decision itself (workStep) the one
// workflow/work/lib.js makes on disk, and its writes made on them.

import { settingsOptedIn } from '../../hooks/mods/gate.js'
import { userDirOf } from '../../hooks/mods/log.js'
import { isSessionKey, workMarkerDir, workMarkerPath } from '../../hooks/mods/markers.js'
import { STATE_DIR, repoSettingsFile } from '../../hooks/mods/settings.js'
import {
  sessionFileOf, workFolder, workMarkerText, workReads, workStep,
} from '../../hooks/mods/work.js'

// The direct entries of `dir` among the world's files: each name, whether it is a folder, and its text.
const entriesOf = (files: Map<string, string>, dir: string) => {
  const out = new Map<string, { name: string, dir: boolean, text: string | null }>()
  for (const [path, text] of files) {
    if (!path.startsWith(`${dir}/`)) continue
    const [name, ...more] = path.slice(dir.length + 1).split('/')
    out.set(name, more.length > 0 ? { name, dir: true, text: null } : { name, dir: false, text })
  }
  return [...out.values()]
}

/**
 * What the work feed answers for one request, its writes made on the world's `files` (and `mtimes`, as the world's own
 * writes stamp them), its reads taking each marker's last write from the world's `mtimeOf` and the clock from its `now`.
 * @returns {{ exitCode: number, stdout: string, stderr: string }}
 */
export function workFeedRun(world: { files: Map<string, string>, mtimes: Map<string, number>, mtimeOf: (path: string) => number, now: number }, env: any, request: any) {
  const { files, mtimes } = world
  const home = userDirOf(env)
  const dir = workMarkerDir(home)
  const markers = entriesOf(files, dir).filter(({ name }) => isSessionKey(name)).map(({ name, text }) => ({ key: name, text, mtimeMs: world.mtimeOf(`${dir}/${name}`) }))
  const { roots, folder } = workReads(request, markers)
  const states = Object.fromEntries(roots.filter((root) => settingsOptedIn(files.get(repoSettingsFile(root)) ?? null)).map((root) => [root,
    entriesOf(files, `${root}/${STATE_DIR}`).map(({ name }) => ({ name, text: files.get(sessionFileOf(workFolder(root, name))) ?? null }))]))
  const held = folder ? entriesOf(files, folder) : []
  const step = workStep(request, {
    now: world.now, markers, states, entries: held.length > 0 ? held : null,
  })
  for (const { key, marker } of step.writes) {
    const path = workMarkerPath(key, home)
    files.set(path, workMarkerText(marker))
    mtimes.set(path, Date.now())
  }
  if (step.drop) for (const file of [...files.keys()]) if (file.startsWith(`${step.drop}/`)) files.delete(file)
  return { exitCode: 0, stdout: `${JSON.stringify(step.answer)}\n`, stderr: '' }
}
