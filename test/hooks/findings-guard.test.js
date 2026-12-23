// Tests for safety:findings-guard's findingsVerdict({ steps, cwd, repo, facts: { route } }) in hooks/mods/findings-guard.js:
// an `issue create` step whose title starts "review notes from" bounces unless findings.file reads true, `route` being
// findingsRoute's answer over the repo and machine settings. How an argv spells the title is the caller's; the wiring,
// a real gh call through the shim and the session's pass that lets it through, is test/scripts/identity/gh-shim.test.js.
// spendFindingsPass: a create the grant was needed for passes only when its own edit used the grant up. findingsRouteOf,
// over a real fork clone: the repo gh acts on from the folder reads the folder's own settings. A used grant held
// again: giveBackPass in ./owner-pass.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { spawnSync } = require('../lib/platform');
const {
  mods, textOf, mergedSettings, chainFacts, passFacts,
} = require('../lib/mods-inputs');
const { USED_FIRST, isUnrecorded, OPENS } = require('../lib/ship-pass');
const { mkOriginRepo } = require('../lib/git-repo');
const { scratchWorkflowHome } = require('../lib/workflow-home');
const { ioIn } = require('../../workflow/lib/io');

const CWD = '/w/repo';
const create = (title) => [{
  sub: 'create', number: null, add: [], remove: [], title,
}];
const CREATE = create('review notes from the 0.3.0 ship');
const BLOCK = "findings-guard: BLOCKED this gh issue create: a review notes issue files findings, and findings.file is not on for this repo.\nSay findings in chat under 🧭 Findings instead, one bullet each, for the owner to answer file or drop; file nothing on your own. findings.file: true in the settings file (the repo's .workkit/settings.json, or ~/.workkit/settings.json) turns filing on.";

// The verdict with the route the merged view of the two settings files gives (null for no file).
const judge = (steps, { repo = null, user = null } = {}) => mods('findings-guard').findingsVerdict({
  steps, cwd: CWD, repo: null, facts: { route: mods('settings').findingsRoute(mergedSettings({ repo, user })) },
});
const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny.replace(/\n$/, '') : null);

// The refusal, ending with the sentence every refusal for want of an owner word ends with, here the word file (case 42).
const bounces = async (steps, layers, what) => {
  const deny = denyOf(await judge(steps, layers)) ?? '';
  assert.ok(deny.startsWith(BLOCK), `${what} must bounce, got: ${deny}`);
  assert.ok(deny.trimEnd().endsWith(OPENS('file')), `${what}: the refusal ends with opensLine('file'), got: ${deny}`);
};
const passes = async (steps, layers, what) => {
  const r = await judge(steps, layers);
  assert.strictEqual(denyOf(r), null, `${what} must pass`);
  assert.strictEqual(textOf(r), '', `${what} passes silently`);
};

const NO_KEY = { user: {}, repo: { enabled: true } };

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
    assert.match(line, USED_FIRST, `the line says another call used the grant, got: ${line}`);
    assert.strictEqual(await spend(facts, false), null, 'a create the grant was not needed for');
  });

  test('case 3.3: a pass holding one file: the needed create passes and the pass file is gone; one holding file twice keeps one file', async () => {
    const once = chainFacts('findings', 'file');
    assert.deepStrictEqual(await spend(once.facts, true), { spent: true }, 'the create the grant was needed for');
    assert.strictEqual(fs.existsSync(once.file), false, 'the emptied pass removed');
    const twice = chainFacts('findings', 'file\nfile');
    assert.deepStrictEqual(await spend(twice.facts, true), { spent: true }, 'the first of two creates');
    assert.strictEqual(fs.readFileSync(twice.file, 'utf8'), 'file', 'one file line left');
  });

  test('a pass that cannot be written: the create is refused with the one refusal of a grant that could not be recorded', async () => {
    const { facts } = passFacts({ text: 'file', writeFails: true });
    const line = denyOf(await spend(facts, true));
    assert.ok(isUnrecorded(line, 'findings-guard', 'gh issue create'), `the one unrecorded refusal, got: ${line}`);
  });

  test('a pending ask to file is no grant: the needed create is refused and the ask stays', async () => {
    const ask = 'ask new 6.1 file - 1 File the guard bug?';
    const { facts, file } = chainFacts('findings', ask);
    assert.match(denyOf(await spend(facts, true)), USED_FIRST, 'the needed create');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), ask, 'the ask still waits');
  });
});

describe('findings-guard: findingsRouteOf, the settings of the repo a create files on', () => {
  test('a fork clone with origin and upstream, the create resolved to upstream: the folder\'s own settings answer, filing on', async () => {
    const dir = mkOriginRepo(mkTmp('wk-findings-fork-'), 'https://github.com/me/fork.git');
    const added = spawnSync('git', ['remote', 'add', 'upstream', 'https://github.com/acme/widgets.git'], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(added.status, 0, added.stderr);
    fs.mkdirSync(path.join(dir, '.workkit'));
    fs.writeFileSync(path.join(dir, '.workkit', 'settings.json'), JSON.stringify({ enabled: true, findings: { file: true } }));
    const env = { ...process.env, ...scratchWorkflowHome('wk-findings-fork-home-').env };
    const facts = mods('facts').bashFacts(ioIn(env), env, { cwd: dir });
    const { findingsRouteOf } = mods('findings-guard');
    const filing = mods('settings').findingsRoute({ findings: { file: true } });
    assert.strictEqual(await findingsRouteOf(facts, 'acme/widgets'), filing, 'upstream is the folder\'s own repo to gh, so its settings are the folder\'s');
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
