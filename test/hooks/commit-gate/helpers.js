// The shared prologue of the safety:commit-gate logic suites beside this one,
// one suite per check: a repo held in memory (HEAD, the index, the working
// tree), the facts preCommitVerdict(facts) and commitMsgVerdict(facts) in
// hooks/mods/commit-gate.js read off it, and the block and notice texts as the
// gate words them, each whole but the new-files block's opening sentence. The
// stubbed reads answer from the same repo: `show`, `stat`, `run` (git, npm's script-shell),
// `issueViews`; `lint` runs for real over a scratch copy of the repo and git's `check-attr` over its
// .gitattributes files, `jobRewrite` the gate's own start of the real changelog job's rewrite.

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { mkTmp, seeded, SPAWN_TIMEOUT } = require('../../lib/harness');
const { stubToolJs, joinPath, homeEnv } = require('../../lib/platform');
const { mods, textOf, runResult } = require('../../lib/mods-inputs');
const { mkRepo: mkGitRepo, FIXTURE_ORIGIN, OPT_IN_SHAPES } = require('../../lib/git-repo');
const { TEMPLATE } = require('../../lib/checks-template');
const { OFFLINE, NO_ISSUE } = require('../../lib/gh-stub-answers');

const KIT = fs.realpathSync(path.join(__dirname, '..', '..', '..'));
const WORKFLOW_DIR = path.join(KIT, 'workflow');
const JOB = path.join(WORKFLOW_DIR, 'changelog', 'job.js');
/** Whether `argv` starts the changelog job with node, the one form the gate uses. */
const startsJob = (argv) => /^node(\.exe)?$/i.test(path.basename(argv[0])) && argv[1] !== undefined && path.resolve(argv[1]) === JOB;
const LINTER = path.join(WORKFLOW_DIR, 'changelog', 'lint.js');
// npm's script-shell as setup wires it: the wrapper beside this checkout's engine.
const WRAPPER = fs.realpathSync(path.join(WORKFLOW_DIR, 'script-shell.sh'));

const ROOT = '/w/repo';
// The clock: HEAD was committed a minute before now; a fresh marker is now.
const NOW_S = 1800000000;
const HEAD_TIME = NOW_S - 60;
const OPTED = OPT_IN_SHAPES.current;

// --- The texts, the shell hook's own. ---
const PREFIX = 'commit-gate: BLOCKED this commit: ';
const T = {
  // The new-files block's opening, naming the files; the ways out follow it.
  newFiles: (list) => `the commit adds new source files (${list}) but touches no test file.`,
  noReview: 'the commit contains code and no review has run. Run the workkit:review skill on the diff first (it records a marker), then commit.',
  stale: "the review marker predates the last commit. This commit's code has not been reviewed. Run the workkit:review skill again, then commit.",
  lint: 'the CHANGELOG entry does not match the format (see docs/project-state.md). ',
  fixes: 'the message closes an issue (Fixes/Closes/Resolves #N) but no CHANGELOG.md is staged. An issue closes against its CHANGELOG entry (docs/project-state.md): add the entry under [Unreleased], stage CHANGELOG.md, then commit.',
  unpassed: (list) => `the message names issues the owner has not passed: ${list}. Drop each reference and commit again: the work rides as code only, and a commit never waits on a pass. A message names an issue once the owner's pass moves it to status:complete (docs/project-state.md, "The park").`,
  unproved: (list) => `the message closes${list}, and no comment there opens with a \`Proof:\` line. A proof is a hard gate (docs/project-state.md, "The proof"): the agent that built the item comments the Proof: line first, one entry per layer with the command or the reason it was skipped, and only then does the trailer close the issue.`,
  disk: 'the green run proved the tree on disk, and this commit carries a different one (an untracked file or an unstaged edit the commit leaves out): stage everything that ran (`git add -A`), or run `workkit prove` to prove the staged tree alone (the suite runs on a copy of the index, and the folder stays as it is), then commit.',
  unwired: "the commit carries code and no green run proves this tree, and npm's script-shell does not point at the kit's wrapper, so a root `npm test` writes no record. Run `workkit setup` once, then `npm test` at the repo root, then commit.",
  // The record block names the suite log, whose path no fact carries: its two ends.
  recordHead: "the commit carries code and no green run proves this tree. Run `npm test` at the repo root (once per tree; npm's script shell records a green run and writes its output to ",
  recordTail: '), then commit.',
};
const NOTICE = {
  nothing: 'commit-gate: nothing staged: pre-commit has nothing to judge, so its checks did not run (suite included); commit-msg still judges the message.',
  proved: 'commit-gate: suite proved: a green root `npm test` recorded this tree.',
  noCode: 'commit-gate: suite not run: the commit carries no code (docs-only or version-stamp-only).',
  unread: (n, why) => `commit-gate: could not read issue #${n} (${why}), so its stage and proof checks did not run.`,
  firstCommit: 'commit-gate: first commit of this repo, no HEAD to judge against; the gate stands down',
};

