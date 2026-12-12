// Tests for title, section and done of workflow/lib/voice.js, the run's headings
// and its closing line: their bytes with color off, quiet, the stream WORKKIT_LOG_STDERR
// picks, and the two-space indent a heading sets for this process alone. Each
// case speaks in a node of its own, so the streams and the env are real.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { jsPath, RUN_JS } = require('../lib/platform');
const { speak, VOICE } = require('../lib/speak');

describe('voice: title, section and done', () => {
  test('their bytes with color off, each level line after a heading two spaces in, the closing line at the margin', () => {
    const res = speak([
      "v.ok('before');",
      "v.title('Setup');",
      "v.ok('linked');",
      "v.warn('careful');",
      "v.section('Links');",
      "v.info('worth knowing');",
      "v.done('all current');",
    ]);
    assert.strictEqual(res.stdout, '✓ before\nSetup\n  ✓ linked\n\nLinks\n  › worth knowing\n✨ all current\n');
    assert.strictEqual(res.stderr, '  ⚠ careful\n');
  });

  test('under quiet the three print nothing, and the indent they set still holds', () => {
    const res = speak([
      'v.setQuiet(true);',
      "v.title('Setup');",
      "v.section('Links');",
      "v.done('all current');",
      "v.ok('linked');",
      "v.warn('careful');",
    ]);
    assert.strictEqual(res.stdout, '  ✓ linked\n');
    assert.strictEqual(res.stderr, '  ⚠ careful\n');
  });

  test('with WORKKIT_LOG_STDERR=1 the three print on stderr', () => {
    const res = speak(["v.title('Setup');", "v.section('Links');", "v.done('all current');"], { WORKKIT_LOG_STDERR: '1' });
    assert.strictEqual(res.stdout, '');
    assert.strictEqual(res.stderr, 'Setup\n\nLinks\n✨ all current\n');
  });

  test('a child started after a title gets no indent; the process that set it keeps it', () => {
    const child = `require(${jsPath(VOICE)}).ok('child');`;
    const res = speak([
      "v.title('Setup');",
      `require(${jsPath(RUN_JS)}).spawnSync(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' });`,
      "v.ok('parent');",
    ]);
    assert.strictEqual(res.stdout, 'Setup\n✓ child\n  ✓ parent\n');
  });
});
