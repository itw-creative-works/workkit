/**
 * workflow/lib/discussions.js: GitHub's Discussions GraphQL for the home repo:
 * its cached meta, the switch that turns them on, the category a post lands
 * in, and the list and the create of posts. The morning's marker
 * (jobs/morning/marker.js) holds one bounded read of its own. Best
 * effort: no `gh`, no network or a refusing token is a null or a failing code;
 * every answer but meta's names its cause beside it.
 * Categories cannot be created over the API.
 * Usage: const { ready, meta, enable, resolveCategory, list, create, CATEGORIES, BRIEF_CATEGORY } = require('../lib/discussions');
 */

const fs = require('fs');
const { isPlain, parseJson } = require('../../hooks/mods/settings.js');
const {
  dropLock, isFile, stateLockPath, takeLock,
} = require('./lock');
const { readJsonOrNull } = require('./read');
const { onPath, spawnSync } = require('./run');
const { spin } = require('./spin');
const { editJson } = require('./write');
const { userDir } = require('../user-dir');
const {
  GH_MISSING, GH_UNPARSED, ghSaid, readWhy,
} = require('../../hooks/mods/gh.js');

// The category the morning's brief posts in.
const BRIEF_CATEGORY = 'Brief';

// The four setup checks for, one per summary cadence plus the brief's. A repo
// without them still gets its posts, in a fallback.
const CATEGORIES = ['Daily', 'Weekly', 'Monthly', BRIEF_CATEGORY];
const FALLBACKS = ['General', 'Announcements'];

// The causes a post names that are no gh call's: a repo with no category, a post asked with nothing to send.
const NO_CATEGORY = 'the repo has no discussion category';
const UNPOSTABLE = 'the post has no body file or no category id';

// Everything about the home repo worth caching, in one round trip.
const META_QUERY = `query($owner:String!,$name:String!){
      repository(owner:$owner,name:$name){
        id
        hasDiscussionsEnabled
        discussionCategories(first:25){ nodes { id name } }
      }
    }`;

const ENABLE_MUTATION = `mutation($repoId:ID!){
    updateRepository(input:{repositoryId:$repoId, hasDiscussionsEnabled:true}){
      repository { hasDiscussionsEnabled }
    }
  }`;

const CREATE_MUTATION = `mutation($repoId:ID!,$catId:ID!,$title:String!,$body:String!){
      createDiscussion(input:{repositoryId:$repoId, categoryId:$catId, title:$title, body:$body}){
        discussion { url }
      }
    }`;

// The API takes no date argument, so the list's window is applied here.
const LIST_QUERY = `query($owner:String!,$name:String!,$catId:ID!,$limit:Int!){
      repository(owner:$owner,name:$name){
        discussions(first:$limit, categoryId:$catId, orderBy:{field:CREATED_AT, direction:DESC}){
          nodes { title createdAt body }
        }
      }
    }`;

/** The disposable cache file in the machine folder. */
const cacheFile = () => `${userDir()}/.cache.json`;

/**
 * `gh api graphql` with <fields>, its stdout and stderr read, so a failure can name gh's
 * reason. A string field goes as an `-f` pair; an array goes as written (`['-F', 'limit=50']`).
 */
const graphql = (fields) => spawnSync('gh', ['api', 'graphql', ...fields.flatMap((field) => (Array.isArray(field) ? field : ['-f', field]))], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});

/** A graphql call's result in readWhy's read shape. */
const readOf = (res) => ({ ok: res.status === 0, text: res.stdout || '', stderr: res.stderr });

/**
 * Whether the Discussions calls can run: `gh` is on PATH.
 * @returns {boolean}
 */
const ready = () => onPath('gh') !== null;

/**
 * The meta of an API answer, what the cache keeps: the node id, whether
 * Discussions are on, every category's id by its name.
 * @param {string} text the answer's JSON
 * @returns {{repositoryId: string, discussionsEnabled: boolean, categories: object}|null}
 */
