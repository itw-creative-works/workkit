/**
 * hooks/mods/optin.js: the kit's own repo, the roster's one reader, its enabled roots and their slugs, whether a repo takes part in
 * the kit, the names the owner gives repos by, a folder's origin slug and the repo gh acts on from it, a file's path from
 * its repo root (and whether it sits in the repo's own `.workkit/`), the root of the repo holding a folder, and the
 * folder a gh journal line's call acted on.
 */

import { settingsOptedIn } from './gate.js';
import { homeOf, rosterFile, userDirOf } from './log.js';
import { absolutePath, windowsKit } from './markers.js';
import { failed } from './runs.js';
import { homeSlugOf, isPlain, parseJson, repoSettingsFile } from './settings.js';
import { ghDefaultRepo, ghHostsOf, slugFromRemote } from './slug.js';

/** The kit's own repo, owner/name as the caller template spells it; GitHub and ghRepoIsHere read it case-blind. */
export const KIT_REPO = 'itw-creative-works/workkit';

/**
 * This machine's roster, `<user dir>/.repos.json`, parsed; null when absent
 * or unreadable.
 * @param {object} env the variables the module read
 * @param {function} read async, a file's text or null
 * @returns {Promise<object|null>}
 */
export async function rosterOf(env, read) {
  return parseJson(await read(rosterFile(userDirOf(env))));
}

/**
 * The paths of the roster's enabled entries, in its order: the one rule for
 * which roster repos are in.
 * @param {object|null} roster the parsed roster (rosterOf)
 * @returns {string[]}
 */
export function enabledRoots(roster) {
  return Object.entries(roster?.repos ?? {}).filter(([, state]) => state === 'enabled').map(([path]) => path);
}

/**
 * The rostered folder whose origin is `slug`, any letter case, enabled
 * entries only (enabledRoots), each origin read from its git config (configSlug).
 * @param {string} slug the repo, owner/name
 * @param {object|null} roster the parsed roster (rosterOf)
 * @param {function} read async, a file's text or null
 * @param {function} slugOf async, a folder's origin slug as git answers it, for a config only git can read
 * @returns {Promise<string|null>}
 */
export async function rosterPath(slug, roster, read, slugOf) {
  // The origin, never the remote gh takes: a rostered fork clone's upstream is someone else's repo.
  for (const path of enabledRoots(roster)) {
    if (ghRepoIsHere(slug, await configSlug(path, read, slugOf))) return path;
  }
  return null;
}

/**
 * The origin slug of every enabled repo on this machine's roster (enabledRoots), '' for one with none; none
 * at all for a roster that is absent or does not parse.
 * @param {object} env the variables the module read
 * @param {function} read async, a file's text or null
 * @param {function} slugOf rosterPath's
 * @returns {Promise<string[]>}
 */
export async function rosterSlugs(env, read, slugOf) {
  return Promise.all(enabledRoots(await rosterOf(env, read)).map((dir) => configSlug(dir, read, slugOf)));
}

// One git config value as git reads it: leading blanks dropped, quotes
// removed, `\t` `\n` `\b` and `\x` unescaped, an unquoted `#` or `;` ending it.
const configValue = (raw) => {
  let out = '';
  let blanks = 0;
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (!quoted && /\s/.test(c)) {
      if (out) blanks++;
      continue;
    }
    if (!quoted && (c === '#' || c === ';')) break;
    out += ' '.repeat(blanks);
    blanks = 0;
    if (c === '"') quoted = !quoted;
    else if (c === '\\' && i + 1 < raw.length) out += { t: '\t', n: '\n', b: '\b' }[raw[++i]] ?? raw[i];
    else out += c;
  }
  return out;
};

