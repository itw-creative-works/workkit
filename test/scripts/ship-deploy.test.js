// Tests for workflow/ship/deploy.js through the ship program (`workkit ship deploy`, and a bare `workkit ship`, which
// runs through the repo's last stage): after every stage before it, a real `npm run` of the repo's deploy script (its
// root package.json's deploy, else its release: deployName), between the beforeDeploy and afterDeploy hooks; and the
// owner's yes to a deploy, a `deploy` line in the session's ship pass, or his `ship`: the stage takes a `deploy` before
// its script runs, gives it back when the script fails, and covers the script's own push, WORKKIT_HOOKS_OFF=1 or not.
// Each script but the pushing one runs mark.js, which appends its name to the order file the hooks append to.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  KIT, mkShipWorld, ship, orderOf, dirty, noting, rootOf, headOf, originHas,
} = require('../lib/ship-world');
const {
  passFile, plantPass, heldLines, recordLines, usedLine, recordOf, outerRun, OPENS,
} = require('../lib/ship-pass');
const { mods } = require('../lib/mods-inputs');
const { spawnSync } = require('../lib/platform');
const {
  npm, wiredNpmEnv, wireShell, skipWithoutWrapper,
} = require('../lib/script-shell');
const { answered, passesOf } = require('../lib/asks-world');

const MARKS = ['deploy', 'release', 'beforeDeploy', 'afterDeploy', 'later', 'afterShip'];

/** `ship deploy` in a world whose package.json `scripts` are mark.js calls (name to its arguments), the hooks `hooks`, its pass holding ship and deploy. */
const deployShip = (scripts, hooks = noting('beforeDeploy', 'afterDeploy', 'afterShip')) => {
  const w = mkShipWorld({
    scripts: Object.fromEntries(Object.entries(scripts).map(([name, args]) => [name, `node mark.js ${args}`])),
    hooks,
    pass: ['ship', 'deploy'],
  });
  dirty(w);
  return { w, ...ship(w, 'deploy') };
};

/**
 * That the ship refused `stage` before any write: its line naming the stage, then the sentence naming the word
 * that opens it (case 42).
 */
const refusedFor = (all, stage, word) => {
  const head = new RegExp(`^ship: the owner's word does not cover ${stage}\\b`, 'm').exec(all);
  assert.ok(head, `the line naming ${stage}, got: ${all}`);
  assert.ok(all.slice(head.index).includes(OPENS(word)), `the refusal ends with opensLine('${word}'), got: ${all}`);
};

describe('ship deploy: which script', () => {
  test('scripts.deploy wins over scripts.release: deploy runs between its hooks, its output passed through; exit 0', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy', release: 'release' });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.ok(all.includes('marked deploy'), `the script's output shows, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['beforeDeploy', 'deploy', 'afterDeploy', 'afterShip'], 'the deploy script alone, between its hooks');
  });

  test('only scripts.release: release runs between the deploy hooks; exit 0', () => {
    const { w, code, all } = deployShip({ release: 'release' });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['beforeDeploy', 'release', 'afterDeploy', 'afterShip'], 'the release script, between the hooks');
  });

  test('neither script: the deploy writes nothing and fires neither hook; exit 0', () => {
    const { w, code, all } = deployShip({});
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['afterShip'], 'no script and no deploy hook ran');
  });

  test('deployName reads a root package.json\'s text: deploy where it has scripts.deploy, else release, else null; a text that is no JSON is UNPARSED', () => {
    const { deployName, UNPARSED } = mods('stages');
    const pkg = (scripts) => JSON.stringify({ name: 'fixture', scripts });
    assert.strictEqual(deployName(pkg({ deploy: 'x', release: 'y' })), 'deploy', 'both');
    assert.strictEqual(deployName(pkg({ release: 'y', test: 'z' })), 'release', 'release alone');
    assert.strictEqual(deployName(pkg({ test: 'z' })), null, 'neither');
    assert.strictEqual(deployName(JSON.stringify({ name: 'fixture' })), null, 'no scripts');
    assert.strictEqual(deployName('{ "name": '), UNPARSED, 'a text that is no JSON');
  });
});

