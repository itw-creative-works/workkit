// Tests for jobs/morning/brief/brief-payload.js, the payload the 9am job hands
// to Claude: what is printed, the instruction and the script run whole.
// The shared prologue (fixture worlds, composer seam) is ./helpers.js.

const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, SPAWN_TIMEOUT } = require('../../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, homeEnv, shellPath,
} = require('../../lib/platform');
const {
  SCRIPT, INSTRUCTION, cleanup, ccFixture,
} = require('./helpers');

describe('jobs/brief-payload: what is printed', () => {
  test('the instruction describes the new keys and gives each one a section', () => {
    assert.match(INSTRUCTION, /`nextUp` is the same board asked one question further/, 'the payload description explains nextUp');
    assert.match(INSTRUCTION, /`qa` is built and verified and waiting on the\nowner's check/, 'the payload description explains qa (#135)');
    assert.match(INSTRUCTION, /^WAITING ON YOUR CHECK: every issue in `qa`/m, 'and the response shape has its section');
    assert.match(INSTRUCTION, /`complete` is that check PASSED/, 'the payload description explains complete (#196)');
    assert.match(INSTRUCTION, /^READY TO SHIP: every issue in `complete`/m, 'and the response shape has its section too');
    assert.match(INSTRUCTION, /`findings` is the newest daily summary/, 'and the findings');
    assert.match(INSTRUCTION, /`week` is the weekly rollup, which rides on Mondays/, 'and when the week rides');
    assert.match(INSTRUCTION, /^WORK ON THIS NEXT: `nextUp`/m, 'the response shape has its ranked list');
    assert.match(INSTRUCTION, /waits on/, 'and the digest is told to say what an item waits on (#103)');
    assert.match(INSTRUCTION, /^YESTERDAY: one line/m, 'a line for what yesterday produced');
    assert.match(INSTRUCTION, /^THE WEEK: one line/m, 'and one for the week');
    // Each omit clause is looked for inside its own section: the instruction is
    // split at every labeled header, so a section that lost the clause fails
    // here instead of matching the next section's copy of it further down.
    const chunks = INSTRUCTION.split(/\n(?=[A-Z][A-Z' 0-9]+:)/);
    for (const section of ['READY TO SHIP', 'WAITING ON YOUR CHECK', 'WORK ON THIS NEXT', 'YESTERDAY', 'THE WEEK']) {
      const chunk = chunks.find((part) => part.startsWith(`${section}:`));
      assert.match(chunk, /Omit\s+the\s+section\s+entirely/, `${section} is omitted when there is nothing to say`);
    }
  });

  test('run as a script it prints a payload and exits 0', () => {
    // An empty HOME: the live machine's repos are none of this suite's business.
    // WORKKIT_CC_CHANGELOG points the news fetch at a fixture file, so the
    // script's one network read happens against the disk instead.
    const home = mkTmp('brief-payload-');
    const res = spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      env: homeEnv(home, { ...process.env, WORKKIT_CC_CHANGELOG: pathToFileURL(ccFixture(home)).href }),
    });
    cleanup(home);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.ok(res.stdout.startsWith(INSTRUCTION), 'stdout leads with the instruction');
    const parsed = JSON.parse(res.stdout.slice(INSTRUCTION.length).split('--- CC NEWS ---')[0]);
    assert.ok(typeof parsed.headline === 'string' && parsed.headline.length > 0, 'and carries a headline');
    assert.ok(Array.isArray(parsed.waiting), 'and the sections');
  });

  // The news reads the machine folder before the board, the CHANGELOG or a repo.
  // PATH is node's folder alone: Git's usr/bin, where cygpath lives, is left off.
  test('a WORKKIT_USER_DIR in the shell\'s spelling with no cygpath on PATH: the one line naming WORKKIT_USER_DIR and the fix, exit 1, no stack', {
    skip: !IS_WINDOWS && 'off Windows a machine folder is never handed to cygpath',
  }, () => {
    const home = mkTmp('brief-payload-');
    const folder = shellPath(path.join(home, '.workkit'));
    const res = spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      env: homeEnv(home, {
        ...process.env, PATH: NODE_DIR, WORKKIT_USER_DIR: folder, WORKKIT_CC_CHANGELOG: pathToFileURL(ccFixture(home)).href,
      }),
    });
    cleanup(home);
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.stdout}${res.stderr}`);
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.strictEqual(res.stderr, `workkit: cannot read WORKKIT_USER_DIR (${folder}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set WORKKIT_USER_DIR to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(res.stderr, /^ {4}at /m, `no stack line, got: ${res.stderr}`);
  });
});
