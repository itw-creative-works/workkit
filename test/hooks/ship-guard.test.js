// Tests for safety:ship-guard's shipGuardVerdict({ kind, held, root, cloud, agentOk, deployRun, at }) in
// hooks/mods/ship-guard.js: a commit or a push goes through with no pass, under a covering ship, on its own word, inside
// a deploy run under deploy or that run's record, or as a retry, and is refused otherwise, its refusal ending with
// opensLine; deployVerdict({ held, run, root, isSession }), a deploy event's; settleShipPass, one word for one call; shipGuardOf and a
// Fixes issue gh cannot answer for. The wiring, a real commit and push in git's own hooks (the refusal naming the repo's
// deploy script): test/scripts/githooks.test.js; a real `npm run deploy`: test/scripts/script-shell.test.js.

const assert = require('node:assert/strict');
const fs = require('fs');
const { describe, test } = require('../lib/harness');
const { mods, passFacts, chainFacts } = require('../lib/mods-inputs');
const {
  grantLines, isUnrecorded, USED_FIRST, OPENS,
} = require('../lib/ship-pass');
const { OFFLINE } = require('../lib/gh-stub-answers');

const verdict = ({
  kind = 'commit', held, root = '/a', cloud = false, agentOk = false, deployRun = null, at = 'c0ffee0',
}) => mods('ship-guard').shipGuardVerdict({
  kind, held, root, cloud, agentOk, deployRun, at,
});
const text = (...lines) => lines.join('\n');
/** The grants and asks a pass file holds, its records of used grants left out. */
const heldIn = (file) => grantLines(fs.readFileSync(file, 'utf8'));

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
  test('case 19: with no word that covers it the call is refused, its line naming the call, ship, the owner\'s message, and his yes to a question that asks for it; an ask alone covers nothing', () => {
    const tries = [
      ['commit', ''], ['commit', 'push'], ['commit', '1764331200000'], ['commit', 'ask new 5.1 commit - 1 Commit the 12 files?'],
      ['push', ''], ['push', 'commit'], ['push', 'ask new 5.1 push - 1 Push main?'],
    ];
    for (const [kind, held] of tries) {
      const line = denied(verdict({ kind, held }), `a ${kind} over ${JSON.stringify(held)}`);
      assert.match(line, new RegExp(`\\b${kind}\\b`), `the line names the ${kind}, got: ${line}`);
      assert.ok(line.trimEnd().endsWith(OPENS(kind)), `case 42: the refusal ends with opensLine('${kind}'), got: ${line}`);
    }
  });

  test('case 42: a commit or push refused while deploy is held ends with opensLine of its own word too', () => {
    for (const kind of ['commit', 'push']) {
      const line = denied(verdict({ kind, held: 'deploy' }), `a ${kind} by hand over deploy`);
      assert.ok(line.trimEnd().endsWith(OPENS(kind)), `the refusal ends with opensLine('${kind}'), got: ${line}`);
    }
  });
});

describe('ship-guard: deployVerdict, a deploy event', () => {
  const RUN = '4242-Sun Dec 20 09:14:03 2026';
  const BLOCKED = 'ship-guard: BLOCKED this deploy: the owner has not asked for it.';
  const deploy = (held, run = RUN) => mods('ship-guard').deployVerdict({ held, run, root: '/a' });

  test('a held deploy, the owner\'s ship over the repo, or the run\'s own used or kept record lets the event run', () => {
    for (const held of ['deploy', 'ship', text('ship', 'deploy'), text('ship', 'shipped /b'), `used deploy ${RUN}`, `kept deploy ${RUN}`]) {
      assert.strictEqual(deploy(held), null, `over ${JSON.stringify(held)}`);
    }
  });

  test('cases 33 and 42: with nothing that covers the deploy held the event is refused, no pass, an agent:ok ship, a ship with a no to its deploy and a ship that ended here included, its line the deploy\'s refusal ending with opensLine(\'deploy\')', () => {
    for (const held of [null, '', 'agent:ok /a', 'ship:no-deploy', text('ship', 'shipped /a'), text('commit', 'push'), 'ask new 7.1 deploy - 1 Deploy to production?']) {
      const line = denied(deploy(held), `over ${JSON.stringify(held)}`);
      assert.ok(line.startsWith(BLOCKED), `the refusal's first words, got: ${line}`);
      assert.ok(line.trimEnd().endsWith(OPENS('deploy')), `the refusal ends with opensLine('deploy'), got: ${line}`);
    }
  });

  test('a session with no id is told the deploy runs from his own terminal, never that his word in chat opens it', () => {
    const line = denied(mods('ship-guard').deployVerdict({ held: null, run: RUN, root: '/a', isSession: false }), 'no session id');
    assert.ok(line.startsWith(BLOCKED), `the refusal's first words, got: ${line}`);
    assert.match(line, /his own terminal/, 'where it can run');
    assert.doesNotMatch(line, /opens it/, 'no promise of a word that opens it');
  });

  test('case 34: an event of another run, with only the first run\'s record held, is refused', () => {
    for (const record of [`used deploy ${RUN}`, `kept deploy ${RUN}`]) {
      denied(deploy(record, '5151-Sun Dec 20 09:20:41 2026'), `another run over ${record}`);
    }
  });
});