// A config's lines as git reads them: one ending in an unescaped `\` outside a
// comment goes on into the next, the `\` and the line break dropped.
const configLines = (config) => {
  const lines = [];
  let held = '';
  for (const raw of (config ?? '').split(/\r?\n/)) {
    const line = held + raw;
    held = !/^\s*[#;]/.test(line) && /(?:^|[^\\])(?:\\\\)*\\$/.test(line) ? line.slice(0, -1) : '';
    if (!held) lines.push(line);
  }
  if (held) lines.push(held);
  return lines;
};

// The sections that make git's origin another than the file's own text: a file
// read in (`include`, `includeIf`) or a url rewrite (`url.<base>.insteadOf`).
const ELSEWHERE = new Set(['include', 'includeif', 'url']);

/** What originUrlOf answers for a config only git can read to its origin. */
const ASK_GIT = Symbol('ask git');

/**
 * The first `remote.origin.url` of a git config's text, as `git remote get-url
 * origin` reads it: the section either spelled `[remote "origin"]` or
 * `[remote.origin]`, the key in any letter case; null when it has none; ASK_GIT
 * when the config holds an ELSEWHERE section, whose answer is git's alone.
 * @param {string|null} config the config file's text
 * @returns {string|null|symbol}
 */
function originUrlOf(config) {
  let section = '';
  let url = null;
  for (const text of configLines(config)) {
    let line = text.trim();
    const header = line.match(/^\[\s*([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\](.*)$/);
    if (header) {
      const name = header[1].toLowerCase();
      if (ELSEWHERE.has(name.split('.')[0])) return ASK_GIT;
      section = header[2] === undefined ? name : `${name}.${header[2].replace(/\\(.)/g, '$1')}`;
      line = header[3].trim();
    }
    const entry = line.match(/^([A-Za-z][\w-]*)\s*=(.*)$/);
    if (url === null && entry && section === 'remote.origin' && entry[1].toLowerCase() === 'url') url = configValue(entry[2]);
  }
  return url;
}

// A path git names inside a git folder, joined to the folder it is relative to.
const gitPathFrom = (base, named) => (absolutePath(named) ? named : `${base}/${named}`);

// A config's origin slug, '' for none; git asked for the folder (`{ git: dir }`) where only it can say.
function* slugIn(dir, config) {
  const url = originUrlOf(config);
  return url === ASK_GIT ? yield { git: dir } : slugFromRemote(url) ?? '';
}

// The files git reads from a folder to its origin, yielded one at a time, each
// answered with its text or null: `.git/config`, else a `.git` file's
// `gitdir:` and that folder's `commondir` (a worktree's) to the config.
function* originWalk(dir) {
  const own = yield `${dir}/.git/config`;
  if (own !== null) return yield* slugIn(dir, own);
  const gitFile = (yield `${dir}/.git`)?.match(/^gitdir: (.+?)\s*$/);
  if (!gitFile) return '';
  const gitDir = gitPathFrom(dir, gitFile[1]);
  const common = (yield `${gitDir}/commondir`)?.trim();
  return yield* slugIn(dir, yield `${common ? gitPathFrom(gitDir, common) : gitDir}/config`);
}

// A walk's answer: each file it yields read, and git asked the origin of each folder it yields as `{ git: dir }`.
async function walked(walk, read, slugOf) {
  let step = walk.next();
  while (!step.done) step = walk.next(typeof step.value === 'string' ? await read(step.value) : await slugOf(step.value.git));
  return step.value;
}

// walked through a read and a git read that answer at once, for a caller that cannot wait.
function walkedSync(walk, read, slugOf) {
  let step = walk.next();
  while (!step.done) step = walk.next(typeof step.value === 'string' ? read(step.value) : slugOf(step.value.git));
  return step.value;
}

/**
 * The origin slug of the repo whose top is `dir`, from its git config file
 * (originWalk), git asked through `slugOf` only for a config that reads in
 * another file or rewrites urls (ELSEWHERE); '' when it has none.
 * @param {string} dir the repo's top folder
 * @param {function} read async, a file's text or null
 * @param {function} slugOf async, a folder's origin slug as git answers it, '' for none (repoSlug)
 * @returns {Promise<string>}
 */
export async function configSlug(dir, read, slugOf) {
  return walked(originWalk(dir), read, slugOf);
}

/**
 * configSlug through a read and a git read that answer at once, for a caller that cannot wait.
 * @param {string} dir the repo's top folder
 * @param {function} read a file's text or null
 * @param {function} slugOf a folder's origin slug as git answers it, '' for none
 * @returns {string}
 */
export function configSlugSync(dir, read, slugOf) {
  return walkedSync(originWalk(dir), read, slugOf);
}

// The roster's folders that take part: each enabled entry (enabledRoots) whose own settings file opts it in, in the
// roster's order; none with no roster file, null for a roster that does not parse.
function* rosterWalk(machine) {
  const text = yield rosterFile(machine);
  const roster = parseJson(text);
  if (text !== null && roster === null) return null;
  const roots = [];
  for (const dir of enabledRoots(roster)) if (settingsOptedIn(yield repoSettingsFile(dir))) roots.push(dir);
  return roots;
}

// Whether a repo takes part in the kit (takesPart), what costs least asked first.
function* partWalk(slug, root, machine) {
  // The origin, never the remote gh takes (ghRepoSlug): from a fork clone, upstream is someone else's repo.
  if (root && ghRepoIsHere(slug, yield { git: root })) return true;
  if (ghRepoIsHere(slug, homeSlugIn(yield `${machine}/settings.json`))) return true;
  const roots = yield* rosterWalk(machine);
  if (roots === null) return null;
  for (const dir of roots) if (ghRepoIsHere(slug, yield* originWalk(dir))) return true;
  return false;
}

/**
 * Whether a repo takes part in the kit, any letter case: the one at `root`, the home repo, or a roster repo enabled there
 * and opted in by its own settings file. The rule's one home: the reach answers by it (takesPartSync), the gh shim's gate
 * through that, and the guard on the GitHub tools an agent has beside `gh` (issue-tools.js).
 * @param {string} slug the repo, owner/name
 * @param {string|null} root the caller's repo root, null for none
 * @param {{machine: string, read: function, slugOf: function}} from the machine folder, and configSlug's two reads
 * @returns {Promise<boolean|null>} null when the roster does not parse and the repo is neither the root's nor the home one
 */
export async function takesPart(slug, root, { machine, read, slugOf }) {
  return walked(partWalk(slug, root, machine), read, slugOf);
}

/**
 * takesPart through a read and a git read that answer at once, for a caller that cannot wait.
 * @param {string} slug the repo, owner/name
 * @param {string|null} root the caller's repo root, null for none
 * @param {{machine: string, read: function, slugOf: function}} from the machine folder, and configSlugSync's two reads
 * @returns {boolean|null} takesPart's
 */
export function takesPartSync(slug, root, { machine, read, slugOf }) {
  return walkedSync(partWalk(slug, root, machine), read, slugOf);
}

/**
 * The paths of the roster's repos that take part (rosterWalk), through a read that answers at once.
 * @param {string} machine the machine folder
 * @param {function} read a file's text or null
 * @returns {string[]|null} null for a roster that does not parse
 */
export function rosterRootsSync(machine, read) {
  return walkedSync(rosterWalk(machine), read);
}

/**
 * The names the owner may give a repo by (docs/hooks.md § Owner words): each
 * enabled roster root's folder name, lowered, a leading dot dropped, with its
 * folder. Every entry is kept: a name two entries share opens neither, and the
 * agent is told of both; each still opens in slug form.
 * @param {object} env the variables the module read
 * @param {function} read async, a file's text or null
 * @returns {Promise<Array<{name: string, dir: string}>>}
 */
export async function repoNames(env, read) {
  const nameOf = (text) => text.split(/[\\/]/).pop().replace(/^\./, '').toLowerCase();
  return enabledRoots(await rosterOf(env, read)).map((dir) => ({ name: nameOf(dir), dir }));
}

/** What parts a repo name's words, said or written. */
export const NAME_GAP = /[\s._-]+/;

/**
 * The repos a name said in plain words fits: those of that whole folder name, letter case and the marks between its words
 * aside ("the field notes repo" is `field-notes`); else those whose folder name it cuts short at the end, at a word
 * ("acme" is `acme-web`).
 * @param {string} given the name as it was written, with no owner
 * @param {Array<{name: string, dir: string}>} names repoNames' entries
 * @param {{isWhole?: boolean}} [options] `isWhole`: whole names alone
 * @returns {Array<{name: string, dir: string}>} each entry it fits, none or more than one naming no repo
 */
export function reposNamed(given, names, { isWhole = false } = {}) {
  const joined = (words) => words.join('').toLowerCase();
  const said = [given, given.trim().replace(/^the\s+/i, '').replace(/\s+repo(?:sitory)?$/i, '')].map((text) => joined(text.split(NAME_GAP)));
  const whole = names.filter(({ name }) => said.includes(joined(name.split(NAME_GAP))));
  if (isWhole || whole.length > 0) return whole;
  return names.filter(({ name }) => name.split(NAME_GAP).some((_, i, words) => i > 0 && said[1] === joined(words.slice(0, i))));
}

// The home repo a machine's settings text names (`site.repo`, homeSlugOf), null for none.
function homeSlugIn(text) {
  const machine = parseJson(text);
  return isPlain(machine) ? homeSlugOf(machine) : null;
}

/**
 * The home repo the machine's settings name (homeSlugIn), null for none.
 * @param {object} env the variables the module read
 * @param {function} read async, a file's text or null
 * @returns {Promise<string|null>}
 */
export async function homeRepoOf(env, read) {
  return homeSlugIn(await read(`${userDirOf(env)}/settings.json`));
}

/**
 * Whether the repo value names the session tree's origin, owner/name in any
 * letter case. No origin is never here.
 * @param {string} repo the repo named, owner/name
 * @param {string} here the session tree's origin slug, '' when it has none
 * @returns {boolean}
 */
export function ghRepoIsHere(repo, here) {
  return Boolean(here) && repo.toLowerCase() === here.toLowerCase();
}

/**
 * The origin slug of the git working tree at `dir`, '' when it has none (the
 * engine's rule: repoSlug in workflow/lib/repo.js).
 * @param {string} dir the folder
 * @param {function} run runs `(argv, { cwd })`, resolving `{ exitCode, stdout }`
 * @returns {Promise<string>}
 */
export async function repoSlug(dir, run) {
  const remote = await run(['git', 'remote', 'get-url', 'origin'], { cwd: dir });
  return remote.exitCode === 0 ? slugFromRemote(remote.stdout) ?? '' : '';
}

/**
 * gh's hosts file, `hosts.yml` in gh's config folder, found in gh's order:
 * GH_CONFIG_DIR, else XDG_CONFIG_HOME/gh, else on Windows APPDATA/GitHub CLI,
 * else <home>/.config/gh.
 * @param {object} env the variables
 * @param {string} platform `win32` on Windows
 * @returns {string}
 */
export function ghHostsPath(env, platform) {
  const dir = env.GH_CONFIG_DIR
    || (env.XDG_CONFIG_HOME && `${env.XDG_CONFIG_HOME}/gh`)
    || (platform === 'win32' && env.APPDATA && `${env.APPDATA}/GitHub CLI`)
    || `${homeOf(env)}/.config/gh`;
  return `${dir}/hosts.yml`;
}

/**
 * The hosts gh resolves a folder's remotes on (ghHostsOf over its hosts file's
 * text and GH_HOST), or null to count every host in a cloud session, whose
 * origin is its proxy's. The engine's twin: ghCountedHosts in workflow/lib/repo.js.
 * @param {string|null} text the hosts file's text, null when there is none
 * @param {object} env the variables: GH_HOST and CLAUDE_CODE_REMOTE
 * @returns {string[]|null}
 */
export function ghCountedHosts(text, env) {
  return env.CLAUDE_CODE_REMOTE === 'true' ? null : ghHostsOf(text, env.GH_HOST);
}

/**
 * The `owner/repo` gh acts on from `dir` for a call naming no repo, '' when
 * none: ghDefaultRepo over its remotes, each on a host ghCountedHosts counts.
 * @param {string} dir the folder
 * @param {{run: function, read: function, env: object, pluginRoot: string}} facts `run` and `read` (a file's text or null) async
 * @returns {Promise<string>}
 */
export async function ghRepoSlug(dir, { run, read, env, pluginRoot }) {
  const remotes = await run(['git', 'config', '--get-regexp', '^remote\\.'], { cwd: dir });
  if (remotes.exitCode !== 0) return '';
  const platform = windowsKit(pluginRoot) ? 'win32' : 'posix';
  return ghDefaultRepo(remotes.stdout, ghCountedHosts(await read(ghHostsPath(env, platform)), env)) ?? '';
}

/**
 * Whether `cwd` is inside a git work tree no gh call names a repo from (ghRepoSlug
 * answers none): a scratch or fixture repo, outside the pipeline. An empty cwd,
 * or one in no repo, is not.
 * @param {string} cwd the folder
 * @param {{run: function, read: function, env: object, pluginRoot: string}} facts as ghRepoSlug takes them
 * @returns {Promise<boolean>}
 */
export async function originless(cwd, facts) {
  if (!cwd) return false;
  const inside = await facts.run(['git', 'rev-parse', '--is-inside-work-tree'], { cwd });
  return inside.exitCode === 0 && (await ghRepoSlug(cwd, facts)) === '';
}

/**
 * A file's path from its repo root, through git's show-prefix run in its
 * folder, or null outside a repo.
 * @param {string} dir the file's folder
 * @param {function} run runs `(argv, { cwd })`, resolving `{ exitCode, stdout }`
 * @param {string} name the file's name
 * @returns {Promise<string|null>}
 */
export async function repoPathOf(dir, run, name) {
  const prefix = await run(['git', 'rev-parse', '--show-prefix'], { cwd: dir });
  return prefix.exitCode === 0 ? `${prefix.stdout.trim()}${name}` : null;
}

/**
 * Whether a gh call's repo is the folder's own: none named, the folder's origin
 * (repoSlug) or the repo gh acts on from it (ghRepoSlug), owner/name in any
 * letter case. No folder holds no named repo.
 * @param {string} repo the call's repo, '' for none
 * @param {string|null} dir the folder, null for none
 * @param {{run: function, read: function, env: object, pluginRoot: string}} facts as ghRepoSlug takes them
 * @returns {Promise<boolean>}
 */
export async function callIsHere(repo, dir, facts) {
  if (!repo) return true;
  if (!dir) return false;
  return ghRepoIsHere(repo, await repoSlug(dir, facts.run)) || ghRepoIsHere(repo, await ghRepoSlug(dir, facts));
}

/**
 * The folder a gh journal line's call acted on and the repo it named: the
 * call's own folder when the repo is its own (callIsHere), else the repo's
 * folder on this machine's roster, or a note, worded for workflow:snapshot,
 * when the roster holds none; workflow:public-mirror reads the folder alone.
 * @param {{dir: string, repo: string}} call the call's folder and the repo the shim resolved, '' for none
 * @param {{roster: object|null, run: function, read: function, env: object, pluginRoot: string}} facts the roster (rosterOf),
 *   and the reads callIsHere and the roster search (rosterPath) take
 * @returns {Promise<{dir: string, repo: string}|{note: string}>}
 */
export async function placeLine({ dir, repo }, facts) {
  if (await callIsHere(repo, dir, facts)) return { dir, repo };
  const folder = await rosterPath(repo, facts.roster, facts.read, (at) => repoSlug(at, facts.run));
  if (!folder) return { note: `${repo} is not opted in on this machine's workkit roster, so no snapshot was taken or dropped for it.` };
  return { dir: folder, repo };
}

/**
 * The root of the repo holding a folder, asked from the folder itself or, when
 * git cannot answer there, from the folder holding `.git` for a path inside it
 * and the nearest existing folder for one not made yet, as the shell climbs.
 * @param {string} dir the folder
 * @param {function} toplevel async, the git root asked from a folder, or null
 * @param {function} [exists] async, whether a path is there; absent, no climb
 * @returns {Promise<string|null>}
 */
export async function rootOf(dir, toplevel, exists) {
  const root = await toplevel(dir);
  if (root || !exists) return root;
  const inGit = dir.search(/\/\.git(\/|$)/);
  const at = await nearestFolder(inGit === -1 ? dir : dir.slice(0, inGit) || '/', exists);
  return at === dir ? null : toplevel(at);
}

/**
 * A path's folder; a drive root keeps its slash (`C:/`), so git never runs drive-relative.
 * @param {string} path the path, forward slashes
 * @returns {string}
 */
export const dirOf = (path) => {
  const cut = path.lastIndexOf('/');
  if (cut <= 0) return '/';
  return /^[A-Za-z]:$/.test(path.slice(0, cut)) ? path.slice(0, cut + 1) : path.slice(0, cut);
};

/**
 * The folders at and above `dir`, nearest first, as the shell climbs (dirOf): the climb stops at `/`, a drive root or a
 * path with no slash left.
 * @param {string} dir the folder
 * @returns {string[]}
 */
export function foldersUp(dir) {
  const folders = [dir];
  for (let at = dir; at.includes('/') && dirOf(at) !== at; at = dirOf(at)) folders.push(dirOf(at));
  return folders;
}

/**
 * Where a climb stops: the first of `folders` (foldersUp) that is there by `kinds` (each a stat's kind, null or left out
 * where it is not), else the last of them, there or not. The climb's one rule, nearestFolder's and filePlaceAt's.
 * @param {string[]} folders the climb, nearest first
 * @param {Record<string, string|null>} kinds each folder's kind
 * @returns {string}
 */
export const nearestOf = (folders, kinds) => folders.find((at) => (kinds[at] ?? null) !== null) ?? folders.at(-1);

/**
 * The nearest folder that is there, at or above `dir` (nearestOf over foldersUp, each folder asked of `exists`).
 * @param {string} dir the folder
 * @param {function} exists async, whether a path is there
 * @returns {Promise<string>}
 */
export async function nearestFolder(dir, exists) {
  const folders = foldersUp(dir);
  const there = await Promise.all(folders.map(exists));
  return nearestOf(folders, Object.fromEntries(folders.map((at, i) => [at, there[i] ? 'dir' : null])));
}

/**
 * A path with its `.` and `..` parts resolved, as a tool will write it; a
 * `..` above a relative path's start leaves it outside the repo, null.
 * @param {string} path the path
 * @returns {string|null}
 */
export function resolveDots(path) {
  const head = path.match(/^([A-Za-z]:)?\//)?.[0] ?? '';
  const kept = [];
  for (const part of path.slice(head.length).split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') kept.push(part);
    else if (kept.length > 0) kept.pop();
    else if (!head) return null;
  }
  return `${head}${kept.join('/')}`;
}

/**
 * The reads a written path's place is answered from (filePlaceFrom), split as the generated check's are so a caller
 * with its own io (the `$.workkit` noun's) makes them: `argv`, one git read of the repo root and git's prefix, and
 * `stats`, the folders whose kinds say where it runs (filePlaceAt): the path's folder, then each above it (foldersUp).
 * @param {{file: string}} input the path
 * @returns {{argv: string[], stats: string[]}}
 */
export const filePlaceReads = ({ file }) => ({ argv: ['git', 'rev-parse', '--show-toplevel', '--show-prefix'], stats: foldersUp(dirOf(file)) });

/**
 * The folder a written path's read runs in, from the kinds of filePlaceReads' `stats`: the nearest there (nearestOf).
 * @param {{file: string, kinds: Record<string, string|null>}} input the path, and each folder's kind, null where it is not there
 * @returns {string}
 */
export const filePlaceAt = ({ file, kinds }) => nearestOf(foldersUp(dirOf(file)), kinds);

/**
 * Where a written path sits, from its read (filePlaceReads) run in `at`: the repo root git names there, and the path
 * from that root (git's prefix there, then the rest of the path), so a linked spelling of the repo (`/tmp`, `/var` on a
 * Mac) and a folder not made yet still find both. `root` and `rel` are null in no repo, and for a read that failed as
 * the kit reads a run (`failed` in runs.js).
 * @param {{file: string, at: string, run: object}} input the path, the folder the read ran in, and its run
 * @returns {{at: string, root: string|null, rel: string|null}}
 */
export function filePlaceFrom({ file, at, run }) {
  const rest = file.slice(at.length + (at.endsWith('/') ? 0 : 1));
  const [root, prefix = ''] = failed(run) ? [] : String(run.stdout ?? '').split('\n').map((line) => line.trim());
  return root ? { at, root, rel: `${prefix}${rest}` } : { at, root: null, rel: null };
}

/**
 * Where a written path sits (filePlaceFrom), its reads made over the caller's io: each folder of `stats` statted, the
 * read run in the nearest there (filePlaceAt).
 * @param {string} file the path
 * @param {{run: function, stat: function}} io runs `(argv, { cwd })`; a path's stat, null when it is not there
 * @returns {Promise<{at: string, root: string|null, rel: string|null}>}
 */
export async function filePlaceOf(file, { run, stat }) {
  const { argv, stats } = filePlaceReads({ file });
  const there = await Promise.all(stats.map(stat));
  const at = filePlaceAt({ file, kinds: Object.fromEntries(stats.map((path, i) => [path, there[i] === null ? null : 'dir'])) });
  return filePlaceFrom({ file, at, run: await run(argv, { cwd: at }) });
}

// A path with a `.workkit` part: the only paths that can sit in their repo's own `.workkit/`.
const UNDER_WORKKIT = /(^|\/)\.workkit\//;

/**
 * A written path in its repo's own `.workkit/`: the repo root and the path from there, starting `.workkit/`
 * (filePlaceOf). Null for a path in no repo, for a `.workkit` deeper in a tree, and with no git call for a path with
 * no `.workkit` part: the one judgment safety:workkit-guard judges by and safety:work-guard leaves to it.
 * @param {string} file the path, its dots resolved (resolveDots)
 * @param {{run: function, stat: function}} io runs `(argv, { cwd })`; a path's stat, null when it is not there
 * @returns {Promise<{root: string, rel: string}|null>}
 */
export async function ownWorkkitPath(file, io) {
  if (!UNDER_WORKKIT.test(file)) return null;
  const { root, rel } = await filePlaceOf(file, io);
  return root && rel.startsWith('.workkit/') ? { root, rel } : null;
}
