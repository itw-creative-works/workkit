/**
 * hooks/mods/owner-pass.js: safety:owner-pass. The session's passes, as text only: the agent's asks each
 * holds (asksText), what each pass file (passPath in markers.js) takes for what an owner prompt said
 * (wordsIn in triggers.js), the edits an owner prompt and a stop make (promptEdits, askEdits), the one question
 * every guard asks of a pass (opening), what a run takes and gives back (taken, givenBack), and those over the
 * files (takeFor, endRun), through the one writer of a pass (editPass) (docs/hooks.md § safety:owner-pass).
 * A pass whose empty file means nothing (the findings pass) has no file while it holds nothing.
 */

import {
  ACTS, AGENT_OK, GIT_ACTS, ORDER_WORDS, PASSES, SHIP_NO_DEPLOY, actOf, coveredBy, lineOf, ordersShip, wordOf,
} from './acts.js';
import {
  MAX_ORDERS, NONE, askLine, askOf, choiceOf, letterOf, questionOf, unnumbered,
} from './asks.js';
import { heldPass, passPath, sessionPassPath } from './markers.js';
import { ghRepoIsHere, homeRepoOf } from './optin.js';
import { DEFAULT_STAGE, STAGES, stagesCall } from './stages.js';
import { anyOf, lowered, wholeWord } from './text.js';
import { gitSubcommand } from './tree-guard.js';
import { commandsRun, programOf, writesOf } from './writes.js';

/** What a ship pass's line for a repo whose ship has ended starts with, the root after it. */
export const SHIPPED = 'shipped ';

/** What joins the parts of an act's `at` in one word: no ref's name and no commit may hold it. */
export const AT_JOIN = '~';

// Whether a pass line is a record, which grants nothing: `used <run> <at> <line>`, the grant a run took, or `kept <run> -
// <line>`, a run that takes nothing more and gives nothing back. One of any other form is a record too.
const isRecord = (line) => /^(?:used|kept) /.test(line);

// A record's parts, `act` the one its grant is of (null for none); null for a line of any other form.
function recordOf(record) {
  const [, kind, run, at, line] = /^(used|kept) (\S+) (\S+) (.+)$/.exec(record) ?? [];
  return kind === undefined ? null : { kind, run, at, line, act: actOf(line) };
}
const keptLine = (run, line) => `kept ${run} ${NONE} ${line}`;

// Whether an act's grant lasts until a ship ended, and whether a held line is one that covers each repo until its own did.
const lastsShip = (act) => ACTS[act]?.lasts === 'ship';
const isShipLine = (line) => lastsShip(actOf(line)) && ACTS[actOf(line)].line === 'word';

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
// The lines with one more grant of an act: one more of what each repo or issue takes one of, any other held once.
const withGrant = (lines, act, line) => (ACTS[act].per === null ? withLine(lines, line) : [...lines, line]);

/**
 * Whether a pass's text holds a line of the word.
 * @param {string|null} held the pass's text
 * @param {string} word the word
 * @returns {boolean}
 */
export const holds = (held, word) => linesOf(held).includes(word);

// What every ask's line starts with (askLine in asks.js); a line askOf does not read past it is no ask.
const ASK = 'ask ';

// Whether a grant is open to a later message: one held until its use, but for a word his own no takes back.
const isOpenGrant = ({ line, once, lasts }) => (line === 'word' ? once !== null && lasts !== 'message' : lasts === 'run');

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
    const act = actOf(line);
    if (act === null || !isOpenGrant(ACTS[act]) || (isShipped && lastsShip(act))) return [];
    const target = { word: NONE, target: line, both: line.slice(act.length + 1) }[ACTS[act].line];
    return [{
      line, act, target, at: NONE, when: NONE, count: 1, words: '', isGrant: true,
    }];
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

// --- what an owner message does to a pass ---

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

