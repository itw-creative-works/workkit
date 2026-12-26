// Tests for workflow/githooks/: git's own pre-commit, commit-msg and pre-push hooks,
// installed through core.hooksPath, judging the commit or push git is about to make in
// a Claude session (CLAUDECODE=1). Every case is a real `git commit` or `git push`, or
// a `workkit ship commit|push` its word check refuses before either, in a
// scratch opted-in repo from test/lib/git-repo.js, its `gh` a stub on PATH, so
// the hooks see the real staged tree and the real message in every form a
// commit is typed, and a hook of the repo's own pushes for real inside one;
// the verdicts' own cases are test/hooks/commit-gate/.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, run, mkTmp, WORKKIT_DIR, SPAWN_TIMEOUT, suiteTimeout,
} = require('../lib/harness');
const {
  IS_WINDOWS, SH, NODE_DIR, shellPath, gitPath, joinPath, systemPathWith, which, stubToolJs, skipWithoutModes,
} = require('../lib/platform');
const { readArgv } = require('../lib/argv-log');
const { recordingNode } = require('../lib/node-fakes');
const { mkRepo, commitGh } = require('../lib/git-repo');
const { runShip } = require('../lib/ship-world');
const { passesOf, stopped, answered } = require('../lib/asks-world');
const {
  SESSION_ID, passFile, plantPass, heldLines, recordLines, recordOf, lockPass, isUnrecorded, NOT_WRITTEN, OPENS,
} = require('../lib/ship-pass');
const { said } = require('../lib/mods-inputs');
const { copyHooksReach } = require('../lib/hooks-reach');
const { plantRecord, reviewMarkerPath, kitIndexTree } = require('../lib/suite-record');
const { PREFIX, T, CHANGELOG } = require('../hooks/commit-gate/helpers');
const { linkedClaudeHome, makeGhStub, runScript } = require('./workflow-standards/helpers');

// Every case is a real commit or push: about 5 minutes, near the runner's 10 on a busy Mac.
suiteTimeout(1_200_000);

const KIT = path.join(__dirname, '..', '..');
const HOOKS = path.join(KIT, 'workflow', 'githooks');

// The version a recordingNode reads as below the floor.
const OLD_VERSION = '20.15.1';
const FLOOR_LINE = `workkit: this Node is v${OLD_VERSION}; the kit needs 22.22 or newer`;
const NO_NODE = (name) => `${name}: the workkit check cannot run: no node on PATH`;

const pkg = (version) => `${JSON.stringify({ name: 'fixture', version, scripts: { test: 'exit 0' } }, null, 2)}\n`;

// A repo in the pipeline: a root test script, a CHANGELOG, two code files.
const SEED = {
  'package.json': pkg('1.2.2'),
  'CHANGELOG.md': CHANGELOG(),
  'README.md': '# fixture\n',
  'app.js': 'module.exports = 1;\n',
  'lib/b.js': 'module.exports = 2;\n',
};

// A repo's opt-in with attribution turned off, the identity Claude commits as, and the deny's opening for each role.
const ATTRIBUTION_OFF = '{\n  "enabled": true,\n  "commit": { "attribution": false }\n}\n';
const CLAUDE_IDENT = 'Claude <noreply@anthropic.com>';
const IDENTITY_DENY = (role) => `commit-attribution: BLOCKED this commit: its ${role} identity is Claude (${CLAUDE_IDENT})`;

const BAD_MSG = 'feat(x): add y';
const NEW_FILES = T.newFiles('lib/y.js');

// A picture's first bytes: a PNG's signature, which git reads as a binary file.
const PNG = Buffer.from('89504e470d0a1a0a00', 'hex');

/**
 * A scratch repo with the kit's hooks installed and `gh` answering `issues` and
 * `tags` from `ghDir`, its env a Claude session's unless `claude` is false,
 * `files` committed over the seed, opted in unless `optIn` is false, and the
 * hooks those of `hooks` when given.
 */
const mkWorld = ({ claude = true, issues, tags, files = {}, optIn = true, hooks = HOOKS } = {}) => {
  const w = mkRepo('githooks-', { ...SEED, ...files }, undefined, { optIn });
  // origin/HEAD as a clone has it, the default branch the heal's caller step reads.
  w.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  w.git('config', 'core.hooksPath', hooks);
  const gh = commitGh({ issues, tags });
  const env = { ...w.env, PATH: joinPath(gh.binDir, w.env.PATH), ...(claude ? { CLAUDECODE: '1' } : {}) };
  return {
    ...w, env, ghDir: gh.binDir, ghCalls: gh.calls,
  };
};

// Every ref's commits, so a branch with no commit yet counts too.
const commits = (w) => Number(w.git('rev-list', '--count', '--all').trim());

/** `cmd args` run from `cwd` with the world's env plus `env`: its exit, its stderr, and whether a commit landed. */
const attempt = (w, cmd, args, { cwd = w.repo, env = {} } = {}) => {
  const before = commits(w);
  const res = run(cmd, args, { cwd, env: { ...w.env, ...env } });
  return { code: res.status, err: res.stderr || '', landed: commits(w) > before };
};
const commit = (w, args, opts) => attempt(w, 'git', ['commit', ...args], opts);

const freshReview = (w) => {
  const marker = reviewMarkerPath(w.workflowHome, w.repo);
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, '');
};

// Case 1's bad tree: a new code file staged with no test, the review fresh.
const stageUntested = (w) => {
  w.write('lib/y.js', 'module.exports = 3;\n');
  w.git('add', 'lib/y.js');
  freshReview(w);
};

// Case 1's good tree: the test beside it, and a green run recorded for the index.
const stageTested = (w) => {
  stageUntested(w);
  w.write('test/y.test.js', "require('../lib/y');\n");
  w.git('add', 'test/y.test.js');
  plantRecord(w.workflowHome, w.repo, kitIndexTree(w.repo, w.env));
};

const bounced = (res, text, what) => {
  assert.strictEqual(res.code, 1, `${what}: the commit ends 1, stderr: ${res.err}`);
  assert.ok(res.err.includes(text), `${what}: stderr names the bounce, got: ${res.err}`);
  assert.ok(!res.landed, `${what}: no commit landed`);
};
const landed = (res, what) => {
  assert.strictEqual(res.code, 0, `${what}: the commit exits 0, stderr: ${res.err}`);
  assert.ok(res.landed, `${what}: the commit landed`);
};

// The kit's id of HEAD's tree with `paths` taken from the folder: what a pathspec
// commit, or an -a over those edits alone, carries; HEAD's own with none.
const treeWith = (w, ...paths) => {
  const env = { ...w.env, GIT_INDEX_FILE: path.join(mkTmp('githooks-index-'), 'index') };
  for (const args of [['read-tree', 'HEAD'], ...(paths.length ? [['add', '--', ...paths]] : [])]) {
    const res = spawnSync('git', args, { cwd: w.repo, env, encoding: 'utf8' });
    assert.strictEqual(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  }
  return kitIndexTree(w.repo, env);
};

// An executable hook at `file` running `source` under this suite's node, named on its `#!` line.
const hookAt = (file, source) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  stubToolJs(path.dirname(file), path.basename(file), source);
};
// A hook's source that appends `text` and a newline to `file`.
const appends = (file, text) => `require('fs').appendFileSync(${JSON.stringify(file)}, ${JSON.stringify(`${text}\n`)});`;
// The line of a hook that refuses, and the hook's source: it refuses while `flag` is there.
const THEIR_REFUSAL = 'their own hook says stop';
const refusesWhile = (flag) => `if (require('fs').existsSync(${JSON.stringify(flag)})) { process.stderr.write(${JSON.stringify(`${THEIR_REFUSAL}\n`)}); process.exitCode = 1; }`;

// What a hook that appends to `file` wrote there, '' when it never ran.
const wrote = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

// The system tools and `dirs`, a PATH that must hold no node at all.
const noNodePath = (...dirs) => {
  const p = systemPathWith(...dirs);
  assert.strictEqual(which('node', p), null, `no node on ${p}`);
  return p;
};

// A copy of the kit holding no workflow/lib/*.sh file: what git's hooks need, with nothing of the
// repo's own state, its dependencies, the tests, or the tower but the issue format's files the hooks load.
const kitWithoutShellLibs = () => {
  const copy = path.join(mkTmp('githooks-kit-'), 'workkit');
  const skip = new Set(['.git', '.github', '.workkit', '.claude', 'node_modules', 'tower', 'test', 'docs', '_attic', 'fight-samples']);
  fs.cpSync(KIT, copy, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(KIT, src);
      if (rel === '') return true;
      const parts = rel.split(path.sep);
      if (skip.has(parts[0]) || parts.includes('node_modules')) return false;
      return !(parts.length === 3 && parts[0] === 'workflow' && parts[1] === 'lib' && rel.endsWith('.sh'));
    },
  });
  copyHooksReach(copy);
  return copy;
};

// A docs edit staged, a commit every check lets land.
const stageReadme = (w) => {
  w.write('README.md', '# fixture, noted\n');
  w.git('add', 'README.md');
};

