// Tests for workflow/changelog/changelog-links.js under commit.attribution: with the
// setting false, in the repo file or the machine file, a commit whose git author is
// Claude keeps its commit link and earns no thanks, gh never asked about it; with no
// setting the fill thanks its author as before. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const {
  makeGhStub, CHANGELOG, mkRepo, runScript, readLog,
} = require('./helpers');

const CLAUDE = 'Claude <noreply@anthropic.com>';
const OFF = '{\n  "commit": { "attribution": false }\n}\n';
const ENTRY = '- [#4](../../issues/4) - Plugins install from settings.json.';

const commitLink = (sha) => `[\`${sha}\`](../../commit/${sha})`;

// Whether any gh call named the commit `sha`, in its short form or a longer one.
const askedAbout = (stub, sha) => stub.calls().some((argv) => argv.some((arg) => arg.includes(sha)));

/** A settings file holding `body` in the folder `dir`, made as needed. */
const writeSettings = (dir, body) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), body);
};

/** ENTRY closed by a Claude-authored commit, its fill run with gh answering `claude`; `off` names where the setting is false. */
const fillClaudeEntry = (off) => {
  const { dir, shas } = mkRepo(CHANGELOG(ENTRY), [{ message: 'feat: install plugins\n\nFixes #4', author: CLAUDE }]);
  const workflowHome = mkTmp('cll-home-');
  if (off === 'repo') writeSettings(path.join(dir, '.workkit'), OFF);
  if (off === 'machine') writeSettings(workflowHome, OFF);
  const stub = makeGhStub({ login: 'claude' });
  const res = runScript(dir, stub, [], { workflowHome });
  return {
    ...res, text: readLog(dir), sha: shas[0], stub,
  };
};

// The fill of an attribution-off repo: the link, no thanks, no definition, no unresolved line, no gh read of the commit.
const filledWithoutThanks = ({
  code, out, text, sha, stub,
}, where) => {
  assert.strictEqual(code, 0, `${where}: exit 0, got: ${out}`);
  assert.ok(text.includes(commitLink(sha)), `${where}: the entry keeps its commit link, got: ${text}`);
  assert.ok(!text.includes('Thanks'), `${where}: no thanks, got: ${text}`);
  assert.ok(!text.includes('[@claude]:'), `${where}: no [@claude] definition, got: ${text}`);
  assert.doesNotMatch(out, /could not be resolved/, `${where}: a skipped commit is no unresolved handle, got: ${out}`);
  assert.strictEqual(askedAbout(stub, sha), false, `${where}: gh is never asked about the Claude commit, got: ${JSON.stringify(stub.calls())}`);
};

describe('changelog-links: commit.attribution false credits no Claude commit', () => {
  test('the setting false in the repo file: the commit link and no thanks, gh never asked', () => {
    filledWithoutThanks(fillClaudeEntry('repo'), 'the repo file');
  });

  test('the setting false in the machine file alone: the entry is filled the same way', () => {
    filledWithoutThanks(fillClaudeEntry('machine'), 'the machine file');
  });

  test('no setting anywhere: the entry thanks the Claude author as before', () => {
    const { code, out, text } = fillClaudeEntry(null);
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    assert.ok(text.includes('Thanks [@claude]!'), `the author is thanked, got: ${text}`);
  });

  test('an entry closed by a person\'s commit and a Claude commit links both and thanks the person alone', () => {
    const { dir, shas } = mkRepo(CHANGELOG(ENTRY), [
      'feat: install plugins\n\nFixes #4',
      { message: 'fix: install plugins again\n\nFixes #4', author: CLAUDE },
    ]);
    writeSettings(path.join(dir, '.workkit'), OFF);
    const stub = makeGhStub({ login: 'who' });
    const { code, out } = runScript(dir, stub);
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    const entry = readLog(dir).split('\n').find((line) => line.startsWith('- [#4]'));
    for (const sha of shas) assert.ok(entry.includes(commitLink(sha)), `the entry links ${sha}, got: ${entry}`);
    assert.ok(entry.includes('Thanks [@who]!'), `the person is thanked, got: ${entry}`);
    assert.strictEqual(entry.match(/\[@/g).length, 1, `one handle alone, got: ${entry}`);
    assert.strictEqual(askedAbout(stub, shas[0]), true, 'gh is asked about the person\'s commit');
    assert.strictEqual(askedAbout(stub, shas[1]), false, `gh is never asked about the Claude commit, got: ${JSON.stringify(stub.calls())}`);
  });

  test('a Contributors section already defining [@claude] keeps that definition', () => {
    const released = [
      '## [0.1.0] - 2026-01-01',
      '',
      '### Added',
      '',
      `- [#1](../../issues/1) ${commitLink('abc1234')} Thanks [@claude]! - The first release.`,
      '',
      '---',
      '',
      '## Contributors',
      '',
      '- [@claude]',
      '',
      '[@claude]: https://github.com/claude',
      '',
    ].join('\n');
    const { dir } = mkRepo(`${CHANGELOG(ENTRY)}${released}`, [{ message: 'feat: install plugins\n\nFixes #4', author: CLAUDE }]);
    writeSettings(path.join(dir, '.workkit'), OFF);
    const stub = makeGhStub({ login: 'claude' });
    const { code, out } = runScript(dir, stub);
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    const lines = readLog(dir).split('\n');
    assert.ok(lines.includes('[@claude]: https://github.com/claude'), `the definition already there stays, got: ${lines.join('\n')}`);
  });
});
