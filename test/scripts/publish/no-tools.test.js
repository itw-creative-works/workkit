// Tests for workflow/publish.js on a machine with none of the file tools the
// shell once leaned on: no jq, awk, tar, find or cp on PATH, and a whole
// publish still runs every step. The kit is committed, so every export of
// committed files (the heal's kit, the sync's app) goes through git. The world
// is publish-sync's ./helpers.js, with stand-ins that need no cp either.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  joinPath, which, spawnSync, stubToolJs,
} = require('../../lib/platform');
const {
  recordArgvJs, readArgv, isCall, eqArgv, fmtCalls,
} = require('../../lib/argv-log');
const { git, pathWithout } = require('./helpers');
const { cleanup, writeJson, mkPublishWorld, publish, fromPages } = require('../publish-sync/helpers');

const GONE = ['jq', 'awk', 'tar', 'find', 'cp'];

/**
 * mkPublishWorld with the kit committed, `site.url` set so the CNAME step
 * writes, a `gh` that records its argv, and an `npm` whose build copies the
 * page in Node alone. `PATH` is the stand-ins ahead of a mirror without GONE.
 */
const mkBareWorld = () => {
  const world = mkPublishWorld();
  const bin = path.join(world.root, 'bin');
  git(world.kit, 'init', '-q', '-b', 'main');
  git(world.kit, 'add', '-A');
  git(world.kit, '-c', 'user.name=kit', '-c', 'user.email=kit@localhost', 'commit', '-q', '-m', 'chore: the kit');

  const settings = path.join(world.root, 'workflow-home', 'settings.json');
  const current = JSON.parse(fs.readFileSync(settings, 'utf8'));
  writeJson(settings, { ...current, site: { ...current.site, url: 'https://board.example.com' } });

  const ghLog = path.join(world.root, 'gh-argv.log');
  stubToolJs(bin, 'gh', recordArgvJs(JSON.stringify(ghLog)));
  const npmLog = path.join(world.root, 'npm.log');
  stubToolJs(bin, 'npm', [
    "const fs = require('fs');",
    "const path = require('path');",
    recordArgvJs(JSON.stringify(npmLog), '[process.cwd(), ...process.argv.slice(2)]'),
    'const args = process.argv.slice(2);',
    "const prefix = args[0] === '--prefix' ? args[1] : process.cwd();",
    "if (args[0] === 'install') {",
    "  fs.mkdirSync(path.join(prefix, 'node_modules'), { recursive: true });",
    "  fs.writeFileSync(path.join(prefix, 'node_modules', '.package-lock.json'), '');",
    '} else {',
    "  fs.mkdirSync(path.join(prefix, 'dist'), { recursive: true });",
    "  fs.writeFileSync(path.join(prefix, 'dist', 'index.html'), fs.readFileSync(path.join(prefix, 'src', 'index.html')));",
    '}',
  ].join('\n'));

  const PATH = joinPath(bin, pathWithout(...GONE));
  return {
    ...world,
    PATH,
    env: { ...world.env, PATH },
    ghCalls: () => readArgv(ghLog),
  };
};

describe('workflow/publish: no jq, awk, tar, find or cp', () => {
  test('a whole publish runs every step and the site is published', () => {
    const world = mkBareWorld();
    assert.deepStrictEqual(GONE.filter((tool) => which(tool, world.PATH)), [], 'the PATH holds none of the five');

    const { code, out, err } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);

    const pages = fromPages(world);
    assert.ok(pages, `the site published: ${out}${err}`);
    assert.strictEqual(fs.readFileSync(path.join(pages, 'index.html'), 'utf8'), '<html>the current board</html>\n', 'the page is the synced app\'s, built and mirrored');
    assert.ok(fs.existsSync(path.join(pages, '.nojekyll')), 'with the mirror\'s .nojekyll');
    assert.strictEqual(fs.readFileSync(path.join(pages, 'data', 'home.json'), 'utf8'), '{"home":"owner/workkit","branch":"main"}\n', 'the home pointer');
    assert.strictEqual(fs.readFileSync(path.join(pages, 'CNAME'), 'utf8'), 'board.example.com\n', 'the custom URL');

    const main = path.join(world.root, 'main-check');
    spawnSync('git', ['clone', '-q', world.bare, main], { encoding: 'utf8' });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(main, 'data', 'repos.json'), 'utf8')).repos, ['owner/workkit'], 'the roster on the default branch');
    assert.strictEqual(fs.readFileSync(path.join(main, 'targets', 'web', 'src', 'index.html'), 'utf8'), '<html>the current board</html>\n', 'the synced project pushed to it');
    assert.strictEqual(spawnSync('git', ['-C', main, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).stdout.trim(), 'chore(home): sync the tower project', 'under the sync\'s subject');

    assert.ok(world.ghCalls().some((call) => isCall(call, 'label', 'list')), `the heal ran: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(world.npms().filter((call) => eqArgv(call.slice(1), ['install'])).length, 1, `one install: ${fmtCalls(world.npms())}`);
    assert.strictEqual(world.npms().filter((call) => eqArgv(call.slice(-2), ['run', 'build'])).length, 1, `one build: ${fmtCalls(world.npms())}`);
    assert.strictEqual(world.mints().length, 1, `one mint: ${fmtCalls(world.mints())}`);
    const worktrees = spawnSync('git', ['-C', world.tower, 'worktree', 'list'], { encoding: 'utf8' }).stdout;
    assert.strictEqual(worktrees.trim().split('\n').length, 1, `the published branch's worktree is gone: ${worktrees}`);
    cleanup(world.root);
  });
});
