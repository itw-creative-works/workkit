/**
 * hooks/mods/own-repos.js: which repos are a Claude session's own, the one rule
 * safety:reach-guard judges a creation by and safety:owner-pass writes a named
 * repo's grant by, so no grant is written that no creation would use.
 */

import { crewRecordOf } from './crew.js';
import { userDirOf } from './log.js';
import { crewRecordPath } from './markers.js';
import { ghRepoIsHere, homeRepoOf, repoSlug } from './optin.js';
import { openLines } from './owner-pass.js';
import { rootSettings } from './settings.js';

/**
 * Whether a repo is one of those owned, where a creation needs no grant and uses none, any letter case.
 * The home repo is never owned, from its own session either.
 * @param {string} slug the repo, owner/name
 * @param {Array<string|null>} owned the session's own repos (ownRepos), '' and null for none
 * @param {string|null} home the home repo's slug (homeRepoOf in optin.js)
 * @returns {boolean}
 */
export const ownsRepo = (slug, owned, home) => !ghRepoIsHere(slug, home) && owned.some((own) => ghRepoIsHere(slug, own));

/**
 * The repo root of the session's project root, its crew record's `cwd`; null with no
 * session id, no record, or a root in no repo.
 * @param {{env: object, read: function, top: function}} facts the call's facts (facts.js bashFacts), the session
 *   `env`'s CLAUDE_CODE_SESSION_ID
 * @returns {Promise<string|null>}
 */
export async function sessionRoot(facts) {
  const session = facts.env.CLAUDE_CODE_SESSION_ID;
  const record = session ? crewRecordOf(await facts.read(crewRecordPath(session, userDirOf(facts.env)))) : null;
  return record ? facts.top(record.cwd) : null;
}

// The public repo a repo root's merged settings pair it with (`public`), null for none.
async function pairOf(root, facts) {
  if (!root) return null;
  const repo = (await rootSettings(root, facts.env, facts)).public;
  return typeof repo === 'string' && repo !== '' ? repo : null;
}

/**
 * The session's own repo and the public repo it pairs with: its project root's origin and pair, else,
 * with no session repo of its own, the cwd's.
 * @param {{cwd: string, env: object, read: function, top: function, run: function, pluginRoot: string}} facts as sessionRoot takes them
 * @param {(root: string) => Promise<string>} [slugOf] a repo root's origin slug, '' for none; git's answer by default
 * @returns {Promise<{own: string, pair: string|null, here: string, herePair: string|null, root: string|null, session: string|null}>}
 *   `own` '' for none; the cwd's slug (`here`) and public pair; the cwd's repo root and the session's
 */
export async function ownRepos(facts, slugOf = (root) => repoSlug(root, facts.run)) {
  const root = await facts.top(facts.cwd);
  const here = root ? await slugOf(root) : '';
  const session = await sessionRoot(facts);
  const sessionSlug = session ? await slugOf(session) : '';
  const herePair = await pairOf(root, facts);
  return {
    own: sessionSlug || here,
    pair: sessionSlug ? await pairOf(session, facts) : herePair,
    here,
    herePair,
    root,
    session,
  };
}

/**
 * The rule ownsRepo states over the session's own repos (ownRepos) and the machine's home repo, read once.
 * @param {object} facts ownRepos' facts
 * @param {(root: string) => Promise<string>} [slugOf] ownRepos'
 * @returns {Promise<(slug: string) => boolean>}
 */
export async function ownedBy(facts, slugOf) {
  const { own, pair } = await ownRepos(facts, slugOf);
  const home = await homeRepoOf(facts.env, facts.read);
  return (slug) => ownsRepo(slug, [own, pair], home);
}

/**
 * An owner prompt's read with no grant on the session's own repos (ownedBy), where a creation uses none: a
 * name there adds no line, and an approved ask to make an item there is removed as a refused one is.
 * @param {object} said wordsIn's read (triggers.js), `repos` the granted slugs
 * @param {object} facts ownRepos' facts
 * @param {(root: string) => Promise<string>} [slugOf] ownRepos'
 * @returns {Promise<object>} `said`, its `repos`, `approved` and `refused` so
 */
export async function withoutOwn(said, facts, slugOf) {
  const asks = openLines(said.approved.join('\n')).filter(({ act }) => act === 'create');
  if (said.repos.length === 0 && asks.length === 0) return said;
  const isOwned = await ownedBy(facts, slugOf);
  const owned = asks.filter(({ target }) => isOwned(target)).map(({ line }) => line);
  return {
    ...said,
    repos: said.repos.filter((slug) => !isOwned(slug)),
    approved: said.approved.filter((line) => !owned.includes(line)),
    refused: [...said.refused, ...owned],
  };
}
