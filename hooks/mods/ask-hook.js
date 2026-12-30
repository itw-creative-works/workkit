/**
 * hooks/mods/ask-hook.js: safety:owner-pass's gatherers. The stop's, which records the asks of the final reply
 * (asksIn in asks.js, then the model's read of what it left), each target resolved; the prompt's, which hands the
 * owner's read to the pass program (workflow/identity/pass-write.js); and what each says: the prompt's entry of the
 * asks (asksContext) and the owner's line of what his yes opened (openedLine).
 */

import {
  ACTS, GIT_ACTS, PASSES, actOf, lineOf, ordersShip, wordOf,
} from './acts.js';
import {
  HERE, NONE, askOf, asksIn, isSlug, letterOf, numberOf, questionOf, reposIn, unreadQuestions,
} from './asks.js';
import { lostLine } from './ask-reader.js';
import { batchRoot, planOrNull } from './batch-hook.js';
import { listRead, listedAt } from './batch.js';
import { engineDirOf, userDirOf } from './log.js';
import { batchListPath, passPath } from './markers.js';
import {
  configSlug, ghRepoIsHere, homeRepoOf, repoNames, repoSlug, reposNamed,
} from './optin.js';
import {
  ownRepos, ownedBy, ownsRepo, withoutOwn,
} from './own-repos.js';
import {
  SHIPPED, holds, isRenumbered, linesOf, openLines,
} from './owner-pass.js';
import { TRY_LIMIT_MS, askWords } from './owner-reader.js';
import { andList, lastErrLine, lowered } from './text.js';
import { grantRead } from './triggers.js';
import { workFolderAt } from './work-hook.js';

const HOOK = 'safety:owner-pass';

// The text of each of a session's passes, null for none, in the acts' order (PASSES), the order the open lines are told in.
const passTexts = (read, session, home) => Promise.all(Object.keys(PASSES).map((pass) => read(passPath(pass, session, home))));

// The open lines of the passes' texts (passTexts), each line only in the pass its act sits in: the repos pass's `ship` is
// a step word, no ship.
const openOf = (texts) => texts.flatMap((text, i) => openLines(text).filter(({ act }) => ACTS[act].pass === Object.keys(PASSES)[i]));

// The line of the passes a yes to an ask wrote, a ship's with its deploy or without; undefined where nothing holds it any
// more, a ship once it ended in a repo.
const grantLine = (lines, { act, target }) => (ACTS[act].lasts === 'ship' && lines.some((line) => line.startsWith(SHIPPED)) ? undefined
  : lines.find((line) => wordOf(actOf(line)) === wordOf(act) && ghRepoIsHere(line, lineOf(actOf(line), target))));

// The asks he said yes to since the last reply that recorded asks or gave their number to another item, each while nothing
// used its grant. A grant's line holds no number, so a later no takes the grant back by these.
let lastYeses = [];

/**
 * Every open line of a session's passes (openLines), in the acts' order, each grant of lastYeses first, with the number and
 * the words of its ask.
 * @param {(path: string) => Promise<string|null>} read a file's text or null
 * @param {string} session the session id
 * @param {string} home the machine folder (userDirOf in log.js)
 * @returns {Promise<Array<object>>}
 */
export async function openAsks(read, session, home) {
  const texts = await passTexts(read, session, home);
  const lines = texts.flatMap(linesOf);
  const given = lastYeses.map((ask) => ({
    ...ask, line: grantLine(lines, ask), when: NONE, isGrant: true,
  })).filter(({ line }) => line !== undefined);
  // A yes stands for as many lines as its ask was worth, so one more grant of the same text is open beside it.
  const rest = given.flatMap(({ line, count }) => Array(count).fill(line)).reduce((left, line) => {
    const at = left.findIndex((each) => each.line === line);
    return at === -1 ? left : left.toSpliced(at, 1);
  }, openOf(texts));
  return [...given, ...rest];
}

