// Tests for workflow/workkit.js: `brief` (today's brief, asked for now),
// and `tower` and `decline` beside it.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W,
} = require('../../lib/harness');
const { gitPath } = require('../../lib/platform');
const { recordArgvJs, readArgv, fmtCalls } = require('../../lib/argv-log');
const {
  cleanup, mkWorld, runCli, mkRepo, seedSettings, mkPartialKit,
} = require('./helpers');

describe('workkit brief: today’s brief, asked for now (issue #54)', () => {
  const BOTH_SECRETS = [
    { name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 30 },
    { name: 'WORKKIT_GITHUB_TOKEN', days: 30 },
  ];

  test('brief dispatches the same cloud run the 9am schedule does', () => {
    const world = mkWorld({ secrets: BOTH_SECRETS });
    seedSettings(world, { repo: 'owner/private-home', publish: false, url: null });
    const { code, out } = runCli(world, ['brief']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    const sent = world.ghCalls().filter((c) => c[0] === 'workflow' && c[1] === 'run');
    assert.strictEqual(sent.length, 1, `one workflow run: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(sent[0][2], 'workkit-brief.yml', 'the brief workflow');
    assert.strictEqual(sent[0][4], 'owner/private-home', 'on the home repo, where the secrets live');
    assert.match(out, /dispatched workkit-brief\.yml on owner\/private-home/, `it says the day went over: ${out}`);
    assert.ok(out.includes('https://github.com/owner/private-home/actions/workflows/workkit-brief.yml'), `and where to watch it: ${out}`);
    cleanup(world.root);
  });

  test('a refusal is loud here: a human asked for this one now', () => {
    // The scheduled morning logs the same reason and exits 0; at a terminal
    // there is somebody to tell, so the command fails.
    const world = mkWorld({ secrets: [{ name: 'WORKKIT_GITHUB_TOKEN', days: 30 }] });
    seedSettings(world, { repo: 'owner/private-home', publish: false, url: null });
    const { code, said } = runCli(world, ['brief']);
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.match(said, /does not carry CLAUDE_CODE_OAUTH_TOKEN/, `naming the reason: ${said}`);
    assert.strictEqual(world.ghCalls().filter((c) => c[0] === 'workflow').length, 0, 'and no day went over');
    cleanup(world.root);
  });

  test('brief --local runs the morning here and dispatches nothing', () => {
    const world = mkWorld({ secrets: BOTH_SECRETS });
    seedSettings(world, { repo: 'owner/private-home', publish: false, url: null });
    // The morning itself is the seam: this asserts the command reaches it with
    // the rehearsal flag, not what a whole morning does (jobs/morning-local/).
    const { kit, script } = mkPartialKit();
    const morningLog = path.join(kit, 'morning-argv.log');
    fs.mkdirSync(path.join(kit, 'jobs'), { recursive: true });
    fs.writeFileSync(path.join(kit, 'jobs', 'morning.js'), `${recordArgvJs(JSON.stringify(morningLog))}\n`);
    const { code } = runCli(world, ['brief', '--local'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.deepStrictEqual(readArgv(morningLog), [['--now']], 'the rehearsal: composed here, publishing nothing');
    assert.strictEqual(world.ghCalls().filter((c) => c[0] === 'workflow').length, 0, 'and nothing was handed to a runner');
    cleanup(world.root); cleanup(kit);
  });

  test('brief in a partial checkout says what is missing instead of running nothing', () => {
    const world = mkWorld({ secrets: BOTH_SECRETS });
    const { kit, script } = mkPartialKit();
    const { code, err } = runCli(world, ['brief'], { script });
    assert.strictEqual(code, 1, 'exit 1');
    assert.ok(err.includes('needs the whole kit'), `the error names the kit as the cause, got: ${err}`);
    cleanup(world.root); cleanup(kit);
  });

  test('brief --local in a kit with no jobs/morning.js names the missing job, exit 1', () => {
    const world = mkWorld({ secrets: BOTH_SECRETS });
    const { kit, script } = mkPartialKit();
    const { code, err } = runCli(world, ['brief', '--local'], { script });
    assert.strictEqual(code, 1, `exit 1, got: ${err}`);
    const line = `✖ no morning job beside this engine (${gitPath(path.join(kit, 'jobs', 'morning.js'))}), and this command needs the whole kit`;
    assert.ok(err.split('\n').includes(line), `the line naming morning.js, got: ${err}`);
    cleanup(world.root); cleanup(kit);
  });

  test('brief takes --local or nothing at all', () => {
    const world = mkWorld({ secrets: BOTH_SECRETS });
    const { code, err } = runCli(world, ['brief', '--cloud']);
    assert.strictEqual(code, 1, 'exit 1');
    assert.ok(err.includes('--local'), `and says what it does take, got: ${err}`);
    cleanup(world.root);
  });

  test('tower runs the whole tower: the start wrapper, with the checkout resolved', () => {
    // The commands are injected the same way tower/start.js's own suite does
    // it, so the CLI path is proven end-to-end without opening a port.
    const world = mkWorld();
    const api = path.join(world.root, 'api.ran');
    const app = path.join(world.root, 'app.ran');
    // Each half records itself and then waits for the other's marker: the
    // wrapper takes one half down the moment the other is gone, so a half that
    // exits at once can kill its sibling before it runs. Waiting ends the run
    // once both halves have demonstrably run, which is what this case claims.
    const half = (mine, theirs) => JSON.stringify([process.execPath, '-e', [
      "const fs = require('fs');",
      "fs.writeFileSync(process.argv[1], 'x\\n');",
      'const wait = () => { if (!fs.existsSync(process.argv[2])) setTimeout(wait, 200); };',
      'wait();',
    ].join('\n'), mine, theirs]);
    const { code } = runCli(world, ['tower'], {
      // Ports emptied so a test run never reclaims this machine's real tower.
      env: { WORKKIT_TOWER_API_CMD: half(api, app), WORKKIT_TOWER_APP_CMD: half(app, api), WORKKIT_TOWER_PORTS: '' },
    });
    assert.strictEqual(code, 0, 'exit 0 once both halves ended');
    assert.ok(fs.existsSync(api) && fs.existsSync(app), 'both halves were started through the wrapper');
    cleanup(world.root);
  });

  test('tower in a partial checkout says what is missing instead of running nothing', () => {
    const world = mkWorld();
    const { script } = mkPartialKit();
    const { code, err } = runCli(world, ['tower'], { script });
    assert.strictEqual(code, 1, 'exit 1');
    assert.ok(err.includes('needs the whole kit'), `the error names the kit as the cause, got: ${err}`);
    cleanup(world.root);
  });

  test('decline writes the no in the settings file of the repo, or the plain folder, it names', () => {
    const world = mkWorld();
    const plain = path.join(world.home, 'site');
    fs.mkdirSync(plain);
    for (const [what, folder] of [['a repo', mkRepo()], ['a plain folder', plain]]) {
      const { code, said } = runCli(world, ['decline', folder]);
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${said}`);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(folder, W, 'settings.json'), 'utf8')), { enabled: false }, `${what}: its file carries it`);
      cleanup(folder);
    }
    cleanup(world.root);
  });
});
