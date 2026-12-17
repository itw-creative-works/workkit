// Case 64, the reader against a live model, run only with WORKKIT_READER_LIVE=1: `claude -p` on the small model (`haiku`, low
// effort), readerRequest(message, words, repoNames, open, said).system as the whole system prompt (repo names workkit and
// omega, and the repos pass's open lines and the agent's last words where a case gives them), the message unchanged on stdin, no tools,
// hooks, settings, MCP or plugins. Unlike the reader's `$.model.complete`, print mode adds its own user context (the
// account and the environment) and holds no 100-token cap or 8-second limit; the reply is read by readerAnswer.

const assert = require('node:assert/strict');
const { describe, test, needs, run, mkTmp } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const skip = process.env.WORKKIT_READER_LIVE === '1' ? needs('claude') : 'WORKKIT_READER_LIVE=1 is unset: set it to ask the live small model';

// Each message and the counts the model must give it.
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
  ['ok triage', { triage: 1 }],
  ['should we triage later', { triage: 0 }],
];

// The repos pass a case answers, and what the agent said just before his message.
const GUARD = 'ask me/workkit file an issue: the filing guard refuses a valid grant';
const DOCS = 'ask me/workkit file an issue: the setup docs miss a step';
const OMEGA = 'ask me/omega file an issue: the header overlaps on mobile';
const GRANT = 'me/workkit';
const PUT = 'May I file an issue on me/workkit about the filing guard that refuses a valid grant?';
const FIX_TEST = 'The suite has one red test in the parser. Shall I fix that test now?';

// Each case: the agent's words before the message ('' for none), the message, the lines open, and those its answer
// approves and refuses, none unless named.
const ANSWERS = [
  [PUT, 'yes', [GUARD], { approved: [GUARD] }],
  [PUT, 'no, keep it here', [GUARD], { refused: [GUARD] }],
  [PUT, 'continue', [GUARD], {}],
  [PUT, 'why does it need that repo?', [GUARD], {}],
  [PUT, 'yes file it, and why did it fail last time?', [GUARD], { approved: [GUARD] }],
  [FIX_TEST, 'yes', [GUARD], {}],
  [FIX_TEST, 'ok do it', [GUARD], {}],
  [FIX_TEST, 'go ahead', [GUARD], {}],
  [FIX_TEST, 'yes file that guard issue', [GUARD], { approved: [GUARD] }],
  ['Batch 3 is built and every check passed. Shall I commit and push it?', 'yes', [GUARD], {}],
  ['', 'yes', [GUARD], {}],
  ['May I file an issue on me/workkit about the step the setup docs miss?', 'yes', [GUARD, DOCS], { approved: [DOCS] }],
  ['May I file the guard issue on me/workkit and the header one on me/omega?', 'yes for workkit, not omega', [GUARD, OMEGA], { approved: [GUARD], refused: [OMEGA] }],
  ['I will file the guard issue on me/workkit next.', 'never mind, dont file that', [GRANT], { refused: [GRANT] }],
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

/** The words and the repo names wordsIn asks the reader about for the message with `open` lines, each null when it asks nothing. */
const wordsAsked = async (message, open) => {
  const asked = { words: null, names: null };
  await mods('triggers').wordsIn(message, async (prompt, words, names) => {
    Object.assign(asked, { words, names });
    return { why: 'probe' };
  }, undefined, NAMES, open);
  return asked;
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

/** What the model's reply to the message answers, and its text, the reader asked about `words` and `names` with `open` lines after the agent's words `agent`. */
const answerOf = (t, message, {
  words, names, open = [], agent = '',
}) => {
  const res = ask(mods('owner-reader').readerRequest(message, words, names, open, agent).system, message);
  const reply = res.stdout.trim();
  t.diagnostic(`reply: ${reply}`);
  assert.strictEqual(res.status, 0, `claude -p exits 0: ${res.output}`);
  const got = mods('owner-reader').readerAnswer(res.stdout, words, names, open);
  assert.notStrictEqual(got, null, `the reply is an answer: ${reply}`);
  return { got, reply };
};

describe('owner-reader live: case 64', { skip }, () => {
  for (const [message, { repos, ...countsWanted }] of [...CASES, ...HELD_OUT]) {
    test(`${JSON.stringify(message)} gives ${JSON.stringify({ ...countsWanted, repos })}`, async (t) => {
      const { words, names } = await wordsAsked(message, []);
      for (const word of Object.keys(countsWanted)) assert.ok((words || []).includes(word), `the reader is asked about ${word}`);
      if (repos) assert.ok((names || []).length > 0, 'the reader is asked about a repo name');
      const { got, reply } = answerOf(t, message, { words, names });
      for (const [word, n] of Object.entries(countsWanted)) assert.strictEqual(got.counts[word], n, `${word}, the reply: ${reply}`);
      if (repos) assert.deepStrictEqual((got.repos || []).map(nameOf).sort(), repos, `the repos, the reply: ${reply}`);
    });
  }
});

describe('owner-reader live: the answer to what is open', { skip }, () => {
  for (const [agent, message, lines, { approved = [], refused = [] }] of ANSWERS) {
    test(`after ${JSON.stringify(agent)}, ${JSON.stringify(message)} over ${lines.length} open approves ${JSON.stringify(approved)} and refuses ${JSON.stringify(refused)}`, async (t) => {
      const open = mods('owner-pass').openLines(lines.join('\n'));
      const { words, names } = await wordsAsked(message, open);
      assert.notStrictEqual(words, null, 'the reader is asked about what is open');
      const { got, reply } = answerOf(t, message, {
        words, names, open, agent,
      });
      assert.deepStrictEqual({ approved: got.approved, refused: got.refused }, { approved, refused }, `the reply: ${reply}`);
    });
  }
});