describe('ship deploy: the owner\'s yes to a deploy alone', () => {
  /** `ship deploy` with no version and nothing left to commit, the session's ship pass holding `words` (a function of the world, or the words). */
  const deployOn = (words, { prepare = () => {}, script = 'deploy', ...opts } = {}) => {
    const w = mkShipWorld({ scripts: { deploy: `node mark.js ${script}` }, pass: [], ...opts });
    prepare(w);
    plantPass(w, ...(typeof words === 'function' ? words(w) : words));
    return { w, ...ship(w, 'deploy', [], { input: '' }) };
  };
  const shipped = (w) => `shipped ${rootOf(w)}`;

  test('case 50: after a finished ship a held deploy runs the deploy, and is used up; the ended ship stays ended', () => {
    const { w, code, all } = deployOn((g) => ['ship', shipped(g), 'deploy']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'deploy'), ['deploy'], 'the deploy ran');
    assert.deepStrictEqual(heldLines(w), ['ship', shipped(w)], 'the deploy used up');
  });

  test('case 12: a deploy script that pushes ends 0 on a deploy grant alone, whatever the script\'s name, and uses it up', () => {
    for (const name of ['deploy', 'release']) {
      const { w, code, all } = deployOn(['deploy'], {
        scripts: { [name]: 'git push -q origin HEAD:refs/heads/live' },
        prepare: (g) => g.git('config', 'core.hooksPath', path.join(KIT, 'workflow', 'githooks')),
      });
      assert.strictEqual(code, 0, `${name}: exit 0, got: ${all}`);
      assert.strictEqual(originHas(w, 'live'), headOf(w), `${name}: the deploy branch is HEAD on origin`);
      assert.deepStrictEqual(heldLines(w), [], `${name}: the deploy used up`);
    }
  });

  test('case 50: a held deploy covers no push: an unpushed commit stops the run before any write, naming push', () => {
    const { w, code, all } = deployOn(['deploy'], {
      prepare: (g) => { dirty(g); g.git('add', '-A'); g.git('commit', '-q', '-m', 'docs: note'); },
    });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    refusedFor(all, 'push', 'push');
    assert.deepStrictEqual([orderOf(w, 'deploy'), heldLines(w)], [[], ['deploy']], 'nothing ran, the grant kept');
  });

  test('case 50: a held deploy covers no publish: a version npm lacks stops the run naming publish, one npm has does not', () => {
    const lacks = deployOn(['deploy'], { publishable: true });
    assert.strictEqual(lacks.code, 1, `exit 1, got: ${lacks.all}`);
    refusedFor(lacks.all, 'publish', 'ship');
    assert.deepStrictEqual(orderOf(lacks.w, 'deploy', 'publish'), [], 'nothing ran');
    const has = deployOn(['deploy'], { publishable: true, taken: ['fixture@1.1.0'] });
    assert.strictEqual(has.code, 0, `exit 0, got: ${has.all}`);
    assert.deepStrictEqual(orderOf(has.w, 'deploy', 'publish'), ['deploy'], 'the deploy alone ran');
  });

  test('a Claude session in a repo not opted in: workkit ship deploy deploys nothing and writes nothing, no word held or deploy held, naming the opt-in', () => {
    const optOut = (g) => {
      g.write('.workkit/settings.json', '{ "enabled": false }\n');
      g.git('add', '-A');
      g.git('commit', '-q', '-m', 'chore: opt out');
      g.git('push', '-q', 'origin', 'main');
    };
    for (const words of [[], ['deploy']]) {
      const { w, code, all } = deployOn(words, { prepare: optOut });
      assert.strictEqual(code, 1, `${words}: exit 1, got: ${all}`);
      assert.ok(all.includes('is not a participating repo, so nothing was shipped; `workkit enable` joins it'), `${words}: the line naming the opt-in, got: ${all}`);
      assert.deepStrictEqual([orderOf(w, 'deploy'), heldLines(w)], [[], words], `${words}: the deploy never ran, the pass as it was`);
    }
  });

  test('case 42: with no word that covers it the deploy is refused, its refusal ending with opensLine(\'deploy\'); a question waiting for his answer covers nothing', () => {
    for (const words of [['commit', 'push'], ['ask new 7.1 deploy - 1 Deploy to production?']]) {
      const { w, code, all } = deployOn(words);
      assert.strictEqual(code, 1, `exit 1, got: ${all}`);
      refusedFor(all, 'deploy', 'deploy');
      assert.deepStrictEqual(orderOf(w, 'deploy'), [], 'the deploy never ran');
    }
  });

  test('a session with no id: ship deploy is refused before any write, naming the publish stage and his own terminal, never a word in chat that opens it', () => {
    const w = mkShipWorld({ scripts: { deploy: 'node mark.js deploy' }, pass: ['deploy'] });
    const { code, all } = ship(w, 'deploy', [], { input: '', env: { CLAUDE_CODE_SESSION_ID: '' } });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: the owner's word does not cover deploy\b.*`workkit ship publish`.*his own terminal/m, 'the refusal');
    assert.doesNotMatch(all, /opens it|ask him in chat/, 'no promise of a word that opens it');
    assert.deepStrictEqual(orderOf(w, 'deploy'), [], 'the deploy never ran');
  });

  test('the owner\'s ship alone covers the deploy stage: ship deploy runs the deploy, the run marked kept, and the ship ends', () => {
    const { w, code, all } = deployOn(['ship']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'deploy'), ['deploy'], 'the deploy ran');
    assert.deepStrictEqual(heldLines(w), ['ship', shipped(w)], 'the ship ended');
    assert.deepStrictEqual(recordLines(w).map((line) => recordOf(line).kind), ['kept'], `the run took nothing, got: ${recordLines(w)}`);
  });

  test('WORKKIT_HOOKS_OFF=1 in a Claude session: the deploy\'s word is still checked before any write, so ship deploy with no pass file is refused, and with deploy held it runs', () => {
    const OFF = { input: '', env: { WORKKIT_HOOKS_OFF: '1' } };
    const refused = mkShipWorld({ scripts: { deploy: 'node mark.js deploy' }, pass: null });
    const res = ship(refused, 'deploy', [], OFF);
    assert.strictEqual(res.code, 1, `exit 1, got: ${res.all}`);
    refusedFor(res.all, 'deploy', 'deploy');
    assert.deepStrictEqual([orderOf(refused, 'deploy'), fs.existsSync(passFile(refused))], [[], false], 'the deploy never ran, no pass made');

    const held = mkShipWorld({ scripts: { deploy: 'node mark.js deploy' }, pass: ['deploy'] });
    const ran = ship(held, 'deploy', [], OFF);
    assert.strictEqual(ran.code, 0, `exit 0, got: ${ran.all}`);
    assert.deepStrictEqual([orderOf(held, 'deploy'), heldLines(held)], [['deploy'], []], 'the deploy ran on its grant and used it up');
  });
});

