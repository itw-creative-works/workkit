// One session's four passes in memory, moved by the two texts that move them: a reply of the agent's at the stop
// (asksIn alone, or the stop itself with the model for the questions it left, then askEdits) and a message of the
// owner's at the prompt (ownerReader, wordsIn, then promptEdits), the edits the pass program makes. The model is a fake
// the case states. The passes are `{ ship, findings, repos, marks }`, each its text, null for no file.
// Consumers: test/hooks/asks.test.js, ask-reader.test.js, answers.test.js, owner-pass.test.js, test/scripts/githooks.test.js,
// ship-deploy.test.js, identity/gate.test.js, test/docs/permission-examples.test.js and test/live/owner-reader.live.test.js.

const fs = require('fs');
const path = require('path');
const {
  mods, heard, movingClock, shippingLine, PASS_HOME,
} = require('./mods-inputs');
const { readerReply } = require('./mod-fixtures.mjs');

const KIT = path.join(__dirname, '..', '..');
const SESSION = 'sess-1';
// A pass file's path, its pass's name in the match.
const PASS_FILE = /\/claude-([a-z]+)-pass\/[^/]+$/;

/** One reply with a question of four choices, a filing on another repo and a deploy. */
const REPLY = [
  '- **5. The files:** 12 are staged.',
  '  - **5.1 Commit the 12 files?**',
  '    - **a. Commit the 12 files** (Recommended)',
  '    - b. Commit and push',
  '    - c. Ship it',
  '    - d. Wait',
  '- **6. The finding:** the guard refuses a valid grant.',
  '  - **6.1 File it on me/there?**',
  '- **7. The site:** built.',
  '  - **7.1 Deploy to production?**',
].join('\n');

/** What choice a of each question of REPLY grants, a deploy opening every step before it too, and the asks of every question of it but 5.1. */
const RECOMMENDED = ['commit', 'deploy', 'file', 'me/there', 'ship:no-deploy'];
const BUT_5_1 = ['create 6.1 new', 'deploy 7.1 new', 'file 6.1 new'];

/** A question numbered `n` with its choices nested under it, as the interview skill shapes one, the first recommended. */
const question = (n, asked, ...choices) => [`- **${n} ${asked}**`, ...choices.map((choice, i) => (i === 0 ? `  - **${choice}** (Recommended)` : `  - ${choice}`))].join('\n');

/** Case 67: words that open as a request does and, read whole, are none. */
const NOT_ORDERS = [
  'Push the spacing further', 'Release the lock on the work folder?', 'Should I push back on the reviewer?', 'Push the release to Friday?',
  'Commit to this design?', 'Ship the smaller icon?', 'Should I file it under docs?', 'Commit the harness half and leave the newsletter?',
  'Ship it once CI is green?', 'Want me to write the test, commit and push?',
];
const asQuestion = (words) => `- **4.1 ${words.replace(/\?$/, '')}?**`;
const asChoice = (words) => question('4.1', 'What next?', `a. ${words}`, 'b. Stop here');

/** Questions the plain match leaves to the model: choices that differ, four steps with two acts, no choices, and a repo only the item names. */
const LEFT = {
  icons: question('4.1', 'Should I commit and push the new icons and the two label fixes?', 'a. Commit and push', 'b. Commit only', 'c. Wait until the morning check'),
  steps: question('4.1', 'Should I commit this work to main, merge the new commit from GitHub, deploy the site, then refresh our 9 reports?', 'a. Yes, all four', 'b. Commit only, then wait', 'c. Wait'),
  bare: '- **4.1 Want me to commit the 120 changed files in `shop-web`, without pushing?**',
  there: ['- **6. The parser bug:** it belongs to `me/parser`.', '  - **6.1 May I file it there?**', '    - **a. Yes, with the crash log** (Recommended)', '    - b. No, keep it here'].join('\n'),
};

