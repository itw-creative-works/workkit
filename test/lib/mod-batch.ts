// The batch plan's files in the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites: a work folder's
// plan file, SID's work marker holding that folder, and the machine folder's batch list and refresh markers.

import { HOME, REPO } from './mod-world.ts'

/** The work folder every fixture plan sits in. */
export const WORK = 'harness'

/** A repo root's work folder WORK. */
export const workFolder = (root: string) => `${root}/.workkit/state/${WORK}`

/** A repo root's batch plan file, in its work folder WORK. */
export const planPath = (root: string) => `${workFolder(root)}/batch.json`

/** SID's work marker in the machine folder; a marker's key spells `-` as `_`. */
export const WORK_MARKER = `${HOME}/.workkit/markers/claude-work/sess_1`

/** The text of a work marker naming `folder`, held or released. */
export const workMarker = (folder: string, held = true) => `${JSON.stringify({ folder, held })}\n`

/** The `files` entries of SID holding the work folder WORK at `root`, its seeded session.md beside it. */
export const heldFolder = (root: string) => ({ [WORK_MARKER]: workMarker(workFolder(root)), [`${workFolder(root)}/session.md`]: '# Session\n' })

/** The `files` entries of SID holding the work folder at `root` whose plan holds `batches` (heldFolder). */
export const planFile = (root: string, ...batches: any[]) => ({ ...heldFolder(root), [planPath(root)]: JSON.stringify({ batches }, null, 2) })

/** SID's list in the machine folder: the batches its last `workkit batch show` printed. */
export const BATCH_LIST = `${HOME}/.workkit/markers/claude-batch-list/sess_1`

/** The text of a list for the work folder WORK at `root` holding the id and the issues of each of `batches` under its place. */
export const batchList = (root: string, ...batches: any[]) => JSON.stringify({ folder: workFolder(root), batches: batches.map(({ id, issues }) => ({ id, issues })) })

// The SHA-1 of a text as lowercase hex, through the Web Crypto the test environment has.
const sha1Of = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('')

/** The batch refresh marker of REPO's work folder WORK in the machine folder, keyed by the folder's SHA-1: when the hook last started `start`. */
export const BATCH_FRESH = `${HOME}/.workkit/markers/claude-batch-fresh/${await sha1Of(workFolder(REPO))}`
