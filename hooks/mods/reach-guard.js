/**
 * hooks/mods/reach-guard.js: safety:reach-guard. Holds a call that makes a new
 * issue or pull request on a repo other than the session's own (or the public
 * repo paired with it) until the owner's word opens it: the
 * session's repos pass holds an unused line of that repo (he named it, or said yes to the
 * agent's `workkit issue ask`), each good for one creation, or holds the word of a
 * step that writes there (`triage`, `checkpoint`, `ship`), or the ship pass covers
 * the repo being shipped; the home repo (`site.repo`), never the session's own, on
 * a line of its slug alone. Every other write runs; a graphql creation is judged on
 * its Repository node ids' repos. The gh shim's gate runs it first of the session's
 * gates, or alone (workflow/identity/gate.js, docs/hooks.md § safety:reach-guard).
 */

import { sessionJudges } from './gate.js';
import { nodeRead } from './gh.js';
import { creations, createsIn, stringsIn } from './graphql.js';
import { editPass, heldPass } from './markers.js';
import { ghRepoIsHere, homeRepoOf } from './optin.js';
import { ownRepos, ownsRepo, sessionRoot } from './own-repos.js';
import { STEPS, giveBack, linesOf, shipCovers, spendRepo } from './owner-pass.js';
import { isPlain, parseJson, repoSettingsFile } from './settings.js';
import { firstErrLine } from './text.js';
import { repoRoute, THREADS_ROUTE } from '../../workflow/identity/argv.js';
import { inReach } from '../../workflow/lib/reach.js';

/** A repo's issues or pull requests route itself, as a `gh api` endpoint names it, the one a POST makes a new one on: the owner and name. */
export const CREATE_PATH = repoRoute(`${THREADS_ROUTE}/?$`);

// GitHub's node ids: today's `<TYPE>_<id>` (`I_kwDO...`) and the legacy base64 `MD...` form.
const NODE_ID = /^(?:[A-Z]{1,5}_[A-Za-z0-9_-]{8,}|MD[A-Za-z0-9+/]{6,}={0,2})$/;

// The step words that cover every repo in the verb's reach but the home repo: each but `ship`, which covers the repo being shipped.
const REACH_WORDS = STEPS.filter((step) => step !== 'ship');

/** The home repo's refusal's last line: what the home repo is for. */
export const HOME_PURPOSE = 'The home repo is for big cross-repo work, a parent with a linked sub-issue holding the work in each repo; one repo\'s work is filed on that repo.';

// Whether a call is a `gh api graphql` one.
const graphqlCall = (call) => call.verb === 'api' && call.endpoint === 'graphql';

/**
 * Whether the reach-guard judges a call, one that makes a new issue or pull
 * request: `gh issue create`, `gh pr create`, `gh issue transfer`, a `gh api`
 * POST to a repo's issues or pulls route itself (CREATE_PATH), or a `gh api graphql`
 * mutation naming a creating field (createsIn) or holding a body file that did not read (`unread`).
 * @param {object} call the gate's (classify in workflow/identity/gate.js)
 * @returns {boolean}
 */
export function creates(call) {
  if (call.kind !== 'write') return false;
  if (call.verb === 'issue') return call.sub === 'create' || call.sub === 'transfer';
  if (call.verb === 'pr') return call.sub === 'create';
  if (graphqlCall(call)) return call.unread?.length > 0 || call.documents.some(createsIn);
  return call.verb === 'api' && call.method === 'POST' && CREATE_PATH.test(call.endpoint ?? '');
}

/**
 * The node ids some texts name, each once in order: a text that is one id
 * whole (a field's value), and every id written as a string literal in it (a
 * query's `"I_kwDO..."`), its escapes decoded and a literal inside one read too (stringsIn).
 * @param {string[]} texts a graphql call's field values and body files' texts
 * @returns {string[]}
 */
export function nodeIds(texts) {
  const ids = texts.flatMap((text) => [text.trim(), ...stringsIn(text)]);
  return [...new Set(ids.filter((id) => NODE_ID.test(id)))];
}

// The repo one answered node is, a Repository's own name; null for any other node, since an issue's or
// a pull request's repo is where a transfer or a branch comes from, never where the new item lands.
const nodeRepo = (node) => (isPlain(node) && typeof node.nameWithOwner === 'string' ? node.nameWithOwner : null);

