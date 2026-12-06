// Tests for jobs/morning.js as a GitHub Actions runner runs it: the machine it
// makes (the settings file, the roster, the budget rails, the unreadable repos).
// The shared prologue (world factory, job runner) is ./helpers.js.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const {
  IS_WINDOWS, samePath,
} = require('../../lib/platform');
const {
  INSTRUCTION, HOME_SLUG, cleanup, mkWorld, runJob,
} = require('./helpers');

describe('jobs/morning (cloud): the machine it makes', () => {
  test('an absent settings file is written from the repo the run belongs to', () => {
    // The workflow lives on the home repo, so GITHUB_REPOSITORY is the home and
    // nothing has to be configured to say which one it is.
    const world = mkWorld();
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.strictEqual(world.settings().site.repo, HOME_SLUG, 'the repo the runner is standing in');
    assert.ok(res.stdout.includes('settings: wrote'), `and it says it wrote it: ${res.stdout}`);
    cleanup(world.root);
  });

  test('an existing settings file wins over the repo the run belongs to', () => {
    const world = mkWorld({
      settings: { version: 1, site: { repo: 'configured/home' } },
      githubRepo: 'env/home',
    });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.strictEqual(world.settings().site.repo, 'configured/home', 'a configured runner is not rewritten');
    assert.ok(world.roster().some((r) => r.slug === 'configured/home'), 'and that is the repo swept');
    cleanup(world.root);
  });

  test('on Windows every path a line names is the native spelling', { skip: !IS_WINDOWS && 'a path is spelled apart from its POSIX form only on Windows' }, () => {
    const world = mkWorld();
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const named = [
      [/settings: wrote (.+) for /, path.join(world.home, '.workkit', 'settings.json')],
      [/roster: \d+ repos in (.+)$/m, path.join(world.home, '.workkit', '.repos.json')],
    ];
    for (const [line, file] of named) {
      const said = line.exec(res.stdout)?.[1] ?? '';
      assert.match(said, /^[A-Za-z]:\//, `a drive-letter path, never Git Bash's /c/ form: ${res.stdout}`);
      assert.ok(samePath(said, file, 'win32'), `naming ${file}: ${said}`);
    }
    cleanup(world.root);
  });

  test('neither a settings file nor a repo to belong to refuses the run', () => {
    const world = mkWorld({ githubRepo: null });
    const res = runJob(world);
    assert.strictEqual(res.status, 1, 'there is no board to sweep and nowhere to publish');
    assert.match(res.stderr, /GITHUB_REPOSITORY/, `and it names what is missing: ${res.stderr}`);
    assert.strictEqual(world.calls().length, 0, 'nothing was sent');
    cleanup(world.root);
  });

  test('the roster comes from the home repo’s own branch, and the composer reads it back', () => {
    // Private, and read with the cross-repo token, never from gh-pages, which
    // is public even on a private repo.
    const world = mkWorld({ siteRepos: { repos: ['a/one', 'b/two', HOME_SLUG], home: HOME_SLUG } });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const slugs = world.roster().map((r) => r.slug).sort();
    assert.deepStrictEqual(slugs, ['a/one', 'b/two', HOME_SLUG].sort(), `every slug on the list is on the roster: ${JSON.stringify(world.roster())}`);
    assert.ok(world.ghCalls().some((argv) => argv.includes(`repos/${HOME_SLUG}/contents/data/repos.json?ref=main`)), `read from the default branch, not the public one: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('the branch the roster is read from is asked for, never assumed to be main', () => {
    // The publish pushes whatever branch the home clone is on. A runner has no
    // site's data/home.json to read that from, so it asks GitHub for the repo
    // it is standing in.
    const world = mkWorld({
      defaultBranch: 'trunk',
      siteRepos: { repos: ['a/one', HOME_SLUG], home: HOME_SLUG },
    });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.ok(world.ghCalls().some((argv) => argv.includes(`repos/${HOME_SLUG}/contents/data/repos.json?ref=trunk`)), `the roster is read from the branch GitHub named: ${fmtCalls(world.ghCalls())}`);
    assert.ok(world.roster().some((r) => r.slug === 'a/one'), `and the list on it is the roster swept: ${JSON.stringify(world.roster())}`);
    assert.ok(!res.stdout.includes('sweeping the home repo alone'), `with no fallback in sight: ${res.stdout}`);
    cleanup(world.root);
  });

  test('no slug list falls back to the home repo alone, and still composes', () => {
    const world = mkWorld();
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const slugs = world.roster().map((r) => r.slug);
    assert.deepStrictEqual(slugs, [HOME_SLUG], `the home repo, whose issues are the cross-project queue: ${slugs}`);
    assert.ok(res.stdout.includes('sweeping the home repo alone'), `and it says so: ${res.stdout}`);
    const calls = world.calls();
    assert.strictEqual(calls.length, 1, `the brief was still composed: ${fmtCalls(calls).slice(0, 200)}`);
    assert.ok(calls[0][1].startsWith(INSTRUCTION), 'from the payload the machine rehearses with');
    cleanup(world.root);
  });

  test('the budget rails are the machine’s, unchanged', () => {
    const world = mkWorld();
    runJob(world);
    const argv = world.calls()[0];
    const after = (flag) => argv[argv.indexOf(flag) + 1];
    assert.strictEqual(argv[0], '-p', 'headless');
    assert.strictEqual(after('--model'), 'haiku', 'the cheapest model');
    assert.strictEqual(after('--effort'), 'low', 'at the lowest effort');
    assert.ok(argv.includes('--safe-mode'), 'safe mode');
    assert.ok(argv.includes('--no-session-persistence'), 'nothing persisted');
    assert.strictEqual(after('--tools'), '', 'no tools');
    assert.strictEqual(after('--max-budget-usd'), '0.25', 'and a hard budget');
    cleanup(world.root);
  });

  test('a repo the token cannot read is named in the log, not in the payload', () => {
    // The scope gap the Actions log has to show: the token reaches the home repo
    // and not the rest, the brief reads clean, and only this line says so.
    const world = mkWorld({ boardBroken: true });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    // A line that needs a person is a warning, so it rides stderr the way
    // every other warning in the kit does; the Actions log carries both streams.
    assert.ok(`${res.stdout}${res.stderr}`.includes(`brief: 1 repos unreadable: ${HOME_SLUG}`), `the log names them: ${res.stdout}${res.stderr}`);
    const calls = world.calls();
    assert.strictEqual(calls.length, 1, 'the brief was still composed');
    assert.ok(calls[0][1].startsWith(INSTRUCTION), 'and the payload is untouched: the line never entered it');
    cleanup(world.root);
  });
});