// The words whose act a deploy rides on: each that covers a step before it.
const BEFORE_DEPLOY = ORDER_WORDS.filter((word) => ACTS[word].covers.some((act) => ACTS[SHIP_NO_DEPLOY].covers.includes(act)));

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
    const isWhole = turned.some((each) => coveredBy('deploy').includes(wordOf(each.act)) && questionOf(each) === questionOf(ask) && letterOf(each) === letterOf(ask));
    return isWhole && picked.every(({ act }) => act === 'deploy');
  };
  // A grant he takes back stands in `refused` as its own line, the word it is.
  return [...noes, ...refused.map(wordOf)].some((word) => BEFORE_DEPLOY.includes(word))
    || turned.some((ask) => BEFORE_DEPLOY.includes(wordOf(ask.act)) && isNo(ask));
}

// Whether an owner message orders a deploy with every step before it, the whole process as his ship is, and whether it
// orders either, which starts a new ship.
const deploysWhole = (said) => said.counts.deploy > 0 && !isDeployAlone(said);
const startsShip = (said) => deploysWhole(said) || Object.keys(ACTS).some((act) => ordersShip(act) && said.counts[wordOf(act)] > 0);

// The acts a message says no to, the deploy among them where wordsIn reads it shut.
const noesOf = (said) => [...said.noes, ...(said.noDeploy === true ? ['deploy'] : [])].filter((no) => Object.hasOwn(ACTS, no));

// What an act turns into where a message keeps out an act that one never holds (`without` in ACTS); null for nothing.
const turnedBy = (noes, act) => (ACTS[ACTS[act]?.without]?.never.some((out) => noes.includes(out)) ? ACTS[act].without : null);

// The held lines an owner message leaves, in order. An ask stays unless he answered it, approved another choice of its
// question, ordered the ship it asks for (or a deploysWhole), or said no to its word, a no to `file` one to the filing's repo
// too. A grant stays unless he said no to it (its `no`), took it back, or it lasts one message; a run's record while the
// run goes, a no to its grant leaving it nothing to give back.
function keptLines(pass, held, said, approved, alive) {
  const noes = noesOf(said);
  const chosen = [...approved, ...said.approved].map(askOf).filter(Boolean);
  const isShip = startsShip(said);
  const isOff = (act) => noes.some((no) => no === wordOf(act) || (ACTS[no].no === 'pass' && ACTS[no].pass === pass)
    || (ACTS[no].with.includes(act) && holds(held, no)));
  const kept = linesOf(held).filter((line) => {
    const ask = askOf(line);
    if (ask === null) return !line.startsWith(ASK);
    return !approved.includes(line) && !chosen.some((each) => isOtherChoice(each, ask)) && !(isShip && lastsShip(ask.act))
      && !said.noes.includes(wordOf(ask.act)) && !(said.noes.includes('file') && isFiling(ask));
  }).flatMap((line) => {
    if (line.startsWith(ASK)) return [line];
    if (isRecord(line)) {
      const record = recordOf(line);
      if (record === null || !alive(record.run)) return [];
      return [isOff(record.act) || noes.includes(ACTS[record.act]?.half) ? keptLine(record.run, record.line) : line];
    }
    const act = actOf(line);
    return isOff(act) || (act !== null && (ACTS[act].lasts === 'message' || ACTS[act].pass !== pass)) ? [] : [line];
  });
  return said.refused.reduce((lines, line) => without(lines, line), kept).map((line) => {
    const ask = askOf(line);
    const turned = turnedBy(noes, ask ? ask.act : actOf(line));
    if (turned === null) return line;
    return ask ? askLine({ ...ask, act: turned }, ask.when) : lineOf(turned);
  });
}

