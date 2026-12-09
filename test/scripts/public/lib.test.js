// Tests for workflow/public/lib.js: a failed gh call's refusal carries gh's
// cause, its first stderr line, as ghSaid reads it, for a write through the
// runner seam and for the bounded view started on a PATH gh.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const { stubToolJs, joinPath, SYSTEM_PATH } = require('../../lib/platform');
const { underEnv } = require('../../lib/under-env');
const { APP_REFUSAL, SHIM_REFUSAL } = require('../../lib/identity');

const {
  ghWrite, ghViewAsync, runGh, PublicError,
} = require(path.join(__dirname, '..', '..', '..', 'workflow', 'public', 'lib.js'));

// A runner answering every call as the gh shim's refusal of a bot write.
const refused = () => ({ ok: false, stdout: '', stderr: SHIM_REFUSAL });

describe('public/lib.js: a refused gh call names its cause', () => {
  test('ghWrite refused by the shim: the PublicError names the call and the shim\'s refusal line, not its --bot hint', () => {
    assert.throws(() => ghWrite(refused, ['issue', 'edit', '44', '--add-label', 'status:inbox'], process.cwd()), (err) => {
      assert.ok(err instanceof PublicError, `a PublicError, got: ${err}`);
      assert.strictEqual(err.message, `gh issue edit failed: ${APP_REFUSAL}`);
      return true;
    });
  });

  test('the bounded view refused by the shim: the PublicError names the call and the shim\'s refusal line', async () => {
    const bin = mkTmp('public-lib-');
    stubToolJs(bin, 'gh', `process.stderr.write(${JSON.stringify(SHIM_REFUSAL)}); process.exit(1);`);
    const cwd = fs.realpathSync(mkTmp('public-lib-cwd-'));
    await underEnv({ PATH: joinPath(bin, SYSTEM_PATH) }, () => assert.rejects(ghViewAsync(44, 'state', 'acme/public', cwd), (err) => {
      assert.ok(err instanceof PublicError, `a PublicError, got: ${err}`);
      assert.strictEqual(err.message, `gh issue view failed: ${APP_REFUSAL}`);
      return true;
    }));
  });

  test('a gh write through the runner that outlives its timeout names the bound, as a bounded read does', async () => {
    const bin = mkTmp('public-lib-');
    stubToolJs(bin, 'gh', 'setInterval(() => {}, 2 ** 30);');
    const cwd = fs.realpathSync(mkTmp('public-lib-cwd-'));
    await underEnv({ PATH: joinPath(bin, SYSTEM_PATH) }, () => assert.throws(() => ghWrite(runGh, ['issue', 'view', '44'], cwd, { timeoutMs: 200 }), (err) => {
      assert.ok(err instanceof PublicError, `a PublicError, got: ${err}`);
      assert.strictEqual(err.message, 'gh issue view failed: no answer within 200 ms');
      return true;
    }));
  });
});