describe('githooks: pre-commit judges the staged tree', () => {
  test('a new code file with no test bounces on check 1; with its test, a fresh review and a proved tree it lands', () => {
    const bad = mkWorld();
    stageUntested(bad);
    bounced(commit(bad, ['-m', BAD_MSG]), NEW_FILES, 'no test staged');

    const good = mkWorld();
    stageTested(good);
    landed(commit(good, ['-m', BAD_MSG]), 'the test staged');
  });

  test('git -C, sh -c with a cd, and -F <file> all meet the same bounce', () => {
    const forms = [
      ['git -C', (w) => attempt(w, 'git', ['-C', w.repo, 'commit', '-m', BAD_MSG], { cwd: w.dir })],
      ["sh -c 'cd && git commit'", (w) => attempt(w, SH, ['-c', `cd "${shellPath(w.repo)}" && git commit -m "${BAD_MSG}"`], { cwd: w.dir })],
      ['-F msg.txt', (w) => {
        const file = path.join(w.tmp, 'msg.txt');
        fs.writeFileSync(file, `${BAD_MSG}\n`);
        return commit(w, ['-F', file]);
      }],
    ];
    for (const [form, go] of forms) {
      const w = mkWorld();
      stageUntested(w);
      bounced(go(w), NEW_FILES, form);
    }
  });

  test('git commit -a is judged on the tree it carries: proved, it lands; with the index proved alone, check 5 bounces', () => {
    const w = mkWorld();
    w.write('app.js', 'module.exports = 10;\n');
    freshReview(w);
    plantRecord(w.workflowHome, w.repo, kitIndexTree(w.repo, w.env));
    bounced(commit(w, ['-a', '-m', 'fix: tweak app']), 'no green run proves this tree', 'the index tree proved, not the -a tree');
    plantRecord(w.workflowHome, w.repo, treeWith(w, 'app.js'));
    landed(commit(w, ['-a', '-m', 'fix: tweak app']), 'the -a tree proved');
  });

  test('a pathspec commit is judged on that file\'s tree, never the index it leaves behind', () => {
    const w = mkWorld();
    w.write('lib/b.js', 'module.exports = 20;\n');
    w.git('add', 'lib/b.js');
    w.write('app.js', 'module.exports = 10;\n');
    freshReview(w);
    plantRecord(w.workflowHome, w.repo, kitIndexTree(w.repo, w.env));
    bounced(commit(w, ['-m', 'fix: tweak app', '--', 'app.js']), 'no green run proves this tree', 'the index it leaves behind proved');
    const carried = treeWith(w, 'app.js');
    plantRecord(w.workflowHome, w.repo, carried);
    landed(commit(w, ['-m', 'fix: tweak app', '--', 'app.js']), 'the pathspec tree proved');
    assert.strictEqual(treeWith(w), carried, 'the commit carries the tree the hook judged');
  });

  test('a new file .gitattributes marks linguist-generated lands with no test, the mark staged by git add or by -a; an unmarked new file beside it is still refused', () => {
    // A tracked .gitattributes, edited to mark the new file's folder, so -a stages the mark.
    const marked = (w) => {
      w.write('site/demo/main.js', 'module.exports = 4;\n');
      w.git('add', 'site/demo/main.js');
      w.write('.gitattributes', 'vendor/** linguist-generated\nsite/demo/** linguist-generated\n');
      freshReview(w);
    };
    const files = { '.gitattributes': 'vendor/** linguist-generated\n' };
    const forms = [
      ['git add', (w) => {
        w.git('add', '.gitattributes');
        plantRecord(w.workflowHome, w.repo, kitIndexTree(w.repo, w.env));
        return commit(w, ['-m', BAD_MSG]);
      }],
      ['-a', (w) => {
        plantRecord(w.workflowHome, w.repo, treeWith(w, 'site/demo/main.js', '.gitattributes'));
        return commit(w, ['-a', '-m', BAD_MSG]);
      }],
    ];
    for (const [form, go] of forms) {
      const w = mkWorld({ files });
      marked(w);
      landed(go(w), `the mark staged by ${form}`);
    }

    const w = mkWorld({ files });
    marked(w);
    w.git('add', '.gitattributes');
    stageUntested(w);
    bounced(commit(w, ['-m', BAD_MSG]), NEW_FILES, 'the unmarked file, named alone');
  });

  test('case 18: a new vendor/lib.js, root dist/app.js, lib/x.min.js and a file the staged .gitattributes marks linguist-vendored land with no test; a new src/x.js beside them is refused, named alone', () => {
    // The four generated files staged with the vendored mark, `more` beside them, the review fresh and the index proved.
    const stageOutput = (w, ...more) => {
      const files = ['vendor/lib.js', 'dist/app.js', 'lib/x.min.js', 'third/lib.js', ...more];
      w.write('.gitattributes', 'third/** linguist-vendored\n');
      for (const rel of files) w.write(rel, 'module.exports = 5;\n');
      w.git('add', '.gitattributes', ...files);
      freshReview(w);
      plantRecord(w.workflowHome, w.repo, kitIndexTree(w.repo, w.env));
      return w;
    };
    landed(commit(stageOutput(mkWorld()), ['-m', BAD_MSG]), 'the generated files alone');
    bounced(commit(stageOutput(mkWorld(), 'src/x.js'), ['-m', BAD_MSG]), T.newFiles('src/x.js'), 'with a hand-written file beside them');
  });

  test('a post and its picture under a folder HEAD marks linguist-documentation land with no review marker and no test run recorded', () => {
    const w = mkWorld({ files: { '.gitattributes': '_posts/** linguist-documentation\n' } });
    w.write('_posts/a.md', '# A post\n');
    w.write('_posts/a.png', PNG);
    w.git('add', '_posts');
    landed(commit(w, ['-m', 'docs: a post']), 'content alone');
  });

  test('a code file moved into a folder HEAD marks linguist-documentation is code leaving its old place: refused for the review', () => {
    const w = mkWorld({ files: { '.gitattributes': '_posts/** linguist-documentation\n', '_posts/a.md': '# A post\n' } });
    w.git('mv', 'app.js', '_posts/app.js');
    bounced(commit(w, ['-m', 'docs: move a file']), 'no review has run', 'the old path is judged too');
  });
});

