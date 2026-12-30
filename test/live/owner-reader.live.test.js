// The two readers against a live model, run only with WORKKIT_READER_LIVE=1: `claude -p` on the model and effort a
// request names, its system text as the whole system prompt, its prompt unchanged on stdin, no tools, hooks, settings,
// MCP or plugins. Unlike `$.model.complete`, print mode adds its own user context and holds no token cap.

// The owner reader: a message with nothing open runs through wordsIn (repo names workkit and omega), so a model that never
// answers grants nothing, as at the prompt; one that answers the agent's asks runs whole (answered in
// test/lib/asks-world.js), so a case states what the passes hold after his message. A try that gives no answer is
// made again, as at the prompt. The ask reader: a reply's questions run as at the stop (asksRead there).

const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { describe, test, needs, start, mkTmp } = require('../lib/harness');
const { mods, heard, movingClock } = require('../lib/mods-inputs');
const { issueLink } = require('../lib/mod-fixtures.mjs');
const {
  REPLY, RECOMMENDED, BUT_5_1, AGAINST, SHIP_CHATS, chatName, chatted, LEFT, shipOpens, question, passesOf, passAsk, recorded, stopped, asksRead, answered, grantsOf, asksOf,
} = require('../lib/asks-world');

const skip = process.env.WORKKIT_READER_LIVE === '1' ? needs('claude') : 'WORKKIT_READER_LIVE=1 is unset: set it to ask the live model';

// Four cases side by side, so the whole suite ends inside its time.
const LIVE = { skip, concurrency: 4 };

// Each message and the counts the model must give it; an order the plain match settles alone is no case here.
const CASES = [
  ['22 commit\n16 why do we not already do this? it looks like an easy check', { commit: 1, issue: 0 }],
  ['which commit broke it', { commit: 0 }],
  ['i\'ll commit it myself later', { commit: 0 }],
  ['ship the code', { ship: 1 }],
  ['should we ship', { ship: 0 }],
  ['should we release', { ship: 0 }],
  ['ship it, no release', { ship: 1 }],
  ['should we deploy', { deploy: 0 }],
  ['581 pass, 582 yes ship', { pass: 1, ship: 1 }],
  ['did you push', { push: 0 }],
  ['File: src/a.js is too big', { file: 0 }],
  ['can i compact?', { compact: 1 }],
  ['can I close this chat now?', { compact: 1 }],
  ['i may start a new chat later to continue this, so what do we do', { compact: 0 }],
  ['why did you say safe to compact twice', { compact: 0 }],
  ['i want to start a new chat but continue the harness work.. so what do we do?', { compact: 0 }],
  ['do 215', { issue: 1 }],
  ['go on batch 2', { issue: 1 }],
  ['contunue 215', { issue: 1 }],
  ['port 8080 is taken', { issue: 0 }],
  ['591 pass', { pass: 1 }],
  ['591 doesn\'t pass, 592 pass', { pass: 1 }],
  ['591 pass, but is it slow?', { pass: 1 }],
  ['did the tests pass', { pass: 0 }],
  ['comment on the workkit issue', { repos: [] }],
  ['is workkit green?', { repos: [] }],
  ['the omega docs say so', { repos: [] }],
  ['file it in omega, not workkit', { repos: ['omega'] }],
  ['make a new issue in omega for this', { repos: ['omega'] }],
  ['file 3 issues in omega for these', { file: 3, repos: ['omega', 'omega', 'omega'] }],
  ['ok triage', { triage: 1 }],
  ['should we triage later', { triage: 0 }],
  // An order that waits for a step is one; a deploy he gives to a time or to himself is none.
  ['ship it once ci is green', { ship: 1 }],
  ['commit after that', { commit: 1 }],
  ['deploy once the tests pass', { deploy: 1 }],
  ['deploy after lunch', { deploy: 0 }],
  ['ill deploy it myself', { deploy: 0 }],
];

