// Tests for workflow/lib/browsers.js: linkBrowsers gives a run's home the browser folders Puppeteer and
// Playwright look in, each folder and file there the run's own and only the browser's program folder a
// link to the caller's. In process, the caller's home, the run's home, the platform and the env handed in;
// proofHome's own call of it is test/scripts/proof-dir.test.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { treeOf } = require('../lib/red-snapshot');
const { linkBrowsers } = require('../../workflow/lib/browsers');

const PUPPETEER = '.cache/puppeteer';
const CHROME = `${PUPPETEER}/chrome`;
const VERSION = `${CHROME}/mac_arm-1`;
const MAC_PLAYWRIGHT = 'Library/Caches/ms-playwright';
const LINUX_PLAYWRIGHT = '.cache/ms-playwright';

// One downloaded Chrome as Puppeteer lays it out.
const DOWNLOADED = { [`${VERSION}/chrome-mac-arm64/bin`]: 'the browser\n', [`${CHROME}/.metadata`]: '{"aliases":{}}\n' };
// One downloaded Chromium as Playwright lays it out, at each place it looks on a Mac and on Linux.
const PLAYED = Object.fromEntries([MAC_PLAYWRIGHT, LINUX_PLAYWRIGHT].map((at) => [`${at}/chromium-1234/chrome/bin`, 'the browser\n']));

/** A caller's home holding `files`, and a run's empty home: both native, linked for `platform` under `env`. */
const homesOf = (files, { platform = 'darwin', env = {}, before = () => {} } = {}) => {
  const real = mkTmp('browsers-caller-');
  const home = mkTmp('browsers-run-');
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(real, rel)), { recursive: true });
    fs.writeFileSync(path.join(real, rel), text);
  }
  before(real);
  linkBrowsers(real, home, { env, platform });
  return { real, home };
};

/** The names in `<home>/<rel>`, sorted; null with no folder there. */
const namesAt = (home, rel) => (fs.existsSync(path.join(home, rel)) ? fs.readdirSync(path.join(home, rel)).sort() : null);

describe('linkBrowsers: what a run writes stays in its own home', () => {
  test('a browser version downloaded in the run\'s home: the caller\'s folder has no new entry', () => {
    const { real, home } = homesOf(DOWNLOADED);
    const before = treeOf(real);
    fs.mkdirSync(path.join(home, CHROME, 'mac_arm-2', 'chrome-mac-arm64'), { recursive: true });
    fs.writeFileSync(path.join(home, CHROME, 'mac_arm-2', 'chrome-mac-arm64', 'bin'), 'a newer browser\n');
    assert.deepStrictEqual(treeOf(real), before, 'the caller\'s home is as it was');
  });

  test('the note beside the browsers changed and a file written in a version folder: the caller\'s are as they were', () => {
    const { real, home } = homesOf(DOWNLOADED);
    const before = treeOf(real);
    fs.writeFileSync(path.join(home, CHROME, '.metadata'), 'changed\n');
    fs.writeFileSync(path.join(home, VERSION, 'DEPENDENCIES_VALIDATED'), '');
    assert.deepStrictEqual(treeOf(real), before, 'the caller\'s home is as it was');
  });

  test('the whole browser folder deleted in the run\'s home: every file of the caller\'s is still there', () => {
    const { real, home } = homesOf(DOWNLOADED);
    const before = treeOf(real);
    assert.deepStrictEqual(namesAt(home, VERSION), ['chrome-mac-arm64'], 'the run\'s home had the browser to delete');
    fs.rmSync(path.join(home, PUPPETEER), { recursive: true });
    assert.deepStrictEqual(treeOf(real), before, 'the caller\'s home is as it was');
  });
});

describe('linkBrowsers: which folders', () => {
  test('a Playwright folder holding a browser, its .links, a control server\'s live profile and a stray folder: the browser and .links alone', () => {
    const { real, home } = homesOf({
      [`${MAC_PLAYWRIGHT}/chromium-1234/chrome-mac/bin`]: 'the browser\n',
      [`${MAC_PLAYWRIGHT}/.links/1f2e`]: '/a/repo/node_modules/playwright-core\n',
      [`${MAC_PLAYWRIGHT}/mcp-chrome-d40f2c8/Default/Cookies`]: 'somebody\'s live data\n',
    }, { before: (caller) => fs.mkdirSync(path.join(caller, MAC_PLAYWRIGHT, 'b')) });
    assert.deepStrictEqual(namesAt(home, MAC_PLAYWRIGHT), ['.links', 'chromium-1234'], 'the browser and the list of who uses it');
    const program = path.join('chromium-1234', 'chrome-mac');
    assert.strictEqual(fs.realpathSync(path.join(home, MAC_PLAYWRIGHT, program)), fs.realpathSync(path.join(real, MAC_PLAYWRIGHT, program)), 'the program folder is the caller\'s own');
  });

  test('on Linux Playwright\'s folder is .cache/ms-playwright; with XDG_CACHE_HOME set, none is made', () => {
    const { home } = homesOf(PLAYED, { platform: 'linux' });
    assert.deepStrictEqual(namesAt(home, LINUX_PLAYWRIGHT), ['chromium-1234'], 'the browser where Playwright looks on Linux');
    assert.strictEqual(namesAt(home, 'Library'), null, 'nothing at the Mac\'s place');
    const moved = homesOf(PLAYED, { platform: 'linux', env: { XDG_CACHE_HOME: '/a/cache' } });
    assert.deepStrictEqual(treeOf(moved.home), {}, 'Playwright reads the caller\'s XDG_CACHE_HOME, so nothing is made');
  });

  test('on Windows Puppeteer\'s folder is made and Playwright\'s is not', () => {
    const { home } = homesOf({ ...DOWNLOADED, ...PLAYED }, { platform: 'win32' });
    assert.deepStrictEqual(namesAt(home, '.cache'), ['puppeteer'], 'Puppeteer\'s alone');
    assert.strictEqual(namesAt(home, 'Library'), null, 'nothing at the Mac\'s place');
  });

  test('a caller with neither folder: nothing is made in the run\'s home, on a Mac and on Linux', () => {
    for (const platform of ['darwin', 'linux']) {
      const { home } = homesOf({ '.cache/other/kept': '', 'Library/Caches/other/kept': '' }, { platform });
      assert.deepStrictEqual(treeOf(home), {}, `${platform}: an empty home`);
    }
  });

  test('a link to nothing in the caller\'s version folder: the home is made without it', () => {
    const { home } = homesOf(DOWNLOADED, { before: (real) => fs.symlinkSync(path.join(real, 'gone'), path.join(real, VERSION, 'old'), 'junction') });
    assert.deepStrictEqual(namesAt(home, VERSION), ['chrome-mac-arm64'], 'the browser alone');
  });
});
