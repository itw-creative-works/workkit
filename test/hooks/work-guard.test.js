// Tests for safety:work-guard's file guard, workGuardGuard(facts) in hooks/mods/work-guard.js, over the real work
// world (test/lib/work-world.js): two opted-in repos, app and lib, and each chat's work marker in a scratch machine
// folder, the folder taken by the real `workkit work new`. A chat holding no work folder is refused its first edit,
// its subagent told to report to the manager instead; one holding a folder in any opted-in repo, a write under the
// repo's own .workkit/ and a call with no session id are not judged.
// The wiring through the hooks module and the opt-in gate is test/mods/guards-work-guard.test.ts.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');
const { mkWorkRepos, said, CLI } = require('../lib/work-world');
const { refusalMiss, agentRefusal } = require('../lib/mod-fixtures.mjs');

const A = 'sessA';

const slashed = (p) => p.replace(/\\/g, '/');

/** A fresh world, app and lib both on the machine's roster: `{ roots, env, run }`. */
const mkWorld = () => mkWorkRepos({ prefix: 'wk-work-guard-', enabled: ['app', 'lib'], repos: {} });

/**
 * The guard's answer on an Edit of <file> by chat <session> (null for none), from its subagent <agent> (null for the
 * main loop), over a real io under the world's env.
 */
const guard = (w, file, session, agent = null) => {
  const at = slashed(file);
  const dir = path.posix.dirname(at);
  return mods('work-guard').workGuardGuard({
    ...ioIn(w.env), env: w.env, tool: 'Edit', input: { file_path: at, old_string: 'a', new_string: 'b' },
    cwd: dir, file: at, typed: at, dir, gateDir: dir, session, agent,
  });
};

const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny : null);

/** Asserts the guard answered nothing: no refusal and no note. */
const notJudged = (r, what) => assert.ok(r === null || r === undefined, `${what}: not judged, got: ${JSON.stringify(r)}`);

/** Runs `workkit work new <work>` as chat <session> from the repo at <cwd>, asserting it held the folder. */
const workNew = (w, work, session, cwd) => {
  const res = w.run([CLI, 'work', 'new', work], { cwd, session });
  assert.strictEqual(res.code, 0, `work new ${work} exits 0 (${said(res)})`);
};

describe('work-guard: an Edit by a chat', () => {
  test('a chat holding no work folder edits app/README.md: refused, naming the file, then show, take or new, and the one line', async () => {
    const w = mkWorld();
    const file = slashed(path.join(w.roots.app, 'README.md'));
    assert.strictEqual(refusalMiss(denyOf(await guard(w, file, A)), `writing ${file}`), null);
  });

  test('the same Edit after workkit work new harness in that chat: not refused', async () => {
    const w = mkWorld();
    const file = path.join(w.roots.app, 'README.md');
    workNew(w, 'harness', A, w.roots.app);
    assert.strictEqual(denyOf(await guard(w, file, A)), null);
  });

  test('a chat holding a work folder in lib edits app/README.md: not refused', async () => {
    const w = mkWorld();
    workNew(w, 'harness', A, w.roots.lib);
    assert.strictEqual(denyOf(await guard(w, path.join(w.roots.app, 'README.md'), A)), null);
  });

  test('a chat holding no work folder writes app/.workkit/settings.json and app/.workkit/agents/worker.md: not judged', async () => {
    const w = mkWorld();
    for (const rel of ['settings.json', 'agents/worker.md']) {
      notJudged(await guard(w, path.join(w.roots.app, '.workkit', rel), A), rel);
    }
  });

  test('an Edit of app/README.md with no session id: not judged', async () => {
    const w = mkWorld();
    notJudged(await guard(w, path.join(w.roots.app, 'README.md'), null), 'README.md');
  });

  test('a chat holding no work folder writes a .workkit/ below the repo root, app/home/.workkit/settings.json, and app/.workkit/../README.md: each refused, as no part of the repo\'s own .workkit/', async () => {
    const w = mkWorld();
    for (const rel of ['home/.workkit/settings.json', '.workkit/../README.md']) {
      const file = `${slashed(w.roots.app)}/${rel}`;
      assert.strictEqual(refusalMiss(denyOf(await guard(w, file, A)), `writing ${file}`), null, rel);
    }
  });

  test('a subagent of a chat holding no work folder edits app/README.md: refused, told to report to the manager and never take or make a folder itself', async () => {
    const w = mkWorld();
    const file = slashed(path.join(w.roots.app, 'README.md'));
    assert.strictEqual(denyOf(await guard(w, file, A, 'agent-1')), agentRefusal(`writing ${file}`));
  });
});
