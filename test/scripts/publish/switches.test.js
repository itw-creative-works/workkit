// Tests for workflow/publish.js: the owner's switches (the roster on the
// home repo's default branch, the custom domain and the path prefix,
// `site.publish` and the teardown it drives). The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { gitPath, skipWithoutModes } = require('../../lib/platform');
const { OPT_IN_SHAPES } = require('../../lib/git-repo');
const { eqArgv, fmtCalls } = require('../../lib/argv-log');
const {
  cleanup, git, mkWorld, publish, setSite, fromPages, onMain, PAGES_DELETE_REFUSED,
} = require('./helpers');

describe('workflow/publish: the owner’s switches', () => {
  test('the slug list is written to the home repo’s default branch: names and each machine’s entry, nothing else', () => {
    const world = mkWorld({ roster: ['workkit', 'omega'] });
    publish(world);
    const list = JSON.parse(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8'));
    assert.deepStrictEqual(list.repos.slice(0, 2), ['owner/omega', 'owner/workkit'], 'every registered repo, as a slug');
    assert.ok(list.repos.includes('owner/workkit'), 'and the home repo rides along: its issues hold the cross-repo work');
    assert.strictEqual(list.home, 'owner/workkit', 'named again, because the summaries are Discussions on that one repo');
    assert.deepStrictEqual(Object.keys(list).sort(), ['home', 'machines', 'repos'], 'and the file says nothing else at all');
    cleanup(world.root);
  });

  test('nothing but the home repo is published: no roster, no issue data', () => {
    // Pages is public even from a private repo, so the published copy reads
    // GitHub live with the viewer's own token: a baked board would serve every
    // issue title of every repo to anyone with the URL.
    const world = mkWorld({ roster: ['workkit'] });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const pages = fromPages(world);
    assert.deepStrictEqual(fs.readdirSync(path.join(pages, 'data')), ['home.json'], 'the data folder holds the home pointer and nothing else');
    assert.ok(!fs.existsSync(path.join(pages, 'data', 'board.json')), 'no board snapshot');
    const pointer = fs.readFileSync(path.join(pages, 'data', 'home.json'), 'utf8');
    assert.strictEqual(JSON.parse(pointer).home, 'owner/workkit', 'the repo the site is served from, which its own URL already names');
    assert.deepStrictEqual(Object.keys(JSON.parse(pointer)), ['home', 'branch'], 'and those two keys: the repo, and the branch of it the private roster is on (issue #112)');
    assert.doesNotMatch(pointer, /title|body|labels|issues/, `nothing issue-shaped in the one file there is, got: ${pointer}`);
    cleanup(world.root);
  });

  test('a machine with no roster writes a list with the home repo in it', () => {
    // A machine that has enabled nothing still has a home repo, and its issues
    // hold the cross-repo work, so the site is useful from the first
    // publish rather than pointing at nothing.
    const world = mkWorld();
    publish(world);
    const list = JSON.parse(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8'));
    assert.deepStrictEqual(list.repos, ['owner/workkit'], 'the home slug, and only it');
    cleanup(world.root);
  });

  test('an unchanged roster is not a commit a day', () => {
    // The list carries no stamp of any kind, so a second publish writes the same
    // bytes and neither branch has anything to move for.
    const world = mkWorld({ roster: ['workkit'] });
    publish(world);
    const before = spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim();
    const beforeMain = spawnSync('git', ['-C', world.bare, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim();
    const { out } = publish(world);
    assert.match(out, /already current/, `the second run has nothing to say, got: ${out}`);
    assert.strictEqual(spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim(), before, 'and the branch did not move');
    assert.strictEqual(spawnSync('git', ['-C', world.bare, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim(), beforeMain, 'nor did the one the roster is on');
    cleanup(world.root);
  });

  test('a repo joining the roster reaches the list on the next publish', () => {
    const world = mkWorld({ roster: ['workkit'] });
    publish(world);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8')).repos.length, 1, 'one to start with');

    const joined = path.join(world.root, 'repos', 'dotfiles');
    fs.mkdirSync(path.join(joined, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(joined, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
    git(joined, 'init', '-q', '-b', 'main');
    git(joined, 'remote', 'add', 'origin', 'https://github.com/owner/dotfiles.git');
    const index = JSON.parse(fs.readFileSync(path.join(world.workflowHome, '.repos.json'), 'utf8'));
    index.repos[gitPath(joined)] = { registered: '2026-07-29' };
    fs.writeFileSync(path.join(world.workflowHome, '.repos.json'), `${JSON.stringify(index, null, 2)}\n`);

    publish(world);
    assert.ok(JSON.parse(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8')).repos.includes('owner/dotfiles'), 'the new repo is on the list the board sweeps');
    cleanup(world.root);
  });

  test('a roster that will not read keeps the list already published, and the run goes on', () => {
    // A compose that fails is not a machine with no repos on it. The list stays
    // as the last good run left it (the readers believe this file) and the warn
    // keeps the run's exit code: a stale-but-good roster is the designed outcome.
    const world = mkWorld({ roster: ['workkit', 'omega'] });
    publish(world);
    const before = fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8');
    assert.match(before, /owner\/omega/, 'the good list is published first');

    fs.writeFileSync(path.join(world.workflowHome, '.repos.json'), '{ not json');
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: a stale roster is not a failed run: ${out}`);
    assert.match(out, /repo list could not be composed/, `and the run says so, got: ${out}`);
    assert.strictEqual(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8'), before, 'the list on the default branch is byte for byte what it was');
    assert.ok(fs.existsSync(path.join(fromPages(world), 'index.html')), 'and the site published anyway');
    cleanup(world.root);
  });

  test('case 35: a published list that is there and cannot be read: the publish warns naming it, and it is left as it was', {
    skip: skipWithoutModes('a write-only file is still readable'),
  }, () => {
    const world = mkWorld({ publish: false, roster: ['workkit', 'omega'] });
    publish(world);
    const file = path.join(world.tower, 'data', 'repos.json');
    const before = fs.readFileSync(file, 'utf8');
    // Write-only, so the read alone fails: a write over it would land.
    fs.chmodSync(file, 0o200);
    const { out } = publish(world);
    fs.chmodSync(file, 0o644);
    const warned = out.split('\n').find((line) => line.includes('repo list could not be composed')) || '';
    assert.match(warned, /data[\\/]repos\.json/, `the warning names the file, got: ${out}`);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'the list as it was');
    cleanup(world.root);
  });

  test('the roster is refreshed with the switch off: the cloud brief reads it too', () => {
    // `data/repos.json` on the home repo's default branch is the
    // cloud brief's roster as well as the dashboard's, and the two do not share
    // a fate. A machine that publishes no site still owes the brief a current
    // list, so the compose sits above the switch and above every build check.
    const world = mkWorld({ publish: false, roster: ['workkit', 'omega'] });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const list = JSON.parse(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8'));
    assert.ok(list.repos.includes('owner/omega'), `the list is on the default branch anyway: ${JSON.stringify(list)}`);
    assert.strictEqual(fromPages(world), null, 'and nothing at all was pushed to gh-pages');
    assert.strictEqual(fs.existsSync(world.dist), false, 'nor built');
    cleanup(world.root);
  });

  test('no build tooling still refreshes the roster', () => {
    // The other half of the decoupling: the compose needs node, git and the
    // clone, and nothing the build needs.
    const world = mkWorld({ tooling: false, roster: ['workkit', 'omega'] });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const list = JSON.parse(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8'));
    assert.ok(list.repos.includes('owner/omega'), `composed without a builder: ${JSON.stringify(list)}`);
    assert.strictEqual(fromPages(world), null, 'and still nothing published');
    cleanup(world.root);
  });

  test('the home pointer names the branch the roster is on, not an assumed main', () => {
    // The writer pushes whatever branch the clone is on, so the readers are
    // told which one rather than hardcoding it: a home repo whose
    // default branch is not main 404s on every roster read otherwise.
    const world = mkWorld({ branch: 'trunk', roster: ['workkit'] });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const pointer = JSON.parse(fs.readFileSync(path.join(fromPages(world), 'data', 'home.json'), 'utf8'));
    assert.strictEqual(pointer.branch, 'trunk', 'the branch the clone is on');
    assert.strictEqual(pointer.home, 'owner/workkit', 'beside the repo it is a branch of');
    assert.ok(fs.existsSync(path.join(onMain(world), 'data', 'repos.json')), 'and that is where the roster actually landed');
    cleanup(world.root);
  });

  test('a site.url becomes the CNAME, and clearing it removes the file', () => {
    const world = mkWorld({ siteUrl: 'https://board.example.com' });
    publish(world);
    assert.strictEqual(fs.readFileSync(path.join(fromPages(world), 'CNAME'), 'utf8'), 'board.example.com\n', 'the scheme is not part of a CNAME');

    // A trailing slash is not part of one either: the engine's one reader of the
    // option (`siteHost` in home/options.js) is where both the scheme and
    // the slash come off, for this file and for the handover's site URL alike.
    setSite(world, { url: 'https://board.example.com/' });
    publish(world);
    assert.strictEqual(fs.readFileSync(path.join(fromPages(world), 'CNAME'), 'utf8'), 'board.example.com\n', 'and a trailing slash is not a valid record either');

    setSite(world, { url: null });
    publish(world);
    assert.ok(!fs.existsSync(path.join(fromPages(world), 'CNAME')), 'clearing it takes the file away');
    cleanup(world.root);
  });

  test('with no custom domain the build is told the project path it serves under', () => {
    // A default Pages address is `<owner>.github.io/<name>/`, so a
    // build that emits root-relative assets 404s on every one of them. The
    // prefix is the repo's own name, from the slug the settings already carry.
    const world = mkWorld();
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.strictEqual(world.buildPrefix(), '/workkit/', 'the build ran with the project site’s path');
    assert.match(out, /\/workkit\//, `and the run says what the build got, got: ${out}`);
    cleanup(world.root);
  });

  test('a custom domain serves at the root, and the build is told so', () => {
    // A CNAME cannot carry a path, so a set `site.url` is the whole of the
    // answer: the site is at the domain's root and the prefix is `/`.
    const world = mkWorld({ siteUrl: 'https://board.example.com' });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.strictEqual(world.buildPrefix(), '/', 'the domain root, not the repo name');
    cleanup(world.root);
  });

  test('a site key carrying nothing but the switch publishes the defaults', () => {
    // Nothing pre-creates the sub-keys, so an absent `url` has to read as no
    // CNAME rather than as an error.
    const world = mkWorld();
    fs.writeFileSync(
      world.settings,
      `${JSON.stringify({ site: { repo: 'owner/workkit', publish: true } }, null, 2)}\n`,
    );
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const pages = fromPages(world);
    assert.ok(fs.existsSync(path.join(pages, 'index.html')), 'the dashboard publishes');
    assert.ok(fs.existsSync(path.join(pages, 'data', 'home.json')), 'with its home pointer');
    assert.ok(fs.existsSync(path.join(onMain(world), 'data', 'repos.json')), 'and its roster on main');
    assert.ok(!fs.existsSync(path.join(pages, 'CNAME')), 'and no CNAME');
    cleanup(world.root);
  });

  test('`site.publish` off publishes NOTHING: not even a build', () => {
    // The all-or-nothing switch, default off: what Pages serves is public even
    // from a private repo, so publishing at all is the owner's yes to give. The
    // gate is before the build, so an off machine does no work either.
    const world = mkWorld({ publish: false });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'a machine that publishes nothing is not broken');
    assert.match(out, /`site.publish` is off/, `it names the switch, got: ${out}`);
    assert.strictEqual(fs.existsSync(world.dist), false, 'nothing was even built');
    const branches = spawnSync('git', ['-C', world.bare, 'branch', '--list', 'gh-pages'], { encoding: 'utf8' }).stdout;
    assert.strictEqual(branches.trim(), '', 'and no branch was pushed');
    cleanup(world.root);
  });

  test('an unanswered switch reads as off: null is nobody having said yes', () => {
    // What the seed writes: null means the question has not
    // been put, and a machine waiting on an answer publishes nothing.
    const world = mkWorld({ publish: null });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0: unanswered is not broken');
    assert.match(out, /`site.publish` is off/, `null is the off answer, got: ${out}`);
    assert.strictEqual(fs.existsSync(world.dist), false, 'and nothing was built');
    cleanup(world.root);
  });

  test('an absent switch reads as off: the default is not to publish', () => {
    const world = mkWorld();
    fs.writeFileSync(
      world.settings,
      `${JSON.stringify({ site: { repo: 'owner/workkit' } }, null, 2)}\n`,
    );
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /`site.publish` is off/, `the absent key is the off answer, got: ${out}`);
    cleanup(world.root);
  });

  test('turning the switch off takes the published site down', () => {
    // Off governs the site's existence, not only its updates, or the
    // all-or-nothing switch is a half-truth. The branch is generated content,
    // so the next yes rebuilds it from scratch.
    const world = mkWorld({ roster: ['workkit'] });
    publish(world);
    assert.ok(fs.existsSync(path.join(fromPages(world), 'index.html')), 'it published');

    // A repo that joined between the two runs: the roster refresh rides the
    // teardown run untouched.
    const joined = path.join(world.root, 'repos', 'dotfiles');
    fs.mkdirSync(path.join(joined, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(joined, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
    git(joined, 'init', '-q', '-b', 'main');
    git(joined, 'remote', 'add', 'origin', 'https://github.com/owner/dotfiles.git');
    const index = JSON.parse(fs.readFileSync(path.join(world.workflowHome, '.repos.json'), 'utf8'));
    index.repos[gitPath(joined)] = { registered: '2026-07-31' };
    fs.writeFileSync(path.join(world.workflowHome, '.repos.json'), `${JSON.stringify(index, null, 2)}\n`);

    setSite(world, { publish: false });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.strictEqual(fromPages(world), null, 'the branch Pages served is gone from the remote');
    assert.match(out, /taken down/, `and the run says what it removed, got: ${out}`);
    assert.match(out, /gh-pages/, `and the run says what it removed, got: ${out}`);
    assert.strictEqual(spawnSync('git', ['-C', world.tower, 'branch', '--list', 'gh-pages'], { encoding: 'utf8' }).stdout.trim(), '', 'the stale local copy of it goes too');
    assert.ok(world.ghCalls().some((call) => eqArgv(call, ['api', '-X', 'DELETE', 'repos/owner/workkit/pages'])), `Pages itself is disabled, not just left with nothing to serve: ${fmtCalls(world.ghCalls())}`);
    assert.match(out, /Pages is disabled/, `and that is said too, got: ${out}`);
    assert.ok(JSON.parse(fs.readFileSync(path.join(onMain(world), 'data', 'repos.json'), 'utf8')).repos.includes('owner/dotfiles'), 'while the roster refreshed as it always does');
    cleanup(world.root);
  });

  test('a machine that never published hears nothing about a teardown', () => {
    const world = mkWorld({ publish: false });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0');
    assert.doesNotMatch(out, /taken down|Pages is disabled|nothing to disable/, `nothing was removed, so nothing is reported, got: ${out}`);
    // Scoped to Pages: the run above the switch heals the home repo's labels,
    // so gh is spoken to on every publish, never about Pages.
    assert.ok(!world.ghCalls().some((call) => call.some((arg) => /pages/.test(arg))), `and GitHub is never asked to disable Pages nobody enabled: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('Pages that was never configured is a 404 the teardown reads as already off', () => {
    const world = mkWorld({ pages: 'none' });
    publish(world);
    setSite(world, { publish: false });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'a 404 is the answer "already off", not a failure');
    assert.match(out, /nothing to disable/, `it says so, got: ${out}`);
    assert.strictEqual(fromPages(world), null, 'and the branch came down all the same');
    cleanup(world.root);
  });

  test("a Pages switch-off gh refuses warns on gh's reason before the fix, the branch down all the same", () => {
    const world = mkWorld({ pages: 'refused' });
    publish(world);
    setSite(world, { publish: false });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `a refusal never fails the run: ${out}`);
    assert.ok(out.includes(`publish: could not disable Pages on owner/workkit: ${PAGES_DELETE_REFUSED}; the branch is gone`), `gh's reason before the fix, got: ${out}`);
    assert.strictEqual(fromPages(world), null, 'and the branch came down all the same');
    cleanup(world.root);
  });

  test('a remote that cannot be reached is never read as a site that is not there', () => {
    // `ls-remote` answers 2 for "no such branch" and 128 for a remote it could
    // not reach, and the two must not be confused. The pull is pointed at a
    // reachable copy of the remote so that only the probe cannot connect.
    const world = mkWorld();
    publish(world);
    const before = spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim();
    const gone = path.join(world.root, 'gone.git');
    git(world.tower, 'remote', 'add', 'live', world.bare);
    git(world.tower, 'fetch', '-q', 'live');
    git(world.tower, 'branch', '--set-upstream-to=live/main', 'main');
    git(world.tower, 'remote', 'set-url', 'origin', gone);

    // The clone is still the home repo's: origin is the address the settings
    // name, and it is that address that has stopped answering.
    const { code, out } = publish({ ...world, env: { ...world.env, WORKKIT_HOME_REMOTE: gone } });
    assert.strictEqual(code, 0, `an unreachable remote is a skip, not a failure: ${out}`);
    assert.match(out, /could not be reached/, `it names what happened, got: ${out}`);
    assert.strictEqual(spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim(), before, 'the published branch is exactly where it was');
    assert.notStrictEqual(spawnSync('git', ['-C', world.tower, 'branch', '--list', 'gh-pages'], { encoding: 'utf8' }).stdout.trim(), '', 'and the local branch was not dropped on the way to a push that could never land');
    cleanup(world.root);
  });
});