// What an owner message grants, each `[act, line]`: the approved creations, MAX_ORDERS in all at most, and those it orders
// beside them; the other yeses no word of his counts; then each word it orders, the entries that come with it first, but for
// a deploy alone. A count no model gave (`guessed`) grants nothing.
function grantsOf(said, approved) {
  const slugs = approved.filter(({ act }) => act === 'create').flatMap(({ target, count }) => Array(count).fill(target)).slice(0, MAX_ORDERS);
  const marks = approved.filter(({ act }) => ACTS[act].line === 'both').map(({ act, target }) => [act, lineOf(act, target)]);
  const orders = Object.keys(ACTS).filter((act) => ACTS[act].ordered && ACTS[act].line === 'word').flatMap((act) => {
    const { counts, with: beside, without: other } = ACTS[act];
    const count = said.guessed.includes(counts) ? 0 : said.counts[counts] ?? 0;
    if (count === 0) return [];
    const isLeftOut = turnedBy(noesOf(said), act) !== null || approved.some((ask) => ask.act === other);
    return [...(act === 'deploy' && isDeployAlone(said) ? [] : beside), ...Array(count).fill(isLeftOut ? other : act)];
  });
  return [...[...slugs, ...said.repos].map((slug) => ['create', slug]), ...marks, ...orders.map((name) => [name, lineOf(name)])];
}

/**
 * The text a pass file takes for what an owner prompt said: the lines he leaves (keptLines), first and in their order,
 * then each grant of the pass's the message gives (grantsOf). A `ship` he orders, or a deploy with the steps before it,
 * starts a new ship: every `shipped` line goes, and SHIP_NO_DEPLOY, and before a deploy a `ship` some repo used up; those
 * steps are SHIP_NO_DEPLOY unless `ship` is held. Null for no line before or after, in a pass that keeps no empty file.
 * @param {'findings'|'ship'|'repos'|'marks'} pass the pass (PASSES)
 * @param {string|null} held the file's text now, null where there is no file
 * @param {{counts: object, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[], noDeploy?: boolean}} said wordsIn's (triggers.js), `repos` the granted slugs
 * @param {(run: string) => boolean} [alive] whether a run still goes (runAlive in workflow/lib/run-id.js), none by default
 * @returns {string|null} the text, or null where the prompt writes no file
 */
export function passText(pass, held, said, alive = NONE_ALIVE) {
  // An answer that names a line the pass does not hold grants nothing here.
  const yeses = approvedIn(held, said);
  let lines = keptLines(pass, held, said, yeses, alive);
  if (pass === ACTS.ship.pass && startsShip(said)) {
    // With its `shipped` lines gone, a ship one repo used up would cover every later deploy there, but for one he orders again.
    const isShipped = lines.some((line) => line.startsWith(SHIPPED));
    const isOver = (act) => ACTS[act].never.length > 0 || (isShipped && !(said.counts[wordOf(act)] > 0));
    lines = lines.filter((line) => !line.startsWith(SHIPPED) && !(isShipLine(line) && isOver(actOf(line))));
  }
  for (const [act, line] of grantsOf(said, yeses.map(askOf))) {
    const isCovered = lines.some((each) => ACTS[actOf(each)]?.without === act);
    if (ACTS[act].pass === pass && !isCovered) lines = withGrant(lines, act, line);
  }
  return !PASSES[pass].keepsEmpty && lines.length === 0 && linesOf(held).length === 0 ? null : textOf(lines);
}

// The ship pass's text for a blocked command's grant note, `said` grantRead's (triggers.js): held lines first, then each
// word it grants, once and not at all where the pass holds it, so one allowed call stays one grant beside his own order for it.
const grantText = (held, said) => textOf(PASSES.ship.triggers.filter((word) => said.counts[word] > 0).reduce(withLine, linesOf(held)));

// --- what opens an act, and what its run takes ---

// The held line that opens an act: a whole ship's while it covers the repo at `root` (any of them for a root of null),
// before the act's own.
function lineFor(lines, act, root, target) {
  const isOver = (line) => isShipLine(line) && lines.includes(`${SHIPPED}${root}`);
  const heldAs = (name) => (lastsShip(name)
    ? lines.find((line) => actOf(line) === name && (root === null || (line === lineOf(name, root) && !isOver(line))))
    : lines.find((line) => ghRepoIsHere(line, lineOf(name, target))));
  return coveredBy(act).toSorted((a, b) => lastsShip(b) - lastsShip(a)).map(heldAs).find((line) => line !== undefined) ?? null;
}

