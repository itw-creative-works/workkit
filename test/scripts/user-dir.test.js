// Tests for workflow/user-dir.js: the machine folder for the kit's Node, the
// rule hooks/mods/log.js's userDir shares (both cased in test/hooks/twins.test.js).

const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { IS_WINDOWS, shellPath } = require('../lib/platform');
const { savedEnv } = require('../lib/under-env');

const { userDir, homeUserDir } = require(path.join(__dirname, '..', '..', 'workflow', 'user-dir.js'));

/** Run <fn> with <name> set to <value> (undefined unsets it) and WORKKIT_USER_DIR unset unless it is <name>, then put both back. */
const withVar = (name, value, fn) => {
  const restore = savedEnv(['WORKKIT_USER_DIR', name]);
  delete process.env.WORKKIT_USER_DIR;
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  try {
    return fn();
  } finally {
    restore();
  }
};

/** Run <fn> with WORKKIT_USER_DIR set to <value> (undefined unsets it), then put it back. */
const withUserDir = (value, fn) => withVar('WORKKIT_USER_DIR', value, fn);

describe('user-dir: the machine folder', () => {
  // Drive-spelled, which nativePath keeps on every system.
  test('userDir: a WORKKIT_USER_DIR in the drive spelling wins, as given', () => {
    assert.strictEqual(withUserDir('C:/w/kit', () => userDir('/h')), 'C:/w/kit', 'the override');
  });

  test('userDir: a WORKFLOW_HOME moves no folder: .workkit under the home', () => {
    assert.strictEqual(withVar('WORKFLOW_HOME', 'C:/w/kit', () => userDir('/h')), path.join('/h', '.workkit'), 'the old name read nowhere');
  });

  // The scratch folder is under TEMP, so its shell spelling is `/tmp/...`, which
  // Node would read from the drive root; it is read in the native spelling instead.
  test('userDir: a WORKKIT_USER_DIR in the Git Bash spelling is the same folder, in its drive spelling', {
    skip: !IS_WINDOWS && 'off Windows the shell spells a folder as Node reads it',
  }, () => {
    const machine = mkTmp('wk-user-dir-');
    assert.strictEqual(withUserDir(shellPath(machine), () => userDir('/h')), machine.replace(/\\/g, '/'), 'the native folder in / separators');
  });

  test('userDir: with no WORKKIT_USER_DIR, .workkit under the home, else under os.homedir()', () => {
    assert.strictEqual(withUserDir(undefined, () => userDir('/h')), path.join('/h', '.workkit'), 'the home given');
    assert.strictEqual(withUserDir(undefined, () => userDir()), path.join(os.homedir(), '.workkit'), 'the real home');
    assert.strictEqual(withUserDir('', () => userDir('/h')), path.join('/h', '.workkit'), 'an empty override is none');
  });

  test('homeUserDir: .workkit under the home, and WORKKIT_USER_DIR never read', () => {
    assert.strictEqual(withUserDir('/w/kit', () => homeUserDir('/h')), path.join('/h', '.workkit'), 'the override ignored');
    assert.strictEqual(withUserDir('/w/kit', () => homeUserDir()), path.join(os.homedir(), '.workkit'), 'the real home');
  });
});
