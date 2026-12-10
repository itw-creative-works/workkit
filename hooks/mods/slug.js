/**
 * hooks/mods/slug.js: what a repo is called, for the hooks module. The
 * module's copy of slugFromRemote, slugFromGhRepo, ghHostsOf and ghDefaultRepo in workflow/slug.js, shape for shape, since
 * the session's hooks module cannot import CommonJS: change both together.
 */

/**
 * `owner/repo` from a git remote URL or a local path in either separator,
 * null when it names none.
 * @param {string} url the remote
 * @returns {string|null}
 */
export function slugFromRemote(url) {
  if (!url) return null;
  const trimmed = url.trim().replace(/[/\\]+$/, '').replace(/\.git$/, '');
  const m = trimmed.match(/[:/\\]([^:/\\]+)[/\\]([^/\\]+)$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * `owner/repo` from a repo as gh takes one (`--repo`, GH_REPO): `owner/repo`,
 * `host/owner/repo` or a remote URL; null when it names none.
 * @param {string} name
 * @returns {string|null}
 */
// The leading slash lets a bare owner/repo through the remote rule's path match.
export function slugFromGhRepo(name) {
  return name ? slugFromRemote(`/${name}`) : null;
}

// gh's rank of a remote by its name, any letter case: these first, in this order, then the rest by name.
const GH_REMOTE_RANK = ['upstream', 'github', 'origin'];

// The host gh always knows; gh reads every `*.github.com` (ssh.github.com among them) as it.
const GITHUB_HOST = 'github.com';

/**
 * The host of a remote URL, lowercased, as gh reads it: `https://` or `ssh://` (a user and a
 * port dropped), or the SSH shorthand `[user@]host:path`; null for a local path.
 * @param {string|undefined} url
 * @returns {string|null}
 */
function remoteHost(url) {
  const trimmed = (url ?? '').trim();
  // A one-letter host is a Windows drive letter, and a `scheme://` url with none (file:///x) a local path, never a shorthand.
  const m = trimmed.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^:/]+)/i) ?? trimmed.match(/^(?:[^@/:\\]*@)?([^@/:\\]{2,}):(?!\/\/)/);
  if (!m) return null;
  const host = m[1].toLowerCase();
  return host.endsWith(`.${GITHUB_HOST}`) ? GITHUB_HOST : host;
}

/**
 * The hosts gh resolves a repo's remotes on, lowercased, once each: GH_HOST alone when set, since
 * gh then takes only a remote on it; else github.com and each top-level key of its hosts.yml text.
 * @param {string|null} text hosts.yml's text, null when there is none
 * @param {string} [ghHost] GH_HOST
 * @returns {string[]}
 */
export function ghHostsOf(text, ghHost) {
  if (ghHost?.trim()) return [ghHost.trim().toLowerCase()];
  const keys = (text ?? '').split(/\r?\n/).map((line) => line.match(/^([^\s#][^:]*):/)?.[1]);
  return [...new Set([GITHUB_HOST, ...keys].filter(Boolean).map((host) => host.trim().toLowerCase()))];
}

/**
 * `owner/repo` a gh call naming no repo acts on, picked from the remotes as gh picks it: of
 * the remotes on a host gh knows (every remote with a host when none is; a local path has
 * none and never counts), the one whose `gh-resolved` is
 * set (`base` its own url, any other value an `owner/repo`), else the first by name,
 * `upstream`, `github`, `origin` (any letter case), then the rest in name order.
 * @param {string|null} remotes the stdout of `git config --get-regexp ^remote\.`
 * @param {string[]|null} hosts the hosts gh resolves remotes on (ghHostsOf), any letter case; null counts every remote with a host
 * @returns {string|null} null when no remote names a repo
 */
export function ghDefaultRepo(remotes, hosts) {
  const byName = new Map();
  for (const line of (remotes ?? '').split(/\r?\n/)) {
    const m = line.match(/^remote\.(\S+)\.(url|gh-resolved) (.*)$/);
    if (!m) continue;
    const remote = byName.get(m[1]) ?? {};
    remote[m[2]] ??= m[3];
    byName.set(m[1], remote);
  }
  const rank = (name) => (GH_REMOTE_RANK.includes(name.toLowerCase()) ? GH_REMOTE_RANK.indexOf(name.toLowerCase()) : GH_REMOTE_RANK.length);
  const byRank = ([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : Number(a > b));
  const known = (remote) => hosts === null || hosts.some((host) => host.toLowerCase() === remoteHost(remote.url));
  // A remote with no host (a local path in any spelling) never names a repo: gh skips one.
  const all = [...byName].filter(([, remote]) => remoteHost(remote.url) !== null).sort(byRank).map(([, remote]) => remote);
  // None on a known host (an ssh alias gh resolves and the kit cannot): gh refuses, so every remote with a host counts.
  const ranked = all.some(known) ? all.filter(known) : all;
  const resolved = ranked.find((remote) => remote['gh-resolved']);
  if (resolved) return resolved['gh-resolved'] === 'base' ? slugFromRemote(resolved.url) : slugFromGhRepo(resolved['gh-resolved']);
  return ranked.map((remote) => slugFromRemote(remote.url)).find(Boolean) ?? null;
}