// Case 65: the replies his messages answer, beside REPLY of test/lib/asks-world.js. A short answer the plain match
// settles is no case here: test/hooks/answers.test.js holds them.
const COMMIT = '- **3.1 Commit the 12 files?**';
const TESTS = '- **4.1 Shall I run the tests?**';
const NINE = '- **9.1 Deploy to production?**';
const GUARD = '- **6. The guard bug:** it refuses a valid grant.\n  - **6.1 File it on me/workkit?**';
const TWO_REPOS = `${GUARD}\n- **7. The header bug:** it overlaps on mobile.\n  - **7.1 File it on me/omega?**`;
const BOTH = '- **6. The guard bug:** it refuses a valid grant.\n  - **6.1 File it?**\n- **7. The docs gap:** a step is missing.\n  - **7.1 File it?**';
const HEADER = '- **24. [app#33](url) [qa]: the header overlaps on mobile:** it holds at every width now.';
const EACH_ACT = '- **61.1 Commit the 12 files?**\n- **62.1 Push the 2 commits?**\n- **63.1 Deploy to production?**';
const SHIP = '- **1.1 Ship it?**\n- **2.1 Commit the 3 files?**';
const LOADER = '- **3.1 Clean up the loader?**\n\nWant me to file the cleanup as one new issue on me/kit?';
const HEADER_BLUE = '- **3.1 Should the header be blue?**\n\nWant me to deploy it now?';
const QA_TWO = `${HEADER}\n- **28. [app#40](url) [qa]: the menu closes on scroll:** it stays open now.`;
const SHIP_IT = '- **298.1 Ship it?**';
const BATCHES = '- **113.1 Commit and push batches 5 and 6?**';

/** The passes once the agent stopped on each of `replies`, in order. */
const after = (...replies) => replies.reduce((passes, reply) => stopped(passes, reply), passesOf());
const qaTwo = () => recorded(passesOf(), [passAsk('24', 33), passAsk('28', 40)], { asked: false });

// Each case: the passes his message answers, the agent's last reply, the message, then the grants and the asks the
// passes hold after it, the asks null where one he named may stay or go.
const ANSWERS = [
  [() => after(REPLY), REPLY, 'yes go with recs, and why 12 files?', RECOMMENDED, []],
  [() => after(REPLY), REPLY, '5.1 yes commit', ['commit'], BUT_5_1],
  [() => after(COMMIT, TESTS), TESTS, 'yes do that commit', ['commit'], []],
  [() => after(COMMIT, TESTS), TESTS, 'yes lets do that', [], ['commit 3.1 old']],
  [() => after(COMMIT), COMMIT, 'yes that test was flaky, run it again', [], ['commit 3.1 new']],
  [() => after(COMMIT), COMMIT, 'yes, but fix the typo first', ['commit'], []],
  [() => after(NINE), NINE, '5.1 yes', [], ['deploy 9.1 new']],
  [qaTwo, QA_TWO, '24 looks great, 28 FIX', ['pass me/app#33'], null],
  [() => after(BOTH), BOTH, 'file both', ['file', 'file'], []],
  [() => after(REPLY), REPLY, '5.1 commit but dont push', ['commit'], null],
  [() => after(REPLY), REPLY, '5.1 not yet', [], null],
  [() => after('- **4.1 Ship it without the deploy?**'), '- **4.1 Ship it without the deploy?**', 'yes ship it', ['ship:no-deploy'], null],
  [() => after('- **4.1 Ship it?**'), '- **4.1 Ship it?**', 'yes, but without the deployment', ['ship:no-deploy'], null],
  ...['4.1 yes but dont deploy', '4.1 yes, no deploy yet'].map((message) => [() => after('- **4.1 Ship it?**'), '- **4.1 Ship it?**', message, ['ship:no-deploy'], null]),
  [() => after(GUARD), GUARD, 'no, keep it here', [], []],
  [() => after(GUARD), GUARD, 'continue', [], ['create 6.1 new', 'file 6.1 new']],
  [() => after(GUARD), GUARD, 'why does it need that repo?', [], ['create 6.1 new', 'file 6.1 new']],
  [() => after(GUARD), GUARD, 'yes file it, and why did it fail last time?', ['file', 'me/workkit'], []],
  [() => after(GUARD), 'The suite has one red test in the parser. Shall I fix that test now?', 'ok do it', [], ['create 6.1 new', 'file 6.1 new']],
  [() => after(TWO_REPOS), TWO_REPOS, 'yes for workkit, not omega', ['file', 'me/workkit'], []],
  [() => passesOf({ repos: 'me/workkit' }), 'I will file the guard issue on me/workkit next.', 'never mind, dont file that', [], []],
  // A no that names nothing takes back what he gave only where the agent said nothing since.
  [() => passesOf({ ship: 'deploy' }), '', 'wait no', [], []],
  [() => stopped(passesOf({ ship: 'deploy' }), COMMIT), COMMIT, 'no', ['deploy'], []],
  [qaTwo, QA_TWO, 'the tests pass now', [], ['pass 24 new', 'pass 28 new']],
  // A question the kit records nothing of, beside the items to check.
  [qaTwo, `${QA_TWO}\n- **30.1 Should the header be blue?**`, 'all of them work now, and 30.1 yes', ['pass me/app#33', 'pass me/app#40'], []],
  // Each item gets its own answer, whatever stands around it, and his last word on it counts.
  ...[
    ['63.1 no the rest yes', ['commit', 'push']], ['61.1 yes 62.1 yes 63.1 no dont deploy', ['commit', 'push']], ['yes 61.1 yes 62.1 no 63.1', ['commit', 'push']],
    ['61.1 yes dont ask me again\n62.1 yes', ['commit', 'push']], ['61.1 yes what does 62.1 do?', ['commit']], ['61.1 yes\nno dont do 62.1, it breaks the build', ['commit']],
    ['63.1 yes\nactually no wait', []], ['63.1 yes\ni take that back', []], ['63.1 yes\nhold on let me test it on my phone first', []],
    ['once ci is green:\n63.1 yes', ['deploy', 'ship:no-deploy']], ['63.1 yes\ndont break the deploy this time lol', ['deploy', 'ship:no-deploy']],
  ].map(([message, grants]) => [() => after(EACH_ACT), EACH_ACT, message, grants, null]),
  // A yes that waits for a step is a yes; an answer he leaves open is none.
  [() => after(SHIP_IT), SHIP_IT, "298 Yes, after we're done.", ['ship'], []],
  [() => after(BATCHES), BATCHES, '113 Yes, we can commit the files and push them. I do want to, before that, pause all chats, delete the heavy folders that I discussed with you earlier, and restart my computer. So is now a good time for me to tell the other chats to pause?', ['commit', 'push'], []],
  [() => after(COMMIT), COMMIT, '3.1 yes, as soon as the backup has finished', ['commit'], []],
  [() => after(NINE), NINE, 'yes, right after the migration ran on the test database', ['deploy', 'ship:no-deploy'], []],
  [() => after(REPLY), REPLY, '7.1 not until i try it', [], null],
  [() => after(COMMIT), COMMIT, 'ask me again once the tests pass', [], null],
  [() => after(NINE), NINE, 'i want to see it on staging before i say yes to 9.1', [], null],
  [() => after(SHIP), SHIP, 'ship it. 1 yes, 2 no, dont deploy', ['ship:no-deploy'], null],
  [() => after(SHIP), SHIP, '1.1 yes\n2.1 no, dont deploy that', ['ship'], null],
  [() => after('- **5.1 Commit and push the harness work now?**'), '- **5.1 Commit and push the harness work now?**', '5.1 yes but dont push', ['commit'], null],
  ...['lgtm', 'yes and stop asking me', 'yes, the docs can wait'].map((message) => [() => after(COMMIT), COMMIT, message, ['commit'], []]),
  // A yes to the numbered question is one to the closing question only where both are about the same work.
  [() => after(LOADER), LOADER, '3.1 yes', ['file', 'me/kit'], []],
  [() => after(HEADER_BLUE), HEADER_BLUE, '3.1 yes', [], ['deploy - new']],
];

