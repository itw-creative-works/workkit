// Tests for workflow/ship/release.js: the ship's release commit in one command (the
// bump, the commit-link backfill, the dated section; a refusal writes nothing).
// Each case builds a real repo with real `Fixes #N` commits, and the child's scratch
// home reaches no gh account, so the handle is absent: the offline release. The
// bump runs the real npm, offline, so a fetch it tried would fail the case.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_DEADLINE,
} = require('../lib/harness');
const {
  spawnSync, execFileSync, joinPath, shellPath, NODE_DIR, SYSTEM_PATH,
} = require('../lib/platform');
const { enabledWith } = require('../lib/ship-world');
const { mods } = require('../lib/mods-inputs');
const { skipWithoutNpm, npmEnv } = require('../lib/core-repo');
const { writeGh } = require('../lib/gh-stub');
const { readArgv } = require('../lib/argv-log');
const { lintText } = require('../../workflow/changelog/lint');

const SCRIPT = path.join(__dirname, '..', '..', 'workflow', 'ship', 'release.js');

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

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
const UNVERSIONED = '{\n  "name": "scratch",\n  "private": true\n}\n';
// The kit's own shape: an unversioned workspace root over the packages under packages/*.
const WORKSPACE_ROOT = '{\n  "name": "scratch",\n  "private": true,\n  "workspaces": ["packages/*"]\n}\n';
const packageFile = (name, version) => `{\n  "name": "${name}",\n  "version": "${version}",\n  "private": false\n}\n`;
const PLUGIN_FILE = path.join('.claude-plugin', 'plugin.json');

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
  name: 'scratch', version: '1.2.3', private: true, workspaces: ['packages/*'],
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

/** Each issue open at `status:complete`, the owner's pass. */
const passed = (...numbers) => Object.fromEntries(numbers.map((n) => [n, { state: 'OPEN', labels: [{ name: 'status:complete' }] }]));

