// Tests for the opt-in gate's logic: folderOpted(io, dir) in hooks/mods/guards.js, whether the repo holding a
// call's real folder opted in, and rosterOf, enabledRoots, repoNames, reposNamed, rosterPath and originless in hooks/mods/optin.js,
// the one roster read, its enabled folders, the names they are granted by, which of them his words fit, its lookup, and a work tree
// outside the pipeline. The folder is the call's
// own ($.session.cwd() before a Bash call, the event's cwd after it), never one read off the command's text: the
// wiring cases, the hooks-log and WORKKIT_HOOKS_OFF ones included, are test/mods/guards-tree-guard.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { OPT_IN_SHAPES, mkRepo, mkOriginRepo } = require('../lib/git-repo');
const { spawnSync } = require('../lib/platform');
const { slugFromRemote } = require('../../workflow/slug');
const { ioIn } = require('../../workflow/lib/io');
const { scratchWorkflowHome } = require('../lib/workflow-home');

// Each repo's .workkit/settings.json as text, the form the gate reads.
const SETTINGS = {
  enabled: OPT_IN_SHAPES.current,
  declined: '{ "enabled": false }\n',
  unanswered: '{}\n',
};

// An io over one repo at /w/r whose settings are `settings` (null for no file); /w/nowhere is in no repo.
const ioWith = (settings) => ({
  top: async (dir) => (dir === '/w/r' || dir.startsWith('/w/r/') ? '/w/r' : null),
  read: async (p) => (p === '/w/r/.workkit/settings.json' ? settings : null),
  exists: async () => false,
  run: async () => null,
  stat: async () => null,
  now: () => 0,
  pluginRoot: '/kit',
});

const opted = async (settings, dir = '/w/r') => Boolean(await mods('guards').folderOpted(ioWith(settings), dir));

describe('optin: the repo holding the folder', () => {
  test('enabled runs the hooks, from the root and from a folder under it', async () => {
    assert.strictEqual(await opted(SETTINGS.enabled), true, 'the root');
    assert.strictEqual(await opted(SETTINGS.enabled, '/w/r/packages/core'), true, 'a folder under it');
  });

  test('no settings file, "enabled": false and a file with no enabled key each stand the hooks down', async () => {
    for (const [answer, settings] of [['none', null], ['declined', SETTINGS.declined], ['no enabled key', SETTINGS.unanswered]]) {
      assert.strictEqual(await opted(settings), false, `a repo answering ${answer}`);
    }
  });

  test('outside any git repo: the gate says no', async () => {
    assert.strictEqual(await opted(SETTINGS.enabled, '/w/nowhere'), false, 'no repo');
  });
});

describe('optin.js: rosterOf, the one roster read', () => {
  test('rosterOf parses the machine folder\'s .repos.json, WORKKIT_USER_DIR moving it, null when absent or broken', async () => {
    const { rosterOf } = mods('optin');
    const roster = { repos: { '/w/o/repo': 'enabled' } };
    const files = { '/w/home/.workkit/.repos.json': JSON.stringify(roster), '/w/moved/.repos.json': '{ "repos": ' };
    const read = async (p) => files[p] ?? null;
    assert.deepStrictEqual(await rosterOf({ HOME: '/w/home' }, read), roster, 'the roster under HOME');
    assert.strictEqual(await rosterOf({ HOME: '/w/home', WORKKIT_USER_DIR: '/w/moved' }, read), null, 'WORKKIT_USER_DIR moves it, and a broken file is null');
    assert.strictEqual(await rosterOf({ HOME: '/w/empty' }, read), null, 'no roster is null');
  });
});

describe('optin.js: enabledRoots, the roster\'s enabled folders', () => {
  test('the enabled entries\' folders in roster order, a declined one left out; an empty roster has none', () => {
    const { enabledRoots } = mods('optin');
    const roster = { repos: { '/w/one': 'enabled', '/w/declined': 'declined', '/w/two': 'enabled' } };
    assert.deepStrictEqual(enabledRoots(roster), ['/w/one', '/w/two'], 'two enabled around a declined one');
    assert.deepStrictEqual(enabledRoots({ repos: {} }), [], 'an empty roster');
  });
});

