// Tests for safety:ship-guard's shipGuardVerdict({ kind, held, root, cloud, agentOk }) in hooks/mods/ship-guard.js:
// a commit or a push goes through with no pass file, under a ship that covers its repo, or on its own one-time word,
// and is refused otherwise; a commit the owner's agent:ok covers is granted. settleShipPass: a spend lets its call
// through only when its own edit used the word up, and a ship-covered call uses a held line of its word up too,
// never refused for finding none; shipGuardOf keeps the deny for a Fixes issue gh cannot
// answer for, naming gh's reason. The wiring, a real commit and push in git's own hooks:
// test/scripts/githooks.test.js.

const assert = require('node:assert/strict');
const fs = require('fs');
const { describe, test } = require('../lib/harness');
const { mods, passFacts, chainFacts } = require('../lib/mods-inputs');
const { NOT_WRITTEN, USED_FIRST } = require('../lib/ship-pass');
const { OFFLINE } = require('../lib/gh-stub-answers');

const verdict = ({
  kind = 'commit', held, root = '/a', cloud = false, agentOk = false,
}) => mods('ship-guard').shipGuardVerdict({
  kind, held, root, cloud, agentOk,
});
const text = (...lines) => lines.join('\n');

// The refusal's line, after a check that the verdict is `{ deny }` and nothing else.
const denied = (r, what) => {
  assert.deepStrictEqual(Object.keys(r ?? {}), ['deny'], `${what}: the verdict is { deny }, got ${JSON.stringify(r)}`);
  assert.strictEqual(typeof r.deny, 'string', `${what}: the line is text`);
  return r.deny;
};

describe('ship-guard: through', () => {
  test('case 17: held null, no pass file or no session id, lets a commit and a push through', () => {
    for (const kind of ['commit', 'push']) assert.strictEqual(verdict({ kind, held: null }), null, `a ${kind} with no pass`);
  });

  test('case 18: ship lets either kind through, spending a held line of its word, unless a shipped line names the repo; the call\'s own word is spent', () => {
    for (const kind of ['commit', 'push']) {
      assert.strictEqual(verdict({ kind, held: 'ship' }), null, `a ${kind} under ship`);
      assert.deepStrictEqual(verdict({ kind, held: text('ship', kind) }), { spend: true, ship: true }, `a ${kind} under ship and ${kind}: ship covers it, its word spent`);
      denied(verdict({ kind, held: text('ship', 'shipped /a'), root: '/a' }), `a ${kind} at /a after its ship ended`);
      assert.strictEqual(verdict({ kind, held: text('ship', 'shipped /a'), root: '/b' }), null, `a ${kind} at /b, whose ship goes on`);
      assert.deepStrictEqual(verdict({ kind, held: kind }), { spend: true }, `a ${kind} under its own word`);
    }
  });

  test('case 20: in a cloud session nothing is judged, whatever is held', () => {
    for (const kind of ['commit', 'push']) {
      for (const held of [null, '', 'push', 'commit', '1764331200000', text('ship', 'shipped /a')]) {
        assert.strictEqual(verdict({ kind, held, cloud: true }), null, `a cloud ${kind} over ${JSON.stringify(held)}`);
      }
    }
  });
});

describe('ship-guard: refused', () => {
  test('case 19: with no word that covers it the call is refused, its line naming the call, ship and the owner\'s message', () => {
    const tries = [
      ['commit', ''], ['commit', 'push'], ['commit', '1764331200000'],
      ['push', ''], ['push', 'commit'],
    ];
    for (const [kind, held] of tries) {
      const line = denied(verdict({ kind, held }), `a ${kind} over ${JSON.stringify(held)}`);
      assert.match(line, new RegExp(`\\b${kind}\\b`), `the line names the ${kind}, got: ${line}`);
      assert.match(line, /\bship\b/, `the line names ship, got: ${line}`);
      assert.match(line, /owner/i, `the line points at the owner's own message, got: ${line}`);
    assert.match(line, /message/i, `the line points at the owner's own message, got: ${line}`);
    }
  });
});

