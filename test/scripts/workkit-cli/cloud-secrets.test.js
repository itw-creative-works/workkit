// Tests for the Node `workkit` command's cloud brief secrets: `setup`'s wizard,
// the mint under a pty and its capture file, the mint as a secret step under a
// logged command, the forced re-mint (`setup --token`), and the automatic and
// report paths. The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, alive, readPid } = require('../../lib/harness');
const { readArgv, isCall, fmtCalls } = require('../../lib/argv-log');
const { stubToolJs, jsPath, RUN_JS } = require('../../lib/platform');
const {
  WORKFLOW_DIR, cleanup, recordCall, mkWorld, skipWithoutPty, runCli, seedSettings, inNode, mkKit, SLUG,
  HOME, mkHomeWorld, NO_OAUTH, setRefusal,
} = require('./helpers');
const { OFFLINE, RETURNED_NOTHING } = require('../../lib/gh-stub-answers');
const { STAYS } = require('../../lib/supervise');

// Fictional values with no vendor's prefix: a committed credential-shaped
// literal trips push protection for everyone who clones the repo. What is
// asserted is that the value went from the command that produced it to
// `gh secret set`'s stdin, and appeared nowhere else.
const MINTED = 'FAKEmintedTOKENvalue0123456789';
const LOGIN_TOKEN = 'gho_FAKEloginTOKENfakeLOGINtoken00';

// The mint runs under a pty with its whole screen teed to the terminal, so
// the CLI's own copy of the token is on stdout by design. What must never
// happen is a second copy: workkit printing the value on a line of its own.
// The CLI's lines are the pass-through; workkit's all open with a glyph.
const countOf = (text, needle) => text.split(needle).length - 1;
const workkitLines = (text) => text.split('\n').filter((l) => /^ {0,2}[✓·›⚠✖⏳] /.test(l)).join('\n');

// The kit's `interactive` answered yes, the answers on stdin: the terminal seam.
const AT_KIT = { interactive: true };

/** offerClaudeToken(kit, HOME, 'is not set') at the terminal seam, `input` its answers. */
const offer = (world, { input = '', env } = {}) => inNode(world, {
  file: 'workkit/secrets.js', fn: 'offerClaudeToken', args: [HOME, 'is not set'], kit: AT_KIT, input, env,
});

/** setup(kit, '--token') at the terminal seam. */
const setupToken = (world) => inNode(world, {
  file: 'workkit/setup.js', fn: 'setup', args: ['--token'], kit: AT_KIT,
});

