// Tests for workflow/ship/release.js, the release commit's files: the bump, the commit-link
// backfill and the dated section, every check passing before a write. Its own cases call
// `releaseFiles` in a node of its own (shipCall) in a real repo with real `Fixes #N` commits,
// from a scratch home that reaches no gh account, so the handle is absent: the offline release.
// The program cases run `workkit ship release --version 1.3.0` in a ship world
// (test/lib/ship-world.js) at 1.2.3, where a refusal stops the ship in its preflight, before any
// write. The bump runs the real npm, offline, so a fetch it tried would fail the case.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const {
  execFileSync, joinPath, NODE_DIR, SYSTEM_PATH,
} = require('../lib/platform');
const { skipWithoutNpm, npmEnv } = require('../lib/core-repo');
const { writeGh } = require('../lib/gh-stub');
const { readArgv } = require('../lib/argv-log');
const { mods } = require('../lib/mods-inputs');
const { lintText } = require('../../workflow/changelog/lint');
const { VERSION_FILES } = require('../../workflow/ship/release');
const {
  CALLER, SHIP_SAY, mkShipWorld, runShip, shipCall, orderOf, headOf, originHas, originSubjects, dirty, noting,
} = require('../lib/ship-world');

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

/** Today in the local calendar, the date a release section is headed with. */
const today = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Formatting no serializer would write, and a second `version` key below the
// top-level one, so "every other byte stays" is a claim the bytes can check.
const PACKAGE = [
  '{',
  '    "name":  "scratch",',
  '    "version": "1.2.3",',
  '    "description": "a fixture",',
  '    "scripts": { "test": "node mark.js test" },',
  '    "config": { "version": "1.2.3" }',
  '}',
  '',
].join('\n');

// ` - ` in the fixtures below is the CHANGELOG entry separator (a spaced hyphen).
const UNRELEASED = [
  '## [Unreleased]',
  '',
  '### Added',
  '- [#1](../../issues/1) - First added thing.',
  '- [#2](../../issues/2) - Second added thing,',
  '  wrapped onto a second line.',
  '',
  '### Fixed',
  '- [#3](../../issues/3) - A fixed thing.',
  '',
];

const RELEASED = [
  '## [1.2.3] - 2026-01-01',
  '',
  '### Added',
  '- [#9](../../issues/9) [`abc1234`](../../commit/abc1234) - The first release.',
  '',
  '[1.2.3]: ../../releases/tag/v1.2.3',
  '',
];

const CHANGELOG = ['# Changelog', '', ...UNRELEASED, ...RELEASED].join('\n');

// A plugin repo's manifest, the second of the two files the commit gate reads a
// version stamp in, and the shape workkit itself has: a package.json with no
// version beside it.
const PLUGIN = [
  '{',
  '  "name": "scratch",',
  '  "description": "a fixture plugin",',
  '  "version": "1.2.3",',
  '  "author": { "name": "Test" }',
  '}',
  '',
].join('\n');
const PLUGIN_FILE = '.claude-plugin/plugin.json';
const UNVERSIONED = '{\n  "name": "scratch",\n  "private": true\n}\n';
// The kit's own shape: an unversioned workspace root over the packages under packages/*.
const WORKSPACE_ROOT = '{\n  "name": "scratch",\n  "private": true,\n  "workspaces": ["packages/*"]\n}\n';
const packageFile = (name, version) => `{\n  "name": "${name}",\n  "version": "${version}",\n  "private": false\n}\n`;

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
// A lockfile as npm writes one: the version at the top and in the root entry
// (absent when the root has none), and a dependency at the same version, which
// is not the package's and must not move.
const lockfile = (rootVersion, packages) => json({
  name: 'scratch',
  ...(rootVersion ? { version: rootVersion } : {}),
  lockfileVersion: 3,
  requires: true,
  packages,
});
const LOCK = lockfile('1.2.3', {
  '': { name: 'scratch', version: '1.2.3' },
  'node_modules/dep': { version: '1.2.3' },
});
const VERSIONED_ROOT = json({
  name: 'scratch', version: '1.2.3', private: true, workspaces: ['packages/*'], scripts: { test: 'node mark.js test' },
});
/** A workspaces lockfile: the root entry, then each workspace package's link and its own entry. */
const workspaceLock = (rootVersion) => lockfile(rootVersion, {
  '': { name: 'scratch', ...(rootVersion ? { version: rootVersion } : {}), workspaces: ['packages/*'] },
  'node_modules/scratch-core': { resolved: 'packages/core', link: true },
  'node_modules/scratch-other': { resolved: 'packages/other', link: true },
  'packages/core': { name: 'scratch-core', version: '1.2.3' },
  'packages/other': { name: 'scratch-other', version: '0.4.0' },
});
const PACKAGES = {
  'packages/core/package.json': packageFile('scratch-core', '1.2.3'),
  'packages/other/package.json': packageFile('scratch-other', '0.4.0'),
};

/** The text of a version file with its top-level version bumped to 1.3.0. */
const bumped = (text) => text.replace('"version": "1.2.3"', '"version": "1.3.0"');

const COMMITS = ['feat: one\n\nFixes #1', 'feat: two\n\nFixes #2', 'fix: three\n\nFixes #3'];

const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const parsed = (dir, file) => JSON.parse(read(dir, file));
const exists = (dir, file) => fs.existsSync(path.join(dir, file));

/** An entry line as the backfill writes it, its commit link after the issue. */
const linked = (n, sha, text) => `- [#${n}](../../issues/${n}) [\`${sha}\`](../../commit/${sha}) - ${text}`;

/** Each issue open at `status:complete`, the owner's pass. */
const passed = (...numbers) => Object.fromEntries(numbers.map((n) => [n, { state: 'OPEN', labels: [{ name: 'status:complete' }] }]));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/**
 * A repo holding the CHANGELOG and the version files (`pkg`, and `plugin` when
 * given; a null `pkg` writes no package.json), any `files` (path to text), a
 * GitHub origin unless `remote` is false, then one commit per message, the
 * one closing issue N authored as `authors[N]` when given (git's `--author` form).
 * The shas come back keyed by the issue each message closes.
 */
