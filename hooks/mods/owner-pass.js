/**
 * hooks/mods/owner-pass.js: safety:owner-pass. The session's passes, as text only: the agent's asks each
 * holds (asksText), what each pass file (passPath in markers.js) takes for what an owner prompt said
 * (wordsIn in triggers.js), the stamp of each owner message beside them, the edits an owner prompt and a stop
 * make (promptEdits, askEdits), and the one writer the guards, the gate, the ship program and the batch go change
 * a pass through, with its give-back (editPass, giveBackPass) (docs/hooks.md § safety:owner-pass).
 * A pass whose empty file means nothing (the findings pass) has no file while it holds nothing.
 */

import {
  ACTS, MAX_ORDERS, NONE, askLine, askOf, choiceOf, letterOf, questionOf, unnumbered, wordOf,
} from './asks.js';
import { passPath, passStampPath, sessionPassPath } from './markers.js';
import { ghRepoIsHere } from './optin.js';
import {
  AGENT_OK, COVERED_BY, DEFAULT_STAGE, GIT_ACTS, SHIP_NO_DEPLOY, STAGES, stagesCall,
} from './stages.js';
import { andList, anyOf, lowered, wholeWord } from './text.js';
import { gitSubcommand } from './tree-guard.js';
import { ONCE } from './triggers.js';
import { commandsRun, programOf, writesOf } from './writes.js';

/**
 * Every pass, by name: the order words whose grants it holds (`triggers`), and
 * whether an empty pass file means something a missing one does not
 * (`keepsEmpty`): an empty ship pass refuses where a missing one stands
 * safety:ship-guard down. Each holds the asks of its acts (ACTS in asks.js) beside its grants.
 */
export const PASSES = {
  findings: { triggers: ['file'], keepsEmpty: false },
  ship: { triggers: ['ship', 'commit', 'push', 'deploy'], keepsEmpty: true },
  // A slug line for each creation he said yes to or ordered, held until a creation uses it (spendRepo) or he takes
  // it back; and one message's cross-repo step words (reposGrants).
  repos: { triggers: [], keepsEmpty: false },
  // What no guard checks, each line `<act> <target>`: a go and a QA pass until used, the rest until his next message.
  marks: { triggers: [], keepsEmpty: false },
};

/**
 * The stamp of the owner message after the one `held` stamps (passStampPath in markers.js): its count
 * plus one, so a give-back can tell the passes of a newer message from its own; none, or a text that is
 * no count, starts at 1.
 * @param {string|null} held the stamp file's text, null where there is none
 * @returns {string}
 */
export const nextStamp = (held) => String((Number.parseInt(String(held ?? ''), 10) || 0) + 1);

/** What a ship pass's line for a repo whose ship has ended starts with, the root after it. */
export const SHIPPED = 'shipped ';

/** What joins the parts of an act's `at` in one word: no ref's name and no commit may hold it. */
export const AT_JOIN = '~';

// What a ship pass's line for the last one-time grant an act used starts with: the act, then the repo's root, then its `at`.
const USED = 'used ';
const usedStart = (kind, root) => `${USED}${kind} ${root} `;
// Whether a line is the act's used line in the repo at `root`, the root matched whole: the `at` after it is its last
// word, since none of its parts holds a space, so `/w/my` never reads `/w/my repo`'s line.
const isUsedIn = (kind, root) => (line) => line.slice(0, line.lastIndexOf(' ') + 1) === usedStart(kind, root);

// A deploy run's records, each its id after it (runId in workflow/lib/run-id.js): the run that took the `deploy` grant,
// and a run that takes nothing and gives nothing back.
const USED_DEPLOY = `${USED}deploy `;
const KEPT_DEPLOY = 'kept deploy ';

// The run a deploy run's record names, null for any other line.
const runOf = (line) => {
  const start = [USED_DEPLOY, KEPT_DEPLOY].find((each) => line.startsWith(each));
  return start === undefined ? null : line.slice(start.length);
};
const runLines = (run) => [`${USED_DEPLOY}${run}`, `${KEPT_DEPLOY}${run}`];

/**
 * Whether a ship pass line is a record, which grants nothing: a `used <act> ...` line, or a `kept deploy <run>` line.
 * @param {string} line the line
 * @returns {boolean}
 */
export const isRecord = (line) => /^used \S+ /.test(line) || line.startsWith(KEPT_DEPLOY);

/**
 * A pass's lines, blank ones dropped; null or empty text holds none.
 * @param {string|null} held the pass's text
 * @returns {string[]}
 */
