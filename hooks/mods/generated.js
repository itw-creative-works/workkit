/**
 * hooks/mods/generated.js: the one check whether a file is generated output,
 * never hand-edited and never judged as hand-written code: git's
 * `linguist-generated` and `linguist-vendored` marks, plus the kit's built-in
 * defaults, each cleared by its own attribute's off, judging a path from its
 * repo root. safety:vendor-guard, the commit gate's check 1 and
 * safety:script-write ask it, and the `$.workkit` noun answers it in two steps
 * (docs/hooks.md § The hooks module). The same read says which files count as
 * docs at a commit, by git's `linguist-documentation` mark over the gate's own
 * rule: the commit gate, the ship's proof step and `workkit review covers` ask that.
 */

import { isDocPath } from './commit-gate/checks.js';
import { driveRooted } from './markers.js';
import { failed } from './runs.js';

/** git's attribute that marks a path generated output: the one spelling every check and refusal reads. */
export const GENERATED = 'linguist-generated';
/** git's attribute that marks a path vendored: the one spelling every check and refusal reads. */
export const VENDORED = 'linguist-vendored';
/** git's attribute that marks a path documentation, so it counts as docs at a commit: its one spelling. */
export const DOCS = 'linguist-documentation';
/** The heal's CI caller, rewritten from the kit's template in every repo: its one home. */
export const CALLER = '.github/workflows/workkit-checks.yml';

/**
 * Why a workflow named workkit-* is never an agent's edit, and where a repo's own CI commands go instead: the
 * check's reason for the heal's caller, which safety:vendor-guard gives, and safety:workkit-guard's refusal.
 */
export const KIT_WORKFLOW_WHY = "a workflow named workkit-* is workkit's, never an agent's edit, and workkit rewrites it; put the repo's own CI commands in hooks.beforeInstall or hooks.afterInstall, and its Windows runs in ci.windows, in .workkit/settings.json.";

const LOCKFILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb', 'Gemfile.lock', 'Podfile.lock', 'composer.lock',
  'Cargo.lock', 'go.sum', 'poetry.lock', 'Pipfile.lock', 'uv.lock',
]);
const OUTPUT_DIRS = new Set(['dist', 'build']);
// The file that holds a repo's marks, always code, so no mark lets itself in.
const MARKS_FILE = '.gitattributes';
// The values git gives an attribute that is set, and that is turned off.
const ON = new Set(['set', 'true']);
const OFF = new Set(['unset', 'false']);

const WHY = {
  installed: 'node_modules/ is installed output.',
  vendored: 'generated/vendored directory.',
  output: 'a dist/ or build/ directly under a package root is generated output.',
  lockfile: 'lockfiles are owned by their package managers.',
  minified: 'a minified file is generated output.',
  caller: KIT_WORKFLOW_WHY,
  [GENERATED]: `.gitattributes marks it ${GENERATED}.`,
  [VENDORED]: `.gitattributes marks it ${VENDORED}.`,
};

const inside = (folder, name) => `${folder.replace(/\/$/, '')}/${name}`;

// The folder on disk a `dist/` or `build/`'s parent names: under the repo root
// `dir`, or as written with none; null for the repo root itself, which needs no probe.
const probeOf = (dir, folder) => {
  if (!dir) return folder;
  return folder === '.' ? null : inside(dir, folder);
};

// Each folder a `dist/` or `build/` segment of the path sits in: `/` or a
// drive (`D:/`) at the root, `.` at a relative path's start. The last segment
// is the file itself, never a folder.
function outputParents(path) {
  const lead = driveRooted(path) ? path.slice(0, 3) : path.startsWith('/') ? '/' : '';
  const segs = path.slice(lead.length).split('/');
  const parents = [];
  for (let i = 0; i < segs.length - 1; i += 1) {
    if (OUTPUT_DIRS.has(segs[i])) parents.push(`${lead}${segs.slice(0, i).join('/')}` || '.');
  }
  return parents;
}

// A package root is the repo root (a null probe) or a folder holding a
// package.json; a folder that is not there cannot be disproved, so it counts as one.
const isPackageRoot = (at, kindOf) => at === null
  || kindOf(at) !== 'dir'
  || kindOf(inside(at, 'package.json')) === 'file'
  || kindOf(inside(at, '.git')) !== null;

