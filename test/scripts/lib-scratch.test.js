// Tests for workflow/lib/scratch.js: withScratch, the one frame of a scratch folder made for a run and
// removed whatever the run did, and the owner its name and mkTmp's carry, which the daily cleanup reads.
// The no-folder case runs in a node of its own, whose temp folder is not there.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../lib/harness');
const { jsPath, nodeTempEnv } = require('../lib/platform');
const { withScratch } = require('../../workflow/lib/scratch');

const SCRATCH = path.join(__dirname, '..', '..', 'workflow', 'lib', 'scratch.js');

describe('scratch.js: withScratch', () => {
  test('the run is handed a folder named by the prefix, its answer handed back, and the folder goes after', () => {
    let seen = null;
    const out = withScratch((scratch) => {
      seen = scratch;
      fs.writeFileSync(path.join(scratch, 'note'), 'x');
      return 'the answer';
    }, 'suite-index.');
    assert.strictEqual(out, 'the answer', 'what the run handed back');
    assert.strictEqual(path.basename(seen).startsWith('suite-index.'), true, `the folder carries the prefix: ${seen}`);
    assert.strictEqual(fs.existsSync(seen), false, 'and is gone once the run is over, its files with it');
    let plain = null;
    withScratch((scratch) => { plain = scratch; });
    assert.strictEqual(path.basename(plain).startsWith('workkit.'), true, `no prefix given is the kit's own: ${plain}`);
  });

  test('withScratch\'s folder and mkTmp\'s each start with their prefix and end naming this process, so a killed one\'s is known', () => {
    // The process and its check tag, the first eight hex digits of the SHA-1 of what stands before it.
    const tag = crypto.createHash('sha1').update(`workkit-${process.pid}`).digest('hex').slice(0, 8);
    const owned = new RegExp(`^workkit-${process.pid}-${tag}\\.[A-Za-z0-9]{6}$`);
    let scratch = null;
    withScratch((dir) => { scratch = path.basename(dir); }, 'x.');
    for (const [prefix, name] of [['x.', scratch], ['x-', path.basename(mkTmp('x-'))]]) {
      assert.strictEqual(name.startsWith(prefix), true, `${name} starts with ${prefix}`);
      assert.match(name.slice(prefix.length), owned, `${name} names its process`);
    }
  });

  test('a run that throws still has its folder removed, and the throw reaches the caller', () => {
    let seen = null;
    assert.throws(() => withScratch((scratch) => {
      seen = scratch;
      throw new Error('the run broke');
    }), { message: 'the run broke' }, 'the run\'s own error');
    assert.strictEqual(fs.existsSync(seen), false, `the folder went anyway: ${seen}`);
  });

  test('an async run keeps its folder until its promise settles, a rejection included', async () => {
    let seen = null;
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const answer = withScratch(async (scratch) => {
      seen = scratch;
      await held;
      return 'settled';
    });
    assert.strictEqual(fs.existsSync(seen), true, 'the folder is there while the run waits');
    release();
    assert.strictEqual(await answer, 'settled', 'what the run resolved with');
    assert.strictEqual(fs.existsSync(seen), false, 'and gone once it settled');

    let rejected = null;
    await assert.rejects(withScratch(async (scratch) => {
      rejected = scratch;
      throw new Error('the async run broke');
    }), { message: 'the async run broke' }, 'the rejection reaches the caller');
    assert.strictEqual(fs.existsSync(rejected), false, `the folder went anyway: ${rejected}`);
  });

  test('no folder can be made: null, or what unmade answers given mkdtemp\'s error, and the run is never called', () => {
    const missing = path.join(mkTmp('lib-scratch-'), 'not-there');
    const script = [
      `const { withScratch } = require(${jsPath(SCRATCH)});`,
      "const plain = withScratch(() => 'called');",
      "const told = withScratch(() => 'called', 'x.', (err) => err.code);",
      'process.stdout.write(JSON.stringify([plain, told]));',
    ].join('\n');
    const res = run(process.execPath, ['-e', script], {
      env: nodeTempEnv(missing, process.env),
    });
    assert.strictEqual(res.status, 0, `the call answered, stderr: ${res.stderr}`);
    assert.deepStrictEqual(JSON.parse(res.stdout), [null, 'ENOENT'], 'null by default, else unmade\'s answer, never what the run would have handed back');
  });
});
