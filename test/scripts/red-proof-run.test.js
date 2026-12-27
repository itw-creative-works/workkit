// Tests for what `workkit proof red` gives and holds while it runs, in the red-proof suite's world
// (test/lib/red-proof-world.js): the caller's downloaded browsers in the run's own home, and the
// use mark that keeps a claim or a cleanup off the snapshot until the copy is filled.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { RUN_JS, jsPath } = require('../lib/platform');
const { treeOf, takeSnapshot } = require('../lib/red-snapshot');
const { homeOf, proofEmptied } = require('../lib/workflow-home');
const { followingRemoval } = require('../lib/link-follow');
const {
  mkWorld, runScript, TEST_OF, lines, field, assertNoWorktree,
} = require('../lib/red-proof-world');

describe('proof red: the browsers', () => {
  /**
   * A red proof whose test starts a stand-in browser it finds through its home folder, the
   * caller's home alone holding one; `before` is the caller's browser folder ahead of the run.
   */
  const browserRun = (extra = {}) => {
    const w = mkWorld();
    const program = path.join('.cache', 'puppeteer', 'chrome', 'mac_arm-1', 'chrome-mac-arm64');
    const browsers = path.join(homeOf(w), '.cache', 'puppeteer');
    fs.mkdirSync(path.join(homeOf(w), program), { recursive: true });
    fs.writeFileSync(path.join(homeOf(w), program, 'chrome.js'), "console.log('a page');\n");
    fs.writeFileSync(path.join(browsers, 'chrome', '.metadata'), '{}\n');
    const before = treeOf(browsers);
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', [
      `const chrome = require('path').join(require('os').homedir(), ${jsPath(program)}, 'chrome.js');`,
      `console.log('browser', String(require(${jsPath(RUN_JS)}).execFileSync(process.execPath, [chrome])).trim());`,
      TEST_OF(2),
    ].join('\n'));
    return { w, browsers, before, ...runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js'], w.repo, { ...w.env, ...extra }) };
  };

  test('a test that finds its browser through its home folder, only the caller\'s home holding one: it starts in the copy and answers, red, exit 0', () => {
    const { code, out, err } = browserRun();
    assert.strictEqual(field(out, 'browser'), 'a page', `the browser answered: ${out}${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
  });

  test('the same run over, under a removal that follows links: no run folder left, the caller\'s browser folder whole once proof/ is empty', async (t) => {
    const { w, browsers, before, out, err } = browserRun(followingRemoval());
    assert.strictEqual(field(out, 'browser'), 'a page', `the run had the browser: ${out}${err}`);
    assertNoWorktree(w);
    await proofEmptied(t, homeOf(w));
    assert.deepStrictEqual(treeOf(browsers), before, 'the caller\'s browser is as it was');
  });
});

describe('proof red: the use of the snapshot', () => {
  test('the snapshot holds the proof\'s use mark at every read of its tree that fills the copy, and none once the command runs', () => {
    const w = mkWorld();
    const snap = takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const [preload, seen] = ['watch.js', 'seen'].map((name) => path.join(w.dir, name));
    // Each copy or list of the snapshot's tree notes whether the snapshot holds its own process's mark at that moment.
    fs.writeFileSync(preload, [
      "const fs = require('fs'); const { readdirSync, appendFileSync } = fs;",
      `const snap = ${JSON.stringify(snap)};`,
      "for (const name of ['copyFileSync', 'cpSync', 'readdirSync']) {",
      '  const own = fs[name];',
      '  fs[name] = (at, ...rest) => {',
      "    if (String(at).startsWith(require('path').join(snap, 'tree'))) {",
      `      appendFileSync(${JSON.stringify(seen)}, readdirSync(snap).includes('used.' + process.pid) ? 'marked\\n' : 'free\\n');`,
      '    }',
      '    return own(at, ...rest);',
      '  };',
      '}',
      '',
    ].join('\n'));
    const marks = `console.log('marks', JSON.stringify(require('fs').readdirSync(${jsPath(snap)}).filter((name) => name.startsWith('used.'))));`;
    const { out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', marks], w.repo, { ...w.env, NODE_OPTIONS: `--require ${preload}` });
    assert.deepStrictEqual([...new Set(lines(fs.readFileSync(seen, 'utf8')))], ['marked'], `the proof used it through the whole fill: ${out}${err}`);
    assert.strictEqual(field(out, 'marks'), '[]', `nobody uses it while the test runs: ${out}${err}`);
  });
});