/** The script run from a scratch home against `--dir <repo>`, `ghBin` first on its PATH when given. */
const release = (dir, args, ghBin = null) => {
  const home = mkTmp('release-');
  const res = spawnSync(process.execPath, [SCRIPT, ...args, '--dir', dir], {
    cwd: home,
    env: npmEnv(home, { npm_config_offline: 'true', ...(ghBin ? { PATH: joinPath(ghBin, NODE_DIR, SYSTEM_PATH) } : {}) }),
    encoding: 'utf8',
    timeout: SPAWN_DEADLINE,
  });
  cleanup(home);
  return { code: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
};

const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const parsed = (dir, file) => JSON.parse(read(dir, file));
const exists = (dir, file) => fs.existsSync(path.join(dir, file));

/** An entry line as the backfill writes it, its commit link after the issue. */
const linked = (n, sha, text) => `- [#${n}](../../issues/${n}) [\`${sha}\`](../../commit/${sha}) - ${text}`;

/** The refusal shape: exit 1, one `release:` line on stderr, nothing on stdout or disk. */
const assertRefused = (dir, res, says) => {
  assert.strictEqual(res.code, 1, `exit 1 (stderr: ${res.stderr})`);
  assert.strictEqual(res.stdout, '', 'nothing on stdout');
  const lines = res.stderr.trim().split('\n');
  assert.strictEqual(lines.length, 1, `one stderr line, got: ${res.stderr}`);
  assert.ok(lines[0].startsWith('release: '), `the line opens with release:, got: ${lines[0]}`);
  assert.ok(lines[0].includes(says), `names why (${says}), got: ${lines[0]}`);
};

describe('release', { skip: skipWithoutNpm() }, () => {
  describe('release: the version bump', () => {
    test('a single package moves package.json and both lockfile spots, and names each', () => {
      const { dir } = mkRepo({ files: { 'package-lock.json': LOCK } });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(JSON.stringify(parsed(dir, 'package.json')), '{"name":"scratch","version":"1.3.0","description":"a fixture","config":{"version":"1.2.3"}}', 'only the top-level version moved');
      const lock = parsed(dir, 'package-lock.json');
      assert.strictEqual(lock.version, '1.3.0', 'the lockfile\'s top-level version');
      assert.strictEqual(lock.packages[''].version, '1.3.0', 'the lockfile\'s root entry');
      assert.strictEqual(lock.packages['node_modules/dep'].version, '1.2.3', 'a dependency at the old number stays');
      assert.strictEqual(res.stdout, 'released 1.3.0 (package.json, package-lock.json): 3 entries moved, 0 kept under [Unreleased]\n', 'the line names both');
      cleanup(dir);
    });

    test('a plugin manifest alone is bumped, and named', () => {
      const { dir } = mkRepo({ pkg: null, plugin: PLUGIN });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'only the version line changed');
      assert.ok(!exists(dir, 'package.json'), 'no package.json appears');
      assert.strictEqual(res.stdout, 'released 1.3.0 (.claude-plugin/plugin.json): 3 entries moved, 0 kept under [Unreleased]\n', 'the line names it');
      cleanup(dir);
    });

    test('a package.json with no version is left alone beside a versioned manifest', () => {
      const { dir } = mkRepo({ pkg: UNVERSIONED, plugin: PLUGIN });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(read(dir, 'package.json'), UNVERSIONED, 'package.json untouched');
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'the manifest bumped');
      assert.ok(res.stdout.startsWith('released 1.3.0 (.claude-plugin/plugin.json): '), `names only the manifest, got: ${res.stdout}`);
      cleanup(dir);
    });

    test('a plugin manifest moves with package.json and the lockfile, each keeping its own line ending', () => {
      const { dir } = mkRepo({ pkg: PACKAGE.replace(/\n/g, '\r\n'), plugin: PLUGIN, files: { 'package-lock.json': LOCK } });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'the manifest bumped, every other byte kept');
      const pkg = read(dir, 'package.json');
      assert.strictEqual(JSON.parse(pkg).version, '1.3.0', 'package.json bumped');
      assert.doesNotMatch(pkg, /(^|[^\r])\n/, `package.json still CRLF, got: ${JSON.stringify(pkg)}`);
      assert.strictEqual(parsed(dir, 'package-lock.json').packages[''].version, '1.3.0', 'the lockfile bumped');
      assert.strictEqual(res.stdout, 'released 1.3.0 (package.json, .claude-plugin/plugin.json, package-lock.json): 3 entries moved, 0 kept under [Unreleased]\n', 'the line names all three');
      cleanup(dir);
    });

    test('a workspaces repo moves the root, each lockstep package and their lockfile entries; a package at another version stays', () => {
      const { dir } = mkRepo({ pkg: VERSIONED_ROOT, files: { ...PACKAGES, 'package-lock.json': workspaceLock('1.2.3') } });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(parsed(dir, 'package.json').version, '1.3.0', 'the root bumped');
      assert.strictEqual(parsed(dir, 'packages/core/package.json').version, '1.3.0', 'the lockstep package bumped');
      assert.strictEqual(read(dir, 'packages/other/package.json'), PACKAGES['packages/other/package.json'], 'the package at its own version untouched');
      const lock = parsed(dir, 'package-lock.json');
      assert.strictEqual(lock.version, '1.3.0', 'the lockfile\'s top-level version');
      assert.strictEqual(lock.packages[''].version, '1.3.0', 'the lockfile\'s root entry');
      assert.strictEqual(lock.packages['packages/core'].version, '1.3.0', 'the lockstep package\'s lockfile entry');
      assert.strictEqual(lock.packages['packages/other'].version, '0.4.0', 'the other package\'s lockfile entry stays');
      assert.ok(!exists(dir, 'node_modules'), 'npm installed nothing');
      assert.strictEqual(res.stdout, 'released 1.3.0 (package.json, packages/core/package.json, package-lock.json): 3 entries moved, 0 kept under [Unreleased]\n', 'the line names each file');
      cleanup(dir);
    });

    test('an unversioned workspace root under a plugin manifest stays, and its lockstep package moves', () => {
      const { dir } = mkRepo({
        pkg: WORKSPACE_ROOT, plugin: PLUGIN, files: { ...PACKAGES, 'package-lock.json': workspaceLock(null) },
      });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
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
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(parsed(dir, 'packages/core/package.json').version, '1.3.0', 'the nameless package bumped');
      cleanup(dir);
    });

    test('a workspaces repo with no lockfile gets none, and its lockstep package moves', () => {
      const { dir } = mkRepo({ pkg: VERSIONED_ROOT, files: PACKAGES });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(parsed(dir, 'package.json').version, '1.3.0', 'the root bumped');
      assert.strictEqual(parsed(dir, 'packages/core/package.json').version, '1.3.0', 'the lockstep package bumped');
      assert.ok(!exists(dir, 'package-lock.json'), 'no lockfile appears');
      assert.strictEqual(res.stdout, 'released 1.3.0 (package.json, packages/core/package.json): 3 entries moved, 0 kept under [Unreleased]\n', 'the line names no lockfile');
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
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(parsed(dir, 'package.json').version, '1.3.0', 'the root bumped');
      assert.strictEqual(parsed(dir, 'packages/my pkg/package.json').version, '1.3.0', 'the spaced package bumped');
      assert.strictEqual(parsed(dir, 'package-lock.json').packages['packages/my pkg'].version, '1.3.0', 'its lockfile entry bumped');
      cleanup(dir);
    });

    test('the release step makes no commit and no tag', () => {
      const { dir } = mkRepo({ files: { 'package-lock.json': LOCK } });
      const head = git(dir, 'rev-parse', 'HEAD');
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(git(dir, 'rev-parse', 'HEAD'), head, 'HEAD did not move');
      assert.strictEqual(git(dir, 'tag', '--list'), '', 'no tag');
      assert.strictEqual(git(dir, 'status', '--porcelain', '--', 'package.json'), 'M package.json', 'the bump waits uncommitted');
      cleanup(dir);
    });
  });

  describe('release: the move', () => {
    test('every entry moves under a dated section, categories kept, each with its commit link', () => {
      const { dir, shas } = mkRepo();
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const expected = [
        '# Changelog',
        '',
        '## [Unreleased]',
        '',
        `## [1.3.0] - ${today()}`,
        '',
        '### Added',
        linked(1, shas[1], 'First added thing.'),
        linked(2, shas[2], 'Second added thing,'),
        '  wrapped onto a second line.',
        '',
        '### Fixed',
        linked(3, shas[3], 'A fixed thing.'),
        '',
        ...RELEASED,
      ].join('\n');
      assert.strictEqual(read(dir, 'CHANGELOG.md'), expected, 'the released file');
      cleanup(dir);
    });

    test('--keep leaves the named entry under [Unreleased] and drops the category it emptied', () => {
      const { dir, shas } = mkRepo();
      const res = release(dir, ['1.3.0', '--keep', '3']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const expected = [
        '# Changelog',
        '',
        '## [Unreleased]',
        '',
        '### Fixed',
        linked(3, shas[3], 'A fixed thing.'),
        '',
        `## [1.3.0] - ${today()}`,
        '',
        '### Added',
        linked(1, shas[1], 'First added thing.'),
        linked(2, shas[2], 'Second added thing,'),
        '  wrapped onto a second line.',
        '',
        ...RELEASED,
      ].join('\n');
      assert.strictEqual(read(dir, 'CHANGELOG.md'), expected, 'Fixed stays behind, and appears nowhere in the release');
      cleanup(dir);
    });

    test('a first release keeps the rule and Contributors below the new section', () => {
      // [Unreleased] as the only section: everything after its last entry is the
      // file's tail, and it stays at the bottom rather than moving with the entries.
      const tail = ['---', '', '## Contributors', '', '- [@who]', '', '[@who]: https://github.com/who', ''];
      const { dir, shas } = mkRepo({ changelog: ['# Changelog', '', ...UNRELEASED, ...tail].join('\n') });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const expected = [
        '# Changelog',
        '',
        '## [Unreleased]',
        '',
        `## [1.3.0] - ${today()}`,
        '',
        '### Added',
        linked(1, shas[1], 'First added thing.'),
        linked(2, shas[2], 'Second added thing,'),
        '  wrapped onto a second line.',
        '',
        '### Fixed',
        linked(3, shas[3], 'A fixed thing.'),
        '',
        ...tail,
      ].join('\n');
      assert.strictEqual(read(dir, 'CHANGELOG.md'), expected, 'the tail stays last');
      cleanup(dir);
    });

    test('--keep takes a comma list or a repeated flag, alike', () => {
      const comma = mkRepo();
      const repeated = mkRepo();
      assert.strictEqual(release(comma.dir, ['1.3.0', '--keep', '1,3']).code, 0, 'the comma form exits 0');
      assert.strictEqual(release(repeated.dir, ['1.3.0', '--keep', '1', '--keep', '3']).code, 0, 'the repeated form exits 0');
      const text = read(comma.dir, 'CHANGELOG.md');
      const unreleased = text.slice(text.indexOf('## [Unreleased]'), text.indexOf('## [1.3.0]'));
      assert.ok(unreleased.includes('[#1]') && unreleased.includes('[#3]') && !unreleased.includes('[#2]'), `#1 and #3 stay, got: ${unreleased}`);
      assert.ok(unreleased.includes('### Added') && unreleased.includes('### Fixed'), `both categories stay, got: ${unreleased}`);
      const shaFree = (t) => t.replace(/`[0-9a-f]{7,40}`\]\(\.\.\/\.\.\/commit\/[0-9a-f]{7,40}\)/g, 'SHA');
      assert.strictEqual(shaFree(read(repeated.dir, 'CHANGELOG.md')), shaFree(text), 'the two forms write the same file');
      cleanup(comma.dir); cleanup(repeated.dir);
    });

    test('a repo with no remote still links every moved entry, with no handle', () => {
      // The commit links are relative and need no remote; only the handle needs
      // a GitHub one, so without it the attribution is simply absent.
      const { dir, shas } = mkRepo({ remote: false });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(1, shas[1], 'First added thing.')), `#1 linked, got: ${text}`);
      assert.ok(text.includes(linked(3, shas[3], 'A fixed thing.')), `#3 linked, got: ${text}`);
      assert.ok(!text.includes('Thanks'), `no handle, got: ${text}`);
      cleanup(dir);
    });

    test('a kept entry with no closing commit is not reported', () => {
      const { dir } = mkRepo({ commits: ['feat: one\n\nFixes #1', 'feat: two\n\nFixes #2'] });
      const res = release(dir, ['1.3.0', '--keep', '3']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(res.stderr, '', 'an open item is expected to have no commit yet');
      cleanup(dir);
    });

    test('a --keep number matching no entry is named, and the release goes on', () => {
      const { dir } = mkRepo();
      const res = release(dir, ['1.3.0', '--keep', '3,33']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(res.stderr, 'release: --keep #33 matches no [Unreleased] entry.\n', 'the typo named, the match not');
      assert.ok(res.stdout.includes('2 entries moved, 1 kept'), `released, got: ${res.stdout}`);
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
      return {
        dir, shas, initial: git(dir, 'rev-list', '--max-parents=0', '--abbrev-commit', 'HEAD'), codeOnly: git(dir, 'rev-parse', '--short', 'HEAD'),
      };
    };

    test('a moved entry no commit closes, its issue passed, links to the commit that wrote its line', () => {
      const { dir, initial, codeOnly } = codeOnlyRepo();
      const res = release(dir, ['1.3.0'], stageGh(passed(2, 4)));
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(2, initial, 'Second added thing,')), `#2 links to the first commit, got: ${text}`);
      assert.ok(text.includes(linked(4, codeOnly, 'Rode a code-only commit.')), `#4 links to the code-only commit, got: ${text}`);
      assert.strictEqual(res.stderr, '', 'nothing to report');
      cleanup(dir);
    });

    test('the stages of the issues linked by their line are one issues read, never one read each', () => {
      const { dir } = codeOnlyRepo();
      const gh = stageGh(passed(2, 4));
      assert.strictEqual(release(dir, ['1.3.0'], gh).code, 0, 'exit 0');
      const reads = stageCalls(gh).filter(([noun, verb]) => (noun === 'api' && verb === 'graphql') || (noun === 'issue' && verb === 'view'));
      assert.deepStrictEqual(reads.map((c) => c.slice(0, 2).join(' ')), ['api graphql'], 'one issues read for #2 and #4');
      cleanup(dir);
    });

    test('an entry a Fixes commit closes keeps that link over the commit that wrote its line', () => {
      const { dir, shas } = codeOnlyRepo();
      assert.strictEqual(release(dir, ['1.3.0'], stageGh(passed(2, 4))).code, 0, 'exit 0');
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(1, shas[1], 'First added thing.')), `#1 links to its Fixes commit, got: ${text}`);
      assert.ok(text.includes(linked(3, shas[3], 'A fixed thing.')), `#3 links to its Fixes commit, got: ${text}`);
      cleanup(dir);
    });

    test('the released file passes the changelog lint', () => {
      const { dir } = codeOnlyRepo();
      assert.strictEqual(release(dir, ['1.3.0'], stageGh(passed(2, 4))).code, 0, 'exit 0');
      assert.deepStrictEqual(lintText(read(dir, 'CHANGELOG.md')), [], 'no violation, commit-link included');
      cleanup(dir);
    });

    test('a --keep entry no commit closes stays under [Unreleased] unlinked', () => {
      const { dir } = codeOnlyRepo();
      const res = release(dir, ['1.3.0', '--keep', '4'], stageGh(passed(2)));
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const text = read(dir, 'CHANGELOG.md');
      const unreleased = text.slice(text.indexOf('## [Unreleased]'), text.indexOf('## [1.3.0]'));
      assert.ok(unreleased.split('\n').includes(CODE_ONLY), `#4 stays as written, got: ${unreleased}`);
      cleanup(dir);
    });

    test('a (no issue) entry mentioning an issue link is left as written', () => {
      const { dir } = codeOnlyRepo();
      assert.strictEqual(release(dir, ['1.3.0'], stageGh(passed(2, 4))).code, 0, 'exit 0');
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.split('\n').includes(NO_ISSUE), `no link added after the prose's issue link, got: ${text}`);
      cleanup(dir);
    });

    test('a closed issue counts as passed for an entry linked by its line', () => {
      const { dir, initial } = codeOnlyRepo();
      const res = release(dir, ['1.3.0'], stageGh({ ...passed(4), 2: { state: 'CLOSED', labels: [] } }));
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(2, initial, 'Second added thing,')), `#2 links to the first commit, got: ${text}`);
      cleanup(dir);
    });

    test('an entry linked by its line whose issue is not passed refuses, naming it and its stage, and writes nothing', () => {
      const { dir } = codeOnlyRepo();
      const before = ['package.json', 'CHANGELOG.md'].map((f) => read(dir, f));
      const res = release(dir, ['1.3.0'], stageGh({ ...passed(2), 4: { state: 'OPEN', labels: [{ name: 'status:qa' }] } }));
      assertRefused(dir, res, '#4 is at status:qa');
      assert.match(res.stderr, /pass it or add --keep 4;/, `says how to go on, got: ${res.stderr}`);
      assert.doesNotMatch(res.stderr, /#2\b/, 'the passed issue is not named');
      assert.deepStrictEqual(['package.json', 'CHANGELOG.md'].map((f) => read(dir, f)), before, 'nothing written');
      cleanup(dir);
    });

    test('an entry linked by its line whose open issue has no status label refuses, naming it as having none, and writes nothing', () => {
      const { dir } = codeOnlyRepo();
      const before = ['package.json', 'CHANGELOG.md'].map((f) => read(dir, f));
      const res = release(dir, ['1.3.0'], stageGh({ ...passed(2), 4: { state: 'OPEN', labels: [{ name: 'type:bug' }] } }));
      assertRefused(dir, res, '#4 has no status label');
      assert.deepStrictEqual(['package.json', 'CHANGELOG.md'].map((f) => read(dir, f)), before, 'nothing written');
      cleanup(dir);
    });

    test('a stage gh cannot read refuses, naming the read, and writes nothing', () => {
      const { dir } = codeOnlyRepo();
      const before = ['package.json', 'CHANGELOG.md'].map((f) => read(dir, f));
      const res = release(dir, ['1.3.0'], stageGh({}, { fails: true }));
      assertRefused(dir, res, 'reading #2\'s stage: gh api graphql failed: error connecting to api.github.com');
      assert.deepStrictEqual(['package.json', 'CHANGELOG.md'].map((f) => read(dir, f)), before, 'nothing written');
      cleanup(dir);
    });

    test('an uncommitted entry no commit closes refuses, naming it, and writes nothing', () => {
      const { dir } = codeOnlyRepo();
      addUnder3(dir, '- [#5](../../issues/5) - Not committed yet.');
      const before = ['package.json', 'CHANGELOG.md'].map((f) => read(dir, f));
      const res = release(dir, ['1.3.0']);
      assertRefused(dir, res, '#5 has no closing commit');
      assert.doesNotMatch(res.stderr, /#[24]\b/, 'the committed entries are not named');
      assert.deepStrictEqual(['package.json', 'CHANGELOG.md'].map((f) => read(dir, f)), before, 'nothing written');
      cleanup(dir);
    });

    test('an uncommitted entry a Fixes commit closes links to that commit', () => {
      const { dir, shas } = mkRepo({ commits: [...COMMITS, 'feat: six\n\nFixes #6'] });
      addUnder3(dir, '- [#6](../../issues/6) - Written after its commit.');
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const text = read(dir, 'CHANGELOG.md');
      assert.ok(text.includes(linked(6, shas[6], 'Written after its commit.')), `#6 links to its Fixes commit, got: ${text}`);
      cleanup(dir);
    });

    test('with commit.attribution false, an entry closed by a Claude-authored commit is released with its link and no thanks', () => {
      const { dir, shas } = mkRepo({
        authors: { 1: 'Claude <noreply@anthropic.com>' },
        files: { '.workkit/settings.json': '{\n  "commit": { "attribution": false }\n}\n' },
      });
      const res = release(dir, ['1.3.0'], stageGh({}, { login: 'claude' }));
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const text = read(dir, 'CHANGELOG.md');
      const section = text.slice(text.indexOf('## [1.3.0]'), text.indexOf('## [1.2.3]'));
      // #2 and #3 are the person's commits, which the stand-in also answers for; #1 alone is Claude's.
      assert.ok(section.split('\n').includes(linked(1, shas[1], 'First added thing.')), `#1 links to its commit with no thanks, got: ${section}`);
      cleanup(dir);
    });
  });

  describe('release: the printed line', () => {
    test('--dry-run ends on a dry run: would release line and writes nothing', () => {
      const { dir } = mkRepo();
      const res = release(dir, ['1.3.0', '--keep', '3', '--dry-run']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const lines = res.stdout.split('\n').filter(Boolean);
      assert.ok(lines[lines.length - 1].startsWith('dry run: would release'), `the last line says what it would do, got: ${res.stdout}`);
      assert.strictEqual(read(dir, 'package.json'), PACKAGE, 'package.json untouched');
      assert.strictEqual(read(dir, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG untouched');
      cleanup(dir);
    });
  });

  describe('release: line endings', () => {
    test('a CRLF CHANGELOG comes back CRLF', () => {
      const crlf = (t) => t.replace(/\n/g, '\r\n');
      const { dir } = mkRepo({ changelog: crlf(CHANGELOG) });
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      const text = read(dir, 'CHANGELOG.md');
      assert.doesNotMatch(text, /(^|[^\r])\n/, 'no bare LF in the CHANGELOG');
      assert.ok(text.includes(`## [Unreleased]\r\n\r\n## [1.3.0] - ${today()}\r\n`), `moved, got: ${JSON.stringify(text.slice(0, 200))}`);
      cleanup(dir);
    });
  });

  describe('release: refusals write nothing', () => {
    /** A refusal case: run it, assert the shape, and assert every file unchanged. */
    const refuses = (name, args, says, fixture = {}) => {
      test(name, () => {
        const { dir } = mkRepo(fixture);
        const files = ['package.json', PLUGIN_FILE, 'CHANGELOG.md'].filter((f) => exists(dir, f));
        const before = files.map((f) => read(dir, f));
        assertRefused(dir, release(dir, args), says);
        files.forEach((f, i) => assert.strictEqual(read(dir, f), before[i], `${f} untouched`));
        cleanup(dir);
      });
    };

    refuses('a version that is not semver', ['1.3'], 'not a semver version');
    refuses('the version package.json already carries', ['1.2.3'], 'already at 1.2.3');
    refuses('neither version file carrying a version', ['1.3.0'], 'neither package.json nor .claude-plugin/plugin.json', {
      pkg: UNVERSIONED,
    });
    refuses('no version file at all', ['1.3.0'], 'neither package.json nor .claude-plugin/plugin.json', {
      pkg: null,
    });
    test('a version script failing after npm wrote puts every file back, and the fixed rerun releases', () => {
      // The workspace package's script fails after npm has written the root, the package and the lockfile.
      const failing = json({ name: 'scratch-core', version: '1.2.3', scripts: { version: 'exit 1' } });
      const files = { ...PACKAGES, 'packages/core/package.json': failing, 'package-lock.json': workspaceLock('1.2.3') };
      const { dir } = mkRepo({ pkg: VERSIONED_ROOT, plugin: PLUGIN, files });
      const names = ['package.json', 'packages/core/package.json', 'package-lock.json', PLUGIN_FILE, 'CHANGELOG.md'];
      const before = names.map((f) => read(dir, f));
      assertRefused(dir, release(dir, ['1.3.0']), 'npm version');
      names.forEach((f, i) => assert.strictEqual(read(dir, f), before[i], `${f} as it was`));
      fs.writeFileSync(path.join(dir, 'packages/core/package.json'), PACKAGES['packages/core/package.json']);
      const rerun = release(dir, ['1.3.0']);
      assert.strictEqual(rerun.code, 0, `the rerun exits 0 (stderr: ${rerun.stderr})`);
      assert.strictEqual(parsed(dir, 'package-lock.json').packages['packages/core'].version, '1.3.0', 'the rerun moved the lockfile');
      cleanup(dir);
    });
    refuses('a CHANGELOG with no [Unreleased] heading', ['1.3.0'], 'no [Unreleased] heading', {
      changelog: ['# Changelog', '', ...RELEASED].join('\n'),
    });
    refuses('an empty [Unreleased]', ['1.3.0'], 'nothing under [Unreleased]', {
      changelog: ['# Changelog', '', '## [Unreleased]', '', ...RELEASED].join('\n'),
    });
    refuses('every entry kept', ['1.3.0', '--keep', '1,2,3'], 'nothing under [Unreleased]');
    refuses('a line under [Unreleased] that is neither an entry nor a category', ['1.3.0'], 'neither an entry nor a category heading', {
      changelog: ['# Changelog', '', ...UNRELEASED.slice(0, 7), 'A stray paragraph.', '', ...UNRELEASED.slice(7), ...RELEASED].join('\n'),
    });
  });

  describe('release: a checks caller not committed', () => {
    const CALLER = '.github/workflows/workkit-checks.yml';
    const CHECKS = 'name: workkit checks\non:\n  push:\n    branches: [main]\njobs:\n  checks:\n    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main\n';
    const RELEASE_JOB = '  release:\n    uses: o/r/.github/workflows/release.yml@main\n';
    const PENDING = `release: changes to ${CALLER} are not committed; commit the caller before the release commit; nothing was written.`;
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
    const assertPending = (dir, args) => {
      const before = bytes(dir);
      assertRefused(dir, release(dir, args), PENDING);
      bytes(dir).forEach((b, i) => assert.ok(b.equals(before[i]), `${WRITTEN[i]} byte for byte as it was`));
    };

    test('the caller changed on disk: the refusal, exit 1, nothing written', () => {
      const { dir } = callerRepo();
      writeCaller(dir);
      assertPending(dir, ['1.3.0']);
      cleanup(dir);
    });

    test('the caller staged, and a caller that is untracked: the refusal each time', () => {
      const staged = callerRepo();
      writeCaller(staged.dir);
      git(staged.dir, 'add', CALLER);
      assertPending(staged.dir, ['1.3.0']);
      const untracked = callerRepo(false);
      writeCaller(untracked.dir);
      assertPending(untracked.dir, ['1.3.0']);
      cleanup(staged.dir); cleanup(untracked.dir);
    });

    test('--dry-run with the caller changed: the refusal, exit 1', () => {
      const { dir } = callerRepo();
      writeCaller(dir);
      assertPending(dir, ['1.3.0', '--dry-run']);
      cleanup(dir);
    });

    test('a release the pending caller refuses runs no beforeRelease hook', () => {
      const { dir } = callerRepo();
      const marks = mkTmp('release-marks-');
      fs.mkdirSync(path.join(dir, '.workkit'));
      fs.writeFileSync(path.join(dir, '.workkit', 'settings.json'), enabledWith({ beforeRelease: [`echo ran >> "${shellPath(path.join(marks, 'ran'))}"`] }));
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'chore: hooks');
      writeCaller(dir);
      assertPending(dir, ['1.3.0']);
      assert.strictEqual(fs.existsSync(path.join(marks, 'ran')), false, 'no hook ran');
      cleanup(dir);
    });

    test('a committed caller with no change: it releases', () => {
      const { dir } = callerRepo();
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(res.stdout, 'released 1.3.0 (package.json, .claude-plugin/plugin.json, package-lock.json): 3 entries moved, 0 kept under [Unreleased]\n', 'the released line');
      assert.strictEqual(read(dir, PLUGIN_FILE), bumped(PLUGIN), 'the manifest bumped');
      cleanup(dir);
    });
  });

  describe('release: the beforeRelease hooks', () => {
    /**
     * A repo whose committed settings declare `command` as its one beforeRelease
     * hook, `marks` a scratch folder outside it for the hook to write in.
     */
    const hookedRepo = (command) => {
      const marks = mkTmp('release-marks-');
      const settings = enabledWith({ beforeRelease: [command(shellPath(marks))] });
      return { ...mkRepo({ files: { '.workkit/settings.json': settings } }), marks };
    };

    test('a release past its checks: the hook runs before any file changes, seeing WORKKIT_VERSION, and the release is written after it', () => {
      const { dir, marks } = hookedRepo((m) => `cp package.json CHANGELOG.md "${m}/" && echo "$WORKKIT_VERSION" > "${m}/version"`);
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(read(marks, 'version'), '1.3.0\n', 'the hook saw the version it releases');
      assert.strictEqual(read(marks, 'package.json'), PACKAGE, 'package.json as it was when the hook ran');
      assert.strictEqual(read(marks, 'CHANGELOG.md'), CHANGELOG, 'the CHANGELOG as it was when the hook ran');
      assert.strictEqual(parsed(dir, 'package.json').version, '1.3.0', 'the bump written after');
      assert.ok(read(dir, 'CHANGELOG.md').includes(`## [1.3.0] - ${today()}`), 'the section written after');
      cleanup(dir);
    });

    test('a beforeRelease hook exiting 1: no version file or CHANGELOG line changes, its line, exit 1', () => {
      const { dir } = hookedRepo(() => 'exit 1');
      const res = release(dir, ['1.3.0']);
      assert.strictEqual(res.code, 1, `exit 1 (stderr: ${res.stderr})`);
      assert.strictEqual(res.stderr.trim().split('\n').pop(), 'release: a beforeRelease hook failed; nothing was written.', `the line, got: ${res.stderr}`);
      assert.strictEqual(read(dir, 'package.json'), PACKAGE, 'package.json untouched');
      assert.strictEqual(read(dir, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG untouched');
      cleanup(dir);
    });

    test('--dir naming a workspace package: the root\'s hook runs once, at the git top level, seeing WORKKIT_VERSION', () => {
      const marks = mkTmp('release-marks-');
      const hook = `pwd -P >> "${shellPath(marks)}/where" && echo "$WORKKIT_VERSION" >> "${shellPath(marks)}/version"`;
      const { dir } = mkRepo({
        pkg: WORKSPACE_ROOT,
        files: { ...PACKAGES, 'packages/core/CHANGELOG.md': CHANGELOG, '.workkit/settings.json': enabledWith({ beforeRelease: [hook] }) },
      });
      const res = release(path.join(dir, 'packages', 'core'), ['1.3.0']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.strictEqual(read(marks, 'where'), `${shellPath(fs.realpathSync(dir))}\n`, 'once, at the repo root, not the package folder');
      assert.strictEqual(read(marks, 'version'), '1.3.0\n', 'the hook saw the version it releases');
      cleanup(dir);
    });

    test('--dry-run runs no beforeRelease hook', () => {
      const { dir, marks } = hookedRepo((m) => `echo ran >> "${m}/ran"`);
      const res = release(dir, ['1.3.0', '--dry-run']);
      assert.strictEqual(res.code, 0, `exit 0 (stderr: ${res.stderr})`);
      assert.ok(!exists(marks, 'ran'), 'no hook ran');
      cleanup(dir);
    });
  });

  describe('release: usage', () => {
    test('no version is a usage error, exit 2, nothing written', () => {
      const { dir } = mkRepo();
      const res = release(dir, []);
      assert.strictEqual(res.code, 2, 'exit 2');
      assert.ok(res.stderr.startsWith('release: '), `one release: line, got: ${res.stderr}`);
      assert.strictEqual(read(dir, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG untouched');
      cleanup(dir);
    });

    test('--keep with no value, or not a number, is a usage error', () => {
      const { dir } = mkRepo();
      assert.strictEqual(release(dir, ['1.3.0', '--keep']).code, 2, 'no value');
      assert.strictEqual(release(dir, ['1.3.0', '--keep', 'x']).code, 2, 'not a number');
      assert.strictEqual(read(dir, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG untouched');
      cleanup(dir);
    });
  });

  describe('release: the script itself', () => {
    test('its version files are the ones the commit gate passes as bookkeeping', () => {
      // The gate's version manifests (isManifest in hooks/mods/commit-gate/checks.js)
      // are VERSION_FILES at the root and nested, and the lockfile npm moves with
      // them, and nothing else.
      const files = /const VERSION_FILES = \[([^\]]+)\]/.exec(fs.readFileSync(SCRIPT, 'utf8'));
      assert.ok(files, 'release.js declares VERSION_FILES');
      const names = files[1].split(',').map((s) => s.trim().replace(/^'|'$/g, ''));
      const { isManifest } = mods('commit-gate/checks');
      const missed = names.flatMap((n) => [n, `packages/a/${n}`]).filter((p) => !isManifest(p));
      assert.deepStrictEqual(missed, [], 'every version file, at the root and nested, is a manifest to the gate');
      assert.ok(isManifest('package-lock.json'), 'the lockfile npm moves with them is one too');
      const others = ['plugin.json', 'packages/a/package.json.bak', 'claude-plugin/plugin.json', 'app.js'];
      assert.deepStrictEqual(others.filter((p) => isManifest(p)), [], 'and nothing beside them is');
    });
  });
});
