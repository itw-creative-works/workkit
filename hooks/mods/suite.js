/**
 * hooks/mods/suite.js: the proved-tree records' pure rules: the text each
 * record holds and the reads of it, the tree id they are compared with, the
 * tested-package read, the lazy fact the guards hand their verdicts, and the
 * long-run ceiling. workflow/lib/records.js binds the records to the disk for
 * the writers and the shell.
 */

/** The ceiling of a program run that can take long on a big repo: a tree hash, a copy, the heal. */
export const LONG_RUN_MS = 600000;

/**
 * The working tree's id through `node <kit>/workflow/lib/tree-hash.js <root>`,
 * or the real index's under `-i`, each less `.workkit/`, under the long-run ceiling.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {string} kit the plugin root
 * @param {string} root the repo root
 * @param {object} env the variables the child runs with (HOME, PATH and TMPDIR among them)
 * @param {...string} flags `-i` alone for the index's id; else a package folder for its own id
 * @returns {Promise<{id: string|null, note: string|null}>} the id, null when it could
 *   not be taken; the child's `workspaces:` stderr lines, joined, else null
 */
export async function treeHash(run, kit, root, env, ...flags) {
  const tree = await run(['node', `${kit}/workflow/lib/tree-hash.js`, root, ...flags], { cwd: root, env, timeoutMs: LONG_RUN_MS });
  if (tree.exitCode !== 0) return { id: null, note: null };
  const notes = String(tree.stderr ?? '').split('\n').map((line) => line.trim())
    .filter((line) => line.startsWith('workspaces:'));
  return { id: tree.stdout.trim() || null, note: notes.length > 0 ? notes.join('\n') : null };
}

/**
 * A fact handed as a value, or as an async function the verdict calls only
 * when it needs the answer, with the arguments that pick it (a repo root).
 * @param {*} fact the value, or the function
 * @param {...*} args what the function is asked for
 * @returns {Promise<*>}
 */
export async function factOf(fact, ...args) {
  return typeof fact === 'function' ? fact(...args) : fact;
}

/**
 * The suite record's text: the tree id hashed before the green run, then
 * `ms=<ms>`, the run's wall time.
 * @param {string} tree the tree id
 * @param {number|string} ms the milliseconds
 * @returns {string}
 */
export function suiteRecordText(tree, ms) {
  return `${tree}\nms=${ms}\n`;
}

// What starts a line's mark, which no path does: each is written from the package's folder.
const MARK = '/';

// The package record's lines: each its text, its tree id, its package, the paths of a narrowed run, `[]` for a
// whole one, and its mark, null for none. A piece past the last newline is dropped, as a line read would drop it.
const pkgLines = (record) => (typeof record === 'string' ? record.split('\n').slice(0, -1) : []).map((text) => {
  const [head, ...fields] = text.split('\t');
  const cut = head.indexOf(' ');
  return {
    text,
    tree: head.slice(0, Math.max(cut, 0)),
    pkg: head.slice(cut + 1),
    paths: fields.filter((field) => !field.startsWith(MARK)),
    mark: fields.find((field) => field.startsWith(MARK))?.slice(MARK.length) ?? null,
  };
});

// One line's text, pkgLines' parts put together.
const pkgLineText = ({ tree, pkg, paths, mark }) => [`${tree} ${pkg}`, ...paths, ...(mark === null ? [] : [`${MARK}${mark}`])].join('\t');

const linesText = (texts) => texts.map((text) => `${text}\n`).join('');

// Whether a narrowed run's paths cover a file: the file itself, a folder above it, or `.`, the package's own.
const coversFile = (paths, file) => paths.some((at) => at === '.' || file === at || file.startsWith(`${at}/`));

// The text, in a list, of a line less its paths <gone> answers true for; none once no path is left, since a line without one is a whole run's.
const lineLess = (line, gone) => {
  const paths = line.paths.filter((at) => !gone(at));
  return paths.length === 0 ? [] : [pkgLineText({ ...line, paths })];
};

/**
 * The package record's text with this run's line last and every other package's kept: `<tree> <pkg>`, a tab and a path
 * for each path of a narrowed run, then a tab, `/` and its mark when it has one. This package's lines on another tree go.
 * On this tree a line with the same mark takes the run in, a whole one staying whole. One with another mark stays, less
 * what a run with a mark names too, so each name keeps the mark of its last green run that had one.
 * @param {string|null} record the record's text, null when there is none
 * @param {string} tree the package's own tree id
 * @param {string} pkg the package folder relative to the root, `.` for the root
 * @param {string[]} [paths] what the run was narrowed to (narrowedTo), none for a whole run
 * @param {string|null} [mark] what the run knew beside the code (workflow/lib/again.js), text with no tab or line break
 * @returns {string}
 */