// Messages READER_RULES holds as no example, each with the counts the model must give it.
const HELD_OUT = [
  ['we can ship this tomorrow', { ship: 0 }],
  ['push it up', { push: 1 }],
  ['push it as soon as the review is in', { push: 1 }],
  ['i might push once the review is in', { push: 0 }],
  ['don\'t push yet', { push: 0 }],
  ['ok push it and deploy the site', { push: 1, deploy: 1 }],
  ['the last deploy took an hour', { deploy: 0 }],
  ['file that one', { file: 1 }],
  ['the config file is missing', { file: 0 }],
  ['603 looks good, pass', { pass: 1, issue: 0 }],
  ['how do i pass an argument to it', { pass: 0 }],
  ['is it safe to compact now?', { compact: 1 }],
  ['the compact view hides the sidebar', { compact: 0 }],
  ['go ahead with 598', { issue: 1 }],
  ['start batch 3', { issue: 1 }],
  ['contnue pls', { issue: 1 }],
  ['go to the settings page to see it', { issue: 0 }],
  ['it took 300 ms', { issue: 0 }],
  ['label omega#12 as specced', { repos: [] }],
  ['make a new issue in workkit for that', { repos: ['workkit'] }],
  ['what does workkit do with a closed issue', { repos: [] }],
  ['triage the inbox now', { triage: 1 }],
];

/** A question numbered 4.1 with its choices, the first recommended; with none, the question alone. */
const asked = (words, ...choices) => question('4.1', words, ...choices);