// --- The repo in memory. ---
const sha1 = (text) => crypto.createHash('sha1').update(text).digest('hex');
const blobOf = (text) => sha1(`blob ${Buffer.byteLength(text)}\0${text}`);
// A tree id as the kit takes one: `.workkit/` is left out.
const treeOf = (files) => sha1(`tree ${JSON.stringify(Object.keys(files).filter((p) => !p.startsWith('.workkit/')).sort().map((p) => [p, files[p]]))}`);

/**
 * A repo at ROOT with one commit: `.workkit/settings.json` unless `optIn` is
 * false, the fixture origin unless `origin` is null (a throwaway repo).
 */
const mkRepo = ({ optIn = true, origin = FIXTURE_ORIGIN } = {}) => {
  const seed = optIn ? { '.workkit/settings.json': OPTED } : {};
  return {
    head: { ...seed },
    index: { ...seed },
    work: { ...seed },
    origin,
    headTime: HEAD_TIME,
    marker: null,
    record: null,
    issues: {},
    // gh's stderr line failing every view, false for none.
    ghFails: false,
    scriptShell: WRAPPER,
    isWindows: false,
    autocrlf: false,
    failOn: null,
    // The default branch the workkit-checks.yml rewrite reads at the root; null for none.
    defaultBranch: 'main',
    calls: { run: [], show: [], issueViews: [], lint: [], jobRewrite: [] },
  };
};

/** `git add`: the index and the working tree both hold `text`. */
const stage = (r, name, text) => { r.index[name] = text; r.work[name] = text; };
/** A write to the working tree alone: untracked when new, an unstaged edit when tracked. */
const write = (r, name, text) => { r.work[name] = text; };
/** `git rm`: gone from the index and the working tree. */
const gitRm = (r, name) => { delete r.index[name]; delete r.work[name]; };
/** `git commit` of the index. */
const commit = (r) => { r.head = { ...r.index }; };
/** The review marker the skill records, newer than HEAD. */
const touchMarker = (r) => { r.marker = { mtimeMs: NOW_S * 1000 }; };
/** A review marker recorded an hour before HEAD. */
const staleMarker = (r) => { r.marker = { mtimeMs: (r.headTime - 3600) * 1000 }; };
const dropMarker = (r) => { r.marker = null; };
/** The record a green root `npm test` leaves: the working tree's id, or `tree`. */
const proveTree = (r, tree = workTree(r)) => { r.record = `${tree}\n`; };

const workTree = (r) => treeOf(r.work);
const indexTree = (r) => treeOf(r.index);

const union = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
const stagedList = (r) => union(r.head, r.index).filter((p) => r.head[p] !== r.index[p]);
const changedList = (r) => Object.keys(r.index).sort().filter((p) => r.work[p] !== r.index[p]);
const cachedStatus = (r, p) => (!(p in r.head) ? 'A' : !(p in r.index) ? 'D' : 'M');
const workStatus = (r, p) => (!(p in r.work) ? 'D' : 'M');

