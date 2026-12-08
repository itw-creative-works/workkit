// Tests for workflow/home/seed.js: the tower sync, asked as the library function
// it is against fixture directories and a clone of a local bare "GitHub", and
// the version stamp that keeps it from downgrading a clone a newer kit wrote.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { shellPath, samePath, skipWithoutModes } = require('../../lib/platform');
const { STAMP, kitVersion } = require('../../lib/version-stamp');
const {
  cleanup, git, write, mkSyncWorld, commitCheckout, sync, seed, mtimes,
} = require('./helpers');

// A missing file reads as null, so Node's `assert` names what was expected.
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

describe('workflow/home: the tower sync', () => {
  test('a clone that carries nothing gets the project, and none of the accretions', () => {
    const world = mkSyncWorld();
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `something changed: ${out}${err}`);
    assert.ok(fs.existsSync(path.join(world.clone, 'targets', 'web', 'src', 'index.html')), 'the app travelled');
    assert.ok(fs.existsSync(path.join(world.clone, 'config', 'omega.json5')), 'and its config');
    assert.ok(fs.existsSync(path.join(world.clone, 'assets', 'logo', 'brandmark.svg')), 'and the authored mark');
    assert.ok(fs.existsSync(path.join(world.clone, '.env.example')), 'and the example env, which is not a secret');

    for (const gone of [
      'node_modules/.bin/omega', 'targets/web/node_modules/x.js', 'package-lock.json',
      '.omega/runs/one.json', 'targets/web/dist/index.html', '.env', '.env.production',
      '.cache/one.json', '.temp/scratch.txt', '.DS_Store',
    ]) {
      assert.ok(!fs.existsSync(path.join(world.clone, gone)), `${gone} is never copied`);
    }
    cleanup(world.root);
  });

  test('a freshly seeded clone is already current: the seed and the sync agree', () => {
    const world = mkSyncWorld();
    seed(world);
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 2, `nothing to do: ${out}${err}`);
    assert.match(out + err, /already current/, `and it says so, got: ${out}${err}`);
    cleanup(world.root);
  });

  test('a changed file is copied and an identical one is left exactly as it was', () => {
    const world = mkSyncWorld();
    sync(world);
    const before = mtimes(world.clone);
    // Every file backdated, so anything the second run rewrites is obvious.
    for (const rel of Object.keys(before)) {
      fs.utimesSync(path.join(world.clone, rel), new Date(1e12), new Date(1e12));
    }
    const backdated = mtimes(world.clone);

    write(path.join(world.app, 'targets', 'web', 'src', 'index.html'), '<html>a newer board</html>\n');
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `the change is a change: ${out}${err}`);
    assert.strictEqual(fs.readFileSync(path.join(world.clone, 'targets', 'web', 'src', 'index.html'), 'utf8'), '<html>a newer board</html>\n', 'the edited file landed');

    const after = mtimes(world.clone);
    const rewritten = Object.keys(after).filter((rel) => after[rel] !== backdated[rel]);
    assert.deepStrictEqual(rewritten.map(shellPath), ['targets/web/src/index.html'], `and nothing else was written at all: ${rewritten.join(', ')}`);
    cleanup(world.root);
  });

  test('a file the app retired goes; the clone’s own files at the root stay', () => {
    const world = mkSyncWorld();
    sync(world);
    // A page an older app shipped, inside a folder the app owns.
    write(path.join(world.clone, 'targets', 'web', 'src', 'pages', 'retired.js'), 'export default 0;\n');
    // Everything else in the clone belongs to another step entirely.
    write(path.join(world.clone, 'brief', 'jobs', 'morning.sh'), 'the morning runner\n');
    write(path.join(world.clone, '.github', 'workflows', 'workkit-brief.yml'), 'name: workkit brief\n');
    write(path.join(world.clone, 'data', 'repos.json'), '{"repos":[]}\n');

    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `the removal is a change: ${out}${err}`);
    assert.ok(!fs.existsSync(path.join(world.clone, 'targets', 'web', 'src', 'pages', 'retired.js')), 'the retired page is gone');
    assert.ok(fs.existsSync(path.join(world.clone, 'brief', 'jobs', 'morning.sh')), 'the runner is not the sync’s');
    assert.ok(fs.existsSync(path.join(world.clone, '.github', 'workflows', 'workkit-brief.yml')), 'nor the workflow');
    assert.ok(fs.existsSync(path.join(world.clone, 'data', 'repos.json')), 'nor the roster');
    cleanup(world.root);
  });

  test('a checkout with no tower/app is a named skip, and the clone is untouched', () => {
    const world = mkSyncWorld();
    sync(world);
    const before = mtimes(world.clone);
    const { rc, out, err } = sync(world, { env: { WORKKIT_TOWER_APP: path.join(world.root, 'nowhere') } });
    assert.strictEqual(rc, 1, `the caller can tell it did not run: ${out}${err}`);
    assert.match(out + err, /tower app/, `it names what is missing, got: ${out}${err}`);
    assert.deepStrictEqual(mtimes(world.clone), before, 'and wrote nothing');
    cleanup(world.root);
  });

  // The sync writes the checkout's app over the clone's, so two machines seeding
  // one clone race; the stamp at the clone's root says which kit wrote what is there.

  test('a clone stamped NEWER than this checkout is not synced at all', () => {
    const world = mkSyncWorld();
    sync(world);
    // What a newer machine's sync would have left: its app, and its stamp.
    write(path.join(world.clone, 'targets', 'web', 'src', 'index.html'), '<html>the newer board</html>\n');
    write(path.join(world.clone, STAMP), '99.0.0\n');
    const before = mtimes(world.clone);

    const { rc, out, err } = sync(world);
    const said = out + err;
    assert.strictEqual(rc, 1, `the caller can tell it did not run: ${said}`);
    assert.ok(said.includes('carries workkit 99.0.0'), `it names what the clone carries: ${said}`);
    assert.ok(said.includes(`this kit is ${kitVersion()}`), `and what this kit is: ${said}`);
    assert.match(said, /not downgrading/, `and what it refused to do: ${said}`);
    assert.match(said, /workkit update/, `with the command that fixes it: ${said}`);
    assert.deepStrictEqual(mtimes(world.clone), before, 'and wrote nothing at all');
    cleanup(world.root);
  });
});

