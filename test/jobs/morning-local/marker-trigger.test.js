// Tests for jobs/morning.js as this machine runs it: the cloud brief marker
// and the manual trigger.
// The shared prologue (world factory, job runner, notification waits) is ./helpers.js.

const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { skipWithoutModes, stubToolJs } = require('../../lib/platform');
const { recordArgvJs } = require('../../lib/argv-log');
const {
  INSTRUCTION, BRIEF_TITLE_PREFIX, cleanup, mkWorld, runJob, hangingGh, SHORT_BOUND, refusedWith,
} = require('./helpers');
const { OFFLINE, RETURNED_NOTHING } = require('../../lib/gh-stub-answers');

describe('jobs/morning (local)', () => {
  describe('jobs/morning (local): the cloud brief marker', () => {
    // A cloud runner whose token expired fails quietly, so the morning records
    // what is actually on the board and the session hook reads that one file.
    // This is the writer.

    test('the newest brief on the board is recorded, summaries ignored', () => {
      const world = mkWorld({
        home: 'owner/private-home',
        dispatch: true,
        // Newest first, the order the query asks for, and the newest post of all
        // is a summary, which is what the title filter is for.
        posted: [
          { title: 'daily: 2026-08-18' },
          { title: `${BRIEF_TITLE_PREFIX}2026-08-17` },
          { title: `${BRIEF_TITLE_PREFIX}2026-08-16` },
        ],
      });
      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);

      const marker = JSON.parse(world.marker());
      assert.strictEqual(marker.lastBrief, '2026-08-17', 'the newest brief-titled post, not the newest post');
      assert.match(marker.checkedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, `and when it was checked: ${marker.checkedAt}`);
      assert.match(world.log(), /marker: /, `the log says what was recorded: ${world.log()}`);
      // The file it was written as first is beside it, so what lands is a
      // rename, which takes the temp name with it.
      assert.ok(!fs.existsSync(`${world.markerFile}.tmp`), 'and nothing is left beside it');
      cleanup(world.root);
    });

    test('a read that fails leaves the marker exactly as it was', () => {
      // Never write a lie: an offline machine, a token that refuses, a `gh` that
      // is not there: none of them are evidence about the board, so the marker a
      // real read left behind stands.
      const world = mkWorld({ home: 'owner/private-home', dispatch: true, ghFails: true });
      const was = JSON.stringify({ lastBrief: '2026-08-01', checkedAt: '2026-08-01T09:00:00Z' });
      fs.writeFileSync(world.markerFile, was);

      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      assert.strictEqual(world.marker(), was, 'the marker is untouched');
      assert.ok(world.log().includes(`marker: the board on owner/private-home could not be read: ${OFFLINE}; the brief marker was left as it was`), `and the skip is named, ending on gh's reason: ${world.log()}`);
      cleanup(world.root);
    });

    test('a board read gh answers with nothing names that, never a cause gh did not give', () => {
      const world = mkWorld({ home: 'owner/private-home', dispatch: true });
      stubToolJs(world.localBin, 'gh', [
        'const argv = process.argv.slice(2);',
        recordArgvJs(JSON.stringify(world.ghLog), 'argv'),
        "const all = argv.join(' ');",
        "if (all.startsWith('secret list')) process.stdout.write('CLAUDE_CODE_OAUTH_TOKEN\\tUpdated 2026-07-01\\nWORKKIT_GITHUB_TOKEN\\tUpdated 2026-07-01\\n');",
        "else if (!all.startsWith('workflow run') && !all.includes('discussions(first')) process.stdout.write('{}');",
      ].join('\n'));
      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      assert.strictEqual(world.marker(), null, 'nothing is recorded');
      assert.ok(world.log().includes(`marker: the board on owner/private-home could not be read: ${RETURNED_NOTHING}; the brief marker was left as it was`), `the empty answer named as such: ${world.log()}`);
      cleanup(world.root);
    });

    test('WORKKIT_GH_TIMEOUT=1000 bounds the board read in ms: a read that never answers is cut off and named, the marker left as it was', () => {
      const world = mkWorld({ home: 'owner/private-home', dispatch: true });
      world.env.WORKKIT_GH_TIMEOUT = '1000';
      // Any other step that meets the hung read ends at the job's short bound.
      world.env.WORKKIT_JOB_TIMEOUT = SHORT_BOUND;
      hangingGh(world, '/discussions\\(first/');
      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      assert.strictEqual(world.marker(), null, 'nothing is recorded');
      assert.ok(world.log().includes('marker: the board on owner/private-home could not be read: no answer within 1000 ms; the brief marker was left as it was'), `the bound named in ms: ${world.log()}`);
      cleanup(world.root);
    });

    test('WORKKIT_GH_TIMEOUT=abc is refused by the morning\'s marker read: exit 1, the refusal line in its log and on stderr, no stack', () => {
      const world = mkWorld({ home: 'owner/private-home', dispatch: true });
      world.env.WORKKIT_GH_TIMEOUT = 'abc';
      const res = runJob(world);
      refusedWith(world, res, 'WORKKIT_GH_TIMEOUT must be a positive whole number of milliseconds, got abc');
      assert.strictEqual(world.marker(), null, 'nothing is recorded');
      cleanup(world.root);
    });

    test('a board carrying no brief at all writes nothing', () => {
      const world = mkWorld({
        home: 'owner/private-home', dispatch: true, posted: [{ title: 'daily: 2026-08-18' }],
      });
      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      assert.strictEqual(world.marker(), null, 'a board with no brief on it is not a date');
      cleanup(world.root);
    });

    test('a machine with no home repo records nothing, and says why', () => {
      const world = mkWorld({ home: null });
      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      assert.strictEqual(world.marker(), null, 'there is no board to read');
      assert.match(world.log(), /marker: no home repo/, `the log names the skip: ${world.log()}`);
      cleanup(world.root);
    });

    test('the marker is written whole over the one before it, nothing of the old left', () => {
      // An old marker longer than the new one: a write that did not replace the
      // file would leave its tail behind the new text.
      const world = mkWorld({ home: 'owner/private-home', dispatch: true, posted: [{ title: `${BRIEF_TITLE_PREFIX}2026-08-17` }] });
      fs.writeFileSync(world.markerFile, `${JSON.stringify({ lastBrief: '2026-08-01', checkedAt: '2026-08-01T09:00:00Z', note: 'x'.repeat(200) }, null, 2)}\n`);
      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      assert.match(world.marker(), /^\{\n {2}"lastBrief": "2026-08-17",\n {2}"checkedAt": "\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z"\n\}\n$/, 'the whole file is the new marker, in its one shape');
      cleanup(world.root);
    });

    test('a folder it cannot write leaves the old marker as it was, and says why in its line', { skip: skipWithoutModes('a read-only folder does not stop the write') }, () => {
      const was = JSON.stringify({ lastBrief: '2026-08-01', checkedAt: '2026-08-01T09:00:00Z' });
      const world = mkWorld({ home: 'owner/private-home', dispatch: true, posted: [{ title: `${BRIEF_TITLE_PREFIX}2026-08-17` }] });
      fs.writeFileSync(world.markerFile, was);
      fs.chmodSync(world.workflowHome, 0o555);
      try {
        const res = runJob(world);
        assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
        assert.strictEqual(world.marker(), was, 'the marker is untouched');
        assert.match(world.log(), /marker: .*could not be written.*2026-08-17/, 'the line names it');
      } finally {
        fs.chmodSync(world.workflowHome, 0o755);
      }
      cleanup(world.root);
    });

    test('a notice gh prints on stderr beside a good answer still records the date', () => {
      const world = mkWorld({ home: 'owner/private-home', dispatch: true });
      // The world's answers, with the update notice gh prints on stderr on the board read.
      const nodes = JSON.stringify([{ title: `${BRIEF_TITLE_PREFIX}2026-08-17`, createdAt: '2026-08-17T09:00:00Z', body: '' }]);
      stubToolJs(world.localBin, 'gh', [
        'const argv = process.argv.slice(2);',
        recordArgvJs(JSON.stringify(world.ghLog), 'argv'),
        "const all = argv.join(' ');",
        "if (all.startsWith('secret list')) {",
        "  process.stdout.write('CLAUDE_CODE_OAUTH_TOKEN\\tUpdated 2026-07-01\\nWORKKIT_GITHUB_TOKEN\\tUpdated 2026-07-01\\n');",
        "} else if (all.includes('discussions(first')) {",
        "  process.stderr.write('A new release of gh is available: 2.60.0 -> 2.61.0\\n');",
        `  process.stdout.write(JSON.stringify({ data: { repository: { discussions: { nodes: ${nodes} } } } }));`,
        "} else if (!all.startsWith('workflow run')) {",
        "  process.stdout.write('{}');",
        '}',
      ].join('\n'));
      const res = runJob(world);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      const marker = world.marker();
      assert.strictEqual(marker && JSON.parse(marker).lastBrief, '2026-08-17', `the date is recorded: ${world.log()}`);
      cleanup(world.root);
    });

    test('a message argument records nothing: the generic runner stays generic', () => {
      const world = mkWorld({
        home: 'owner/private-home', posted: [{ title: `${BRIEF_TITLE_PREFIX}2026-08-17` }],
      });
      runJob(world, ['hello']);
      assert.strictEqual(world.marker(), null, 'a prompt is not a morning');
      assert.doesNotMatch(world.log(), /marker:/, `and the step never ran: ${world.log()}`);
      cleanup(world.root);
    });
  });

  describe('jobs/morning (local): the manual trigger', () => {
    test('--now sends the same brief, not the flag as a message', () => {
      const world = mkWorld();
      const res = runJob(world, ['--now']);
      assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
      const message = world.calls()[0][1];
      assert.ok(message.startsWith(INSTRUCTION), 'the flag reaches the compose step: the payload the cloud sends');
      assert.ok(!message.includes('--now'), 'and is never mistaken for the message');
      cleanup(world.root);
    });

    test('--now marks its log block manual, in the same log file', () => {
      const world = mkWorld();
      runJob(world, ['--now']);
      const logText = world.log();
      assert.match(logText, /--- \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(manual\) ---/, `stamped manual, got: ${logText.slice(0, 120)}`);
      cleanup(world.root);
    });

    test('a scheduled run is not marked manual', () => {
      const world = mkWorld();
      runJob(world);
      assert.doesNotMatch(world.log(), /\(manual\)/, 'the 9am block reads as it always did');
      cleanup(world.root);
    });
  });
});
