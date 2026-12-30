// Tests for workflow:next's one pipeline in hooks/mods/stages.js and its gatherer in hooks/mods/next.js:
// nextLine(state), the first pending stage of commit, push, release, deploy, build and plan, then the later
// ship stages the repo has, then the first pending work stage; nextContext(line, kept), the prompt's context entry;
// nextPromptGather(io, env, root, folder, his), the next-step program run once from the repo root within 8 seconds,
// its line handed on as that entry, no line no entry, and a step his yes in the ship pass covers as one never to be
// asked for. The program: test/scripts/ship-next.test.js; the prompt and the stop through the hooks module:
// test/mods/next.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const ROOT = '/next/repo';
const ENV = { HOME: '/next/home' };
const SESSION = 'sess-next';
const LINE = 'Next: commit (4 files changed), then push, release, deploy';
const NAMING_PASS = { number: 2, name: 'naming pass', status: 'building' };

// A repo with an origin and a version, no deploy script, and nothing pending: each case lays its own facts over it.
const SHIPPED = {
  changed: 0, origin: true, ahead: 0, unreleased: 0, version: true, deploy: false, batch: null, open: 0, high: 0,
};
const lineOf = (facts) => mods('stages').nextLine({ ...SHIPPED, ...facts });

/** The engine calls the gatherer makes, in memory: each run kept, answered as the program prints `line`; the ship pass holds `pass`. */
const world = (line, pass = null) => {
  const stdout = `${JSON.stringify({ line })}\n`;
  const runs = [];
  const logs = [];
  const io = {
    pluginRoot: '/kit',
    read: async (path) => (path === mods('markers').passPath('ship', SESSION, mods('log').userDirOf(ENV)) ? pass : null),
    run: async (argv, opts) => {
      runs.push({ argv, opts });
      return { exitCode: 0, stdout, stderr: '' };
    },
    log: (text) => logs.push(text),
  };
  return { io, runs, logs };
};

const gather = (w, session = SESSION) => mods('next').nextPromptGather(w.io, ENV, ROOT, null, { session, passed: Promise.resolve() });
// How an entry hands a step on: as a decision put to the owner, or as one his yes covers already.
const ASKS = 'Put the next step to the owner as one decision';
const keeps = (what) => `His yes to ${what} is kept`;

describe('next: the line', () => {
  test('4 changed files, an origin, a version, no deploy script and batch 2 naming pass in hand: the ship stages, then the build', () => {
    assert.strictEqual(lineOf({ changed: 4, batch: NAMING_PASS }), 'Next: commit (4 files changed), then push, release, then build batch 2 (naming pass)');
  });

  test('nothing to ship, batch 2 in hand and 5 open issues outside the plan: the build stands alone', () => {
    assert.strictEqual(lineOf({ batch: NAMING_PASS, open: 5 }), 'Next: build batch 2 (naming pass)');
  });

  test('batch 2 waiting on the owner\'s go: the work step asks for the go, never a build, alone and after the ship stages', () => {
    const waiting = { ...NAMING_PASS, status: 'waiting' };
    assert.strictEqual(lineOf({ batch: waiting, open: 5 }), 'Next: go on batch 2 (naming pass)', 'alone');
    assert.strictEqual(lineOf({ changed: 1, batch: waiting }), 'Next: commit (1 file changed), then push, release, then go on batch 2 (naming pass)', 'after the ship stages');
  });

  test('nothing to ship and no batch in hand: the plan step with its count and how many of them are high priority, when any are, 1 open issue in the singular, and no line for none', () => {
    assert.strictEqual(lineOf({ open: 5, high: 0 }), 'Next: plan a batch from 5 open issues', '5 open issues, none high');
    assert.strictEqual(lineOf({ open: 5, high: 2 }), 'Next: plan a batch from 5 open issues (2 high priority)', '5 open issues, 2 high');
    assert.strictEqual(lineOf({ open: 1 }), 'Next: plan a batch from 1 open issue', '1 open issue');
    assert.strictEqual(lineOf({ open: 1, high: 1 }), 'Next: plan a batch from 1 open issue (1 high priority)', '1 open issue, high');
    assert.strictEqual(lineOf({}), null, 'none');
  });

  test('no origin, a version and 1 changed file: no push anywhere in the line', () => {
    assert.strictEqual(lineOf({ origin: false, changed: 1 }), 'Next: commit (1 file changed), then release');
  });
});