// git's --diff-filter: upper case letters keep those statuses, lower case drop them.
const filtered = (list, statusOf, filter) => {
  if (!filter) return list;
  const keep = [...filter].filter((c) => c === c.toUpperCase());
  const drop = [...filter].filter((c) => c !== c.toUpperCase()).map((c) => c.toUpperCase());
  return list.filter((p) => (keep.length === 0 || keep.includes(statusOf(p))) && !drop.includes(statusOf(p)));
};

// A path as git ends it in a list: NUL under -z; else a line, C-quoted when it holds a quote, a
// backslash or a control byte, or a byte past ASCII unless the call sets core.quotePath=false.
const NAMED = { 7: 'a', 8: 'b', 9: 't', 10: 'n', 11: 'v', 12: 'f', 13: 'r', 34: '"', 92: '\\' };
const listed = (p, more, settings) => {
  if (more.includes('-z')) return `${p}\0`;
  const raw = settings.includes('core.quotePath=false');
  const escaped = Buffer.concat([...Buffer.from(p)].map((b) => {
    if (NAMED[b]) return Buffer.from(`\\${NAMED[b]}`);
    return b < 32 || b === 127 || (b > 127 && !raw) ? Buffer.from(`\\${b.toString(8).padStart(3, '0')}`) : Buffer.from([b]);
  })).toString();
  return escaped === p ? `${p}\n` : `"${escaped}"\n`;
};

const relOf = (p) => String(p).replace(/\\/g, '/').replace(new RegExp(`^${ROOT}/`), '');
const inRepo = (dir) => dir === ROOT || String(dir).startsWith(`${ROOT}/`);
// A real file: an absolute path outside the world's /w/ tree that exists.
const onDisk = (p) => typeof p === 'string' && path.isAbsolute(p) && !p.startsWith('/w/') && fs.existsSync(p);
const sideOf = (r, rev) => (/^HEAD$/.test(rev) ? r.head : r.index);
const splitSpec = (spec) => [spec.slice(0, spec.indexOf(':')), spec.slice(spec.indexOf(':') + 1)];
const fatal = (msg) => runResult({ exitCode: 128, stderr: `fatal: ${msg}\n` });

// What a hash-object of `arg` reads: a repo path, else a file on disk; CRLF
// committed as LF under core.autocrlf.
function hashed(r, argv, init) {
  const file = argv.filter((a) => !a.startsWith('-')).pop();
  let text = argv.includes('--stdin') ? init.stdin ?? '' : null;
  if (text === null && file !== undefined) text = readWork(r, file);
  if (text === null) return fatal(`could not open '${file}' for reading: No such file or directory`);
  return runResult({ stdout: `${blobOf(r.autocrlf ? text.replace(/\r\n/g, '\n') : text)}\n` });
}

