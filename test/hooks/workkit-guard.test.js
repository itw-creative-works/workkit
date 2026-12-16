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
  const env = homeEnv(path.join(dir, 'home'), { PATH: process.env.PATH, WORKKIT_USER_DIR: path.join(dir, 'home', '.workkit') });
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  return { dir, repo: slashed(repo), root, env };
};

/** The guard's answer on a Write of <file>, over a real io under <env>. */
const guard = (file, env) => mods('workkit-guard').workkitGuardGuard({ ...ioIn(env), file: slashed(file), env });

const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny : null);

const refused = async (file, env) => {
  const deny = denyOf(await guard(file, env));
  assert.notStrictEqual(deny, null, `refused: ${file}`);
  assert.strictEqual(deny.includes('.workkit/state/') && deny.includes('.workkit/logs/'), true, `naming both homes: ${deny}`);
};

/** The refusal of a Write of <file> inside .workkit/agents/ that is no add-on, whole. */
const addonRefusal = (file) => `workkit-guard: BLOCKED writing ${file}: .workkit/agents/ holds the repo's add-ons alone, one <name>.md per kit agent, and it is committed; agent scratch goes in the work folder the chat holds, .workkit/state/<work>/ (a chat holding none takes one first), and a set-aside folder in .workkit/state/<work>/aside/<number>/, the issue number alone.`;

const passed = async (file, env) => {
  assert.strictEqual(denyOf(await guard(file, env)), null, `passed: ${file}`);
};

describe('workkit-guard: a Write in a real repo', () => {
  test('a new entry whose folders are not there yet, .workkit/scratch/a/b.md: refused', async () => {
    const w = mkWorld();
    await refused(`${w.repo}/.workkit/scratch/a/b.md`, w.env);
  });

  test('.workkit/state/harness/aside/276/park.sh, .workkit/agents/worker.md, .workkit/settings.json and .workkit/logs/new/x.log: passed', async () => {
    const w = mkWorld();
    for (const rel of ['state/harness/aside/276/park.sh', 'agents/worker.md', 'settings.json', 'logs/new/x.log']) {
      await passed(`${w.repo}/.workkit/${rel}`, w.env);
    }
  });

  test('.workkit/agents/notes.md, session.md, aside/276/park.sh and foo.md, no add-on of a kit agent: each refused with the add-on folder refusal', async () => {
    const w = mkWorld();
    for (const rel of ['notes.md', 'session.md', 'aside/276/park.sh', 'foo.md']) {
      const file = `${w.repo}/.workkit/agents/${rel}`;
      assert.strictEqual(denyOf(await guard(file, w.env)), addonRefusal(file), `${rel}: the refusal, whole`);
    }
  });

  test('.workkit/decisions.md: the refusal names the whole path, the closed list, .workkit/logs/ and .workkit/state/', async () => {
    const w = mkWorld();
    const file = `${w.repo}/.workkit/decisions.md`;
    const deny = denyOf(await guard(file, w.env));
    assert.notStrictEqual(deny, null, 'refused');
    for (const part of [`BLOCKED writing ${file}: `, 'settings.json, capture.md, agents, state and logs','A log goes in .workkit/logs/; agent scratch goes in the work folder the chat holds, .workkit/state/<work>/ (a chat holding none takes one first), and a set-aside folder in .workkit/state/<work>/aside/<number>/, the issue number alone.']) {
      assert.ok(deny.includes(part), `naming ${part}, got: ${deny}`);
    }
  });

  test('.workkit/state/harness/batch.json, a work folder\'s batch plan: refused with the one refusal naming the command workkit batch and no verb', async () => {
    const w = mkWorld();
    const file = `${w.repo}/.workkit/state/harness/batch.json`;
    const deny = denyOf(await guard(file, w.env));
    assert.strictEqual(deny, `workkit-guard: BLOCKED writing ${file}: the batch plan is written by workkit batch alone; run it instead of editing the file.`, 'the refusal, whole');
  });

  test('the flat .workkit/state/batch.json: refused naming the plan of the work folder the chat holds, or, holding none, the no-folder line', async () => {
    const w = mkWorld();
    const file = `${w.repo}/.workkit/state/batch.json`;
    const lead = `workkit-guard: BLOCKED writing ${file}: a piece of work's batch plan lives in its own work folder, .workkit/state/<work>/batch.json, written by workkit batch alone`;
    assert.strictEqual(denyOf(await guard(file, w.env)), `${lead}, and ${mods('work').NO_FOLDER}.`, 'no session: the no-folder line');
    const harness = `${w.root}/.workkit/state/harness`;
    const marker = mods('markers').workMarkerPath('sessA', path.join(w.dir, 'home', '.workkit'));
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, `${JSON.stringify({ folder: harness, held: true })}\n`);
    const deny = denyOf(await mods('workkit-guard').workkitGuardGuard({
      ...ioIn(w.env), file, env: w.env, session: 'sessA',
    }));
    assert.strictEqual(deny, `${lead}, this chat's is ${harness}/batch.json.`, 'the chat holding harness: its plan named');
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
    const env = { ...w.env, WORKKIT_USER_DIR: `${w.root}/.workkit` };
    await passed(`${w.repo}/.workkit/hooks.log`, env);
  });
});