// Whether a record is of an act that did not land: the same one at `at`, nothing it would move having moved. One that
// knows only its repo tells no landed act from any other, so none is a retry: the safe side.
const isUnlanded = (record, act, at) => record.kind === 'used' && record.act === act && record.at.includes(AT_JOIN)
  && at.split(AT_JOIN).every((part) => record.at.split(AT_JOIN).includes(part));

/**
 * What opens an act, the one question every guard, the ship's preflight and orderCovers ask of a pass, the first that
 * holds: the record of a run it stands in, whatever that run started but for what its grant never lets out; the record of
 * the same act not landed; a held word that covers it.
 * @param {string|null} held the pass's text
 * @param {string} act the act: a stage of the ship, `file`, `create`, `go` or `pass`
 * @param {{runs?: string[], at?: string|null, root?: string|null, target?: string}} [use] `runs` the runs the call stands
 *   in; `at` what a commit or a push would move, its repo's digest first; `root` the repo root, null for one not known,
 *   which a whole ship covers while held; `target` what the act is on
 * @returns {{by: 'run'}|{by: 'retry'}|{by: 'word', word: string}|null}
 */
export function opening(held, act, {
  runs = [], at = null, root = null, target,
} = {}) {
  const lines = linesOf(held);
  const records = lines.map(recordOf).filter((record) => record !== null && record.act !== null);
  if (records.some((record) => runs.includes(record.run) && !ACTS[record.act].never.includes(act))) return { by: 'run' };
  if (at !== null && records.some((record) => isUnlanded(record, act, at))) return { by: 'retry' };
  const line = lineFor(lines, act, root, target);
  return line === null ? null : { by: 'word', word: actOf(line) };
}

// Whether a run holds a record of the ship pass already: its every event, workspace and hook goes on the one grant it took.
// Each filing, creation and mark takes its own.
const tookIt = (held, act, { run }) => ACTS[act].pass === 'ship' && linesOf(held).some((line) => recordOf(line)?.run === run);

/**
 * A pass's text once a run took what opens its act (opening), the act's open asks gone. A held line of the act's own, under a
 * wider word too, turns into `used <run> <at> <line>`; the repo's last record of the act turns into its own run's `kept`, so that
 * one is no retry after it, and what its run still starts goes through. A wider word stays held, and with no line of the act's
 * own the run is marked `kept`. A retry's record names the new run. npm's own dry run takes nothing: marked `kept` alone.
 * Unchanged for a run that took it already or stands inside one that did.
 * @param {string|null} held the pass's text
 * @param {string} act the act
 * @param {{run: string, runs?: string[], at?: string|null, root?: string|null, target?: string, dry?: boolean}} use
 *   opening's, `run` the run's own id and `runs` those it stands in; `dry`: npm's own `--dry-run`
 * @returns {string|null}
 */
export function taken(held, act, {
  run, runs = [], at = null, root = null, target, dry = false,
}) {
  const lines = linesOf(held);
  const opens = opening(held, act, { runs, at, root, target });
  if (tookIt(held, act, { run }) || opens?.by === 'run') return held;
  const line = lineFor(lines, act, root, target);
  if (dry && line !== null) return textOf([...lines, keptLine(run, line)]);
  const done = (text) => doneAsks(textOf(text), [act, target].filter(Boolean).join(' '));
  if (opens === null) return done(lines);
  const isRetry = opens.by === 'retry';
  const own = lines.find((each) => ghRepoIsHere(each, lineOf(act, target)));
  if (!isRetry && own === undefined) return done([...lines, keptLine(run, line)]);
  const last = at === null ? undefined : lines.map(recordOf).find((record) => record?.kind === 'used' && record.act === act
    && record.at.split(AT_JOIN)[0] === at.split(AT_JOIN)[0]);
  const left = (isRetry ? lines : without(lines, own)).map((each) => (last && recordOf(each)?.run === last.run ? keptLine(last.run, last.line) : each));
  return done([...left, `used ${run} ${at ?? NONE} ${isRetry ? last.line : own}`]);
}

// The records of a pass that name what a run took.
const tookBy = (held, run) => linesOf(held).filter((line) => line.startsWith(`used ${run} `));