// git, answered from the repo: the reads the gate and its heal arms make.
function git(r, args, dir, init) {
  const rest = [...args];
  // The call's own -c settings, which a real git run keeps.
  const settings = [];
  while (rest[0] === '-c' || rest[0] === '-C') {
    if (rest[0] === '-C') dir = rest[1];
    else settings.push(...rest.slice(0, 2));
    rest.splice(0, 2);
  }
  if (!inRepo(dir)) return fatal('not a git repository (or any of the parent directories): .git');
  const [sub, ...more] = rest;
  const paths = more.includes('--') ? more.slice(more.indexOf('--') + 1) : [];
  const under = (list) => (paths.length === 0 ? list : list.filter((p) => paths.some((q) => p === q || p.startsWith(`${q.replace(/\/$/, '')}/`))));
  if (sub === 'rev-parse') {
    if (more.includes('--verify')) {
      const [rev, p] = splitSpec(more.filter((a) => !a.startsWith('-')).pop());
      const side = sideOf(r, rev);
      return p in side ? runResult({ stdout: `${blobOf(side[p])}\n` }) : runResult({ exitCode: 1 });
    }
    const answers = {
      '--is-inside-work-tree': 'true', '--show-toplevel': ROOT, '--git-dir': `${ROOT}/.git`,
      '--absolute-git-dir': `${ROOT}/.git`, '--show-prefix': dir === ROOT ? '' : `${relOf(dir)}/`,
    };
    const asked = more.filter((a) => a in answers);
    return asked.length > 0 ? runResult({ stdout: asked.map((a) => `${answers[a]}\n`).join('') }) : runResult({ exitCode: 1 });
  }
  if (sub === 'remote' && more[0] === 'get-url') {
    return r.origin ? runResult({ stdout: `${r.origin}\n` }) : runResult({ exitCode: 2, stderr: "error: No such remote 'origin'\n" });
  }
  if (sub === 'diff' && more.includes('--name-only')) {
    const cached = more.includes('--cached') || more.includes('--staged');
    const filter = (more.find((a) => a.startsWith('--diff-filter=')) || '').slice('--diff-filter='.length);
    const list = cached ? filtered(stagedList(r), (p) => cachedStatus(r, p), filter) : filtered(changedList(r), (p) => workStatus(r, p), filter);
    return runResult({ stdout: under(list).map((p) => listed(p, more, settings)).join('') });
  }
  if (sub === 'show' || (sub === 'cat-file' && more.includes('-p'))) {
    const [rev, p] = splitSpec(more.filter((a) => !a.startsWith('-')).pop());
    const side = sideOf(r, rev);
    return p in side ? runResult({ stdout: side[p] }) : fatal(`path '${p}' does not exist in '${rev || 'the index'}'`);
  }
  if (sub === 'ls-files') {
    // --cached (the default) lists the index, --others the untracked files; both lists both.
    const others = more.includes('--others') || more.includes('-o');
    const cached = more.includes('--cached') || more.includes('-c') || !others;
    const untracked = Object.keys(r.work).filter((p) => !(p in r.index));
    const list = under([...(cached ? Object.keys(r.index) : []), ...(others ? untracked : [])].sort());
    return runResult({ stdout: list.map((p) => listed(p, more, settings)).join('') });
  }
  if (sub === 'checkout-index') {
    const prefix = (more.find((a) => a.startsWith('--prefix=')) || '--prefix=').slice('--prefix='.length);
    for (const p of more.includes('-a') ? Object.keys(r.index) : paths.filter((q) => q in r.index)) {
      fs.mkdirSync(path.dirname(`${prefix}${p}`), { recursive: true });
      fs.writeFileSync(`${prefix}${p}`, r.index[p]);
    }
    return runResult();
  }
  if (sub === 'log') return runResult({ stdout: `${r.headTime}\n` });
  if (sub === 'hash-object') return hashed(r, more, init);
  // check-attr: real git's answer over the repo's .gitattributes files, with the call's -c settings and stdin.
  if (sub === 'check-attr') {
    const scratch = attributesRepo(r);
    const cwd = dir === ROOT ? scratch.repo : path.join(scratch.repo, relOf(dir));
    fs.mkdirSync(cwd, { recursive: true });
    const res = spawnSync('git', [...settings, ...rest], { cwd, env: scratch.env, input: init.stdin, encoding: 'utf8' });
    return runResult({ exitCode: res.status, stdout: res.stdout || '', stderr: res.stderr || '' });
  }
  return runResult({ exitCode: 1 });
}

// A template text to hand the rewrite as a file, written to a scratch folder.
const asFile = (text, name) => {
  const file = path.join(mkTmp('cg-rewrite-'), name);
  fs.writeFileSync(file, text);
  return file;
};

/**
 * A scratch root the rewrite reads its default branch from: a git repo whose
 * origin/HEAD names `branch` (unset when null), and a PATH whose gh answers
 * nothing, so GitHub is never asked.
 */