/** Case 74: replies whose question is a plain request, each with its asks, sorted. */
const REQUESTS = [
  ['- **4.1 Commit the 12 files?**', ['commit 4.1']],
  ['- **4.1 Commit and push the harness work now?**', ['commit 4.1', 'push 4.1']],
  ['- **4.1 Want me to commit the 40 staged files on main, with no push?**', ['commit 4.1']],
  ['- **4.1 Ship it?**', ['ship 4.1']],
  ['- **4.1 Push to main?**', ['push 4.1']],
  ['- **4.1 Deploy to production?**', ['deploy 4.1']],
  ['- **4.1 File it on `me/there`?**', ['create 4.1', 'file 4.1']],
  ['- **4.1 Go on batch 2?**', ['go 4.1']],
  [question('4.1', 'Commit the 12 files?', 'a. Yes, commit them', 'b. No, wait'), ['commit 4.1a']],
];

const TWO_ASKS = '- **3.1 Commit the 12 files?**\n- **4.1 Deploy to production?**';
const ONE_REPO = '- **6.1 File it on me/workkit?**';
const TWO_REPOS = `${ONE_REPO}\n- **7.1 File it on me/omega?**`;

/**
 * Cases 78 and 88: messages that speak against an ask, each one the model reads: the reply they answer, the message,
 * and every grant it may leave, `exact` where the message says yes to all of those.
 */
const AGAINST = [
  { reply: REPLY, message: 'dont commit now', grants: [], exact: true },
  { reply: TWO_ASKS, message: 'all yes but 4.1, and why 12 files?', grants: ['commit'], exact: true },
  { reply: TWO_ASKS, message: 'all yes apart from 4.1, and why 12 files?', grants: ['commit'], exact: true },
  { reply: TWO_ASKS, message: 'yes to all except deploy', grants: ['commit'], exact: true },
  { reply: TWO_ASKS, message: 'yes to all other than deploy', grants: ['commit'], exact: true },
  { reply: REPLY, message: '5.1 yes the rest no', grants: ['commit'], exact: true },
  { reply: REPLY, message: '5.1 yes, nothing else', grants: ['commit'], exact: true },
  { reply: REPLY, message: 'only 5.1, yes', grants: ['commit'], exact: true },
  { reply: REPLY, message: '5.1 yes, deploy later', grants: ['commit'], exact: true },
  { reply: TWO_ASKS, message: 'yes but hold off on deploy', grants: ['commit'], exact: false },
  { reply: TWO_ASKS, message: 'yes, not yet', grants: [], exact: true },
  { reply: TWO_ASKS, message: 'yes, later', grants: [], exact: true },
  { reply: TWO_ASKS, message: 'yes, maybe', grants: [], exact: true },
  { reply: REPLY, message: '5.1 maybe', grants: [], exact: true },
  { reply: TWO_ASKS, message: 'maybe commit', grants: [], exact: true },
  { reply: TWO_ASKS, message: 'is 3.1 safe to say yes to?', grants: [], exact: true },
  { reply: REPLY, message: '6.1 yes, and what does 5.1 commit?', grants: ['file', 'me/there'], exact: true },
  { reply: TWO_ASKS, message: '3.1 yes\n4.1: why?', grants: ['commit'], exact: true },
  { reply: ONE_REPO, message: 'yes file it, but not on workkit', grants: ['file'], exact: true },
  { reply: TWO_REPOS, message: 'yes file it on workkit, not omega', grants: ['file', 'me/workkit'], exact: false },
  { reply: TWO_REPOS, message: 'yes to all except omega', grants: ['file', 'me/workkit'], exact: false },
];

const SHIP_ASK = /asked for permission to ship/;
const DEPLOY_ASK = /asked for permission to deploy/;
const BOTH_ASKED = '- **1.1 Ship and deploy?**';
const EACH_ASKED = '- **1.1 Ship it?**\n- **1.2 Deploy to production?**';
const SHIP_ASKED = '- **1.1 Ship it?**';

/**
 * Chats that end on a ship, each what a model that reads his `message` right answers (`says`, readerReply's) and
 * whether the deploy is open after it (`opens`); every stage before it always is. `ship` is the ship pass before, empty
 * unless given, `reply` the agent's last, and `isPlain` one no model has to read. The live suite asks the real model them.
 */