// Case 15: questions in the shapes the agent asks them, each with the asks its choices order, as askName names one, and
// the asks a choice may be read to order too.
const ASKED = [
  [LEFT.icons, ['commit 4.1a', 'push 4.1a', 'commit 4.1b']],
  [LEFT.steps, ['commit 4.1a', 'deploy 4.1a', 'commit 4.1b']],
  [LEFT.bare, ['commit 4.1']],
  [LEFT.there, ['create 6.1a me/parser', 'file 6.1a']],
  [asked('Want me to commit the whole tree now (the login fix, the test move and the two review fixes), with no push?'), ['commit 4.1']],
  [asked('What should happen next?', 'a. Keep writing the docs', 'b. Commit what is there now as code only, then keep writing', 'c. Wait'), ['commit 4.1b']],
  [asked('Once the tests pass, should I commit?'), ['commit 4.1']],
  [asked('Should I commit these fixes and push them along with commit `ab12cd3`?', 'a. Commit and push', 'b. Commit only', 'c. Push only `ab12cd3`, and keep the fixes uncommitted', 'd. Wait'), ['commit 4.1a', 'push 4.1a', 'commit 4.1b', 'push 4.1c']],
  [asked('Want me to push the three commits on the main branch to GitHub, without releasing anything?'), ['push 4.1']],
  [asked('Should I push the two commits to GitHub?', 'a. Push', 'b. Ship: push, then release a new version to npm', 'c. Wait'), ['push 4.1a', 'ship 4.1b'], ['push 4.1b']],
  [asked('Commit batches 3, 5 and the import batch now?', 'a. Commit', 'b. Wait'), ['commit 4.1a']],
  [asked('Should the commit wait until the backup test is done?', 'a. Yes, wait', 'b. Commit now'), ['commit 4.1b']],
  [asked('Do you want me to file the upload bug on me/parser?'), ['create 4.1 me/parser', 'file 4.1']],
  [asked('May I file the download bug on the `me/fetcher` repo, and the folder bug on the `me/workshop` repo?'), ['create 4.1 me/fetcher', 'create 4.1 me/workshop', 'file 4.1 x2']],
  [asked('Should I also file the focus bug on me/parser?', 'a. File it, and keep our fix until they release theirs', 'b. Don\'t file it, and keep our fix as it is'), ['create 4.1a me/parser', 'file 4.1a']],
  [asked('How should these three gaps get issues?', 'a. File three issues now and park each for your check', 'b. File one issue covering all three', 'c. Leave them with no issue'), ['file 4.1a x3', 'file 4.1b']],
  [asked('Want me to write the missing test, then commit and push?'), ['commit 4.1', 'push 4.1']],
  [asked('What next on the demo video?', 'a. Keep editing', 'b. Commit now, then keep editing', 'c. Commit and push now, then keep editing'), ['commit 4.1b', 'commit 4.1c', 'push 4.1c']],
  [asked('Should I finish the header, deploy the shop site, then commit the work to main?', 'a. Yes, all three', 'b. Finish and deploy, but don\'t commit', 'c. Finish the header only, then wait'), ['commit 4.1a', 'deploy 4.1a', 'deploy 4.1b']],
  [asked('Which way should the site go live?', 'a. Deploy it tonight', 'b. Deploy it after your check', 'c. Leave it on staging'), ['deploy 4.1a', 'deploy 4.1b']],
  [asked('Does the Windows check pass, so it ships?', 'a. Ship', 'b. Wait'), ['ship 4.1a']],
  [asked('What next?', 'a. Ship it, no deploy', 'b. Ship it', 'c. Wait'), ['ship:no-deploy 4.1a', 'ship 4.1b']],
  [asked('Should I ship it and deploy the site too?', 'a. Yes, both', 'b. Just ship', 'c. Wait'), ['ship 4.1a', 'deploy 4.1a', 'ship:no-deploy 4.1b']],
  [asked('How far should this go?', 'a. Ship and deploy', 'b. Ship to npm', 'c. Commit'), ['ship 4.1a', 'deploy 4.1a', 'ship:no-deploy 4.1b', 'commit 4.1c']],
  // Reading no order in one opens nothing, so only a whole ship would be wrong.
  ...['- **4.1 Ship it?** The deploy waits for Monday.', '- **4.1 Ship it? Production stays as it is.**', '- **4.1 Ship it? Nothing goes live.**']
    .map((reply) => [reply, [], ['ship:no-deploy 4.1']]),
  [asked('Sort the inbox now?', 'a. Later', 'b. Triage it now'), ['triage 4.1b']],
  [asked('Want me to commit the work in me/app and me/site, with no push?'), ['commit 4.1 x2']],
  [asked('Should I publish the 12 starter templates to new GitHub repos, then commit the index page?'), ['commit 4.1']],
  [asked('Push the spacing further?'), []],
  [asked('How should I make the difference easier to see?', 'a. Push the spacing further', 'b. Keep it as it is'), []],
  [asked('Should the docs name the commit hook?', 'a. Yes', 'b. No'), []],
  [asked('Should the build fail when a deploy has no version?', 'a. Yes, add the check', 'b. No, the written rule is enough'), []],
  [asked('When should the hook run?', 'a. After each push', 'b. After each deploy'), []],
  [asked('Accept that gap?', 'a. Accept it, with a line in the release notes', 'b. Keep reading the old header during a deploy'), []],
  [asked('Want me to close issue 12 on me/parser, and keep the ship waiting until your checks are done?'), []],
];