describe('ship deploy: on what his "deploy" opened, the whole process', () => {
  // A deploy script that notes `deploy <the words it was handed>`.
  const NOTES_JS = "require('fs').appendFileSync(process.env.WORKKIT_CASE_SHIP_ORDER, `${['deploy', ...process.argv.slice(2)].join(' ')}\\n`);\n";
  /** A world whose ship pass is the one his "deploy it" leaves, its package.json `scripts` naming that script unless given. */
  const deployWorld = async (scripts = { deploy: 'node notes.js' }) => {
    const w = mkShipWorld({ scripts, files: { 'notes.js': NOTES_JS }, pass: [] });
    plantPass(w, (await answered(passesOf(), 'deploy it')).passes.ship);
    return w;
  };
  /** A commit of `rel` made with no session, so no hook judges it. */
  const commits = (w, rel) => {
    dirty(w, rel);
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'docs: add a note');
  };
  const ended = (w) => ['ship:no-deploy', `shipped ${rootOf(w)}`];

  test('case 9: a commit origin lacks is pushed, then the deploy runs; exit 0, and that repo\'s next push is refused', async () => {
    const w = await deployWorld();
    w.git('config', 'core.hooksPath', path.join(KIT, 'workflow', 'githooks'));
    commits(w, 'sub/first.md');
    const { code, all } = ship(w, 'deploy', [], { input: '' });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const pushed = headOf(w);
    assert.deepStrictEqual([originHas(w, 'main'), orderOf(w, 'deploy')], [pushed, ['deploy']], 'the commit is on origin, the deploy ran');

    commits(w, 'sub/second.md');
    const next = spawnSync('git', ['push', '-q', 'origin', 'main'], { cwd: w.repo, env: w.env, encoding: 'utf8' });
    assert.notStrictEqual(next.status, 0, `the next push is refused, got: ${next.stderr}`);
    assert.ok(next.stderr.includes(OPENS('push')), `naming what opens a push, got: ${next.stderr}`);
    assert.strictEqual(originHas(w, 'main'), pushed, 'origin holds the shipped commit alone');
  });

  test('case 10: work not committed is committed first with its message; in a repo with no deploy script every step before the deploy is done, and no deploy is left held', async () => {
    for (const [scripts, deploys] of [[undefined, ['deploy']], [{}, []]]) {
      const w = await deployWorld(scripts);
      const before = headOf(w);
      dirty(w);
      const { code, all } = ship(w, 'deploy');
      const label = scripts ? 'no deploy script' : 'a deploy script';
      assert.strictEqual(code, 0, `${label}: exit 0, got: ${all}`);
      assert.notStrictEqual(headOf(w), before, `${label}: the work was committed`);
      assert.deepStrictEqual([originHas(w, 'main'), orderOf(w, 'deploy')], [headOf(w), deploys], `${label}: pushed, then what the repo has to deploy`);
      assert.deepStrictEqual(heldLines(w), ended(w), `${label}: the ship ended, the deploy used up`);
    }
  });

  test('case 11: after a ship publish that ended 0, npm run deploy with a flag runs on the same word, its script handed the flag, and a second one is refused', { skip: skipWithoutWrapper() }, async () => {
    const w = await deployWorld();
    dirty(w);
    const published = ship(w, 'publish');
    assert.strictEqual(published.code, 0, `the ship to publish exits 0, got: ${published.all}`);
    assert.deepStrictEqual([originHas(w, 'main'), orderOf(w, 'deploy')], [headOf(w), []], 'pushed, and nothing deployed yet');

    const byHand = () => npm({ env: wiredNpmEnv(w) }, w.repo, ['run', 'deploy', '--', '--target=web'], wireShell(w.workflowHome));
    const deployed = byHand();
    assert.strictEqual(deployed.code, 0, `the deploy by hand exits 0, got: ${deployed.out} ${deployed.err}`);
    const again = byHand();
    assert.strictEqual(again.code, 1, `a second one is refused, got: ${again.out} ${again.err}`);
    assert.deepStrictEqual(orderOf(w, 'deploy'), ['deploy --target=web'], 'one deploy ran, handed the flag');
  });
});

