// Tests for manager:profile's logic, profileContext(config, model) in hooks/mods/profile.js over
// managerConfig(ladder, settings) in hooks/mods/manager.js: the manager standing instruction,
// injected only in manager-capable sessions (frontier or workhorse tier, or unknown). The session model's source
// ($.session.model()), the gate and WORKKIT_HOOKS_OFF are test/mods/user-prompt-submit.test.ts.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf, mergedSettings } = require('../lib/mods-inputs');

const REPO = path.join(__dirname, '..', '..');
const LADDER = JSON.parse(fs.readFileSync(path.join(REPO, 'hooks', 'manager', 'resources', 'ladder.json'), 'utf8'));
const MODELS = { fable: 'claude-fable-5[1m]', opus: 'claude-opus-4-7', sonnet: 'claude-sonnet-4-5', haiku: 'claude-haiku-4-5' };

const config = (user, repo, ladder = LADDER) => mods('manager').managerConfig(ladder, mergedSettings({ user, repo }));
const ctxFor = (model, cfg = config()) => textOf(mods('profile').profileContext(cfg, model));
const settings = (manager) => ({ enabled: true, manager });
const asking = (ask) => config(undefined, { enabled: true, decisions: { ask } });
const askSentence = (level) => `decisions.ask is ${level}: ask the owner by docs/project-state.md § Who decides.`;

describe('manager-profile: injection by session tier', () => {
  test('frontier session injects the profile with the advisor-redundant clause', () => {
    const ctx = ctxFor(MODELS.fable);
    assert.ok(ctx.includes('MANAGER'), 'no MANAGER block');
    assert.ok(ctx.includes('never pass a model param'), 'missing the resolver rule');
    assert.ok(ctx.includes('redundant'), 'frontier session should get the redundant clause');
    assert.ok(!ctx.includes('Consult the workkit:advisor'), 'frontier session must not be told to consult');
    assert.ok(ctx.includes('workkit:scout') && ctx.includes('workkit:worker') && ctx.includes('workkit:verifier'), 'crew names must be plugin-namespaced');
    assert.ok(!ctx.includes('agents/README.md'), 'no personal-tree citation');
    assert.ok(ctx.includes('write the brief to a file'), 'handoff convention inlined');
    assert.ok(ctx.includes('chat summary, never a file'), 'brief files gated on an actual dispatch');
  });
  test('workhorse session injects with the consult clause', () => {
    const ctx = ctxFor(MODELS.opus);
    assert.ok(ctx.includes('Consult the workkit:advisor'), 'workhorse session should consult the advisor');
    assert.ok(!ctx.includes('redundant'), 'workhorse session must not get the redundant clause');
  });
  test('unknown session injects (default-frontier rationale)', () => {
    assert.ok(ctxFor('').includes('MANAGER'), 'an unknown tier still injects');
  });
  for (const rung of ['sonnet', 'haiku']) {
    test(`${rung} session is solo: no output at all`, () => {
      assert.strictEqual(ctxFor(MODELS[rung]), '', 'solo');
    });
  }
});