export function pkgRecordText(record, tree, pkg, paths = [], mark = null) {
  const lines = pkgLines(record);
  const held = lines.filter((line) => line.tree === tree && line.pkg === pkg);
  const same = held.filter((line) => line.mark === mark).map((line) => line.paths);
  const isWhole = [...same, paths].some((each) => each.length === 0);
  const ran = isWhole ? [] : [...new Set([...same.flat(), ...paths])];
  const others = held.filter((line) => line.mark !== mark).flatMap((line) => {
    if (mark === null) return [line.text];
    if (line.paths.length === 0) return isWhole ? [] : [line.text];
    return lineLess(line, (at) => ran.includes(at));
  });
  const kept = lines.filter((line) => line.pkg !== pkg).map((line) => line.text);
  return linesText([...kept, ...others, pkgLineText({ tree, pkg, paths: ran, mark })]);
}

/**
 * The package record's text once a run on the tree ended red: this package's lines there lose each path the run was
 * given, each folder above one and each path below one. A whole run's line goes, and after a whole red run they all go.
 * @param {string|null} record the record's text, null when there is none
 * @param {string} tree the package's own tree id
 * @param {string} pkg the package folder relative to the root, `.` for the root
 * @param {string[]} [paths] what the red run was narrowed to, none for a whole run
 * @returns {string}
 */
export function pkgRedText(record, tree, pkg, paths = []) {
  const isRed = (at) => paths.length === 0 || coversFile(paths, at) || paths.some((red) => coversFile([at], red));
  return linesText(pkgLines(record)
    .flatMap((line) => (line.tree === tree && line.pkg === pkg ? lineLess(line, isRed) : [line.text])));
}

/**
 * The marks of the green runs on the tree that named what a run names. A folder's run stands for that folder alone, never
 * for a file in it, which the runner may not have taken as a suite; so pkgProved's cover is not asked here.
 * @param {string|null} record the package record's text
 * @param {string} tree the package's own tree id
 * @param {string} pkg the package folder relative to the root, `.` for the root
 * @param {string[]} [paths] what the run is narrowed to, none for a whole run
 * @returns {string[]|null} each path's newest mark, the newest whole run's alone for a whole run; null when one has none
 */
export function pkgMarks(record, tree, pkg, paths = []) {
  const marked = pkgLines(record).filter((line) => line.tree === tree && line.pkg === pkg && line.mark !== null);
  const naming = paths.length === 0
    ? [marked.findLast((line) => line.paths.length === 0)]
    : paths.map((at) => marked.findLast((line) => line.paths.includes(at)));
  return naming.includes(undefined) ? null : naming.map((line) => line.mark);
}

/**
 * Whether the suite record holds the tree: the first line equal to a
 * non-empty tree id.
 * @param {string|null} record the suite record's text
 * @param {string|null} tree the tree id
 * @returns {boolean}
 */
export function suiteProved(record, tree) {
  if (!tree || typeof record !== 'string') return false;
  const recorded = record.split('\n')[0];
  return recorded !== '' && recorded === tree;
}

/**
 * The recorded root run's wall time: the suite record's `ms=<n>` line, which
 * suiteRecordText writes and an older record may lack.
 * @param {string|null} record the suite record's text
 * @returns {number|null} the milliseconds, null when the record carries none
 */
export function suiteRecordMs(record) {
  if (typeof record !== 'string') return null;
  const match = /^ms=(\d+)$/m.exec(record);
  return match ? Number(match[1]) : null;
}

/**
 * Whether the package record says a file ran green on the tree, in a whole run
 * of its package or in one narrowed to it; with no file, whether the whole package did.
 * @param {string|null} record the package record's text
 * @param {string|null} tree the package's own tree id
 * @param {string} pkg the package folder relative to the root, `.` for the root
 * @param {string} [file] the file, from the package's folder with `/` between its parts
 * @returns {boolean}
 */
export function pkgProved(record, tree, pkg, file) {
  if (!tree || !pkg) return false;
  return pkgLines(record).some((line) => line.tree === tree && line.pkg === pkg
    && (line.paths.length === 0 || (file !== undefined && coversFile(line.paths, file))));
}

/**
 * Whether a parsed package.json declares scripts.test as a non-empty string.
 * @param {*} pkg the parsed file
 * @returns {boolean}
 */
export function hasTestScript(pkg) {
  const test = pkg && typeof pkg === 'object' ? pkg.scripts?.test : undefined;
  return typeof test === 'string' && test.length > 0;
}

/**
 * The nearest folder at or above `rel`, short of the root, that `tested`
 * says declares a test script; '' for the root's, and under node_modules
 * always the root's.
 * @param {string} rel a path relative to the root
 * @param {function} tested async, whether a folder relative to the root has a test script
 * @returns {Promise<string>}
 */
export async function testPackageDir(rel, tested) {
  if (`/${rel}/`.includes('/node_modules/')) return '';
  for (let dir = rel; dir; dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '') {
    if (await tested(dir)) return dir;
  }
  return '';
}