// The pass program run once for one request, in the time one try of a read has: null, or why it failed.
async function writePasses(io, env, request) {
  const ran = await io.run(['node', `${engineDirOf(env, io.pluginRoot)}/identity/pass-write.js`, JSON.stringify(request)], { timeoutMs: TRY_LIMIT_MS });
  return ran.exitCode === 0 ? null : lastErrLine(ran.stderr, `the pass program exited ${ran.exitCode}`);
}

// A checkout's origin slug, read from its git config (configSlug), git asked only where the config cannot say.
const originSlug = (io, dir) => configSlug(dir, io.read, (at) => repoSlug(at, io.run));

// The session's facts as own-repos.js takes them.
const factsOf = (io, env, e) => ({ ...io, cwd: e.cwd, env: { ...env, CLAUDE_CODE_SESSION_ID: e.session_id } });

// The slugs a repo's name means, each once: one whole `owner/name` itself, else those of the repos it fits (reposNamed),
// each its own `slug`, else its checkout's origin. A url, or a slug with words beside it, fits none.
async function slugsOf(io, names, given, shape) {
  if (isSlug(given)) return [given];
  const slugs = await Promise.all(reposNamed(given, names, shape).map(({ dir, slug }) => slug ?? originSlug(io, dir)));
  return slugs.filter((slug, i) => slug && slugs.findIndex((each) => ghRepoIsHere(slug, each)) === i);
}

/**
 * Whether a word is a repo of the roster, by its whole name, an `owner/name` by that repo's own slug.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {Array<{name: string, dir: string}>} names repoNames' entries (optin.js)
 * @param {string} given the word
 * @returns {Promise<boolean>}
 */
export async function isRostered(io, names, given) {
  const slugs = await slugsOf(io, names, given.split('/').pop(), { isWhole: true });
  return given.includes('/') ? slugs.some((slug) => ghRepoIsHere(given, slug)) : slugs.length > 0;
}

// --- the stop ---

// A read made once, on its first call.
const lazy = (make) => {
  let made;
  return () => (made ??= make());
};

// The cwd's repo: its origin's slug, else the folder's own name.
async function hereOf(io, cwd) {
  const root = (await io.top(cwd)) ?? cwd;
  return (await originSlug(io, root)) || root.split(/[\\/]/).pop().replace(/\s+/g, '-');
}

// The id of the batch under a number of the session's list, its last `workkit batch show`'s or one a refused `add`
// numbered after those; null for a number the list lacks.
async function batchIdOf(io, env, session, number) {
  const { folder } = await workFolderAt(io, env, session, await batchRoot(io));
  if (!folder) return null;
  const plan = await planOrNull(io.read, folder);
  // A plan that does not read has no batch to name.
  if (plan === null) return null;
  const { n } = listedAt(listRead(await io.read(batchListPath(session, userDirOf(env))), folder), plan, number);
  return n ? plan.batches[n - 1].id : null;
}

const isSameText = (a, b) => a.at === b.at && a.words === b.words;
const isSameAsk = (a, b) => isSameText(a, b) && a.act === b.act && a.target === b.target;

// Some asks with each target as its line holds it: undefined for one that names nothing the kit can resolve, null for a
// creation on the session's own repos, neither of which is recorded.
const resolved = (resolve, asks) => Promise.all(asks.map(async ({ known, ...ask }) => ({ ...ask, target: await resolve(ask, known) })));

// The asks of a reply's plain match that mean what they say. A text it read a repo in where there is none ("File it on
// Friday?", "Ship Monday?") was not read for what it says, so none of its asks stands: the question goes to the model
// (unreadQuestions), which records it, a condition or a time taking nothing away.
function meant(asks) {
  const noRepo = asks.filter(({ act, target }) => target === undefined && ['repo', 'another'].includes(ACTS[act].target?.is));
  return asks.filter((ask) => ask.target !== undefined && !noRepo.some((lost) => isSameText(lost, ask)));
}

// Asks one line each: those of one act on several repos, whose lines hold no repo, are one. An act a grant of is good for
// one repo (ACTS' `per`) is worth each repo its text names or counts for that act ("Commit app and site?", "both repos").
function merged(asks) {
  const named = (ask) => asks.filter((other) => isSameText(ask, other) && other.act === ask.act).reduce((all, { count }) => all + count, 0);
  return asks.filter((ask, i) => asks.findIndex((other) => isSameAsk(ask, other)) === i)
    .map((ask) => (ACTS[ask.act].per === 'repo' ? { ...ask, count: Math.max(reposIn(ask.words), named(ask)) } : ask));
}

