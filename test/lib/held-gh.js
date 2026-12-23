// A fake gh a case holds at its issues read, so something else happens while a program waits on GitHub.
// Consumers: test/scripts/leftovers.test.js and test/hooks/workflow-snapshot.test.js.

const fs = require('fs');
const path = require('path');
const { mkTmp } = require('./harness');
const { jsPath, stubToolJs } = require('./platform');
const { SPINS } = require('./supervise');

/**
 * A gh on its own bin folder that says it was asked, then answers an issues read once `release()` is called.
 * @param {object} issues a number to its issue, in `gh issue view --json`'s shape; none for any other number
 * @returns {{binDir: string, asked: function(): boolean, release: function(): void}}
 */
const heldGh = (issues) => {
  const dir = mkTmp('held-gh-');
  const [binDir, asked, go] = ['bin', 'asked', 'go'].map((name) => path.join(dir, name));
  fs.mkdirSync(binDir);
  stubToolJs(binDir, 'gh', [
    "const fs = require('fs');",
    `const { servedIssuesRead } = require(${jsPath(require.resolve('./issues-read-answers'))});`,
    `fs.writeFileSync(${jsPath(asked)}, '');`,
    `${SPINS} { if (fs.existsSync(${jsPath(go)})) break; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }`,
    `process.exitCode = servedIssuesRead(process.argv.slice(2), (n) => (${JSON.stringify(issues)})[n]) ?? 1;`,
  ].join('\n'));
  return { binDir, asked: () => fs.existsSync(asked), release: () => fs.writeFileSync(go, '') };
};

module.exports = { heldGh };