describe('workkit setup: the cloud secrets', () => {
  test('a machine with no home repo is a named skip, and nothing is asked of GitHub', () => {
    const world = mkWorld({ secrets: [] });
    seedSettings(world, { repo: null, publish: false, url: null });
    const { kit, script } = mkKit(SLUG);
    const { code, out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /secrets: this machine names no home repo/, `it names the skip, got: ${out}`);
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret')), `and asks about no repo's secrets: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root); cleanup(kit);
  });

  test('the secrets go to the home repo, never to the checkout’s own', () => {
    const world = mkHomeWorld({ secrets: [], authToken: LOGIN_TOKEN });
    const { kit, script } = mkKit(SLUG);
    runCli(world, ['setup'], { script });
    const calls = world.ghCalls().filter((c) => c[0] === 'secret');
    assert.ok(calls.length > 0, `the secrets were asked about: ${fmtCalls(world.ghCalls())}`);
    assert.ok(calls.every((c) => c.includes(HOME)), `every call names the home repo: ${fmtCalls(calls)}`);
    assert.ok(!calls.some((c) => c.includes(SLUG)), `and none names this checkout's repo: ${fmtCalls(calls)}`);
    cleanup(world.root); cleanup(kit);
  });

  test('a listing that cannot be read is a skip, never a missing secret', () => {
    // The default gh prints nothing for `secret list`: an unauthenticated CLI,
    // a repo without Actions, no network. Reporting that as "not set" would
    // send a human to mint a token that is already there.
    const world = mkHomeWorld();
    const { kit, script } = mkKit(SLUG);
    const { out } = runCli(world, ['setup'], { script });
    assert.ok(out.includes(`secrets: ${HOME}'s secrets could not be read: ${RETURNED_NOTHING}`), `it says it could not read them, and why, got: ${out}`);
    assert.doesNotMatch(out, /is not set/, `and claims nothing about what is on the repo, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test("a listing gh refuses is a skip ending on gh's reason", () => {
    const world = mkHomeWorld({ secretsFails: OFFLINE });
    const { said } = inNode(world, { file: 'workkit/secrets.js', fn: 'secretsReport', args: ['doctor'] });
    assert.ok(said.includes(`secrets: ${HOME}'s secrets could not be read: ${OFFLINE}`), `gh's reason, got: ${said}`);
    assert.doesNotMatch(said, /is not set/, `and claims nothing about what is on the repo, got: ${said}`);
    cleanup(world.root);
  });

  test('WORKKIT_GH_TIMEOUT=5000 and a gh secret list that never answers: the listing is cut off, the skip ending on no answer within 5000 ms', () => {
    const world = mkHomeWorld();
    stubToolJs(world.bin, 'gh', `if (process.argv[2] === 'secret' && process.argv[3] === 'list') ${STAYS};`);
    const { said } = inNode(world, {
      file: 'workkit/secrets.js', fn: 'secretsReport', args: ['doctor'], env: { WORKKIT_GH_TIMEOUT: '5000' },
    });
    assert.ok(said.includes(`secrets: ${HOME}'s secrets could not be read: no answer within 5000 ms`), `the bound in ms, got: ${said}`);
    cleanup(world.root);
  });

  test('without a terminal, an absent Claude token gets the two commands, never a mint', () => {
    const world = mkHomeWorld({ secrets: [] });
    const { kit, script } = mkKit(SLUG);
    const { code, out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'it finishes rather than waiting for an answer');
    assert.ok(out.includes('claude setup-token'), `it hands over the mint, got: ${out}`);
    assert.ok(out.includes(`gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo ${HOME}`), 'and the command that pushes it');
    assert.ok(!world.claudeCalls().some((c) => isCall(c, 'setup-token')), `nothing was minted: ${fmtCalls(world.claudeCalls())}`);
    cleanup(world.root); cleanup(kit);
  });

  test('answered yes, the mint goes straight into the secret and workkit prints it nowhere', { skip: skipWithoutPty() }, () => {
    const world = mkWorld({ claudeToken: MINTED });
    const { out, err } = offer(world, { input: 'y\n' });
    const calls = world.ghCalls();
    assert.ok(calls.some((c) => isCall(c, 'secret', 'set', 'CLAUDE_CODE_OAUTH_TOKEN', '--repo', HOME)), `the secret is written on the named repo: ${fmtCalls(calls)}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), MINTED, 'and the value arrived on stdin: a pipe, not an argument');
    assert.ok(!calls.some((c) => c.includes(MINTED)), `the token is not an argument to anything: ${fmtCalls(calls)}`);
    assert.strictEqual(countOf(out + err, MINTED), 1, `it is on the terminal once: the CLI's own screen, and no copy of workkit's: ${out}${err}`);
    assert.ok(!workkitLines(out + err).includes(MINTED), `no line workkit printed carries it, got: ${workkitLines(out + err)}`);
    assert.ok(out.includes('is set on'), `the run says the secret is set, got: ${out}`);
    cleanup(world.root);
  });

  test('the default answer is no, and nothing is minted or written', { skip: skipWithoutPty() }, () => {
    const world = mkWorld({ claudeToken: MINTED });
    const { out } = offer(world, { input: '\n' });
    assert.match(out, /left as it is/, `an empty answer is a no, got: ${out}`);
    assert.ok(!world.claudeCalls().some((c) => isCall(c, 'setup-token')), 'nothing was minted');
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), undefined, 'and no secret was written');
    cleanup(world.root);
  });

  test("a mint gh refuses to write warns on gh's reason before the by-hand command", { skip: skipWithoutPty() }, () => {
    const world = mkWorld({ claudeToken: MINTED });
    const { said } = inNode(world, {
      file: 'workkit/secrets.js', fn: 'offerClaudeToken', args: [HOME, 'is not set'], kit: { ...AT_KIT, secrets: { claude: 'GITHUB_MINT' } }, input: 'y\n',
    });
    assert.ok(said.includes(`secrets: GITHUB_MINT could not be written to ${HOME}: ${setRefusal('GITHUB_MINT')}; run`), `gh's reason before the fix, got: ${said}`);
    assert.strictEqual(world.secretStdin('GITHUB_MINT'), undefined, 'and nothing was written');
    cleanup(world.root);
  });

  test('a mint that printed no token warns instead of writing an empty secret', { skip: skipWithoutPty() }, () => {
    // An empty `gh secret set` would overwrite a working token with nothing.
    const world = mkWorld();
    const { said } = offer(world, { input: 'y\n' });
    assert.match(said, /printed no token/, `it says what did not happen, got: ${said}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), undefined, 'and nothing was written');
    assert.deepStrictEqual(world.tmpFiles(), [], 'and the mint left no capture file behind');
    cleanup(world.root);
  });

  test('the token is found whatever shape the mint printed it in', { skip: skipWithoutPty() }, () => {
    // Two shapes the mint has been seen in: a bare opaque value on the last
    // line, and the same value wrapped in a terminal's color codes. Both must
    // reach the secret byte for byte: a stray escape in a pushed token is a
    // cloud brief that fails to authenticate a month later.
    const ESC = '\u001b';
    for (const [shape, printed] of [
      ['a bare opaque value', MINTED],
      ['a value wrapped in color codes', `${ESC}[1;32m${MINTED}${ESC}[0m`],
    ]) {
      const world = mkWorld({ claudeToken: printed });
      const { out, err } = offer(world, { input: 'y\n' });
      assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), MINTED, `${shape} arrives as the value alone`);
      assert.ok(!workkitLines(out + err).includes(MINTED), `and no line workkit printed carries it, got: ${workkitLines(out + err)}`);
      cleanup(world.root);
    }
  });

  test('a vendor-prefixed token wins over any other line in the output', () => {
    // The prefixed shape is what the mint prints today, so it is read first,
    // asserted on the extraction itself, because a literal long enough to look
    // like the real thing has no business in a committed file.
    const { extractToken } = require(path.join(WORKFLOW_DIR, 'workkit', 'secrets.js'));
    const screen = 'approve it in the browser\nsk-ant-EXAMPLE\nFAKEtrailingLINEthatIsLongEnough';
    assert.strictEqual(extractToken(screen), 'sk-ant-EXAMPLE', 'the prefixed match, not the trailing opaque line');
  });

  test('a token past eleven months is offered as a refresh; a fresh one is silent', () => {
    const stale = mkHomeWorld({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 400 }] });
    const staleKit = mkKit(SLUG);
    const staleOut = runCli(stale, ['setup'], { script: staleKit.script }).out;
    assert.match(staleOut, /CLAUDE_CODE_OAUTH_TOKEN was set 40\d days ago/, `it names the age, got: ${staleOut}`);
    assert.match(staleOut, /lives about a year/, 'and why that is worth a refresh');
    cleanup(stale.root); cleanup(staleKit.kit);

    const fresh = mkHomeWorld({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 10 }] });
    const freshKit = mkKit(SLUG);
    const freshOut = runCli(fresh, ['setup'], { script: freshKit.script }).out;
    assert.doesNotMatch(freshOut, /claude setup-token/, `a fresh token is not offered again, got: ${freshOut}`);
    assert.match(freshOut, /CLAUDE_CODE_OAUTH_TOKEN is set on/, 'it is reported as set, and nothing more');
    cleanup(fresh.root); cleanup(freshKit.kit);
  });

  test('the cross-repo token is set zero-click from the gh login, with no prompt at all', () => {
    // A piped run (no terminal to ask) still writes it, which is what "no
    // prompt" means here. The name contains `GITHUB_`, which the stub refuses
    // only as a prefix the way the live API does, so a write that lands proves
    // the name is a legal one.
    const world = mkHomeWorld({ secrets: [], authToken: LOGIN_TOKEN });
    const { kit, script } = mkKit(SLUG);
    const { out } = runCli(world, ['setup'], { script });
    const calls = world.ghCalls();
    assert.ok(calls.some((c) => isCall(c, 'auth', 'token')), `the login's own token is read: ${fmtCalls(calls)}`);
    assert.ok(calls.some((c) => isCall(c, 'secret', 'set', 'WORKKIT_GITHUB_TOKEN', '--repo', HOME)), `and pushed to the home repo: ${fmtCalls(calls)}`);
    assert.strictEqual(world.secretStdin('WORKKIT_GITHUB_TOKEN'), LOGIN_TOKEN, 'through stdin');
    assert.ok(!out.includes(LOGIN_TOKEN), `and never printed, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('only a name that STARTS with GITHUB_ is refused: the shipped one is accepted', () => {
    // The secret's name rests on GitHub's actual rule, so it is asserted
    // against a stub that enforces that rule rather than against a comment: the
    // same push, twice, differing only in the secret's name.
    const world = mkHomeWorld({ authToken: LOGIN_TOKEN });
    const push = (kit) => inNode(world, {
      file: 'workkit/secrets.js', fn: 'pushHomeToken', args: [HOME], kit,
    });
    const refused = push({ secrets: { home: 'GITHUB_TOKEN' } });
    assert.ok(refused.said.includes(`GITHUB_TOKEN could not be written to ${HOME}: ${setRefusal('GITHUB_TOKEN')}; run`), `a leading GITHUB_ is refused, on gh's reason before the fix: ${refused.said}`);
    assert.strictEqual(world.secretStdin('GITHUB_TOKEN'), undefined, 'and nothing was written under it');

    const shipped = push({});
    assert.match(shipped.said, /WORKKIT_GITHUB_TOKEN is set on/, `a name that merely contains it lands: ${shipped.said}`);
    assert.strictEqual(world.secretStdin('WORKKIT_GITHUB_TOKEN'), LOGIN_TOKEN, 'with the value on stdin');
    cleanup(world.root);
  });

  test('a `gh auth token` gh refuses leaves the token unset, on a line ending on gh\'s reason before the fix', () => {
    const world = mkHomeWorld({ authTokenFails: NO_OAUTH });
    const { said } = inNode(world, { file: 'workkit/secrets.js', fn: 'pushHomeToken', args: [HOME] });
    assert.ok(said.includes(`secrets: WORKKIT_GITHUB_TOKEN is not set on ${HOME} and \`gh auth token\` gave no token: ${NO_OAUTH}; run \`gh auth login\``), `gh's reason before the fix, got: ${said}`);
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'set')), `and nothing was written: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('a `gh auth token` that succeeds with nothing says it returned nothing, never a cause gh did not give', () => {
    const world = mkHomeWorld();
    const { said } = inNode(world, { file: 'workkit/secrets.js', fn: 'pushHomeToken', args: [HOME] });
    assert.ok(said.includes(`secrets: WORKKIT_GITHUB_TOKEN is not set on ${HOME} and \`gh auth token\` gave no token: ${RETURNED_NOTHING}; run \`gh auth login\``), `the empty answer named as such, got: ${said}`);
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'set')), `and nothing was written: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('a cross-repo token already on the repo is left exactly as it is', () => {
    const world = mkHomeWorld({
      secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }, { name: 'WORKKIT_GITHUB_TOKEN', days: 900 }],
      authToken: LOGIN_TOKEN,
    });
    const { kit, script } = mkKit(SLUG);
    const { out } = runCli(world, ['setup'], { script });
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'set')), `no secret is rewritten: ${fmtCalls(world.ghCalls())}`);
    assert.doesNotMatch(out, /went from the mint|from this machine's gh login/, `and a set-up machine acts on nothing, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });
});