/**
 * A pass's text once the run `run` failed: each grant it took held again, one held once at most staying one, and its record
 * kept, so nothing the run still starts takes the grant again.
 * @param {string|null} held the pass's text
 * @param {string} run the run's id
 * @returns {string|null} the text as it was where the run took nothing
 */
export function givenBack(held, run) {
  const lines = linesOf(held);
  const took = tookBy(held, run);
  if (took.length === 0) return held;
  const kept = lines.map((line) => (took.includes(line) ? keptLine(run, recordOf(line).line) : line));
  return textOf(took.map(recordOf).reduce((left, { act, line }) => withGrant(left, act, line), kept));
}

/**
 * The sentence every refusal for want of an owner word ends with: what opens the act. An owner word's act opens on its
 * word, `or "ship"` where a ship covers the act (coveredBy); a new issue or pull request on another repo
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
  const ship = coveredBy(act).includes('ship') ? ' or "ship"' : '';
  const noun = creates ? 'name' : 'word';
  const unlisted = creates ? ' (for a repo not on this machine\'s list, once you have asked him for it)' : '';
  return `The ${noun} "${creates ? repo : act}"${ship} in the owner's own message opens it, and the ${noun} alone on its line always does${unlisted}. So does ${yes}.`;
};

/**
 * What stands in opensLine's place where a deploy is refused in a session with no id: no pass can be read there, so his
 * word in chat opens none. The deploy check rules in a Claude session alone (deployJudges in gate.js), never at his terminal.
 */
export const DEPLOY_AT_TERMINAL = 'This session has no id, so no word of his in chat can reach this check. He can run the deploy from his own terminal, where it asks for none.';

// The act one simple command makes: git's commit or push (GIT_ACTS, each the git subcommand of its name, past git's global
// options), or the stage a `workkit ship` call runs to, a bare one (or a flag first) through DEFAULT_STAGE, the ship
// program's own default; null for any other command.
function commandAct(words) {
  const call = programOf(words);
  if (call?.program === 'git') return GIT_ACTS.find((act) => act === gitSubcommand(call.args).sub) ?? null;
  if (call?.program !== 'workkit' || !stagesCall(call.args)) return null;
  return STAGES.includes(call.args[1]) ? call.args[1] : DEFAULT_STAGE;
}

/**
 * The acts a command makes, in order, one for each command it runs (commandsRun in writes.js, a shell's
 * `-c` script read as writesOf reads it): git's commit or push past git's global options, or the stage a `workkit ship`
 * call runs to, a bare one (or a flag first) through DEFAULT_STAGE; none for any other command.
 * @param {string[]} words the command's words (commandsIn in shell.js), its program found past wrappers (programOf in writes.js)
 * @returns {string[]}
 */
export const commandActs = (words) => commandsRun(words).map(commandAct).filter((act) => act !== null);

/**
 * Whether an order a ship pass holds covers the writes a command makes, the owner's question guard's one question
 * (the `$.workkit` noun's): it makes one at least (writesOf), and each is an act (commandActs' reading) the pass opens
 * (opening, the repo not known, so a whole-ship word covers while held and the guard at the act
 * judges the repo). A write that is no such act (a `git add`, a `gh pr merge`), alone or beside a covered one in a script, is covered
 * by no order; a `file`, a slug or a step word orders an issue record or a creation, which waits on no order.
 * @param {string|null} held the ship pass's text, null for none
 * @param {string[]} words the command's words (commandsIn in shell.js)
 * @returns {boolean}
 */