describe('ship: bare ship runs through the repo\'s last stage', () => {
  test('a repo with a deploy script: bare ship under the owner\'s ship runs every stage through the deploy, between its hooks, then afterShip', () => {
    const w = mkShipWorld({ scripts: { deploy: 'node mark.js deploy' }, hooks: noting('beforeDeploy', 'afterDeploy', 'afterShip') });
    dirty(w);
    const { code, all } = ship(w, null, ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['beforeDeploy', 'deploy', 'afterDeploy', 'afterShip'], 'the deploy ran last, then afterShip');
    assert.strictEqual(originHas(w, 'main'), headOf(w), 'the work commit was pushed first');
  });

  test('his ship with a no to its deploy: bare ship is refused before any write, naming deploy, and ship publish runs every stage before it and ends that ship', () => {
    const world = () => {
      const w = mkShipWorld({ scripts: { deploy: 'node mark.js deploy' }, hooks: noting('beforeDeploy', 'afterDeploy', 'afterShip'), pass: ['ship:no-deploy'] });
      dirty(w);
      return w;
    };
    const refused = world();
    const before = headOf(refused);
    const res = ship(refused, null, ['--close', '5']);
    assert.strictEqual(res.code, 1, `exit 1, got: ${res.all}`);
    refusedFor(res.all, 'deploy', 'deploy');
    assert.ok(res.all.includes('`workkit ship publish`') && !res.all.includes('ask him in chat'), `the call his word does cover, and no word to ask him again, got: ${res.all}`);
    assert.deepStrictEqual([headOf(refused), orderOf(refused, ...MARKS)], [before, []], 'nothing committed, no deploy and no hook ran');

    const published = world();
    const ran = ship(published, 'publish', ['--close', '5']);
    assert.strictEqual(ran.code, 0, `exit 0, got: ${ran.all}`);
    assert.deepStrictEqual(orderOf(published, ...MARKS), ['afterShip'], 'no deploy and no deploy hook ran');
    assert.strictEqual(originHas(published, 'main'), headOf(published), 'the work commit was pushed');
    assert.deepStrictEqual(heldLines(published), ['ship:no-deploy', `shipped ${rootOf(published)}`], 'the ship ended');
  });

  test('a repo with no deploy script: bare ship ends at publish, no deploy hook fired, exit 0', () => {
    const w = mkShipWorld({ hooks: noting('beforeDeploy', 'afterDeploy', 'afterShip') });
    dirty(w);
    const { code, all } = ship(w, null, ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['afterShip'], 'no deploy and no deploy hook ran');
    assert.strictEqual(originHas(w, 'main'), headOf(w), 'the work commit was pushed');
  });
});