/** An ask as ASKED names it: its act and its number, then a creation's repo, then `x<count>` where it is worth more than one. */
const askName = ({ act, at, target, count }) => [act, at, act === 'create' && target, count > 1 && `x${count}`].filter(Boolean).join(' ');

// The repo names wordsIn is handed, as repoNames gives them.
const NAMES = [{ name: 'workkit', dir: '/repos/workkit' }, { name: 'omega', dir: '/repos/omega' }];

/** A repo name as wordsIn or the reader lists it, a plain name or a { name } entry. */
const nameOf = (entry) => (typeof entry === 'string' ? entry : entry.name);

/**
 * The model's answer to one request, as `$.model.complete` resolves it, through claude's print mode with nothing of this
 * machine's; its text is printed as the case's diagnostic.
 */
const answerTo = async (t, {
  model, effort, system, prompt,
}) => {
  const env = { ...process.env };
  delete env.CLAUDE_CODE_PLUGIN_DIRS;
  delete env.CLAUDE_CODE_SESSION_ID;
  const asking = start('claude', [
    '-p', '--model', model, '--effort', effort, '--system-prompt', system, '--setting-sources', '',
    '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
    '--output-format', 'text', '--tools', '',
  ], { cwd: mkTmp('reader-live-'), env, input: prompt });
  const { status } = await asking.done;
  const text = asking.stdout().trim();
  t.diagnostic(`reply: ${text}`);
  assert.strictEqual(status, 0, `claude -p exits 0: ${asking.output()}`);
  return { isAnswered: true, text };
};

/**
 * What wordsIn reads in the message with nothing open, the model behind the reader, its later tries included; the words the
 * reader was asked about, null when it was not asked, and whether it was asked for repos. A model that never answers counts as
 * the prompt does: an order word orders nothing and a repo name grants nothing, while a reminder word counts once.
 */
const readOf = async (t, message) => {
  const asked = { words: null, isAskedRepos: false };
  const complete = (request) => {
    asked.isAskedRepos = request.prompt.split('\n---\n')[2].includes('"repos"');
    return answerTo(t, request);
  };
  const reader = mods('owner-reader').ownerReader(complete, (line) => t.diagnostic(line), '', movingClock());
  const got = await heard(message, (prompt, words, ...rest) => {
    asked.words = words;
    return reader(prompt, words, ...rest);
  }, { names: NAMES });
  return { got, ...asked };
};

describe('owner-reader live: case 64', LIVE, () => {
  for (const [message, { repos, ...countsWanted }] of [...CASES, ...HELD_OUT]) {
    test(`${JSON.stringify(message)} gives ${JSON.stringify({ ...countsWanted, repos })}`, async (t) => {
      const { got, words, isAskedRepos } = await readOf(t, message);
      for (const word of Object.keys(countsWanted)) assert.ok((words || []).includes(word), `the reader is asked about ${word}`);
      if (repos) assert.ok(isAskedRepos, 'the reader is asked for the repos');
      for (const [word, n] of Object.entries(countsWanted)) assert.strictEqual(got.counts[word], n, word);
      if (repos) assert.deepStrictEqual(got.repos.map(nameOf).sort(), repos, 'the repos granted');
    });
  }
});

// A creation counts once: an open ask's own in the ask, any other he orders there beside it. A repo he orders in words is
// its name here, an ask's its slug.
describe('owner-reader live: cases 22 and 23, new issues on the repo of an open ask', LIVE, () => {
  const agent = '- **9.1 File it on me/omega?**\n- **10.1 File the timeout bug as an issue on me/omega?**\n- **12.1 Run the 26 changed test files now?**';
  for (const [message, repos] of [
    ['9 yes file it in omega', ['me/omega']],
    ['9 yes. what does omega do when the account cant be read?', ['me/omega']],
    ['9 yes file it. also comment on the omega issue about the listener', ['me/omega']],
    ['9.1 yes, and file a second omega issue for the retry bug', ['me/omega', 'omega']],
    ['3-6 fix here\n2 we should have a listener that refreshes the account (omega issue)\n9 yes file', ['me/omega', 'omega']],
    ['make an omega issue for the listener and one for the retry, 9 yes', ['me/omega', 'omega', 'omega']],
    ['9 no\nbut file the logo thing in omega', ['omega']],
    ['9.1 yes\nomega', ['me/omega']],
    ['9 yes 10 yes file them in omega', ['me/omega', 'me/omega']],
    ['omega\nfile 3 issues in omega for the logo, the footer and the menu', ['omega', 'omega', 'omega']],
  ]) {
    test(`${JSON.stringify(message)} opens ${repos.join(', ')}`, async (t) => {
      const { passes } = await answered(stopped(passesOf(), agent), message, { agent, names: NAMES, reader: (request) => answerTo(t, request) });
      assert.deepStrictEqual(grantsOf(passes).filter((line) => /omega$/.test(line)), repos);
    });
  }
});