describe('optin.js: repoNames, the names the owner may grant a repo by', () => {
  test('each enabled roster folder\'s name lowered, a leading dot dropped, a declined one left out; the home repo set in site.repo is no name', async () => {
    const files = {
      '/w/home/.workkit/.repos.json': JSON.stringify({ repos: { '/w/o/.Dotfiles': 'enabled', '/w/o/gone': 'declined', '/w/o/Omega': 'enabled' } }),
      '/w/home/.workkit/settings.json': JSON.stringify({ site: { repo: 'me/workkit' } }),
    };
    const names = await mods('optin').repoNames({ HOME: '/w/home' }, async (p) => files[p] ?? null);
    const byName = [...names].sort((a, b) => a.name.localeCompare(b.name));
    assert.deepStrictEqual(byName, [
      { name: 'dotfiles', dir: '/w/o/.Dotfiles' },
      { name: 'omega', dir: '/w/o/Omega' },
    ], 'the roster\'s names alone');
  });
});

describe('optin.js: reposNamed, the folder names the words he gives a repo by fit', () => {
  // The entries of repoNames for these folders, and the names of those the words fit.
  const entries = (...names) => names.map((name) => ({ name, dir: `/w/${name}` }));
  const NAMES = entries('acme-web', 'field-notes', 'omega', 'omega-docs');
  const fitting = (given, names = NAMES, options = undefined) => mods('optin').reposNamed(given, names, options).map(({ name }) => name).sort();

  test('a whole name fits in any letter case, its dots, dashes and spaces aside, and wins over a longer one it opens; else a name cut short at the end of a word', () => {
    const table = [
      ['field-notes', ['field-notes']], ['Field Notes', ['field-notes']], ['field.notes', ['field-notes']], ['omega', ['omega']], ['omega docs', ['omega-docs']],
      ['acme', ['acme-web']], ['Field', ['field-notes']],
    ];
    for (const [given, wanted] of table) assert.deepStrictEqual(fitting(given), wanted, given);
  });

  test('two names cut short the same way both fit; a word from the middle or the end of a name, and one cut inside a word, fit none', () => {
    assert.deepStrictEqual(fitting('acme', [...NAMES, ...entries('acme-app')]), ['acme-app', 'acme-web']);
    for (const given of ['web', 'notes', 'acm', 'jira']) assert.deepStrictEqual(fitting(given), [], given);
  });

  test('for a question that names a repo only to tell it from another word, a whole name alone fits', () => {
    assert.deepStrictEqual([fitting('acme', NAMES, { isWhole: true }), fitting('field notes', NAMES, { isWhole: true })], [[], ['field-notes']]);
  });
});

// A git config whose origin is `url`, the way `git remote add` writes it.
const configWith = (url) => `[core]\n\trepositoryformatversion = 0\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`;

// The files a read answers, each path normalized as the disk resolves `..`; any other path is null.
const readOf = (files) => async (p) => files[path.posix.normalize(p)] ?? null;

describe('optin.js: rosterPath, the rostered folder of a slug', () => {
  // One enabled and one declined folder, each with its origin in its git config.
  const ROSTER = { repos: { '/w/mine': 'enabled', '/w/theirs': 'declined' } };
  const read = readOf({
    '/w/mine/.git/config': configWith('git@github.com:Owner/Mine.git'),
    '/w/theirs/.git/config': configWith('https://github.com/owner/theirs.git'),
  });

  test('an enabled entry whose origin is the slug answers its folder, in any letter case', async () => {
    const { rosterPath } = mods('optin');
    assert.strictEqual(await rosterPath('Owner/Mine', ROSTER, read), '/w/mine', 'as the origin spells it');
    assert.strictEqual(await rosterPath('owner/MINE', ROSTER, read), '/w/mine', 'another letter case');
  });

  test('a declined entry, a slug no entry carries and no roster at all answer null', async () => {
    const { rosterPath } = mods('optin');
    assert.strictEqual(await rosterPath('owner/theirs', ROSTER, read), null, 'a declined repo has not opted in');
    assert.strictEqual(await rosterPath('owner/absent', ROSTER, read), null, 'not on the roster');
    assert.strictEqual(await rosterPath('Owner/Mine', null, read), null, 'no roster');
  });

  test('with several folders answering the slug, the first enabled one in the roster wins, a declined one before it passed over', async () => {
    const { rosterPath } = mods('optin');
    const roster = { repos: { '/w/declined': 'declined', '/w/one': 'enabled', '/w/two': 'enabled' } };
    const same = readOf(Object.fromEntries(['/w/declined', '/w/one', '/w/two'].map((dir) => [`${dir}/.git/config`, configWith('https://github.com/acme/public.git')])));
    assert.strictEqual(await rosterPath('Acme/Public', roster, same), '/w/one', 'the first enabled folder');
  });

  test('the search reads files and asks git nothing for a config that names its origin itself', async () => {
    const { rosterPath } = mods('optin');
    const asked = [];
    const logged = async (p) => { asked.push(p); return read(p); };
    const git = [];
    const slugOf = async (dir) => { git.push(dir); return ''; };
    assert.strictEqual(await rosterPath('owner/MINE', ROSTER, logged, slugOf), '/w/mine', 'found');
    assert.deepStrictEqual(asked, ['/w/mine/.git/config'], 'one read for the one enabled folder');
    assert.deepStrictEqual(git, [], 'and no git');
  });
});

