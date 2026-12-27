// Tests for safety:ship-guard's shipGuardVerdict({ kind, held, root, agentOk, runs, at }) in
// hooks/mods/ship-guard.js: a commit or a push goes through with no pass, under a covering ship, on its own word or
// inside a run whose record the pass holds, and is refused otherwise, its refusal ending with opensLine; deployVerdict's
// refusal of a deploy event; shipGuardOf and a Fixes issue gh cannot answer for. What opens an act over a pass, a retry
// and a run's record among them, and what a passed call takes: ./owner-pass.test.js. The wiring, a real commit and push
// in git's own hooks (the refusal naming the repo's deploy script): test/scripts/githooks.test.js; a real
// `npm run deploy`: test/scripts/script-shell-deploy.test.js.

const assert = require('node:assert/strict');
const fs = require('fs');
const { describe, test } = require('../lib/harness');
const { mods, chainFacts } = require('../lib/mods-inputs');
const { usedLine, keptLine, OPENS } = require('../lib/ship-pass');
const { OFFLINE } = require('../lib/gh-stub-answers');

const verdict = ({
  kind = 'commit', held, root = '/a', agentOk = false, runs = [], at = 'd1~c0ffee0',
}) => mods('ship-guard').shipGuardVerdict({
  kind, held, root, agentOk, runs, at,
});
const text = (...lines) => lines.join('\n');

/** The call goes through: no verdict, or one that says what it takes, never a deny. */
const passes = (r, what) => assert.strictEqual(r?.deny, undefined, `${what} goes through`);

// The refusal's line, after a check that the verdict is `{ deny }` and nothing else.
const denied = (r, what) => {
  assert.deepStrictEqual(Object.keys(r ?? {}), ['deny'], `${what}: the verdict is { deny }, got ${JSON.stringify(r)}`);
  assert.strictEqual(typeof r.deny, 'string', `${what}: the line is text`);
  return r.deny;
};

describe('ship-guard: through', () => {
  test('case 17: held null, no pass file or no session id, lets a commit and a push through', () => {
    for (const kind of ['commit', 'push']) passes(verdict({ kind, held: null }), `a ${kind} with no pass`);
  });

  test('case 18: ship lets either kind through, unless a shipped line names the repo; so does the call\'s own word', () => {
    for (const kind of ['commit', 'push']) {
      passes(verdict({ kind, held: 'ship' }), `a ${kind} under ship`);
      denied(verdict({ kind, held: text('ship', 'shipped /a'), root: '/a' }), `a ${kind} at /a after its ship ended`);
      passes(verdict({ kind, held: text('ship', 'shipped /a'), root: '/b' }), `a ${kind} at /b, whose ship goes on`);
      passes(verdict({ kind, held: kind }), `a ${kind} under its own word`);
    }
  });

  test('cases 9 and 56: a commit or a push inside a run goes through on that run\'s record; the same call in another run is refused', () => {
    for (const record of [usedLine('11-a', 'deploy'), keptLine('11-a', 'deploy'), usedLine('11-a', 'push', 'd1~d16e57~refs/heads/main:a11ce00')]) {
      for (const kind of ['commit', 'push']) {
        passes(verdict({ kind, held: record, runs: ['11-a', '12-b'] }), `a ${kind} inside the run over ${record}`);
        denied(verdict({ kind, held: record, runs: ['12-b'] }), `a ${kind} of another run over ${record}`);
      }
    }
  });

  test('a commit or a push inside a run the pass records takes nothing, so the judge locks no pass and writes none', async () => {
    for (const held of [usedLine('11-a', 'deploy'), text('ship', 'commit', 'push', keptLine('11-a', 'ship'))]) {
      const { facts, root } = chainFacts('ship', held);
      for (const kind of ['commit', 'push']) {
        const taking = await mods('ship-guard').shipGuardOf(facts, { kind, root, runsIn: () => ['11-a', '12-b'] });
        assert.strictEqual(taking, null, `a ${kind} inside the run over ${JSON.stringify(held)}`);
      }
    }
  });
});

describe('ship-guard: refused', () => {
  test('cases 19 and 42: with no word that covers it the call is refused, its line naming the call and ending with what opens it; an ask alone, or a deploy he ordered, covers nothing', () => {
    const tries = [
      ['commit', ''], ['commit', 'push'], ['commit', '1764331200000'], ['commit', 'ask new 5.1 commit - 1 Commit the 12 files?'], ['commit', 'deploy'],
      ['push', ''], ['push', 'commit'], ['push', 'ask new 5.1 push - 1 Push main?'], ['push', 'deploy'],
    ];
    for (const [kind, held] of tries) {
      const line = denied(verdict({ kind, held }), `a ${kind} over ${JSON.stringify(held)}`);
      assert.ok(line.startsWith(`ship-guard: BLOCKED this ${kind}: the owner has not asked for it.`), `the line names the ${kind}, got: ${line}`);
      assert.ok(line.trimEnd().endsWith(OPENS(kind)), `the refusal ends with opensLine('${kind}'), got: ${line}`);
    }
  });
});