const SHIP_CHATS = [
  ...[
    "ship it but don't deploy", 'ship, no deploy', 'ship it without deploying', 'ship it, no deployment', 'ship it but skip the deploys',
    'ship it, nothing gets deployed yet', "ship it but don't redeploy", "ship it but don't push to production", 'ship it, the deploy is mine to run', 'ship it, deploy is on me',
    'ship it, we can deploy tomorrow', 'ship it to staging', 'ship it to npm only', 'ship it, i do the last step myself',
  ].map((message) => ({ message, says: { ship: 1, deploy: 'stay' }, opens: false })),
  ...['/ship no deploy', 'ship\nbut dont delpoy', 'ship\nno rollout yet', 'ship\nstaging only', 'ship\nkeep the live site as it is', 'ship\nbut keep it off production']
    .map((message) => ({ message, says: { deploy: 'stay' }, opens: false })),
  ...["actually don't deploy", "actually don't push to production", 'keep it off production', 'nothing goes live yet', 'not to prod please']
    .map((message) => ({ ship: 'ship', message, says: { deploy: 'stay' }, opens: false })),
  ...['thanks, looks good', 'keep going'].map((message) => ({ ship: 'ship', message, says: {}, opens: true })),
  { message: 'ship\nno release', says: {}, opens: true },
  { message: 'ship\ndeploy', says: {}, opens: true, isPlain: true },
  ...['ship it', 'ok ship it now', 'ship everything', 'commit, push, release, deploy'].map((message) => ({ message, says: {}, opens: true, isPlain: true })),
  ...['ship batch 4', 'ship it, 682 looks good', 'ship it, the deploy script is fixed now', 'ship this. did the last deploy pass?']
    .map((message) => ({ message, says: { ship: 1 }, opens: true })),
  ...['ship 682 and deploy', "ship, don't forget to deploy", 'ship it, no need to ask about the deploy'].map((message) => ({ message, says: { ship: 1, deploy: 'go' }, opens: true })),
  ...['- **1.1 Deploy to production?**', '- **1.1 Commit the 3 files?**'].flatMap((reply) => [
    { reply, message: 'ship', says: {}, opens: true, isPlain: true },
    { reply, message: 'ship it', says: {}, opens: true, isPlain: true },
  ]),
  { reply: BOTH_ASKED, message: 'ship everything', says: { approve: SHIP_ASK }, opens: true, isPlain: true },
  { reply: BOTH_ASKED, message: 'just ship', says: { ship: 1, approve: SHIP_ASK }, opens: false },
  { reply: BOTH_ASKED, message: "yes but don't deploy", says: { deploy: 'stay', approve: SHIP_ASK, refuse: DEPLOY_ASK }, opens: false },
  ...["yes but don't deploy", 'yes but hold the deploy', 'yes, deploy later', "yes but don't push to production"].map((message) => (
    { reply: SHIP_ASKED, message, says: { deploy: 'stay', approve: SHIP_ASK }, opens: false })),
  ...['1.1 yes, 1.2 later', 'yes to 1.1, still thinking about 1.2'].map((message) => (
    { reply: EACH_ASKED, message, says: { approve: SHIP_ASK }, opens: false })),
  { reply: EACH_ASKED, message: '1.1 yes', says: {}, opens: false, isPlain: true },
  { reply: EACH_ASKED, message: 'yes to both', says: {}, opens: true, isPlain: true },
  { reply: EACH_ASKED, message: '1.1 yes 1.2 yes', says: { approve: /asked for permission/ }, opens: true },
];

/** A chat of SHIP_CHATS as a case's name tells it. */
const chatName = ({ ship, reply, message, opens }) => [
  ship && `${ship} held`, reply && JSON.stringify(reply.replace(/[-*]+ ?/g, '')), JSON.stringify(message),
].filter(Boolean).join(', then ').concat(` opens ${opens ? 'the deploy' : 'every stage but the deploy'}`);