/**
 * The repos a node read's run answers (nodeRead in gh.js): each Repository id's name, once,
 * any other id, or one GitHub resolves to nothing, naming none; `failed` the
 * reason when it did not answer (no JSON with `data`, or an error but an id not found).
 * @param {{exitCode: number|null, stdout: string, stderr: string}} ran the run's
 * @param {string[]} ids the ids it asked about, in order
 * @returns {{slugs: string[], failed: string|null}}
 */
export function nodeReposOf(ran, ids) {
  const answer = parseJson(ran.stdout);
  const errors = Array.isArray(answer?.errors) ? answer.errors : [];
  if (!isPlain(answer?.data) || errors.some((error) => error?.type !== 'NOT_FOUND')) {
    return { slugs: [], failed: firstErrLine(ran.stderr, `exit ${ran.exitCode}`) };
  }
  const slugs = ids.map((_, i) => nodeRepo(answer.data[`n${i}`])).filter((slug) => typeof slug === 'string' && slug !== '');
  return { slugs: slugs.filter((slug, i) => slugs.findIndex((s) => ghRepoIsHere(s, slug)) === i), failed: null };
}

// Whether a ship covers the repo of the call's own folder: the repos pass's `ship`, or the ship pass's (shipCovers).
const shipping = ({ repos, shipHeld, root }) => linesOf(repos).includes('ship') || shipCovers(shipHeld, root);

// Whether the repos pass holds a line of `slug`, which a creation there uses up (spendReachPass).
const hasLine = (slug, facts) => linesOf(facts.repos).some((line) => ghRepoIsHere(slug, line));

// Whether a step's word covers a creation on `slug`: triage or checkpoint in reach, a ship of the cwd's
// repo; never on the home repo, which takes only a line of its slug.
function onWord(slug, facts) {
  if (ghRepoIsHere(slug, facts.home)) return false;
  const lines = linesOf(facts.repos);
  return (REACH_WORDS.some((word) => lines.includes(word)) && facts.inReach(slug))
    || (shipping(facts) && ghRepoIsHere(slug, facts.here));
}

// The call as the refusal names it: `gh issue create`, `gh pr create`, `gh api post`, `gh api graphql`.
const callName = (call) => `gh ${call.verb} ${call.sub}`;

// The repos a creation lands on but a graphql one's: a transfer's destination alone, else the call's repo.
const landsOn = (call) => (call.verb === 'issue' && call.sub === 'transfer' ? [call.dest] : [call.repo]);

// How many new issues or pull requests a graphql call's documents make (creations in graphql.js).
const creationsOf = (call) => call.documents.reduce((count, document) => count + creations(document), 0);

// The refusal's ask line, for the repo `target` (`<owner/name>` for several, `each` set).
const askLine = (target, each) => `Ask the owner for his permission: record the ask, from an opted-in repo, with \`workkit issue ask ${target} <what you want to do there>\`${each ? ' for each repo' : ''}, then ask him in chat. One ask opens one new issue or pull request, so record one for each you need; his yes, in any words, opens each ask it covers. An ask waits until he answers it: put it to him again in chat whenever you ask him something else.`;

// A graphql creation's refusal before its repos are known, null for a call none holds: a body file not read,
// more than one creation, or no Repository id read (none named, none answered), its node read failed.
function graphqlHeld(call, nodes) {
  const held = (why, then) => ({ deny: `reach-guard: BLOCKED this ${callName(call)}: ${why}\n${then}` });
  if (call.unread?.length > 0) {
    return held(`a body file it sends (${call.unread.join(', ')}) could not be read, so the guard cannot tell whether it writes, or on which repo.`, 'Run it again with each body in a file the gate can read, or its value in a field.');
  }
  if (creationsOf(call) > 1) {
    return held('it makes more than one new issue or pull request in one call, and one grant opens one.', 'Make them one at a time, one call for each.');
  }
  const noRepo = () => held('it makes a new issue or pull request, and it names no repository node id the guard can read, so the guard cannot tell which repo it lands in.', 'Run it again with the repository\'s node id in the query or a field, as a plain string.');
  if (call.ids.length === 0) return noRepo();
  if (nodes.failed) {
    return held(`the read of the repos its node ids belong to (gh api graphql, node(id:) on ${nodes.ids.join(', ')}) failed: ${nodes.failed}. So the guard cannot tell which repo it writes on.`, 'Run it again once gh can read GitHub.');
  }
  return nodes.slugs.length === 0 ? noRepo() : null;
}