const metaOf = (text) => {
  let repo;
  try {
    repo = JSON.parse(text).data.repository;
  } catch {
    return null;
  }
  const nodes = repo?.discussionCategories?.nodes;
  if (!isPlain(repo) || !Array.isArray(nodes)) return null;
  return {
    repositoryId: repo.id,
    discussionsEnabled: repo.hasDiscussionsEnabled,
    categories: Object.fromEntries(nodes.map((node) => [node.name, node.id])),
  };
};

/** The fetch: one GraphQL read of <slug>, spun with no one line; `found` null when it could not answer, `why` then its cause. */
const fetchMeta = (slug) => {
  const owner = slug.split('/')[0];
  const name = slug.split('/').pop();
  const res = spin(`reading ${slug} on GitHub`, () => graphql([`owner=${owner}`, `name=${name}`, `query=${META_QUERY}`]), { line: false });
  const found = res.status === 0 ? metaOf(res.stdout) : null;
  return { found, why: found === null ? readWhy(readOf(res)) : '' };
};

/**
 * The meta fetched past the cache, and cached.
 * @param {string} slug
 * @returns {Promise<{found: object|null, why: string}>} `found` null when the API could not answer, `why` then its cause
 */
const freshMeta = async (slug) => {
  const fetched = fetchMeta(slug);
  if (fetched.found !== null) await cache(slug, fetched.found);
  return fetched;
};

/**
 * <fresh> cached for <slug>, under the state mutex, best effort: a cache that
 * cannot be read as an object is left as it is, and lost races are re-fetched.
 */
const cache = async (slug, fresh) => {
  const file = cacheFile();
  try {
    fs.mkdirSync(userDir(), { recursive: true });
  } catch {
    return;
  }
  if (fs.existsSync(file) && !isPlain(readJsonOrNull(file))) return;
  const locked = await takeLock(stateLockPath(userDir()));
  try {
    editJson(file, (value) => {
      const kept = value.homeCache ?? {};
      if (!isPlain(kept)) throw new TypeError('homeCache is not an object');
      return { ...value, homeCache: { ...kept, [slug]: fresh } };
    }, { create: true });
  } finally {
    if (locked) dropLock(stateLockPath(userDir()));
  }
};

/** The meta as `{ found, why }`: from the cache unless <refresh>, else fetched and cached; `found` null with no `gh` or when the API could not answer, `why` then its cause. */
const readMeta = async (slug, { refresh = false } = {}) => {
  if (!ready()) return { found: null, why: GH_MISSING };
  if (!refresh) {
    const cached = readJsonOrNull(cacheFile())?.homeCache?.[slug];
    if (isPlain(cached)) return { found: cached, why: '' };
  }
  return freshMeta(slug);
};

/**
 * The home repo's meta, from the cache unless <refresh>, else fetched and
 * cached.
 * @param {string} slug `owner/name`
 * @param {{refresh?: boolean}} [opts] refresh: fetch past the cache
 * @returns {Promise<object|null>} the meta, null with no `gh` or when the API could not answer
 */
const meta = async (slug, opts) => (await readMeta(slug, opts)).found;

/**
 * Discussions turned on, after a fresh read, so a repo that
 * has them is not written to; the cache refreshed after the write.
 * @param {string} slug
 * @returns {Promise<{code: number, why: string}>} code 0 turned on, 2 already on, 1 could not, `why` then its cause
 */
const enable = async (slug) => {
  if (!ready()) return { code: 1, why: GH_MISSING };
  const { found, why } = await freshMeta(slug);
  if (found === null) return { code: 1, why };
  if (found.discussionsEnabled === true) return { code: 2, why: '' };
  if (!found.repositoryId) return { code: 1, why: GH_UNPARSED };
  const res = spin('turning Discussions on', () => graphql([`repoId=${found.repositoryId}`, `query=${ENABLE_MUTATION}`]), { line: false });
  if (res.status !== 0) return { code: 1, why: ghSaid(res) };
  await meta(slug, { refresh: true });
  return { code: 0, why: '' };
};

/** The id <found> holds for the category <name>, or '' with none. */
const idIn = (found, name) => {
  const id = isPlain(found.categories) ? found.categories[name] : undefined;
  return typeof id === 'string' ? id : '';
};