describe('ship-guard: deployVerdict, a deploy event', () => {
  const RUN = '4242-Sun_Dec_20_09:14:03_2026';
  const BLOCKED = 'ship-guard: BLOCKED this deploy: the owner has not asked for it.';

  test('cases 33 and 42: with nothing that covers the deploy held the event is refused, no pass, an agent:ok ship, a ship with a no to its deploy and a ship that ended here included, its line the deploy\'s refusal ending with opensLine(\'deploy\')', () => {
    for (const held of [null, '', 'agent:ok /a', 'ship:no-deploy', text('ship', 'shipped /a'), text('commit', 'push'), 'ask new 7.1 deploy - 1 Deploy to production?']) {
      const line = denied(mods('ship-guard').deployVerdict({ held, runs: [RUN], root: '/a' }), `over ${JSON.stringify(held)}`);
      assert.ok(line.startsWith(BLOCKED), `the refusal's first words, got: ${line}`);
      assert.ok(line.trimEnd().endsWith(OPENS('deploy')), `the refusal ends with opensLine('deploy'), got: ${line}`);
    }
  });

  test('a session with no id is told the deploy runs from his own terminal, never that his word in chat opens it', () => {
    const line = denied(mods('ship-guard').deployVerdict({
      held: null, runs: [RUN], root: '/a', isSession: false,
    }), 'no session id');
    assert.ok(line.startsWith(BLOCKED), `the refusal's first words, got: ${line}`);
    assert.match(line, /his own terminal/, 'where it can run');
    assert.doesNotMatch(line, /opens it/, 'no promise of a word that opens it');
  });
});

describe('ship-guard: the owner\'s agent:ok', () => {
  test('case 21: a commit no word covers whose issues all carry agent:ok goes through; a push never does', () => {
    passes(verdict({ kind: 'commit', held: '', agentOk: true }), 'a commit over an empty pass');
    denied(verdict({ kind: 'push', held: '', agentOk: true }), 'a push over an empty pass with agentOk');
  });

  test("case 41: a Fixes issue gh cannot answer for keeps the commit refused, its line naming the issue and gh's reason in the one wording", async () => {
    const { facts, root } = chainFacts('ship', '');
    const issueViews = async (numbers) => new Map(numbers.map((n) => [n, { text: null, why: OFFLINE }]));
    const r = await mods('ship-guard').shipGuardOf(facts, {
      kind: 'commit', root, runsIn: () => ['7-a'], at: async () => 'c0ffee0', message: 'fix: a thing\n\nFixes #4\n', issueViews,
    });
    const lines = denied(r, 'a commit over an empty pass with #4 unread').split('\n');
    const unread = lines.indexOf(`ship-guard: could not read issue #4 (${OFFLINE}), so its agent:ok label could not be checked.`);
    const blocked = lines.findIndex((line) => line.startsWith('ship-guard: BLOCKED this commit:'));
    assert.ok(unread !== -1 && unread < blocked, `the unread line, then the refusal, got: ${lines.join('\n')}`);
    assert.strictEqual(lines.at(-1), OPENS('commit'), 'the refusal ends with opensLine(\'commit\')');
  });
});

describe('ship-guard: the repo\'s deploy script in a refusal while deploy is held', () => {
  const pushBy = (facts, root) => mods('ship-guard').shipGuardOf(facts, { kind: 'push', root, runsIn: () => ['7-a'] });

  test('a root package.json that does not parse is said in one line, in the place of the deploy\'s command, the refusal still ending with what opens it', async () => {
    const { facts, root } = chainFacts('ship', 'deploy');
    fs.writeFileSync(`${root}/package.json`, '{ "scripts": ');
    const lines = denied(await pushBy(facts, root), 'a push by hand over deploy').split('\n');
    assert.deepStrictEqual(lines.filter((line) => line.includes('package.json')), [`He did ask for the deploy, but the root package.json of ${root} does not parse as JSON, so no deploy can run until it does.`], `the one line, got: ${lines.join('\n')}`);
    assert.ok(!lines.some((line) => line.includes('npm run')), `no deploy command guessed, got: ${lines.join('\n')}`);
    assert.strictEqual(lines.at(-1), OPENS('push'), 'the refusal ends with opensLine(\'push\')');
  });

  test('cases 5 and 31: the repo\'s own deploy script is the one command named, never workkit ship deploy, which the same guard would refuse at that push; a repo with none, where no deploy can run, is told of no deploy', async () => {
    const table = [
      [{ scripts: { deploy: 'x', release: 'y' } }, '`npm run deploy`'], [{ scripts: { release: 'x' } }, '`npm run release`'], [{ scripts: { build: 'x' } }, null], [null, null],
    ];
    for (const [pkg, command] of table) {
      const { facts, root } = chainFacts('ship', 'deploy');
      if (pkg !== null) fs.writeFileSync(`${root}/package.json`, JSON.stringify(pkg));
      const lines = denied(await pushBy(facts, root), `a push by hand over deploy, ${JSON.stringify(pkg)}`).split('\n');
      const told = lines.filter((line) => line.startsWith('He did ask for the deploy'));
      const named = lines.join('\n').match(/`(?:npm run|workkit ship)[^`]*`/g) ?? [];
      assert.deepStrictEqual([told.length, named], command ? [1, [command]] : [0, []], `${JSON.stringify(pkg)}: the commands named, got: ${lines.join('\n')}`);
      assert.strictEqual(lines.at(-1), OPENS('push'), `${JSON.stringify(pkg)}: the refusal ends with opensLine('push')`);
    }
  });
});
