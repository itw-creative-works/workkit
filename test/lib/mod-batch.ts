// The batch plan's files in the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites: a repo's plan
// file, and the machine folder's batch home, batch list and refresh markers.

import { HOME, REPO_SHA1 } from './mod-world.ts'

/** A repo root's batch plan file. */
export const planPath = (root: string) => `${root}/.workkit/state/batch.json`

/** The `files` entry of a batch plan at `root` holding `batches`. */
export const planFile = (root: string, ...batches: any[]) => ({ [planPath(root)]: JSON.stringify({ batches }, null, 2) })

/** SID's plan marker in the machine folder, the repo root of its project root; a marker's key spells `-` as `_`. */
export const BATCH_HOME = `${HOME}/.workkit/markers/claude-batch-home/sess_1`

/** SID's list in the machine folder: the batches its last `workkit batch show` printed. */
export const BATCH_LIST = `${HOME}/.workkit/markers/claude-batch-list/sess_1`

/** The text of a list for `root` holding the id and the issues of each of `batches` under its place. */
export const batchList = (root: string, ...batches: any[]) => JSON.stringify({ root, batches: batches.map(({ id, issues }) => ({ id, issues })) })

/** REPO's batch refresh marker in the machine folder, keyed by the root's SHA-1: when the hook last started `start`. */
export const BATCH_FRESH = `${HOME}/.workkit/markers/claude-batch-fresh/${REPO_SHA1}`