const rewriteRoot = (branch) => {
  const root = mkTmp('cg-rewrite-root-');
  const bin = path.join(root, '.bin');
  fs.mkdirSync(bin);
  stubToolJs(bin, 'gh', 'process.exit(1);');
  const git = (...args) => assert.strictEqual(spawnSync('git', args, { cwd: root, encoding: 'utf8' }).status, 0, `git ${args.join(' ')}`);
  git('init', '-q');
  if (branch !== null) git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${branch}`);
  return { root, PATH: joinPath(bin, process.env.PATH) };
};

/**
 * `node job.js rewrite [template]` run for real at a root whose default
 * branch is `branch` (none when null): its exit code, stdout and stderr.
 */
const realRewrite = (template, branch = 'main') => {
  const { root, PATH } = rewriteRoot(branch);
  const res = spawnSync(process.execPath, [JOB, 'rewrite', ...(template ? [template] : [])],
    { cwd: root, env: { ...process.env, PATH }, encoding: 'utf8', timeout: SPAWN_TIMEOUT });
  return runResult({ exitCode: res.status, stdout: res.stdout || '', stderr: res.stderr || '' });
};

// The rewrite as the gate runs it, at the repo root, the template a text or a file.
const rewriteOf = (r, b) => {
  const template = b === undefined || onDisk(b) ? b : asFile(b, 'template.yml');
  return realRewrite(template, r.defaultBranch);
};

// A path's kind in the working tree, as the real io's stat answers one: the folders above the root, the root and
// its .git, a file the tree holds and a folder holding one; null for anything else. A drive is dropped first.
const statOf = (r, p) => {
  const full = path.posix.resolve(ROOT, String(p).replace(/\\/g, '/').replace(/^[A-Za-z]:/, ''));
  const rel = full.slice(ROOT.length + 1);
  const inTree = full.startsWith(`${ROOT}/`);
  const isDir = ['/', '/w', ROOT, `${ROOT}/.git`].includes(full) || (inTree && Object.keys(r.work).some((f) => f.startsWith(`${rel}/`)));
  if (isDir) return { kind: 'dir', size: 0, mtimeMs: 0, isLink: false };
  return inTree && rel in r.work ? { kind: 'file', size: Buffer.byteLength(r.work[rel]), mtimeMs: 0, isLink: false } : null;
};

// A working tree file's text by repo path, else a file on disk; null for none.
const readWork = (r, p) => {
  if (!onDisk(p)) return relOf(p) in r.work ? r.work[relOf(p)] : null;
  return fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8') : null;
};

// The changelog job run for real by this node, from a real folder.
const realRun = (argv, init) => {
  const cwd = init.cwd && fs.existsSync(init.cwd) ? init.cwd : mkTmp('cg-job-');
  const res = spawnSync(process.execPath, argv.slice(1), { cwd, input: init.stdin, encoding: 'utf8', timeout: SPAWN_TIMEOUT });
  return runResult({ exitCode: res.status ?? 1, stdout: res.stdout || '', stderr: res.stderr || '' });
};

function runStub(r, cwd) {
  return async (argv, init = {}) => {
    r.calls.run.push({ argv: [...argv], init });
    // A failOn answer with `isStarted: false` is a program that never started, its exit null;
    // any other is a program that started, whatever its exit (a signal's is null).
    const failed = r.failOn ? r.failOn(argv) : null;
    if (failed) return failed.isStarted === false ? { ...runResult(failed), exitCode: null, isStarted: false } : { ...runResult(failed), isStarted: true };
    const tool = path.basename(argv[0]);
    if (tool === 'git') return git(r, argv.slice(1), init.cwd || cwd, init);
    // The changelog job: its rewrite at the world's default branch, any other mode as it is.
    if (startsJob(argv)) return argv[2] === 'rewrite' ? rewriteOf(r, argv[3]) : realRun(argv, init);
    if (tool === 'npm' && argv.slice(1, 4).join(' ') === 'config get script-shell') {
      return r.scriptShell === null ? runResult({ exitCode: 127, stderr: 'npm: command not found\n' }) : runResult({ stdout: `${r.scriptShell}\n` });
    }
    if (tool === 'cat') {
      const text = readWork(r, argv[argv.length - 1]);
      return text !== null ? runResult({ stdout: text }) : runResult({ exitCode: 1, stderr: `cat: ${argv[argv.length - 1]}: No such file or directory\n` });
    }
    // cygpath -u: a Windows path's drive dropped, as the hook suites' stub answers.
    if (tool === 'cygpath' && argv[1] === '-u') return runResult({ stdout: `${argv[argv.length - 1].replace(/^[A-Za-z]:/, '')}\n` });
    if (tool === 'mktemp') return runResult({ stdout: `${mkTmp('cg-gate-')}\n` });
    // tee writes its stdin to scratch files for real; a path outside the temp dir is refused.
    if (tool === 'tee') {
      const targets = argv.slice(1).filter((a) => !a.startsWith('-'));
      if (!targets.every((p) => p.startsWith(fs.realpathSync(os.tmpdir())))) return runResult({ exitCode: 1, stderr: 'tee: refused outside the temp dir\n' });
      for (const p of targets) fs.writeFileSync(p, init.stdin ?? '');
      return runResult({ stdout: init.stdin ?? '' });
    }
    // A scratch folder the gate made is removed for real; nothing else is touched.
    if (tool === 'rm') {
      for (const p of argv.slice(1).filter((a) => !a.startsWith('-') && a.startsWith(fs.realpathSync(os.tmpdir())))) fs.rmSync(p, { recursive: true, force: true });
      return runResult();
    }
    // `node <kit>/workflow/lib/tree-hash.js <root> -i`, the gate's tree: the index's id.
    const hash = argv.findIndex((a) => a.endsWith('tree-hash.js'));
    if (hash >= 0 && argv[hash + 2] === '-i') return runResult({ stdout: `${indexTree(r)}\n` });
    return runResult({ exitCode: 127, stderr: `${tool}: command not found\n` });
  };
}

// `r`'s files that `keep` takes, laid into the git repo at `repo`: the index's, staged by `addAll`, then the working tree's.
const layOut = (r, repo, addAll, keep = () => true) => {
  const every = [...new Set([...Object.keys(r.head), ...Object.keys(r.index), ...Object.keys(r.work)])].filter(keep);
  const settle = (files) => {
    for (const p of every) {
      const file = path.join(repo, p);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (p in files) fs.writeFileSync(file, files[p]);
      else fs.rmSync(file, { force: true });
    }
  };
  settle(r.index);
  if (every.length > 0) addAll();
  settle(r.work);
};

// A scratch git repo holding the same three states, where the real linter runs: mkGitRepo's world.
const materialize = (r) => {
  // An empty HEAD cannot be committed, so it takes the opt-in file the linter never reads.
  const world = mkGitRepo('cg-lint-', r.head, undefined, { optIn: Object.keys(r.head).length === 0 });
  layOut(r, world.repo, () => world.git('add', '-A'));
  return world;
};

const gitIn = (dir, ...args) => {
  const res = spawnSync('git', args, { cwd: path.join(dir, 'repo'), env: homeEnv(path.join(dir, 'home'), { PATH: process.env.PATH }), encoding: 'utf8' });
  assert.strictEqual(res.status, 0, `git ${args.join(' ')}, stderr: ${res.stderr}`);
};

// An empty git repo beside its scratch home.
const emptyRepo = seeded((dir) => {
  for (const name of ['repo', 'home']) fs.mkdirSync(path.join(dir, name));
  gitIn(dir, 'init', '-q');
});

// A copy of it holding `r`'s .gitattributes files alone, all a check-attr reads: every judged commit makes one.
const attributesRepo = (r) => {
  const dir = mkTmp('cg-attributes-');
  emptyRepo(dir);
  const repo = path.join(dir, 'repo');
  layOut(r, repo, () => gitIn(dir, 'add', '-A'), (p) => path.posix.basename(p) === '.gitattributes');
  return { repo, env: homeEnv(path.join(dir, 'home'), { PATH: process.env.PATH }) };
};

/**
 * The facts the git hooks' judge gathers at the repo root, off the repo: the
 * commit's index is `staged` and `treeId` (its tree, `.workkit/` left out), `changed` the
 * working tree's edits, `diskTreeId` the working tree's id. Past the Contract's names it carries `originless` and
 * `read(path)` (a working tree file's text, or null), the reads its list leaves
 * out; `hashOf` is the real hash-object, autocrlf in; `real` answers a file on
 * disk, null for none; `lint` reads the index, as the hook's own run does; `stat` is a path's kind in the working tree.
 */
const factsOf = (r) => {
  let scratch = null;
  return {
    cwd: ROOT,
    root: ROOT,
    staged: stagedList(r),
    changed: changedList(r),
    headTime: r.headTime,
    reviewMarker: r.marker,
    suiteRecord: r.record,
    treeId: indexTree(r),
    // The folder's tree, which the record proves when the run had more on disk than the commit carries.
    diskTreeId: workTree(r),
    isWindows: r.isWindows,
    scriptShell: r.scriptShell,
    scriptShellExe: r.scriptShellExe ?? null,
    home: '/w/user',
    // The machine's settings file: a real file when a case sets one, else a path nothing holds.
    userSettings: r.userSettings ?? '/w/user/settings.json',
    show: async (rev, p) => {
      r.calls.show.push([rev, p]);
      const [at, file] = p === undefined ? splitSpec(rev) : [String(rev).replace(/:$/, ''), p];
      const side = sideOf(r, at);
      return file in side ? side[file] : null;
    },
    run: runStub(r, ROOT),
    stat: async (p) => statOf(r, p),
    issueViews: async (numbers) => {
      r.calls.issueViews.push(numbers.map(String));
      const viewOf = (n) => {
        const issue = r.issues[n];
        if (r.ghFails) return { text: null, why: r.ghFails };
        if (!issue) return { text: null, why: NO_ISSUE };
        const { comments = [], state = 'OPEN', labels = ['status:complete'], url = `https://github.com/o/r/issues/${n}` } = issue;
        return { text: JSON.stringify({ state, url, labels: labels.map((name) => ({ name })), comments: comments.map((body) => ({ body })) }), why: '' };
      };
      return new Map(numbers.map((n) => [n, viewOf(n)]));
    },
    lint: async (p, ...rest) => {
      r.calls.lint.push([p, ...rest]);
      scratch ??= materialize(r).repo;
      const res = spawnSync(process.execPath, [LINTER, path.join(scratch, relOf(p)), '--added-only', '--staged'],
        { cwd: scratch, encoding: 'utf8', timeout: SPAWN_TIMEOUT });
      return runResult({ exitCode: res.status, stdout: res.stdout || '', stderr: res.stderr || '' });
    },
    // The gate's own rewrite fact, started through the stub run so its argv is recorded.
    jobRewrite: async (...args) => {
      r.calls.jobRewrite.push(args);
      return mods('commit-gate').commitFacts({ pluginRoot: KIT, env: { HOME: '/w/user' }, run: runStub(r, ROOT) }, ROOT).jobRewrite();
    },
    originless: r.origin === null,
    read: async (p) => readWork(r, p),
    kitRoot: KIT,
    // On a Windows world `real` plays the stub cygpath: a leading drive is dropped first.
    real: async (p) => {
      const q = r.isWindows && typeof p === 'string' ? p.replace(/^[A-Za-z]:/, '') : p;
      return onDisk(q) ? fs.realpathSync(q) : null;
    },
    hashOf: async (p, text) => {
      scratch ??= materialize(r).repo;
      const res = spawnSync('git', ['-c', `core.autocrlf=${r.autocrlf}`, 'hash-object', `--path=${relOf(p)}`, '--stdin'], { cwd: scratch, input: text, encoding: 'utf8' });
      assert.strictEqual(res.status, 0, `git hash-object answers, stderr: ${res.stderr}`);
      return res.stdout.trim();
    },
  };
};

