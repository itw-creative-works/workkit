// Tests for workflow/publish.js: the reasons not to publish (no home repo,
// no clone, no tooling, a clone that cannot move, a settings file that does
// not parse, a build that fails).
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { gitPath } = require('../../lib/platform');
const { cleanup, git, mkWorld, publish, fromPages, onMain } = require('./helpers');

describe('workflow/publish: the reasons not to', () => {
  test('a word it does not know, --help among them, prints how it is called, and nothing is published', () => {
    const world = mkWorld();
    for (const words of [['--help'], ['--quiet', 'now']]) {
      const { code, out } = publish(world, words);
      assert.deepStrictEqual([code, out], [2, 'usage: workkit publish [--quiet]\n'], `${words}`);
    }
    assert.ok(!fs.existsSync(world.dist), 'no build ran');
    assert.strictEqual(fromPages(world), null, 'nothing is published');
    cleanup(world.root);
  });

  test('no home repo is a named skip, and nothing is built', () => {
    const world = mkWorld({ home: false });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0: a machine without a home repo is not broken');
    assert.match(out, /no home repo/, `it names the reason, got: ${out}`);
    assert.ok(!fs.existsSync(world.dist), 'and never runs a build');
    cleanup(world.root);
  });

  test('a configured home with nothing cloned points at setup', () => {
    const world = mkWorld({ home: false });
    fs.writeFileSync(
      path.join(world.workflowHome, 'settings.json'),
      `${JSON.stringify({ site: { repo: 'owner/workkit', publish: true } }, null, 2)}\n`,
    );
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /nothing is cloned/, `it names the fix, got: ${out}`);
    assert.match(out, /workkit setup/, `it names the fix, got: ${out}`);
    cleanup(world.root);
  });

  test('no build tooling is a named skip that says what is missing', () => {
    // The honest signal: an `npm install` can exit 0 and still link no omega
    // binary, so the binary's presence is the only thing worth checking.
    const world = mkWorld({ tooling: false });
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /node_modules\/\.bin\/omega/, `it names what is missing, got: ${out}`);
    const line = out.split('\n').find((l) => /npm install/.test(l)) || '';
    assert.ok(line.includes(gitPath(world.tower)), `it says \`npm install\` at the clone did not produce the omega binary, got: ${out}`);
    assert.match(line, /omega/, `it says \`npm install\` at the clone did not produce the omega binary, got: ${out}`);
    assert.doesNotMatch(line, /file:/, `and talks no file: specs, which the pins no longer are, got: ${line}`);
    assert.strictEqual(fromPages(world), null, 'nothing is published');
    cleanup(world.root);
  });

  test('a folder that is not the clone publishes nothing', () => {
    const world = mkWorld({ home: false });
    const theirs = path.join(world.root, 'theirs.git');
    spawnSync('git', ['init', '-q', '--bare', '-b', 'main', theirs], { encoding: 'utf8' });
    fs.mkdirSync(world.tower, { recursive: true });
    git(world.tower, 'init', '-q', '-b', 'main');
    git(world.tower, 'remote', 'add', 'origin', theirs);
    fs.writeFileSync(
      path.join(world.workflowHome, 'settings.json'),
      `${JSON.stringify({ site: { repo: 'owner/workkit', publish: true } }, null, 2)}\n`,
    );

    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /not the home repo's clone/, `it says why, got: ${out}`);
    cleanup(world.root);
  });

  test('a diverged clone is skipped, and nothing is forced onto main', () => {
    const world = mkWorld();
    // Two histories that disagree: someone else pushed while this machine
    // committed something of its own.
    const other = onMain(world);
    fs.writeFileSync(path.join(other, 'README.md'), '# the tower, from elsewhere\n');
    git(other, 'add', '-A');
    git(other, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'chore(home): elsewhere');
    git(other, 'push', '-q');
    fs.writeFileSync(world.source, '# the tower, from here\n');
    git(world.tower, 'add', '-A');
    git(world.tower, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'chore(home): here');

    const before = spawnSync('git', ['-C', world.bare, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim();
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'a divergence is a skip, not a failure');
    assert.match(out, /could not catch up with its upstream/, `it names the symptom and the fix, and calls no offline or auth failure a divergence, got: ${out}`);
    assert.match(out, /nothing was forced/, `it names the symptom and the fix, and calls no offline or auth failure a divergence, got: ${out}`);
    assert.strictEqual(spawnSync('git', ['-C', world.bare, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim(), before, 'and main on the remote is exactly where it was');
    assert.strictEqual(fromPages(world), null, 'with nothing published');
    cleanup(world.root);
  });

  test('an autostash that cannot come back publishes nothing and puts the tree back', () => {
    // The silent half of `pull --rebase --autostash`: the rebase lands, the
    // stash conflicts on its way back, and the pull still exits 0 over a tree
    // full of conflict markers. A run carrying on would push them to main.
    const world = mkWorld();
    const other = onMain(world);
    fs.writeFileSync(path.join(other, 'README.md'), '# the tower, theirs\n');
    git(other, 'add', '-A');
    git(other, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'chore(home): their edit');
    git(other, 'push', '-q');
    const mine = '# the tower, mine\n';
    fs.writeFileSync(world.source, mine);

    const before = spawnSync('git', ['-C', world.bare, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim();
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'a conflict is a skip, not a failure');
    assert.match(out, /conflict/, `it says what it did, got: ${out}`);
    assert.match(out, /put back/, `it says what it did, got: ${out}`);
    assert.strictEqual(spawnSync('git', ['-C', world.bare, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim(), before, 'main on the remote is exactly where it was');
    assert.strictEqual(fromPages(world), null, 'and nothing was published');

    // The line endings are the machine git's business (Windows checks out
    // CRLF); what this case is about is that the edit came back whole.
    assert.strictEqual(fs.readFileSync(world.source, 'utf8').replace(/\r\n/g, '\n'), mine, 'the local edit is back, with no conflict markers in it');
    assert.strictEqual(spawnSync('git', ['-C', world.tower, 'stash', 'list'], { encoding: 'utf8' }).stdout.trim(), '', 'and nothing of it was left behind in a stash');
    cleanup(world.root);
  });

  test('a settings file that does not parse refuses loudly instead of defaulting', () => {
    // `site.publish` and `site.url` decide what is published, and the same file
    // names the home repo the slug list points at. An unreadable file read as an
    // absent one would drop the CNAME and the home without a word, so the
    // refusal has to come before every other check.
    const world = mkWorld();
    publish(world);
    assert.ok(fs.existsSync(path.join(fromPages(world), 'index.html')), 'the site was published');
    const before = spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim();

    fs.writeFileSync(world.settings, '{ "site": { "publish": true, }\n');
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, 'exit 0: a file to fix is not a crash');
    assert.match(out, /settings\.json is not valid JSON: \S/, `it names the file and the fault, got: ${out}`);
    assert.doesNotMatch(out, /no home repo/, `and never reads an unparseable file as a machine with no home, got: ${out}`);
    assert.strictEqual(spawnSync('git', ['-C', world.bare, 'rev-parse', 'gh-pages'], { encoding: 'utf8' }).stdout.trim(), before, 'and the published site was not quietly rebuilt out of a file nobody can read');
    cleanup(world.root);
  });

  test('case 36: a settings file that holds a list is refused in the same words; one that holds null is a machine with no home repo, never a broken file', () => {
    const world = mkWorld({ home: false });
    fs.writeFileSync(world.settings, '[]\n');
    const list = publish(world).out;
    assert.match(list, /settings\.json is not a JSON object/, `the list, got: ${list}`);
    assert.doesNotMatch(list, /no home repo/, `and it is not read as no home, got: ${list}`);
    fs.writeFileSync(world.settings, 'null\n');
    const none = publish(world).out;
    assert.match(none, /no home repo/, `null, got: ${none}`);
    assert.doesNotMatch(none, /not valid JSON|not a JSON object|does not parse|cannot be opened/, `no fault named, got: ${none}`);
    cleanup(world.root);
  });

  test('a build that fails exits non-zero with its last lines', () => {
    const world = mkWorld({ buildFails: true });
    const { code, out, err } = publish(world);
    assert.notStrictEqual(code, 0, 'the caller can tell a failure from a skip');
    assert.match(out + err, /build failed/, `and sees what the build said, got: ${out}${err}`);
    cleanup(world.root);
  });
});