describe('ship-guard: a held deploy', () => {
  // The id of the deploy run a case's call is made in.
  const RUN = 'run-a';

  test('cases 9 and 10: a deploy run\'s push goes through under deploy using nothing, a held push left held, under ship too, and after the ship here ended', () => {
    for (const held of ['deploy', text('push', 'deploy'), text('ship', 'push', 'deploy'), text('ship', 'shipped /a', 'deploy')]) {
      assert.strictEqual(verdict({ kind: 'push', held, deployRun: RUN }), null, `a deploy run's push over ${JSON.stringify(held)}`);
    }
  });

  test('a commit a deploy run makes, as a release script\'s npm version does, goes through under deploy as its push does, a held commit left held, under ship too', () => {
    for (const held of ['deploy', text('commit', 'deploy'), text('ship', 'commit', 'deploy'), text('ship', 'shipped /a', 'deploy')]) {
      assert.strictEqual(verdict({ kind: 'commit', held, deployRun: RUN }), null, `a deploy run's commit over ${JSON.stringify(held)}`);
    }
  });

  test('case 9: a deploy run\'s commit or push with no deploy held, and a commit outside a deploy run under deploy alone, are refused', () => {
    for (const [kind, held, deployRun] of [
      ['commit', '', RUN], ['push', '', RUN], ['push', 'ask new 7.1 deploy - 1 Deploy to production?', RUN], ['commit', 'deploy', null],
    ]) {
      denied(verdict({ kind, held, deployRun }), `a ${deployRun ? 'deploy run\'s' : 'hand'} ${kind} over ${JSON.stringify(held)}`);
    }
  });

  test('case 9: the deploy run A took covers run A\'s later calls alone, used or kept: a commit or push of run B is refused', () => {
    for (const record of [`used deploy ${RUN}`, `kept deploy ${RUN}`]) {
      for (const kind of ['commit', 'push']) {
        assert.strictEqual(verdict({ kind, held: record, deployRun: RUN }), null, `run A's ${kind} over ${record}`);
        denied(verdict({ kind, held: record, deployRun: 'run-b' }), `run B's ${kind} over ${record}`);
      }
    }
  });
});