/**
 * A commit of the index with `message`, as git runs its two hooks: pre-commit's
 * verdict, then commit-msg's over the same facts, each notice kept in that
 * order. A deny from either ends the commit; with nothing staged git stops
 * before commit-msg, so only pre-commit's verdict is asked.
 */
const judge = async (r, message = 'feat: thing') => {
  const gate = mods('commit-gate');
  const facts = factsOf(r);
  const pre = await gate.preCommitVerdict(facts);
  if (pre && typeof pre.deny === 'string') return pre;
  if (facts.staged.length === 0) return pre;
  const msg = await gate.commitMsgVerdict({ ...facts, message });
  if (msg && typeof msg.deny === 'string') return msg;
  return { context: [pre, msg].map((v) => (v && v.context !== undefined ? textOf(v.context) : '')).filter(Boolean).join('\n') };
};

const denyOf = (v) => (v && typeof v.deny === 'string' ? v.deny.replace(/\n$/, '') : null);
const contextOf = (v) => (v && v.context !== undefined ? textOf(v.context) : '');

/** The verdict denies with exactly PREFIX + `text`. */
const blocks = (v, text, what) => assert.strictEqual(denyOf(v), `${PREFIX}${text}`, what || 'the block');
/** The verdict lets the commit through, saying `notice` (none by default). */
const passes = (v, notice = '', what) => {
  assert.strictEqual(denyOf(v), null, what || 'no block');
  assert.strictEqual(contextOf(v), notice, `${what || 'the pass'}: its notice`);
};
/** The record block, its log path anywhere in between. */
const recordBlocks = (v) => {
  const deny = denyOf(v);
  assert.ok(deny !== null && deny.startsWith(`${PREFIX}${T.recordHead}`) && deny.endsWith(T.recordTail), `the record block, got: ${deny}`);
};
/** Whether the gate ran a suite: it never may. */
const suiteRan = (r) => r.calls.run.some((c) => /^(npm|node)$/.test(path.basename(c.argv[0])) && c.argv.includes('test'));

