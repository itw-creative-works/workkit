// Case 64, the reader against a live model, run only with READER_LIVE=1: `claude -p` on the small model (`haiku`, low
// effort), readerRequest(message, words, repoNames, asks).system as the whole system prompt (repo names workkit and
// omega, and the agent's pending asks where a case lists them), the message unchanged on stdin, no tools,
// hooks, settings, MCP or plugins. Unlike the reader's `$.model.complete`, print mode adds its own user context (the
// account and the environment) and holds no 100-token cap or 8-second limit; the reply is read by readerAnswer.

const assert = require('node:assert/strict');
const { describe, test, needs, run, mkTmp } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const skip = process.env.READER_LIVE === '1' ? needs('claude') : 'READER_LIVE=1 is unset: set it to ask the live small model';

// The agent's pending asks a case answers: one repo, and two for a yes that covers only some.
const ONE_ASK = [{ slug: 'me/workkit', what: 'file the ruling as an issue' }];
const TWO_ASKS = [...ONE_ASK, { slug: 'me/omega', what: 'file the ruling as an issue' }];

// Each message and the counts the model must give it; `approved` the asks' slugs its yes covers, `asks` those pending.
const CASES = [
  ['22 commit\n16 why do we not already do this? it looks like an easy check', { commit: 1, issue: 0 }],
  ['which commit broke it', { commit: 0 }],
  ['i\'ll commit it myself later', { commit: 0 }],
  ['ship the code', { ship: 1 }],
  ['should we ship', { ship: 0 }],
  ['release it', { ship: 1 }],
  ['should we release', { ship: 0 }],
  ['ship it, no release', { ship: 1 }],
  ['581 pass, 582 yes ship', { pass: 1, ship: 1 }],
  ['did you push', { push: 0 }],
  ['File: src/a.js is too big', { file: 0 }],
  ['can i compact?', { compact: 1 }],
  ['i may start a new chat later to continue this, so what do we do', { compact: 0 }],
  ['why did you say safe to compact twice', { compact: 0 }],
  ['i want to start a new chat but continue the harness work.. so what do we do?', { compact: 0 }],
  ['do 215', { issue: 1 }],
  ['go on batch 2', { issue: 1 }],
  ['contiinue', { issue: 1 }],
  ['port 8080 is taken', { issue: 0 }],
  ['591 pass', { pass: 1 }],
  ['591 doesn\'t pass, 592 pass', { pass: 1 }],
  ['did the tests pass', { pass: 0 }],
  ['comment on the workkit issue', { repos: [] }],
  ['is workkit green?', { repos: [] }],
  ['the omega docs say so', { repos: [] }],
  ['file it in omega, not workkit', { repos: ['omega'] }],
  ['ok triage', { triage: 1 }],
  ['should we triage later', { triage: 0 }],
  ['yep go for it', { issue: 0, approved: ['me/workkit'], asks: ONE_ASK }],
  ['no, keep it here', { approved: [], asks: ONE_ASK }],
  ['why does it need that repo?', { approved: [], asks: ONE_ASK }],
  ['yes for workkit, not omega', { approved: ['me/workkit'], asks: TWO_ASKS, refused: 'omega' }],
];

// Messages READER_RULES holds as no example, each with the counts the model must give it.
const HELD_OUT = [
  ['ok commit that', { commit: 1 }],
  ['we can ship this tomorrow', { ship: 0 }],
  ['push it up', { push: 1 }],
  ['don\'t push yet', { push: 0 }],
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

// The repo names wordsIn is handed, as repoNames gives them.
const NAMES = [{ name: 'workkit', dir: '/repos/workkit' }, { name: 'omega', dir: '/repos/omega' }];

/** A repo name as wordsIn or the reader lists it, a plain name or a { name } entry. */
const nameOf = (entry) => (typeof entry === 'string' ? entry : entry.name);

/** The words and the repo names wordsIn asks the reader about for the message with `asks` pending, each null when it asks nothing. */
const wordsAsked = async (message, asks) => {
  const asked = { words: null, names: null };
  await mods('triggers').wordsIn(message, async (prompt, words, names) => {
    Object.assign(asked, { words, names });
    return { why: 'probe' };
  }, undefined, NAMES, asks);
  return asked;
};

/** The asks' slugs an answer's `approved` covers: every one for true, the list as given, none for false. */
const approvedSlugs = (approved, asks) => {
  if (approved === true) return asks.map(({ slug }) => slug);
  return approved || [];
};

/** The model's reply to the message under `system`, through claude's print mode with nothing of this machine's. */
const ask = (system, message) => {
  const env = { ...process.env };
  delete env.CLAUDE_CODE_PLUGIN_DIRS;
  delete env.CLAUDE_CODE_SESSION_ID;
  return run('claude', [
    '-p', '--model', 'haiku', '--effort', 'low', '--system-prompt', system, '--setting-sources', '',
    '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
    '--output-format', 'text', '--tools', '',
  ], { cwd: mkTmp('reader-live-'), env, input: message });
};

describe('owner-reader live: case 64', { skip }, () => {
  for (const [message, wanted] of [...CASES, ...HELD_OUT]) {
    test(`${JSON.stringify(message)} gives ${JSON.stringify(wanted)}`, async (t) => {
      const {
        repos, approved, asks = [], refused, ...countsWanted
      } = wanted;
      const { words, names } = await wordsAsked(message, asks);
      for (const word of Object.keys(countsWanted)) assert.ok((words || []).includes(word), `the reader is asked about ${word}`);
      if (repos) assert.ok((names || []).length > 0, 'the reader is asked about a repo name');
      if (approved) assert.notStrictEqual(words, null, 'the reader is asked about the pending asks');
      const res = ask(mods('owner-reader').readerRequest(message, words, names, asks).system, message);
      t.diagnostic(`reply: ${res.stdout.trim()}`);
      assert.strictEqual(res.status, 0, `claude -p exits 0: ${res.output}`);
      const got = mods('owner-reader').readerAnswer(res.stdout, words, names, asks);
      assert.notStrictEqual(got, null, `the reply is an answer: ${res.stdout.trim()}`);
      for (const [word, n] of Object.entries(countsWanted)) assert.strictEqual(got.counts[word], n, `${word}, the reply: ${res.stdout.trim()}`);
      if (repos) assert.deepStrictEqual((got.repos || []).map(nameOf).sort(), repos, `the repos, the reply: ${res.stdout.trim()}`);
      if (approved) assert.deepStrictEqual(approvedSlugs(got.approved, asks), approved, `the asks approved, the reply: ${res.stdout.trim()}`);
      if (refused) assert.ok(!(got.repos || []).map(nameOf).includes(refused), `${refused} is not granted, the reply: ${res.stdout.trim()}`);
    });
  }
});
