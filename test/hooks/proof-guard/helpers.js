// The shared prologue of the safety:proof-guard logic suites beside this one,
// which call proofVerdict({ steps, cwd, repo, facts }) in hooks/mods/proof-guard.js,
// one step per issue ({ sub, number, add, remove }) and `facts` the plain facts
// { root, issueViews, touched, packages, suiteRecord, packageRecord, treeId, pkgTree,
// roster, run, rootOnly, settingsFaults, notSuite }: the steps, the issue-view stub, the facts' defaults, the
// package lookup, the real facts, their flip and its session, and the hook's exact texts.

const assert = require('node:assert/strict');
const {  } = require('../../lib/harness');
const { mods, textOf } = require('../../lib/mods-inputs');
const { NODE_DIR, joinPath, spawnSync } = require('../../lib/platform');
const { scratchWorkflowHome } = require('../../lib/workflow-home');
const { ioIn, runResult } = require('../../../workflow/lib/io');
const { OFFLINE, NO_ISSUE } = require('../../lib/gh-stub-answers');

const ROOT = '/w/repo';
const TREE = 'a'.repeat(40);
const OTHER_TREE = 'b'.repeat(40);

/** The `comments` value gh answers with, one comment per body. */
const comments = (...bodies) => bodies.map((body) => ({ body }));

// One issue with a proof, one without, in every world.
const WORLD = {
  7: { comments: comments('Proof: unit: node tests/hooks/x.test.js') },
  9: { comments: comments('looks good to me') },
};

/**
 * The issueViews fact over `views` (number to gh's parsed answer): it records
 * each issue read as `[number, repo or null]` and answers a Map of `{ text, why }`: gh's JSON
 * text, or no text and gh's reason for a number gh does not know, and for
 * every read when `fails` (gh's stderr line, false for none).
 */
const viewer = (views = WORLD, { fails = false } = {}) => {
  const calls = [];
  const viewOf = (n) => {
    if (fails) return { text: null, why: fails };
    const view = views[String(n)];
    return view === undefined ? { text: null, why: NO_ISSUE } : { text: JSON.stringify(view), why: '' };
  };
  const issueViews = async (numbers, repo) => {
    calls.push(...numbers.map((n) => [String(n), repo || null]));
    return new Map(numbers.map((n) => [n, viewOf(n)]));
  };
  return { issueViews, calls };
};

/**
 * The packages fact: the nearest of `pkgs` (folders declaring a test script)
 * holding the path, else `.` while the root declares one, else null.
 */
const packagesOf = (pkgs = [], rootScript = true) => (file) => {
  const owner = pkgs.filter((p) => file.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0];
  return owner || (rootScript ? '.' : null);
};

/** The package record whole green runs leave: one `<tree> <folder>` line per package. A narrowed run's line holds its paths too. */
const pkgRecord = (pkgs, tree = TREE) => pkgs.map((pkg) => `${tree} ${pkg}\n`).join('');

/** The suite record a green root run leaves. */
const suiteRecord = (tree = TREE) => `${tree}\n`;

/** One step: issue `number`'s `sub` call, adding and removing those labels. */
const step = (sub, number, add = [], remove = []) => ({
  sub, number, add, remove,
});

/**
 * proofVerdict over `steps` and the session repo's defaults, `over` replacing
 * any: `cwd` and `repo` (null: the session's) at the top, every other key a fact.
 * Every package's own id is the whole tree's, with no note, unless `pkgTree`
 * (resolving `{ id, note }`) says otherwise, as in a repo with no workspaces.
 */
const judge = (steps, { cwd = ROOT, repo = null, ...over } = {}) => mods('proof-guard').proofVerdict({
  steps,
  cwd,
  repo,
  facts: {
    root: ROOT,
    issueViews: viewer().issueViews,
    touched: [],
    packages: packagesOf(),
    suiteRecord: null,
    packageRecord: null,
    treeId: TREE,
    pkgTree: async () => ({ id: 'treeId' in over ? over.treeId : TREE, note: null }),
    roster: null,
    // git answering nothing: the cwd has no remote, so a named repo is never its own.
    run: async () => ({ exitCode: 1, stdout: '', stderr: '' }),
    rootOnly: undefined,
    settingsFaults: [],
    // No package runs the kit's runner, so every test-shaped file is required, as today.
    notSuite: async () => false,
    ...over,
  },
});

