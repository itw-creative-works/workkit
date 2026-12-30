/**
 * hooks/mods/reload-guard.js: workflow:reload-guard's one nag per change to a
 * surface that loads as a chat opens, and one line per plugin in use whose
 * version or release changed: the stamp at the opening, by file reads alone, the
 * plugins' texts of that moment at the first message, and each prompt's compare
 * (docs/hooks.md § workflow:reload-guard).
 */

import { homeOf } from './log.js';
import { windowsKit } from './markers.js';
import { parseJson } from './settings.js';

const NOTICE = 'workkit changed since this session loaded. /reload-plugins picks up new agents/skills, hook wiring and the hooks module; engine edits are already live';

// The names in the session's store: the hook's record, `{ stamp, notified, plugins, told }`, and the plugins in use at
// the opening (pluginsInUse), which the first message makes the record's `plugins` of.
const RECORD = 'reload-guard';
const OPENED_WITH = 'plugins-in-use';

// The read of the newest release a folder is on.
const RELEASE = ['git', 'describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'];

/**
 * The load-time surface files, relative to the plugin root: `agents/*.md`,
 * each skill's SKILL.md, hooks/register.js, hooks/engine.js, every file under hooks/mods
 * at any depth, and the three files a session's mod loads from outside it, the
 * lexer, serial-name.js and the issue format's definition.
 * @param {function} list async, a folder's entries (`{ name, kind }`) by its
 *   path from the root, [] when it is not there, a rejection when it cannot be read
 * @returns {Promise<string[]>}
 */
export async function surfacePaths(list) {
  const under = async (dir) => (await Promise.all((await list(dir)).map((f) => (f.kind === 'dir'
    ? under(`${dir}/${f.name}`) : [`${dir}/${f.name}`])))).flat();
  const [agents, skills, mods] = await Promise.all([list('agents'), list('skills'), under('hooks/mods')]);
  return [
    ...agents.filter((f) => f.name.endsWith('.md')).map((f) => `agents/${f.name}`),
    ...skills.map((f) => `skills/${f.name}/SKILL.md`),
    'hooks/register.js',
    'hooks/engine.js',
    'packages/core/test/lib/lexer.js',
    'packages/core/test/lib/serial-name.js',
    'tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js',
    ...mods,
  ];
}

/**
 * The load-time surfaces as one text: hooks.json by CONTENT, since a rewrite
 * that lands the same wiring is no change, then each file and its mtime in
 * byte order; the LIST counts too, so a brand-new file is a change.
 * @param {string} hooksJson hooks/hooks.json's text, '' when absent
 * @param {{path: string, mtimeMs: number}[]} surfaces the surface files
 * @returns {string}
 */
export function reloadFingerprint(hooksJson, surfaces) {
  const rows = surfaces.map(({ path, mtimeMs }) => `${path} ${mtimeMs}`);
  rows.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `${hooksJson}${rows.map((row) => `${row}\n`).join('')}`;
}

/**
 * The nag for a prompt, or null: no stamp yet (the caller stamps silently),
 * nothing changed since the stamp, or this change was already told.
 * @param {{stamp?: string, notified?: string}|string|null|undefined} stamp the
 *   session's record: the stamp, and the fingerprint last told
 * @param {string} fingerprint the surfaces now
 * @returns {string|null}
 */
export function reloadGuardContext(stamp, fingerprint) {
  const held = typeof stamp === 'string' ? { stamp } : stamp;
  if (!held?.stamp || held.stamp === fingerprint || held.notified === fingerprint) return null;
  return NOTICE;
}

/**
 * The plugins in use, keyed by name: each `installed_plugins.json` record
 * (its name the id before `@`, its folder its marketplace's `installLocation`)
 * and each plugin folder by its manifest, so one name met twice is one entry.
 * @param {{installed: string|null, marketplaces: string|null, dirs: {folder: string, manifest: string|null}[]}} files
 *   the two Claude files' texts and each plugin folder with its manifest's text
 * @returns {Object<string, {versions: string[], folders: string[]}>}
 */
export function pluginsInUse({ installed, marketplaces, dirs }) {
  const plugins = {};
  const add = (name, versions, folder) => {
    const held = plugins[name] ?? (plugins[name] = { versions: [], folders: [] });
    for (const version of versions) {
      if (typeof version === 'string' && version && !held.versions.includes(version)) held.versions.push(version);
    }
    if (typeof folder === 'string' && folder && !held.folders.includes(folder)) held.folders.push(folder);
  };
  const places = parseJson(marketplaces) ?? {};
  for (const [id, records] of Object.entries(parseJson(installed)?.plugins ?? {})) {
    const at = id.indexOf('@');
    if (at <= 0) continue;
    add(id.slice(0, at), (Array.isArray(records) ? records : []).map((record) => record?.version), places[id.slice(at + 1)]?.installLocation);
  }
  for (const { folder, manifest } of dirs) {
    const plugin = parseJson(manifest);
    if (typeof plugin?.name === 'string' && plugin.name) add(plugin.name, [plugin.version], folder);
  }
  return plugins;
}

/**
 * Each plugin's saved text: its versions, then its folders' distinct tags,
 * each part sorted so a reordered record is no change, joined by `, `; a
 * plugin with no text is left out.
 * @param {Object<string, {versions: string[], folders: string[]}>} inUse pluginsInUse's map
 * @param {Object<string, string|null>} tags each folder's release tag, null for none
 * @returns {Object<string, string>}
 */
export function pluginStamp(inUse, tags) {
  const stamp = {};
  for (const [name, { versions, folders }] of Object.entries(inUse)) {
    const found = [...new Set(folders.map((folder) => tags[folder]).filter(Boolean))].sort();
    const text = [...[...versions].sort(), ...found].join(', ');
    if (text) stamp[name] = text;
  }
  return stamp;
}

