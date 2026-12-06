//
// Tests for tower/api/lib/telemetry.js: reading usage off a transcript, and the
// incremental read (`bytesRead`: an append reads only its bytes). Prologue: ./helpers.js.
//

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const { mods } = require('../../lib/mods-inputs');
const {
  readUsage, resetCache, cachedPaths, cleanup, assistantLine, mkWorld, mkSession, mkSubagent, collect,
} = require('./helpers');

describe('tower/telemetry: reading usage', () => {
  test('usage sums across many assistant lines, and lines without a usage block are skipped', () => {
    const w = mkWorld();
    const file = mkSession(w, {
      lines: [
        assistantLine({ id: 'm1', input: 10, output: 5, cacheRead: 100, cacheCreation: 50 }),
        JSON.stringify({ type: 'user', message: { role: 'user', content: 'no usage here' } }),
        JSON.stringify({ type: 'system', subtype: 'hook', content: '' }),
        assistantLine({ id: 'm2', input: 1, output: 2, cacheRead: 3, cacheCreation: 4 }),
      ],
    });
    const usage = readUsage(file);
    assert.strictEqual(usage.tokens.input, 11, 'input summed');
    assert.strictEqual(usage.tokens.output, 7, 'output summed');
    assert.strictEqual(usage.tokens.cacheRead, 103, 'cache reads summed');
    assert.strictEqual(usage.tokens.cacheCreation, 54, 'cache creation summed');
    assert.strictEqual(usage.tokens.total, 175, 'total is the four counters');
    cleanup(w.root);
  });

  test('one API response written as several lines is counted ONCE, by message.id', () => {
    const w = mkWorld();
    // Claude Code writes a line per content block, each repeating the same
    // usage, and a resumed session replays its history - both must dedupe.
    const line = assistantLine({ id: 'dup', input: 100, output: 20 });
    const file = mkSession(w, { lines: [line, line, assistantLine({ id: 'other', input: 1 }), line] });
    assert.strictEqual(readUsage(file).tokens.total, 121, 'the repeat is not a second charge');
    cleanup(w.root);
  });

  test('a malformed JSON line is skipped rather than thrown, and is counted', () => {
    const w = mkWorld();
    const file = mkSession(w, {
      lines: [
        assistantLine({ id: 'ok1', input: 5 }),
        '{"type":"assistant","message":{"usage":',
        'not json at all',
        assistantLine({ id: 'ok2', output: 7 }),
      ],
    });
    const usage = readUsage(file);
    assert.strictEqual(usage.tokens.total, 12, 'the readable lines still count');
    assert.strictEqual(usage.malformed, 2, 'and the damage is reported, not hidden');
    cleanup(w.root);
  });

  test('a missing transcript reads zeros instead of throwing', () => {
    const w = mkWorld();
    const usage = readUsage(path.join(w.root, 'nothing-here.jsonl'));
    assert.strictEqual(usage.tokens.total, 0, 'no tokens');
    assert.strictEqual(usage.cost, 0, 'and no cost either');
    cleanup(w.root);
  });

  test('a final line with no trailing newline is still counted', () => {
    const w = mkWorld();
    const file = path.join(mkTmp('tower-telemetry-'), 'x.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, assistantLine({ id: 'tail', input: 42 }));
    assert.strictEqual(readUsage(file).tokens.total, 42, 'a whole record is a whole record');
    cleanup(path.dirname(file));
    cleanup(w.root);
  });
});

describe('tower/telemetry: the incremental read', () => {
  test('an append is read as an append - the file is never re-read from zero', () => {
    const w = mkWorld();
    const file = mkSession(w, { lines: [assistantLine({ id: 'a', input: 100 })] });
    const first = readUsage(file);
    assert.strictEqual(first.tokens.total, 100, 'the first pass');
    const firstSize = fs.statSync(file).size;
    assert.strictEqual(first.bytesRead, firstSize, 'which read the whole file');

    fs.appendFileSync(file, `${assistantLine({ id: 'b', input: 25 })}\n`);
    const second = readUsage(file);
    assert.strictEqual(second.tokens.total, 125, 'the totals grew');
    assert.strictEqual(second.bytesRead, fs.statSync(file).size, 'and only the appended bytes were read');
    assert.ok(second.bytesRead < firstSize * 2, 'the first pass was not paid for twice');

    const third = readUsage(file);
    assert.strictEqual(third.bytesRead, second.bytesRead, 'an unchanged file is not read at all');
    assert.strictEqual(third.tokens.total, 125, 'and answers from the stored totals');
    cleanup(w.root);
  });

  test('a truncated or rewritten file is read again from zero', () => {
    const w = mkWorld();
    const file = mkSession(w, {
      lines: [assistantLine({ id: 'a', input: 100 }), assistantLine({ id: 'b', input: 100 })],
    });
    assert.strictEqual(readUsage(file).tokens.total, 200, 'both lines');

    // Rewritten shorter: the stored offset now points past the end.
    fs.writeFileSync(file, `${assistantLine({ id: 'c', input: 7 })}\n`);
    const after = readUsage(file);
    assert.strictEqual(after.tokens.total, 7, 'the old totals were discarded, not added to');
    assert.strictEqual(after.bytesRead, fs.statSync(file).size, 'and the new file was read whole');
    cleanup(w.root);
  });

  test('a file rewritten to the SAME size with an older mtime restarts too', () => {
    const w = mkWorld();
    const file = mkSession(w, { lines: [assistantLine({ id: 'aaa', input: 100 })] });
    assert.strictEqual(readUsage(file).tokens.total, 100, 'read once');
    fs.writeFileSync(file, `${assistantLine({ id: 'bbb', input: 100 })}\n`);
    const back = (Date.now() - 60 * 60 * 1000) / 1000;
    fs.utimesSync(file, back, back);
    assert.strictEqual(readUsage(file).tokens.total, 100, 'the same size, but a different file');
    cleanup(w.root);
  });

  test('a line split across an append boundary is counted once it completes', () => {
    const w = mkWorld();
    const whole = assistantLine({ id: 'split', input: 60 });
    const file = mkSession(w, { lines: [] });
    fs.writeFileSync(file, whole.slice(0, 40));
    assert.strictEqual(readUsage(file).tokens.total, 0, 'half a record is no record');
    fs.appendFileSync(file, `${whole.slice(40)}\n`);
    assert.strictEqual(readUsage(file).tokens.total, 60, 'the held fragment joined its tail');
    cleanup(w.root);
  });

  test('resetCache forgets every file, so a fixture path is never reused stale', () => {
    const w = mkWorld();
    const file = mkSession(w, { lines: [assistantLine({ id: 'a', input: 100 })] });
    readUsage(file);
    resetCache();
    assert.strictEqual(readUsage(file).bytesRead, fs.statSync(file).size, 'read whole again');
    cleanup(w.root);
  });

  test('a collection pass forgets the transcripts it no longer names', () => {
    const w = mkWorld();
    const staying = mkSession(w, { session: 'sess-stays', lines: [assistantLine({ id: 'a', input: 10 })] });
    const going = mkSession(w, { session: 'sess-goes', lines: [assistantLine({ id: 'b', input: 20 })] });
    const sub = mkSubagent(going, 'gone', { lines: [assistantLine({ id: 'c', input: 30 })], meta: {} });

    collect(w);
    assert.ok(cachedPaths().includes(going), 'the first pass held the session it read');
    assert.ok(cachedPaths().includes(sub), 'and its subagent');

    // The session ends: its crew record is written empty, so the second pass never names it.
    fs.writeFileSync(mods('markers').crewRecordPath('sess-goes', w.workflowHome), '');
    collect(w);
    assert.ok(!cachedPaths().includes(going), 'the finished session is forgotten');
    assert.ok(!cachedPaths().includes(sub), 'and so is its subagent');
    assert.ok(cachedPaths().includes(staying), 'the session still running keeps its read state');
    cleanup(w.root);
  });
});
