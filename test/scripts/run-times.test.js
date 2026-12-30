// Tests for how long a package's last whole green test run took, here or in the cloud (workflow/lib/run-times.js). Which
// run npm's script shell keeps the time of: cloud/where.test.js, and cloud/send.test.js for one that went.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { nodeHomeEnv } = require('../lib/platform');
const { kitUnder } = require('../lib/kit-under');

const asked = (home, name, args) => kitUnder({ ...process.env, ...nodeHomeEnv(home) }, 'run-times.js', name, [args])[0];
const fileOf = (home) => path.join(home, '.cache', 'workkit', 'run-times.json');

describe('the time of a package\'s last whole green run', () => {
  test('it is kept by the package\'s folder, beside the others\'; a folder that is gone loses its own at the next one', () => {
    const [home, one, two] = ['home', 'one', 'two'].map((name) => mkTmp(`run-times-${name}-`));
    assert.strictEqual(asked(home, 'runTimeOf', [one]), null, 'none yet');
    asked(home, 'keepRunTime', [one, 5000]);
    asked(home, 'keepRunTime', [two, 7000]);
    assert.deepStrictEqual([asked(home, 'runTimeOf', [one]), asked(home, 'runTimeOf', [two])], [5000, 7000]);
    fs.rmSync(one, { recursive: true });
    asked(home, 'keepRunTime', [two, 8000]);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(fileOf(home), 'utf8')), { [two]: 8000 });
  });

  test('a file somebody spoiled holds none, and the next time is kept all the same', () => {
    const [home, one] = ['home', 'one'].map((name) => mkTmp(`run-times-${name}-`));
    fs.mkdirSync(path.dirname(fileOf(home)), { recursive: true });
    fs.writeFileSync(fileOf(home), '{ "half');
    assert.strictEqual(asked(home, 'runTimeOf', [one]), null);
    asked(home, 'keepRunTime', [one, 5000]);
    assert.strictEqual(asked(home, 'runTimeOf', [one]), 5000);
  });
});