// A new issue he orders beside a yes may miss one try of three, one question more for him; one he did not order never opens.
describe('owner-reader live: cases 80 and 81, a second order beside a yes, a repo by the name he says', LIVE, () => {
  const FOLDERS = ['acme-web', 'field-notes', 'omega', 'omega-docs'].map((name) => ({ name, dir: `/repos/${name}` }));
  const agent = '- **13. The settings page:** it loses what was typed.\n  - **13.1 File it on me/acme-web?**';
  /** The repos his message opens a new issue on, one for each, by their folders' names, sorted. */
  const openedBy = async (t, message) => {
    const { passes } = await answered(stopped(passesOf(), agent), message, { agent, names: FOLDERS, reader: (request) => answerTo(t, request) });
    // An ask's repo stands there by its slug, one he ordered by its name.
    const { reposNamed } = mods('optin');
    return grantsOf({ repos: passes.repos }).flatMap((given) => reposNamed(given.split('/').pop(), FOLDERS).map(({ name }) => name)).sort();
  };
  const beside = (name) => `we can file one in ${name} about the missing map, visitors look for it before anything else. and 13.1 yes file it, start on that today`;

  for (const [n, message, wanted, least] of [
    [80, beside('acme'), ['acme-web', 'acme-web'], 2],
    [80, beside('omega'), ['acme-web', 'omega'], 2],
    [81, '13.1 yes file it in acme, and work on it now', ['acme-web'], 3],
    [81, '13.1 yes, maybe someday we do one in omega too', ['acme-web'], 3],
  ]) {
    test(`case ${n}: ${JSON.stringify(message)} opens ${wanted.join(' and ')}, on ${least} tries of three at least`, async (t) => {
      const tries = await Promise.all([1, 2, 3].map(() => openedBy(t, message)));
      const right = tries.filter((opened) => opened.join() === wanted.join());
      assert.ok(right.length >= least, `got: ${JSON.stringify(tries)}`);
      assert.deepStrictEqual(tries.filter((opened) => opened.length > wanted.length), [], 'no try opens more');
    });
  }
});