describe('githooks: commit-msg judges the real message', () => {
  test('two issues on one closing line bounce on check 8', () => {
    const w = mkWorld();
    w.write('README.md', '# fixture, noted\n');
    w.git('add', 'README.md');
    const res = commit(w, ['-m', 'docs: note\n\nFixes #1 #2']);
    bounced(res, PREFIX, 'Fixes #1 #2');
    assert.match(res.err, /Fixes #1[ \t]*\r?\n[ \t]*Fixes #2/, `the bounce shows one line per issue, got: ${res.err}`);
  });

  test('Fixes #1 for an open issue at status:building bounces on check 7', () => {
    const w = mkWorld({
      issues: {
        1: {
          state: 'OPEN',
          url: 'https://github.com/owner/repo/issues/1',
          labels: [{ name: 'status:building' }],
          comments: [{ body: 'Proof: unit: npm test' }],
        },
      },
    });
    w.write('CHANGELOG.md', CHANGELOG('- [#1](https://github.com/owner/repo/issues/1) - The thing the issue asked for.'));
    w.git('add', 'CHANGELOG.md');
    bounced(commit(w, ['-m', 'docs: changelog\n\nFixes #1']), `${PREFIX}${T.unpassed('#1 is at status:building')}`, 'an issue still building');
  });

  test('a commit naming ten issues makes one issues read: one passed, the rest at status:complete, lands; #7 at status:qa bounces on check 7 as before', () => {
    const issue = (n, label) => ({
      state: 'OPEN', url: `https://github.com/owner/repo/issues/${n}`, labels: [{ name: label }], comments: [{ body: 'Proof: unit: npm test' }],
    });
    const message = `docs: changelog\n\nTouches ${Array.from({ length: 9 }, (_, i) => `#${i + 1}`).join(' ')}.\n\nFixes #10`;
    const entry = '- [#10](https://github.com/owner/repo/issues/10) - The thing the issue asked for.';
    const issuesAt = (qa) => Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, issue(i + 1, i + 1 === qa ? 'status:qa' : 'status:complete')]));
    const reads = (w) => w.ghCalls().map((argv) => argv.slice(0, 2).join(' ')).filter((call) => call === 'api graphql' || call === 'issue view');

    const passed = mkWorld({ issues: issuesAt(null) });
    passed.write('CHANGELOG.md', CHANGELOG(entry));
    passed.git('add', 'CHANGELOG.md');
    landed(commit(passed, ['-m', message]), 'every named issue passed');
    assert.deepStrictEqual(reads(passed), ['api graphql'], 'one issues read for the ten');

    const unpassed = mkWorld({ issues: issuesAt(7) });
    unpassed.write('CHANGELOG.md', CHANGELOG(entry));
    unpassed.git('add', 'CHANGELOG.md');
    bounced(commit(unpassed, ['-m', message]), `${PREFIX}${T.unpassed('#7 is at status:qa')}`, 'an issue at status:qa');
    assert.deepStrictEqual(reads(unpassed), ['api graphql'], 'one issues read for the ten');
  });

  test('a Fixes issue whose Proof: line is its 150th comment, past the issues read\'s first page, is viewed whole and lands; with none there it bounces', () => {
    const notes = Array.from({ length: 149 }, (_, i) => ({ body: `note ${i + 1}` }));
    const withComments = (comments) => mkWorld({
      issues: {
        1: {
          state: 'OPEN', url: 'https://github.com/owner/repo/issues/1', labels: [{ name: 'status:complete' }], comments,
        },
      },
    });
    const reads = (w) => w.ghCalls().map((argv) => argv.slice(0, 2).join(' ')).filter((call) => call === 'api graphql' || call === 'issue view');
    const entry = '- [#1](https://github.com/owner/repo/issues/1) - The thing the issue asked for.';

    const proved = withComments([...notes, { body: 'Proof: unit: npm test' }]);
    proved.write('CHANGELOG.md', CHANGELOG(entry));
    proved.git('add', 'CHANGELOG.md');
    landed(commit(proved, ['-m', 'docs: changelog\n\nFixes #1']), 'the proof on comment 150');
    assert.deepStrictEqual(reads(proved), ['api graphql', 'issue view'], 'the issues read, then #1 viewed alone for every page');

    const unproved = withComments([...notes, { body: 'looks good' }]);
    unproved.write('CHANGELOG.md', CHANGELOG(entry));
    unproved.git('add', 'CHANGELOG.md');
    bounced(commit(unproved, ['-m', 'docs: changelog\n\nFixes #1']), 'no comment there opens with a `Proof:` line', 'no proof on any page');
  });

  test('every #-led body line is judged: #497 by check 7, and a # line that says kill by commit-language', () => {
    const at = (label) => ({
      497: { state: 'OPEN', url: 'https://github.com/owner/repo/issues/497', labels: [{ name: label }], comments: [] },
    });
    const building = mkWorld({ issues: at('status:building') });
    stageReadme(building);
    bounced(commit(building, ['-m', 'fix: x\n\n#497 is the ruling\n# a comment']), `${PREFIX}${T.unpassed('#497 is at status:building')}`, 'the #497 line kept');

    const passed = mkWorld({ issues: at('status:complete') });
    stageReadme(passed);
    bounced(commit(passed, ['-m', 'fix: x\n\n#497 is the ruling\n# kill the old watcher']),
      'commit-language: BLOCKED this commit: the message uses non-neutral vocabulary: kill', 'the # line git keeps');
  });

  test('a --verbose commit is judged above the scissors alone: the diff below it saying kill and #497 never reaches check 7 or commit-language', () => {
    const w = mkWorld({
      issues: { 497: { state: 'OPEN', url: 'https://github.com/owner/repo/issues/497', labels: [{ name: 'status:building' }], comments: [] } },
    });
    w.write('README.md', '# fixture\n\nkill the old watcher before #497 lands.\n');
    w.git('add', 'README.md');
    // The editor keeps git's scissors line and the diff under it, and writes the body above;
    // with no scissors in the file it exits 1, so the commit never lands.
    const editor = path.join(w.tmp, 'editor.js');
    fs.writeFileSync(editor, [
      "const fs = require('fs');",
      'const file = process.argv[2];',
      "const lines = fs.readFileSync(file, 'utf8').split('\\n');",
      "const at = lines.findIndex((line) => line.includes(' >8 '));",
      'if (at === -1) process.exit(1);',
      "fs.writeFileSync(file, ['docs: note the watcher', '', 'A plain body.', ...lines.slice(at)].join('\\n'));",
    ].join('\n'));
    const gitEditor = `"${gitPath(process.execPath)}" "${gitPath(editor)}"`;
    landed(commit(w, ['-v'], { env: { GIT_EDITOR: gitEditor } }), 'the diff text under the scissors');
  });

  test('an amend with nothing newly staged is judged on its message: two issues on one closing line bounce on check 8', () => {
    const w = mkWorld();
    const head = w.git('rev-parse', 'HEAD').trim();
    const res = commit(w, ['--amend', '-m', 'fix: x\n\nFixes #1 #2']);
    assert.strictEqual(res.code, 1, `the amend ends 1, stderr: ${res.err}`);
    assert.ok(res.err.includes(PREFIX) && res.err.includes('#2'), `stderr names the check 8 bounce, got: ${res.err}`);
    assert.strictEqual(w.git('rev-parse', 'HEAD').trim(), head, 'HEAD is still the commit the amend would have replaced');
  });

  test('a body that says kill, read from a -F file, bounces on commit-language', () => {
    const w = mkWorld();
    w.write('README.md', '# fixture, noted\n');
    w.git('add', 'README.md');
    const file = path.join(w.tmp, 'msg.txt');
    fs.writeFileSync(file, 'docs: note the watcher\n\nkill the process before a relaunch.\n');
    bounced(commit(w, ['-F', file]), 'commit-language: BLOCKED this commit: the message uses non-neutral vocabulary: kill', 'the -F body');
  });

  test('a Claude co-author line bounces on commit-attribution where the repo turns attribution off, and lands where it does not', () => {
    const line = 'Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>';
    const off = mkWorld({ files: { [`${WORKKIT_DIR}/settings.json`]: ATTRIBUTION_OFF } });
    off.write('README.md', '# fixture, noted\n');
    off.git('add', 'README.md');
    const res = commit(off, ['-m', `docs: note the fixture\n\n${line}`]);
    bounced(res, 'commit-attribution: BLOCKED this commit:', 'attribution off');
    assert.ok(res.err.includes(line), `the bounce quotes the line, got: ${res.err}`);

    const absent = mkWorld();
    absent.write('README.md', '# fixture, noted\n');
    absent.git('add', 'README.md');
    landed(commit(absent, ['-m', `docs: note the fixture\n\n${line}`]), 'no attribution setting');
  });

  test('a commit authored as Claude bounces on the identity deny where the repo turns attribution off; the same commit as the person lands', () => {
    const w = mkWorld({ files: { [`${WORKKIT_DIR}/settings.json`]: ATTRIBUTION_OFF } });
    stageReadme(w);
    const res = commit(w, ['--author', CLAUDE_IDENT, '-m', 'docs: note the fixture']);
    bounced(res, IDENTITY_DENY('author'), 'a Claude author');
    landed(commit(w, ['-m', 'docs: note the fixture']), 'the person\'s own identity');
  });

  test('a commit whose committer is Claude through GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL bounces where attribution is off', () => {
    const w = mkWorld({ files: { [`${WORKKIT_DIR}/settings.json`]: ATTRIBUTION_OFF } });
    stageReadme(w);
    const env = { GIT_COMMITTER_NAME: 'Claude', GIT_COMMITTER_EMAIL: 'noreply@anthropic.com' };
    bounced(commit(w, ['-m', 'docs: note the fixture'], { env }), IDENTITY_DENY('committer'), 'a Claude committer');
  });

  test('a Claude-authored commit lands with no attribution setting; once attribution is off its amend bounces, and --reset-author as the person lands', () => {
    const w = mkWorld();
    stageReadme(w);
    landed(commit(w, ['--author', CLAUDE_IDENT, '-m', 'docs: note the fixture']), 'no attribution setting');

    // Left unstaged, so the amend carries the docs commit's tree alone.
    w.write(`${WORKKIT_DIR}/settings.json`, ATTRIBUTION_OFF);
    const head = w.git('rev-parse', 'HEAD').trim();
    const res = commit(w, ['--amend', '-m', 'docs: note the fixture']);
    assert.strictEqual(res.code, 1, `the amend ends 1, stderr: ${res.err}`);
    assert.ok(res.err.includes(IDENTITY_DENY('author')), `the amend keeps the Claude author and meets the deny, got: ${res.err}`);
    assert.strictEqual(w.git('rev-parse', 'HEAD').trim(), head, 'HEAD is still the Claude commit');

    const reset = commit(w, ['--amend', '--reset-author', '-m', 'docs: note the fixture']);
    assert.strictEqual(reset.code, 0, `the --reset-author amend exits 0, stderr: ${reset.err}`);
    assert.strictEqual(w.git('log', '-1', '--format=%an <%ae>').trim(), 'Test <test@example.com>', 'the amended commit is the person\'s');
  });

  test('chore(release): 1.2.3 bounces on release-taken when the GitHub release v1.2.3 exists', () => {
    const w = mkWorld({ tags: ['v1.2.3'] });
    w.write('package.json', pkg('1.2.3'));
    w.git('add', 'package.json');
    bounced(commit(w, ['-m', 'chore(release): 1.2.3']), 'release-taken: BLOCKED this release commit: github-release already has v1.2.3', 'a taken tag');
  });

  test('a Merge branch subject lands', () => {
    const w = mkWorld();
    w.write('README.md', '# fixture, noted\n');
    w.git('add', 'README.md');
    landed(commit(w, ['-m', "Merge branch 'topic'"]), 'a merge subject');
  });
});

describe('githooks: reached through the engine link', () => {
  test('core.hooksPath naming the engine link\'s githooks: check 1 still bounces, and the repo\'s own hook runs once ours passed', () => {
    const w = mkWorld();
    w.git('config', 'core.hooksPath', path.join(linkedClaudeHome().link, 'githooks'));
    const ran = path.join(w.tmp, 'theirs-ran');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-commit'), appends(ran, 'ran'));
    stageUntested(w);
    bounced(commit(w, ['-m', BAD_MSG]), NEW_FILES, 'the hook found its kit through the link');
    stageTested(w);
    landed(commit(w, ['-m', BAD_MSG]), 'ours passes through the link');
    assert.strictEqual(wrote(ran), 'ran\n', 'their hook ran once, after ours');
  });

  test('workkit.hooksPath saving the kit\'s real folder under the link spelling: the commit lands once, the repo\'s own hook runs once', () => {
    const w = mkWorld();
    w.git('config', 'core.hooksPath', path.join(linkedClaudeHome().link, 'githooks'));
    const ran = path.join(w.tmp, 'theirs-ran');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-commit'), appends(ran, 'ran'));
    stageTested(w);
    w.git('config', '--local', 'workkit.hooksPath', fs.realpathSync(HOOKS));
    const before = commits(w);
    landed(commit(w, ['-m', BAD_MSG]), 'ours never chains to itself');
    assert.strictEqual(commits(w), before + 1, 'one commit landed');
    assert.strictEqual(wrote(ran), 'ran\n', 'the chain skipped the kit\'s folder to .git/hooks, which ran once');
  });
});

