/**
 * hooks/mods/reach-guard.js: safety:reach-guard. Holds a call that makes a new
 * issue or pull request on a repo other than the session's own (or the public
 * repo paired with it) until the owner asked for it in his current message: the
 * session's repos pass holds a line of that repo (he named it, or said yes to the
 * agent's `workkit issue ask`), each good for one creation, or holds the word of a
 * step that writes there (`triage`, `checkpoint`, `ship`), or the ship pass covers
 * the repo being shipped; the home repo (`site.repo`), never the session's own, on
 * a line of its slug alone. Every other write runs; a graphql creation is judged on
 * its Repository node ids' repos. The gh shim's gate runs it first of the session's
 * gates, or alone (workflow/identity/gate.js, docs/hooks.md § safety:reach-guard).
 */

import { crewRecordOf } from './crew.js';
import { sessionJudges } from './gate.js';
import { nodeRead } from './gh.js';
import { creations, createsIn, stringsIn } from './graphql.js';
import { userDirOf } from './log.js';
import { crewRecordPath, editPass, heldPass } from './markers.js';
import { ghRepoIsHere, homeRepoOf, repoSlug } from './optin.js';
import { giveBack, linesOf, shipCovers, spendRepo } from './owner-pass.js';
import { isPlain, parseJson, repoSettingsFile, rootSettings } from './settings.js';
import { firstErrLine } from './text.js';
import { repoRoute, THREADS_ROUTE } from '../../workflow/identity/argv.js';
import { inReach } from '../../workflow/lib/reach.js';

/** A repo's issues or pull requests route itself, as a `gh api` endpoint names it, the one a POST makes a new one on: the owner and name. */
export const CREATE_PATH = repoRoute(`${THREADS_ROUTE}/?$`);

// GitHub's node ids: today's `<TYPE>_<id>` (`I_kwDO...`) and the legacy base64 `MD...` form.
const NODE_ID = /^(?:[A-Z]{1,5}_[A-Za-z0-9_-]{8,}|MD[A-Za-z0-9+/]{6,}={0,2})$/;

// The repos pass words that cover every repo in the verb's reach but the home repo.
const REACH_WORDS = ['triage', 'checkpoint'];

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

// What covers a creation on `slug`: `word` for a step that writes there (triage or checkpoint in
// reach, a ship of the cwd's repo), which spends nothing; `grant` for a line of the slug, which the
// creation uses up (spendReachPass); null for neither. The home repo takes only a line of its slug.
function coverOf(slug, facts) {
  const lines = linesOf(facts.repos);
  const granted = lines.some((line) => ghRepoIsHere(slug, line)) ? 'grant' : null;
  if (ghRepoIsHere(slug, facts.home)) return granted;
  if (REACH_WORDS.some((word) => lines.includes(word)) && facts.inReach(slug)) return 'word';
  if (shipping(facts) && ghRepoIsHere(slug, facts.here)) return 'word';
  return granted;
}

// The call as the refusal names it: `gh issue create`, `gh pr create`, `gh api post`, `gh api graphql`.
const callName = (call) => `gh ${call.verb} ${call.sub}`;

// The repos a creation lands on but a graphql one's: a transfer's destination alone, else the call's repo.
const landsOn = (call) => (call.verb === 'issue' && call.sub === 'transfer' ? [call.dest] : [call.repo]);

// How many new issues or pull requests a graphql call's documents make (creations in graphql.js).
const creationsOf = (call) => call.documents.reduce((count, document) => count + creations(document), 0);

// The refusal's ask line, for the repo `target` (`<owner/name>` for several, `each` set).
const askLine = (target, each) => `Ask the owner for his permission: record the ask with \`workkit issue ask ${target} <what you want to do there>\`${each ? ' for each repo' : ''}, then ask him in chat. One ask opens one new issue or pull request, so record one for each you need; his yes in his next message, in any words, opens each ask it covers.`;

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
 * a graphql mutation's Repository node repos), or a graphql creation graphqlHeld holds. A creation
 * passing on a line of its repo in the repos pass answers `{ spends }`, those repos (spendReachPass);
 * one triage, checkpoint or a ship covers, on the session's own repo or its pair, or every other write, null.
 * The home repo is never owned, and its refusal ends on HOME_PURPOSE.
 * @param {{call: object, facts: {own: string, pair: string|null, here: string, herePair: string|null, home: string|null, repos: string|null, shipHeld: string|null, root: string|null, inReach: function, nodes?: {ids: string[], slugs: string[], failed: string|null}|null}}} judged
 *   the gate's call, and reachFacts' answer: the session's own slug and its public pair, the cwd's slug and
 *   its public pair, the home repo's slug, the passes' text, the cwd's repo root, `inReach(slug)`, and a mutation's node read
 * @returns {{deny: string}|{spends: string[]}|null}
 */