describe('workkit: the mint runs under a pty, and its capture file (issue #174)', () => {
  /** A machine whose home repo already carries a young Claude token. */
  const mkMintWorld = (opts = {}) => mkHomeWorld({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }], ...opts });

  test('the CLI’s whole screen reaches the terminal, and the capture file is gone by the end', { skip: skipWithoutPty() }, () => {
    // The CLI draws its entire screen on stdout, so a captured stdout would
    // leave a blank line where the paste prompt should be. Both halves of the
    // screen (the stub's stdout and its stderr) are asserted, because under the
    // pty both are the same terminal.
    const world = mkMintWorld({ claudeToken: MINTED });
    const { out } = setupToken(world);
    assert.ok(out.includes('Paste the authorization code here:'), `the prompt the CLI draws on stdout arrives, got: ${out}`);
    assert.ok(out.includes('Opening your browser to approve this token'), `and everything else it draws, got: ${out}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), MINTED, 'while the token is still caught and pushed on stdin');
    assert.deepStrictEqual(world.tmpFiles(), [], 'and TMPDIR holds nothing afterwards');
    cleanup(world.root);
  });

  test('a mint that did not finish is named with its exit status, and leaves no capture behind', { skip: skipWithoutPty() }, () => {
    // The interrupt path in the shape a test can produce: the CLI ends without
    // printing a token, its status crosses the pty wrapper, and the run says so
    // rather than writing an empty secret.
    const world = mkMintWorld({ mintExit: 3 });
    const { said } = setupToken(world);
    assert.match(said, /did not finish \(exit 3\)/, `the child's own status is reported, got: ${said}`);
    assert.ok(said.includes(`gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo ${HOME}`), 'with the command that does it by hand');
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), undefined, 'and nothing was written');
    assert.deepStrictEqual(world.tmpFiles(), [], 'and TMPDIR holds nothing afterwards');
    cleanup(world.root);
  });

  test('a machine with neither pty runner is a named skip with the two commands, and asks nothing', () => {
    // PATH is the world's own shims alone: this machine has a `script` (and
    // maybe `expect`), and the run that has neither cannot be staged any other
    // way. The claude stub is in that same directory, so the check that fires
    // is the one being tested.
    const world = mkHomeWorld({ secrets: [], claudeToken: MINTED });
    const { code, out } = offer(world, { input: 'y\n', env: { PATH: world.bin } });
    assert.strictEqual(code, 0, 'exit 0: a machine that cannot mint is not a failed run');
    assert.match(out, /needs `expect` or `script`/, `it names both runners it is missing (#187), got: ${out}`);
    assert.ok(out.includes('claude setup-token'), 'and hands over the mint');
    assert.ok(out.includes(`gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo ${HOME}`), 'and the command that pushes it');
    assert.doesNotMatch(out, /\[y\/N\]/, `the question is not even put, got: ${out}`);
    assert.ok(!world.claudeCalls().some((c) => isCall(c, 'setup-token')), `nothing was minted: ${fmtCalls(world.claudeCalls())}`);
    cleanup(world.root);
  });

  test('a GNU/util-linux `script` is spoken in its own syntax, and its -e carries the status back', () => {
    // The other `script` takes the command elsewhere, and only its `-e` returns
    // the child's status, or a mint that never ran reads as a success. This
    // machine speaks BSD, so GNU is pinned against a stub shaped like the real
    // utility (it answers `--version`, which BSD's refuses).
    const gnuScript = (world) => {
      const logFile = path.join(world.root, 'script-argv.log');
      // The command string is the kit's words joined by one space, so its words are the string split on one.
      stubToolJs(world.bin, 'script', [
        "const fs = require('fs');",
        recordCall(logFile),
        'const args = process.argv.slice(2);',
        'const answer = () => {',
        "  if (args[0] === '--version') { process.stdout.write('script from util-linux 2.38\\n'); return 0; }",
        "  let status = false; let command = ''; let file = '';",
        '  while (args.length) {',
        '    const arg = args.shift();',
        "    if (arg === '-e') status = true;",
        "    else if (arg === '-c') command = args.shift();",
        "    else if (arg !== '-q') file = arg;",
        '  }',
        `  const { spawnSync } = require(${jsPath(RUN_JS)});`,
        // Both streams into the one capture file, in the order they came, as `2>&1 | tee` leaves it.
        "  const fd = fs.openSync(file, 'w');",
        "  const [program, ...rest] = command.split(' ');",
        "  const res = spawnSync(program, rest, { stdio: ['inherit', fd, fd] });",
        '  fs.closeSync(fd);',
        '  process.stdout.write(fs.readFileSync(file));',
        '  return status ? (res.status === null ? 1 : res.status) : 0;',
        '};',
        'process.exitCode = answer();',
      ].join('\n'));
      return () => readArgv(logFile);
    };

    const world = mkMintWorld({ claudeToken: MINTED });
    const calls = gnuScript(world);
    const { out } = setupToken(world);
    assert.ok(calls().some((c) => c.includes('-c') && c.includes('claude setup-token')), `the command is passed the way GNU takes it: ${fmtCalls(calls())}`);
    assert.ok(calls().some((c) => c.includes('-e')), `with the flag that returns the child's status: ${fmtCalls(calls())}`);
    assert.ok(out.includes('Paste the authorization code here:'), `the screen still reaches the terminal, got: ${out}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), MINTED, 'and the token is caught and pushed on stdin');
    assert.deepStrictEqual(world.tmpFiles(), [], 'with no capture file left behind');
    cleanup(world.root);

    const failed = mkMintWorld({ mintExit: 3 });
    gnuScript(failed);
    const failedOut = setupToken(failed).said;
    assert.match(failedOut, /did not finish \(exit 3\)/, `a mint that did not finish is seen through it, got: ${failedOut}`);
    assert.strictEqual(failed.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), undefined, 'and nothing was written');
    cleanup(failed.root);
  });

  test('a BSD `script` is handed the capture file and the command word by word, and its -e carries the status back', () => {
    // BSD's `script` refuses `--version` and takes the file, then the command's
    // own words; the Mac's real one answers only on a Mac, so a stand-in shaped
    // like it holds the form on every machine.
    const bsdScript = (world) => {
      const logFile = path.join(world.root, 'script-argv.log');
      stubToolJs(world.bin, 'script', [
        "const fs = require('fs');",
        recordCall(logFile),
        'const args = process.argv.slice(2);',
        "if (args[0] === '--version') { process.stderr.write('script: illegal option -- -\\n'); process.exit(1); }",
        'let status = false;',
        "while (args[0] === '-q' || args[0] === '-e') { if (args.shift() === '-e') status = true; }",
        'const [file, command, ...rest] = args;',
        `const { spawnSync } = require(${jsPath(RUN_JS)});`,
        "const res = spawnSync(command, rest, { stdio: ['inherit', 'pipe', 'pipe'], encoding: 'utf8' });",
        "const screen = `${res.stdout || ''}${res.stderr || ''}`;",
        'fs.appendFileSync(file, screen);',
        'process.stdout.write(screen);',
        'process.exit(status ? (res.status === null ? 1 : res.status) : 0);',
      ].join('\n'));
      return () => readArgv(logFile);
    };
    const minted = (c) => c.length >= 5 && c.slice(-2).join(' ') === 'claude setup-token' && !c.includes('-c');

    const world = mkHomeWorld({ secrets: [], claudeToken: MINTED });
    const calls = bsdScript(world);
    const { out } = offer(world, { input: 'y\n' });
    assert.ok(calls().some(minted), `the capture file, then claude and setup-token as two words: ${fmtCalls(calls())}`);
    assert.ok(calls().some((c) => minted(c) && c.includes('-e')), `with the flag that returns the child's status: ${fmtCalls(calls())}`);
    assert.ok(out.includes('Paste the authorization code here:'), `the screen still reaches the terminal, got: ${out}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), MINTED, 'and the token is caught and pushed on stdin');
    assert.deepStrictEqual(world.tmpFiles(), [], 'with no capture file left behind');
    cleanup(world.root);

    const failed = mkHomeWorld({ secrets: [], mintExit: 3 });
    bsdScript(failed);
    const failedSaid = offer(failed, { input: 'y\n' }).said;
    assert.match(failedSaid, /did not finish \(exit 3\)/, `a mint that did not finish is seen through it, got: ${failedSaid}`);
    assert.strictEqual(failed.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), undefined, 'and nothing was written');
    cleanup(failed.root);
  });
});

describe('workkit: the mint as a secret step under a logged command', () => {
  const NOTE = 'workkit: the token mint (claude setup-token) ran on the terminal and is not in this log\n';
  const SKIPPED = 'the token mint (claude setup-token): skipped; this command\'s output is not on a terminal';

  /** A scratch raw log already holding one line of its command's own. */
  const rawLog = (world) => {
    const raw = path.join(world.root, 'raw.log');
    fs.writeFileSync(raw, 'before\n');
    return raw;
  };

  test('with a terminal device the mint draws its screen there, and the raw log gains the note line and no part of the token', { skip: skipWithoutPty() }, () => {
    const world = mkWorld({ claudeToken: MINTED });
    const raw = rawLog(world);
    const device = path.join(world.root, 'tty');
    fs.writeFileSync(device, '');
    const { out, err } = offer(world, { input: 'y\n', env: { WORKKIT_COMMAND_LOG: raw, WORKKIT_COMMAND_TERMINAL: device } });
    const shown = fs.readFileSync(device, 'utf8');
    assert.ok(shown.includes('Paste the authorization code here:'), `the mint's screen is on the device, got: ${JSON.stringify(shown)}`);
    assert.ok(!`${out}${err}`.includes('Paste the authorization code here:'), `and not on the call's own streams, got: ${out}${err}`);
    assert.strictEqual(fs.readFileSync(raw, 'utf8'), `before\n${NOTE}`, 'the raw log: its own line, then the note, and no part of the token');
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), MINTED, 'while the token is still caught and pushed on stdin');
    assert.deepStrictEqual(world.tmpFiles(), [], 'with no capture file left behind');
    cleanup(world.root);
  });

  test('with WORKKIT_COMMAND_LOG set and no WORKKIT_COMMAND_MARKS, so nothing reads the marks, the mint is skipped with its line, and claude is never started', { skip: skipWithoutPty() }, () => {
    const world = mkWorld({ claudeToken: MINTED });
    const raw = rawLog(world);
    const { code, out, err } = offer(world, { input: 'y\n', env: { WORKKIT_COMMAND_LOG: raw } });
    assert.strictEqual(code, 0, `a skipped mint is not a failed run, got: ${out}${err}`);
    const outLines = out.split('\n').filter((l) => l.trim());
    assert.ok((outLines[outLines.length - 1] || '').endsWith(SKIPPED), `the skip line is the last thing said on stdout, got: ${out}`);
    assert.doesNotMatch(err, /did not finish|secrets:/, `and nothing follows it on stderr: no did-not-finish line, no secrets warning, got: ${err}`);
    assert.ok(!world.claudeCalls().some((c) => isCall(c, 'setup-token')), `claude was never started: ${fmtCalls(world.claudeCalls())}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), undefined, 'and no secret was written');
    assert.strictEqual(fs.readFileSync(raw, 'utf8'), 'before\n', 'and the raw log is untouched');
    assert.deepStrictEqual(world.tmpFiles(), [], 'with no capture file left behind');
    cleanup(world.root);
  });
});

describe('workkit setup --token: the forced re-mint (issue #174)', () => {
  test('a young secret is re-minted anyway: the flag IS the yes', { skip: skipWithoutPty() }, () => {
    // A token that goes bad while young (a lapsed subscription) is the case the
    // age check cannot see. The terminal is the one thing this harness cannot
    // hand a run, so `interactive` answers yes; the flag, the parsing and the
    // step are the real thing.
    const world = mkHomeWorld({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }], claudeToken: MINTED });
    const { out, err } = setupToken(world);
    const calls = world.ghCalls();
    assert.ok(world.claudeCalls().some((c) => isCall(c, 'setup-token')), `the mint ran without being asked: ${fmtCalls(world.claudeCalls())}`);
    assert.ok(calls.some((c) => isCall(c, 'secret', 'set', 'CLAUDE_CODE_OAUTH_TOKEN', '--repo', HOME)), `and the secret is written on the home repo: ${fmtCalls(calls)}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), MINTED, 'through stdin: a pipe, not an argument');
    assert.ok(!workkitLines(out + err).includes(MINTED), `and no line workkit printed carries it, got: ${workkitLines(out + err)}`);
    assert.doesNotMatch(out, /\[y\/N\]/, `no question is put, got: ${out}`);
    cleanup(world.root);
  });

  test('it runs the token step and nothing else of setup', () => {
    const world = mkHomeWorld({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }], claudeToken: MINTED });
    const { out } = setupToken(world);
    assert.ok(!world.claudeCalls().some((c) => isCall(c, 'plugin', 'install')), 'no plugin install');
    assert.ok(!fs.existsSync(world.link), 'no symlink written');
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'set', 'WORKKIT_GITHUB_TOKEN', '--repo', HOME)), 'and the other secret is left alone');
    for (const title of ['This machine', 'Home repo', 'Dashboard site', 'This repo']) {
      assert.ok(!out.includes(title), `no "${title}" section, got: ${out}`);
    }
    cleanup(world.root);
  });

  test('without a terminal it hands over the two commands and mints nothing', () => {
    const world = mkHomeWorld({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }], claudeToken: MINTED });
    const { kit, script } = mkKit(SLUG);
    const { code, out } = runCli(world, ['setup', '--token'], { script });
    assert.strictEqual(code, 0, 'it finishes rather than waiting for an approval nobody can give');
    assert.ok(out.includes('claude setup-token'), `it hands over the mint, got: ${out}`);
    assert.ok(out.includes(`gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo ${HOME}`), 'and the command that pushes it');
    assert.ok(!world.claudeCalls().some((c) => isCall(c, 'setup-token')), `nothing was minted: ${fmtCalls(world.claudeCalls())}`);
    assert.strictEqual(world.secretStdin('CLAUDE_CODE_OAUTH_TOKEN'), undefined, 'and no secret was written');
    cleanup(world.root); cleanup(kit);
  });

  test('a machine with no claude CLI is a named skip, not a failure', () => {
    const world = mkHomeWorld({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }], claude: false });
    const { code, out } = setupToken(world);
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /needs the claude CLI/, `it names the skip, got: ${out}`);
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'set')), `and writes nothing: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('setup refuses an option it does not know, and the map names this one', () => {
    const world = mkWorld();
    const { code, err } = runCli(world, ['setup', '--everything']);
    assert.strictEqual(code, 1, 'exit 1');
    assert.ok(err.includes('unknown option'), `says so, got: ${err}`);
    assert.ok(runCli(world, ['help']).out.includes('setup --token'), 'and help lists the flag it does know');
    cleanup(world.root);
  });
});

describe('workkit: the cloud secrets in the automatic and the report paths', () => {
  test('update --auto warns about each missing value and prompts for none', () => {
    const world = mkHomeWorld({ secrets: [], authToken: LOGIN_TOKEN, claudeToken: MINTED, binOnPath: true });
    const { kit, script } = mkKit(SLUG);
    const { code, said } = runCli(world, ['update', '--auto'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    for (const name of ['CLAUDE_CODE_OAUTH_TOKEN', 'WORKKIT_GITHUB_TOKEN']) {
      assert.match(said, new RegExp(`secrets: ${name} is not set on ${HOME}; run \`workkit setup\``), `one line for ${name}, got: ${said}`);
    }
    assert.ok(!world.claudeCalls().some((c) => isCall(c, 'setup-token')), 'the automatic path mints nothing');
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'set')), `and writes nothing: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root); cleanup(kit);
  });

  test('a listing that never answers is bounded, and the bound is a quiet skip', () => {
    // A captive portal answers the handshake and never the request. The daily
    // path runs this at session start, so an unbounded read would hold the
    // session open for as long as the portal felt like it. The recorded pid is
    // the stand-in itself, the process that waits and the one the bound must signal.
    const world = mkHomeWorld({ binOnPath: true });
    const pidFile = path.join(world.root, 'gh.pid');
    stubToolJs(world.bin, 'gh', [
      "if (process.argv[2] === 'secret' && process.argv[3] === 'list') {",
      `  require('fs').writeFileSync(${JSON.stringify(pidFile)}, \`\${process.pid}\\n\`);`,
      '  setTimeout(() => {}, 60000);',
      '}',
    ].join('\n'));
    // Five seconds: under a full parallel wave the stand-in's node can take past
    // two to start, and a bound that lands before the pid is written proves nothing.
    world.env.WORKKIT_GH_TIMEOUT = '5000';
    const { kit, script } = mkKit(SLUG);
    const { code, out } = runCli(world, ['update', '--auto'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    const pid = readPid(pidFile);
    // On Windows a stand-in whose node path holds a space starts through Git
    // Bash's sh, so the process the bound ends is not the node that wrote its
    // pid; there the exit code and runCli's own no-timeout assert are the proof.
    if (process.platform !== 'win32') assert.ok(!alive(pid), `the read is bounded rather than waited out: the listing ${pid} was ended`);
    assert.doesNotMatch(out, /secrets:/, `and the quiet path stays quiet about it, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('WORKKIT_GH_TIMEOUT unset is the default bound: the listing reads and says its two lines', () => {
    const SAID = [
      `  ⚠ secrets: CLAUDE_CODE_OAUTH_TOKEN is not set on ${HOME}; run \`workkit setup\``,
      `  ⚠ secrets: WORKKIT_GITHUB_TOKEN is not set on ${HOME}; run \`workkit setup\``,
    ];
    const world = mkHomeWorld({ secrets: [], authToken: LOGIN_TOKEN, claudeToken: MINTED, binOnPath: true });
    delete world.env.WORKKIT_GH_TIMEOUT;
    const { kit, script } = mkKit(SLUG);
    const { code, said } = runCli(world, ['update', '--auto'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(said.split('\n').filter((l) => l.includes('secrets:')), SAID, `the two lines, got: ${said}`);
    cleanup(world.root); cleanup(kit);
  });

  test('a WORKKIT_GH_TIMEOUT of 0 or abc: the command stops at its start with the refusal line alone, no stack, exit 1, gh never asked for the secrets', () => {
    for (const value of ['0', 'abc']) {
      const world = mkHomeWorld({ secrets: [], authToken: LOGIN_TOKEN, claudeToken: MINTED, binOnPath: true });
      world.env.WORKKIT_GH_TIMEOUT = value;
      const { kit, script } = mkKit(SLUG);
      const { code, said } = runCli(world, ['update', '--auto'], { script });
      assert.strictEqual(code, 1, `${value}: exit 1, got: ${said}`);
      assert.match(said, new RegExp(`^.*WORKKIT_GH_TIMEOUT must be a positive whole number of milliseconds, got ${value}\\n$`), `${value}: the one line and no stack, got: ${said}`);
      assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'list')), `${value}: no secret listing: ${fmtCalls(world.ghCalls())}`);
      cleanup(world.root); cleanup(kit);
    }
  });

  test('update --auto says nothing about secrets that are set and fresh', () => {
    const world = mkHomeWorld({
      secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }, { name: 'WORKKIT_GITHUB_TOKEN', days: 3 }],
      binOnPath: true,
    });
    const { kit, script } = mkKit(SLUG);
    const { out } = runCli(world, ['update', '--auto'], { script });
    assert.doesNotMatch(out, /secrets:/, `a session start hears nothing, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('update in a cloud session lists no secrets and says the step is not applicable', () => {
    // A gh login with an account, so the git identity step sets the identity and the run exits 0.
    const world = mkHomeWorld({
      secrets: [], authToken: LOGIN_TOKEN, binOnPath: true, login: 'octocat',
    });
    world.env.CLAUDE_CODE_REMOTE = 'true';
    const { kit, script } = mkKit(SLUG);
    const { code, out } = runCli(world, ['update'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!world.ghCalls().some((c) => isCall(c, 'secret', 'list')), `no secret listing is asked for: ${fmtCalls(world.ghCalls())}`);
    assert.ok(out.includes('secrets: not applicable in a cloud session'), `the not-applicable line prints, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('doctor reports one line per value, and counts what needs attention', () => {
    const world = mkHomeWorld({
      pluginInstalled: true,
      binOnPath: true,
      secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 400 }, { name: 'WORKKIT_GITHUB_TOKEN', days: 5 }],
    });
    const { kit, script } = mkKit(SLUG);
    const { out, err, said } = runCli(world, ['doctor'], { script });
    // The level is the stream: a warning is on stderr, and an ordinary report
    // line is on stdout.
    assert.match(err, new RegExp(`CLAUDE_CODE_OAUTH_TOKEN on ${HOME} was set 40\\d days ago`), `the old one is a warning with its age, got: ${err}`);
    assert.match(out, new RegExp(`WORKKIT_GITHUB_TOKEN is set on ${HOME} \\(5 days ago\\)`), `the fresh one is a plain report line, got: ${out}`);
    assert.match(said, /item\(s\) need attention/, 'the stale token is counted');
    cleanup(world.root); cleanup(kit);
  });
});