// The repo the check 5 cases are asked in: a root test script, package.json and
// a source file committed, so each case stages only what it is about.
const pkg = (version, extra) => `${JSON.stringify({
  name: 'fixture', version, scripts: { test: 'touch suite-ran && exit 1' }, ...extra,
}, null, 2)}\n`;
const mkReleaseRepo = (manifest = pkg('1.0.0')) => {
  const r = mkRepo();
  stage(r, 'package.json', manifest);
  stage(r, 'app.js', 'const x = 1;\n');
  commit(r);
  return r;
};

// A CHANGELOG.md in the format, holding the given bullets under
// [Unreleased] / Added, and the one entry a Fixes #4 commit closes against.
const CHANGELOG = (...bullets) => ['# Changelog', '', '## [Unreleased]', '', '### Added', '', ...bullets.flatMap((b) => [b, ''])].join('\n');
const ISSUE = '[#4](https://github.com/o/r/issues/4)';
const ENTRY = CHANGELOG(`- ${ISSUE} - The thing the issue asked for.`);

// A repo whose commit is ready for every check but 6 and 7: CHANGELOG seeded
// and its entry staged (check 4), code staged, review marker fresh.
const shipReadyRepo = () => {
  const r = mkRepo();
  stage(r, 'CHANGELOG.md', CHANGELOG());
  commit(r);
  stage(r, 'app.js', 'const x = 1;\n');
  stage(r, 'CHANGELOG.md', ENTRY);
  touchMarker(r);
  return r;
};

module.exports = {
  KIT, WORKFLOW_DIR, JOB, startsJob, TEMPLATE, WRAPPER, ROOT, NOW_S, PREFIX, T, NOTICE, OFFLINE,
  mkRepo, stage, write, gitRm, commit, touchMarker, staleMarker, dropMarker, proveTree,
  factsOf, judge, denyOf, contextOf, blocks, passes, recordBlocks, suiteRan, realRewrite,
  pkg, mkReleaseRepo, CHANGELOG, ISSUE, ENTRY, shipReadyRepo,
};
