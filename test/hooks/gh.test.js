// Tests for hooks/mods/gh.js, the one home of the gh reads the guards share:
// issueView(run, n, fields, { repo }) and buildingList(run, { repo }), over a
// recording `run`: the argv each builds, with and without --repo, and the answer
// handed back, gh's text on success, else no text and why.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, runResult } = require('../lib/mods-inputs');

const { OFFLINE, NO_ISSUE, RETURNED_NOTHING } = require('../lib/gh-stub-answers');

// A run that records each argv and answers `result`.
const recorder = (result = runResult({ stdout: '{"ok":true}\n' })) => {
  const calls = [];
  const answer = async (argv, init) => { calls.push({ argv: [...argv], init }); return result; };
  return { run: answer, calls };
};

// The argv after the program, whatever spelling of gh it was run as.
const argsOf = (call) => {
  assert.strictEqual(call.argv[0].split(/[\\/]/).pop().replace(/\.exe$/, ''), 'gh', `the program is gh, got: ${call.argv[0]}`);
  return call.argv.slice(1);
};

// The value after a flag, undefined when the flag is not there.
const flag = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

describe('gh.js: issueView', () => {
  test('issueView asks gh issue view <n> --json <fields>, with no --repo when none is given', async () => {
    const { run: r, calls } = recorder();
    await mods('gh').issueView(r, 12, 'state,labels,comments,url', {});
    assert.strictEqual(calls.length, 1, 'one gh call');
    const args = argsOf(calls[0]);
    assert.deepStrictEqual(args.slice(0, 3), ['issue', 'view', '12'], `the view of the number, got: ${args.join(' ')}`);
    assert.strictEqual(flag(args, '--json'), 'state,labels,comments,url', 'the fields asked for');
    assert.ok(!args.includes('--repo') && !args.includes('-R'), `no repo named, got: ${args.join(' ')}`);
  });

  test('issueView with a repo adds --repo <owner/name>', async () => {
    const { run: r, calls } = recorder();
    await mods('gh').issueView(r, 7, 'body', { repo: 'acme/widgets' });
    const args = argsOf(calls[0]);
    assert.deepStrictEqual(args.slice(0, 3), ['issue', 'view', '7'], `the view of the number, got: ${args.join(' ')}`);
    assert.strictEqual(flag(args, '--repo'), 'acme/widgets', `the repo, got: ${args.join(' ')}`);
  });

  test("issueView answers gh's text; a failed view no text and gh's first stderr line; an empty one that it returned nothing", async () => {
    assert.deepStrictEqual(await mods('gh').issueView(recorder().run, 12, 'body', {}), { text: '{"ok":true}\n', why: '' }, 'the view as gh printed it');
    const failed = recorder(runResult({ exitCode: 1, stderr: `${NO_ISSUE}\nTry again later\n` }));
    assert.deepStrictEqual(await mods('gh').issueView(failed.run, 12, 'body', {}), { text: null, why: NO_ISSUE }, "a failed view names gh's reason");
    const empty = recorder(runResult({ stdout: '\n' }));
    assert.deepStrictEqual(await mods('gh').issueView(empty.run, 12, 'body', {}), { text: null, why: RETURNED_NOTHING }, 'an empty view names no cause gh never gave');
  });
});

describe('gh.js: buildingList', () => {
  test('buildingList asks gh issue list --state open --label status:building, with no --repo when none is given', async () => {
    const { run: r, calls } = recorder();
    await mods('gh').buildingList(r, {});
    assert.strictEqual(calls.length, 1, 'one gh call');
    const args = argsOf(calls[0]);
    assert.deepStrictEqual(args.slice(0, 2), ['issue', 'list'], `the issue list, got: ${args.join(' ')}`);
    assert.strictEqual(flag(args, '--state'), 'open', 'open issues');
    assert.strictEqual(flag(args, '--label'), 'status:building', 'at status:building');
    assert.ok(!args.includes('--repo') && !args.includes('-R'), `no repo named, got: ${args.join(' ')}`);
  });

  test('buildingList with a repo adds --repo <owner/name>', async () => {
    const { run: r, calls } = recorder();
    await mods('gh').buildingList(r, { repo: 'acme/widgets' });
    const args = argsOf(calls[0]);
    assert.strictEqual(flag(args, '--label'), 'status:building', 'at status:building');
    assert.strictEqual(flag(args, '--repo'), 'acme/widgets', `the repo, got: ${args.join(' ')}`);
  });

  test("buildingList answers gh's text, and no text with gh's first stderr line when gh fails", async () => {
    assert.deepStrictEqual(await mods('gh').buildingList(recorder().run, {}), { text: '{"ok":true}\n', why: '' }, 'the list as gh printed it');
    const failed = recorder(runResult({ exitCode: 1, stderr: `${OFFLINE}\n` }));
    assert.deepStrictEqual(await mods('gh').buildingList(failed.run, {}), { text: null, why: OFFLINE }, "a failed list names gh's reason");
  });
});

describe('gh.js: ghSaid', () => {
  test('a gh that never started names gh missing; a failed gh with a silent stderr says gh failed', () => {
    const { ghSaid, GH_MISSING } = mods('gh');
    const enoent = Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' });
    assert.strictEqual(ghSaid({ error: enoent, stderr: null }), GH_MISSING, 'no gh on PATH is named as such');
    assert.strictEqual(ghSaid({ stderr: '' }), 'gh failed', 'a silent failure keeps the fallback');
  });
});
