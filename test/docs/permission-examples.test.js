// Case 74 over the docs' own words: every question the docs and skills show that opens with an act's word is an ask for
// that act, and a plain yes to it opens it with no model asked, so an example the recorder does not read goes red. The
// examples are read from the docs; the few they show as no ask are named here. The rules themselves: test/hooks/asks.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { treeFiles } = require('../lib/tree-files');
const {
  passesOf, stopped, answered, grantsOf, asksOf,
} = require('../lib/asks-world');

const REPO = path.join(__dirname, '..', '..');

// What each opening asks for, the first that fits.
const ACTS = [
  [/^ship it without the deploy\b/i, 'ship:no-deploy'],
  [/^commit\b/i, 'commit'], [/^push\b/i, 'push'], [/^(?:ship|release)\b/i, 'ship'], [/^deploy\b/i, 'deploy'], [/^file\b/i, 'file'],
  [/^open a pull request\b/i, 'create'], [/^(?:run )?triage\b/i, 'triage'], [/^(?:go|build)\b/i, 'go'], [/^create\b/i, 'repo'],
  [/^enable\b/i, 'enable'], [/^(?:post|reply)\b/i, 'reply'], [/^raise\b/i, 'cap'], [/^publish\b/i, 'site'],
];
const ASKING = /^(?:want me to|do you want me to|shall i|should i|may i|can i|ok to) /i;
const actOf = (asked) => ACTS.find(([opening]) => opening.test(asked.replace(ASKING, '')))?.[1] ?? null;

// The questions the docs show as no ask.
const SHOWN_AS_NONE = [
  'Commit or push?', 'Commit the harness half and leave the newsletter?', 'Push the spacing further?', 'Ship it once CI is green?',
  'Can I ship now?', 'should i push it now?',
];

// An example as the agent would write it: each placeholder a repo, a bare `<repo>` one by its name, `url` the issue's own.
const filled = (asked) => asked
  .replace(/<[a-z.]+>\/<[a-z]+>|<[a-z]+\/[a-z]+>|<site\.repo>|<slug>/g, 'me/there')
  .replace(/<[a-z]+>(?=\/)/g, 'me')
  .replace(/<repo>/g, 'workkit')
  .replace('(url)', '(https://github.com/me/app/issues/12)');

// Every question in quotation marks, and every bold numbered one, each once.
const shown = [...new Set(treeFiles().filter((rel) => /^(?:docs|skills|agents|briefs)\/.+\.md$|^(?:AGENTS|README)\.md$/.test(rel))
  .flatMap((rel) => [...fs.readFileSync(path.join(REPO, rel), 'utf8').matchAll(/"([^"\n]+\?)"|\*\*\d+\.\d+ ([^*\n]+\?)\*\*/g)])
  .map((match) => match[1] ?? match[2]))].filter((asked) => actOf(asked) && !SHOWN_AS_NONE.includes(asked));

describe('docs: each permission example is a question the kit records', () => {
  test('the docs show one for each act but the qa pass, which has no question', () => {
    assert.deepStrictEqual(ACTS.map(([, act]) => act).filter((act) => !shown.some((asked) => actOf(asked) === act)), []);
  });

  for (const asked of shown) {
    test(`"${asked}" asks for its act, and "yes" opens it with no model asked`, async () => {
      const reply = `- **4.1 ${filled(asked)}**`;
      const held = stopped(passesOf(), reply);
      assert.ok(asksOf(held).some((ask) => ask.startsWith(`${actOf(asked)} `)), `an ask for ${actOf(asked)}, got: ${JSON.stringify(asksOf(held))}`);
      const { passes, calls } = await answered(held, 'yes', { agent: reply });
      assert.deepStrictEqual([grantsOf(passes).length > 0, asksOf(passes), calls], [true, [], 0], `opened: ${JSON.stringify(grantsOf(passes))}`);
    });
  }
});
