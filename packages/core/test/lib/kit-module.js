// A kit file the package ships a copy of (`run`, `expand-workspaces`, `proc-state`, `owned-temp`, `whole-write`):
// in the kit's own checkout (the folder two above the package, holding the kit's command,
// KIT_FILE) the kit's file, so a copy a local `npm pack` left never wins;
// elsewhere the packed copy at the package's root, never a consumer repo's file.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PACKAGE_ROOT = path.join(import.meta.dirname, '..', '..');
const KIT_ROOT = path.join(PACKAGE_ROOT, '..', '..');

// workflow/lib/repo.js's KIT_FILE, pinned: a packed copy has no kit beside it to
// require. The kit's test/kit-module.test.js holds the two equal.
export const KIT_FILE = 'workflow/workkit.js';
const IN_KIT = fs.statSync(path.join(KIT_ROOT, KIT_FILE), { throwIfNoEntry: false })?.isFile() === true;

/**
 * The exports of the kit's `workflow/lib/<stem>.js` in the kit's checkout, else of `<stem>.cjs` at the package's root.
 * @param {string} stem the file's name without its extension
 * @returns {object}
 */
export const kitModule = (stem) => require(IN_KIT
  ? path.join(KIT_ROOT, 'workflow', 'lib', `${stem}.js`)
  : path.join(PACKAGE_ROOT, `${stem}.cjs`));