const mkRepo = ({
  changelog = CHANGELOG, pkg = PACKAGE, plugin = null, commits = COMMITS, remote = true, files = {}, authors = {},
} = {}) => {
  const dir = mkTmp('release-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  if (remote) git(dir, 'remote', 'add', 'origin', 'https://github.com/o/r.git');
  if (pkg !== null) fs.writeFileSync(path.join(dir, 'package.json'), pkg);
  if (plugin !== null) {
    fs.mkdirSync(path.join(dir, '.claude-plugin'));
    fs.writeFileSync(path.join(dir, PLUGIN_FILE), plugin);
  }
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'initial');
  const shas = {};
  for (const message of commits) {
    const issue = /#(\d+)/.exec(message)[1];
    fs.appendFileSync(path.join(dir, 'work.txt'), `${message}\n`);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', message, ...(authors[issue] ? ['--author', authors[issue]] : []));
    shas[issue] = git(dir, 'rev-parse', '--short', 'HEAD');
  }
  return { dir, shas };
};

/**
 * A bin folder whose `gh` answers each issue's stage read with `issues[N]`
 * (`{ state, labels }`), every read failing when `fails`, and the handle's
 * `gh api` with `login` when given (release-answers.js); every call it answers recorded in
 * `<bin>/calls.log` (stageCalls).
 */
const stageGh = (issues, { fails = false, login = null } = {}) => {
  const bin = mkTmp('release-gh-');
  writeGh(bin, {
    log: path.join(bin, 'calls.log'), answer: { module: require.resolve('./release-answers'), name: 'answerStage' }, config: { issues, fails, login },
  });
  return bin;
};

/** Every argv the stageGh in `bin` answered, in order. */
const stageCalls = (bin) => readArgv(path.join(bin, 'calls.log'));

/**
 * `releaseFiles` of the repo at `dir`, called there from a scratch home, `ghBin` first on its
 * PATH when given: `keep` the entries kept, `before` the source of the beforeRelease callback.
 * @returns {{outcome: string, files: string[], err: string}} the answer and its stderr lines
 */
const release = (dir, {
  version = '1.3.0', keep = [], dryRun = false, before = null, ghBin = null, pending = null,
} = {}) => {
  const home = mkTmp('release-home-');
  const env = npmEnv(home, { npm_config_offline: 'true', ...(ghBin ? { PATH: joinPath(ghBin, NODE_DIR, SYSTEM_PATH) } : {}) });
  const options = `{ version: ${JSON.stringify(version)}, keep: new Set(${JSON.stringify(keep)}), dryRun: ${dryRun}, date: ${JSON.stringify(today())}${before ? `, before: ${before}` : ''}${pending ? `, pending: ${JSON.stringify(pending)}` : ''} }`;
  const { answer, err } = shipCall(env, dir, 'release.js', `({ releaseFiles }) => releaseFiles(process.cwd(), ${options}, ${SHIP_SAY})`);
  cleanup(home);
  return { ...answer, err };
};

/** The released line `releaseFiles` says for 1.3.0, naming `files`, `moved` entries and `kept`. */
const releasedLine = (files, moved = 3, kept = 0) => `ship: released 1.3.0 (${files.join(', ')}): ${moved} entries moved, ${kept} kept under [Unreleased]\n`;

/** The refusal shape: refused, one `ship:` stderr line naming why, nothing written. */
const assertRefused = (res, says) => {
  assert.strictEqual(res.outcome, 'refused', `refused, got: ${res.outcome} (stderr: ${res.err})`);
  const lines = res.err.trim().split('\n');
  assert.strictEqual(lines.length, 1, `one stderr line, got: ${res.err}`);
  assert.ok(lines[0].startsWith('ship: '), `the line opens with ship:, got: ${lines[0]}`);
  assert.ok(lines[0].includes(says), `names why (${says}), got: ${lines[0]}`);
};

/** The released shape: written, and `releaseFiles`' one line naming each file it bumped. */
const assertWritten = (res, files) => {
  assert.strictEqual(res.outcome, 'written', `written, got: ${res.outcome} (stderr: ${res.err})`);
  if (files) assert.strictEqual(res.err, releasedLine(files), 'the line names each file bumped');
};