describe('githooks: who is judged', () => {
  test('outside a Claude session, and under WORKKIT_HOOKS_OFF=1, case 1\'s bad commit lands', () => {
    const terminal = mkWorld({ claude: false });
    stageUntested(terminal);
    landed(commit(terminal, ['-m', BAD_MSG]), 'CLAUDECODE unset');

    const disabled = mkWorld();
    stageUntested(disabled);
    landed(commit(disabled, ['-m', BAD_MSG], { env: { WORKKIT_HOOKS_OFF: '1' } }), 'WORKKIT_HOOKS_OFF=1');
  });

  test('in an opted-in repo, a commit every check passes stops in a Claude session with no node on PATH, or under a node below 22.22, naming why', () => {
    const none = mkWorld();
    stageReadme(none);
    const bare = commit(none, ['-m', 'docs: note'], { env: { PATH: noNodePath(none.ghDir) } });
    bounced(bare, NO_NODE('pre-commit'), 'no node on PATH');

    const old = mkWorld();
    stageReadme(old);
    const below = commit(old, ['-m', 'docs: note'], { env: { PATH: joinPath(recordingNode(path.join(old.dir, 'old-node'), { older: OLD_VERSION }), old.env.PATH) } });
    bounced(below, FLOOR_LINE, 'a node below the floor');
  });

  test('outside a Claude session, with no node on PATH or under a node below 22.22, the same commit lands', () => {
    const none = mkWorld({ claude: false });
    stageReadme(none);
    landed(commit(none, ['-m', 'docs: note'], { env: { PATH: noNodePath(none.ghDir) } }), 'no node on PATH');

    const old = mkWorld({ claude: false });
    stageReadme(old);
    landed(commit(old, ['-m', 'docs: note'], { env: { PATH: joinPath(recordingNode(path.join(old.dir, 'old-node'), { older: OLD_VERSION }), old.env.PATH) } }),
      'a node below the floor');
  });

  test('WORKKIT_HOOKS_OFF=1 in a Claude session in an opted-in repo: with no node on PATH, or under a node below 22.22, the commit lands with no line and no node started', () => {
    const none = mkWorld();
    stageReadme(none);
    const bare = commit(none, ['-m', 'docs: note'], { env: { WORKKIT_HOOKS_OFF: '1', PATH: noNodePath(none.ghDir) } });
    landed(bare, 'no node on PATH');
    assert.ok(!bare.err.includes(NO_NODE('pre-commit')), `no line about node, got: ${bare.err}`);

    const old = mkWorld();
    const log = path.join(old.dir, 'node.argv');
    stageReadme(old);
    const below = commit(old, ['-m', 'docs: note'],
      { env: { WORKKIT_HOOKS_OFF: '1', PATH: joinPath(recordingNode(path.join(old.dir, 'old-node'), { log, older: OLD_VERSION }), old.env.PATH) } });
    landed(below, 'a node below the floor');
    assert.ok(!below.err.includes(FLOOR_LINE), `no floor line, got: ${below.err}`);
    assert.strictEqual(readArgv(log).length, 0, `no node started, got: ${JSON.stringify(readArgv(log))}`);
  });

  test('a Claude session in a repo whose .workkit/settings.json says "enabled": false, or holds no enabled key: case 1\'s bad commit lands with no line of ours', () => {
    for (const [shape, settings] of [['enabled false', '{\n  "enabled": false\n}\n'], ['no enabled key', '{\n  "commit": { "attribution": false }\n}\n']]) {
      const w = mkWorld({ files: { [`${WORKKIT_DIR}/settings.json`]: settings } });
      stageUntested(w);
      const res = commit(w, ['-m', BAD_MSG]);
      landed(res, shape);
      assert.ok(!res.err.includes(PREFIX) && !res.err.includes('workkit'), `${shape}: no line of ours, got: ${res.err}`);
    }
  });

  test('a Claude session in a repo with no .workkit/settings.json and no node on PATH: the commit lands', () => {
    const w = mkWorld({ optIn: false });
    stageReadme(w);
    landed(commit(w, ['-m', 'docs: note'], { env: { PATH: noNodePath(w.ghDir) } }), 'not opted in');
  });

  test('the suite\'s node the one node on a PATH of system tools: the CHANGELOG check runs under it and judges', () => {
    const w = mkWorld();
    w.write('CHANGELOG.md', CHANGELOG('- An essay entry with no issue link.'));
    w.git('add', 'CHANGELOG.md');
    const res = commit(w, ['-m', 'docs: changelog'], { env: { PATH: systemPathWith(w.ghDir, NODE_DIR) } });
    bounced(res, 'does not match the format', 'the linter ran under the one node on PATH');
    assert.ok(!res.err.includes('check 3 stood down'), `never a stand-down, got: ${res.err}`);
  });

  test('a judged commit starts node once in each of pre-commit and commit-msg, and once in no other hook; outside a Claude session none', () => {
    for (const [who, claude, wanted] of [['a Claude session', true, ['pre-commit', 'commit-msg']], ['the owner\'s terminal', false, []]]) {
      const w = mkWorld({ claude });
      const log = path.join(w.dir, 'node.argv');
      stageReadme(w);
      landed(commit(w, ['-m', 'docs: note'], { env: { PATH: joinPath(recordingNode(path.join(w.dir, 'counting-node'), { log }), w.env.PATH) } }), who);
      const starts = readArgv(log);
      assert.deepStrictEqual(starts.map((argv) => argv[1]), wanted, `${who}: one judge per judged hook, got: ${JSON.stringify(starts)}`);
    }
  });

  test('--no-verify skips the hooks: case 1\'s bad commit lands', () => {
    const w = mkWorld();
    stageUntested(w);
    landed(commit(w, ['--no-verify', '-m', BAD_MSG]), '--no-verify');
  });
});

describe('githooks: the repo\'s own hooks run after ours', () => {
  test('.git/hooks/pre-commit does not run when ours bounced, and runs once ours passed', () => {
    const w = mkWorld();
    const ran = path.join(w.tmp, 'theirs-ran');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-commit'), appends(ran, 'ran'));
    stageUntested(w);
    bounced(commit(w, ['-m', BAD_MSG]), NEW_FILES, 'ours bounces first');
    assert.ok(!fs.existsSync(ran), 'their hook never ran behind our bounce');
    stageTested(w);
    landed(commit(w, ['-m', BAD_MSG]), 'ours passes');
    assert.strictEqual(fs.readFileSync(ran, 'utf8'), 'ran\n', 'their hook ran once, after ours');
  });

  test('a copy of the kit with no workflow/lib/*.sh file: its hooks judge, then chain to the repo\'s own', () => {
    const w = mkWorld({ hooks: path.join(kitWithoutShellLibs(), 'workflow', 'githooks') });
    const ran = path.join(w.tmp, 'theirs-ran');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-commit'), appends(ran, 'ran'));
    stageUntested(w);
    bounced(commit(w, ['-m', BAD_MSG]), NEW_FILES, 'the copy judges');
    assert.strictEqual(wrote(ran), '', 'their hook never ran behind the bounce');
    stageTested(w);
    landed(commit(w, ['-m', BAD_MSG]), 'the copy passes');
    assert.strictEqual(wrote(ran), 'ran\n', 'their hook ran once, after ours');
  });

  test('workkit.hooksPath naming another kit\'s hooks folder: the chain passes over it to .git/hooks', () => {
    const w = mkWorld();
    const other = path.join(w.dir, 'other', 'workflow', 'githooks');
    const otherRan = path.join(w.tmp, 'other-kit-ran');
    const ran = path.join(w.tmp, 'theirs-ran');
    for (const hook of ['pre-commit', 'commit-msg']) hookAt(path.join(other, hook), appends(otherRan, hook));
    fs.writeFileSync(path.join(other, 'judge.js'), '');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-commit'), appends(ran, 'ran'));
    w.git('config', '--local', 'workkit.hooksPath', other);
    stageTested(w);
    landed(commit(w, ['-m', BAD_MSG]), 'ours passes');
    assert.strictEqual(wrote(otherRan), '', 'the other kit\'s hooks never ran');
    assert.strictEqual(wrote(ran), 'ran\n', '.git/hooks/pre-commit ran once in its place');
  });

  test('the folder workkit.hooksPath saved holds a pre-commit that refuses: the commit ends 1 after ours passed', () => {
    const w = mkWorld();
    const saved = path.join(w.repo, '.husky', '_');
    hookAt(path.join(saved, 'pre-commit'), "process.stderr.write('theirs: refused\\n');\nprocess.exitCode = 1;");
    w.git('config', '--local', 'workkit.hooksPath', saved);
    stageTested(w);
    const res = commit(w, ['-m', BAD_MSG]);
    bounced(res, 'theirs: refused', 'their refusal');
    assert.ok(!res.err.includes(PREFIX), `ours passed, so no bounce of ours, got: ${res.err}`);
  });

  test('a repo\'s own folder that merely ends /workflow/githooks is saved by the heal, and a good commit runs its hook once', () => {
    const w = mkWorld();
    const own = path.join(w.repo, 'tools', 'workflow', 'githooks');
    const ran = path.join(w.tmp, 'own-ran');
    hookAt(path.join(own, 'pre-commit'), appends(ran, 'ran'));
    w.git('config', 'core.hooksPath', own);
    const healed = runScript(w.repo, { pathPrefix: makeGhStub().binDir });
    assert.strictEqual(healed.code, 0, `the heal runs clean: ${healed.output}`);
    assert.strictEqual(w.git('config', '--local', 'workkit.hooksPath').trim(), own, 'the repo\'s own folder is saved for ours to chain to');
    assert.strictEqual(fs.realpathSync(w.git('config', '--local', 'core.hooksPath').trim()), fs.realpathSync(HOOKS), 'core.hooksPath is ours');
    stageTested(w);
    landed(commit(w, ['-m', BAD_MSG]), 'ours passes');
    assert.strictEqual(wrote(ran), 'ran\n', 'the saved folder\'s pre-commit ran once through the chain');
  });

  test('outside a Claude session the repo\'s own hook still runs', () => {
    const w = mkWorld({ claude: false });
    const ran = path.join(w.tmp, 'theirs-ran');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-commit'), appends(ran, 'ran'));
    stageUntested(w);
    landed(commit(w, ['-m', BAD_MSG]), 'the owner\'s terminal');
    assert.strictEqual(fs.readFileSync(ran, 'utf8'), 'ran\n', 'their hook ran');
  });
});

