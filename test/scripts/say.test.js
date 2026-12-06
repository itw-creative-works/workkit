// Tests for workflow/lib/say.js: sayAs writes its whole line, once, to a stderr
// pipe that is full when it is called, and returns once a slow reader drains it;
// lastErrLine reads the last thing a child said on stderr; drained settles once a
// stream has taken what it was written.

const fs = require('fs');
const path = require('path');
const { Writable } = require('stream');
const assert = require('node:assert/strict');
const {
  describe, test, start, mkTmp, needs, SPAWN_DEADLINE,
} = require('../lib/harness');
const { IS_WINDOWS, BASH, NO_RC, spawnSync } = require('../lib/platform');

const SAY = path.join(__dirname, '..', '..', 'workflow', 'lib', 'say.js');
const { lastErrLine, drained } = require(SAY);

// Past ASCII throughout and longer than a pipe takes in one write, so a retry
// that goes on from the wrong byte cuts a character or repeats one.
const LINE = `drained ${'é✓漢'.repeat(1000)}`;

// Touches process.stderr, which sets its pipe non-blocking, writes dots to it
// until the pipe is full, says on stdout how many bytes went, then says LINE.
const CHILD = `
  const fs = require("fs");
  const { sayAs } = require(${JSON.stringify(SAY)});
  void process.stderr;
  const dots = Buffer.alloc(4096, ".");
  let burst = 0;
  for (;;) {
    try {
      burst += fs.writeSync(2, dots);
    } catch (err) {
      if (err.code !== "EAGAIN") throw err;
      break;
    }
  }
  fs.writeSync(1, burst + "\\n");
  sayAs("probe")(${JSON.stringify(LINE)});
`;

/** Every byte the fifo's read end <fd> holds now, added to <chunks>; true once its writer is gone. */
const drain = (fd, chunks) => {
  const buf = Buffer.alloc(65536);
  for (;;) {
    let n;
    try {
      n = fs.readSync(fd, buf);
    } catch (err) {
      if (err.code === 'EAGAIN') return false;
      throw err;
    }
    if (n === 0) return true;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
};

describe('say.js: sayAs on a full stderr pipe', {
  skip: IS_WINDOWS ? 'a Windows pipe blocks its writer, so a full one never answers EAGAIN' : needs('mkfifo'),
}, () => {
  test('after a burst that fills the pipe, the line arrives whole and once when the reader drains, and the child exits 0', async (t) => {
    const fifo = path.join(mkTmp('say-'), 'stderr');
    const made = spawnSync('mkfifo', [fifo], { encoding: 'utf8' });
    assert.strictEqual(made.status, 0, `mkfifo ${fifo}: ${made.stderr}`);
    // Nothing reads this end until the child says the pipe is full.
    const fd = fs.openSync(fifo, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    t.after(() => fs.closeSync(fd));
    const child = start(BASH, [...NO_RC, '-c', 'exec "$0" -e "$1" 2>"$2"', process.execPath, CHILD, fifo]);
    t.after(() => child.end('SIGKILL'));

    await t.waitFor(() => assert.match(child.stdout(), /^\d+\n/, `the child filled its stderr and said how much, got: ${child.output()}`), { timeout: SPAWN_DEADLINE });
    const burst = Number(child.stdout().split('\n')[0]);
    const chunks = [];
    await t.waitFor(() => assert.ok(drain(fd, chunks), 'the reader drained the pipe to its close'), { timeout: SPAWN_DEADLINE });
    const { status } = await child.done;

    const tail = Buffer.concat(chunks).subarray(burst).toString();
    const seen = `${tail.length} characters after the ${burst}-byte burst, starting ${JSON.stringify(tail.slice(0, 120))}`;
    assert.strictEqual(status, 0, `the child's exit, sayAs throwing nothing; ${seen}`);
    assert.strictEqual(tail, `probe: ${LINE}\n`, `the line whole and once after the burst; ${seen}`);
  });
});

describe('say.js: lastErrLine', () => {
  test('a stderr in CRLF lines ending on a blank one: its last line with words, trimmed; none at all: the empty string', () => {
    const res = { status: 1, stderr: 'WARNING: first\r\n  ERROR: the value is incorrectly formatted.  \r\n\r\n' };
    assert.strictEqual(lastErrLine(res), 'ERROR: the value is incorrectly formatted.', 'the last line that says something');
    assert.strictEqual(lastErrLine({ status: 1, stderr: ' \r\n\r\n' }), '', 'a stderr of blank lines');
    assert.strictEqual(lastErrLine({ status: null, stderr: null }), '', 'a child that never started');
  });
});

describe('say.js: drained', () => {
  test('one small chunk still being written: pending until the stream takes it, then settled', async (t) => {
    // The first chunk is held until released; any later one is taken at once.
    let release = null;
    const stream = new Writable({
      write: (chunk, encoding, done) => {
        if (release) done();
        else release = done;
      },
    });
    assert.strictEqual(stream.write('x'), true, 'the chunk is under the high-water mark');
    let settled = false;
    const flushed = Promise.resolve(drained(stream)).then(() => { settled = true; });
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => { setImmediate(resolve); });
    assert.strictEqual(settled, false, 'pending while the chunk is held');
    assert.strictEqual(typeof release, 'function', 'the stream holds the chunk');
    release();
    await t.waitFor(() => assert.ok(settled, 'settled once the stream has taken the chunk'), { timeout: SPAWN_DEADLINE });
    await flushed;
  });
});