/**
 * A reply's asks put together, each target resolved: the plain match's, then the model's for the choices it left, one line
 * for each act and target of a text (merged). A question with no number that asks again what a numbered one's
 * recommended choice asks ("Want me to file it?" after "15.1 File it?") is that question: it records only the acts and
 * targets it adds, and a count past the numbered one's.
 * @param {Array<object>} plain the plain match's asks (asksIn in asks.js), targets resolved
 * @param {Array<object>} read the model's asks for what the plain match left (askReader in ask-reader.js), targets resolved
 * @returns {Array<{at: string, act: string, target: string, count: number, words: string}>} a target null or left out
 *   recording nothing
 */
export function replyAsks(plain, read) {
  const asks = merged([...plain, ...read.filter((ask) => !plain.some((each) => isSameText(each, ask)))].filter(({ target }) => target));
  const isOrder = (a, b) => a.act === b.act && a.target === b.target;
  const again = (ask) => asks.filter((each) => numberOf(each) === null && isOrder(each, ask));
  const isRecommended = (ask) => numberOf(ask) !== null && (letterOf(ask) ?? 'a') === 'a';
  return asks.filter((ask) => numberOf(ask) !== null || !asks.some((each) => isRecommended(each) && isOrder(each, ask)))
    .map((ask) => (isRecommended(ask) ? { ...ask, count: Math.max(ask.count, ...again(ask).map(({ count }) => count)) } : ask));
}

// The asks of a reply no write recorded, as the questions lostLine (ask-reader.js) names: each text once, its acts and
// targets as its choices, so the line names the words that open them.
function unwritten(asks, recorded, why) {
  const left = asks.filter((ask) => !recorded.some((each) => isSameAsk(each, ask)));
  const beside = (ask) => left.filter((each) => isSameText(each, ask));
  return left.filter((ask) => beside(ask)[0] === ask)
    .map((ask) => ({ ...ask, why, choices: beside(ask).map(({ act, target }) => ({ words: `${act} ${target}` })) }));
}

// An ask's target as its line holds it: undefined for one that names nothing the kit can resolve, null for a creation on one
// of the session's own repos, which takes no grant.
function resolverOf(io, env, e) {
  const names = lazy(() => repoNames(env, io.read));
  const here = lazy(() => hereOf(io, e.cwd));
  const isOwned = lazy(() => ownedBy(factsOf(io, env, e), (root) => originSlug(io, root)));
  // The one repo a name means, a name two repos fit none.
  const repoOf = async (given) => {
    const slugs = await slugsOf(io, await names(), given);
    return slugs.length === 1 ? slugs[0] : undefined;
  };
  const issueOf = async (link) => {
    const [repo, number] = link.split('#');
    const home = await here();
    const slug = repo === '' || lowered(repo) === lowered(home.split('/').pop()) ? home : await repoOf(repo);
    return slug && `${slug}#${number}`;
  };
  // The grant is the act's, whatever repo the question names, so the line holds none.
  const known = async (target) => (target === NONE || await isRostered(io, await names(), target) ? NONE : undefined);
  // Each kind of target the kit resolves (`target.is` in ACTS); any other stands as written.
  const RESOLVE = {
    repo: known,
    another: async (target) => {
      const slug = await repoOf(target);
      return slug && (await isOwned())(slug) ? null : slug;
    },
    work: (target) => (target.includes('#') ? issueOf(target) : batchIdOf(io, env, e.session_id, Number(target))),
    issue: issueOf,
    here: (target) => (target === HERE ? here() : repoOf(target)),
  };
  return async ({ act, target }, name) => {
    if (name !== undefined && !(await isRostered(io, await names(), name))) return undefined;
    return (RESOLVE[ACTS[act].target?.is] ?? ((given) => given))(target);
  };
}