describe('next: the prompt\'s context entry', () => {
  test('nextContext of a line: the workkit next entry holding the line, naming every pipeline step in its order and the priority a plan starts from', () => {
    const entry = mods('stages').nextContext(LINE);
    assert.ok(entry.startsWith(`workkit next: ${LINE}. `), `the line first, got: ${entry}`);
    assert.ok(entry.includes('never a commit, push, release, deploy, build or plan of your own'), `every step in order, got: ${entry}`);
    assert.ok(entry.includes('priority:high'), `the label a plan starts from, got: ${entry}`);
  });

  test('nextContext of a line: the step is put to the owner as a decision, never copied', () => {
    const entry = mods('stages').nextContext(LINE);
    assert.ok(entry.includes('Put the next step to the owner as one decision'), `the decision, got: ${entry}`);
    assert.ok(entry.includes('§ How questions are asked'), `the question shape, got: ${entry}`);
    assert.ok(entry.includes('(commit, commit and push, push, ship, its work step)'), `every owner word a choice may be, got: ${entry}`);
    assert.ok(entry.includes('Word the question so that a plain yes means choice a. The kit records the choices as asks, so his yes or his letter opens the step.'), `how his yes opens it, got: ${entry}`);
    assert.ok(!/copying this line/.test(entry), `no copy instruction, got: ${entry}`);
  });

  test('nextContext of no line: no entry', () => {
    assert.strictEqual(mods('stages').nextContext(null), null);
  });

  test('a program that answers a line: that line\'s entry, from one run of the next-step program at the repo root within 8 seconds, no owner line', async () => {
    const w = world(LINE);
    const entry = await gather(w);
    assert.ok(entry.startsWith(`workkit next: ${LINE}. It is a nudge: `), `the line's entry, got: ${entry}`);
    assert.strictEqual(w.runs.length, 1, 'one run');
    assert.ok(w.runs[0].argv.some((a) => a.endsWith('/ship/next.js')), `the next-step program, got: ${JSON.stringify(w.runs[0].argv)}`);
    const { cwd, timeoutMs } = w.runs[0].opts;
    assert.deepStrictEqual({ cwd, timeoutMs }, { cwd: ROOT, timeoutMs: 8000 }, 'run from the root, within the limit');
    assert.deepStrictEqual(w.logs, [], 'no owner line');
  });

  test('a program that answers no line: no entry', async () => {
    assert.strictEqual(await gather(world(null, 'ship')), null);
  });
});

describe('next: a step his yes covers already', () => {
  const PUSH = 'Next: push (2 commits), then release';
  const RELEASE = 'Next: release (3 unreleased commits)';
  const BATCH = 'Next: build batch 2 (naming pass)';

  for (const [what, pass, line, yes] of [
    ['his yes to a commit', 'commit', LINE, 'the commit'],
    ['his yes to a push', 'push', PUSH, 'the push'],
    ['his ship', 'ship', LINE, 'the ship'],
    ['his ship', 'ship', PUSH, 'the ship'],
    ['his ship', 'ship', RELEASE, 'the ship'],
    ['a ship he keeps the deploy out of', 'ship:no-deploy', PUSH, 'the ship, with no deploy,'],
    ['his deploy', 'ship:no-deploy\ndeploy', LINE, 'the deploy'],
    ['a ship that ended in another repo alone', 'ship\nshipped /next/other', LINE, 'the ship'],
  ]) {
    test(`case 4: ${what} and "${line}": the entry says the yes to ${yes} is kept, and to ask for none of the line's steps`, async () => {
      const entry = await gather(world(line, pass));
      assert.ok(entry.startsWith(`workkit next: ${line}. ${keeps(yes)}`), `the line, then the yes, got: ${entry}`);
      assert.ok(entry.includes("ask him for none of this line's steps"), `no ask, got: ${entry}`);
      assert.ok(entry.includes('any step he made it wait for'), `a yes that waits, waits, got: ${entry}`);
      assert.ok(entry.includes('Work he did not say it for'), `other work is put to him, got: ${entry}`);
      assert.ok(!entry.includes(ASKS), `no decision to put to him, got: ${entry}`);
    });
  }

  for (const [what, pass, line] of [
    ['his yes to a commit and a line that opens on the push', 'commit', PUSH],
    ['his ship and a line that opens on a batch', 'ship', BATCH],
    ['a ship that ended in this repo', `ship\nshipped ${ROOT}`, LINE],
    ['a commit he was asked for and has not answered', 'ask new 5.1a commit - 1 Commit the 12 files?', LINE],
    ['a commit a run used up', 'used 42-now abc commit', LINE],
    ['an empty pass', '', LINE],
    ['no pass', null, LINE],
  ]) {
    test(`case 5: ${what}: the step is put to him`, async () => {
      const entry = await gather(world(line, pass));
      assert.ok(entry.includes(ASKS) && !entry.includes('is kept'), `the decision, got: ${entry}`);
      assert.ok(entry.includes('A step he said yes to already'), `but for a step the asks\' entry lists as given, got: ${entry}`);
    });
  }

  test('a chat with no session id holds no pass, so the step is put to him', async () => {
    assert.ok((await gather(world(LINE, 'ship'), null)).includes(ASKS));
  });
});
