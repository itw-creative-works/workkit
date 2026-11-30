// Tests for safety:findings-guard's findingsVerdict({ steps, cwd, repo, facts: { route } }) in hooks/mods/findings-guard.js:
// an `issue create` step whose title starts "review notes from" bounces unless findings.file reads true, `route` being
// findingsRoute's answer over the repo and machine settings. How an argv spells the title is the caller's; the wiring,
// a real gh call through the shim and the session's pass that lets it through, is test/scripts/identity/gh-shim.test.js.
// spendFindingsPass: a create the grant was needed for passes only when its own edit used the grant up.

const fs = require('fs');
const { describe, test, expect } = require('../lib/harness');
const {
  mods, textOf, mergedSettings, chainFacts,
} = require('../lib/mods-inputs');
const { USED_FIRST } = require('../lib/ship-pass');

const CWD = '/w/repo';
const create = (title) => [{
  sub: 'create', number: null, add: [], remove: [], title,
}];
const CREATE = create('review notes from the 0.3.0 ship');
const BLOCK = "findings-guard: BLOCKED this gh issue create: a review notes issue files findings, and findings.file is not on for this repo.\nSay findings in chat under 🧭 Findings instead, one bullet each, for the owner to answer file or drop; file nothing on your own. findings.file: true in the settings file (the repo's .workkit/settings.json, or ~/.workkit/settings.json) turns filing on. The owner's own order to file in a message also opens one create for each filing ordered, and the word alone on its line always does.";

// The verdict with the route the merged view of the two settings files gives (null for no file).
const judge = (steps, { repo = null, user = null } = {}) => mods('findings-guard').findingsVerdict({
  steps, cwd: CWD, repo: null, facts: { route: mods('settings').findingsRoute(mergedSettings({ repo, user })) },
});
const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny.replace(/\n$/, '') : null);

const bounces = async (steps, layers, what) => expect(denyOf(await judge(steps, layers)), `${what} must bounce`).toBe(BLOCK);
const passes = async (steps, layers, what) => {
  const r = await judge(steps, layers);
  expect(denyOf(r), `${what} must pass`).toBe(null);
  expect(textOf(r), `${what} passes silently`).toBe('');
};

const NO_KEY = { user: { version: 1 }, repo: { enabled: true } };

describe('findings-guard: a review-notes create while findings.file is off', () => {
  test('no findings.file key in either file: the create bounces, naming the chat route, the toggle and the owner\'s "file" as the way through', async () => {
    await bounces(CREATE, NO_KEY, 'the review-notes create');
  });

  test('findings.file false in the global file: the same create bounces', async () => {
    await bounces(CREATE, { user: { findings: { file: false } } }, 'a create under a global false');
  });

  test('findings.file true in the global file and no repo key: it passes', async () => {
    await passes(CREATE, { user: { findings: { file: true } }, repo: { enabled: true } }, 'a create under a global true');
  });

  test('true globally and false in the repo file bounces; false globally and true in the repo file passes', async () => {
    await bounces(CREATE, { user: { findings: { file: true } }, repo: { enabled: true, findings: { file: false } } }, 'a create under a repo false');
    await passes(CREATE, { user: { findings: { file: false } }, repo: { enabled: true, findings: { file: true } } }, 'a create under a repo true');
  });

  test('the title ... bounces, letter case ignored', async () => {
    await bounces(create('Review notes from the 0.19.0 ship'), NO_KEY, 'the title in another case');
  });
});

describe('findings-guard: spendFindingsPass, one grant for one create', () => {
  const spend = (facts, needed) => mods('findings-guard').spendFindingsPass(facts, needed);

  test('a pass with no file line: a create the grant was needed for gets the deny that another call used the grant; one it was not needed for passes', async () => {
    const { facts } = chainFacts('findings', '');
    const line = denyOf(await spend(facts, true));
    expect(typeof line === 'string' && USED_FIRST.test(line), `the line says another call used the grant, got: ${line}`).toBe(true);
    expect(await spend(facts, false), 'a create the grant was not needed for').toBe(null);
  });

  test('a pass holding one file: the needed create passes and the pass is left without file', async () => {
    const { facts, file } = chainFacts('findings', 'file');
    expect(await spend(facts, true), 'the create the grant was needed for').toBe(null);
    expect(fs.readFileSync(file, 'utf8').split('\n').map((l) => l.trim()), 'the file line used up').not.toContain('file');
  });
});

describe('findings-guard: everything else passes', () => {
  test('another title, a comment carrying the phrase, or the phrase past the title\'s start: each passes', async () => {
    await passes(create('feat: a title'), NO_KEY, 'a create with another title');
    await passes([{
      sub: 'comment', number: 5, add: [], remove: [],
    }], NO_KEY, 'a comment');
    await passes(create('fix: review notes from the 0.19.0 ship'), NO_KEY, 'the phrase past the start');
  });
});