describe('githooks: the ship guard reads the session\'s ship pass', () => {
  // The session whose pass the case plants under its own machine folder.
  const SESSION = { CLAUDE_CODE_SESSION_ID: SESSION_ID };
  // The repo's root as git prints it, the spelling a shipped line names.
  const rootOf = (w) => w.git('rev-parse', '--show-toplevel').trim();
  // A new commit made outside the session, unjudged, so the next push sends something.
  const commitUnjudged = (w, rel) => {
    w.write(rel, `# ${rel}\n`);
    w.git('add', rel);
    w.git('commit', '-q', '-m', `docs: add ${rel}`);
  };
  const remoteOf = (w, name = 'remote.git') => {
    const bare = path.join(w.dir, name);
    w.git('init', '-q', '--bare', bare);
    return bare;
  };
  // A bare remote whose own hook refuses every push while `flag` is there.
  const refusingRemote = (w, flag) => {
    const bare = remoteOf(w);
    hookAt(path.join(bare, 'hooks', 'pre-receive'), refusesWhile(flag));
    return bare;
  };
  // The bare remote's branches, each with the commit it is at.
  const branchesOf = (w, bare) => Object.fromEntries(w.git('--git-dir', bare, 'for-each-ref', '--format=%(refname:lstrip=2) %(objectname)', 'refs/heads')
    .split('\n').filter(Boolean).map((line) => line.split(' ')));
  // The commit main names on the bare remote, null while it has none.
  const remoteMain = (w, bare) => branchesOf(w, bare).main ?? null;
  const push = (w, bare, env = SESSION) => attempt(w, 'git', ['push', '-q', bare, 'main'], { env });
  // An open issue every commit-gate check passes: at status:complete, its Proof: comment there, `agent:ok` as given.
  const issue = (n, agentOk) => ({
    state: 'OPEN',
    url: `https://github.com/owner/repo/issues/${n}`,
    labels: [{ name: 'status:complete' }, ...(agentOk ? [{ name: 'agent:ok' }] : [])],
    comments: [{ body: 'Proof: unit: npm test' }],
  });
  const entry = (n) => `- [#${n}](https://github.com/owner/repo/issues/${n}) - The thing the issue asked for.`;
  // The CHANGELOG entries of `fixes` staged, and a message closing each on its own line.
  const stageFixes = (w, fixes) => {
    w.write('CHANGELOG.md', CHANGELOG(...fixes.map(entry)));
    w.git('add', 'CHANGELOG.md');
    return `docs: changelog\n\n${fixes.map((n) => `Fixes #${n}`).join('\n')}`;
  };

  test('case 22: a commit in a Claude session under an empty ship pass is refused and lands nothing; under a pass holding commit it lands', () => {
    const w = mkWorld();
    stageReadme(w);
    plantPass(w);
    bounced(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'ship', 'an empty ship pass');
    plantPass(w, 'commit');
    landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'a pass holding commit');
  });

  test('cases 23 and 58: a push under an empty ship pass is refused, the remote does not move and the repo\'s own pre-push never runs, so no push inside it starts; under a pass holding push it goes through, and that hook runs', () => {
    const w = mkWorld();
    const ran = path.join(w.tmp, 'pre-push-ran');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-push'), appends(ran, 'ran'));
    const bare = remoteOf(w);
    plantPass(w);
    const refused = push(w, bare);
    assert.notStrictEqual(refused.code, 0, `the push under an empty pass ends non-zero, stderr: ${refused.err}`);
    assert.ok(refused.err.includes('ship'), `stderr names the words that open a push, got: ${refused.err}`);
    assert.strictEqual(remoteMain(w, bare), null, 'the remote holds no main');
    assert.strictEqual(wrote(ran), '', 'their pre-push never ran');

    plantPass(w, 'push');
    const res = push(w, bare);
    assert.strictEqual(res.code, 0, `the push under a pass holding push exits 0, stderr: ${res.err}`);
    assert.strictEqual(remoteMain(w, bare), w.git('rev-parse', 'HEAD').trim(), 'the remote main is the pushed commit');
    assert.strictEqual(wrote(ran), 'ran\n', 'their pre-push ran once, after ours');
  });

  test('case 30: a push under a pass holding push hands the repo\'s own pre-push git\'s ref line on its stdin', () => {
    const w = mkWorld();
    const got = path.join(w.tmp, 'pre-push-stdin');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-push'), `require('fs').appendFileSync(${JSON.stringify(got)}, require('fs').readFileSync(0, 'utf8'));`);
    const bare = remoteOf(w);
    plantPass(w, 'push');
    const res = push(w, bare);
    assert.strictEqual(res.code, 0, `the push exits 0, stderr: ${res.err}`);
    const head = w.git('rev-parse', 'HEAD').trim();
    const lines = wrote(got).split('\n').filter(Boolean);
    assert.strictEqual(lines.length, 1, `their pre-push read one ref line, got: ${JSON.stringify(wrote(got))}`);
    assert.strictEqual(lines[0].startsWith(`refs/heads/main ${head} `), true, `git's ref line reached their pre-push: the local ref and the sha, got: ${lines[0]}`);
  });

  test('case 33: a push with nothing to send goes through under an empty ship pass with no line of the guard, the repo\'s own pre-push still runs, and a held push is not used up', () => {
    const w = mkWorld();
    const ran = path.join(w.tmp, 'pre-push-ran');
    hookAt(path.join(w.repo, '.git', 'hooks', 'pre-push'), `require('fs').appendFileSync(${JSON.stringify(ran)}, 'ran:' + require('fs').readFileSync(0, 'utf8'));`);
    const bare = remoteOf(w);
    plantPass(w, 'push');
    assert.strictEqual(push(w, bare).code, 0, 'the first push, which sends main, exits 0');

    plantPass(w);
    fs.rmSync(ran, { force: true });
    const res = push(w, bare);
    assert.strictEqual(res.code, 0, `the push that sends nothing exits 0, stderr: ${res.err}`);
    assert.strictEqual(res.err.includes('ship'), false, `no line from the ship guard, got: ${res.err}`);
    assert.strictEqual(wrote(ran), 'ran:', 'their pre-push ran once, with no ref line on its stdin');

    plantPass(w, 'push');
    assert.strictEqual(push(w, bare).code, 0, 'the push that sends nothing, under push');
    assert.deepStrictEqual(heldLines(w), ['push'], 'the pass still holds push');
  });

  test('case 28: a merge in progress in a Claude session under an empty ship pass: git merge --no-ff lands its merge commit', () => {
    const w = mkWorld();
    // The branch and its commit made outside the session, unjudged, before the pass is empty.
    w.git('switch', '-q', '-c', 'topic');
    w.write('lib/topic.md', '# topic\n');
    w.git('add', 'lib/topic.md');
    w.git('commit', '-q', '-m', 'docs: topic note');
    w.git('switch', '-q', 'main');
    plantPass(w, '');
    const res = attempt(w, 'git', ['merge', '--no-ff', '-m', "Merge branch 'topic'", 'topic'], { env: SESSION });
    landed(res, 'the merge under an empty pass');
    const parents = w.git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ');
    assert.strictEqual(parents.length, 3, `HEAD is a merge commit of two parents, got: ${parents.join(' ')}`);
  });

  test('case 29: under an empty ship pass a commit is refused when its Fixes issue lacks agent:ok, when only some of its issues carry it, and when it has no Fixes line', () => {
    const tries = [
      ['an issue without agent:ok', { 1: issue(1, false) }, [1]],
      ['one of two issues with agent:ok', { 1: issue(1, true), 2: issue(2, false) }, [1, 2]],
      ['no Fixes line', {}, []],
    ];
    for (const [what, issues, fixes] of tries) {
      const w = mkWorld({ issues });
      let message = 'docs: note';
      if (fixes.length) message = stageFixes(w, fixes);
      else stageReadme(w);
      plantPass(w, '');
      bounced(commit(w, ['-m', message], { env: SESSION }), 'ship', what);
    }
  });

  test('case 31: in a cloud session under an empty ship pass, a commit lands and a push moves the remote', () => {
    const w = mkWorld();
    const env = { ...SESSION, CLAUDE_CODE_REMOTE: 'true' };
    plantPass(w, '');
    stageReadme(w);
    landed(commit(w, ['-m', 'docs: note'], { env }), 'a cloud commit');
    const bare = remoteOf(w);
    const pushed = push(w, bare, env);
    assert.strictEqual(pushed.code, 0, `the cloud push exits 0, stderr: ${pushed.err}`);
    assert.strictEqual(remoteMain(w, bare), w.git('rev-parse', 'HEAD').trim(), 'the remote main is the pushed commit');
  });

  test('case 32: under an empty ship pass, a commit whose Fixes line names an issue gh cannot answer for is refused, the line naming that issue as one it could not read', () => {
    const w = mkWorld();
    const message = stageFixes(w, [7]);
    plantPass(w, '');
    const res = commit(w, ['-m', message], { env: SESSION });
    bounced(res, 'could not read', 'an issue gh cannot answer for');
    // commit-gate notes the same unread issue on a line of its own, which is no refusal.
    const line = res.err.split('\n').find((l) => l.includes('could not read') && l.includes('#7') && !l.startsWith('commit-gate:'));
    assert.notStrictEqual(line, undefined, `a line beside commit-gate's names #7 as one that could not be read, got: ${res.err}`);
  });

  test('case 24: outside a Claude session, under WORKKIT_HOOKS_OFF=1, in a repo not opted in, or with no pass file, the guard says nothing and the commit and push go on', () => {
    const worlds = [
      ['outside a Claude session', mkWorld({ claude: false }), true, {}],
      ['WORKKIT_HOOKS_OFF=1', mkWorld(), true, { WORKKIT_HOOKS_OFF: '1' }],
      ['a repo not opted in', mkWorld({ optIn: false }), true, {}],
      ['no pass file', mkWorld(), false, {}],
    ];
    for (const [who, w, planted, extra] of worlds) {
      if (planted) plantPass(w, '');
      const env = { ...SESSION, ...extra };
      stageReadme(w);
      const made = commit(w, ['-m', 'docs: note'], { env });
      landed(made, who);
      assert.strictEqual(made.err.includes('ship'), false, `${who}: no line of the guard on the commit, got: ${made.err}`);
      const bare = remoteOf(w);
      const pushed = push(w, bare, env);
      assert.strictEqual(pushed.code, 0, `${who}: the push exits 0, stderr: ${pushed.err}`);
      assert.strictEqual(pushed.err.includes('ship'), false, `${who}: no line of the guard on the push, got: ${pushed.err}`);
      assert.strictEqual(remoteMain(w, bare), w.git('rev-parse', 'HEAD').trim(), `${who}: the remote main is the pushed commit`);
    }
  });

  test('case 25: a commit whose Fixes line names an issue carrying agent:ok lands under an empty ship pass, and the pass holds that repo\'s agent:ok line afterwards, never ship', () => {
    const w = mkWorld({ issues: { 1: issue(1, true) } });
    const message = stageFixes(w, [1]);
    plantPass(w);
    landed(commit(w, ['-m', message], { env: SESSION }), 'the owner\'s agent:ok on #1');
    assert.deepStrictEqual(heldLines(w), [`agent:ok ${w.git('rev-parse', '--show-toplevel').trim()}`], 'the pass holds the repo\'s agent:ok line');
  });

  test('case 36: a pass holding commit lets one commit land and is then without commit, and git refuses the second; commit held twice lets two land', () => {
    const w = mkWorld();
    plantPass(w, 'commit');
    stageReadme(w);
    landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'the first commit');
    assert.strictEqual(heldLines(w).includes('commit'), false, `the pass holds no commit, got: ${JSON.stringify(heldLines(w))}`);
    w.write('second.md', '# second\n');
    w.git('add', 'second.md');
    bounced(commit(w, ['-m', 'docs: second note'], { env: SESSION }), 'ship', 'the second commit');

    const twice = mkWorld();
    plantPass(twice, 'commit', 'commit');
    for (const rel of ['one.md', 'two.md']) {
      twice.write(rel, `# ${rel}\n`);
      twice.git('add', rel);
      landed(commit(twice, ['-m', `docs: add ${rel}`], { env: SESSION }), `the commit of ${rel} under commit twice`);
    }
    assert.deepStrictEqual(recordLines(twice).map((line) => recordOf(line).kind).filter((kind) => kind === 'used'), ['used'], `the second use took the place of the first one's record, got: ${recordLines(twice)}`);
  });

  test('case 13: a push the remote refuses, or the repo\'s own pre-push, goes through again on the same yes until it lands; the next push is refused', () => {
    const stops = [
      ['the remote', (w, flag) => refusingRemote(w, flag)],
      ['the repo\'s own pre-push', (w, flag) => {
        hookAt(path.join(w.repo, '.git', 'hooks', 'pre-push'), refusesWhile(flag));
        return remoteOf(w);
      }],
    ];
    for (const [who, mkRemote] of stops) {
      const w = mkWorld();
      const flag = path.join(w.tmp, 'refuse');
      fs.writeFileSync(flag, '');
      const bare = mkRemote(w, flag);
      plantPass(w, 'push');
      for (const nth of ['first', 'second']) {
        const res = push(w, bare);
        assert.notStrictEqual(res.code, 0, `${who}, the ${nth} try: the push ends non-zero, stderr: ${res.err}`);
        assert.ok(res.err.includes(THEIR_REFUSAL), `${who}, the ${nth} try: the guard let it through, got: ${res.err}`);
      }
      // What the refusal asked for, committed on top: the retry sends it too.
      commitUnjudged(w, 'fix.md');
      fs.rmSync(flag);
      const res = push(w, bare);
      assert.strictEqual(res.code, 0, `${who}: the third try exits 0, stderr: ${res.err}`);
      const sent = w.git('rev-parse', 'HEAD').trim();
      assert.strictEqual(remoteMain(w, bare), sent, `${who}: the remote main is the pushed commit`);
      commitUnjudged(w, 'next.md');
      assert.notStrictEqual(push(w, bare).code, 0, `${who}: the push after the one that landed`);
      assert.strictEqual(remoteMain(w, bare), sent, `${who}: the remote did not move`);
    }
  });

  test('case 13: one yes opens no second push: not one with a ref more than the failed one, and not the same branch to another remote once it landed', () => {
    const w = mkWorld();
    const flag = path.join(w.tmp, 'refuse');
    fs.writeFileSync(flag, '');
    const bare = refusingRemote(w, flag);
    const other = remoteOf(w, 'other.git');
    plantPass(w, 'push');
    assert.ok(push(w, bare).err.includes(THEIR_REFUSAL), 'the first push reached the remote');
    fs.rmSync(flag);

    const wider = attempt(w, 'git', ['push', '-q', bare, 'main', 'main:refs/heads/live'], { env: SESSION });
    assert.notStrictEqual(wider.code, 0, `the push with a ref more ends non-zero, stderr: ${wider.err}`);
    assert.strictEqual(remoteMain(w, bare), null, 'the remote holds no main');

    assert.strictEqual(push(w, bare).code, 0, 'the retry of the first push exits 0');
    const elsewhere = push(w, other);
    assert.notStrictEqual(elsewhere.code, 0, `the push to the other remote ends non-zero, stderr: ${elsewhere.err}`);
    assert.strictEqual(remoteMain(w, other), null, 'the other remote holds no main');
  });

  test('case 14: a commit the repo\'s own commit-msg refuses goes through again on the same yes until it lands, on a branch with no commit yet too; the next commit is refused', () => {
    const branches = [
      ['a branch with commits', () => {}],
      ['a branch with no commit yet', (w) => { w.git('symbolic-ref', 'HEAD', 'refs/heads/fresh'); w.git('read-tree', '--empty'); }],
    ];
    for (const [where, prepare] of branches) {
      const w = mkWorld();
      prepare(w);
      const flag = path.join(w.tmp, 'refuse');
      fs.writeFileSync(flag, '');
      hookAt(path.join(w.repo, '.git', 'hooks', 'commit-msg'), refusesWhile(flag));
      stageReadme(w);
      plantPass(w, 'commit');
      for (const nth of ['first', 'second']) {
        bounced(commit(w, ['-m', 'docs: note'], { env: SESSION }), THEIR_REFUSAL, `${where}, the ${nth} try, which the guard let through`);
      }
      fs.rmSync(flag);
      landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), `${where}: the third try`);
      w.write('second.md', '# second\n');
      w.git('add', 'second.md');
      bounced(commit(w, ['-m', 'docs: second note'], { env: SESSION }), 'ship', `${where}: the commit after the one that landed`);
    }
  });

  test('case 14: one yes opens no second commit: HEAD back at the commit the first was made on, by a new branch or a reset, is refused', () => {
    for (const back of [['switch', '-q', '-c', 'topic', 'HEAD~1'], ['reset', '-q', '--hard', 'HEAD~1']]) {
      const w = mkWorld();
      plantPass(w, 'commit');
      stageReadme(w);
      landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'the commit he said yes to');
      w.git(...back);
      stageReadme(w);
      bounced(commit(w, ['-m', 'docs: note again'], { env: SESSION }), 'ship-guard: BLOCKED this commit', `after git ${back.join(' ')}`);
    }
  });

  test('a repo whose HEAD keeps no log (core.logAllRefUpdates=false and no logs/HEAD): a commit HEAD is put back under is refused, never read as a retry, and so is one the repo\'s own commit-msg refused', () => {
    const noLog = (w) => {
      w.git('config', 'core.logAllRefUpdates', 'false');
      fs.rmSync(path.join(w.repo, '.git', 'logs', 'HEAD'), { force: true });
    };
    const w = mkWorld();
    noLog(w);
    plantPass(w, 'commit');
    stageReadme(w);
    landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'the commit he said yes to');
    w.git('reset', '-q', '--hard', 'HEAD~1');
    stageReadme(w);
    bounced(commit(w, ['-m', 'docs: note again'], { env: SESSION }), 'ship-guard: BLOCKED this commit', 'HEAD put back with no log to tell');

    const refused = mkWorld();
    noLog(refused);
    const flag = path.join(refused.tmp, 'refuse');
    fs.writeFileSync(flag, '');
    hookAt(path.join(refused.repo, '.git', 'hooks', 'commit-msg'), refusesWhile(flag));
    stageReadme(refused);
    plantPass(refused, 'commit');
    bounced(commit(refused, ['-m', 'docs: note'], { env: SESSION }), THEIR_REFUSAL, 'the try the guard let through');
    fs.rmSync(flag);
    bounced(commit(refused, ['-m', 'docs: note'], { env: SESSION }), 'ship-guard: BLOCKED this commit', 'no log, no retry: the safe side');
  });

  // The world's ship pass planted again as an owner `message` leaves it, the prompt's own edits over it (answered).
  const afterMessage = async (w, message) => {
    const { passes } = await answered(passesOf({ ship: fs.readFileSync(passFile(w), 'utf8') }), message);
    plantPass(w, passes.ship);
  };

  test('case 28: a commit the repo\'s own commit-msg refused, then an owner message with no word, then the same commit: refused, its line naming commit', async () => {
    const w = mkWorld();
    const flag = path.join(w.tmp, 'refuse');
    fs.writeFileSync(flag, '');
    hookAt(path.join(w.repo, '.git', 'hooks', 'commit-msg'), refusesWhile(flag));
    stageReadme(w);
    plantPass(w, 'commit');
    bounced(commit(w, ['-m', 'docs: note'], { env: SESSION }), THEIR_REFUSAL, 'the try the guard let through');
    await afterMessage(w, 'thanks, looking at it now');
    fs.rmSync(flag);
    const again = commit(w, ['-m', 'docs: note'], { env: SESSION });
    bounced(again, 'ship-guard: BLOCKED this commit', 'the same commit after his message');
    assert.ok(again.err.includes(OPENS('commit')), `the line names the word commit, got: ${again.err}`);
  });

  test('case 29: a tag pushed under push, deleted on the remote, then pushed again after an owner message: refused', async () => {
    const w = mkWorld();
    const bare = remoteOf(w);
    const remoteTag = () => spawnSync('git', ['--git-dir', bare, 'rev-parse', '--verify', '-q', 'refs/tags/v9.9.9'], { env: w.env, encoding: 'utf8' }).status === 0;
    const pushTag = () => attempt(w, 'git', ['push', '-q', bare, 'refs/tags/v9.9.9'], { env: SESSION });
    w.git('tag', 'v9.9.9');
    plantPass(w, 'push');
    const first = pushTag();
    assert.strictEqual(first.code, 0, `the tag push under push exits 0, stderr: ${first.err}`);
    w.git('--git-dir', bare, 'tag', '-d', 'v9.9.9');
    assert.strictEqual(remoteTag(), false, 'the tag is gone from the remote');
    await afterMessage(w, 'ok, thanks');
    const again = pushTag();
    assert.notStrictEqual(again.code, 0, `the tag pushed again ends non-zero, stderr: ${again.err}`);
    assert.ok(again.err.includes('ship-guard: BLOCKED this push'), `the guard refused it, got: ${again.err}`);
    assert.strictEqual(remoteTag(), false, 'the remote holds no tag');
  });

  test('a push is judged by the remote\'s state alone: a branch pushed to a named remote, whose remote copy git logs, and put back there goes again on the grant it used, as a tag does', () => {
    for (const [ref, remoteRef] of [['main', 'refs/heads/main'], ['refs/tags/v9.9.9', 'refs/tags/v9.9.9']]) {
      const w = mkWorld();
      const bare = remoteOf(w);
      w.git('remote', 'set-url', 'origin', bare);
      w.git('tag', 'v9.9.9');
      plantPass(w, 'push');
      const first = attempt(w, 'git', ['push', '-q', 'origin', ref], { env: SESSION });
      assert.strictEqual(first.code, 0, `${ref}: the push under push exits 0, stderr: ${first.err}`);
      w.git('--git-dir', bare, 'update-ref', '-d', remoteRef);
      const again = attempt(w, 'git', ['push', '-q', 'origin', ref], { env: SESSION });
      assert.strictEqual(again.code, 0, `${ref}: the same push again goes through on the grant it used, stderr: ${again.err}`);
      const there = spawnSync('git', ['--git-dir', bare, 'rev-parse', '--verify', '-q', remoteRef], { env: w.env, encoding: 'utf8' });
      assert.strictEqual(there.stdout.trim(), w.git('rev-parse', ref).trim(), `${ref}: the remote holds the pushed commit`);
    }
  });

  test('case 32: a push by hand while deploy is held is refused, its line naming the repo\'s own deploy script, npm run release in a release-only repo, and never workkit ship deploy', () => {
    for (const [scripts, named] of [[{ release: 'echo released' }, 'npm run release'], [{ deploy: 'echo deployed', release: 'echo released' }, 'npm run deploy']]) {
      const w = mkWorld({ files: { 'package.json': `${JSON.stringify({ name: 'fixture', version: '1.2.2', scripts: { test: 'exit 0', ...scripts } }, null, 2)}\n` } });
      const bare = remoteOf(w);
      plantPass(w, 'deploy');
      const res = push(w, bare);
      assert.notStrictEqual(res.code, 0, `${named}: the push ends non-zero, stderr: ${res.err}`);
      assert.deepStrictEqual(res.err.match(/npm run (?:deploy|release)|workkit ship deploy/g), [named], `${named}: the one command the line names, got: ${res.err}`);
      assert.strictEqual(remoteMain(w, bare), null, `${named}: the remote holds no main`);
    }
  });

  test('cases 14 and 33: a question alone opens no commit; "102 yes" to it lets one commit land, then git refuses a second, and a push all along', async () => {
    const w = mkWorld();
    const bare = remoteOf(w);
    const reply = '- **102. Want me to commit the staged files on main, with no push?**';
    const asked = stopped(passesOf(), reply);
    plantPass(w, asked.ship);
    stageReadme(w);
    bounced(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'ship', 'the question alone');
    const { passes } = await answered(asked, '102 yes', { reader: { approve: /question 102\]/ }, agent: reply });
    plantPass(w, passes.ship);
    assert.notStrictEqual(push(w, bare).code, 0, 'a push on the yes to a commit');
    assert.strictEqual(remoteMain(w, bare), null, 'the remote holds no main');
    landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'the commit he said yes to');
    w.write('second.md', '# second\n');
    w.git('add', 'second.md');
    bounced(commit(w, ['-m', 'docs: second note'], { env: SESSION }), 'ship', 'the second commit');
  });

  test('case 58: a commit on his own word lands and clears a waiting commit ask', () => {
    const w = mkWorld();
    plantPass(w, 'commit', 'ask old - commit - 1 Commit the 12 files?', 'ask new 6.1 push - 1 Push main?');
    stageReadme(w);
    landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'the commit');
    assert.deepStrictEqual(heldLines(w), ['ask new 6.1 push - 1 Push main?'], 'the push ask alone waits');
  });

  test('case 46: a commit under a pass holding commit in a file that can be read and not written is refused, the line saying the pass could not be written', { skip: skipWithoutModes('a pass file that cannot be written') }, () => {
    const w = mkWorld();
    plantPass(w, 'commit');
    stageReadme(w);
    const unlock = lockPass(w);
    try {
      const res = commit(w, ['-m', 'docs: note'], { env: SESSION });
      bounced(res, 'pass', 'a pass that cannot be written');
      assert.match(res.err, NOT_WRITTEN, `the line says the pass could not be written, got: ${res.err}`);
    } finally {
      unlock();
    }
  });

  test('an agent:ok commit under an empty ship pass in such a file is refused, the line saying the pass could not be written, never that another call used the grant', { skip: skipWithoutModes('a pass file that cannot be written') }, () => {
    const w = mkWorld({ issues: { 1: issue(1, true) } });
    const message = stageFixes(w, [1]);
    plantPass(w);
    const unlock = lockPass(w);
    try {
      const res = commit(w, ['-m', message], { env: SESSION });
      bounced(res, 'pass', 'an agent:ok commit whose ship cannot be opened');
      const refusal = res.err.slice(res.err.indexOf('ship-guard: ')).trimEnd();
      assert.ok(isUnrecorded(refusal, 'ship-guard', 'commit'), `the one refusal of a grant not written down, got: ${res.err}`);
    } finally {
      unlock();
    }
  });

  test('under ship with a commit held beside it, in such a file: the commit lands, one line saying the grant it would use up is still held', { skip: skipWithoutModes('a pass file that cannot be written') }, () => {
    const w = mkWorld();
    plantPass(w, 'ship', 'commit');
    stageReadme(w);
    const unlock = lockPass(w);
    try {
      const res = commit(w, ['-m', 'docs: note'], { env: SESSION });
      landed(res, 'the commit ship covers');
      const told = res.err.split('\n').filter((line) => line.startsWith('ship-guard: '));
      assert.strictEqual(told.length, 1, `one line of the guard, got: ${res.err}`);
      assert.match(told[0], /^ship-guard: a word of his covers this commit, but .+, so the grant it would use up is still held\.$/);
    } finally {
      unlock();
    }
  });

  test('case 49: a push under a pass holding push in a file that can be read and not written is refused, and the remote does not move', { skip: skipWithoutModes('a pass file that cannot be written') }, () => {
    const w = mkWorld();
    const bare = remoteOf(w);
    plantPass(w, 'push');
    const unlock = lockPass(w);
    try {
      const res = push(w, bare);
      assert.notStrictEqual(res.code, 0, `the push ends non-zero, stderr: ${res.err}`);
      assert.strictEqual(remoteMain(w, bare), null, 'the remote holds no main');
      assert.match(res.err, NOT_WRITTEN, `the line says the pass could not be written, got: ${res.err}`);
    } finally {
      unlock();
    }
  });

  test('case 37: a pass holding push lets one push that sends something through, and git refuses the second', () => {
    const w = mkWorld();
    const bare = remoteOf(w);
    plantPass(w, 'push');
    assert.strictEqual(push(w, bare).code, 0, 'the first push exits 0');
    const first = remoteMain(w, bare);
    assert.strictEqual(first, w.git('rev-parse', 'HEAD').trim(), 'the remote main is the first pushed commit');
    commitUnjudged(w, 'second.md');
    const second = push(w, bare);
    assert.notStrictEqual(second.code, 0, `the second push ends non-zero, stderr: ${second.err}`);
    assert.ok(second.err.includes('ship'), `stderr names the words that open a push, got: ${second.err}`);
    assert.strictEqual(remoteMain(w, bare), first, 'the remote did not move');
  });

  test('case 38: a pass holding ship lets two commits and two pushes through, and still holds ship', () => {
    const w = mkWorld();
    const bare = remoteOf(w);
    plantPass(w, 'ship');
    for (const rel of ['one.md', 'two.md']) {
      w.write(rel, `# ${rel}\n`);
      w.git('add', rel);
      landed(commit(w, ['-m', `docs: add ${rel}`], { env: SESSION }), `the commit of ${rel}`);
      const pushed = push(w, bare);
      assert.strictEqual(pushed.code, 0, `the push after ${rel} exits 0, stderr: ${pushed.err}`);
      assert.strictEqual(remoteMain(w, bare), w.git('rev-parse', 'HEAD').trim(), `the remote main is the commit of ${rel}`);
    }
    assert.deepStrictEqual(heldLines(w), ['ship'], 'the pass still holds ship');
  });

  test('case 39: a pass holding commit still holds it after commit-gate or commit-language refuses a commit at commit-msg, and the next good commit lands', () => {
    const w = mkWorld();
    plantPass(w, 'commit');
    stageReadme(w);
    bounced(commit(w, ['-m', 'docs: note\n\nFixes #1 #2'], { env: SESSION }), PREFIX, 'commit-gate\'s two issues on one closing line');
    assert.deepStrictEqual(heldLines(w), ['commit'], 'the pass still holds commit after commit-gate');
    bounced(commit(w, ['-m', 'docs: note\n\nkill the old watcher.'], { env: SESSION }), 'commit-language: BLOCKED this commit', 'commit-language\'s word');
    assert.deepStrictEqual(heldLines(w), ['commit'], 'the pass still holds commit after commit-language');
    landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'the good commit');
  });

  // `workkit ship <stage>` in the session, the message on stdin.
  const shipStage = (w, stage, input) => runShip({ ...w, env: { ...w.env, ...SESSION } }, stage, [], { binDirs: [w.ghDir], input });
  const headOf = (w) => w.git('rev-parse', 'HEAD').trim();
  // That the program refused `stage` before any write: its line naming the stage, then opensLine of its word (case 42).
  const refusedFor = (all, stage) => {
    const head = new RegExp(`^ship: the owner's word does not cover ${stage}\\b`, 'm').exec(all);
    assert.ok(head, `the line naming ${stage}, got: ${all}`);
    assert.ok(all.slice(head.index).includes(OPENS(stage)), `the refusal ends with opensLine('${stage}'), got: ${all}`);
  };

  test('workkit ship commit under an empty ship pass: the program\'s word line, exit 1, nothing committed', () => {
    const w = mkWorld();
    stageReadme(w);
    plantPass(w);
    const before = headOf(w);
    const refused = shipStage(w, 'commit', 'docs: note\n');
    assert.strictEqual(refused.code, 1, `exit 1, got: ${refused.all}`);
    refusedFor(refused.all, 'commit');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
  });

  test('workkit ship push under an empty ship pass: the program\'s word line, exit 1, nothing committed or pushed', () => {
    const w = mkWorld();
    const bare = remoteOf(w);
    w.git('remote', 'set-url', 'origin', bare);
    plantPass(w);
    const before = headOf(w);
    const refused = shipStage(w, 'push', '');
    assert.strictEqual(refused.code, 1, `exit 1, got: ${refused.all}`);
    refusedFor(refused.all, 'push');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(remoteMain(w, bare), null, 'the remote holds no main');
  });

  test('case 40: a pass holding ship and shipped <root> refuses a commit in that repo, and lets one land in another', () => {
    const ended = mkWorld();
    const root = rootOf(ended);
    plantPass(ended, 'ship', `shipped ${root}`);
    stageReadme(ended);
    bounced(commit(ended, ['-m', 'docs: note'], { env: SESSION }), 'ship', 'the repo whose ship ended');

    const other = mkWorld();
    plantPass(other, 'ship', `shipped ${root}`);
    stageReadme(other);
    landed(commit(other, ['-m', 'docs: note'], { env: SESSION }), 'a second repo the ship still covers');
  });

  describe('his word covers the whole run of what he ordered', () => {
    // Why a case that needs git's own process as its run skips on Windows, where each hook marks a run of its own.
    const NO_GIT_PROCESS = IS_WINDOWS && 'Git Bash cannot see git\'s process, so each hook marks a run of its own there (case 69)';
    const MAIN = 'refs/heads/main';
    const ownHook = (w, name, source) => hookAt(path.join(w.repo, '.git', 'hooks', name), source);
    // A hook's lines, in the hook's own process: a push of `refspec` to `bare`, and the owner's next message, `what` read in it,
    // written by the pass program the hooks module starts.
    const pushes = (bare, refspec) => `process.exitCode = require('child_process').spawnSync('git', ${JSON.stringify(['push', '-q', bare, refspec])}, { stdio: 'inherit' }).status;`;
    const hears = (w, what) => {
      const request = JSON.stringify({ session: SESSION_ID, home: w.workflowHome, said: { ...what, guessed: [] } });
      return `require('child_process').execFileSync(process.execPath, ${JSON.stringify([path.join(KIT, 'workflow', 'identity', 'pass-write.js'), request])});`;
    };
    // The refs a hook reads on its stdin hold main, so a push the hook makes of another branch runs its lines no second time.
    const onMain = (...lines) => ["if (/ refs\\/heads\\/main\\s/.test(require('fs').readFileSync(0, 'utf8'))) {", ...lines, '}'].join('\n');
    const SIDE = 'HEAD:refs/heads/side';
    const blocked = (res, act, what) => {
      assert.notStrictEqual(res.code, 0, `${what}: it ends non-zero, stderr: ${res.err}`);
      assert.ok(res.err.includes(`ship-guard: BLOCKED this ${act}`), `${what}: the guard refused it, got: ${res.err}`);
    };

    test('cases 56 and 57: one push covers the push the repo\'s own pre-push makes inside it, and is used up once; the next push is refused', () => {
      const w = mkWorld();
      const bare = remoteOf(w);
      ownHook(w, 'pre-push', onMain(pushes(bare, SIDE)));
      plantPass(w, 'push');
      const res = push(w, bare);
      assert.strictEqual(res.code, 0, `the push exits 0, stderr: ${res.err}`);
      const sent = headOf(w);
      assert.deepStrictEqual(branchesOf(w, bare), { main: sent, side: sent }, 'both branches are on the remote');
      assert.deepStrictEqual([heldLines(w), recordLines(w).map((line) => recordOf(line).line)], [[], ['push']], `one push used, got: ${recordLines(w)}`);

      commitUnjudged(w, 'next.md');
      blocked(push(w, bare), 'push', 'the next push');
      assert.deepStrictEqual(branchesOf(w, bare), { main: sent, side: sent }, 'the remote did not move');
    });

    test('case 59: one commit covers the push the repo\'s own post-commit makes after it', { skip: NO_GIT_PROCESS }, () => {
      const w = mkWorld();
      const bare = remoteOf(w);
      ownHook(w, 'post-commit', pushes(bare, `HEAD:${MAIN}`));
      plantPass(w, 'commit');
      stageReadme(w);
      landed(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'the commit he ordered');
      assert.deepStrictEqual(branchesOf(w, bare), { main: headOf(w) }, 'the push went');
      assert.deepStrictEqual(heldLines(w), [], 'the commit used up');
    });

    test('case 60: a push taken by a commit\'s own hook opens that push alone: it goes, and the commit is refused for its own word', () => {
      const w = mkWorld();
      const bare = remoteOf(w);
      const before = headOf(w);
      ownHook(w, 'pre-commit', pushes(bare, `HEAD:${MAIN}`));
      plantPass(w, 'push');
      stageReadme(w);
      bounced(commit(w, ['-m', 'docs: note'], { env: SESSION }), 'ship-guard: BLOCKED this commit', 'the commit no word opened');
      assert.deepStrictEqual([branchesOf(w, bare), heldLines(w)], [{ main: before }, []], 'the hook\'s push went and used the push up');
    });

    test('case 61: a message of his that lands while the push\'s hook still runs, one that says nothing of it or "dont push", stops no push inside it', { skip: NO_GIT_PROCESS }, () => {
      for (const [what, message] of [['a message that says nothing of it', said()], ['"dont push"', said({}, ['push'])]]) {
        const w = mkWorld();
        const bare = remoteOf(w);
        ownHook(w, 'pre-push', onMain(hears(w, message), pushes(bare, SIDE)));
        plantPass(w, 'push');
        const res = push(w, bare);
        assert.strictEqual(res.code, 0, `${what}: the push exits 0, stderr: ${res.err}`);
        assert.deepStrictEqual(branchesOf(w, bare), { main: headOf(w), side: headOf(w) }, `${what}: both branches are on the remote`);
      }
    });

    test('case 63: a program the push\'s hook started, still there once that push has ended, opens no push of its own', { skip: NO_GIT_PROCESS }, async (t) => {
      const w = mkWorld();
      const bare = remoteOf(w);
      const [open, told, later] = ['open', 'told', 'later.js'].map((name) => path.join(w.tmp, name));
      fs.writeFileSync(later, [
        "const fs = require('fs');",
        `const { pause } = require(${JSON.stringify(path.join(KIT, 'workflow', 'lib', 'pause.js'))});`,
        `const end = Date.now() + ${SPAWN_TIMEOUT};`,
        `while (!fs.existsSync(${JSON.stringify(open)}) && Date.now() < end) pause(20);`,
        `const { status, stderr } = require('child_process').spawnSync('git', ${JSON.stringify(['push', '-q', bare, 'HEAD:refs/heads/late'])}, { encoding: 'utf8' });`,
        `fs.writeFileSync(${JSON.stringify(told)}, \`\${JSON.stringify({ code: status, err: stderr })}\\n\`);`,
      ].join('\n'));
      ownHook(w, 'pre-push', onMain(`require('child_process').spawn(process.execPath, ${JSON.stringify([later])}, { detached: true, stdio: 'ignore' }).unref();`));
      plantPass(w, 'push');
      const res = push(w, bare);
      assert.strictEqual(res.code, 0, `the push that started it exits 0, stderr: ${res.err}`);
      fs.writeFileSync(open, '');
      await t.waitFor(() => assert.ok(wrote(told).endsWith('\n'), 'the program never told how its push ended'), { timeout: SPAWN_TIMEOUT });
      blocked(JSON.parse(wrote(told)), 'push', 'its push');
      assert.deepStrictEqual(Object.keys(branchesOf(w, bare)), ['main'], 'the remote holds no late branch');
    });

    test('case 64: a push the remote refused goes again on the same word, the push inside it too, and after his next message it is refused', async () => {
      // A world whose push the remote refused once, its hook's own push of the side branch landed.
      const refusedOnce = () => {
        const w = mkWorld();
        const flag = path.join(w.tmp, 'refuse');
        fs.writeFileSync(flag, '');
        const bare = remoteOf(w);
        hookAt(path.join(bare, 'hooks', 'pre-receive'), onMain(refusesWhile(flag)));
        ownHook(w, 'pre-push', onMain(pushes(bare, SIDE)));
        plantPass(w, 'push');
        const first = push(w, bare);
        assert.ok(first.code !== 0 && first.err.includes(THEIR_REFUSAL), `the remote refused the first try, got: ${first.err}`);
        assert.deepStrictEqual(branchesOf(w, bare), { side: headOf(w) }, 'the push inside it went');
        fs.rmSync(flag);
        commitUnjudged(w, 'fix.md');
        return { w, bare };
      };
      const { w, bare } = refusedOnce();
      const again = push(w, bare);
      assert.strictEqual(again.code, 0, `the same push again exits 0, stderr: ${again.err}`);
      assert.deepStrictEqual(branchesOf(w, bare), { main: headOf(w), side: headOf(w) }, 'both branches moved');

      const late = refusedOnce();
      await afterMessage(late.w, 'thanks, looking at it now');
      blocked(push(late.w, late.bare), 'push', 'the same push after his message');
    });

    test('case 69: under Git Bash the push inside goes too while no message of his came, and the record ends at his next message, one that lands while the hook still runs among them', {
      skip: !IS_WINDOWS && 'only Git Bash cannot see git\'s process; elsewhere case 61 holds',
    }, () => {
      const w = mkWorld();
      const bare = remoteOf(w);
      ownHook(w, 'pre-push', onMain(pushes(bare, SIDE), hears(w, said()), pushes(bare, 'HEAD:refs/heads/later'), 'process.exitCode = 0;'));
      plantPass(w, 'push');
      const res = push(w, bare);
      assert.strictEqual(res.code, 0, `the push exits 0, stderr: ${res.err}`);
      assert.deepStrictEqual(branchesOf(w, bare), { main: headOf(w), side: headOf(w) }, 'the push before the message went, the one after it did not');
      assert.deepStrictEqual([heldLines(w), recordLines(w)], [[], []], 'the push used up, its record gone');
    });
  });
});