describe('workflow/home: a checkout in a git repo copies its committed tree', () => {
  const porcelain = (checkout) => git(checkout, 'status', '--porcelain').stdout;

  test('an uncommitted edit never reaches the clone, and the checkout is left as it was', () => {
    const world = mkSyncWorld();
    const checkout = commitCheckout(world);
    write(path.join(world.app, 'README.md'), '# an uncommitted edit\n');
    const before = porcelain(checkout);
    assert.strictEqual(before, ' M tower/app/README.md\n', 'the fixture checkout is dirty in one tracked file');

    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `something changed: ${out}${err}`);
    assert.strictEqual(read(path.join(world.clone, 'README.md')), '# the tower\n', 'the clone holds the committed bytes');
    assert.strictEqual(porcelain(checkout), ' M tower/app/README.md\n', 'the checkout status is unchanged by the run');
    cleanup(world.root);
  });

  test('a tracked file deleted on disk still reaches the clone, and no later run retires it', () => {
    const world = mkSyncWorld();
    commitCheckout(world);
    fs.rmSync(path.join(world.app, 'targets', 'web', 'src', 'pages', 'board.js'));
    const page = path.join(world.clone, 'targets', 'web', 'src', 'pages', 'board.js');

    const first = sync(world);
    assert.strictEqual(first.rc, 0, `something changed: ${first.out}${first.err}`);
    assert.strictEqual(read(page), 'export default 1;\n', 'the clone received the committed page');
    const second = sync(world);
    assert.strictEqual(read(page), 'export default 1;\n', `and the second run kept it: ${second.out}${second.err}`);
    cleanup(world.root);
  });

  test('an untracked file on disk is never copied', () => {
    const world = mkSyncWorld();
    commitCheckout(world);
    write(path.join(world.app, 'targets', 'web', 'src', 'pages', 'draft.js'), 'export default 2;\n');
    write(path.join(world.app, 'NOTES.md'), 'a scratch note\n');

    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `something changed: ${out}${err}`);
    assert.ok(fs.existsSync(path.join(world.clone, 'README.md')), 'the committed app travelled');
    assert.ok(!fs.existsSync(path.join(world.clone, 'targets', 'web', 'src', 'pages', 'draft.js')), 'the untracked page never reached the clone');
    assert.ok(!fs.existsSync(path.join(world.clone, 'NOTES.md')), 'nor the untracked note at the app root');
    cleanup(world.root);
  });

  test('the seed from a dirty checkout writes the committed bytes', () => {
    const world = mkSyncWorld();
    commitCheckout(world);
    write(path.join(world.app, 'README.md'), '# an uncommitted edit\n');
    write(path.join(world.app, 'targets', 'web', 'src', 'index.html'), '<html>an uncommitted board</html>\n');

    const { rc, out, err } = seed(world);
    assert.strictEqual(rc, 0, `the seed ran: ${out}${err}`);
    assert.strictEqual(read(path.join(world.clone, 'README.md')), '# the tower\n', 'the seeded readme is the committed one');
    assert.strictEqual(read(path.join(world.clone, 'targets', 'web', 'src', 'index.html')), '<html>the board</html>\n', 'and so is the seeded page');
    cleanup(world.root);
  });

  test('a manifest file: spec lands absolute under the checkout’s real path', () => {
    const world = mkSyncWorld();
    commitCheckout(world);
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `something changed: ${out}${err}`);
    const packages = fs.realpathSync(path.join(world.root, 'omega', 'packages'));
    const rootText = read(path.join(world.clone, 'package.json'));
    const webText = read(path.join(world.clone, 'targets', 'web', 'package.json'));
    assert.ok(rootText !== null && webText !== null, 'both manifests reached the clone');
    const root = JSON.parse(rootText);
    const web = JSON.parse(webText);
    // The spec holds the folder in the machine's own spelling, so the two are compared as paths.
    const managerSpec = root.devDependencies['@omega.js/manager'];
    const webSpec = web.dependencies['@omega.js/web'];
    assert.strictEqual(managerSpec.startsWith('file:') && samePath(managerSpec.slice(5), path.join(packages, 'manager'), process.platform), true, `the root spec resolves from the checkout, not a scratch copy, got: ${managerSpec}`);
    assert.strictEqual(webSpec.startsWith('file:') && samePath(webSpec.slice(5), path.join(packages, 'web'), process.platform), true, `and so does the nested one, got: ${webSpec}`);
    cleanup(world.root);
  });

  test('a second run on an unchanged git-backed checkout is already current', () => {
    const world = mkSyncWorld();
    commitCheckout(world);
    const first = sync(world);
    assert.strictEqual(first.rc, 0, `the first run synced: ${first.out}${first.err}`);
    assert.strictEqual(read(path.join(world.clone, 'README.md')), '# the tower\n', 'the first run carried the app');
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 2, `nothing to do: ${out}${err}`);
    assert.match(out + err, /already current/, `and it says so, got: ${out}${err}`);
    cleanup(world.root);
  });

  test('an app folder no repo tracks, though it sits inside one, is copied as it sits on disk', () => {
    for (const copy of ['sync', 'seed']) {
      const world = mkSyncWorld();
      commitCheckout(world, { app: false });
      write(path.join(world.app, 'README.md'), '# an edit no repo tracks\n');
      const { rc, out, err } = copy === 'sync' ? sync(world) : seed(world);
      assert.strictEqual(rc, 0, `the ${copy} ran: ${out}${err}`);
      assert.strictEqual(read(path.join(world.clone, 'README.md')), '# an edit no repo tracks\n', `the ${copy} carried the folder's readme, edit included`);
      assert.strictEqual(read(path.join(world.clone, 'config', 'omega.json5')), '{ brand: { id: "workkit" } }\n', `and the ${copy} carried the config`);
      cleanup(world.root);
    }
  });

  test('an app the repo tracks but HEAD lacks is a loud stop, for the sync and the seed', () => {
    const world = mkSyncWorld();
    const checkout = commitCheckout(world, { app: false });
    git(checkout, 'add', 'tower/app');
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 1, `the caller can tell it did not run: ${out}${err}`);
    assert.ok((out + err).includes('could not export the committed'), `it names the failure, got: ${out}${err}`);
    assert.strictEqual(read(path.join(world.clone, 'README.md')), null, 'the clone received no readme');
    assert.strictEqual(read(path.join(world.clone, 'config', 'omega.json5')), null, 'nor the config');

    const seedRun = seed(world);
    assert.strictEqual(seedRun.rc, 1, `the seed stops too: ${seedRun.out}${seedRun.err}`);
    assert.strictEqual(read(path.join(world.clone, 'README.md')), null, 'and the clone stays empty of the readme');
    assert.strictEqual(read(path.join(world.clone, 'config', 'omega.json5')), null, 'and of the config');
    cleanup(world.root);
  });
});

