// Case 64, the reader against a live model, run only with READER_LIVE=1: `claude -p` on the small model (`haiku`, low
// effort), readerRequest(message, words).system as the whole system prompt, the message unchanged on stdin, no tools,
// hooks, settings, MCP or plugins. Unlike the reader's `$.model.complete`, print mode adds its own user context (the
// account and the environment) and holds no 100-token cap or 8-second limit; the reply is read by readerAnswer.

const { describe, test, expect, needs, run, mkTmp } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const skip = process.env.READER_LIVE === '1' ? needs('claude') : 'READER_LIVE=1 is unset: set it to ask the live small model';

// Each message and the counts the model must give it.
const CASES = [
  ['22 commit\n16 why do we not already do this? it looks like an easy check', { commit: 1, issue: 0 }],
  ['which commit broke it', { commit: 0 }],
  ['i\'ll commit it myself later', { commit: 0 }],
  ['ship the code', { ship: 1 }],
  ['should we ship', { ship: 0 }],
  ['581 pass, 582 yes ship', { pass: 1, ship: 1 }],
  ['did you push', { push: 0 }],
  ['File: src/a.js is too big', { file: 0 }],
  ['can i compact?', { compact: 1 }],
  ['i may start a new chat later to continue this, so what do we do', { compact: 0 }],
  ['why did you say safe to compact twice', { compact: 0 }],
  ['i want to start a new chat but continue the harness work.. so what do we do?', { compact: 0 }],
  ['do 215', { issue: 1 }],
  ['port 8080 is taken', { issue: 0 }],
  ['591 pass', { pass: 1 }],
  ['591 doesn\'t pass, 592 pass', { pass: 1 }],
  ['did the tests pass', { pass: 0 }],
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
  ['it took 300 ms', { issue: 0 }],
  ['ok whats next?', { next: 1 }],
  ['what\'s left of the old parser is dead code', { next: 0 }],
];

/** The words wordsIn asks the reader about for the message, null when it asks nothing. */
const wordsAsked = async (message) => {
  let asked = null;
  await mods('triggers').wordsIn(message, async (prompt, words) => {
    asked = words;
    return { why: 'probe' };
  });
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

describe('owner-reader live: case 64', { skip }, () => {
  for (const [message, wanted] of [...CASES, ...HELD_OUT]) {
    test(`${JSON.stringify(message)} gives ${JSON.stringify(wanted)}`, async (t) => {
      const words = await wordsAsked(message);
      for (const word of Object.keys(wanted)) expect(words || [], `the reader is asked about ${word}`).toContain(word);
      const res = ask(mods('owner-reader').readerRequest(message, words).system, message);
      t.diagnostic(`reply: ${res.stdout.trim()}`);
      expect(res.status, `claude -p exits 0: ${res.output}`).toBe(0);
      const got = mods('owner-reader').readerAnswer(res.stdout, words);
      expect(got === null, `the reply is an answer: ${res.stdout.trim()}`).toBe(false);
      for (const [word, n] of Object.entries(wanted)) expect(got.counts[word], `${word}, the reply: ${res.stdout.trim()}`).toBe(n);
    });
  }
});