/**
 * The stop's step: the asks of the main chat's final reply recorded through the pass program, each target resolved,
 * a creation on the session's own repos left out: the plain match's (asksIn) at once, so his interrupt loses none of them,
 * then, of each question it left something of, the model's too, the whole set (replyAsks) in the first's place. It asks no
 * model where the plain match recorded every choice that names an act, and runs no program for a reply with no ask while
 * no held ask would turn `old` or lose its number. What it could not record is one owner line.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {object} e the Stop event's input
 * @param {(questions: Array<object>) => Promise<{asks: object[], lost: object[]}>} readAsks the model's read of what the plain match left (askReader)
 * @returns {Promise<string>} the hook's log verdict, `none` or `asked: <act> <at>, ...`
 */
export async function askStopGather(io, env, e, readAsks) {
  if (!e.session_id || typeof e.last_assistant_message !== 'string') return 'none';
  const { asks: written, asked, numbers } = asksIn(e.last_assistant_message);
  const resolve = resolverOf(io, env, e);
  const plain = meant(await resolved(resolve, written));
  const unread = unreadQuestions(e.last_assistant_message, plain);
  const known = replyAsks(plain, []);
  const home = userDirOf(env);
  const write = (asks, reply) => writePasses(io, env, { session: e.session_id, home, asks, ...reply });
  const ages = (ask) => !ask.isGrant && ((asked && ask.when === 'new') || isRenumbered(ask, numbers));
  const isDue = known.length > 0 || ((asked || numbers.length > 0) && (await openAsks(io.read, e.session_id, home)).some(ages));
  let why = isDue ? await write(known, { asked, numbers }) : null;
  let recorded = why === null ? known : [];
  const read = unread.length > 0 ? await readAsks(unread) : { asks: [], lost: [] };
  const asks = replyAsks(plain, await resolved(resolve, read.asks));
  if (unread.length > 0 && JSON.stringify(asks) !== JSON.stringify(recorded)) {
    why = await write(asks, why === null ? { asked: false, numbers: [], first: known } : { asked, numbers });
    if (why === null) recorded = asks;
  }
  // Where this reply's asks are recorded, a no is about those, so the yeses he gave before it have no number from here on.
  lastYeses = recorded.length > 0 ? [] : lastYeses.filter((ask) => !isRenumbered(ask, numbers));
  const lost = [...read.lost, ...unwritten(asks, recorded, why)];
  if (lost.length > 0) io.log(`${HOOK}: ${lostLine(lost)}`);
  else if (why !== null) io.log(`${HOOK}: the asks held before this reply were not brought up to date (${why})`);
  return recorded.length > 0 ? `asked: ${recorded.map(({ act, at }) => `${act} ${at}`).join(', ')}` : 'none';
}

// --- the prompt ---

// How the agent runs a deploy he gave: the whole ship where the steps before it are covered, else the deploy script alone.
const DEPLOY_WHOLE = 'His deploy covers every step before it too, so ask for none of them: run the workkit:ship skill for it, as for "ship". Its one call is `workkit ship deploy`, the same in every repo with workkit: each step still left, then the deploy. A part of it he named (one target) is in that skill\'s table.';
const DEPLOY_ALONE = 'His word covers the deploy alone: run the repo\'s own deploy script, `npm run deploy` (`npm run release` where the root has no `deploy`).';

/**
 * The prompt's entry for the asks: what the owner's message said yes and no to, the yeses nothing used yet, never to be
 * asked for again, which end at his next message, how to run a deploy nothing used yet, and the asks that still wait, a QA
 * pass too, each with its words, told as unanswered where no model could read his message; null with nothing to tell.
 * @param {Array<object>} held the open lines after his message (openAsks)
 * @param {{approved: string[], refused: string[], unplaced: Array<{name: string, fits: string[]}>, outcome?: string}} said the
 *   message's read (wordsIn), whole lines, and the repo names that opened nothing (saidFor)
 * @param {string|null} ship the ship pass's text after his message, null for no file
 * @returns {string|null}
 */