// The built-in default naming a path, or null; an attribute's off clears its
// own defaults alone. The path is judged as given: from the repo root `dir`, so
// no folder above the root counts, or whole with none.
function defaultWhy(dir, path, kindOf, cleared) {
  const base = path.slice(path.lastIndexOf('/') + 1);
  if (!cleared.has(VENDORED)) {
    if (/(^|\/)node_modules\//.test(path)) return WHY.installed;
    if (/(^|\/)(vendor|\.bundle)\//.test(path)) return WHY.vendored;
  }
  if (cleared.has(GENERATED)) return null;
  if (outputParents(path).some((folder) => isPackageRoot(probeOf(dir, folder), kindOf))) return WHY.output;
  if (LOCKFILES.has(base)) return WHY.lockfile;
  if (/\.min\.(js|css)$/.test(base)) return WHY.minified;
  return path === CALLER || path.endsWith(`/${CALLER}`) ? WHY.caller : null;
}

// `-z` answers `<path> NUL <attribute> NUL <value> NUL` for each path and attribute, each path as sent.
function marksOf(stdout) {
  const marks = new Map();
  const parts = String(stdout ?? '').split('\0');
  for (let i = 0; i + 2 < parts.length; i += 3) marks.set(parts[i], { ...marks.get(parts[i]), [parts[i + 1]]: parts[i + 2] });
  return marks;
}

/**
 * The reads the check needs for `files`: the one `git check-attr` of the three
 * marks, the paths on its stdin so no drop is too long for a command line,
 * and the paths whose kind the `dist/`/`build/` default asks.
 * @param {{dir: string|null, files: string[], cached?: boolean}} ask `files`
 *   relative to `dir`, the repo root (git reads there, and the defaults judge
 *   each path from it, never the folders above), or absolute with `dir` null;
 *   `cached` reads the staged `.gitattributes`, else the working tree's
 * @returns {{argv: string[]|null, stdin: string, stats: string[]}} `argv` null with `dir` null
 */
export function generatedReads({ dir, files, cached = false }) {
  const argv = dir ? ['git', '-c', 'core.quotePath=false', 'check-attr', '-z', '--stdin', ...(cached ? ['--cached'] : []), GENERATED, VENDORED, DOCS] : null;
  const probes = files.flatMap((file) => outputParents(file)).map((folder) => probeOf(dir, folder)).filter((at) => at !== null)
    .flatMap((at) => [at, inside(at, 'package.json'), inside(at, '.git')]);
  return { argv, stdin: files.map((file) => `${file}\0`).join(''), stats: [...new Set(probes)] };
}

/**
 * The generated ones among `files`, each with its reason: a mark (`set` or
 * `true`) whatever the path, else a built-in default its attribute's off
 * (`unset` or `false`) has not cleared.
 * @param {{dir: string|null, files: string[], stdout: string|null, kinds: object}} answers
 *   `dir` and `files` as generatedReads took them, `stdout` the read's output
 *   (null for the defaults alone), `kinds` each `stats` path to `'file'`, `'dir'` or null
 * @returns {{file: string, why: string}[]}
 */
export function generatedFrom({ dir, files, stdout, kinds }) {
  const marks = marksOf(stdout);
  const kindOf = (path) => kinds?.[path] ?? null;
  return files.flatMap((file) => {
    const attrs = marks.get(file) ?? {};
    const mark = [GENERATED, VENDORED].find((attr) => ON.has(attrs[attr]));
    const cleared = new Set([GENERATED, VENDORED].filter((attr) => OFF.has(attrs[attr])));
    const why = mark ? WHY[mark] : defaultWhy(dir, file, kindOf, cleared);
    return why ? [{ file, why }] : [];
  });
}

/**
 * The files among `files` that count as docs at a commit, in their order: the
 * mark (`set` or `true`) whatever the path, else the gate's own rule
 * (isDocPath) where the mark's off (`unset` or `false`) has not made the file
 * code. A `.gitattributes` is code whatever marks it.
 * @param {{files: string[], stdout: string|null}} answers `files` as
 *   generatedReads took them, `stdout` the read's output, null for no read or
 *   a failed one, which leaves no file docs
 * @returns {string[]}
 */
function docsFrom({ files, stdout }) {
  if (stdout === null) return [];
  const marks = marksOf(stdout);
  return files.filter((file) => {
    if (file.slice(file.lastIndexOf('/') + 1) === MARKS_FILE) return false;
    const mark = marks.get(file)?.[DOCS];
    return ON.has(mark) || (!OFF.has(mark) && isDocPath(file));
  });
}

/**
 * The check over the engine calls: generatedReads' reads made through
 * `io.run` and `io.stat`, answered by generatedFrom and docsFrom. A read that
 * fails leaves the defaults alone to say what is generated and no file docs,
 * and is named in `unread`; it never throws.
 * @param {{run: function, stat: function}} io the engine calls
 * @param {string|null} dir the repo root, null outside a repo (no read)
 * @param {string[]} files relative to `dir`, or absolute with `dir` null
 * @param {{cached?: boolean}} [opts] `cached` reads the staged `.gitattributes`
 * @returns {Promise<{marked: {file: string, why: string}[], docs: string[], unread: {argv: string[], run: object}|null}>}
 *   `unread` the read that failed (runs.js `failed`), as runText names it
 */
export async function generatedOf(io, dir, files, { cached = false } = {}) {
  if (files.length === 0) return { marked: [], docs: [], unread: null };
  const { argv, stdin, stats } = generatedReads({ dir, files, cached });
  const [r, kinds] = await Promise.all([
    argv ? io.run(argv, { cwd: dir, stdin }) : null,
    Promise.all(stats.map(async (path) => [path, (await io.stat(path))?.kind ?? null])).then(Object.fromEntries),
  ]);
  const unread = r !== null && failed(r);
  const stdout = r && !unread ? r.stdout : null;
  return {
    marked: generatedFrom({ dir, files, stdout, kinds }),
    docs: docsFrom({ files, stdout }),
    unread: unread ? { argv, run: r } : null,
  };
}