describe('release', { skip: skipWithoutNpm() }, () => {
  describe('release: the version bump', () => {
    test('a plugin manifest alone is bumped, and named', () => {
      const { dir } = mkRepo({ pkg: null, plugin: PLUGIN });
      const res = release(dir);
      assertWritten(res, [PLUGIN_FILE]);
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'only the version line changed');
      assert.ok(!exists(dir, 'package.json'), 'no package.json appears');
      cleanup(dir);
    });

    test('a package.json with no version is left alone beside a versioned manifest', () => {
      const { dir } = mkRepo({ pkg: UNVERSIONED, plugin: PLUGIN });
      assertWritten(release(dir), [PLUGIN_FILE]);
      assert.strictEqual(read(dir, 'package.json'), UNVERSIONED, 'package.json untouched');
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'the manifest bumped');
      cleanup(dir);
    });

    test('an unversioned workspace root under a plugin manifest stays, and its lockstep package moves', () => {
      const { dir } = mkRepo({
        pkg: WORKSPACE_ROOT, plugin: PLUGIN, files: { ...PACKAGES, 'package-lock.json': workspaceLock(null) },
      });
      assertWritten(release(dir));
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'the manifest bumped');
      assert.strictEqual(read(dir, 'package.json'), WORKSPACE_ROOT, 'the unversioned root untouched');
      assert.strictEqual(parsed(dir, 'packages/core/package.json').version, '1.3.0', 'the lockstep package bumped');
      const lock = parsed(dir, 'package-lock.json');
      assert.strictEqual(lock.packages['packages/core'].version, '1.3.0', 'its lockfile entry bumped');
      assert.strictEqual(lock.version, undefined, 'the lockfile gains no root version');
      cleanup(dir);
    });

    test('a lockstep package with no name moves by its folder', () => {
      const nameless = '{\n  "version": "1.2.3",\n  "private": true\n}\n';
      const { dir } = mkRepo({ pkg: WORKSPACE_ROOT, plugin: PLUGIN, files: { 'packages/core/package.json': nameless } });
      assertWritten(release(dir));
      assert.strictEqual(parsed(dir, 'packages/core/package.json').version, '1.3.0', 'the nameless package bumped');
      cleanup(dir);
    });

    test('a workspaces repo with no lockfile gets none, and its lockstep package moves', () => {
      const { dir } = mkRepo({ pkg: VERSIONED_ROOT, files: PACKAGES });
      assertWritten(release(dir), ['package.json', 'packages/core/package.json']);
      assert.strictEqual(parsed(dir, 'package.json').version, '1.3.0', 'the root bumped');
      assert.strictEqual(parsed(dir, 'packages/core/package.json').version, '1.3.0', 'the lockstep package bumped');
      assert.ok(!exists(dir, 'package-lock.json'), 'no lockfile appears');
      cleanup(dir);
    });

    test('a lockstep package whose folder has a space moves, with its lockfile entry', () => {
      const lock = lockfile('1.2.3', {
        '': { name: 'scratch', version: '1.2.3', workspaces: ['packages/*'] },
        'node_modules/scratch-spaced': { resolved: 'packages/my pkg', link: true },
        'packages/my pkg': { name: 'scratch-spaced', version: '1.2.3' },
      });
      const files = { 'packages/my pkg/package.json': packageFile('scratch-spaced', '1.2.3'), 'package-lock.json': lock };
      const { dir } = mkRepo({ pkg: VERSIONED_ROOT, files });
      assertWritten(release(dir));
      assert.strictEqual(parsed(dir, 'package.json').version, '1.3.0', 'the root bumped');
      assert.strictEqual(parsed(dir, 'packages/my pkg/package.json').version, '1.3.0', 'the spaced package bumped');
      assert.strictEqual(parsed(dir, 'package-lock.json').packages['packages/my pkg'].version, '1.3.0', 'its lockfile entry bumped');
      cleanup(dir);
    });

    test('the release files make no commit and no tag, and answer each file the release commit takes', () => {
      const { dir } = mkRepo({ files: { 'package-lock.json': LOCK } });
      const head = git(dir, 'rev-parse', 'HEAD');
      const res = release(dir);
      assertWritten(res);
      assert.deepStrictEqual(res.files, ['package.json', 'package-lock.json', 'CHANGELOG.md'], 'the files the release commit adds');
      assert.strictEqual(git(dir, 'rev-parse', 'HEAD'), head, 'HEAD did not move');
      assert.strictEqual(git(dir, 'tag', '--list'), '', 'no tag');
      assert.strictEqual(git(dir, 'status', '--porcelain', '--', 'package.json'), 'M package.json', 'the bump waits uncommitted');
      cleanup(dir);
    });

    test('its version files are the ones the commit gate passes as bookkeeping', () => {
      // The gate's version manifests are VERSION_FILES at the root and nested, and the lockfile npm moves with them, and nothing else.
      const { isManifest } = mods('commit-gate/checks');
      const missed = VERSION_FILES.flatMap((n) => [n, `packages/a/${n}`]).filter((p) => !isManifest(p));
      assert.deepStrictEqual(missed, [], 'every version file, at the root and nested, is a manifest to the gate');
      assert.ok(isManifest('package-lock.json'), 'the lockfile npm moves with them is one too');
      const others = ['plugin.json', 'packages/a/package.json.bak', 'claude-plugin/plugin.json', 'app.js'];
      assert.deepStrictEqual(others.filter((p) => isManifest(p)), [], 'and nothing beside them is');
    });
  });

  describe('release: the move', () => {
    test('a first release keeps the rule and Contributors below the new section', () => {
      // [Unreleased] as the only section: everything after its last entry is the
      // file's tail, and it stays at the bottom rather than moving with the entries.
      const tail = ['---', '', '## Contributors', '', '- [@who]', '', '[@who]: https://github.com/who', ''];
      const { dir, shas } = mkRepo({ changelog: ['# Changelog', '', ...UNRELEASED, ...tail].join('\n') });
      assertWritten(release(dir));
      assert.strictEqual(read(dir, 'CHANGELOG.md'), [
        '# Changelog', '',
        '## [Unreleased]', '',
        `## [1.3.0] - ${today()}`, '',
        '### Added',
        linked(1, shas[1], 'First added thing.'),
        linked(2, shas[2], 'Second added thing,'),
        '  wrapped onto a second line.',
        '',
        '### Fixed',
        linked(3, shas[3], 'A fixed thing.'),
        '',
        ...tail,
      ].join('\n'), 'the tail stays last');
      cleanup(dir);
    });

    test('a repo with no remote still links every moved entry, with no handle', () => {
      // The commit links are relative and need no remote; only the handle needs
      // a GitHub one, so without it the attribution is simply absent.
      const { dir, shas } = mkRepo({ remote: false });
      assertWritten(release(dir));
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(1, shas[1], 'First added thing.')), `#1 linked, got: ${text}`);
      assert.ok(text.includes(linked(3, shas[3], 'A fixed thing.')), `#3 linked, got: ${text}`);
      assert.ok(!text.includes('Thanks'), `no handle, got: ${text}`);
      cleanup(dir);
    });

    test('a kept entry with no closing commit is not reported', () => {
      const { dir } = mkRepo({ commits: ['feat: one\n\nFixes #1', 'feat: two\n\nFixes #2'] });
      const res = release(dir, { keep: ['3'] });
      assert.strictEqual(res.outcome, 'written', `written (stderr: ${res.err})`);
      assert.strictEqual(res.err, releasedLine(['package.json'], 2, 1), 'the released line alone: an open item is expected to have no commit yet');
      cleanup(dir);
    });

    test('a --keep number matching no entry is named, and the release goes on', () => {
      const { dir } = mkRepo();
      const res = release(dir, { keep: ['3', '33'] });
      assert.strictEqual(res.outcome, 'written', `written (stderr: ${res.err})`);
      assert.strictEqual(res.err, `ship: --keep #33 matches no [Unreleased] entry.\n${releasedLine(['package.json'], 2, 1)}`, 'the typo named, the match not, then the release');
      cleanup(dir);
    });
  });

  describe('release: the commit links', () => {
    const CODE_ONLY = '- [#4](../../issues/4) - Rode a code-only commit.';
    const NO_ISSUE = '- (no issue) - Mentions [#1](../../issues/1) in passing.';

    /** CHANGELOG.md with `added` written under the `#3` entry. */
    const addUnder3 = (dir, added) => {
      const entry = '- [#3](../../issues/3) - A fixed thing.';
      fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), read(dir, 'CHANGELOG.md').replace(entry, `${entry}\n${added}`));
    };

    /**
     * #1 and #3 closed by `Fixes` commits; #2 written by the first commit and
     * closed by none; #4 and a `(no issue)` entry written by a later commit
     * naming no issue, the way a code-only item rides a commit.
     */
    const codeOnlyRepo = () => {
      const { dir, shas } = mkRepo({ commits: ['feat: one\n\nFixes #1', 'fix: three\n\nFixes #3'] });
      addUnder3(dir, `${CODE_ONLY}\n${NO_ISSUE}`);
      git(dir, 'commit', '-qam', 'feat: four, code only');
      return { dir, shas };
    };

    test('the stages of the issues linked by their line are one issues read, never one read each', () => {
      const { dir } = codeOnlyRepo();
      const gh = stageGh(passed(2, 4));
      assertWritten(release(dir, { ghBin: gh }));
      const reads = stageCalls(gh).filter(([noun, verb]) => (noun === 'api' && verb === 'graphql') || (noun === 'issue' && verb === 'view'));
      assert.deepStrictEqual(reads.map((c) => c.slice(0, 2).join(' ')), ['api graphql'], 'one issues read for #2 and #4');
      cleanup(dir);
    });

    test('an entry a Fixes commit closes keeps that link over the commit that wrote its line', () => {
      const { dir, shas } = codeOnlyRepo();
      assertWritten(release(dir, { ghBin: stageGh(passed(2, 4)) }));
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(1, shas[1], 'First added thing.')), `#1 links to its Fixes commit, got: ${text}`);
      assert.ok(text.includes(linked(3, shas[3], 'A fixed thing.')), `#3 links to its Fixes commit, got: ${text}`);
      cleanup(dir);
    });

    test('a stage gh cannot read refuses, naming the read, and writes nothing', () => {
      const { dir } = codeOnlyRepo();
      const before = ['package.json', 'CHANGELOG.md'].map((f) => read(dir, f));
      assertRefused(release(dir, { ghBin: stageGh({}, { fails: true }) }), 'reading #2\'s stage: gh api graphql failed: error connecting to api.github.com');
      assert.deepStrictEqual(['package.json', 'CHANGELOG.md'].map((f) => read(dir, f)), before, 'nothing written');
      cleanup(dir);
    });

    test('an uncommitted entry no commit closes refuses, naming it, and writes nothing', () => {
      const { dir } = codeOnlyRepo();
      addUnder3(dir, '- [#5](../../issues/5) - Not committed yet.');
      const before = ['package.json', 'CHANGELOG.md'].map((f) => read(dir, f));
      const res = release(dir);
      assertRefused(res, '#5 has no closing commit');
      assert.doesNotMatch(res.err, /#[24]\b/, 'the committed entries are not named');
      assert.deepStrictEqual(['package.json', 'CHANGELOG.md'].map((f) => read(dir, f)), before, 'nothing written');
      cleanup(dir);
    });

    test('an uncommitted entry a Fixes commit closes links to that commit', () => {
      const { dir, shas } = mkRepo({ commits: [...COMMITS, 'feat: six\n\nFixes #6'] });
      addUnder3(dir, '- [#6](../../issues/6) - Written after its commit.');
      assertWritten(release(dir));
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(6, shas[6], 'Written after its commit.')), `#6 links to its Fixes commit, got: ${text}`);
      cleanup(dir);
    });

    test('with commit.attribution false, an entry closed by a Claude-authored commit is released with its link and no thanks', () => {
      const { dir, shas } = mkRepo({
        authors: { 1: 'Claude <noreply@anthropic.com>' },
        files: { '.workkit/settings.json': '{\n  "commit": { "attribution": false }\n}\n' },
      });
      assertWritten(release(dir, { ghBin: stageGh({}, { login: 'claude' }) }));
      const text = read(dir, 'CHANGELOG.md');
      const section = text.slice(text.indexOf('## [1.3.0]'), text.indexOf('## [1.2.3]'));
      // #2 and #3 are the person's commits, which the stand-in also answers for; #1 alone is Claude's.
      assert.ok(section.split('\n').includes(linked(1, shas[1], 'First added thing.')), `#1 links to its commit with no thanks, got: ${section}`);
      cleanup(dir);
    });

    test('a dry run for a work commit not made yet, with commit.attribution false: the pending entry passes, no git read of a commit that does not exist', () => {
      const { dir } = mkRepo({ files: { '.workkit/settings.json': '{\n  "commit": { "attribution": false }\n}\n' } });
      addUnder3(dir, '- [#7](../../issues/7) - Closed by the work commit to come.');
      const res = release(dir, { dryRun: true, pending: ['7'], ghBin: stageGh({}, { login: 'claude' }) });
      assert.strictEqual(res.outcome, 'written', `the dry run passes (stderr: ${res.err})`);
      assert.match(res.err, /^ship: dry run: would release 1\.3\.0 /m, 'the would-release line');
      cleanup(dir);
    });
  });

  describe('release: the dry run', () => {
    test('a dry run says what it would release and writes nothing', () => {
      const { dir } = mkRepo();
      const res = release(dir, { keep: ['3'], dryRun: true });
      assert.strictEqual(res.outcome, 'written', `the dry run passes (stderr: ${res.err})`);
      assert.strictEqual(res.err, 'ship: dry run: would release 1.3.0 (package.json): 2 entries to move, 1 kept under [Unreleased]\n', 'the would-release line');
      assert.strictEqual(read(dir, 'package.json'), PACKAGE, 'package.json untouched');
      assert.strictEqual(read(dir, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG untouched');
      cleanup(dir);
    });

    test('a dry run calls no beforeRelease hook', () => {
      const { dir } = mkRepo();
      const mark = path.join(mkTmp('release-marks-'), 'ran');
      const res = release(dir, { dryRun: true, before: `() => { require('fs').appendFileSync(${JSON.stringify(mark)}, 'ran\\n'); return 0; }` });
      assert.strictEqual(res.outcome, 'written', `the dry run passes (stderr: ${res.err})`);
      assert.strictEqual(fs.existsSync(mark), false, 'no hook ran');
      cleanup(dir);
    });
  });

  describe('release: refusals write nothing', () => {
    /** A refusal case: run it, assert the shape, and assert every file unchanged. */
    const refuses = (name, opts, says, fixture = {}) => {
      test(name, () => {
        const { dir } = mkRepo(fixture);
        const files = ['package.json', PLUGIN_FILE, 'CHANGELOG.md'].filter((f) => exists(dir, f));
        const before = files.map((f) => read(dir, f));
        assertRefused(release(dir, opts), says);
        files.forEach((f, i) => assert.strictEqual(read(dir, f), before[i], `${f} untouched`));
        cleanup(dir);
      });
    };

    refuses('the version package.json already carries', { version: '1.2.3' }, 'already at 1.2.3');
    refuses('neither version file carrying a version', {}, 'neither package.json nor .claude-plugin/plugin.json', { pkg: UNVERSIONED });
    refuses('no version file at all', {}, 'neither package.json nor .claude-plugin/plugin.json', { pkg: null });
    refuses('a CHANGELOG with no [Unreleased] heading', {}, 'no [Unreleased] heading', {
      changelog: ['# Changelog', '', ...RELEASED].join('\n'),
    });

    test('a version script failing after npm wrote puts every file back, and the fixed rerun releases', () => {
      // The workspace package's script fails after npm has written the root, the package and the lockfile.
      const failing = json({ name: 'scratch-core', version: '1.2.3', scripts: { version: 'exit 1' } });
      const files = { ...PACKAGES, 'packages/core/package.json': failing, 'package-lock.json': workspaceLock('1.2.3') };
      const { dir } = mkRepo({ pkg: VERSIONED_ROOT, plugin: PLUGIN, files });
      const names = ['package.json', 'packages/core/package.json', 'package-lock.json', PLUGIN_FILE, 'CHANGELOG.md'];
      const before = names.map((f) => read(dir, f));
      assertRefused(release(dir), 'npm version');
      names.forEach((f, i) => assert.strictEqual(read(dir, f), before[i], `${f} as it was`));
      fs.writeFileSync(path.join(dir, 'packages/core/package.json'), PACKAGES['packages/core/package.json']);
      assertWritten(release(dir));
      assert.strictEqual(parsed(dir, 'package-lock.json').packages['packages/core'].version, '1.3.0', 'the rerun moved the lockfile');
      cleanup(dir);
    });
  });

  describe('release: a checks caller not committed', () => {
    const CHECKS = 'name: workkit checks\non:\n  push:\n    branches: [main]\njobs:\n  checks:\n    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main\n';
    const RELEASE_JOB = '  release:\n    uses: o/r/.github/workflows/release.yml@main\n';
    const PENDING = `ship: changes to ${CALLER} are not committed; commit the caller before the release commit; nothing was written.`;
    const WRITTEN = ['CHANGELOG.md', 'package.json', 'package-lock.json', PLUGIN_FILE];

    /** A repo with every version file, the caller committed unless `committed` is false. */
    const callerRepo = (committed = true) => mkRepo({
      plugin: PLUGIN, files: { 'package-lock.json': LOCK, ...(committed ? { [CALLER]: CHECKS } : {}) },
    });
    const bytes = (dir) => WRITTEN.map((f) => fs.readFileSync(path.join(dir, f)));
    const writeCaller = (dir) => {
      fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
      fs.writeFileSync(path.join(dir, CALLER), `${CHECKS}${RELEASE_JOB}`);
    };

    /** The refusal, and the CHANGELOG and every version file byte for byte as before. */
    const assertPending = (dir, opts = {}) => {
      const before = bytes(dir);
      assertRefused(release(dir, opts), PENDING);
      bytes(dir).forEach((b, i) => assert.ok(b.equals(before[i]), `${WRITTEN[i]} byte for byte as it was`));
    };

    test('the caller changed on disk: the refusal, nothing written', () => {
      const { dir } = callerRepo();
      writeCaller(dir);
      assertPending(dir);
      cleanup(dir);
    });

    test('the caller staged, and a caller that is untracked: the refusal each time', () => {
      const staged = callerRepo();
      writeCaller(staged.dir);
      git(staged.dir, 'add', CALLER);
      assertPending(staged.dir);
      const untracked = callerRepo(false);
      writeCaller(untracked.dir);
      assertPending(untracked.dir);
      cleanup(staged.dir); cleanup(untracked.dir);
    });

    test('a dry run with the caller changed: the refusal', () => {
      const { dir } = callerRepo();
      writeCaller(dir);
      assertPending(dir, { dryRun: true });
      cleanup(dir);
    });

    test('a release the pending caller refuses calls no beforeRelease hook', () => {
      const { dir } = callerRepo();
      writeCaller(dir);
      const mark = path.join(mkTmp('release-marks-'), 'ran');
      assertPending(dir, { before: `() => { require('fs').appendFileSync(${JSON.stringify(mark)}, 'ran\\n'); return 0; }` });
      assert.strictEqual(fs.existsSync(mark), false, 'no hook ran');
      cleanup(dir);
    });

    test('a committed caller with no change: it releases', () => {
      const { dir } = callerRepo();
      assertWritten(release(dir), ['package.json', PLUGIN_FILE, 'package-lock.json']);
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'the manifest bumped');
      cleanup(dir);
    });
  });

  // The program's release commit: the work message closes nothing.
  const WORK = 'docs: a note\n';

  /**
   * A ship world at 1.2.3 holding the CHANGELOG, `pkg` and `files`, then one commit per
   * message of `commits`, and a change left in the tree for the work commit. The shas
   * come back keyed by the issue each message closes.
   */
  const releaseWorld = ({
    pkg = PACKAGE, changelog = CHANGELOG, commits = COMMITS, files = {}, issues = {}, hooks,
  } = {}) => {
    const w = mkShipWorld({
      released: ['1.2.3'], files: { 'package.json': pkg, 'CHANGELOG.md': changelog, ...files }, issues, hooks,
    });
    const shas = {};
    for (const message of commits) {
      const issue = /#(\d+)/.exec(message)[1];
      fs.appendFileSync(path.join(w.repo, 'work.txt'), `${message}\n`);
      w.git('add', '-A');
      w.git('commit', '-qm', message);
      shas[issue] = w.git('rev-parse', '--short', 'HEAD').trim();
    }
    dirty(w);
    return { w, shas };
  };

  /** `ship release --version <version> <args>`, the work message on stdin. */
  const shipRelease = (w, args = [], { version = '1.3.0', input = WORK } = {}) => runShip(w, 'release', ['--version', version, ...args], { input });

  /** That the ship released: exit 0, and origin's main ends on the release commit. */
  const assertReleased = (w, res) => {
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.all}`);
    assert.strictEqual(originSubjects(w)[0], 'chore(release): 1.3.0', 'origin\'s main ends on the release commit');
  };

  /** Runs `args` and asserts the ship stopped before any write: exit 1, no root test, HEAD, origin and the files as they were. */
  const shipRefuses = (w, args, opts) => {
    const files = ['package.json', 'CHANGELOG.md'];
    const before = files.map((f) => read(w.repo, f));
    const head = headOf(w);
    const origin = originHas(w, 'main');
    const res = shipRelease(w, args, opts);
    assert.strictEqual(res.code, 1, `exit 1, got: ${res.all}`);
    assert.deepStrictEqual(orderOf(w, 'test'), [], 'the root test never ran');
    assert.strictEqual(headOf(w), head, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), origin, 'origin did not move');
    files.forEach((f, i) => assert.strictEqual(read(w.repo, f), before[i], `${f} untouched`));
    return res;
  };

  describe('release: the ship\'s release commit', () => {
    test('a single package moves package.json and both lockfile spots; a dependency at the old number and every other byte stay', () => {
      const { w } = releaseWorld({ files: { 'package-lock.json': LOCK } });
      const res = shipRelease(w);
      assertReleased(w, res);
      assert.ok(res.all.includes(releasedLine(['package.json', 'package-lock.json'])), `the released line names both, got: ${res.all}`);
      assert.strictEqual(JSON.stringify(parsed(w.repo, 'package.json')), '{"name":"scratch","version":"1.3.0","description":"a fixture","scripts":{"test":"node mark.js test"},"config":{"version":"1.2.3"}}', 'only the top-level version moved');
      const lock = parsed(w.repo, 'package-lock.json');
      assert.strictEqual(lock.version, '1.3.0', 'the lockfile\'s top-level version');
      assert.strictEqual(lock.packages[''].version, '1.3.0', 'the lockfile\'s root entry');
      assert.strictEqual(lock.packages['node_modules/dep'].version, '1.2.3', 'a dependency at the old number stays');
      assert.strictEqual(w.git('tag', '--list').trim(), '', 'no tag');
    });

    test('a plugin manifest moves with package.json and the lockfile, each keeping its own line ending', () => {
      const { w } = releaseWorld({ pkg: PACKAGE.replace(/\n/g, '\r\n'), files: { [PLUGIN_FILE]: PLUGIN, 'package-lock.json': LOCK } });
      const res = shipRelease(w);
      assertReleased(w, res);
      assert.ok(res.all.includes(releasedLine(['package.json', PLUGIN_FILE, 'package-lock.json'])), `the released line names all three, got: ${res.all}`);
      assert.strictEqual(read(w.repo, PLUGIN_FILE), bumped(PLUGIN), 'the manifest bumped, every other byte kept');
      const pkg = read(w.repo, 'package.json');
      assert.strictEqual(JSON.parse(pkg).version, '1.3.0', 'package.json bumped');
      assert.doesNotMatch(pkg, /(^|[^\r])\n/, `package.json still CRLF, got: ${JSON.stringify(pkg)}`);
      assert.strictEqual(parsed(w.repo, 'package-lock.json').packages[''].version, '1.3.0', 'the lockfile bumped');
    });

    test('a workspaces repo moves the root, each lockstep package and their lockfile entries; a package at another version stays', () => {
      const { w } = releaseWorld({ pkg: VERSIONED_ROOT, files: { ...PACKAGES, 'package-lock.json': workspaceLock('1.2.3') } });
      assertReleased(w, shipRelease(w));
      assert.strictEqual(parsed(w.repo, 'package.json').version, '1.3.0', 'the root bumped');
      assert.strictEqual(parsed(w.repo, 'packages/core/package.json').version, '1.3.0', 'the lockstep package bumped');
      assert.strictEqual(read(w.repo, 'packages/other/package.json'), PACKAGES['packages/other/package.json'], 'the package at its own version untouched');
      const lock = parsed(w.repo, 'package-lock.json');
      assert.strictEqual(lock.packages['packages/core'].version, '1.3.0', 'the lockstep package\'s lockfile entry');
      assert.strictEqual(lock.packages['packages/other'].version, '0.4.0', 'the other package\'s lockfile entry stays');
      assert.strictEqual(fs.existsSync(path.join(w.repo, 'node_modules')), false, 'npm installed nothing');
    });

    test('every entry moves under a dated section, categories kept, each with its commit link', () => {
      const { w, shas } = releaseWorld();
      assertReleased(w, shipRelease(w));
      assert.strictEqual(read(w.repo, 'CHANGELOG.md'), [
        '# Changelog', '',
        '## [Unreleased]', '',
        `## [1.3.0] - ${today()}`, '',
        '### Added',
        linked(1, shas[1], 'First added thing.'),
        linked(2, shas[2], 'Second added thing,'),
        '  wrapped onto a second line.',
        '',
        '### Fixed',
        linked(3, shas[3], 'A fixed thing.'),
        '',
        ...RELEASED,
      ].join('\n'), 'the released file');
    });

    test('--keep leaves the named entry under [Unreleased] and drops the category it emptied', () => {
      const { w, shas } = releaseWorld();
      assertReleased(w, shipRelease(w, ['--keep', '3']));
      assert.strictEqual(read(w.repo, 'CHANGELOG.md'), [
        '# Changelog', '',
        '## [Unreleased]', '',
        '### Fixed',
        linked(3, shas[3], 'A fixed thing.'),
        '',
        `## [1.3.0] - ${today()}`, '',
        '### Added',
        linked(1, shas[1], 'First added thing.'),
        linked(2, shas[2], 'Second added thing,'),
        '  wrapped onto a second line.',
        '',
        ...RELEASED,
      ].join('\n'), 'Fixed stays behind, and appears nowhere in the release');
    });

    test('--keep 1,3 keeps both entries under [Unreleased], each category with them', () => {
      const { w } = releaseWorld();
      assertReleased(w, shipRelease(w, ['--keep', '1,3']));
      const text = read(w.repo, 'CHANGELOG.md');
      const unreleased = text.slice(text.indexOf('## [Unreleased]'), text.indexOf('## [1.3.0]'));
      assert.ok(unreleased.includes('[#1]') && unreleased.includes('[#3]') && !unreleased.includes('[#2]'), `#1 and #3 stay, got: ${unreleased}`);
      assert.ok(unreleased.includes('### Added') && unreleased.includes('### Fixed'), `both categories stay, got: ${unreleased}`);
    });

    test('an entry the work commit writes, its Fixes line naming it, links to the work commit', () => {
      const { w } = releaseWorld({ issues: { 6: { state: 'OPEN', labels: [{ name: 'status:complete' }] } } });
      w.write('CHANGELOG.md', read(w.repo, 'CHANGELOG.md').replace('- [#3](../../issues/3) - A fixed thing.', '- [#3](../../issues/3) - A fixed thing.\n- [#6](../../issues/6) - Written with the work.'));
      assertReleased(w, shipRelease(w, [], { input: 'fix: six\n\nFixes #6\n' }));
      const work = headOf(w, 'HEAD~1').slice(0, 7);
      assert.ok(read(w.repo, 'CHANGELOG.md').includes(linked(6, work, 'Written with the work.')), `#6 links to the work commit ${work}, got: ${read(w.repo, 'CHANGELOG.md')}`);
    });

    test('a CRLF CHANGELOG comes back CRLF', () => {
      const { w } = releaseWorld({ changelog: CHANGELOG.replace(/\n/g, '\r\n') });
      assertReleased(w, shipRelease(w));
      const text = read(w.repo, 'CHANGELOG.md');
      assert.doesNotMatch(text, /(^|[^\r])\n/, 'no bare LF in the CHANGELOG');
      assert.ok(text.includes(`## [Unreleased]\r\n\r\n## [1.3.0] - ${today()}\r\n`), `moved, got: ${JSON.stringify(text.slice(0, 200))}`);
    });
  });

  describe('release: the ship\'s commit links', () => {
    const CODE_ONLY = '- [#4](../../issues/4) - Rode a code-only commit.';
    const NO_ISSUE = '- (no issue) - Mentions [#1](../../issues/1) in passing.';

    /**
     * #1 and #3 closed by `Fixes` commits; #2 written by the first commit and closed by
     * none; #4 and a `(no issue)` entry written by a later commit naming no issue, the
     * way a code-only item rides a commit.
     */
    const codeOnlyWorld = (issues) => {
      const { w, shas } = releaseWorld({ commits: ['feat: one\n\nFixes #1', 'fix: three\n\nFixes #3'], issues });
      const entry = '- [#3](../../issues/3) - A fixed thing.';
      w.write('CHANGELOG.md', read(w.repo, 'CHANGELOG.md').replace(entry, `${entry}\n${CODE_ONLY}\n${NO_ISSUE}`));
      w.git('commit', '-qam', 'feat: four, code only');
      return {
        w, shas, initial: w.git('rev-list', '--max-parents=0', '--abbrev-commit', 'HEAD').trim(), codeOnly: w.git('rev-parse', '--short', 'HEAD').trim(),
      };
    };

    test('a moved entry no commit closes, its issue passed, links to the commit that wrote its line, and the file passes the lint', () => {
      const { w, initial, codeOnly } = codeOnlyWorld(passed(2, 4));
      assertReleased(w, shipRelease(w));
      const text = read(w.repo, 'CHANGELOG.md');
      assert.ok(text.includes(linked(2, initial, 'Second added thing,')), `#2 links to the first commit, got: ${text}`);
      assert.ok(text.includes(linked(4, codeOnly, 'Rode a code-only commit.')), `#4 links to the code-only commit, got: ${text}`);
      assert.ok(text.split('\n').includes(NO_ISSUE), `the (no issue) entry is left as written, got: ${text}`);
      assert.deepStrictEqual(lintText(text), [], 'no violation, commit-link included');
    });

    test('a closed issue counts as passed for an entry linked by its line', () => {
      const { w, initial } = codeOnlyWorld({ ...passed(4), 2: { state: 'CLOSED', labels: [] } });
      assertReleased(w, shipRelease(w));
      assert.ok(read(w.repo, 'CHANGELOG.md').includes(linked(2, initial, 'Second added thing,')), '#2 links to the first commit');
    });

    test('a --keep entry no commit closes stays under [Unreleased] unlinked', () => {
      const { w } = codeOnlyWorld(passed(2));
      assertReleased(w, shipRelease(w, ['--keep', '4']));
      const text = read(w.repo, 'CHANGELOG.md');
      const unreleased = text.slice(text.indexOf('## [Unreleased]'), text.indexOf('## [1.3.0]'));
      assert.ok(unreleased.split('\n').includes(CODE_ONLY), `#4 stays as written, got: ${unreleased}`);
    });

    test('an entry linked by its line whose issue is not passed: the ship stops before any write, naming it, its stage and how to go on', () => {
      const { w } = codeOnlyWorld({ ...passed(2), 4: { state: 'OPEN', labels: [{ name: 'status:qa' }] } });
      const res = shipRefuses(w, []);
      assert.ok(res.all.includes('#4 is at status:qa'), `names #4 and its stage, got: ${res.all}`);
      assert.match(res.all, /pass it or add --keep 4;/, `says how to go on, got: ${res.all}`);
      assert.doesNotMatch(res.all, /#2 is at/, 'the passed issue is not named');
    });

    test('an entry linked by its line whose open issue has no status label: the ship stops before any write, naming it', () => {
      const { w } = codeOnlyWorld({ ...passed(2), 4: { state: 'OPEN', labels: [{ name: 'type:bug' }] } });
      const res = shipRefuses(w, []);
      assert.ok(res.all.includes('#4 has no status label'), `names #4, got: ${res.all}`);
    });
  });

  describe('release: the ship refused before any write', () => {
    test('an empty [Unreleased], every entry kept, and a stray line under [Unreleased]: each its release line', () => {
      const shapes = [
        ['an empty [Unreleased]', { changelog: ['# Changelog', '', '## [Unreleased]', '', ...RELEASED].join('\n') }, [], 'nothing under [Unreleased] would move to 1.3.0'],
        ['every entry kept', {}, ['--keep', '1,2,3'], 'nothing under [Unreleased] would move to 1.3.0'],
        ['a stray line', { changelog: ['# Changelog', '', ...UNRELEASED.slice(0, 7), 'A stray paragraph.', '', ...UNRELEASED.slice(7), ...RELEASED].join('\n') }, [], 'is neither an entry nor a category heading'],
      ];
      for (const [shape, fixture, args, says] of shapes) {
        const { w } = releaseWorld(fixture);
        const res = shipRefuses(w, args);
        assert.match(res.all, new RegExp(`^ship: .*${says.replace(/[[\]]/g, '\\$&')}`, 'm'), `${shape}: the release step's line, got: ${res.all}`);
      }
    });

    test('a checks caller with no release job: the caller check stops the ship before any write', () => {
      const { w } = releaseWorld({ files: { [CALLER]: 'name: workkit checks\non:\n  push:\n    branches: [main]\njobs:\n  checks:\n    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main\n' } });
      const res = shipRefuses(w, []);
      assert.match(res.all, new RegExp(`^ship: ${CALLER} has no release job; run the standards heal \\(workkit heal\\) and commit the caller$`, 'm'), `the caller line, got: ${res.all}`);
    });

    test('a version that is not x.y.z, and --keep with no value or not a number: usage, exit 2, nothing written', () => {
      for (const [what, args, version] of [['--version 1.3', [], '1.3'], ['--keep x', ['--keep', 'x'], '1.3.0'], ['--keep', ['--keep'], '1.3.0']]) {
        const { w } = releaseWorld();
        const head = headOf(w);
        const res = shipRelease(w, args, { version });
        assert.strictEqual(res.code, 2, `${what}: exit 2, got: ${res.all}`);
        assert.match(res.all, /^ship: usage: workkit ship /m, `${what}: the usage line, got: ${res.all}`);
        assert.strictEqual(headOf(w), head, `${what}: HEAD did not move`);
      }
    });
  });

  describe('release: the beforeRelease hooks', () => {
    test('a release past its checks: the hook runs before any file changes, seeing WORKKIT_VERSION, and the release is written after it', () => {
      const { w } = releaseWorld({
        hooks: (g) => ({ beforeRelease: [g.note('"beforeRelease $WORKKIT_VERSION $(node -p "require(\'./package.json\').version")"')] }),
      });
      assertReleased(w, shipRelease(w));
      assert.deepStrictEqual(orderOf(w, 'beforeRelease'), ['beforeRelease 1.3.0 1.2.3'], 'the hook saw the version it releases, package.json not yet bumped');
      assert.strictEqual(parsed(w.repo, 'package.json').version, '1.3.0', 'the bump written after');
    });

    test('a beforeRelease hook exiting 1: no release commit, no version file or CHANGELOG change, its line, exit 1, the work commit standing', () => {
      const { w } = releaseWorld({ hooks: (g) => ({ beforeRelease: ['exit 1'], afterShip: [g.note('afterShip')] }) });
      const res = shipRelease(w);
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.all}`);
      assert.match(res.all, /^ship: a beforeRelease hook failed; nothing was \S/m, 'the before-hook line');
      assert.strictEqual(originSubjects(w)[0], 'docs: a note', 'the work commit stands, no release commit');
      assert.strictEqual(read(w.repo, 'package.json'), PACKAGE, 'package.json untouched');
      assert.strictEqual(read(w.repo, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG untouched');
      assert.deepStrictEqual(orderOf(w, 'afterShip'), [], 'no afterShip');
    });

    test('a version script failing after npm wrote: every file put back, no release commit, exit 1', () => {
      const failing = json({ name: 'scratch-core', version: '1.2.3', scripts: { version: 'exit 1' } });
      const { w } = releaseWorld({
        pkg: VERSIONED_ROOT, files: { ...PACKAGES, 'packages/core/package.json': failing, 'package-lock.json': workspaceLock('1.2.3') },
        hooks: noting('afterShip'),
      });
      const names = ['package.json', 'packages/core/package.json', 'package-lock.json', 'CHANGELOG.md'];
      const before = names.map((f) => read(w.repo, f));
      const res = shipRelease(w);
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.all}`);
      assert.match(res.all, /^ship: npm .*failed/m, `npm's failure line, got: ${res.all}`);
      names.forEach((f, i) => assert.strictEqual(read(w.repo, f), before[i], `${f} as it was`));
      assert.notStrictEqual(originSubjects(w)[0], 'chore(release): 1.3.0', 'no release commit');
      assert.deepStrictEqual(orderOf(w, 'afterShip'), [], 'no afterShip');
    });
  });
});
