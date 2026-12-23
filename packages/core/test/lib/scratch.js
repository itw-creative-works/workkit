// The one writer of a scratch folder: every suite and helper makes its
// throwaway directories here, and one exit handler removes them all (forced, so
// a folder a case already removed is harmless). The path is always resolved:
// the temp dir is a symlink on macOS, and a child's output names the resolved
// form.

import fs from 'node:fs';
import { kitModule } from './kit-module.js';

const { ownedFolder } = kitModule('owned-temp');

const made = [];

process.on('exit', () => {
  for (const dir of made) {
    // A folder a hard-ended child still holds never stops the removals after it.
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

/** A fresh folder in the temp dir, named `<prefix>workkit-<pid>-<tag>.XXXXXX` (ownedFolder), removed at exit. */
export const mkTmp = (prefix) => {
  const dir = fs.realpathSync(ownedFolder(prefix));
  made.push(dir);
  return dir;
};