// The refusal's text after `writing <path>: `, the same for every workflow named workkit-*.
const KIT_WORKFLOW = 'a workflow named workkit-* is workkit\'s, never an agent\'s edit, and workkit rewrites it; put the repo\'s own CI commands in hooks.beforeInstall or hooks.afterInstall, and its Windows runs in ci.windows, in .workkit/settings.json.';

describe('workkit-guard: a Write of a workflow named workkit-*', () => {
  test('.github/x/../workflows/workkit-checks.yml: refused, naming .github/workflows/workkit-checks.yml', async () => {
    const w = mkWorld();
    const deny = denyOf(await guard(`${w.repo}/.github/x/../workflows/workkit-checks.yml`, w.env));
    assert.notStrictEqual(deny, null, 'refused');
    assert.ok(deny.startsWith('workkit-guard: BLOCKED writing '), `the guard's refusal, got: ${deny}`);
    assert.ok(deny.endsWith(`/.github/workflows/workkit-checks.yml: ${KIT_WORKFLOW}`), `naming the path with .. resolved, got: ${deny}`);
  });

  test('.github/workflows/workkit-anything.yaml: refused, and the guard ran no git command', async () => {
    const w = mkWorld();
    const io = ioIn(w.env);
    const started = [];
    const run = (argv, init) => { started.push(argv); return io.run(argv, init); };
    const file = `${w.repo}/.github/workflows/workkit-anything.yaml`;
    const deny = denyOf(await mods('workkit-guard').workkitGuardGuard({ ...io, run, file, env: w.env }));
    assert.ok(deny !== null && deny.endsWith(`/.github/workflows/workkit-anything.yaml: ${KIT_WORKFLOW}`), `refused, got: ${deny}`);
    assert.deepStrictEqual(started.filter((argv) => path.basename(argv[0]).replace(/\.exe$/i, '') === 'git'), [], 'no git command');
  });

  test('checks.yml, web-build.yml and omega-web-build.yml under .github/workflows: passed', async () => {
    const w = mkWorld();
    for (const name of ['checks.yml', 'web-build.yml', 'omega-web-build.yml']) {
      await passed(`${w.repo}/.github/workflows/${name}`, w.env);
    }
  });
});

describe('workkit-guard: the kit\'s log names', () => {
  test('KIT_LOGS is the RUNS logs but the per-pid test.log, each logged ship verb\'s log (ship-items.log, ship-plan.log), and proof-red.log', () => {
    const fileOf = (name) => `${name.replace(/ /g, '-')}.log`;
    const runs = Object.values(RUNS).map((r) => r.log).filter((name) => name !== 'test.log');
    const verbs = commandVerbs('ship').map((verb) => logName(['ship', verb])).filter(Boolean).map(fileOf);
    const wanted = [...runs, ...verbs, fileOf(logName(['proof', 'red']))].sort();
    assert.deepStrictEqual([...mods('workkit-guard').KIT_LOGS].sort(), wanted);
  });

  test('a saved run at the top of .workkit/, test-run.log.<start>-<pid>: a kit log, no stray, its home the logs folder', () => {
    const { isKitLog, strayEntry, strayNote } = mods('workkit-guard');
    const saved = 'test-run.log.20261204T101530123Z-4242';
    assert.strictEqual(isKitLog(saved), true, 'a kit log');
    assert.strictEqual(strayEntry(saved), false, 'no stray, so the note never names it');
    const note = strayNote([{ root: '/r', name: saved }], null);
    assert.ok(note.includes(`/r/.workkit/${saved} to /r/.workkit/logs/${saved}`), `its home is the logs folder, got: ${note}`);
  });
});