/**
 * reach-guard's verdict on one gh call: the block when a creation it judges (creates) lands on a repo
 * other than the session's own that its grants do not cover (the call's repo, a transfer's destination,
 * a graphql mutation's Repository node repos), or a graphql creation graphqlHeld holds. One that passes
 * answers `{ spends }`, its repos the repos pass holds a line of (spendReachPass), `covered` those a step's word
 * covers anyway; null with no such line, on the session's own repo or its pair, and for every other write.
 * The home repo is never owned, and its refusal ends on HOME_PURPOSE.
 * @param {{call: object, facts: {own: string, pair: string|null, here: string, herePair: string|null, home: string|null, repos: string|null, shipHeld: string|null, root: string|null, inReach: function, nodes?: {ids: string[], slugs: string[], failed: string|null}|null}}} judged
 *   the gate's call, and reachFacts' answer: the session's own slug and its public pair, the cwd's slug and
 *   its public pair, the home repo's slug, the passes' text, the cwd's repo root, `inReach(slug)`, and a mutation's node read
 * @returns {{deny: string}|{spends: string[], covered?: string[]}|null} `covered` left out for none
 */
export function reachVerdict({ call, facts }) {
  if (!creates(call)) return null;
  // A graphql creation naming an id always has its node read here (reachFacts), so `nodes` is set past graphqlHeld.
  const held = graphqlCall(call) ? graphqlHeld(call, facts.nodes) : null;
  if (held) return held;
  const owned = [facts.own, facts.pair, shipping(facts) ? facts.herePair : null];
  const named = (graphqlCall(call) ? facts.nodes.slugs : landsOn(call))
    .filter((slug, i, all) => slug && !ownsRepo(slug, owned, facts.home) && all.findIndex((s) => ghRepoIsHere(s, slug)) === i);
  const worded = named.filter((slug) => onWord(slug, facts));
  const spends = named.filter((slug) => hasLine(slug, facts));
  const open = named.filter((slug) => !worded.includes(slug) && !spends.includes(slug));
  if (open.length === 0) {
    const covered = spends.filter((slug) => worded.includes(slug));
    if (spends.length === 0) return null;
    return covered.length > 0 ? { spends, covered } : { spends };
  }
  const home = open.some((slug) => ghRepoIsHere(slug, facts.home));
  const why = home
    ? 'it makes a new issue or pull request on the home repo, which only the owner\'s yes to an ask opens, and no unused yes of his opens one.'
    : `it makes a new issue or pull request on a repo other than this session's own (${facts.own || 'none'}), and no unused word of the owner's opens one there.`;
  const lines = [`reach-guard: BLOCKED this ${callName(call)} on ${open.join(' and ')}: ${why}`, askLine(open.length === 1 ? open[0] : '<owner/name>', open.length > 1)];
  return { deny: (home ? [...lines, HOME_PURPOSE] : lines).join('\n') };
}

// The repos pass with one line used for each slug (spendRepo) and the slugs it used one of; as it was, none
// used, where one that no word covers has no line left.
function spentAll(held, slugs, covered) {
  let text = held;
  const used = [];
  for (const slug of slugs) {
    const next = spendRepo(text, slug);
    if (linesOf(next).length < linesOf(text).length) {
      text = next;
      used.push(slug);
    } else if (!covered.includes(slug)) return { text: held, used: [] };
  }
  return { text, used };
}

/**
 * Uses up the grants a creation passed every gate with (reachVerdict's `spends`): one line of each repo
 * out of the session's repos pass, through its locked edit (editPass), all that no word covers or none. The
 * locked edit decides, never the read before it: an edit that removed no line lets through only what a word covers.
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {object} call the gate's call, for the line's name of it
 * @param {string[]} slugs the repos whose grant it uses
 * @param {string[]} [covered] those of them a step's word covers anyway (reachVerdict's)
 * @returns {Promise<{deny: string}|{used: string[], context?: string}|null>} null once it used a line of each; the
 *   deny when the pass could not be written, or another call used a grant first, for a repo no word covers; else the
 *   repos whose line it used, `context` the line saying a pass that could not be written still holds them
 */