describe('manager-profile: the injection is the delegation core only', () => {
  test('the injection says each level of decisions.ask, and that a finding of another repo names it, in under 1800 characters on both rungs', () => {
    const finding = 'Off-issue findings go in chat under \u{1F9ED} Findings, another repo\'s naming it, filed on the owner\'s word';
    for (const rung of ['fable', 'opus']) {
      for (const level of ['all', 'some', 'few']) {
        const ctx = ctxFor(MODELS[rung], asking(level));
        assert.ok(ctx.includes(askSentence(level)), `${rung} injection lacks the ${level} sentence`);
        assert.ok(ctx.includes(finding), `${rung} injection at ${level} lacks the clause on another repo's finding`);
        assert.ok(ctx.length < 1800, `${rung} injection at ${level} is ${ctx.length} chars`);
      }
    }
  });
  test('the watching clause names docs/agents.md § Watching a run on both rungs', () => {
    const clause = 'docs/agents.md § Watching a run';
    assert.ok(ctxFor(MODELS.fable).includes(clause), 'frontier session lacks the watching clause');
    assert.ok(ctxFor(MODELS.opus).includes(clause), 'workhorse session lacks the watching clause');
  });
  test('the one-shape clause names docs/agents.md § File-handoff convention on both rungs', () => {
    const clause = 'docs/agents.md § File-handoff convention';
    assert.ok(ctxFor(MODELS.fable).includes(clause), 'frontier session lacks the one-shape clause');
    assert.ok(ctxFor(MODELS.opus).includes(clause), 'workhorse session lacks the one-shape clause');
  });
  test('both rungs carry the item line and the question shape', () => {
    const SHAPE = [
      'Every item a numbered bullet', '**N. [repo#N](url) [status]: five words:**', 'lettered choices', '(Recommended)',
      'both saying what the issue is for', 'what was done one trailing clause at most',
    ];
    for (const rung of ['fable', 'opus']) {
      const missing = SHAPE.filter((part) => !ctxFor(MODELS[rung]).includes(part));
      assert.deepStrictEqual(missing, [], `${rung} injection lacks these parts`);
    }
  });
  test('the ask-flow clause names docs/agents.md § Batches on both rungs', () => {
    const PARTS = ['Each owner ask, even mid-build, runs its own flow beside the running work', 'docs/agents.md § Batches'];
    for (const rung of ['fable', 'opus']) {
      const missing = PARTS.filter((part) => !ctxFor(MODELS[rung]).includes(part));
      assert.deepStrictEqual(missing, [], `${rung} injection lacks these parts`);
    }
  });
  test('the flow clause joins issues to an open batch first and specs them there on both rungs', () => {
    const clause = 'join an open batch first, spec them there';
    assert.ok(ctxFor(MODELS.fable).includes(clause), 'frontier session lacks the flow clause');
    assert.ok(ctxFor(MODELS.opus).includes(clause), 'workhorse session lacks the flow clause');
  });
  test('the one-time clause follows the findings sentence on both rungs', () => {
    const clause = 'findings.file is on. A one-time problem';
    assert.ok(ctxFor(MODELS.fable).includes(clause), 'frontier session lacks the one-time clause');
    assert.ok(ctxFor(MODELS.opus).includes(clause), 'workhorse session lacks the one-time clause');
  });
});

describe('manager-profile: how often the owner is asked (decisions.ask)', () => {
  test('nothing set: the some sentence on both rungs', () => {
    for (const rung of ['fable', 'opus']) {
      assert.ok(ctxFor(MODELS[rung]).includes(askSentence('some')), `${rung} injection lacks the some sentence`);
    }
  });
  test('a value that is none of the three: its own sentence in the level\'s place and the rest of the instruction whole, on both rungs', () => {
    const refused = 'decisions.ask must be all, some or few (got "often"), so ask the owner every choice and tell him (docs/project-state.md § Who decides).';
    for (const rung of ['fable', 'opus']) {
      const ctx = ctxFor(MODELS[rung], asking('often'));
      assert.ok(ctx.includes(refused), `${rung} injection lacks the refusal, got: ${ctx}`);
      assert.strictEqual(ctx.replace(refused, askSentence('some')), ctxFor(MODELS[rung]), `${rung}: the rest of the instruction`);
    }
  });
});

describe('manager-profile: layered overrides (repo > user > ladder)', () => {
  test('enabled: false silences a frontier session', () => {
    assert.strictEqual(ctxFor(MODELS.fable, config(undefined, settings({ enabled: false }))), '', 'silenced');
  });
  test('a repo workhorse override makes a sonnet session manager-capable', () => {
    const ctx = ctxFor(MODELS.sonnet, config(undefined, settings({ tiers: { workhorse: 'sonnet' } })));
    assert.ok(ctx.includes('MANAGER'), 'the overridden workhorse tier should inject');
    assert.ok(ctx.includes('Consult the workkit:advisor'), 'a workhorse session should consult the advisor');
  });
  test('a user-layer frontier override drives the advisor clause', () => {
    const user = { repos: {}, manager: { tiers: { frontier: 'opus' } } };
    assert.ok(ctxFor(MODELS.opus, config(user, undefined)).includes('redundant'), 'an opus session under a frontier: opus override IS the advisor');
  });
  test('a repo without a manager block changes nothing', () => {
    assert.ok(ctxFor(MODELS.fable, config(undefined, { enabled: false })).includes('MANAGER'), 'the workflow key is not the manager key');
  });
});

describe('manager-profile: robustness', () => {
  test('missing ladder still injects, the tiers coming from the kit defaults', () => {
    assert.ok(ctxFor(MODELS.fable, config(undefined, undefined, null)).includes('MANAGER'), 'the defaults\' tier names');
  });
});