describe('optin.js: configSlug, a folder\'s origin from its git config', () => {
  test('the origin url as git reads it: either section spelling, quotes, an inline comment, the first url of two', async () => {
    const { configSlug } = mods('optin');
    const cases = [
      ['[remote "origin"]\n\turl = https://github.com/acme/one.git\n', 'acme/one'],
      ['[remote.origin]\n\tURL=git@github.com:acme/two.git\n', 'acme/two'],
      ['[remote "origin"]\n\turl = "https://github.com/acme/three.git" ; a note\n', 'acme/three'],
      ['[remote "origin"]\n\turl = https://github.com/acme/first.git\n\turl = https://github.com/acme/second.git\n', 'acme/first'],
      ['[remote "upstream"]\n\turl = https://github.com/acme/up.git\n[remote "origin"] url = https://github.com/acme/inline.git\n', 'acme/inline'],
      ['[remote "Origin"]\n\turl = https://github.com/acme/cased.git\n', ''],
      ['[remote "upstream"]\n\turl = https://github.com/acme/up.git\n', ''],
    ];
    for (const [config, slug] of cases) {
      assert.strictEqual(await configSlug('/w/r', readOf({ '/w/r/.git/config': config })), slug, JSON.stringify(config));
    }
  });

  test('a .git file is followed: a worktree to its common folder\'s config, a separate git folder to its own, a path relative or absolute', async () => {
    const { configSlug } = mods('optin');
    const main = { '/w/main/.git/config': configWith('https://github.com/acme/main.git') };
    const worktree = readOf({ ...main, '/w/wt/.git': 'gitdir: /w/main/.git/worktrees/wt\n', '/w/main/.git/worktrees/wt/commondir': '../..\n' });
    assert.strictEqual(await configSlug('/w/wt', worktree), 'acme/main', 'a worktree, absolute');
    const relative = readOf({ ...main, '/w/wt/.git': 'gitdir: ../main/.git/worktrees/wt\n', '/w/main/.git/worktrees/wt/commondir': '../..\n' });
    assert.strictEqual(await configSlug('/w/wt', relative), 'acme/main', 'a worktree, relative');
    const separate = readOf({ '/w/sub/.git': 'gitdir: /w/store/sub.git\n', '/w/store/sub.git/config': configWith('https://github.com/acme/sub.git') });
    assert.strictEqual(await configSlug('/w/sub', separate), 'acme/sub', 'a separate git folder');
  });

  test('a value continued with a trailing backslash reads on across the line break, as git reads it', async () => {
    const { configSlug } = mods('optin');
    const config = '[remote "origin"]\n\turl = https://github.com/acme/\\\nlong.git\n';
    assert.strictEqual(await configSlug('/w/r', readOf({ '/w/r/.git/config': config })), 'acme/long');
    const fetchFirst = '[remote "origin"]\n\tfetch = +refs/heads/*:\\\nrefs/remotes/origin/*\n\turl = https://github.com/acme/after.git\n';
    assert.strictEqual(await configSlug('/w/r', readOf({ '/w/r/.git/config': fetchFirst })), 'acme/after', 'a continued entry before the url');
  });

  test('a config holding an [include], an [includeIf] or a [url] rewrite asks git for that folder, sync and async alike', async () => {
    const { configSlug, configSlugSync } = mods('optin');
    const origin = '[remote "origin"]\n\turl = https://github.com/acme/written.git\n';
    for (const extra of ['[include]\n\tpath = more.config\n', '[includeIf "gitdir:/w/"]\n\tpath = more.config\n', '[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n']) {
      const files = { '/w/r/.git/config': `${extra}${origin}` };
      const asked = [];
      assert.strictEqual(await configSlug('/w/r', readOf(files), async (dir) => { asked.push(dir); return 'acme/git'; }), 'acme/git', JSON.stringify(extra));
      assert.strictEqual(configSlugSync('/w/r', (p) => files[p] ?? null, (dir) => { asked.push(dir); return 'acme/git'; }), 'acme/git', `sync: ${JSON.stringify(extra)}`);
      assert.deepStrictEqual(asked, ['/w/r', '/w/r'], 'git asked once each, for the folder');
    }
  });

  test('no repository, a .git file git cannot read and a config with no origin each answer no origin', async () => {
    const { configSlug } = mods('optin');
    assert.strictEqual(await configSlug('/w/none', readOf({})), '', 'nothing there');
    assert.strictEqual(await configSlug('/w/bad', readOf({ '/w/bad/.git': 'not a gitfile\n' })), '', 'an invalid gitfile');
    assert.strictEqual(await configSlug('/w/bare', readOf({ '/w/bare/.git/config': '[core]\n\tbare = false\n' })), '', 'no remote');
  });

  test('real repositories: the answer is the one git remote get-url gives, for a plain repo, a worktree, a separate git folder, a url rewrite, an include and a continued value', async () => {
    const { configSlug, configSlugSync } = mods('optin');
    const tmp = fs.realpathSync(mkTmp('optin-config-'));
    const { repo, git, env } = mkRepo('optin-config-', {});
    git('remote', 'set-url', 'origin', 'git@github.com:acme/real.git');
    const wt = path.join(tmp, 'wt');
    git('worktree', 'add', '-q', wt);
    const sub = path.join(tmp, 'sub');
    fs.mkdirSync(sub);
    mkOriginRepo(sub, 'https://github.com/acme/separate.git');
    const store = path.join(tmp, 'store.git');
    spawnSync('git', ['init', '-q', '--separate-git-dir', store], { cwd: sub });
    const readFile = async (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
    const readSync = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
    // A rewrite, an include holding the remote, and a continued url, each in a repo of its own.
    const rewritten = mkRepo('optin-insteadof-', {});
    rewritten.git('remote', 'set-url', 'origin', 'https://example.invalid/acme/old.git');
    rewritten.git('config', 'url.https://github.com/acme/new.insteadOf', 'https://example.invalid/acme/old');
    const included = mkRepo('optin-include-', {});
    included.git('remote', 'remove', 'origin');
    fs.writeFileSync(path.join(included.repo, '.git', 'more.config'), '[remote "origin"]\n\turl = https://github.com/acme/included.git\n');
    included.git('config', 'include.path', 'more.config');
    const continued = mkRepo('optin-continued-', {});
    continued.git('remote', 'remove', 'origin');
    fs.appendFileSync(path.join(continued.repo, '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/acme/\\\ncontinued.git\n');
    // git under the scratch home, so no global config of this machine rewrites its answer.
    const gitSlug = (dir) => slugFromRemote(spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: dir, env, encoding: 'utf8' }).stdout) ?? '';
    const cases = [[repo, 'acme/real'], [wt, 'acme/real'], [sub, 'acme/separate'], [rewritten.repo, 'acme/new'], [included.repo, 'acme/included'], [continued.repo, 'acme/continued']];
    for (const [dir, slug] of cases) {
      assert.strictEqual(gitSlug(dir), slug, `git's own answer in ${dir}`);
      assert.strictEqual(await configSlug(dir, readFile, async (d) => gitSlug(d)), slug, `configSlug in ${dir}`);
      assert.strictEqual(configSlugSync(dir, readSync, gitSlug), slug, `configSlugSync in ${dir}`);
    }
  });
});

