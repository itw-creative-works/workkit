/**
 * hooks/mods/vendor-guard.js: safety:vendor-guard, the mechanical half of
 * "edit the SOURCE, not the output". An Edit or Write bounces off a file the
 * generated check names (generatedOf in generated.js) and a gitignored file;
 * a parked `_attic/` file (isParked in test-reminder.js, checked first),
 * `.env*` and `.workkit/` (after the generated check) pass
 * (docs/hooks.md § safety:vendor-guard).
 */

import { generatedOf } from './generated.js';
import { filePlaceOf } from './optin.js';
import { runSaid } from './runs.js';
import { isParked } from './test-reminder.js';

// A path segment at the start or after a slash, as the shell's `*/x/*|x/*` spells it.
const under = (file, dir) => file.startsWith(`${dir}/`) || file.includes(`/${dir}/`);

const blocked = (file, why) => ({
  deny: `vendor-guard: BLOCKED edit to ${file}: ${why} Edit the SOURCE, not the output; a bug in a dependency gets fixed upstream, never patched in place.`,
});

/**
 * vendor-guard's verdict on the file an Edit or Write names.
 * @param {{file: string, rel: string, root: string|null, ignored: function, generated: function}} facts
 *   the written file, which a refusal names; `rel`, the path its exemptions judge: from the repo root, so no folder
 *   above the repo counts, or the whole file outside a repo; the repo root holding its folder (null outside a repo),
 *   `ignored(path)` (async, whether `git check-ignore` matches it) and
 *   `generated()` (async, the check's `{ why }`, `{ unread }` for a read that failed, or null)
 * @returns {Promise<{deny: string}|null>}
 */
export async function vendorGuardVerdict({ file, rel, root, ignored, generated }) {
  if (!file || isParked(rel)) return null;
  const answer = await generated();
  if (answer?.why) return blocked(file, answer.why);
  if (answer?.unread) {
    return { deny: `vendor-guard: BLOCKED edit to ${file}: git could not read whether it is generated output (${runSaid(answer.unread)}). Fix git, then edit again.` };
  }
  // Secrets live in .env BECAUSE it is gitignored; .workkit/ is session state,
  // after the generated check so one nested in installed output stays blocked.
  const base = rel.split('/').pop();
  if (base === '.env' || base.startsWith('.env.') || under(rel, '.workkit')) return null;
  if (root && (await ignored(file))) {
    return blocked(file, 'the file is gitignored: generated/runtime files are not hand-edited (designed exceptions: _attic/, .workkit/, .env*).');
  }
  return null;
}

/**
 * The guard's run over the file facts: the path judged is the one the input
 * typed, so a link into installed output is judged by its link. `git
 * check-ignore` runs in the nearest folder that exists at or above the typed
 * path's folder, and the generated check at the repo root git names from
 * there, over the path from that root (filePlaceOf), so a Write into a folder
 * not made yet is judged too and no folder above the repo counts, for the
 * check and the exemptions alike.
 * @param {{typed: string|null, run: function, stat: function}} facts the chain's file facts
 * @returns {Promise<{deny: string}|null>}
 */
export async function vendorGuardGuard({ typed, run, stat }) {
  if (!typed) return null;
  const { at, root, rel } = await filePlaceOf(typed, { run, stat });
  const judged = root ? rel : typed;
  return vendorGuardVerdict({
    file: typed,
    rel: judged,
    root,
    ignored: async (path) => (await run(['git', 'check-ignore', '-q', '--', path], { cwd: at })).exitCode === 0,
    generated: async () => {
      const { marked, unread } = await generatedOf({ run, stat }, root, [judged]);
      if (marked.length > 0) return { why: marked[0].why };
      return unread && { unread };
    },
  });
}