const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny.replace(/\n$/, '') : null);

const QA = [step('edit', 3, ['status:qa'], ['status:building'])];

// The issue's view, a Proof: line on it, the one read no machine answers for a scratch repo.
const VIEW = JSON.stringify({ state: 'OPEN', labels: [{ name: 'status:building' }], comments: [{ body: 'Proof: unit: npm test' }], body: '' });

/**
 * The real proofFacts in <dir>, over the io of a session whose variables are <env>; <answer>(argv)
 * stands in for any run it answers (a run result), the issue view answers VIEW, the rest run for real.
 */
const factsIn = (dir, env, answer = () => undefined) => {
  const io = ioIn(env);
  const run = (argv, init) => {
    if (argv[0] === 'gh') return Promise.resolve(runResult({ stdout: VIEW }));
    const stood = answer(argv);
    return stood ? Promise.resolve(stood) : io.run(argv, init);
  };
  return mods('proof-guard').proofFacts(mods('facts').bashFacts({ ...io, run }, env, { cwd: dir }));
};

/** proofVerdict on the qa flip in <dir> of <repo> (null: the cwd's), its facts factsIn's. */
const flip = async (dir, env, answer = () => undefined, repo = null) => mods('proof-guard').proofVerdict({
  steps: QA, cwd: dir, repo, facts: await factsIn(dir, env, answer),
});

/** The session flip reads <dir> in, over a scratch workflow home (where a record is planted), and the repo's root as git names it. */
const sessionOf = (dir, prefix) => {
  const { workflowHome, env: homeEnv } = scratchWorkflowHome(prefix);
  const env = { ...process.env, ...homeEnv, PATH: joinPath(NODE_DIR, process.env.PATH) };
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' }).stdout.trim();
  return {
    dir, env, root, workflowHome,
  };
};

const BLOCK = (n, what) => `proof-guard: BLOCKED this command. Issue #${n} carries no comment whose line starts with "Proof:", so it cannot ${what} (docs/project-state.md, "The proof": the proof is a hard gate).\nThe proof is written at the PARK by the agent that built the item, from the layers it actually ran (skills/feature/SKILL.md section 6): comment the Proof: line on the issue first, one entry per layer with the command or the reason that layer was skipped, then run this again. It is never invented at ship time and never written on the owner's behalf.`;
const SKIPPED = (n, why) => `proof-guard: could not read issue #${n} (${why}), so the proof gate did not run on this command.`;
const QA_BLOCK = (count, ...lines) => `proof-guard: BLOCKED this flip to status:qa: the ${count} touched test file(s) below have no green test run recorded on this tree. In each package named, run its own tests narrowed to those files (\`npm test -- <files>\` from that folder, with the paths in the form its runner takes), then flip again.\n${lines.join('\n')}`;
// <exit> is the read's exit code, or `did not start`.
const DIFF_BLOCK = (root, args, exit) => `proof-guard: BLOCKED this flip to status:qa: the working diff of ${root} could not be read (git ${args}: ${exit}), so the touched test files are unknown. Fix git, then flip again.`;
const HASH_BLOCK = (root) => `proof-guard: BLOCKED this flip to status:qa: the working tree of ${root} could not be hashed, so the park's test record cannot be read. Fix what stops git hashing the tree (git add -A into a throwaway index, then git write-tree), then flip again.`;
const ROOT_ONLY = 'proved by the root run alone (settings proof.rootOnly)';

/** The verdict blocked with exactly `text`. */
const assertBlocks = (r, text, what) => assert.strictEqual(denyOf(r), text, what);

/** The verdict passed, and its one notice (empty when silent) is handed back. */
const passText = (r, what) => {
  assert.strictEqual(denyOf(r), null, `must pass: ${what}`);
  return textOf(r);
};

module.exports = {
  ROOT, TREE, OTHER_TREE, WORLD, OFFLINE, comments, viewer, packagesOf, pkgRecord, suiteRecord, step, judge, denyOf, textOf,
  QA, VIEW, factsIn, flip, sessionOf, BLOCK, SKIPPED, QA_BLOCK, DIFF_BLOCK, HASH_BLOCK, ROOT_ONLY, assertBlocks, passText,
};