export function reachVerdict({ call, facts }) {
  if (!creates(call)) return null;
  // A graphql creation naming an id always has its node read here (reachFacts), so `nodes` is set past graphqlHeld.
  const held = graphqlCall(call) ? graphqlHeld(call, facts.nodes) : null;
  if (held) return held;
  const owned = [facts.own, facts.pair, shipping(facts) ? facts.herePair : null].filter((own) => own && !ghRepoIsHere(own, facts.home));
  const named = (graphqlCall(call) ? facts.nodes.slugs : landsOn(call))
    .filter((slug, i, all) => slug && !owned.some((own) => ghRepoIsHere(slug, own)) && all.findIndex((s) => ghRepoIsHere(s, slug)) === i);
  const covers = named.map((slug) => coverOf(slug, facts));
  const open = named.filter((_, i) => covers[i] === null);
  if (open.length === 0) {
    const spends = named.filter((_, i) => covers[i] === 'grant');
    return spends.length > 0 ? { spends } : null;
  }
  const home = open.some((slug) => ghRepoIsHere(slug, facts.home));
  const why = home
    ? 'it makes a new issue or pull request on the home repo, which only the owner\'s yes to an ask opens, and he has not said yes to one in his current message.'
    : `it makes a new issue or pull request on a repo other than this session's own (${facts.own || 'none'}), and the owner has not asked for one there in his current message.`;
  const lines = [`reach-guard: BLOCKED this ${callName(call)} on ${open.join(' and ')}: ${why}`, askLine(open.length === 1 ? open[0] : '<owner/name>', open.length > 1)];
  return { deny: (home ? [...lines, HOME_PURPOSE] : lines).join('\n') };
}

// The repos pass with one line used for each slug (spendRepo), or as it was where any has none left.
function spentAll(held, slugs) {
  let text = held;
  for (const slug of slugs) {
    const next = spendRepo(text, slug);
    if (linesOf(next).length === linesOf(text).length) return held;
    text = next;
  }
  return text;
}

/**
 * Uses up the grants a creation passed every gate on (reachVerdict's `spends`): one line of each repo
 * out of the session's repos pass, through its locked edit (editPass), all of them or none. The locked
 * edit decides, never the read before it: an edit that removed nothing lets nothing through.
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {object} call the gate's call, for the line's name of it
 * @param {string[]} slugs the repos whose grant it used
 * @returns {Promise<{deny: string}|null>} the deny when the pass could not be written, or when another
 *   call used a grant first; else null
 */
export async function spendReachPass(facts, call, slugs) {
  const { wrote, failed } = await editPass('repos', facts, (held) => spentAll(held, slugs));
  const on = `reach-guard: BLOCKED this ${callName(call)} on ${slugs.join(' and ')}`;
  if (failed !== null) {
    return { deny: `${on}: it passed every gate on the owner's grant, but ${failed}, so the grant it uses could not be recorded.\nFix the file or its folder, then run it again.` };
  }
  if (wrote) return null;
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

// The repo root of the session's project root, its crew record's `cwd`; null with no
// session id, no record, or a root in no repo.
async function sessionRoot(facts) {
  const session = facts.env.CLAUDE_CODE_SESSION_ID;
  const record = session ? crewRecordOf(await facts.read(crewRecordPath(session, userDirOf(facts.env)))) : null;
  return record ? facts.top(record.cwd) : null;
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

// The public repo a repo root's merged settings pair it with (`public`), null for none.
async function pairOf(root, facts) {
  if (!root) return null;
  const repo = (await rootSettings(root, facts.env, facts)).public;
  return typeof repo === 'string' && repo !== '' ? repo : null;
}

// A graphql creation's node read: the Repository ids' repos (nodeReposOf), null for a call no creation,
// naming no id, or held before its repos matter (more than one creation, a body file not read).
async function nodesOf(call, facts) {
  if (!graphqlCall(call) || !creates(call) || call.ids.length === 0 || call.unread?.length > 0 || creationsOf(call) > 1) return null;
  const ran = await nodeRead(facts.run, call.ids, { cwd: facts.cwd });
  return { ids: call.ids, ...nodeReposOf(ran, call.ids) };
}

/**
 * reachVerdict's facts over the gate's: the session's own slug (its project root's origin, else the
 * cwd's) and the public repo its root pairs with, the cwd's slug and the public repo its root pairs with
 * (their merged settings' `public`), the home repo's slug (homeRepoOf in optin.js, null for none),
 * the cwd's repo root, the repos and ship passes, the verb's
 * reach (inReach in workflow/lib/reach.js, from the cwd's root, else the session's), asked only when a
 * check needs it, and a graphql creation's node read (nodeRead in gh.js, through the real gh), its Repository ids' repos.
 * @param {object} facts the call's facts (facts.js bashFacts)
 * @param {object} [call] the gate's call, whose graphql node ids are read when it creates
 * @returns {Promise<object>} reachVerdict's facts
 */
export async function reachFacts(facts, call = null) {
  const root = await facts.top(facts.cwd);
  const here = root ? await repoSlug(root, facts.run) : '';
  const session = await sessionRoot(facts);
  const sessionSlug = session ? await repoSlug(session, facts.run) : '';
  // With no session repo of its own, the cwd's repo stands in, its pair with it.
  const own = sessionSlug || here;
  const herePair = await pairOf(root, facts);
  const pair = sessionSlug ? await pairOf(session, facts) : herePair;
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
