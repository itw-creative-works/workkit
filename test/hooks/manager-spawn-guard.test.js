// Tests for manager:spawn-guard's logic, spawnGuardWarning(config, subagentType, givenModel, parentModel, prompt) in
// hooks/mods/spawn-guard.js: the warn-only companion to the resolver. The three rules, both class spellings, and the
// silence everywhere else. The warning's delivery, the never-a-decision invariant and the ladder read are
// test/mods/pre-tool-use.test.ts.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf, mergedSettings } = require('../lib/mods-inputs');

const ladder = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'hooks', 'manager', 'resources', 'ladder.json'), 'utf8'));
const MODELS = { fable: 'claude-fable-5[1m]', opus: 'claude-opus-4-7', sonnet: 'claude-sonnet-4-5' };

const config = (user) => mods('manager').managerConfig(ladder, mergedSettings({ user }));
const ISSUE_PROMPT = 'Brief: /tmp/brief.md. Build #669.';
const warn = (type, given, parent = MODELS.opus, cfg = config(), prompt = ISSUE_PROMPT) => textOf(mods('spawn-guard').spawnGuardWarning(cfg, type, given, parent, prompt));
const promptWarn = (type, prompt) => warn(type, undefined, MODELS.opus, config(), prompt);

describe('manager-spawn-guard: rule 1, a hand-passed model on a class spawn', () => {
  for (const cls of ['scout', 'worker', 'verifier', 'advisor']) {
    for (const name of cls === 'advisor' ? [cls, `workkit:${cls}`] : [cls]) {
      test(`${name} with model: haiku warns`, () => {
        const msg = warn(name, 'haiku');
        assert.ok(msg.includes('manager:resolver'), `warning lacks the rule: ${msg}`);
        assert.ok(msg.includes(cls), `warning lacks the class: ${msg}`);
      });
    }
  }
  test('advise mode asks for the model param, so it does not warn', () => {
    assert.strictEqual(warn('workkit:worker', 'opus', MODELS.opus, config({ manager: { mode: 'advise' } })), '', 'silent');
  });
});

describe('manager-spawn-guard: rule 2, the advisor in a frontier session', () => {
  test('workkit:advisor from a frontier session warns the same', () => {
    assert.ok(warn('workkit:advisor', undefined, MODELS.fable).includes('redundant'), 'warns');
  });
  test('an advisor spawn from an opus session is silent', () => {
    assert.strictEqual(warn('advisor', undefined, MODELS.opus), '', 'silent');
  });
  test('an unknown session model is silent (no cache, no transcript)', () => {
    assert.strictEqual(warn('advisor', undefined, ''), '', 'silent');
  });
  test('a worker spawn from a frontier session is silent', () => {
    assert.strictEqual(warn('worker', undefined, MODELS.fable), '', 'silent');
  });
  test('both rules at once produce one combined warning', () => {
    const msg = warn('advisor', 'haiku', MODELS.fable);
    assert.ok(msg.includes('manager:resolver'), msg);
    assert.ok(msg.includes('redundant'), msg);
    assert.strictEqual(msg.split('manager:spawn-guard').length, 2, 'the prefix appears once');
  });
});

describe('manager-spawn-guard: rule 3, a worker spawn names its issue', () => {
  test('a worker prompt naming #669 is silent', () => {
    assert.strictEqual(promptWarn('workkit:worker', 'Brief: /tmp/b.md. Build #669.'), '', 'silent');
  });
  for (const named of ['Build workkit#669.', 'Build acme/widgets#12.', 'Fix [workkit#669](https://example.com).']) {
    test(`a worker prompt naming its issue as "${named}" is silent`, () => {
      assert.strictEqual(promptWarn('workkit:worker', `Brief: /tmp/b.md. ${named}`), '', 'silent');
    });
  }
  test("an HTML entity's &# is no issue reference: it warns", () => {
    assert.ok(promptWarn('worker', 'Brief: /tmp/b.md. It&#39;s small.').includes('names no issue'), 'warns');
  });
  test('a worker prompt naming a GitHub issue URL is silent', () => {
    assert.strictEqual(promptWarn('worker', 'Brief: /tmp/b.md for https://github.com/acme/widgets/issues/12'), '', 'silent');
  });
  test('a worker prompt carrying a No issue: line is silent', () => {
    assert.strictEqual(promptWarn('workkit:worker', 'Brief: /tmp/b.md.\nNo issue: the owner said "fix in place".'), '', 'silent');
  });
  test('a worker prompt with neither warns, naming the issue and the No issue: line', () => {
    const msg = promptWarn('workkit:worker', 'Brief: /tmp/b.md. The issue is not filed yet.');
    assert.ok(msg.startsWith('manager:spawn-guard: '), msg);
    assert.ok(msg.includes('names no issue'), msg);
    assert.ok(msg.includes('No issue:'), msg);
  });
  test('a number with no # before it is no issue reference: it warns', () => {
    assert.ok(promptWarn('worker', 'Run the 3 suites.').includes('names no issue'), 'warns');
  });
  for (const type of ['workkit:scout', 'workkit:verifier', 'workkit:advisor', 'Explore']) {
    test(`a ${type} prompt with neither is silent`, () => {
      assert.strictEqual(promptWarn(type, 'Find where the cache is written.'), '', 'silent');
    });
  }
});

describe('manager-spawn-guard: silence everywhere else', () => {
  for (const type of ['Explore', 'workkit:reviewer']) {
    test(`subagent_type ${type} (with a model param) is silent`, () => {
      assert.strictEqual(warn(type, 'haiku'), '', 'silent');
    });
  }
  test('enabled: false silences the guard', () => {
    assert.strictEqual(warn('worker', 'haiku', MODELS.opus, config({ manager: { enabled: false } })), '', 'silent');
  });
});