export function asksContext(held, said, ship) {
  const answered = (lines) => lines.map(askOf).filter(Boolean);
  const yes = answered(said.approved);
  // A yes to one choice is a no to its question's others, which tells the agent nothing more.
  const no = answered(said.refused).filter((ask) => !yes.some((each) => questionOf(each) === questionOf(ask)));
  const told = ({ act, target }) => ACTS[act].means(target);
  const brief = yes.filter(({ act }) => ACTS[act].lasts === 'message');
  // openLines leaves a commit and a push out, so those come from the ship pass itself, but one this message orders. A ship
  // is told once, at the message that gave it: the run that uses it holds it to its end.
  const kept = GIT_ACTS.filter((act) => !(said.counts[act] > 0) && holds(ship, act)).map((act) => ({ act, target: NONE }));
  const earlier = [...kept, ...held.filter(({ act, isGrant }) => isGrant && !ordersShip(act))]
    .filter((line) => !yes.some(({ act, target }) => act === line.act && ghRepoIsHere(target, line.target)));
  const waiting = held.filter(({ isGrant }) => !isGrant);
  const [still, again] = said.outcome === 'unanswered'
    ? ['No model could read his message, so it answered none of these, and none is approved', 'Tell him so, and put each to him again now.']
    : ['Still waiting for his answer, so not approved', 'Put each to him again whenever you ask him something else.'];
  const parts = [
    yes.length > 0 && `His message said yes to: ${yes.map(askWords).join(' | ')}. Nothing used it yet, and it covers what those words ask and no more. A yes his message makes wait for a step runs once that step is done, with no new yes.`,
    brief.length > 0 && `It ends at his next message: ${brief.map(told).join(', ')}.`,
    no.length > 0 && `His message said no to: ${no.map(askWords).join(' | ')}.`,
    ...new Set(said.unplaced.map(unplacedLine)),
    earlier.length > 0 && `He said yes earlier, and nothing used it yet: ${earlier.map(told).join(', ')}. Never ask him for any of these again for the work he said it about, and run one he made wait for a step once that step is done.`,
    held.some(({ isGrant, act }) => isGrant && act === 'deploy') && (grantLine(linesOf(ship), { act: 'ship' }) ? DEPLOY_WHOLE : DEPLOY_ALONE),
    waiting.length > 0 && `${still}: ${waiting.map(askWords).join(' | ')}. ${again}`,
  ].filter(Boolean);
  return parts.length === 0 ? null : `[What you asked the owner for: ${parts.join(' ')}]`;
}

// What stands over the issue form an order to file brings.
const FORM_LEAD = "A new issue on a repo with workkit is this form, filled in: each heading's text in place of its hidden line. One out of the format is refused.";

// The prompt's entry, then the issue form where his message orders an issue filed and there is a form to give.
const withForm = (entry, form, said) => (form && said.counts.file > 0 ? [entry, FORM_LEAD, form].filter(Boolean).join('\n\n') : entry);

/**
 * The owner's line under a message whose yes opened a grant: each act and the number he saw it under, once.
 * @param {{approved: string[]}} said the message's read (wordsIn), whole lines
 * @returns {string|null} null when he approved no ask
 */
export function openedLine(said) {
  const opened = said.approved.map(askOf).filter(Boolean).map(({ act, at }) => (at === NONE ? act : `${act} (${at})`));
  return opened.length === 0 ? null : `${HOOK}: your yes opened ${andList([...new Set(opened)])}`;
}

/**
 * Where a repo name can open a new issue or pull request: `{ name, fits, slug }`, the repos it fits, the session's own known
 * by their names on the roster or not, and the one it opens. `slug` is null for a name that fits none or more than one, for
 * the session's own repos, which need no grant, and for the home repo, which only his yes to an ask opens.
 * @param {object} io the engine calls register.js hands over (`ioOf`), `env` the variables it read, `e` the event's input
 * @param {Array<{name: string, dir: string}>} names repoNames' entries (optin.js)
 * @returns {(name: string) => Promise<{name: string, fits: string[], slug: string|null}>}
 */