export async function spendReachPass(facts, call, slugs, covered = []) {
  let used = [];
  const { failed } = await editPass('repos', facts, (held) => {
    const spent = spentAll(held, slugs, covered);
    used = spent.used;
    return spent.text;
  });
  const on = `reach-guard: BLOCKED this ${callName(call)} on ${slugs.join(' and ')}`;
  const worded = slugs.every((slug) => covered.includes(slug));
  if (failed !== null && worded) {
    return { used: [], context: `reach-guard: a step the owner ordered covers this ${callName(call)}, but ${failed}, so his grant on ${slugs.join(' and ')} is still held.` };
  }
  if (failed !== null) {
    return { deny: `${on}: it passed every gate on the owner's grant, but ${failed}, so the grant it uses could not be recorded.\nFix the file or its folder, then run it again.` };
  }
  if (used.length === slugs.length) return null;
  if (worded || used.length > 0) return { used };
  return { deny: `${on}: another call used the grant first, so no grant is left for this new issue or pull request.\n${askLine(slugs.length === 1 ? slugs[0] : '<owner/name>', slugs.length > 1)}` };
}

/**
 * Gives back the grants a creation used up (spendReachPass) once the call it let through ended non-zero:
 * one line of each repo added to the session's repos pass through editPass (giveBack), the pass made
 * when the spend removed it.
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {string[]} slugs the repos whose grant it used
 * @returns {Promise<string|null>} the line saying the grant is lost when the pass could not be written; else null
 */
export async function giveBackReachPass(facts, slugs) {
  const given = (held) => slugs.reduce((text, slug) => giveBack(text, slug), held);
  const { failed } = await editPass('repos', facts, given, { create: true });
  return failed === null ? null : `reach-guard: the grant this new issue or pull request used on ${slugs.join(' and ')} is lost, since ${failed}.`;
}

/**
 * Whether the reach-guard judges where the cwd's repo did not opt in: the
 * session rule (sessionJudges) holds for the session's own project root, so a
 * call from any folder (a scratchpad, a repo not on the kit) is judged.
 * @param {object} facts the call's facts (facts.js bashFacts)
 * @returns {Promise<boolean>}
 */
export async function reachJudges(facts) {
  const root = await sessionRoot(facts);
  return root !== null && sessionJudges(facts.env, await facts.read(repoSettingsFile(root)));
}

// A graphql creation's node read: the Repository ids' repos (nodeReposOf), null for a call no creation,
// naming no id, or held before its repos matter (more than one creation, a body file not read).
async function nodesOf(call, facts) {
  if (!graphqlCall(call) || !creates(call) || call.ids.length === 0 || call.unread?.length > 0 || creationsOf(call) > 1) return null;
  const ran = await nodeRead(facts.run, call.ids, { cwd: facts.cwd });
  return { ids: call.ids, ...nodeReposOf(ran, call.ids) };
}

/**
 * reachVerdict's facts over the gate's: the session's own slug and its public pair, the cwd's slug and its
 * public pair, and the cwd's repo root (ownRepos in own-repos.js), the home repo's slug (homeRepoOf in
 * optin.js, null for none), the repos and ship passes, the verb's
 * reach (inReach in workflow/lib/reach.js, from the cwd's root, else the session's), asked only when a
 * check needs it, and a graphql creation's node read (nodeRead in gh.js, through the real gh), its Repository ids' repos.
 * @param {object} facts the call's facts (facts.js bashFacts)
 * @param {object} [call] the gate's call, whose graphql node ids are read when it creates
 * @returns {Promise<object>} reachVerdict's facts
 */
export async function reachFacts(facts, call = null) {
  const { own, pair, here, herePair, root, session } = await ownRepos(facts);
  const [repos, shipHeld] = [await heldPass('repos', facts), await heldPass('ship', facts)];
  const caller = root ?? session;
  return {
    own,
    pair,
    here,
    herePair,
    home: await homeRepoOf(facts.env, facts.read),
    repos,
    shipHeld,
    root,
    inReach: (slug) => caller !== null && inReach(slug, caller) === true,
    nodes: call ? await nodesOf(call, facts) : null,
  };
}
