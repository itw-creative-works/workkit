// Tests for the Node `workkit` command's token handover, `setup`'s hand of the
// gh token to the published site. The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, start, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const { IS_WINDOWS, skipWithoutCaughtSignal, removeStubTool } = require('../../lib/platform');
const { isCall, fmtCalls } = require('../../lib/argv-log');
const {
  cleanup, mkWorld, runCli, seedSettings, inNode, startInNode, mkKit, mkSetupKit, NOT_FOUND, NO_OAUTH,
} = require('./helpers');
const { RETURNED_NOTHING } = require('../../lib/gh-stub-answers');

describe('workkit setup: the token handover', () => {
  // The fake this group moves around: shaped like the `gh` OAuth token the step
  // reads, and URL-safe the way a real one is, so it can ride a fragment as it
  // stands. Nothing here is a credential, and nothing here is ever printed.
  const HANDOVER = 'gho_FAKEhandoverTOKENfakeHANDOVER0';
  const PUSHED = 'fa11ee0000000000000000000000000000000000';

  /**
   * A machine whose publish has landed: `gh-pages` is at PUSHED, and Pages
   * answers `building` first and `built` on the second poll, so a handover that
   * happens proves the step waited rather than read once.
   */
  const mkPagesWorld = (site, pagesBuilds = [['building', ''], ['built', PUSHED]]) => {
    const world = mkWorld({ authToken: HANDOVER, pagesRef: PUSHED, pagesBuilds });
    seedSettings(world, site);
    return world;
  };
  const PUBLISHED = { repo: 'owner/home', publish: true, url: null };
  const SETTINGS_URL = 'https://owner.github.io/home/settings';
  // The polls of the Pages build, off the recorded gh calls: the one endpoint
  // the wait reads, told apart from every other `gh api` a run makes.
  const pagesPolls = (world) => world.ghCalls().filter((c) => isCall(c, 'api') && /pages\/builds\/latest$/.test(c[1] || ''));

  // handoverToken(kit) at the terminal seam; a case adds env, kit or thenSignal.
  const HANDOVER_CALL = { file: 'workkit/token.js', fn: 'handoverToken', kit: { interactive: true } };
  const WAIT_60 = { WORKKIT_PAGES_TIMEOUT: '60000' };

  test('the token reaches the browser in a file, never in an argument', async (t) => {
    const world = mkPagesWorld(PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    const polls = pagesPolls(world);
    assert.strictEqual(polls.length, 2, `it polled until Pages had served the push: ${fmtCalls(polls)}`);
    const calls = world.openerCalls();
    assert.strictEqual(calls.length, 1, `the opener ran once: ${fmtCalls(calls)}`);
    assert.strictEqual(calls[0].length, 1, 'with one argument, the page and nothing beside it');
    assert.ok(calls[0][0].endsWith('.html'), `under a name a browser will take: ${calls[0][0]}`);
    const page = world.openedPage();
    await t.test('the page is readable by this user and nobody else', { skip: IS_WINDOWS && 'Windows keeps no POSIX file mode' }, () => assert.strictEqual(page.mode, 0o600));
    assert.ok(page.text.includes(`${SETTINGS_URL}#token=${HANDOVER}`), `and redirects to Settings with the token in the fragment, got: ${page.text}`);
    assert.ok(!out.includes(HANDOVER), `no line of output carries the token, got: ${out}`);
    assert.ok(!fmtCalls(calls).includes(HANDOVER), `and no argument carries it either: ${fmtCalls(calls)}`);
    assert.match(out, /the browser now holds it/, `the run says what happened, got: ${out}`);
    assert.deepStrictEqual(world.tmpFiles(), [], 'and the page is gone by the time the run ends');
    cleanup(world.root);
  });

  test('the page outlives the step while the run ends, so the browser can read it, and is gone once the run ended', async (t) => {
    const world = mkPagesWorld(PUBLISHED, [['built', PUSHED]]);
    const call = startInNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    let during;
    let end;
    try {
      await t.waitFor(() => assert.ok(call.stdout().includes('the browser now holds it'), `the step handed the token over, got: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      during = world.tmpFiles();
      end = await call.done;
    } finally {
      await call.end('SIGKILL');
    }
    assert.strictEqual(end.status, 0, `exit 0, got: ${call.output()}`);
    assert.ok(during.some((f) => f.endsWith('.html')), `the page was still on disk after the step answered, got: ${during.join(',')}`);
    assert.deepStrictEqual(world.tmpFiles(), [], 'and it is gone once the run ended');
    cleanup(world.root);
  });

  test('the URL is the site’s own address, github.io or the custom domain', () => {
    // The publish's own rule: a custom domain serves at its root, and the
    // default project site serves a path deeper. Only the owner is lowercased,
    // because that half is a hostname.
    for (const [site, expected] of [
      [{ repo: 'Owner/Home', publish: true, url: null }, 'https://owner.github.io/Home/settings'],
      [{ repo: 'owner/home', publish: true, url: 'https://tower.example.com/' }, 'https://tower.example.com/settings'],
    ]) {
      const world = mkPagesWorld(site, [['built', PUSHED]]);
      const { out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
      const page = world.openedPage();
      assert.ok(page && page.text.includes(`${expected}#token=${HANDOVER}`), `${expected} is what was opened, got: ${page ? page.text : out}`);
      assert.ok(!out.includes(HANDOVER), 'and no line of output carries the token');
      cleanup(world.root);
    }
  });

  test('WORKKIT_PAGES_TIMEOUT=1 and a publish Pages has not served yet: skipped after the first read, naming 1ms, the URL printed and nothing opened', () => {
    const world = mkPagesWorld(PUBLISHED, [['building', '']]);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: { WORKKIT_PAGES_TIMEOUT: '1' } });
    assert.strictEqual(code, 0, 'a wait that ran out is not a failure');
    assert.ok(out.includes('site: GitHub Pages has not served the publish after 1ms, so the token was not handed over; '), `it names what it waited for and the bound in ms, got: ${out}`);
    assert.strictEqual(pagesPolls(world).length, 1, `one read of the build: ${fmtCalls(pagesPolls(world))}`);
    assert.ok(out.includes(SETTINGS_URL), 'and the page to hand the token over on by hand');
    assert.ok(!out.includes('#token='), `with no fragment on that URL, got: ${out}`);
    assert.strictEqual(world.openerCalls().length, 0, 'nothing was opened');
    assert.strictEqual(world.openedPage(), undefined, 'and no page was written');
    cleanup(world.root);
  });

  test('a machine with no browser opener is the same named skip', () => {
    // `/usr/bin/open` is on every mac, so the machine without an opener is a
    // Linux one, sent looking for an `xdg-open` this world lacks. A Linux runner
    // keeps a real one on the base PATH, so the PATH is the world's own alone.
    const world = mkPagesWorld(PUBLISHED);
    removeStubTool(world.bin, 'xdg-open');
    const { code, out } = inNode(world, {
      ...HANDOVER_CALL, kit: { interactive: true, platform: 'linux' }, env: { PATH: world.bin },
    });
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /the token handover needs a browser opener/, `the skip names what is missing, got: ${out}`);
    assert.ok(out.includes(SETTINGS_URL), 'and where to do it instead');
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'api')), `no read was made at all: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('setup hands the token over right after the publish it belongs to', () => {
    // The call site, pinned: publishing is on, so the publish runs and the
    // handover follows it. `runCli` is a pipe, the shape the ship's own run has,
    // so the whole step lands here and its success line makes the order readable.
    const world = mkPagesWorld(PUBLISHED, [['built', PUSHED]]);
    const { kit, script } = mkSetupKit();
    const { code, out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    const published = out.indexOf('publish: ');
    const handed = out.indexOf('the browser now holds it');
    assert.notStrictEqual(published, -1, `the publish ran, got: ${out}`);
    assert.ok(handed > published, `and the handover came after it, got: ${out}`);
    assert.ok(!out.includes(HANDOVER), `no line of output carries the token, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    test(`${signal} once the step answered takes the page with it, and the run ends ${code}`, { skip: skipWithoutCaughtSignal() }, () => {
      // The page outlives the step by design (the browser reads it
      // asynchronously), so a Ctrl-C or a TERM at one of setup's later steps
      // has to remove it too.
      const world = mkPagesWorld(PUBLISHED, [['built', PUSHED]]);
      const res = inNode(world, { ...HANDOVER_CALL, env: WAIT_60, thenSignal: signal });
      assert.strictEqual(res.code, code, `the signal is not swallowed: 128 plus its number, got: ${res.said}`);
      assert.notStrictEqual(world.openedPage(), undefined, 'the page was written and opened before the signal');
      assert.deepStrictEqual(world.tmpFiles(), [], 'and it is gone after it');
      cleanup(world.root);
    });
  }

  // The page lingers for the run's last seconds; a signal then must not wait them out.
  const htmlLeft = (world) => world.tmpFiles().some((f) => f.endsWith('.html'));
  const SETUP_DONE = 'Setup is idempotent: re-run it any time.';

  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    test(`${signal} in setup's last seconds, its closing line printed and the page lingering, removes it at once, and the run ends ${code}`, { skip: skipWithoutCaughtSignal() }, async (t) => {
      // A command under a logged one runs in place, so the signal reaches the
      // process that holds the page, as a Ctrl-C at the terminal does.
      const world = mkPagesWorld(PUBLISHED, [['built', PUSHED]]);
      const { kit, script } = mkSetupKit();
      const run = start(process.execPath, [script, 'setup'], {
        cwd: world.root, env: { ...world.env, WORKKIT_COMMAND_LOG: path.join(world.root, 'outer-raw.log') },
      });
      let end;
      try {
        await t.waitFor(() => assert.ok(run.stdout().includes(SETUP_DONE) && htmlLeft(world), `setup's closing line printed with the page still on disk, got: ${run.output()}`), { timeout: SPAWN_TIMEOUT });
        process.kill(run.pid, signal);
        end = await run.done;
      } finally {
        await run.end('SIGKILL');
      }
      assert.strictEqual(end.status, code, `the signal ends the run ${code}, got: status ${end.status}, signal ${end.signal}: ${run.output()}`);
      assert.deepStrictEqual(world.tmpFiles(), [], 'and the page is gone');
      cleanup(world.root); cleanup(kit);
    });
  }

  test('a publish that did not finish holds the handover back', () => {
    // A token handed to a publish that failed is a token handed to whatever
    // Pages was already serving. Setup goes on past a failed publish, so the
    // step reads what it did off the publish's exit code.
    const world = mkPagesWorld(PUBLISHED);
    const { kit, script } = mkKit('owner/kit');
    fs.writeFileSync(path.join(kit, 'workflow', 'publish.js'), "process.stderr.write('publish: this one broke\\n');\nprocess.exit(1);\n");
    const { code, said } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'setup still finishes');
    assert.match(said, /site: the publish did not finish/, `the publish named its own failure, got: ${said}`);
    assert.match(said, /the token handover waits for a publish that finished/, `and the handover says what it waits for, got: ${said}`);
    assert.strictEqual(pagesPolls(world).length, 0, `Pages was never polled: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root); cleanup(kit);
  });

  test('workkit publish with a word it does not know ends with 2 and the usage line alone', () => {
    const world = mkPagesWorld(PUBLISHED);
    const { code, said } = runCli(world, ['publish', 'now']);
    assert.deepStrictEqual([code, said.trim()], [2, 'usage: workkit publish [--quiet]']);
    cleanup(world.root);
  });

  test('three empty reads end the wait, with both causes named', () => {
    // Two things read as nothing: a repo whose Pages step was refused (its
    // `pages/builds/latest` 404s for ever) and a fired bound on the read. The
    // line states the condition and names both rather than diagnosing one of
    // them as fact.
    const world = mkPagesWorld(PUBLISHED, []);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(`three reads of owner/home's latest Pages build came back with nothing, so the token was not handed over: ${RETURNED_NOTHING}; Pages may be off`), `it says what happened, never a cause gh did not give, got: ${out}`);
    assert.ok(out.includes('Pages may be off (https://github.com/owner/home/settings/pages) or unreachable'), 'and names both causes, neither as the answer');
    assert.ok(out.includes(SETTINGS_URL), 'with the by-hand URL beside them');
    assert.strictEqual(pagesPolls(world).length, 3, `the read got three tries: ${fmtCalls(pagesPolls(world))}`);
    assert.strictEqual(world.openerCalls().length, 0, 'and nothing was opened');
    cleanup(world.root);
  });

  test('a gh-pages head gh cannot read is a named skip ending on gh\'s reason, and Pages is never polled', () => {
    const world = mkWorld({ authToken: HANDOVER, pagesRefFails: NOT_FOUND });
    seedSettings(world, PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(`site: owner/home's gh-pages head could not be read, so there is no publish to wait for: ${NOT_FOUND}; open ${SETTINGS_URL} and paste \`gh auth token\` on its Settings page`), `gh's reason before the fix, got: ${out}`);
    assert.strictEqual(pagesPolls(world).length, 0, `Pages was never polled: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(world.openerCalls().length, 0, 'and nothing was opened');
    cleanup(world.root);
  });

  test('a gh-pages head read that succeeds with nothing says it returned nothing, never a cause gh did not give', () => {
    const world = mkWorld({ authToken: HANDOVER });
    seedSettings(world, PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(`site: owner/home's gh-pages head could not be read, so there is no publish to wait for: ${RETURNED_NOTHING}; open ${SETTINGS_URL}`), `the empty answer named as such, got: ${out}`);
    assert.strictEqual(pagesPolls(world).length, 0, `Pages was never polled: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('a gh-pages head read that never answers is a named skip ending on the bound it ran out', () => {
    const world = mkWorld({ authToken: HANDOVER, pagesRefHangs: true });
    seedSettings(world, PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: { ...WAIT_60, WORKKIT_GH_TIMEOUT: '1000' } });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(`site: owner/home's gh-pages head could not be read, so there is no publish to wait for: no answer within 1000 ms; open ${SETTINGS_URL}`), `the bound before the fix, got: ${out}`);
    assert.strictEqual(pagesPolls(world).length, 0, `Pages was never polled: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('three build reads gh refuses end the wait on gh\'s reason for the last one', () => {
    const world = mkWorld({ authToken: HANDOVER, pagesRef: PUSHED, pagesBuildsFails: NOT_FOUND });
    seedSettings(world, PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(`three reads of owner/home's latest Pages build came back with nothing, so the token was not handed over: ${NOT_FOUND}; Pages may be off`), `gh's reason before the causes, got: ${out}`);
    assert.strictEqual(world.openerCalls().length, 0, 'and nothing was opened');
    cleanup(world.root);
  });

  test('a `gh auth token` gh refuses is a named skip ending on gh\'s reason, and nothing is opened', () => {
    const world = mkWorld({ authTokenFails: NO_OAUTH, pagesRef: PUSHED, pagesBuilds: [['built', PUSHED]] });
    seedSettings(world, PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(`\`gh auth token\` gave no token, so there was none to hand over: ${NO_OAUTH}; run \`gh auth login\``), `gh's reason before the fix, got: ${out}`);
    assert.strictEqual(world.openerCalls().length, 0, 'nothing was opened');
    cleanup(world.root);
  });

  test('a site.url that cannot go in a URL is refused, never escaped', () => {
    // The site question takes whatever was typed at its word, so the address is
    // checked before it reaches a message or the redirect page's JS string. A
    // `#` is refused as well: a fragment of its own would swallow the token's.
    for (const url of ['tower.example.com/"onerror="x', 'tower.example.com/#board']) {
      const world = mkPagesWorld({ repo: 'owner/home', publish: true, url });
      const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
      assert.strictEqual(code, 0, 'exit 0');
      assert.ok(out.includes('cannot be put in a URL as it stands'), `${url} is refused, got: ${out}`);
      assert.strictEqual(world.openerCalls().length, 0, 'nothing was opened');
      assert.strictEqual(pagesPolls(world).length, 0, 'and Pages was never polled');
      cleanup(world.root);
    }
  });

  test('a login with no token to give is a named skip, and nothing is opened', () => {
    // The last ending of the step: the wait finished, and `gh auth token` came
    // back with nothing. `mkWorld` answers that read with silence by default,
    // which is the shape of a login that expired or was never made.
    const world = mkWorld({ pagesRef: PUSHED, pagesBuilds: [['built', PUSHED]] });
    seedSettings(world, PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(`\`gh auth token\` gave no token, so there was none to hand over: ${RETURNED_NOTHING};`), `the skip names what was missing, never a cause gh did not give, got: ${out}`);
    assert.ok(out.includes('run `gh auth login`'), 'with the command that makes one');
    assert.ok(out.includes(SETTINGS_URL), 'and the Settings URL for the paste by hand');
    assert.strictEqual(world.openerCalls().length, 0, 'nothing was opened');
    assert.strictEqual(world.openedPage(), undefined, 'and no page was written');
    cleanup(world.root);
  });

  test('a token that would need escaping is refused, never escaped', () => {
    // The same rule as the address: the fragment carries a gh token as it
    // stands, and a value outside that shape is a mangled or refused login,
    // never something to encode on a guess.
    const world = mkWorld({ authToken: 'gho_a/b', pagesRef: PUSHED, pagesBuilds: [['built', PUSHED]] });
    seedSettings(world, PUBLISHED);
    const { code, out } = inNode(world, { ...HANDOVER_CALL, env: WAIT_60 });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes('characters a URL fragment would have to escape'), `the shape is refused, got: ${out}`);
    assert.ok(out.includes(SETTINGS_URL), 'and the Settings URL is printed for the paste by hand');
    assert.strictEqual(world.openerCalls().length, 0, 'nothing was opened');
    assert.ok(!out.includes('gho_a/b'), 'the value itself is never printed');
    cleanup(world.root);
  });
});