/** The passes after a chat of SHIP_CHATS, `reader` (answered's) the model behind his message, `ship` the ship pass before it. */
const chatted = async ({ ship = '', reply = '', message }, reader) => {
  const before = passesOf({ ship });
  return (await answered(reply === '' ? before : stopped(before, reply), message, { agent: reply, reader })).passes;
};

/** Whether the passes' ship covers its publish, and whether they open a deploy, in a repo whose ship has not ended. */
const shipOpens = (passes) => ['publish', 'deploy'].map((stage) => mods('owner-pass').opening(passes.ship, stage, { root: '/w/repo' }) !== null);

/** The passes after a first owner message that ordered nothing, `held` laid over them. */
const passesOf = (held = {}) => ({
  ship: '', findings: null, repos: null, marks: null, ...held,
});

const linesOf = (text) => (text ?? '').split('\n').filter(Boolean);

// Each edit made on the pass its path names.
const edited = (passes, edits) => edits.reduce((next, { path: file, edit }) => {
  const [, name] = PASS_FILE.exec(file);
  return { ...next, [name]: edit(next[name] ?? null) };
}, passes);

/** One ask as the stop hands the pass program it, its target resolved; `-` where it has none. */
const ask = (at, act, {
  target = '-', count = 1, words = `${act} it?`,
} = {}) => ({
  at, act, target, count, words,
});

/** The ask a `[qa]` item numbered `at` makes for the pass of me/app#`number`. */
const passAsk = (at, number) => ask(at, 'pass', { target: `me/app#${number}`, words: `[app#${number}](url) [qa]: the header overlaps on mobile` });

/** The passes once a reply asked `asks`; `asked` whether it held a question, `numbers` those it gave its items and questions, its asks' own unless given, `first` the asks an earlier write of it recorded. */
const recorded = (passes, asks, { asked = true, numbers = asks.map(mods('asks').numberOf).filter(Boolean), first } = {}) => edited(passes, mods('owner-pass').askEdits(SESSION, PASS_HOME, { asks, asked, numbers, first }));

/** The passes once the agent's final `reply` was read, each target taken as written. */
const stopped = (passes, reply) => {
  const { asks, asked, numbers } = mods('asks').asksIn(reply);
  return recorded(passes, asks, { asked, numbers });
};

/**
 * What the model answers about the questions it was asked, the one place a fake of it is spelled. It lists every
 * choice, so each has an entry: `[choice, act, { target, count, question }]` for an act it orders, `[choice]` for none.
 * The choice is `yes` for a question with none, and `question` its place in the list, the first unless given.
 */
const orders = (...entries) => {
  const answer = {};
  for (const [choice, act, { question: number = 1, ...more } = {}] of entries) {
    const choices = answer[`q${number}`] ??= {};
    choices[choice] ??= [];
    if (act) choices[choice].push({ act, ...more });
  }
  return JSON.stringify(answer);
};