describe('ship-guard: a commit whose grant was used and that did not land', () => {
  const used = 'used commit /w/my repo c0ffee1';
  const retry = (over = {}) => verdict({ held: used, root: '/w/my repo', at: 'c0ffee1', ...over });

  test('case 14: at the HEAD its used line names it goes through again, using nothing', () => {
    assert.strictEqual(retry(), null);
  });

  test('case 14: at another HEAD, in another repo, or under a push\'s used line, it is refused', () => {
    denied(retry({ at: 'c0ffee2' }), 'a HEAD that moved');
    denied(retry({ root: '/w/my' }), 'another repo');
    denied(retry({ held: used.replace('commit', 'push') }), 'a push\'s used line');
  });

  test('case 14: the same HEAD again passes and uses nothing, while its word is held, under ship too; an ask of it open, the retry clears the ask alone', () => {
    for (const held of [text(used, 'commit'), text(used, 'ship', 'commit')]) {
      assert.strictEqual(retry({ held }), null, `a retry over ${JSON.stringify(held)}`);
    }
    assert.deepStrictEqual(retry({ held: text(used, 'commit', 'ask new 5.1 commit - 1 Commit the 12 files?') }), { retry: true }, 'a retry with an ask of it open');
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

  test('a spend whose editMarker rejects: the one refusal of a grant that could not be recorded, naming the commit', async () => {
    const { facts } = passFacts({ text: 'commit', writeFails: true });
    const line = denied(await settle(facts, '/w/repo', { spend: true }), 'a spend over a pass that cannot be written');
    assert.ok(isUnrecorded(line, 'ship-guard', 'commit'), `the one unrecorded refusal, got: ${line}`);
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
      assert.deepStrictEqual(heldIn(file), ['ship'], `the ${kind} line spent`);
      fs.writeFileSync(file, text('ship', `shipped ${root}`));
      denied(await guardOf(facts, kind, root), `a later ${kind} once the ship ended`);
    }
  });

  test('case 58: a call clears its word\'s open ask and no other, under its own word and under ship, its word held or not; one refused for no word left clears none', async () => {
    const asks = { commit: 'ask new 5.1 commit - 1 Commit the 12 files?', push: 'ask new 6.1 push - 1 Push main?' };
    for (const [kind, other] of [['commit', 'push'], ['push', 'commit']]) {
      for (const [held, left] of [[kind, ''], ['ship', 'ship'], [text('ship', kind), 'ship']]) {
        const { facts, file, root } = chainFacts('ship', text(held, asks[kind], asks[other]));
        assert.strictEqual(await settle(facts, kind, root, await guardOf(facts, kind, root)), null, `the ${kind} over ${JSON.stringify(held)}`);
        assert.deepStrictEqual(heldIn(file), [left, asks[other]].filter(Boolean), `the pass after the ${kind} over ${JSON.stringify(held)}`);
      }
      const { facts, file, root } = chainFacts('ship', asks[kind]);
      assert.match(denied(await settle(facts, kind, root, { spend: true }), `a ${kind} whose word is gone`), USED_FIRST);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), asks[kind], `the ${kind} ask still waits`);
    }
  });

  test('a call under ship with no line of its word and no ask of it passes and writes nothing', async () => {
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

  test("case 41: a Fixes issue gh cannot answer for keeps the commit refused, its line naming the issue and gh's reason in the one wording", async () => {
    const { facts, root } = chainFacts('ship', '');
    const issueViews = async (numbers) => new Map(numbers.map((n) => [n, { text: null, why: OFFLINE }]));
    const r = await mods('ship-guard').shipGuardOf(facts, {
      kind: 'commit', root, at: () => 'c0ffee0', message: 'fix: a thing\n\nFixes #4\n', issueViews,
    });
    const lines = denied(r, 'a commit over an empty pass with #4 unread').split('\n');
    const unread = lines.indexOf(`ship-guard: could not read issue #4 (${OFFLINE}), so its agent:ok label could not be checked.`);
    const blocked = lines.findIndex((line) => line.startsWith('ship-guard: BLOCKED this commit:'));
    assert.ok(unread !== -1 && unread < blocked, `the unread line, then the refusal, got: ${lines.join('\n')}`);
    assert.strictEqual(lines.at(-1), OPENS('commit'), 'the refusal ends with opensLine(\'commit\')');
  });
});

describe('ship-guard: the repo\'s deploy script in a refusal while deploy is held', () => {
  test('a root package.json that does not parse is said in one line, in the place of the deploy\'s command, the refusal still ending with what opens it', async () => {
    const { facts, root } = chainFacts('ship', 'deploy');
    fs.writeFileSync(`${root}/package.json`, '{ "scripts": ');
    const lines = denied(await mods('ship-guard').shipGuardOf(facts, { kind: 'push', root }), 'a push by hand over deploy').split('\n');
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
      const lines = denied(await mods('ship-guard').shipGuardOf(facts, { kind: 'push', root }), `a push by hand over deploy, ${JSON.stringify(pkg)}`).split('\n');
      const told = lines.filter((line) => line.startsWith('He did ask for the deploy'));
      const named = lines.join('\n').match(/`(?:npm run|workkit ship)[^`]*`/g) ?? [];
      assert.deepStrictEqual([told.length, named], command ? [1, [command]] : [0, []], `${JSON.stringify(pkg)}: the commands named, got: ${lines.join('\n')}`);
      assert.strictEqual(lines.at(-1), OPENS('push'), `${JSON.stringify(pkg)}: the refusal ends with opensLine('push')`);
    }
  });
});