describe('ship-guard: settleShipPass, one word for one call', () => {
  const settle = (g, root, verdict) => mods('ship-guard').settleShipPass(g, 'commit', root, verdict);

  test('a spend with no pass file left at the settle: the deny that another call used the word', async () => {
    const { facts, root } = chainFacts('ship', null);
    const line = denied(await settle(facts, root, { spend: true }), 'a spend over no pass file');
    assert.match(line, USED_FIRST, `the line says another call used the word, got: ${line}`);
  });

  test('a grant over a pass already holding ship, twice: both let through', async () => {
    const { facts, root } = chainFacts('ship', 'ship');
    assert.strictEqual(await settle(facts, root, { grant: true }), null, 'the first grant');
    assert.strictEqual(await settle(facts, root, { grant: true }), null, 'the second grant, its edit writing nothing');
  });

  test('a spend whose editMarker rejects: the deny that the pass could not be written', async () => {
    const { facts } = passFacts({ text: 'commit', writeFails: true });
    const line = denied(await settle(facts, '/w/repo', { spend: true }), 'a spend over a pass that cannot be written');
    assert.match(line, NOT_WRITTEN, `the line says the pass could not be written, got: ${line}`);
  });
});

describe('ship-guard: a ship-covered call uses its own word up too', () => {
  const noIssues = async () => new Map();
  const guardOf = (g, kind, root) => mods('ship-guard').shipGuardOf(g, { kind, root, issueViews: noIssues });
  const settle = (g, kind, root, v) => mods('ship-guard').settleShipPass(g, kind, root, v);

  test('a call under ship with its word held removes that line, so a later one after shipped <root> is refused', async () => {
    for (const kind of ['commit', 'push']) {
      const { facts, file, root } = chainFacts('ship', text('ship', kind));
      assert.strictEqual(await settle(facts, kind, root, await guardOf(facts, kind, root)), null, `the ${kind} under ship`);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'ship', `the ${kind} line spent`);
      fs.writeFileSync(file, text('ship', `shipped ${root}`));
      denied(await guardOf(facts, kind, root), `a later ${kind} once the ship ended`);
    }
  });

  test('a call under ship with no line of its word passes and writes nothing', async () => {
    for (const kind of ['commit', 'push']) {
      const { facts, edits } = passFacts({ text: 'ship', writeFails: true });
      assert.strictEqual(await settle(facts, kind, '/w/repo', verdict({ kind, held: 'ship', root: '/w/repo' })), null, `the ${kind} under ship`);
      assert.strictEqual(edits.length, 0, `the ${kind} edits no pass`);
    }
  });

  test('a ship-covered spend over a pass that cannot be written passes, saying the word is still held', async () => {
    const { facts } = passFacts({ text: text('ship', 'commit'), writeFails: true });
    const out = await settle(facts, 'commit', '/w/repo', { spend: true, ship: true });
    assert.strictEqual(out?.deny, undefined, `no deny, got: ${out?.deny}`);
    assert.match(out?.context ?? '', /still held/, `the notice names the held word, got: ${out?.context}`);
  });

  test('a ship-covered spend whose line another call took first still passes', async () => {
    const { facts, file, root } = chainFacts('ship', 'ship');
    assert.strictEqual(await settle(facts, 'commit', root, { spend: true, ship: true }), null, 'the commit under ship');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'ship', 'the pass as it was');
  });
});

describe('ship-guard: the owner\'s agent:ok', () => {
  test('case 21: a commit no word covers whose issues all carry agent:ok is granted; a push never is', () => {
    assert.deepStrictEqual(verdict({ kind: 'commit', held: '', agentOk: true }), { grant: true }, 'a commit over an empty pass');
    denied(verdict({ kind: 'push', held: '', agentOk: true }), 'a push over an empty pass with agentOk');
  });

  test("a Fixes issue gh cannot answer for keeps the commit refused, its line naming gh's reason", async () => {
    const { facts, root } = chainFacts('ship', '');
    const issueViews = async (numbers) => new Map(numbers.map((n) => [n, { text: null, why: OFFLINE }]));
    const r = await mods('ship-guard').shipGuardOf(facts, { kind: 'commit', root, message: 'fix: a thing\n\nFixes #4\n', issueViews });
    const lines = denied(r, 'a commit over an empty pass with #4 unread').split('\n');
    assert.strictEqual(lines.pop(), `ship-guard: could not read issue #4 (${OFFLINE}), so its agent:ok label could not be checked.`, `the last line, got: ${lines}`);
  });
});