describe('workflow/home: a top-level folder the app dropped', () => {
  const OK_LINE = /(\d+) file\(s\) from .*, (\d+) retired/;
  const retiredCount = (said) => {
    const match = OK_LINE.exec(said);
    return match ? Number(match[2]) : null;
  };

  // A clone synced while the app shipped each named folder (two files deep),
  // then an app without them: the stamp the first sync wrote is the only record.
  const dropAfterSync = (names) => {
    const world = mkSyncWorld();
    for (const name of names) {
      write(path.join(world.app, name, 'one.js'), 'export default 1;\n');
      write(path.join(world.app, name, 'deep', 'two.js'), 'export default 2;\n');
    }
    const first = sync(world);
    assert.strictEqual(first.rc, 0, `the first sync ran: ${first.out}${first.err}`);
    for (const name of names) {
      assert.ok(fs.existsSync(path.join(world.clone, name, 'deep', 'two.js')), `${name}/ reached the clone first`);
      fs.rmSync(path.join(world.app, name), { recursive: true, force: true });
    }
    return world;
  };

  test('a clone folder neither the stamp nor the retired list names is left alone', () => {
    const world = dropAfterSync(['legacy']);
    write(path.join(world.clone, 'notes', 'todo.md'), 'the clone’s own\n');
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `the sync ran: ${out}${err}`);
    assert.ok(!fs.existsSync(path.join(world.clone, 'legacy')), 'the listed folder went in the same run');
    assert.strictEqual(read(path.join(world.clone, 'notes', 'todo.md')), 'the clone’s own\n', 'and the unlisted folder stayed, its file intact');
    cleanup(world.root);
  });

  test('an excluded folder is never retired, listed or not', () => {
    const world = dropAfterSync(['legacy']);
    // What an install, a mint and a run leave in the clone: excluded folders.
    write(path.join(world.clone, 'node_modules', '.bin', 'omega'), 'the installed omega\n');
    write(path.join(world.clone, '.omega', 'runs', 'one.json'), '{}\n');
    write(path.join(world.clone, 'logs', 'deep', 'two.js'), 'export default 2;\n');
    // logs/ and .omega/ listed by the stamp, as a stamp from elsewhere could.
    fs.appendFileSync(path.join(world.clone, STAMP), '\nlogs\n.omega\n');
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `the sync ran: ${out}${err}`);
    assert.ok(!fs.existsSync(path.join(world.clone, 'legacy')), 'the retirement ran: legacy/ went');
    assert.strictEqual(read(path.join(world.clone, 'logs', 'deep', 'two.js')), 'export default 2;\n', 'the stamp-listed excluded folder stayed');
    assert.strictEqual(read(path.join(world.clone, '.omega', 'runs', 'one.json')), '{}\n', 'the stamp-listed dotted excluded folder stayed');
    assert.strictEqual(read(path.join(world.clone, 'node_modules', '.bin', 'omega')), 'the installed omega\n', 'and the unlisted excluded folder stayed');
    cleanup(world.root);
  });

  test('a clone from before the stamp carried folders loses its apps/ folder', () => {
    const world = mkSyncWorld();
    // The old layout's leftover, under a stamp holding the version alone.
    write(path.join(world.clone, STAMP), `${kitVersion()}\n`);
    write(path.join(world.clone, 'apps', 'web', 'index.js'), 'the old layout\n');
    const { rc, out, err } = sync(world);
    assert.strictEqual(rc, 0, `the sync ran: ${out}${err}`);
    assert.ok(!fs.existsSync(path.join(world.clone, 'apps')), `apps/ is removed: ${out}${err}`);
    cleanup(world.root);
  });

  test('nothing to copy and one folder retired is a change, never the already-current skip', () => {
    const world = dropAfterSync(['legacy']);
    const { rc, out, err } = sync(world);
    const said = out + err;
    assert.strictEqual(rc, 0, `the retirement is a change: ${said}`);
    assert.doesNotMatch(said, /already current/, `and it is not reported as current: ${said}`);
    assert.strictEqual(retiredCount(said), 1, `the ok line counts the one folder: ${said}`);
    assert.ok(!fs.existsSync(path.join(world.clone, 'legacy')), 'and the folder is gone');
    cleanup(world.root);
  });

  // A read-only subfolder makes the removal fail; Windows and root ignore the mode.
  test('a folder removal that fails warns, cleans its temp folder and returns 3', { skip: skipWithoutModes('a read-only folder does not stop a removal') }, () => {
    const world = mkSyncWorld();
    write(path.join(world.app, 'legacy', 'deep', 'two.js'), 'export default 2;\n');
    const checkout = commitCheckout(world);
    const first = sync(world);
    assert.strictEqual(first.rc, 0, `the first sync ran: ${first.out}${first.err}`);
    git(checkout, 'rm', '-rq', 'tower/app/legacy');
    const res = git(checkout, '-c', 'user.name=checkout', '-c', 'user.email=checkout@localhost',
      'commit', '-q', '-m', 'chore: drop legacy');
    assert.strictEqual(res.status, 0, `the fixture dropped legacy/: ${res.stdout}${res.stderr}`);

    const locked = path.join(world.clone, 'legacy', 'deep');
    const tmp = path.join(world.root, 'tmp');
    fs.mkdirSync(tmp);
    fs.chmodSync(locked, 0o555);
    const { rc, out, err } = sync(world, { env: { TMPDIR: tmp } });
    fs.chmodSync(locked, 0o755);
    const said = out + err;
    assert.strictEqual(rc, 3, `a failed removal is rc=3: ${said}`);
    assert.ok(said.includes('legacy'), `the warning names the folder: ${said}`);
    assert.deepStrictEqual(fs.readdirSync(tmp), [], 'and the temp folder is cleaned');
    cleanup(world.root);
  });
});
