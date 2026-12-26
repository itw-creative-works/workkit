/**
 * hooks/mods/reload-guard.js: workflow:reload-guard's one nag per change to a
 * surface that loads at session start, and one line per plugin in use whose
 * version or release changed (docs/hooks.md § workflow:reload-guard).
 */

import { parseJson } from './settings.js';

const NOTICE = 'workkit changed since this session loaded. /reload-plugins picks up new agents/skills, hook wiring and the hooks module; engine edits are already live';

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
 * One line per plugin whose text now differs from the session start's and
 * from the text last told; a plugin missing now or new since the start says nothing.
 * @param {Object<string, string>} saved the texts at session start
 * @param {Object<string, string>} told the text last told per plugin
 * @param {Object<string, string>} now the texts now
 * @returns {string[]}
 */
export function pluginNotices(saved, told, now) {
  return Object.entries(now)
    .filter(([name, text]) => saved[name] !== undefined && text !== saved[name] && text !== told[name])
    .map(([name, text]) => `${name} updated from ${saved[name]} to ${text} since this session started: restart to load it.`);
}