/**
 * One line per plugin whose text now differs from the one the chat opened with and
 * from the text last told; a plugin missing now or new since the opening says nothing.
 * @param {Object<string, string>} saved the texts at the opening
 * @param {Object<string, string>} told the text last told per plugin
 * @param {Object<string, string>} now the texts now
 * @returns {string[]}
 */
export function pluginNotices(saved, told, now) {
  return Object.entries(now)
    .filter(([name, text]) => saved[name] !== undefined && text !== saved[name] && text !== told[name])
    .map(([name, text]) => `${name} updated from ${saved[name]} to ${text} since this session started: restart to load it.`);
}

// The load-time surfaces' fingerprint, digested: the files a session reads
// once, this module's own among them. File reads alone.
async function fingerprintOf(io, env) {
  const root = env.WORKKIT_RELOAD_GUARD_ROOT || io.pluginRoot;
  const [paths, hooksJson] = await Promise.all([surfacePaths((dir) => io.entries(`${root}/${dir}`)), io.read(`${root}/hooks/hooks.json`)]);
  const stats = await Promise.all(paths.map((path) => io.stat(`${root}/${path}`)));
  const surfaces = paths.flatMap((path, i) => (stats[i] === null ? [] : [{ path, mtimeMs: stats[i].mtimeMs }]));
  return io.sha1(reloadFingerprint(hooksJson ?? '', surfaces));
}

// The plugins in use now (pluginsInUse): Claude Code's two plugin files and each
// CLAUDE_CODE_PLUGIN_DIRS folder's manifest. File reads alone.
async function inUseOf(io, env) {
  const plugins = `${homeOf(env)}/.claude/plugins`;
  const folders = (env.CLAUDE_CODE_PLUGIN_DIRS ?? '').split(windowsKit(io.pluginRoot) ? ';' : ':').filter(Boolean);
  const [installed, marketplaces, dirs] = await Promise.all([
    io.read(`${plugins}/installed_plugins.json`),
    io.read(`${plugins}/known_marketplaces.json`),
    Promise.all(folders.map(async (folder) => ({ folder, manifest: await io.read(`${folder}/.claude-plugin/plugin.json`) }))),
  ]);
  return pluginsInUse({ installed, marketplaces, dirs });
}

// A folder's release tag, or, given a moment in milliseconds, the one it was on then, by git's own log of HEAD, whose
// moments are whole seconds. A folder that keeps no such log answers as it stands now.
async function releaseOf(io, cwd, at) {
  const read = async (...rev) => {
    const tag = await io.run([...RELEASE, ...rev], { cwd });
    return tag.exitCode === 0 ? tag.stdout.trim() || null : null;
  };
  return (at === null ? null : await read(`HEAD@{${Math.floor(at / 1000)}}`)) ?? read();
}

// Each plugin's text (pluginStamp), one tag read per distinct folder: now, or at a moment.
async function textsOf(io, inUse, at = null) {
  const folders = [...new Set(Object.values(inUse).flatMap((plugin) => plugin.folders))];
  const tags = await Promise.all(folders.map(async (folder) => [folder, await releaseOf(io, folder, at)]));
  return pluginStamp(inUse, Object.fromEntries(tags));
}

/**
 * The opening's stamp, which starts no program: the surfaces' fingerprint in the
 * record, and the plugins in use beside it, for the first message to read their releases by.
 * @param {object} io the engine calls register.js hands over (`ioOf`), their store the session's
 * @param {object} env the variables the module read
 */
export async function reloadStampGather(io, env) {
  const [stamp, inUse] = await Promise.all([fingerprintOf(io, env), inUseOf(io, env)]);
  await io.storeSet(RECORD, { stamp });
  await io.storeSet(OPENED_WITH, inUse);
}

/**
 * The first message's step, once the stamp is there: the record's `plugins`, each text as it was at the opening.
 * @param {object} io reloadStampGather's
 * @param {number|null} at the moment of the opening, in milliseconds
 * @returns {Promise<null>} no context
 */
export async function reloadPluginsGather(io, at) {
  const [held, inUse] = await Promise.all([io.storeGet(RECORD), io.storeGet(OPENED_WITH)]);
  if (held?.stamp && inUse) await io.storeSet(RECORD, { ...held, plugins: await textsOf(io, inUse, at) });
  return null;
}

/**
 * A prompt's compare: the workkit notice and each plugin line, one context entry. No stamp yet stamps silently.
 * @param {object} io reloadStampGather's
 * @param {object} env the variables the module read
 * @returns {Promise<{context: string, over: () => Promise<void>}|null>} `over` says each plugin line to the owner and
 *   records what was told; null for nothing new
 */
export async function reloadPromptGather(io, env) {
  const [held, fingerprint, plugins] = await Promise.all([io.storeGet(RECORD), fingerprintOf(io, env), inUseOf(io, env).then((inUse) => textsOf(io, inUse))]);
  if (!held?.stamp) {
    await io.storeSet(RECORD, { stamp: fingerprint, plugins });
    return null;
  }
  const notice = reloadGuardContext(held, fingerprint);
  const lines = pluginNotices(held.plugins ?? {}, held.told ?? {}, plugins);
  if (!notice && lines.length === 0) return null;
  const over = async () => {
    for (const line of lines) io.log(`workflow:reload-guard: ${line}`);
    await io.storeSet(RECORD, { ...held, ...(notice ? { notified: fingerprint } : {}), told: { ...held.told, ...plugins } });
  };
  return { context: [notice, ...lines].filter(Boolean).join('\n'), over };
}