export const linesOf = (held) => String(held ?? '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
const textOf = (lines) => lines.join('\n');
const withLine = (lines, line) => (lines.includes(line) ? lines : [...lines, line]);
// The lines without one of `line`, the first.
const without = (lines, line) => {
  const at = lines.indexOf(line);
  return at === -1 ? lines : lines.toSpliced(at, 1);
};
// A pass's lines without those `isOld` holds for, then `line`: one line of its kind at a time.
const inPlace = (held, isOld, line) => textOf([...linesOf(held).filter((each) => !isOld(each)), line]);

/**
 * Whether a pass's text holds a line of the word.
 * @param {string|null} held the pass's text
 * @param {string} word the word
 * @returns {boolean}
 */
export const holds = (held, word) => linesOf(held).includes(word);

// What every ask's line starts with (askLine in asks.js); a line askOf does not read past it is no ask.
const ASK = 'ask ';

/** The repos pass's step words, each held for one owner message, in their order. */
export const STEPS = ['triage', 'checkpoint', 'ship'];

// The grants a later message may speak of: `deploy`, `ship`, a go, a QA pass and a creation's slug.
const GRANT = /^(?:(deploy|ship)|(go|pass) (\S+)|([^\s/]+\/[^\s/]+))$/;

// An unused grant's act and target, null for any other line: an owner word, a step word, a mark that ends at his next message.
function grantOf(line) {
  const m = GRANT.exec(line);
  if (!m) return null;
  if (m[4]) return { act: 'create', target: m[4] };
  return { act: m[1] ?? m[2], target: m[3] ?? NONE };
}

/**
 * The lines of one pass that wait on the owner or on their act, in their order: each ask he has not answered and
 * each `create`, `deploy`, `go`, `pass` and `ship` grant nothing used yet, a ship until it ended in a repo.
 * @param {string|null} held the pass's text
 * @returns {Array<{line: string, act: string, target: string, at: string, when: string, count: number, words: string, isGrant: boolean}>}
 *   the whole line and askOf's parts; a grant has no number and no words, its `when` NONE
 */
export function openLines(held) {
  const lines = linesOf(held);
  const isShipped = lines.some((line) => line.startsWith(SHIPPED));
  return lines.flatMap((line) => {
    const ask = askOf(line);
    if (ask) return [{ line, ...ask, isGrant: false }];
    const grant = line.startsWith(ASK) || (line === 'ship' && isShipped) ? null : grantOf(line);
    return grant ? [{ line, ...grant, at: NONE, when: NONE, count: 1, words: '', isGrant: true }] : [];
  });
}

// Whether two asks are for one thing: acts of one owner word (wordOf), a ship with its deploy or without among them, on one target.
const sameTarget = (a, b) => wordOf(a.act) === wordOf(b.act) && ghRepoIsHere(a.target, b.target);

/** Whether a reply's `numbers` (asksIn) hold the item an ask was seen under, 5 for 5.1; never for an ask with no number. */
export const isRenumbered = ({ at }, numbers) => numbers.some((number) => parseInt(number, 10) === parseInt(at, 10));

/**
 * One pass's text once a reply asked the owner something: the asks it holds, aged, then the reply's own of its acts,
 * each `new`. A new ask takes the place of a held one for the same act and target: of any where the act holds one at
 * a time (`single`), else of the one in the same words.
 * @param {string} pass the pass (PASSES)
 * @param {string|null} held the pass's text
 * @param {Array<{at: string, act: string, target: string, count: number, words: string}>} asks the reply's (asksIn), targets resolved
 * @param {{asked: boolean, numbers?: string[], first?: Array<object>}} reply `asked` turns every held ask `old`; `numbers`,
 *   the reply's own, take the number off one whose item they number (isRenumbered); `first` the reply's asks an earlier
 *   write recorded, whose place these take
 * @returns {string}
 */
export function asksText(pass, held, asks, { asked, numbers, first = [] }) {
  const mine = asks.filter((ask) => ACTS[ask.act].pass === pass);
  const replaced = (ask) => mine.some((each) => sameTarget(each, ask)
    && (ACTS[ask.act].single || askOf(askLine(each, 'new')).words === ask.words));
  const written = first.map((ask) => askLine(ask, 'new'));
  // A chat started before the stop sent the numbers says none, so any number may be another item's by now.
  const isTaken = (ask) => numbers === undefined || isRenumbered(ask, numbers);
  const kept = linesOf(held).filter((line) => !written.includes(line)).flatMap((line) => {
    const ask = askOf(line);
    if (!ask) return [line];
    if (replaced(ask)) return [];
    return [askLine({ ...ask, at: isTaken(ask) ? unnumbered(ask) : ask.at }, asked ? 'old' : ask.when)];
  });
  return textOf(mine.map((ask) => askLine(ask, 'new')).reduce(withLine, kept));
}

// Whether a held line ends at the owner's next message, whatever it says: a step word, a mark of an act that ends then,
// and a record whose act is over, every one but a deploy run's whose run still goes (`alive`).
const endsNow = (pass, line, alive) => (pass === 'repos' && STEPS.includes(line))
  || (pass === 'marks' && ACTS[line.split(' ')[0]]?.ends === 'message')
  || (pass === 'ship' && isRecord(line) && !goes(line, alive));

// Whether a line is the record of a deploy run that still goes.
const goes = (line, alive) => {
  const run = runOf(line);
  return run !== null && alive(run);
};

// Every run read as gone: the reading of every caller but the pass program (workflow/identity/pass-write.js).
const NONE_ALIVE = () => false;

// The held lines a message approved, each said line its own: the line itself, else the one of the same act, target, count
// and words, since a stop in between may have aged it (asksText).
function approvedIn(held, said) {
  const lines = linesOf(held);
  const keyOf = (line) => line.startsWith(ASK) && line.split(' ').slice(3).join(' ');
  const found = said.approved.filter((line) => lines.includes(line));
  for (const line of said.approved.filter((each) => !lines.includes(each))) {
    const aged = lines.find((each) => !found.includes(each) && keyOf(each) && keyOf(each) === keyOf(line));
    if (aged) found.push(aged);
  }
  return found;
}

// A creation's asking word, whole, over lowered text.
const CREATE_WORD = new RegExp(wholeWord(anyOf(ACTS.create.words)));

// Whether a held create ask is the repo half of a filing, by the word of it that asks: its choice's, else its question's.
const isFiling = (ask) => ask.act === 'create'
  && (CREATE_WORD.exec(lowered(choiceOf(ask))) ?? CREATE_WORD.exec(lowered(ask.words)))?.[0] === 'file';

// Whether an owner message shuts the deploy, by wordsIn's own reading or by his no to it.
const isShut = (said) => said.noDeploy === true || said.noes.includes('deploy');

// The ship pass's words for what a ship runs before its deploy.
const BEFORE_DEPLOY = PASSES.ship.triggers.filter((word) => word !== 'deploy');

// Whether two asks are two choices of one question.
const isOtherChoice = (a, b) => questionOf(a) === questionOf(b) && letterOf(a) !== letterOf(b);

/**
 * Whether a message that orders a deploy leaves a step before it out, so the deploy is all it opens: he says no to a
 * commit, a push or a ship by its word, takes one he gave back, turns its ask down, or picks a choice that only deploys
 * over one of the same question that deploys or ships with it. Any other choice he passed over is no such no.
 * @param {{noes: string[], approved: string[], refused: string[]}} said wordsIn's (triggers.js)
 * @returns {boolean}
 */
export function isDeployAlone({ noes, approved, refused }) {
  const [yeses, turned] = [approved, refused].map((lines) => lines.map(askOf).filter(Boolean));
  const isNo = (ask) => {
    const picked = yeses.filter((yes) => isOtherChoice(yes, ask));
    if (picked.length === 0) return true;
    // A "Ship it" beside a choice that deploys is recorded as SHIP_NO_DEPLOY (besideDeploys in asks.js), so either ship counts.
    const isWhole = turned.some((each) => ['deploy', 'ship'].includes(wordOf(each.act)) && questionOf(each) === questionOf(ask) && letterOf(each) === letterOf(ask));
    return isWhole && picked.every(({ act }) => act === 'deploy');
  };
  // A grant he takes back stands in `refused` as its own line, the word it is.
  return [...noes, ...refused.map(wordOf)].some((word) => BEFORE_DEPLOY.includes(word))
    || turned.some((ask) => BEFORE_DEPLOY.includes(wordOf(ask.act)) && isNo(ask));
}

// Whether an owner message orders a deploy with every step before it, the whole process as his ship is.
const deploysWhole = (said) => said.counts.deploy > 0 && !isDeployAlone(said);

// A ship pass's line once a message shut the deploy: `deploy` goes, his ship and an ask to ship go on with the deploy left
// out, and any other line stays, since the no is to the deploy alone.
function shutLine(line) {
  if (line === 'deploy') return [];
  const ask = askOf(line);
  if (ask?.act === 'ship') return [askLine({ ...ask, act: SHIP_NO_DEPLOY }, ask.when)];
  return [line === 'ship' ? SHIP_NO_DEPLOY : line];
}

// The held lines an owner message leaves, in order. An ask stays unless he answered it, approved another choice of its
// question, ordered the ship it asks for (or a deploysWhole), or said no to its word (a no to `file` one to the filing's repo
// too); a grant, unless he said no to a word of its pass, `deploy` taking the deploy (shutLine), or took it back; a line that
// ends at his next message (endsNow), never. A going run's record stays, a no turning it kept: a failure gives nothing back.
function keptLines(pass, held, said, approved, alive) {
  const { triggers } = PASSES[pass];
  const chosen = [...approved, ...said.approved].map(askOf).filter(Boolean);
  const isOther = (ask) => chosen.some((each) => isOtherChoice(each, ask));
  const isNo = triggers.some((word) => word !== 'deploy' && said.noes.includes(word));
  const isOff = pass === 'ship' && isShut(said);
  const isShip = said.counts.ship > 0 || deploysWhole(said);
  const kept = linesOf(held).flatMap((line) => {
    if (endsNow(pass, line, alive)) return [];
    if (isRecord(line)) return [(isNo || isOff) && line.startsWith(USED_DEPLOY) ? `${KEPT_DEPLOY}${runOf(line)}` : line];
    if (!line.startsWith(ASK)) return isNo ? [] : [line];
    const ask = askOf(line);
    const isShipped = isShip && wordOf(ask?.act) === 'ship';
    const stays = ask !== null && !approved.includes(line) && !isOther(ask) && !isShipped && !said.noes.includes(wordOf(ask.act))
      && !(said.noes.includes('file') && isFiling(ask));
    return stays ? [line] : [];
  });
  const left = said.refused.reduce((lines, line) => without(lines, line), kept);
  if (!isOff) return left;
  // The steps his deploy opened beside it go with it.
  return left.filter((line) => line !== SHIP_NO_DEPLOY || !holds(held, 'deploy')).flatMap(shutLine);
}

// What a message adds to the repos pass: each approved ask's slug, once for each creation it is worth, MAX_ORDERS in all at
// most, each it orders beside them (`said.repos`), then its step words, never from a reader outage's count (`guessed`).
function reposGrants(approved, said) {
  const granted = approved.filter(({ act }) => act === 'create').flatMap(({ target, count }) => Array(count).fill(target)).slice(0, MAX_ORDERS);
  const heard = (word) => said.counts[word] > 0 && !said.guessed.includes(word);
  // A deploy alone makes no issue, so an order for one covers none; one with the steps before it is a ship.
  const steps = { triage: heard('triage'), checkpoint: heard('compact'), ship: BEFORE_DEPLOY.some(heard) || deploysWhole(said) };
  return [...granted, ...said.repos, ...STEPS.filter((step) => steps[step])];
}

/**
 * The text a pass file takes for what an owner prompt said: the lines he leaves (keptLines), first and in their order;
 * then each order of the pass's words once per count, a word of ONCE (triggers.js) once at most, a `ship` order dropping
 * every `shipped` line and SHIP_NO_DEPLOY, and written SHIP_NO_DEPLOY where he shuts the deploy (isShut) or says yes to a
 * ship without it; a `deploy` order not alone (isDeployAlone) drops both too, and a `ship` some repo used up, SHIP_NO_DEPLOY
 * beside it unless `ship` is held; then the approved asks' grants no word counts. Null for no line ever, no `keepsEmpty`.
 * @param {'findings'|'ship'|'repos'|'marks'} pass the pass (PASSES)
 * @param {string|null} held the file's text now, null where there is no file
 * @param {{counts: object, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[], noDeploy?: boolean}} said wordsIn's (triggers.js), `repos` the granted slugs
 * @param {(run: string) => boolean} [alive] whether a deploy run still goes (runAlive in workflow/lib/run-id.js), none by default
 * @returns {string|null} the text, or null where the prompt writes no file
 */
export function passText(pass, held, said, alive = NONE_ALIVE) {
  const { triggers, keepsEmpty } = PASSES[pass];
  // An answer that names a line the pass does not hold grants nothing here.
  const yeses = approvedIn(held, said);
  const approved = yeses.map(askOf).filter(Boolean);
  let lines = keptLines(pass, held, said, yeses, alive);
  for (const word of triggers) {
    const count = said.counts[word];
    // A session started before a word was added sends no count of it, which orders nothing.
    if (!(count > 0)) continue;
    const isWhole = word === 'deploy' && deploysWhole(said);
    // With its `shipped` lines gone, a `ship` one repo used up would cover every later deploy there.
    const isOver = isWhole && lines.some((line) => line.startsWith(SHIPPED));
    if (word === 'ship' || isWhole) lines = lines.filter((line) => !line.startsWith(SHIPPED) && line !== SHIP_NO_DEPLOY && !(isOver && line === 'ship'));
    if (isWhole && !lines.includes('ship')) lines = [...lines, SHIP_NO_DEPLOY];
    const isLeftOut = word === 'ship' && (isShut(said) || approved.some(({ act }) => act === SHIP_NO_DEPLOY));
    const line = isLeftOut ? SHIP_NO_DEPLOY : word;
    lines = ONCE.includes(word) ? withLine(lines, line) : [...lines, ...Array(count).fill(line)];
  }
  if (pass === 'repos') lines = [...lines, ...reposGrants(approved, said)];
  if (pass === 'marks') lines = approved.map(({ act, target }) => `${act} ${target}`).reduce(withLine, lines);
  if (!keepsEmpty && lines.length === 0 && linesOf(held).length === 0) return null;
  return textOf(lines);
}

/**
 * The ship pass's text for a blocked command's grant note (grantRead in triggers.js): each word it grants
 * added once, and not at all where the pass already holds it, so one allowed call stays one grant beside
 * the owner's own order for it; held lines first, in their order.
 * @param {string|null} held the ship pass's text, null where there is no file
 * @param {{counts: object}} said grantRead's read
 * @returns {string}
 */
export function grantText(held, said) {
  return textOf(PASSES.ship.triggers.filter((word) => said.counts[word] > 0).reduce(withLine, linesOf(held)));
}

// The owner's words that cover a whole ship in each repo, each held with no `shipped <root>`: his `ship`, and his ship
// with a no to its deploy (SHIP_NO_DEPLOY).
const SHIPS = ['ship', SHIP_NO_DEPLOY];

// The words of COVERED_BY that cover a whole ship in one repo, each until that repo's ship ends (endShip): SHIPS, and
// AGENT_OK, held as the repo's own `agent:ok <root>` line (openShip).
const WHOLE = [...SHIPS, AGENT_OK];

// Whether a WHOLE word covers the repo at `root`; a root of null, a repo not known, is covered while any line of it is held.
const wholeCovers = (lines, word, root) => {
  if (word === AGENT_OK) return lines.some((line) => (root === null ? line.startsWith(`${AGENT_OK} `) : line === `${AGENT_OK} ${root}`));
  return lines.includes(word) && (root === null || !lines.includes(`${SHIPPED}${root}`));
};

/**
 * The word of a ship pass that covers an act in the repo at `root`, the one reader the guard and the ship's preflight
 * share: of the act's COVERED_BY words (stages.js), a whole-ship word while it covers that repo (SHIPS, else `agent:ok`),
 * else the word's own line where the pass holds it, else none.
 * @param {string|null} held the ship pass's text
 * @param {string} act a COVERED_BY act (`commit`, `push`, a ship stage)
 * @param {string|null} root the repo root (repoRoot in workflow/lib/git.js); null where the repo is not known, a whole-ship word covering while held
 * @returns {string|null}
 */
export function coveringWord(held, act, root) {
  const lines = linesOf(held);
  const whole = COVERED_BY[act].find((word) => WHOLE.includes(word) && wholeCovers(lines, word, root));
  return whole ?? COVERED_BY[act].find((word) => !WHOLE.includes(word) && lines.includes(word)) ?? null;
}

/**
 * Whether a ship pass holds the repo's `used <kind>` record (spendAt): a grant of the act was used there before the
 * owner's next message.
 * @param {string|null} held the ship pass's text
 * @param {'commit'|'push'} kind the act
 * @param {string} root the repo root
 * @returns {boolean}
 */
export const hasUsed = (held, kind, root) => linesOf(held).some(isUsedIn(kind, root));

/**
 * The sentence every refusal for want of an owner word ends with: what opens the act. An owner word's act opens on its
 * word, `or "ship"` where the act's COVERED_BY words (stages.js) hold `ship`; a new issue or pull request on another repo
 * (`create`) on the repo's name, but on the home repo on his yes alone. Each opens on his yes to a question that asks for it.
 * @param {string} act the act the refusal names (`commit`, `push`, `deploy`, `file`, `ship`, `create`)
 * @param {{repo?: string, home?: boolean}} [creation] a creation's repo (`<owner/name>` for several), and whether it is the home repo
 * @returns {string}
 */
export const opensLine = (act, { repo = null, home = false } = {}) => {
  const creates = act === 'create';
  const question = creates ? `File it on ${repo}?` : `${act[0].toUpperCase()}${act.slice(1)} ...?`;
  const yes = `his yes, in any words, to a question of yours that asks for it ("${question}"), which the kit records from your reply`;
  if (home) return `Only ${yes}, opens it.`;
  const ship = Object.hasOwn(COVERED_BY, act) && COVERED_BY[act].includes('ship') ? ' or "ship"' : '';
  const noun = creates ? 'name' : 'word';
  return `The ${noun} "${creates ? repo : act}"${ship} in the owner's own message opens it, and the ${noun} alone on its line always does. So does ${yes}.`;
};

/**
 * What stands in opensLine's place where a deploy is refused in a session with no id: no pass can be read there, so his
 * word in chat opens none. The deploy check rules in a Claude session alone (deployJudges in gate.js), never at his terminal.
 */
export const DEPLOY_AT_TERMINAL = 'This session has no id, so no word of his in chat can reach this check. He can run the deploy from his own terminal, where it asks for none.';

// The act of COVERED_BY one simple command makes: git's commit or push (GIT_ACTS, each the git subcommand of its name,
// past git's global options), or the stage a `workkit ship` call runs to, a bare one (or a flag first) through
// DEFAULT_STAGE, the ship program's own default; null for any other command.
function actOf(words) {
  const call = programOf(words);
  if (call?.program === 'git') return GIT_ACTS.find((act) => act === gitSubcommand(call.args).sub) ?? null;
  if (call?.program !== 'workkit' || !stagesCall(call.args)) return null;
  return STAGES.includes(call.args[1]) ? call.args[1] : DEFAULT_STAGE;
}

/**
 * The acts of COVERED_BY a command makes, in order, one for each command it runs (commandsRun in writes.js, a shell's
 * `-c` script read as writesOf reads it): git's commit or push past git's global options, or the stage a `workkit ship`
 * call runs to, a bare one (or a flag first) through DEFAULT_STAGE; none for any other command.
 * @param {string[]} words the command's words (commandsIn in shell.js), its program found past wrappers (programOf in writes.js)
 * @returns {string[]}
 */
export const commandActs = (words) => commandsRun(words).map(actOf).filter((act) => act !== null);

/**
 * Whether an order a ship pass holds covers the writes a command makes, the owner's question guard's one question
 * (the `$.workkit` noun's): it makes one at least (writesOf), and each is an act (commandActs' reading) whose covering
 * word the pass holds (coveringWord, the repo not known, so a whole-ship word covers while held and the guard at the act
 * judges the repo). A write that is no such act (a `git add`, a `gh pr merge`), alone or beside a covered one in a script, is covered
 * by no order; a `file`, a slug or a step word orders an issue record or a creation, which waits on no order.
 * @param {string|null} held the ship pass's text, null for none
 * @param {string[]} words the command's words (commandsIn in shell.js)
 * @returns {boolean}
 */
export function orderCovers(held, words) {
  const writes = writesOf(words);
  return writes.length > 0 && writes.every((write) => {
    const act = actOf(write.words);
    return act !== null && coveringWord(held, act, null) !== null;
  });
}

/**
 * Whether a whole ship covers the repo at `root`: the pass holds a word of SHIPS and no `shipped <root>` line, or that
 * repo's `agent:ok <root>` line (openShip).
 * @param {string|null} held the ship pass's text
 * @param {string|null} root the repo root (repoRoot in workflow/lib/git.js); null where the repo is not known, which either covers while held
 * @returns {boolean}
 */
export function shipCovers(held, root) {
  const lines = linesOf(held);
  return WHOLE.some((word) => wholeCovers(lines, word, root));
}

/**
 * A pass's text with the open asks of one act removed, since the act is done; unchanged for an act that holds an ask
 * for each question (`file`, `create`), each filing and creation being for its own issue, and for a word that is no act.
 * @param {string|null} held the pass's text
 * @param {string} act the act, its target after it where it has one (`commit`, `go me/app#3`)
 * @returns {string}
 */
export function doneAsks(held, act) {
  const [name, target = NONE] = act.split(' ');
  const isDone = (ask) => ask !== null && sameTarget(ask, { act: name, target });
  const isSingle = Object.hasOwn(ACTS, name) && ACTS[name].single;
  return textOf(linesOf(held).filter((line) => !(isSingle && isDone(askOf(line)))));
}

/**
 * A pass's text with one grant of a one-time word used up: one line of it removed, and with it the
 * open asks of its act (doneAsks); a text holding no line of the word is unchanged.
 * @param {string|null} held the pass's text
 * @param {string} word the word used (`file`, `commit`, `push`, `deploy`, `go <target>`, `pass <target>`)
 * @returns {string}
 */
export function spend(held, word) {
  const lines = linesOf(held);
  return lines.includes(word) ? doneAsks(textOf(without(lines, word)), word) : textOf(lines);
}

/**
 * A ship pass's text with one commit or push grant used up at `at` in the repo at `root`: spend's, and the one line
 * `used <kind> <root> <at>` in the place of the act's line before it in that repo alone (isUsedIn). Unchanged where the
 * pass holds no such grant.
 * @param {string|null} held the ship pass's text
 * @param {'commit'|'push'} kind the act
 * @param {string} root the repo root
 * @param {string|null} at what the act would move (commitAt, pushAt in ship-guard.js), null for nothing known, which writes no `used` line
 * @returns {string}
 */
export function spendAt(held, kind, root, at) {
  if (at === null || !holds(held, kind)) return spend(held, kind);
  return inPlace(spend(held, kind), isUsedIn(kind, root), `${usedStart(kind, root)}${at}`);
}

/**
 * Whether an act at `at` is the one that used the repo's last grant of it up (spendAt) and did not land: each part of `at`
 * stands in that repo's `used` line (isUsedIn) as it is now, so nothing the grant was used on has moved.
 * @param {string|null} held the ship pass's text
 * @param {'commit'|'push'} kind the act
 * @param {string} root the repo root
 * @param {string|null} at what the act would move now, null for nothing known, which is no retry
 * @returns {boolean}
 */
export function isRetry(held, kind, root, at) {
  if (at === null) return false;
  const start = usedStart(kind, root);
  const used = linesOf(held).filter(isUsedIn(kind, root)).flatMap((line) => line.slice(start.length).split(AT_JOIN));
  return at.split(AT_JOIN).every((part) => used.includes(part));
}

/**
 * A pass's text once the act of a word is done: one line of it removed where the pass holds one (spend), and its open asks
 * in any case (doneAsks).
 * @param {string|null} held the pass's text
 * @param {string} word the word used (spend's)
 * @returns {string}
 */
export const useUp = (held, word) => doneAsks(spend(held, word), word);

/**
 * Whether the deploy is covered for an event, a commit or a push of a deploy run in the repo at `root`: a word of
 * COVERED_BY's deploy covers it there (coveringWord: `deploy` held, or the owner's `ship` over that repo), or the pass holds
 * that very run's record (`used deploy <run>`, `kept deploy <run>`), which ends once the run is gone (endsNow).
 * @param {string|null} held the ship pass's text
 * @param {string|null} run the deploy run's id (WORKKIT_DEPLOY), null outside one, which nothing covers
 * @param {string} root the repo root (repoRoot in workflow/lib/git.js)
 * @returns {boolean}
 */
export const deployCovers = (held, run, root) => Boolean(run)
  && (coveringWord(held, 'deploy', root) !== null || runLines(run).some((line) => holds(held, line)));

/**
 * A ship pass's text once an event of the deploy run `run` starts in the repo at `root`; unchanged where the run holds a
 * record or nothing covers the deploy (coveringWord). A held `deploy`, under a `ship` too, turns into `used deploy <run>`;
 * under the owner's `ship` alone, which the ship's end uses up, the run takes nothing and is marked `kept deploy <run>`.
 * Either way the open deploy asks go (doneAsks). npm's own dry run takes nothing: `kept deploy <run>` added alone.
 * @param {string|null} held the ship pass's text
 * @param {string} run the deploy run's id (WORKKIT_DEPLOY)
 * @param {string} root the repo root
 * @param {{dry?: boolean}} [options] `dry`: npm's own `--dry-run`
 * @returns {string|null}
 */
export function deployStart(held, run, root, { dry = false } = {}) {
  const lines = linesOf(held);
  if (coveringWord(held, 'deploy', root) === null || runLines(run).some((line) => lines.includes(line))) return held;
  const kept = textOf([...lines, `${KEPT_DEPLOY}${run}`]);
  if (dry) return kept;
  if (!lines.includes('deploy')) return doneAsks(kept, 'deploy');
  return doneAsks(textOf(lines.map((line) => (line === 'deploy' ? `${USED_DEPLOY}${run}` : line))), 'deploy');
}

/**
 * A ship pass's text once an event of the deploy run `run` failed or proved it dry: its `used deploy <run>` turned back
 * into `deploy` (giveBack, held once at most) and `kept deploy <run>` in its place, so no later event of it takes the grant
 * again; a run that took nothing is marked kept alone.
 * @param {string|null} held the ship pass's text
 * @param {string} run the deploy run's id (WORKKIT_DEPLOY)
 * @returns {string}
 */
export function deployKept(held, run) {
  const [used, kept] = runLines(run);
  const lines = linesOf(held);
  if (!lines.includes(used)) return textOf(withLine(lines, kept));
  return textOf(withLine(lines.map((line) => (line === used ? kept : line)), 'deploy'));
}

/**
 * The line of the grant a yes to an ask writes, as the passes hold it: its act's word, a ship's either line (SHIPS), a
 * creation's repo, else its mark.
 * @param {string[]} lines the lines of every pass (linesOf)
 * @param {{act: string, target: string}} ask the ask he approved
 * @returns {string|undefined} undefined where no pass holds it, a ship's once it ended in a repo
 */
export function heldGrant(lines, { act, target }) {
  if (act === 'create') return lines.find((line) => ghRepoIsHere(line, target));
  if (wordOf(act) === 'ship') return lines.some((line) => line.startsWith(SHIPPED)) ? undefined : SHIPS.find((word) => lines.includes(word));
  return lines.find((line) => line === (ACTS[act].pass === 'marks' ? `${act} ${target}` : act));
}

/**
 * A pass's text with one grant of a one-time word given back, spend undone: one line of it added.
 * @param {string|null} held the pass's text, null where there is no file
 * @param {string} word the word given back (`file`, a repos pass's slug, a mark)
 * @returns {string}
 */
export function giveBack(held, word) {
  return textOf([...linesOf(held), word]);
}

/**
 * A repos pass's text with one creation on `slug` used up: one line of the slug, any letter case,
 * removed (spend); an ask or a word is no such line.
 * @param {string|null} held the repos pass's text
 * @param {string} slug the repo the creation landed on, owner/name
 * @returns {string}
 */
export function spendRepo(held, slug) {
  const granted = linesOf(held).find((line) => ghRepoIsHere(slug, line));
  return granted === undefined ? textOf(linesOf(held)) : spend(held, granted);
}

/**
 * A ship pass's text once the repo at `root` has finished its ship: under a word of SHIPS, `shipped <root>` added once,
 * so it covers that repo no more; that repo's `agent:ok <root>` line dropped; and the open ship asks removed (doneAsks).
 * The text unchanged where it holds neither.
 * @param {string|null} held the ship pass's text
 * @param {string} root the repo root
 * @returns {string|null}
 */
export function endShip(held, root) {
  const own = `${AGENT_OK} ${root}`;
  const shipping = SHIPS.some((word) => holds(held, word));
  if (!shipping && !holds(held, own)) return held;
  const ended = without(linesOf(doneAsks(held, 'ship')), own);
  return textOf(shipping ? withLine(ended, `${SHIPPED}${root}`) : ended);
}

/**
 * A ship pass's text once an `agent:ok` commit opened a ship in the repo at `root`: `agent:ok <root>` added once, which
 * covers every stage there but the deploy (COVERED_BY), never the owner's `ship`, whose `shipped` lines stay as they are.
 * @param {string|null} held the ship pass's text
 * @param {string} root the repo root
 * @returns {string}
 */
export function openShip(held, root) {
  return textOf(withLine(linesOf(held), `${AGENT_OK} ${root}`));
}

// <edit> as <pass> takes it: a pass that keeps no empty file (PASSES' `keepsEmpty`) answers null, no
// file, where the edit empties it; an empty one the edit leaves empty is unchanged.
const passEdit = (pass, edit) => (PASSES[pass].keepsEmpty ? edit : (held) => {
  const text = edit(held);
  return text === '' && held !== '' ? null : text;
});

/**
 * The edits an owner prompt makes, in order: the stamp one message on (nextStamp), then each pass of
 * PASSES its passText text as passEdit hands it on, null for no file there. A blocked command's grant
 * note (`said.outcome` `grant`, grantRead in triggers.js) is no owner message: its one edit is the ship
 * pass's grantText, no stamp and no other pass. The pass program (workflow/identity/pass-write.js) runs each under its file's lock.
 * @param {string} session the session id
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @param {object} said wordsIn's read of the prompt (triggers.js), `repos` the granted slugs, or grantRead's
 * @param {(run: string) => boolean} [alive] whether a deploy run still goes, handed to passText; none reads every run as gone
 * @returns {Array<{path: string, edit: (held: string|null) => string|null}>}
 */
export const promptEdits = (session, home, said, alive) => {
  if (said.outcome === 'grant') return [{ path: passPath('ship', session, home), edit: (held) => grantText(held, said) }];
  return [
    { path: passStampPath(session, home), edit: nextStamp },
    ...Object.keys(PASSES).map((pass) => ({ path: passPath(pass, session, home), edit: passEdit(pass, (held) => passText(pass, held, said, alive)) })),
  ];
};

/**
 * The edits a stop makes for the asks of its final reply, every pass of PASSES its asksText text as passEdit hands
 * it on, and no stamp, since a stop is no owner message. A ship pass that is not there is left so (null), since
 * safety:ship-guard stands down for a missing one.
 * @param {string} session the session id
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @param {{asks: object[], asked: boolean, numbers?: string[], first?: object[]}} reply asksIn's (asks.js), each target
 *   resolved, and asksText's `first`
 * @returns {Array<{path: string, edit: (held: string|null) => string|null}>}
 */
export const askEdits = (session, home, { asks, ...reply }) => Object.keys(PASSES).map((pass) => ({
  path: passPath(pass, session, home),
  edit: passEdit(pass, (held) => {
    const isLeft = held === null && PASSES[pass].keepsEmpty;
    return isLeft ? null : asksText(pass, held, asks, reply);
  }),
}));

/**
 * The one writer a guard, the gate, the ship program and the batch go change a session's pass through: the facts'
 * locked edit (editMarker in workflow/lib/lock.js) of the session's pass file (sessionPassPath in markers.js). No session
 * id, no pass file (unless `create`, a give-back's: the edit handed null) or an unchanged text
 * writes nothing. A pass that keeps no empty file is removed where the edit empties it (passEdit).
 * @param {string} pass the pass (`findings`, `ship`, `repos`, `marks`)
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {(held: string|null) => string} edit the text edit
 * @param {{create?: boolean}} [options]
 * @returns {Promise<{wrote: boolean, failed: string|null}>} whether it changed or removed the pass; null or why the write failed, the path in it
 */
export async function editPass(pass, facts, edit, { create = false } = {}) {
  const path = sessionPassPath(pass, facts.env);
  if (!path) return { wrote: false, failed: null };
  try {
    return { wrote: await facts.editMarker(path, passEdit(pass, edit), { create }), failed: null };
  } catch (err) {
    return { wrote: false, failed: `the ${pass} pass at ${path} could not be written (${err?.message ?? err})` };
  }
}

/**
 * The one refusal of an act a guard let through whose grant could not be written down (editPass's `failed`): the ship
 * guard's commit, push or deploy event, the findings guard's create and the reach guard's creation.
 * @param {string} guard the guard, as its refusals name it (`ship-guard`)
 * @param {string} act the act (`push`, `gh issue create on <owner/name>`)
 * @param {string} failed why the pass could not be written (editPass's `failed`)
 * @returns {string}
 */
export const unrecorded = (guard, act, failed) => `${guard}: BLOCKED this ${act}: it passed every check, but ${failed}, so the grant it uses could not be recorded.\nFix the file or its folder, then run it again.`;

// What a lost give-back names, by the pass: whose line it is and the grant in it.
const LOST = {
  findings: () => 'findings-guard: the file grant this create used',
  repos: (lines) => `reach-guard: the grant this new issue or pull request used on ${andList(lines)}`,
  marks: (lines) => `gh: the owner's word this call used (${lines.join(', ')})`,
};

/**
 * Gives back the lines a call used up in one pass (a spend's) once a later spend refused the call, or the call it let
 * through ended non-zero: each added through editPass (giveBack), the pass made when the spend removed it, so a call
 * that did nothing uses no grant.
 * @param {string} pass the pass (`findings`, `repos`, `marks`)
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {string[]} lines the lines it used (`file`, a repo's slug, a mark)
 * @returns {Promise<string|null>} the line saying the grant is lost when the pass could not be written; else null
 */
export async function giveBackPass(pass, facts, lines) {
  const { failed } = await editPass(pass, facts, (held) => lines.reduce((text, line) => giveBack(text, line), held), { create: true });
  if (failed === null) return null;
  return `${LOST[pass](lines)} is lost, since ${failed}.`;
}