describe('githooks: every other client-side hook passes through', () => {
  // Each session the pass-through serves: the chain runs whatever the session.
  const SESSIONS = [['a Claude session', true], ['the owner\'s terminal', false]];

  test('.git/hooks/pre-push runs on a real git push to a bare remote, in a Claude session and outside one', () => {
    for (const [who, claude] of SESSIONS) {
      const w = mkWorld({ claude });
      const ran = path.join(w.tmp, 'pre-push-ran');
      hookAt(path.join(w.repo, '.git', 'hooks', 'pre-push'), appends(ran, 'ran'));
      const bare = path.join(w.dir, 'remote.git');
      w.git('init', '-q', '--bare', bare);
      const res = attempt(w, 'git', ['push', '-q', bare, 'main']);
      assert.strictEqual(res.code, 0, `${who}: the push exits 0, stderr: ${res.err}`);
      assert.strictEqual(wrote(ran), 'ran\n', `${who}: their pre-push ran once`);
    }
  });

  test('.git/hooks/post-commit runs after a commit lands, in a Claude session and outside one', () => {
    for (const [who, claude] of SESSIONS) {
      const w = mkWorld({ claude });
      const ran = path.join(w.tmp, 'post-commit-ran');
      hookAt(path.join(w.repo, '.git', 'hooks', 'post-commit'),
        `require('fs').appendFileSync(${JSON.stringify(ran)}, require('child_process').execFileSync('git', ['rev-parse', 'HEAD']));`);
      w.write('README.md', '# fixture, noted\n');
      w.git('add', 'README.md');
      landed(commit(w, ['-m', 'docs: note']), `${who}: a docs commit`);
      assert.strictEqual(wrote(ran), `${w.git('rev-parse', 'HEAD').trim()}\n`, `${who}: their post-commit ran once, on the new commit`);
    }
  });

  test('the folder workkit.hooksPath saved holds the pre-push that runs, in place of .git/hooks\'s', () => {
    for (const [who, claude] of SESSIONS) {
      const w = mkWorld({ claude });
      const savedRan = path.join(w.tmp, 'saved-ran');
      const gitRan = path.join(w.tmp, 'git-hooks-ran');
      const saved = path.join(w.repo, '.husky', '_');
      hookAt(path.join(saved, 'pre-push'), appends(savedRan, 'ran'));
      hookAt(path.join(w.repo, '.git', 'hooks', 'pre-push'), appends(gitRan, 'ran'));
      w.git('config', '--local', 'workkit.hooksPath', saved);
      const bare = path.join(w.dir, 'remote.git');
      w.git('init', '-q', '--bare', bare);
      const res = attempt(w, 'git', ['push', '-q', bare, 'main']);
      assert.strictEqual(res.code, 0, `${who}: the push exits 0, stderr: ${res.err}`);
      assert.strictEqual(wrote(savedRan), 'ran\n', `${who}: the saved folder's pre-push ran once`);
      assert.ok(!fs.existsSync(gitRan), `${who}: .git/hooks/pre-push never ran beside it`);
    }
  });
});