/**
 * The category a post lands in. A miss is refreshed once (a category made by
 * hand since), then falls back to `General`, `Announcements`, and last to the
 * first category the repo has, so a repo whose categories were renamed still
 * has somewhere to publish.
 * @param {string} slug `owner/name`
 * @param {string} name the category asked for
 * @returns {Promise<{found: {id: string, name: string, fellBack: boolean}|null, why: string}>} fellBack: the name
 *   is not the one asked for; `found` null when the API could not answer or the repo has no category, `why` then its cause
 */
const resolveCategory = async (slug, name) => {
  let read = await readMeta(slug);
  if (read.found !== null && !idIn(read.found, name)) read = await readMeta(slug, { refresh: true });
  const { found, why } = read;
  if (found === null) return { found: null, why };
  const landed = [name, ...FALLBACKS].find((candidate) => idIn(found, candidate));
  if (landed !== undefined) return { found: { id: idIn(found, landed), name: landed, fellBack: landed !== name }, why: '' };
  const [first] = Object.entries(isPlain(found.categories) ? found.categories : {});
  if (first === undefined || typeof first[1] !== 'string' || !first[1]) return { found: null, why: NO_CATEGORY };
  return { found: { id: first[1], name: first[0], fellBack: first[0] !== name }, why: '' };
};

/**
 * The posts in a category since a moment, newest first. The category resolves
 * as resolveCategory does, fallback included.
 * @param {string} slug `owner/name`
 * @param {string} category
 * @param {string} since an ISO 8601 moment; a post created at it is kept
 * @param {number} [limit] the most posts read
 * @returns {Promise<{posts: Array<{title: string, createdAt: string, body: string}>|null, why: string}>} `posts`
 *   null when the API could not answer, `why` then its cause
 */
const list = async (slug, category, since, limit = 50) => {
  const { found, why } = await resolveCategory(slug, category);
  if (found === null) return { posts: null, why };
  const owner = slug.split('/')[0];
  const name = slug.split('/').pop();
  const res = spin(`reading what ${slug} already carries`, () => graphql([
    `owner=${owner}`, `name=${name}`, `catId=${found.id}`, ['-F', `limit=${limit}`], `query=${LIST_QUERY}`,
  ]), { line: false });
  const answer = res.status === 0 ? parseJson(res.stdout) : null;
  if (answer === null) return { posts: null, why: readWhy(readOf(res)) };
  const nodes = answer.data?.repository?.discussions?.nodes;
  if (!Array.isArray(nodes)) return { posts: [], why: '' };
  return { posts: nodes.filter((node) => isPlain(node) && typeof node.createdAt === 'string' && node.createdAt >= since), why: '' };
};

/**
 * One summary or brief posted. The body is a file, sent verbatim by `gh`'s
 * `@file` form; the category is an id the caller resolved, so it can report a
 * fallback.
 * @param {string} slug `owner/name`
 * @param {string} categoryId
 * @param {string} title
 * @param {string} bodyFile
 * @returns {Promise<{url: string|null, why: string}>} the post's URL; null when the body file or the category id
 *   is missing, the API refused or its answer holds none, `why` then its cause
 */
const create = async (slug, categoryId, title, bodyFile) => {
  if (!ready()) return { url: null, why: GH_MISSING };
  if (!isFile(bodyFile) || !categoryId) return { url: null, why: UNPOSTABLE };
  const { found, why } = await readMeta(slug);
  if (found === null) return { url: null, why };
  const repoId = found.repositoryId;
  if (typeof repoId !== 'string' || !repoId) return { url: null, why: GH_UNPARSED };
  const res = spin(`posting ${title}`, () => graphql([
    `repoId=${repoId}`, `catId=${categoryId}`, `title=${title}`, ['-F', `body=@${bodyFile}`], `query=${CREATE_MUTATION}`,
  ]), { line: false });
  const url = res.status === 0 ? parseJson(res.stdout)?.data?.createDiscussion?.discussion?.url : undefined;
  if (typeof url === 'string' && url) return { url, why: '' };
  return { url: null, why: readWhy(readOf(res)) };
};

module.exports = {
  ready, meta, enable, resolveCategory, list, create, CATEGORIES, BRIEF_CATEGORY,
};