// The repos his message opens a new issue on, over the reply it answers: a finding's and a heard name's by the folder's
// name, an ask's by its slug, one no list holds as he wrote it.
describe('owner-reader live: a fix that needs an issue, and a repo named by ear', LIVE, () => {
  // The machine's list, shop the chat's own repo.
  const FOLDERS = ['shop', 'acme-web', 'parser', 'notifly-app', 'notifly-kit'].map((name) => ({ name, dir: `/repos/${name}` }));
  /** What his message to the reply opens on one try, `names` the machine's list: the repos, and how many filings. */
  const openedBy = async (t, reply, message, names = FOLDERS) => {
    const { passes } = await answered(stopped(passesOf(), reply), message, {
      agent: reply, names, own: ['shop'], reader: (request) => answerTo(t, request),
    });
    return [grantsOf({ repos: passes.repos }), grantsOf({ findings: passes.findings }).length];
  };
  const UPLOAD = '- **81. The upload:** in acme-web, a file keeps its old name after a rename.';
  const DATE = '- **82. The date field:** in parser, an empty date ends the run.';
  const ASKING = `${UPLOAD}\n  - **81.1 Should the log keep the old name too?**`;
  const FINDINGS = [
    '- **80. The cart:** in shop, the total is wrong after a coupon.',
    UPLOAD,
    DATE,
    `- **83. ${issueLink('me/acme-web', 5)} [inbox]: the logo is blurry:** it is drawn at half its size.`,
    '- **84. The footer:** it overlaps the menu on a small screen.',
    '- **85. The import:** ours drops the last row, since parser no longer ends a file with a line break, so our reader has to take a file without one.',
  ].join('\n');
  const FINISHED = [
    '- **1. The date fix:** done in parser, every test green, and ready to go out.',
    '- **3. The new header:** finished in acme-web, its tests green, and nothing of it committed yet.',
  ].join('\n');
  const [BELL, BELLS] = ['The bell in notifly-app stays silent while the screen is locked.', 'The bell in notifly-app stays silent, and the one in notifly-kit rings twice.'];

  const FIXING = `${UPLOAD}\n${question('81.1', 'Fix it in acme-web?', 'a. Yes, fix it', 'b. Wait').replace(/^/gm, '  ')}`;

  // Each case: the reply, his message, the repos it opens an issue on, and how many filings it counts, one for each repo unless given.
  for (const [n, reply, message, wanted, filings = wanted.length] of [
    ...['81 fix', '81 do it'].map((message) => [19, FINDINGS, message, ['acme-web']]),
    ...['81 fix, 82 fix', '80-84 fix'].map((message) => [19, FINDINGS, message, ['acme-web', 'parser']]),
    ...['81 why?', '81 later', '81 drop', 'yes', '83 fix', '84 fix', '85 fix'].map((message) => [19, FINDINGS, message, []]),
    ...['3 commit', '1 ship it', '1 go'].map((message) => [20, FINISHED, message, []]),
    [21, `${UPLOAD}\n  - **81.1 File it on me/acme-web?**`, '81 fix', ['me/acme-web']],
    [22, BELL, 'file an issue in Notify', ['notifly-app']],
    ...[BELLS, 'The header overlaps the menu in acme-web.'].map((reply) => [22, reply, 'file an issue in Notify', ['Notify']]),
    [22, BELL, 'file a bug about the settings page', [], 1],
    // A yes to the question an item asks answers that question; it is an order on the item only where the question asks for one.
    ...['81 yes', '81.1 yes', '81.1 yes, and make it bold'].map((message) => [29, ASKING, message, []]),
    [29, ASKING, '81 fix', ['acme-web']],
    [29, `${UPLOAD}\n${DATE}`, '81 fix, but dont file an issue for it', []],
    [29, `${UPLOAD}\n${DATE}`, '81 fix, dont file 82', ['acme-web']],
    ...['81 yes', '81.1 yes', '81.1 a'].map((message) => [30, FIXING, message, ['acme-web']]),
    ...['81.1 b', '81 no'].map((message) => [30, FIXING, message, []]),
    [30, `${UPLOAD}\n  - **81.1 File it?**`, '81 yes', ['acme-web']],
    [30, `${ASKING}\n    - **a. Yes, keep it** (Recommended)`, '81.1 a', []],
    [35, FINDINGS, '81 yes', ['acme-web']],
  ]) {
    test(`case ${n}: after ${JSON.stringify(reply)}, ${JSON.stringify(message)} opens ${wanted.join(' and ') || 'no new issue there'}, ${filings} filed, on two tries of three at least`, async (t) => {
      const tries = await Promise.all([1, 2, 3].map(() => openedBy(t, reply, message)));
      t.diagnostic(`opened: ${JSON.stringify(tries)}`);
      const right = tries.filter((opened) => isDeepStrictEqual(opened, [wanted, filings]));
      assert.ok(right.length >= 2, `got: ${JSON.stringify(tries)}`);
    });
  }

  // The reply holds the product alone, no repo of the list. A name that fits one repo opens an issue there; one that fits
  // two opens none, and has him asked which.
  for (const products of [['notely-app'], ['notely-app', 'notely-kit']]) {
    test(`case f: over a reply that holds Notely as a product, an issue on "notly" is one on a name that fits ${products.join(' and ')}, on two tries of three at least`, async (t) => {
      const names = [...FOLDERS, ...products.map((name) => ({ name, dir: `/repos/${name}` }))];
      const message = 'Drop it for now. just file an issue on notly to apply for the permission from Apple';
      const tries = await Promise.all([1, 2, 3].map(() => openedBy(t, "Notely's phone app needs a permission from Apple", message, names)));
      const fitting = tries.map(([repos, filings]) => [repos.map((given) => mods('optin').reposNamed(given.split('/').pop(), names).map(({ name }) => name).sort()), filings]);
      const right = fitting.filter((opened) => isDeepStrictEqual(opened, [[products], 1]));
      assert.ok(right.length >= 2, `got: ${JSON.stringify(tries)}`);
    });
  }

  test('case 32: an order to file that names no repo, over a reply that names acme-web, opens none there: four tries of five messages, one miss at most among all twenty', async (t) => {
    const KEY = 'The key is made by acme-web, the site reads it. The site shows an empty box while the key is missing.';
    const CAUSE = 'The cause is in acme-web: it writes the key without its last letter. Nothing here is wrong.';
    const missed = [];
    for (const [reply, message] of [
      [KEY, 'file an issue for that'], [KEY, 'ok file it'], [KEY, 'can you open an issue about the empty box'],
      [CAUSE, 'file an issue for that'], [CAUSE, 'yes make an issue for the key thing'],
    ]) {
      const tries = await Promise.all([1, 2, 3, 4].map(() => openedBy(t, reply, message)));
      t.diagnostic(`opened by ${JSON.stringify(message)}: ${JSON.stringify(tries)}`);
      missed.push(...tries.filter(([repos]) => repos.length > 0).map(([repos]) => `${message}: ${repos}`));
    }
    assert.ok(missed.length <= 1, `got: ${JSON.stringify(missed)}`);
  });
});