export function repoPlacer(io, env, e, names) {
  const facts = factsOf(io, env, e);
  const read = lazy(async () => {
    const [{ own, pair }, home] = await Promise.all([ownRepos(facts, (root) => originSlug(io, root)), homeRepoOf(facts.env, io.read)]);
    const owned = [own, pair].filter(Boolean);
    return { owned, home, known: [...names, ...owned.map((slug) => ({ name: lowered(slug.split('/').pop()), slug }))] };
  });
  return async (name) => {
    const { owned, home, known } = await read();
    const fits = await slugsOf(io, known, name);
    const isOpen = fits.length === 1 && !ghRepoIsHere(fits[0], home) && !ownsRepo(fits[0], owned, home);
    return { name, fits, slug: isOpen ? fits[0] : null };
  };
}

// The prompt's read as the pass program takes it: the repo names he gave as their slugs, one for each creation
// (repoPlacer). A name that fits no repo, or more than one, grants nothing and stands in `unplaced`, with the repos it fits.
async function saidFor(io, env, e, { said, names }) {
  const found = await Promise.all(said.repos.map(repoPlacer(io, env, e, names)));
  const repos = found.map(({ slug }) => slug).filter((slug) => slug !== null);
  return withoutOwn({ ...said, repos, unplaced: found.filter(({ fits }) => fits.length !== 1) }, factsOf(io, env, e), (root) => originSlug(io, root));
}

// What the agent is told of a repo name that opened nothing.
const unplacedLine = ({ name, fits }) => (fits.length > 0
  ? `He ordered a new issue or pull request on "${name}", and ${fits.length} repos fit that name (${fits.join(', ')}), so none opened: ask him which, naming each.`
  : `He ordered a new issue or pull request on "${name}", and no repo on this machine's list has that name, so none opened: ask him with the repo's owner and name.`);

/**
 * The prompt's step, in every folder: the pass program writes each session pass under its lock, for the prompt's read; for
 * a blocked command's grant note, the ship pass alone (grantRead). A run that fails is one owner line; what it opened is
 * another (openedLine). Any other prompt not the owner's, or a payload with no session id, runs
 * nothing; nor does one he stopped, since no program starts after his interrupt, and one line says so.
 * @param {object} io the engine calls register.js hands over (`ioOf`), `env` the variables it read, `e` the event's input
 * @param {{isOwners: boolean, grants: string[], form: string|null}} whose whether the prompt is the owner's, the passes a grant
 *   note opens, and the issue form an order to file brings, null outside an opted-in repo
 * @param {{said: object, names: object[]}} read the prompt's read, and the repo names it was read by (promptWords in register.js)
 * @param {AbortSignal} signal the event's, which his interrupt aborts
 * @returns {Promise<string|null>} the prompt's entry (asksContext), the form under it (withForm)
 */
export async function askPromptGather(io, env, e, { isOwners, grants, form }, read, signal) {
  if (!e.session_id || (!isOwners && grants.length === 0)) return null;
  if (signal.aborted) {
    io.log(`${HOOK}: you stopped this message before it was read, so nothing in it counts until it is sent again`);
    return null;
  }
  const said = isOwners ? await saidFor(io, env, e, read) : grantRead(grants);
  const home = userDirOf(env);
  const why = await writePasses(io, env, { session: e.session_id, home, said });
  if (why !== null) io.log(`${HOOK}: the passes were not all written (${why})`);
  if (!isOwners) return null;
  const held = await passTexts(io.read, e.session_id, home);
  const ship = held[Object.keys(PASSES).indexOf(ACTS.ship.pass)];
  if (why !== null) return withForm(asksContext(openOf(held), { ...said, approved: [], refused: [] }, ship), form, said);
  // What the passes took of his yes, so neither he nor the agent is told of a grant no pass holds.
  const lines = held.flatMap(linesOf);
  const isHeld = (ask) => grantLine(lines, ask) !== undefined;
  const written = { ...said, approved: said.approved.filter((line) => isHeld(askOf(line))) };
  // A grant that ends at his next message needs no no.
  lastYeses = [...lastYeses, ...written.approved.map(askOf)].filter((ask) => ACTS[ask.act].lasts !== 'message' && isHeld(ask));
  const opened = openedLine(written);
  if (opened) io.log(opened);
  return withForm(asksContext(openOf(held), written, ship), form, said);
}