describe('ship deploy: the stage takes the grant, and a failed script gives it back', () => {
  // A deploy script that notes `deploy <WORKKIT_RUN>` and exits WORKKIT_CASE_DEPLOY_CODE, 0 unless set.
  const DEPLOY_JS = [
    "require('fs').appendFileSync(process.env.WORKKIT_CASE_SHIP_ORDER, `deploy ${process.env.WORKKIT_RUN}\\n`);",
    'process.exit(Number(process.env.WORKKIT_CASE_DEPLOY_CODE || 0));',
  ].join('\n');
  const deployWorld = (hooks) => {
    const w = mkShipWorld({
      scripts: { deploy: 'node deploy.js' }, files: { 'deploy.js': `${DEPLOY_JS}\n` }, pass: [], hooks,
    });
    plantPass(w, 'deploy');
    return w;
  };
  const runDeploy = (w, code = '0') => ship(w, 'deploy', [], { input: '', env: { WORKKIT_CASE_DEPLOY_CODE: code } });
  // The outermost run the last deploy script stood in, the stage's.
  const lastRun = (w) => outerRun(orderOf(w, 'deploy').at(-1).slice('deploy '.length));

  test('case 21: a deploy script that ends 3 holds deploy again, and the rerun takes it, its record naming the run its script saw', () => {
    const w = deployWorld();
    const failed = runDeploy(w, '3');
    assert.strictEqual(failed.code, 1, `exit 1, got: ${failed.all}`);
    assert.deepStrictEqual(heldLines(w), ['deploy'], 'the grant given back');
    const rerun = runDeploy(w);
    assert.strictEqual(rerun.code, 0, `the rerun exits 0, got: ${rerun.all}`);
    assert.deepStrictEqual(heldLines(w), [], 'the rerun took the grant');
    assert.ok(recordLines(w).includes(usedLine(lastRun(w), 'deploy')), `the rerun's record, got: ${recordLines(w)}`);
  });

  test('case 21: a deploy script that ends 0 and an afterDeploy hook that fails: exit 1, and the grant stays taken', () => {
    const w = deployWorld(() => ({ afterDeploy: ['exit 4'] }));
    const { code, all } = runDeploy(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.deepStrictEqual(heldLines(w), [], 'the grant stays taken');
    assert.ok(recordLines(w).includes(usedLine(lastRun(w), 'deploy')), `the run's record, got: ${recordLines(w)}`);
  });
});

describe('ship deploy: failures', () => {
  test('the script failing: exit 1, no afterDeploy and no afterShip', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy 3' });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['beforeDeploy', 'deploy'], 'the script ran, no hook after it');
  });

  test('a beforeDeploy hook exiting 1: the script never runs, its line, exit 1', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy' }, (g) => ({ beforeDeploy: ['exit 1'], afterDeploy: [g.note('afterDeploy')] }));
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: a beforeDeploy hook failed; nothing was \S/m, 'the before-hook line');
    assert.deepStrictEqual(orderOf(w, ...MARKS), [], 'neither the script nor an afterDeploy hook ran');
  });

  test('the deploy passing and an afterDeploy hook failing: the deploy stands, its line, exit 1, the later hooks never run', () => {
    const { w, code, all } = deployShip({ deploy: 'deploy' }, (g) => ({ afterDeploy: ['exit 4', g.note('later')], afterShip: [g.note('afterShip')] }));
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: .+ stands; an afterDeploy hook failed$/m, 'the after-hook line');
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['deploy'], 'the deploy ran; the hook after the failure and afterShip did not');
  });
});