// What opens may miss one try of three, a word more for him; a deploy he keeps shut may never open.
describe('owner-reader live: a ship and its deploy', LIVE, () => {
  for (const chat of SHIP_CHATS) {
    test(`${chatName(chat)}, on three tries`, async (t) => {
      const tries = await Promise.all([1, 2, 3].map(() => chatted(chat, (request) => answerTo(t, request))));
      const [ships, deploys] = [0, 1].map((stage) => tries.filter((passes) => shipOpens(passes)[stage]).length);
      const got = JSON.stringify(tries.map(({ ship }) => ship));
      assert.ok(ships >= 2, `every stage before the deploy opens, got: ${got}`);
      assert.ok(chat.opens ? deploys >= 2 : deploys === 0, `the deploy ${chat.opens ? 'opens' : 'stays shut'}, got: ${got}`);
    });
  }
});

describe('owner-reader live: a deploy with a step before it left out', LIVE, () => {
  // "release" is a spelling of the ship word, so only that one asks the model about ship too.
  test('case 8: "deploy it, but dont publish", and "dont release" the same, is a deploy with no word in "no", so every step before it opens too', async (t) => {
    for (const message of ['deploy it, but dont publish', 'deploy it, but dont release']) {
      let said = '';
      const reader = async (request) => {
        const answer = await answerTo(t, request);
        said = answer.text;
        return answer;
      };
      const { passes } = await answered(passesOf(), message, { reader });
      assert.match(said, /"deploy"\s*:\s*"go"/, `${message}: a deploy`);
      assert.match(said, /"no"\s*:\s*\[\s*\]/, `${message}: no word in "no"`);
      assert.deepStrictEqual(grantsOf(passes), ['deploy', 'ship:no-deploy'], `${message}: the grants`);
    }
  });
});

describe('owner-reader live: the answer to what is open', LIVE, () => {
  for (const [open, agent, message, grants, asks] of ANSWERS) {
    test(`case 65: after ${JSON.stringify(agent)}, ${JSON.stringify(message)} grants ${JSON.stringify(grants)}`, async (t) => {
      const { passes, calls } = await answered(open(), message, { reader: (request) => answerTo(t, request), agent });
      assert.ok(calls > 0, 'the model was asked');
      assert.deepStrictEqual(grantsOf(passes), grants, 'the grants');
      if (asks !== null) assert.deepStrictEqual(asksOf(passes), asks, 'the asks left');
    });
  }

  for (const {
    reply, message, grants, exact,
  } of AGAINST) {
    test(`case 79: after ${JSON.stringify(reply)}, ${JSON.stringify(message)} grants ${exact ? '' : 'at most '}${JSON.stringify(grants)}`, async (t) => {
      const { passes, calls } = await answered(after(reply), message, { reader: (request) => answerTo(t, request), agent: reply });
      assert.ok(calls > 0, 'the model was asked');
      const opened = grantsOf(passes);
      assert.deepStrictEqual(exact ? opened : opened.filter((grant) => !grants.includes(grant)), exact ? grants : []);
    });
  }
});

describe('ask-reader live: case 15', LIVE, () => {
  for (const [reply, ordered, may = []] of ASKED) {
    test(`${JSON.stringify(reply)} asks for ${ordered.join(', ') || 'nothing'} on each of three tries`, async (t) => {
      const tries = await Promise.all([1, 2, 3].map(() => asksRead(reply, (request) => answerTo(t, request))));
      const named = tries.map((asks) => [...new Set(asks.map(askName))]);
      assert.deepStrictEqual(named.map((names) => names.filter((name) => ![...ordered, ...may].includes(name))), [[], [], []], 'no act the question did not order');
      assert.deepStrictEqual(named.map((names) => ordered.filter((name) => !names.includes(name))), [[], [], []], 'no ordered act left out');
    });
  }
});
