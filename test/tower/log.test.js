//
// Tests for tower/api/lib/log.js in a real piped node (the no-tty branch; the
// WORKKIT_COLOR seam asks for styling). The voice's levels it builds on are test/scripts/lib-log.test.js's.
//

const { spawnSync } = require('child_process');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, SPAWN_DEADLINE } = require('../lib/harness');

const LOG = path.join(__dirname, '..', '..', 'tower', 'api', 'lib', 'log.js');
const ESCAPE = '\u001b';

/** Run one line of node with the logger required, stdout and stderr piped. */
const inNode = (script, env = {}) => {
  const res = spawnSync(process.execPath, ['-e', `const { createLogger } = require(${JSON.stringify(LOG)});\n${script}`], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
    encoding: 'utf8',
    timeout: SPAWN_DEADLINE,
  });
  assert.notStrictEqual(res.status, null, `node finished (no timeout): ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

const EVERY_LEVEL = "const l = createLogger();\nl.ok('board: swept');\nl.skip('board: current');\n"
  + "l.info('board: a hint');\nl.warn('board: careful');\nl.error('board: broken');";

describe('tower/api/lib/log: the glyphs', () => {
  test('every level opens with its own glyph', () => {
    const { out, err } = inNode(EVERY_LEVEL);
    assert.strictEqual(out, '✓ board: swept\n· board: current\n› board: a hint\n', `the calm levels, one glyph each, got: ${JSON.stringify(out)}`);
    assert.strictEqual(err, '⚠ board: careful\n✖ board: broken\n', `and the loud ones, got: ${JSON.stringify(err)}`);
  });

  test('the calm levels go to stdout and the loud ones to stderr', () => {
    const { out, err } = inNode(
      "const l = createLogger();\nl.ok('listening');\nl.warn('careful');\nl.error('broken');",
    );
    assert.match(out, /listening/, `stdout carries the calm one alone, got: ${out}`);
    assert.doesNotMatch(out, /careful|broken/, `stdout carries the calm one alone, got: ${out}`);
    assert.match(err, /careful/, `and the loud ones are on stderr, got: ${err}`);
    assert.match(err, /broken/, `and the loud ones are on stderr, got: ${err}`);
  });
});

describe('tower/api/lib/log: the task and the colors', () => {
  test('the first `word:` of a message is split off and painted bold', () => {
    const { out } = inNode("createLogger().ok('board: swept');", { WORKKIT_COLOR: '1' });
    assert.strictEqual(out, `${ESCAPE}[1m${ESCAPE}[0;32m✓${ESCAPE}[0m ${ESCAPE}[1mboard:${ESCAPE}[0m swept\n`, `a bold glyph, a bold task, a plain message, got: ${JSON.stringify(out)}`);
  });

  test('a message with no such opening prints as it was written', () => {
    const { out } = inNode("createLogger().ok('listening on http://127.0.0.1:8693');", { WORKKIT_COLOR: '0' });
    assert.strictEqual(out, '✓ listening on http://127.0.0.1:8693\n', `nothing is split off a URL, got: ${JSON.stringify(out)}`);
  });

  test('a pipe gets no escape, however loud the level', () => {
    const { out, err } = inNode(EVERY_LEVEL);
    assert.ok(!`${out}${err}`.includes(ESCAPE), `nothing is styled off a terminal, got: ${JSON.stringify(out + err)}`);
  });

  test('NO_COLOR beats the seam, the way it does in the engine\'s voice', () => {
    const { out } = inNode("createLogger().ok('board: swept');", { WORKKIT_COLOR: '1', NO_COLOR: '1' });
    assert.ok(!out.includes(ESCAPE), `nothing is styled, got: ${JSON.stringify(out)}`);
    assert.strictEqual(out, '✓ board: swept\n', `and the words are the same, got: ${JSON.stringify(out)}`);
  });

  test('a TERM that cannot render it is a final no too, as in the engine\'s voice', () => {
    const { out } = inNode("createLogger().ok('board: swept');", { WORKKIT_COLOR: '1', TERM: 'dumb' });
    assert.ok(!out.includes(ESCAPE), `nothing is styled, got: ${JSON.stringify(out)}`);
    assert.strictEqual(out, '✓ board: swept\n', `and the words are the same, got: ${JSON.stringify(out)}`);
  });

  test('WORKKIT_COLOR=0 is a final no as well', () => {
    const { out } = inNode("createLogger().ok('board: swept');", { WORKKIT_COLOR: '0' });
    assert.ok(!out.includes(ESCAPE), `nothing is styled, got: ${JSON.stringify(out)}`);
  });
});