export function orderCovers(held, words) {
  const writes = writesOf(words);
  return writes.length > 0 && writes.every((write) => {
    const act = commandAct(write.words);
    return act !== null && opening(held, act) !== null;
  });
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
 * A ship pass's text once the repo at `root` has finished its ship, which ends every grant that lasts one (`lasts` in ACTS):
 * under a word of his (`ship`, with its deploy or without), `shipped <root>` added once, so it covers that repo no more; a line
 * of that repo alone (`agent:ok <root>`) dropped, and the open asks of each. Unchanged where it holds none.
 * @param {string|null} held the ship pass's text
 * @param {string} root the repo root
 * @returns {string|null}
 */
export function endShip(held, root) {
  const lines = linesOf(held);
  const isShipping = lines.some(isShipLine);
  const isRoots = (line) => lastsShip(actOf(line)) && !isShipLine(line) && line === lineOf(actOf(line), root);
  if (!isShipping && !lines.some(isRoots)) return held;
  const left = lines.filter((line) => !isRoots(line) && !lastsShip(askOf(line)?.act));
  return textOf(isShipping ? withLine(left, `${SHIPPED}${root}`) : left);
}

/**
 * A ship pass's text once an `agent:ok` commit opened a ship in the repo at `root`: `agent:ok <root>` added once, which
 * covers every stage there but the deploy, never the owner's `ship`, whose `shipped` lines stay as they are.
 * @param {string|null} held the ship pass's text
 * @param {string} root the repo root
 * @returns {string}
 */
export const openShip = (held, root) => textOf(withLine(linesOf(held), lineOf(AGENT_OK, root)));

// --- the files ---

// <edit> as <pass> takes it: a pass that keeps no empty file (PASSES' `keepsEmpty`) answers null, no
// file, where the edit empties it; an empty one the edit leaves empty is unchanged.
const passEdit = (pass, edit) => (PASSES[pass].keepsEmpty ? edit : (held) => {
  const text = edit(held);
  return text === '' && held !== '' ? null : text;
});

/**
 * The edits an owner prompt makes, in order: each pass of PASSES its passText text as passEdit hands it on, null for no
 * file there. A blocked command's grant note (`said.outcome` `grant`, grantRead in triggers.js) is no owner message: its
 * one edit is the ship pass's grantText. The pass program (workflow/identity/pass-write.js) runs each under its file's lock.
 * @param {string} session the session id
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @param {object} said wordsIn's read of the prompt (triggers.js), `repos` the granted slugs, or grantRead's
 * @param {(run: string) => boolean} [alive] whether a run still goes, handed to passText; none reads every run as gone
 * @returns {Array<{path: string, edit: (held: string|null) => string|null}>}
 */
export const promptEdits = (session, home, said, alive) => {
  if (said.outcome === 'grant') return [{ path: passPath('ship', session, home), edit: (held) => grantText(held, said) }];
  return Object.keys(PASSES).map((pass) => ({ path: passPath(pass, session, home), edit: passEdit(pass, (held) => passText(pass, held, said, alive)) }));
};

/**
 * The edits a stop makes for the asks of its final reply, every pass of PASSES its asksText text as passEdit hands
 * it on. A ship pass that is not there is left so (null), since safety:ship-guard stands down for a missing one.
 * @param {string} session the session id
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @param {{asks: object[], asked: boolean, numbers?: string[], first?: object[]}} reply asksIn's (asks.js), each target
 *   resolved, and asksText's `first`
 * @returns {Array<{path: string, edit: (held: string|null) => string|null}>}
 */
export const askEdits = (session, home, { asks, ...reply }) => Object.keys(PASSES).map((pass) => ({
  path: passPath(pass, session, home),
  edit: passEdit(pass, (held) => (held === null && PASSES[pass].keepsEmpty ? null : asksText(pass, held, asks, reply))),
}));

/**
 * The one writer a guard, the gate, the ship program and the batch go change a session's pass through: the facts'
 * locked edit (editMarker in workflow/lib/lock.js) of the session's pass file (sessionPassPath in markers.js). No session
 * id, no pass file or an unchanged text writes nothing. A pass that keeps no empty file is removed where the edit empties
 * it (passEdit).
 * @param {string} pass the pass (`findings`, `ship`, `repos`, `marks`)
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {(held: string|null) => string} edit the text edit
 * @returns {Promise<{wrote: boolean, failed: string|null}>} whether it changed or removed the pass; null or why the write failed, the path in it
 */
export async function editPass(pass, facts, edit) {
  const path = sessionPassPath(pass, facts.env);
  if (!path) return { wrote: false, failed: null };
  try {
    return { wrote: await facts.editMarker(path, passEdit(pass, edit)), failed: null };
  } catch (err) {
    return { wrote: false, failed: `the ${pass} pass at ${path} could not be written (${err?.message ?? err})` };
  }
}

/**
 * The one refusal of an act a guard let through whose grant could not be written down (editPass's `failed`).
 * @param {string} guard the guard, as its refusals name it (`ship-guard`)
 * @param {string} act the act (`push`, `gh issue create on <owner/name>`)
 * @param {string} failed why the pass could not be written (editPass's `failed`)
 * @returns {string}
 */
export const unrecorded = (guard, act, failed) => `${guard}: BLOCKED this ${act}: it passed every check, but ${failed}, so the grant it uses could not be recorded.\nFix the file or its folder, then run it again.`;

// Whose refusals and notices speak for each pass's grants.
const GUARDS = {
  ship: 'ship-guard', findings: 'findings-guard', repos: 'reach-guard', marks: 'gh',
};

/**
 * Takes every grant one call that passed its guards needs, or none: each through its pass's locked edit (taken), which
 * decides, never the read before it. A grant gone by then, or one that cannot be written down, refuses the call and gives
 * the others back (endRun), but not where the act goes without it (`isOpen`, or a wider word, a retry or a run that opens
 * it): then a pass that cannot be written is a notice.
 * @param {{env: object, read: function, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {Array<{act: string, call: string, run: string, isOpen?: boolean}>} takes each with taken's own values, `call` the
 *   call as its refusal names it
 * @returns {Promise<{deny: string}|{context?: string, took?: true}|null>} null where nothing was taken
 */
export async function takeFor(facts, takes) {
  const notices = [];
  let took = false;
  for (const { call, isOpen = false, act, ...use } of takes) {
    const { pass } = ACTS[act];
    // Whether the act goes, and whether it goes without the one grant that is its own.
    const read = (held) => {
      const opens = opening(held, act, use);
      const isMine = tookIt(held, act, use);
      return { goes: isOpen || isMine || opens !== null, isFree: isOpen || isMine || (opens !== null && opens.word !== act) };
    };
    const { isFree } = read(await heldPass(pass, facts));
    let goes = isFree;
    const { wrote, failed } = await editPass(pass, facts, (held) => {
      ({ goes } = read(held));
      return taken(held, act, use);
    });
    took ||= wrote;
    if (failed !== null && isFree) notices.push(`${GUARDS[pass]}: a word of his covers this ${call}, but ${failed}, so the grant it would use up is still held.`);
    else if (failed !== null || !goes) {
      const { target } = use;
      const creation = act === 'create' ? { repo: target, home: ghRepoIsHere(target, await homeRepoOf(facts.env, facts.read)) } : {};
      const deny = failed !== null ? unrecorded(GUARDS[pass], call, failed)
        : `${GUARDS[pass]}: BLOCKED this ${call}: another call used "${lineOf(act, target)}" first, so no grant is left for this one.\n${opensLine(act, creation)}`;
      return { deny: [deny, ...await endRun(facts, use.run)].join('\n') };
    }
  }
  return took || notices.length > 0 ? { ...(notices.length > 0 && { context: notices.join('\n') }), ...(took && { took }) } : null;
}

/**
 * Gives back what a run that failed took, in every pass (givenBack), so an act that did nothing uses no grant.
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {string} run the run's id
 * @returns {Promise<string[]>} a line for each pass that could not be written, naming the grants lost
 */
export async function endRun(facts, run) {
  const lost = [];
  for (const pass of Object.keys(PASSES)) {
    let lines = [];
    const { failed } = await editPass(pass, facts, (held) => {
      lines = tookBy(held, run).map((record) => recordOf(record).line);
      return givenBack(held, run);
    });
    if (failed !== null && lines.length > 0) lost.push(`${GUARDS[pass]}: the grant this call used (${lines.join(', ')}) is lost, since ${failed}.`);
  }
  return lost;
}
