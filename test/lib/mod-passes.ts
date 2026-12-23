// The owner-pass files in the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites: where SID's four
// passes sit, and the lines one holds.

import { HOME } from './mod-world.ts'

/** SID's pass files in the machine folder, by pass; a file name spells the id's `-` as `_`. */
export const PASS_FILES = Object.fromEntries(['ship', 'findings', 'repos', 'marks'].map((pass) => [pass, `${HOME}/.workkit/markers/claude-${pass}-pass/sess_1`]))

/** The lines a pass of the world holds, none for no file. */
export const heldLines = (w: any, pass: string): string[] => (w.files.get(PASS_FILES[pass]) ?? '').split('\n').filter(Boolean)
