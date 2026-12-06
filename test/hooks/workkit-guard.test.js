// Tests for safety:workkit-guard's entry, workkitGuardGuard(facts) in hooks/mods/workkit-guard.js, over a real
// scratch git repo and a real io: git finds the repo from the nearest folder that is there, so a path whose
// folders are not made yet and a linked spelling of the repo are judged; the machine folder never is. Last, the
// kit's log names held to the tables that make them. The wiring through the hooks module and the opt-in gate is
// test/mods/guards-workkit-guard.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('../lib/harness');
const { homeEnv, spawnSync } = require('../lib/platform');
const { mods } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { commandVerbs } = require('../../workflow/workkit/command-list');
const { logName } = require('../../workflow/lib/command-log');
const { RUNS } = require('../../workflow/lib/run-paths');

// An opted-in repo that ignores .workkit/ but its settings.
const seed = seeded((dir) => {
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(path.join(repo, '.workkit'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.gitignore'), '.workkit/*\n!.workkit/settings.json\n');
  fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
  const res = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`git init: ${res.stderr}`);
});

const slashed = (p) => p.replace(/\\/g, '/');

/** A fresh copy of the repo: `{ dir, repo, root, env }`, `root` as git prints it, the machine folder a scratch one. */
const mkWorld = () => {
  const dir = mkTmp('wk-workkit-guard-');
  seed(dir);
  fs.mkdirSync(path.join(dir, 'home'));
  const repo = path.join(dir, 'repo');
  const env = homeEnv(path.join(dir, 'home'), { PATH: process.env.PATH, WORKFLOW_HOME: path.join(dir, 'home', '.workkit') });
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  return { dir, repo: slashed(repo), root, env };
};

/** The guard's answer on a Write of <file>, over a real io under <env>. */
const guard = (file, env) => mods('workkit-guard').workkitGuardGuard({ ...ioIn(env), file: slashed(file), env });

const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny : null);

const refused = async (file, env) => {
  const deny = denyOf(await guard(file, env));
  assert.notStrictEqual(deny, null, `refused: ${file}`);
  assert.strictEqual(deny.includes('.workkit/agents/') && deny.includes('.workkit/logs/'), true, `naming both homes: ${deny}`);
};

const passed = async (file, env) => {
  assert.strictEqual(denyOf(await guard(file, env)), null, `passed: ${file}`);
};

describe('workkit-guard: a Write in a real repo', () => {
  test('a new entry whose folders are not there yet, .workkit/scratch/a/b.md: refused', async () => {
    const w = mkWorld();
    await refused(`${w.repo}/.workkit/scratch/a/b.md`, w.env);
  });

  test('.workkit/agents/held/276/park.sh and .workkit/logs/new/x.log, none of their folders there: passed', async () => {
    const w = mkWorld();
    await passed(`${w.repo}/.workkit/agents/held/276/park.sh`, w.env);
    await passed(`${w.repo}/.workkit/logs/new/x.log`, w.env);
  });

  test('.workkit/agents/batch.json, the batch plan: refused with the one refusal naming the command workkit batch and no verb', async () => {
    const w = mkWorld();
    const file = `${w.repo}/.workkit/agents/batch.json`;
    const deny = denyOf(await guard(file, w.env));
    assert.strictEqual(deny, `workkit-guard: BLOCKED writing ${file}: the batch plan is written by workkit batch alone; run it instead of editing the file.`, 'the refusal, whole');
  });

  test('a .workkit deeper in the tree, sub/.workkit/x.md: not judged', async () => {
    const w = mkWorld();
    await passed(`${w.repo}/sub/.workkit/x.md`, w.env);
  });

  test('the repo spelled through a link, and as the scratch folder hands it over unresolved: still refused', async () => {
    const w = mkWorld();
    const link = path.join(mkTmp('wk-workkit-guard-link-'), 'repo');
    fs.symlinkSync(w.repo, link, 'junction');
    await refused(`${link}/.workkit/decisions.md`, w.env);
    await refused(`${w.repo}/.workkit/decisions.md`, w.env);
  });

  test('.workkit/agents/../decisions.md and sub/../.workkit/decisions.md, the middle folder missing or there: refused', async () => {
    for (const made of [false, true]) {
      const w = mkWorld();
      if (made) for (const rel of ['.workkit/agents', 'sub']) fs.mkdirSync(path.join(w.repo, rel), { recursive: true });
      await refused(`${w.repo}/.workkit/agents/../decisions.md`, w.env);
      await refused(`${w.repo}/sub/../.workkit/decisions.md`, w.env);
    }
  });

  test('a repo whose .workkit is the machine folder: a new entry there is passed', async () => {
    const w = mkWorld();
    const env = { ...w.env, WORKFLOW_HOME: `${w.root}/.workkit` };
    await passed(`${w.repo}/.workkit/hooks.log`, env);
  });
});

describe('workkit-guard: the kit\'s log names', () => {
  test('KIT_LOGS is the RUNS logs but the per-pid test.log, a ship-<verb>.log per logged ship verb, and proof-red.log', () => {
    const fileOf = (name) => `${name.replace(/ /g, '-')}.log`;
    const runs = Object.values(RUNS).map((r) => r.log).filter((name) => name !== 'test.log');
    const ship = commandVerbs('ship').map((verb) => logName(['ship', verb])).filter(Boolean).map(fileOf);
    const wanted = [...runs, ...ship, fileOf(logName(['proof', 'red']))].sort();
    assert.deepStrictEqual([...mods('workkit-guard').KIT_LOGS].sort(), wanted);
  });

  test('a saved run at the top of .workkit/, test-run.log.<start>-<pid>: a kit log, no stray, its home the logs folder', () => {
    const { isKitLog, strayEntry, strayNote } = mods('workkit-guard');
    const saved = 'test-run.log.20261204T101530123Z-4242';
    assert.strictEqual(isKitLog(saved), true, 'a kit log, so the heal removes it from the top');
    assert.strictEqual(strayEntry(saved), false, 'no stray, so the note never names it');
    const note = strayNote([{ root: '/r', name: saved }]);
    assert.ok(note.includes(`/r/.workkit/${saved} to /r/.workkit/logs/${saved}`), `its home is the logs folder, got: ${note}`);
  });
});
