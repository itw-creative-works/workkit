/**
 * The link-following stand-in: a removal that, before it removes a path, empties every folder a
 * link under it points at, as a removal that follows junctions on Windows does.
 * Consumers: test/scripts/tree-copy.test.js, test/hooks/workflow-snapshot.test.js, test/scripts/proof-dir.test.js,
 * test/scripts/red-proof.test.js, test/scripts/red-proof-run.test.js, test/scripts/leftovers.test.js, test/scripts/prove.test.js and test/scripts/publish-plan.test.js.
 */

const fs = require('fs');
const path = require('path');
const { mkTmp } = require('./harness');

/**
 * A preload that makes Node's `fs.rmSync` walk its path first (`through`), emptying each folder a link under it points at, in a node started under the env.
 * @returns {{NODE_OPTIONS: string}} the env keys that load it
 */
const followingRemoval = () => {
  const preload = path.join(mkTmp('link-follow-'), 'follow.js');
  fs.writeFileSync(preload, [
    "const fs = require('fs');",
    "const path = require('path');",
    'const rmSync = fs.rmSync;',
    'const through = (p) => {',
    '  const st = fs.lstatSync(p, { throwIfNoEntry: false });',
    '  if (!st) return;',
    '  if (st.isSymbolicLink()) {',
    '    const target = fs.statSync(p, { throwIfNoEntry: false });',
    '    if (target && target.isDirectory()) for (const name of fs.readdirSync(p)) rmSync(path.join(p, name), { recursive: true, force: true });',
    '    return;',
    '  }',
    '  if (st.isDirectory()) for (const name of fs.readdirSync(p)) through(path.join(p, name));',
    '};',
    'fs.rmSync = (p, opts) => { through(String(p)); return rmSync(p, opts); };',
    '',
  ].join('\n'));
  return { NODE_OPTIONS: `--require ${preload}` };
};

module.exports = { followingRemoval };