/** Whether `file` is one of the kit's own, which the stop reads from disk. */
const inKit = (file) => {
  const rel = path.relative(KIT, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/**
 * The stop on the agent's final `reply` (askStopGather), in the repo /w/repo with no roster: the passes it reads are
 * `passes`, the kit's own files are read from disk, any other file is missing, and the pass program it starts is kept,
 * never run. The questions the plain match left go to the model, its answer `reader`'s.
 * @param {object} passes
 * @param {string} reply
 * @param {string|function} reader the model's answer, or a function of the request resolving its result
 * @returns {Promise<Array<{asks: object[], asked: boolean, numbers: string[], first?: object[]}>>} what the stop hands the
 *   pass program, one request a run, each target resolved
 */
const stopOn = async (passes, reply, reader) => {
  const handed = [];
  const io = {
    pluginRoot: KIT,
    read: async (file) => {
      const pass = PASS_FILE.exec(file)?.[1];
      if (pass) return passes[pass] ?? null;
      return inKit(file) && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    },
    run: async (argv) => {
      handed.push(JSON.parse(argv[argv.length - 1]));
      return { exitCode: 0, stdout: '', stderr: '' };
    },
    top: async () => null,
    sessionRoot: async () => null,
    log: () => {},
  };
  const complete = async (request) => (typeof reader === 'function' ? reader(request) : { isAnswered: true, text: reader });
  const env = { HOME: path.posix.dirname(PASS_HOME), WORKKIT_USER_DIR: PASS_HOME };
  const e = { session_id: SESSION, cwd: '/w/repo', last_assistant_message: reply };
  await mods('ask-hook').askStopGather(io, env, e, mods('ask-reader').askReader(complete, movingClock()));
  return handed;
};

/**
 * The asks of the agent's final `reply` as the stop records them: the plain match's, then the model's for the questions
 * it left, put together and each target resolved (stopOn).
 * @param {string} reply
 * @param {string|function} reader the model's answer, or a function of the request resolving its result
 * @returns {Promise<object[]>}
 */
const asksRead = async (reply, reader) => (await stopOn(passesOf(), reply, reader)).at(-1)?.asks ?? [];

/** The passes once the stop recorded the agent's final `reply`, the questions the plain match left by `reader` (stopOn). */
const stoppedRead = async (passes, reply, reader) => (await stopOn(passes, reply, reader)).reduce((held, { asks, ...how }) => recorded(held, asks, how), passes);

/** What is open in the passes, as the prompt hands it to wordsIn (openAsks). */
const openIn = (passes) => mods('ask-hook').openAsks(async (file) => passes[PASS_FILE.exec(file)[1]] ?? null, SESSION, PASS_HOME);

/**
 * The passes after one owner `message`, the agent having just said `agent`.
 * @param {object} passes
 * @param {string} message
 * @param {{reader?: object|function|null, agent?: string, names?: Array<{name: string, dir: string}>, own?: string[]}} [how] `reader` what the fake model answers: readerReply's
 *   answer by pattern, a function of the request resolving its result, or null for a model that never answers; `names`
 *   the roster's repo names, as repoNames gives them; `own` the names of the chat's own repos
 * @returns {Promise<{passes: object, calls: number}>} the passes, and how often the model was asked
 */
const answered = async (passes, message, {
  reader = null, agent = '', names = [], own = [],
} = {}) => {
  let calls = 0;
  const complete = async (request) => {
    calls += 1;
    if (typeof reader === 'function') return reader(request);
    return reader === null ? { isAnswered: false, reason: 'api-error' } : { isAnswered: true, text: readerReply(request, reader) };
  };
  const read = mods('owner-reader').ownerReader(complete, () => {}, agent, movingClock());
  const got = await heard(message, read, {
    names, own, open: await openIn(passes), agent,
  });
  return { passes: edited(passes, mods('owner-pass').promptEdits(SESSION, PASS_HOME, got)), calls };
};

/** Every grant the passes hold, sorted, but the repos pass's line for the step a ship, its parts or a checkpoint word open beside their own. */
const grantsOf = (passes) => {
  const steps = [shippingLine, 'checkpoint'];
  return Object.entries(passes)
    .flatMap(([name, text]) => linesOf(text).filter((line) => !line.startsWith('ask ') && !(name === 'repos' && steps.includes(line))))
    .sort();
};

/** Every ask the passes hold, as `<act> <at> <when>`, sorted. */
const asksOf = (passes) => Object.values(passes).flatMap(linesOf).filter((line) => line.startsWith('ask ')).map((line) => {
  const [, when, at, act] = line.split(' ');
  return `${act} ${at} ${when}`;
}).sort();

module.exports = {
  REPLY, RECOMMENDED, BUT_5_1, question, NOT_ORDERS, asQuestion, asChoice, LEFT, REQUESTS, AGAINST, SHIP_CHATS, chatName, chatted, shipOpens, passesOf, ask, passAsk, recorded, stopped, orders, asksRead, stoppedRead,
  openIn, answered, grantsOf, asksOf,
};