describe('optin.js: originless, a work tree no gh call names a repo from', () => {
  test('no remote is originless; an origin, or an upstream alone, names the repo gh acts on, so is not; a folder in no repo is not', async () => {
    const base = mkTmp('optin-originless-');
    const repoWith = (name, remotes) => {
      const dir = path.join(base, name);
      fs.mkdirSync(dir);
      spawnSync('git', ['init', '-q'], { cwd: dir });
      for (const [remote, url] of remotes) spawnSync('git', ['remote', 'add', remote, url], { cwd: dir });
      return dir;
    };
    const dirs = {
      none: repoWith('none', []),
      origin: repoWith('origin', [['origin', 'https://github.com/acme/widgets.git']]),
      upstream: repoWith('upstream', [['upstream', 'https://github.com/acme/widgets.git']]),
      plain: path.join(base, 'plain'),
    };
    fs.mkdirSync(dirs.plain);
    const env = { ...process.env, ...scratchWorkflowHome('optin-originless-home-').env };
    const io = ioIn(env);
    const facts = { run: io.run, read: io.read, env, pluginRoot: io.pluginRoot };
    const { originless } = mods('optin');
    const answers = {};
    for (const [name, dir] of Object.entries(dirs)) answers[name] = await originless(dir, facts);
    assert.deepStrictEqual(answers, {
      none: true, origin: false, upstream: false, plain: false,
    }, 'by folder');
  });
});

