// Tests for workflow/publish/site-repos.js: the roster the published site sweeps.
// The fixtures are a scratch ~/.workkit and real git repos with real `origin`
// remotes: what a slug is, is a question only git answers.

const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, gitPath, shellPath, skipWithoutModes,
} = require('../lib/platform');
const { OPT_IN_SHAPES } = require('../lib/git-repo');

const { composeSlugs, writeSlugs, machineKey } = require(path.join(__dirname, '..', '..', 'workflow', 'publish', 'site-repos.js'));

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * A ~/.workkit fixture. `repos` is a list of folder names, each made a real
 * opted-in repo with an origin; `roster` overrides the roster file entirely (a
 * string is written raw, `null` writes none at all).
 */
const mkWorkflowHome = (root, repos = [], { homeSlug = 'owner/workkit', roster } = {}) => {
  const dir = path.join(root, 'workflow-home');
  fs.mkdirSync(dir, { recursive: true });

  const registered = {};
  for (const name of repos) {
    const repo = path.join(root, 'repos', name);
    fs.mkdirSync(path.join(repo, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'remote', 'add', 'origin', `https://github.com/owner/${name}.git`);
    registered[gitPath(repo)] = { registered: '2026-07-30' };
  }

  if (roster === null) {
    fs.rmSync(path.join(dir, '.repos.json'), { force: true });
  } else {
    const body = roster === undefined
      ? `${JSON.stringify({ repos: registered }, null, 2)}\n`
      : (typeof roster === 'string' ? roster : `${JSON.stringify(roster, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, '.repos.json'), body);
  }

  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    `${JSON.stringify({ site: { repo: homeSlug, publish: false, url: null } }, null, 2)}\n`,
  );
  return dir;
};

// Two machines sharing one home repo, each its own hostname and its own roster.
const MAC = 'Ians-MacBook-Pro.local';
const WIN = 'DESKTOP-IFL07VG';

/** Takes a repo off a fixture's roster, as a decline or a lost folder does. */
const dropFromRoster = (workflowHome, name) => {
  const file = path.join(workflowHome, '.repos.json');
  const roster = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of Object.keys(roster.repos)) {
    if (path.basename(key) === name) delete roster.repos[key];
  }
  fs.writeFileSync(file, `${JSON.stringify(roster, null, 2)}\n`);
};

describe('workflow/site-repos: what the list says', () => {
  test('every registered repo is a slug, and the home repo rides along', () => {
    const tmp = mkTmp('workkit-site-repos-');
    const workflowHome = mkWorkflowHome(tmp, ['omega', 'dotfiles']);
    const list = composeSlugs({ workflowHome, home: tmp });
    assert.deepStrictEqual(list.repos.sort(), ['owner/dotfiles', 'owner/omega', 'owner/workkit'], 'the roster plus the home repo');
    assert.strictEqual(list.home, 'owner/workkit', 'named again, because the summaries are Discussions on that one');
    cleanup(tmp);
  });
});

describe('workflow/site-repos: an empty machine and a roster that will not read', () => {
  test('a machine that registers nothing writes the empty list, it is true', () => {
    // The truth case: no roster file at all is not a failure, it is a machine
    // that has enabled nothing, and the list it composes says exactly that.
    const tmp = mkTmp('workkit-site-repos-');
    const workflowHome = mkWorkflowHome(tmp, [], { homeSlug: null, roster: null });
    const outfile = path.join(tmp, 'data', 'repos.json');
    assert.strictEqual(writeSlugs(outfile, { workflowHome, home: tmp, hostname: MAC }), true, 'the file was written');
    const written = JSON.parse(fs.readFileSync(outfile, 'utf8'));
    assert.deepStrictEqual(written.repos, [], 'and it says there are no repos');
    assert.strictEqual(written.home, null, 'and no home repo');
    assert.deepStrictEqual(written.machines, { 'ians-macbook-pro': [] }, 'this machine, with nothing in its entry');
    cleanup(tmp);
  });

  test('the list already published survives a roster that will not read', () => {
    const tmp = mkTmp('workkit-site-repos-');
    const outfile = path.join(tmp, 'data', 'repos.json');
    const workflowHome = mkWorkflowHome(tmp, ['omega']);
    assert.strictEqual(writeSlugs(outfile, { workflowHome, home: tmp }), true, 'a good roster writes the list');
    const before = fs.readFileSync(outfile, 'utf8');

    fs.writeFileSync(path.join(workflowHome, '.repos.json'), '{ not json');
    assert.throws(() => writeSlugs(outfile, { workflowHome, home: tmp }), /could not be read/, 'raised for the roster');
    assert.strictEqual(fs.readFileSync(outfile, 'utf8'), before, 'and the file on disk is exactly what it was');
    cleanup(tmp);
  });

  test('the CLI is one line saying why and that nothing was written, exit 1, when the roster will not read', () => {
    const tmp = mkTmp('workkit-site-repos-');
    const outfile = path.join(tmp, 'data', 'repos.json');
    const workflowHome = mkWorkflowHome(tmp, ['omega'], { roster: '{ not json' });
    const script = path.join(__dirname, '..', '..', 'workflow', 'publish', 'site-repos.js');
    const res = spawnSync(process.execPath, [script, outfile, workflowHome], { encoding: 'utf8' });
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.stdout}${res.stderr}`);
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.match(res.stderr, /^site-repos: [^\n]*could not be read[^\n]*; nothing was written\n$/, `the one line, got: ${res.stderr}`);
    assert.strictEqual(fs.existsSync(outfile), false, 'and nothing was written where the list goes');
    cleanup(tmp);
  });

  test('case 19: a published list that is there and cannot be read: exit 1, one line naming it, and it is left as it was, the other machine\'s entry in it', {
    skip: skipWithoutModes('a write-only file is still readable'),
  }, () => {
    const tmp = mkTmp('workkit-site-repos-');
    const outfile = path.join(tmp, 'data', 'repos.json');
    const workflowHome = mkWorkflowHome(tmp, ['omega']);
    const published = `${JSON.stringify({ home: 'owner/workkit', machines: { [machineKey(WIN)]: ['owner/dotfiles'] }, repos: ['owner/dotfiles', 'owner/workkit'] }, null, 2)}\n`;
    fs.mkdirSync(path.dirname(outfile));
    fs.writeFileSync(outfile, published);
    // Write-only, so the read alone fails: a write over it would land.
    fs.chmodSync(outfile, 0o200);
    const script = path.join(__dirname, '..', '..', 'workflow', 'publish', 'site-repos.js');
    const res = spawnSync(process.execPath, [script, outfile, workflowHome], { encoding: 'utf8' });
    fs.chmodSync(outfile, 0o600);
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.stdout}${res.stderr}`);
    assert.match(res.stderr, /^site-repos: [^\n]*; nothing was written\n$/, `the one line, got: ${res.stderr}`);
    assert.ok(res.stderr.includes(outfile), `it names ${outfile}, got: ${res.stderr}`);
    assert.strictEqual(fs.readFileSync(outfile, 'utf8'), published, 'the file as it was');
    cleanup(tmp);
  });

  // With no folder argument the CLI reads WORKKIT_USER_DIR before the roster or the list.
  // PATH is node's folder alone: Git's usr/bin, where cygpath lives, is left off.
  test('a WORKKIT_USER_DIR in the shell\'s spelling with no cygpath on PATH: the one line naming WORKKIT_USER_DIR and the fix, exit 1, no stack', {
    skip: !IS_WINDOWS && 'off Windows a machine folder is never handed to cygpath',
  }, () => {
    const tmp = mkTmp('workkit-site-repos-');
    const outfile = path.join(tmp, 'data', 'repos.json');
    const folder = shellPath(mkWorkflowHome(tmp));
    const script = path.join(__dirname, '..', '..', 'workflow', 'publish', 'site-repos.js');
    const res = spawnSync(process.execPath, [script, outfile], {
      encoding: 'utf8', env: { ...process.env, PATH: NODE_DIR, WORKKIT_USER_DIR: folder },
    });
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.stdout}${res.stderr}`);
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.strictEqual(res.stderr, `workkit: cannot read WORKKIT_USER_DIR (${folder}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set WORKKIT_USER_DIR to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(res.stderr, /^ {4}at /m, `no stack line, got: ${res.stderr}`);
    assert.strictEqual(fs.existsSync(outfile), false, 'and nothing was written where the list goes');
    cleanup(tmp);
  });
});

describe('workflow/site-repos: every machine owns its own entry', () => {
  test('a machine key is the hostname\'s first label, lowercased', () => {
    assert.strictEqual(machineKey('Ians-MacBook-Pro.local'), 'ians-macbook-pro', 'the Mac');
    assert.strictEqual(machineKey('DESKTOP-IFL07VG'), 'desktop-ifl07vg', 'the Windows machine');
    assert.strictEqual(machineKey('my-mac.lan'), 'my-mac', 'a router-given domain dropped too');
  });

  test('a machine another network gives another name keeps its one entry', () => {
    const tmp = mkTmp('workkit-site-repos-');
    const workflowHome = mkWorkflowHome(tmp, ['omega', 'dotfiles']);

    const atHome = composeSlugs({ workflowHome, home: tmp, hostname: MAC, previous: null });
    dropFromRoster(workflowHome, 'dotfiles');
    const away = composeSlugs({ workflowHome, home: tmp, hostname: 'my-mac.lan', previous: atHome });

    assert.deepStrictEqual(away.machines, { 'ians-macbook-pro': ['owner/omega'] }, 'the entry of its first publish, with today\'s roster');
    cleanup(tmp);
  });

  test('two machines with different rosters publish the sorted union, both entries kept', () => {
    const tmpMac = mkTmp('workkit-site-repos-');
    const tmpWin = mkTmp('workkit-site-repos-');
    const macHome = mkWorkflowHome(tmpMac, ['omega', 'dotfiles', 'shared']);
    const winHome = mkWorkflowHome(tmpWin, ['shared', 'Zeta', 'alpha']);

    const fromMac = composeSlugs({ workflowHome: macHome, home: tmpMac, hostname: MAC, previous: null });
    const both = composeSlugs({ workflowHome: winHome, home: tmpWin, hostname: WIN, previous: fromMac });

    assert.deepStrictEqual(both.repos, ['owner/alpha', 'owner/dotfiles', 'owner/omega', 'owner/shared', 'owner/Zeta', 'owner/workkit'], 'the union sorted without regard to case, the home repo appended');
    assert.strictEqual(both.home, 'owner/workkit', 'the home repo named');
    assert.deepStrictEqual(Object.keys(both.machines).toSorted(), ['desktop-ifl07vg', 'ians-macbook-pro'], 'one entry per machine');
    assert.deepStrictEqual(both.machines['ians-macbook-pro'], ['owner/dotfiles', 'owner/omega', 'owner/shared'], 'the Mac entry, in the order the roster reader lists it (by path)');
    assert.deepStrictEqual(both.machines['desktop-ifl07vg'], ['owner/alpha', 'owner/shared', 'owner/Zeta'], 'the Windows entry, in the order the roster reader lists it (by path)');
    cleanup(tmpMac);
    cleanup(tmpWin);
  });

  test('a repo one machine drops leaves the list unless the other machine still lists it', () => {
    const tmpMac = mkTmp('workkit-site-repos-');
    const tmpWin = mkTmp('workkit-site-repos-');
    const macHome = mkWorkflowHome(tmpMac, ['omega', 'dotfiles', 'shared']);
    const winHome = mkWorkflowHome(tmpWin, ['shared', 'Zeta']);

    const fromMac = composeSlugs({ workflowHome: macHome, home: tmpMac, hostname: MAC, previous: null });
    const both = composeSlugs({ workflowHome: winHome, home: tmpWin, hostname: WIN, previous: fromMac });

    dropFromRoster(macHome, 'dotfiles');
    dropFromRoster(macHome, 'shared');
    const again = composeSlugs({ workflowHome: macHome, home: tmpMac, hostname: MAC, previous: both });

    assert.deepStrictEqual(again.machines['ians-macbook-pro'], ['owner/omega'], 'the Mac entry lost both repos');
    assert.deepStrictEqual(again.machines['desktop-ifl07vg'], ['owner/shared', 'owner/Zeta'], 'the Windows entry is untouched');
    assert.deepStrictEqual(again.repos, ['owner/omega', 'owner/shared', 'owner/Zeta', 'owner/workkit'], 'dotfiles is gone, shared stays because Windows lists it');
    cleanup(tmpMac);
    cleanup(tmpWin);
  });

  test('a file from before machines holds only this machine after its publish', () => {
    const tmp = mkTmp('workkit-site-repos-');
    const workflowHome = mkWorkflowHome(tmp, ['omega', 'dotfiles']);
    const legacy = { repos: ['owner/old-one', 'owner/omega', 'owner/workkit'], home: 'owner/workkit' };

    const list = composeSlugs({ workflowHome, home: tmp, hostname: WIN, previous: legacy });

    assert.deepStrictEqual(Object.keys(list.machines), ['desktop-ifl07vg'], 'only this machine has an entry');
    assert.deepStrictEqual(list.machines['desktop-ifl07vg'], ['owner/dotfiles', 'owner/omega'], 'its roster');
    assert.deepStrictEqual(list.repos, ['owner/dotfiles', 'owner/omega', 'owner/workkit'], 'its list plus the home repo, the old list dropped');
    cleanup(tmp);
  });

  test('an unchanged roster writes nothing, the file on disk left alone', () => {
    const tmpMac = mkTmp('workkit-site-repos-');
    const tmpWin = mkTmp('workkit-site-repos-');
    const outfile = path.join(tmpMac, 'data', 'repos.json');
    const macHome = mkWorkflowHome(tmpMac, ['omega', 'dotfiles']);
    const winHome = mkWorkflowHome(tmpWin, ['shared']);

    // The other machine's publish is already on disk: the writer must read it.
    const fromWin = composeSlugs({ workflowHome: winHome, home: tmpWin, hostname: WIN, previous: null });
    fs.mkdirSync(path.dirname(outfile), { recursive: true });
    fs.writeFileSync(outfile, `${JSON.stringify(fromWin, null, 2)}\n`);

    assert.strictEqual(writeSlugs(outfile, { workflowHome: macHome, home: tmpMac, hostname: MAC }), true, 'the Mac entry is new, so the file is written');
    const first = JSON.parse(fs.readFileSync(outfile, 'utf8'));
    assert.deepStrictEqual(Object.keys(first.machines).toSorted(), ['desktop-ifl07vg', 'ians-macbook-pro'], 'the entry read from disk survives');
    assert.deepStrictEqual(first.repos, ['owner/dotfiles', 'owner/omega', 'owner/shared', 'owner/workkit'], 'the union');

    const before = fs.readFileSync(outfile, 'utf8');
    const mtime = fs.statSync(outfile).mtimeMs;
    assert.strictEqual(writeSlugs(outfile, { workflowHome: macHome, home: tmpMac, hostname: MAC }), false, 'the same roster again writes nothing');
    assert.strictEqual(fs.readFileSync(outfile, 'utf8'), before, 'the bytes are what they were');
    assert.strictEqual(fs.statSync(outfile).mtimeMs, mtime, 'and the file was never rewritten');
    cleanup(tmpMac);
    cleanup(tmpWin);
  });

  test('a home repo no machine lists is appended to the list once', () => {
    const tmpMac = mkTmp('workkit-site-repos-');
    const tmpWin = mkTmp('workkit-site-repos-');
    const macHome = mkWorkflowHome(tmpMac, ['omega', 'alpha'], { homeSlug: 'owner/hub' });
    const winHome = mkWorkflowHome(tmpWin, ['shared', 'zeta'], { homeSlug: 'owner/hub' });

    const fromMac = composeSlugs({ workflowHome: macHome, home: tmpMac, hostname: MAC, previous: null });
    const both = composeSlugs({ workflowHome: winHome, home: tmpWin, hostname: WIN, previous: fromMac });

    assert.deepStrictEqual(both.repos, ['owner/alpha', 'owner/omega', 'owner/shared', 'owner/zeta', 'owner/hub'], 'the home repo once, after the sorted union');
    assert.strictEqual(both.machines['ians-macbook-pro'].includes('owner/hub'), false, 'and in no machine entry');
    assert.strictEqual(both.machines['desktop-ifl07vg'].includes('owner/hub'), false, 'on either machine');
    cleanup(tmpMac);
    cleanup(tmpWin);
  });

  test('one slug spelled two ways is listed once, the home repo included', () => {
    const tmpMac = mkTmp('workkit-site-repos-');
    const tmpWin = mkTmp('workkit-site-repos-');
    const macHome = mkWorkflowHome(tmpMac, ['x', 'omega'], { homeSlug: 'owner/Home' });
    const winHome = mkWorkflowHome(tmpWin, ['x', 'home'], { homeSlug: 'owner/Home' });
    git(path.join(tmpWin, 'repos', 'x'), 'remote', 'set-url', 'origin', 'https://github.com/Owner/x.git');

    // Windows publishes first, so its spelling is the first in the file's key order.
    const fromWin = composeSlugs({ workflowHome: winHome, home: tmpWin, hostname: WIN, previous: null });
    const both = composeSlugs({ workflowHome: macHome, home: tmpMac, hostname: MAC, previous: fromWin });

    const spelled = (slug) => both.repos.filter((s) => s.toLowerCase() === slug);
    assert.deepStrictEqual(spelled('owner/x'), ['Owner/x'], 'one x, the first spelling');
    assert.strictEqual(spelled('owner/home').length, 1, `one home spelling, got ${both.repos.join(',')}`);
    assert.strictEqual(both.repos.length, 3, `x, home and omega, got ${both.repos.join(',')}`);
    cleanup(tmpMac);
    cleanup(tmpWin);
  });
});