describe('optin.js: filePlaceOf, a written path\'s place, from a drive root', () => {
  test('a file at a drive root, or under a folder not made yet there, is placed from D:/ with its slash, never the drive-relative D:', async () => {
    // A Windows repo at D:/ itself: git answers there alone, and only D:/ is a folder that is there.
    const cwds = [];
    const io = {
      stat: async (p) => (p === 'D:/' ? { isDirectory: true } : null),
      run: async (argv, { cwd }) => {
        cwds.push(cwd);
        return cwd === 'D:/' ? { exitCode: 0, stdout: 'D:/\n\n', stderr: '' } : { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' };
      },
    };
    const { filePlaceOf, nearestFolder } = mods('optin');
    assert.deepStrictEqual(await filePlaceOf('D:/app.js', io), { at: 'D:/', root: 'D:/', rel: 'app.js' }, 'a file at the root');
    assert.deepStrictEqual(await filePlaceOf('D:/new/app.js', io), { at: 'D:/', root: 'D:/', rel: 'new/app.js' }, 'a file under a folder not made yet');
    assert.deepStrictEqual(cwds, ['D:/', 'D:/'], 'git asked at the drive root both times');
    assert.strictEqual(await nearestFolder('E:/new', async () => false), 'E:/', 'a drive that is not there stops the climb at its root');
  });
});

describe('optin.js: a written path\'s place in steps, its read (filePlaceReads), the folder it runs in (filePlaceAt) and its answer (filePlaceFrom)', () => {
  test('the read is one git read and the folders whose kinds it needs, the path\'s folder first, then each above it to the root', () => {
    const { filePlaceReads } = mods('optin');
    assert.deepStrictEqual(filePlaceReads({ file: '/w/app/src/new/a.js' }), {
      argv: ['git', 'rev-parse', '--show-toplevel', '--show-prefix'], stats: ['/w/app/src/new', '/w/app/src', '/w/app', '/w', '/'],
    });
    assert.deepStrictEqual(filePlaceReads({ file: 'D:/new/a.js' }).stats, ['D:/new', 'D:/'], 'a drive root keeps its slash');
  });

  test('the read runs in the nearest of those folders that is there, by the kinds the caller\'s stats gave; the last when none is', () => {
    const { filePlaceAt } = mods('optin');
    const file = '/w/app/src/new/a.js';
    assert.strictEqual(filePlaceAt({ file, kinds: { '/w/app/src/new': null, '/w/app/src': 'dir', '/w/app': 'dir' } }), '/w/app/src', 'a folder not made yet');
    assert.strictEqual(filePlaceAt({ file, kinds: { '/w/app/src/new': 'dir' } }), '/w/app/src/new', 'the file\'s own folder');
    assert.strictEqual(filePlaceAt({ file, kinds: {} }), '/', 'none there: the root');
  });

  test('the answer reads the run in the folder it ran in: the root and the path from it, a folder not made yet kept; null in no repo, or for a read that failed', () => {
    const { filePlaceFrom } = mods('optin');
    const run = { exitCode: 0, stdout: '/w/app\nsrc/\n', stderr: '' };
    assert.deepStrictEqual(filePlaceFrom({ file: '/w/app/src/new/a.js', at: '/w/app/src', run }), { at: '/w/app/src', root: '/w/app', rel: 'src/new/a.js' });
    assert.deepStrictEqual(filePlaceFrom({ file: 'D:/a.js', at: 'D:/', run: { exitCode: 0, stdout: 'D:/\n\n' } }), { at: 'D:/', root: 'D:/', rel: 'a.js' });
    const none = { at: '/x', root: null, rel: null };
    assert.deepStrictEqual(filePlaceFrom({ file: '/x/a.js', at: '/x', run: { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' } }), none, 'no repo');
    assert.deepStrictEqual(filePlaceFrom({ file: '/x/a.js', at: '/x', run: { isStarted: false, stderr: 'spawn git ENOENT' } }), none, 'a read that did not start');
    assert.deepStrictEqual(filePlaceFrom({ file: '/x/a.js', at: '/x', run: { exitCode: 0, stdout: '/x\n', isStdoutTruncated: true } }), none, 'a read cut short');
  });
});
