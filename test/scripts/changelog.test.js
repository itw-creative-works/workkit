// Tests for workflow/changelog/lint.js (`workkit changelog lint`): the CHANGELOG
// entry rules and the CLI docs:changelog-guard and safety:commit-gate call. The
// added-only tests build real git repos: which lines a change added is a question
// only git answers.

const path = require('path');
const fs = require('fs');
const { spawnSync, execFileSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, SPAWN_TIMEOUT } = require('../lib/harness');

const MODULE = path.join(__dirname, '..', '..', 'workflow', 'changelog', 'lint.js');
const {
  parseEntries, lintText, leadIssue, RULES,
} = require(MODULE);

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const ISSUE = '[#4](https://github.com/o/r/issues/4)';
const COMMIT = '[`1de1308`](https://github.com/o/r/commit/1de1308)';
const THANKS = 'Thanks [@who](https://github.com/who)!';
// ` - ` in the fixtures below is the CHANGELOG entry separator (a spaced hyphen).

/** A CHANGELOG with the given bullet lines under a section. */
const doc = (section, ...bullets) => [
  '# Changelog',
  '',
  'All notable changes to this project.',
  '',
  `## [${section}]`,
  '',
  '### Added',
  '',
  ...bullets.flatMap((b) => [b, '']),
].join('\n');

const rules = (violations) => violations.map((v) => v.rule).sort();

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** A real git repo with a committed CHANGELOG, so diffs are genuine. */
const mkRepo = (initialContent) => {
  const dir = mkTmp('cl-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), initialContent);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'initial');
  return dir;
};

const runCli = (file, args, cwd) => {
  const res = spawnSync('node', [MODULE, file, ...args], { cwd, encoding: 'utf8', timeout: SPAWN_TIMEOUT });
  return { code: res.status, out: (res.stdout || '') + (res.stderr || '') };
};

// A CHANGELOG whose released history is out of format and whose [Unreleased]
// section is the part still being written, the shape every repo has while it
// is adopting the format.
const mixed = (unreleased) => [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '### Added',
  '',
  unreleased,
  '',
  '## [1.0.0] - 2020-01-01',
  '',
  '### Added',
  '',
  '- A legacy released entry with no link, no separator, and a great many words about nothing in particular.',
  '',
].join('\n');

describe('changelog: parsing', () => {
  test('a bullet under a version section is an entry; a preamble bullet is not', () => {
    const text = [
      '# Changelog',
      '',
      '- this is a legend line, not an entry',
      '',
      '## [Unreleased]',
      '',
      '### Added',
      `- ${ISSUE} - A short entry.`,
    ].join('\n');
    const entries = parseEntries(text);
    assert.strictEqual(entries.length, 1, 'only the sectioned bullet counts');
    assert.strictEqual(entries[0].kind, 'unreleased', 'classified as unreleased');
  });

  test('a `## [3.1.0] - date` heading is a released section', () => {
    const entries = parseEntries(doc('3.1.0] - 2026-07-24', `- ${ISSUE} ${COMMIT} - Text.`));
    assert.strictEqual(entries[0].kind, 'released', 'version headings are released');
  });

  test('a wrapped entry is one entry, not several', () => {
    const text = doc('Unreleased', `- ${ISSUE} - First line of the sentence`, '  wrapped onto a second line.');
    // The blank line the doc() helper inserts sits after the wrap, so the
    // continuation must attach to the bullet above it.
    const entries = parseEntries(text.replace(`- First line of the sentence\n\n  wrapped`, '- First line of the sentence\n  wrapped'));
    assert.strictEqual(entries.length, 1, 'one entry');
    assert.ok(entries[0].prose.includes('wrapped onto a second line'), `continuation joined, got: ${entries[0].prose}`);
  });

  test('an entry is for the issue its opening link names, and only that one', () => {
    const issues = parseEntries(doc(
      'Unreleased',
      `- ${ISSUE} ${COMMIT} - Mentions [#9](../../issues/9) too.`,
      '- (no issue) - Mentions [#9](../../issues/9) in passing.',
      '- **Bold** [#9](../../issues/9) - A link that does not open the entry.',
    )).map(leadIssue);
    assert.deepStrictEqual(issues, ['4', null, null], 'the opening link\'s number, else null');
  });
});

describe('changelog: the rules', () => {
  test('the canonical unreleased entry passes', () => {
    const found = lintText(doc('Unreleased', `- ${ISSUE} - Plugins install from settings.json instead of being tracked as files.`));
    assert.strictEqual(found.length, 0, `clean, got: ${JSON.stringify(found)}`);
  });

  test('the canonical released entry passes', () => {
    const found = lintText(doc('3.1.0] - 2026-07-24', `- ${ISSUE} ${COMMIT} ${THANKS} - Plugins install from settings.json.`));
    assert.strictEqual(found.length, 0, `clean, got: ${JSON.stringify(found)}`);
  });

  test('an entry with no issue link is reported', () => {
    const found = lintText(doc('Unreleased', '- **Plugins are installed from a declaration** - the old essay style.'));
    assert.ok(rules(found).includes('issue-link'), `got: ${rules(found)}`);
  });

  test('a released `[#4]` with no url fails as an issue link, never as a commit link', () => {
    const found = lintText(doc('3.1.0] - 2026-07-24', '- [#4] - A link with no url.'));
    assert.deepStrictEqual(rules(found), ['issue-link', 'separator'], 'no issue for the commit link to name');
  });

  test('`(no issue)` satisfies the issue rule', () => {
    const found = lintText(doc('Unreleased', '- (no issue) - A change with nothing filed for it.'));
    assert.strictEqual(found.length, 0, `clean, got: ${JSON.stringify(found)}`);
  });

  test('an over-long entry is reported with its word count', () => {
    const long = new Array(RULES.maxWords + 5).fill('word').join(' ');
    const found = lintText(doc('Unreleased', `- ${ISSUE} - ${long}.`));
    const cap = found.find((v) => v.rule === 'word-cap');
    assert.ok(cap, `word-cap reported, got: ${rules(found)}`);
    assert.ok(cap.message.startsWith(`${RULES.maxWords + 5} words`), `names the count, got: ${cap.message}`);
  });

  test('an entry at exactly the cap passes', () => {
    const exact = new Array(RULES.maxWords).fill('word').join(' ');
    const found = lintText(doc('Unreleased', `- ${ISSUE} - ${exact}`));
    assert.strictEqual(found.length, 0, `the cap is inclusive, got: ${JSON.stringify(found)}`);
  });

  test('the links do not count toward the word cap', () => {
    // Only the prose after the separator is measured. Otherwise a long URL
    // would eat the budget an entry is supposed to spend on meaning.
    const words = new Array(RULES.maxWords).fill('word').join(' ');
    const found = lintText(doc('3.1.0] - 2026-07-24', `- ${ISSUE} ${COMMIT} ${THANKS} - ${words}`));
    assert.strictEqual(found.length, 0, `metadata is not prose, got: ${JSON.stringify(found)}`);
  });

  test('a missing separator is reported', () => {
    const found = lintText(doc('Unreleased', `- ${ISSUE} plugins install from settings.json.`));
    assert.ok(rules(found).includes('separator'), `got: ${rules(found)}`);
  });

  test('a released entry missing its commit link is reported', () => {
    const found = lintText(doc('3.1.0] - 2026-07-24', `- ${ISSUE} - Plugins install from settings.json.`));
    assert.ok(rules(found).includes('commit-link'), `got: ${rules(found)}`);
  });

  test('a commit link mentioned in the prose does not satisfy the released rule', () => {
    // The rule is anchored to the metadata run after the issue link, never the
    // whole entry, so a prose mention cannot stand in for the missing link.
    const found = lintText(doc('3.1.0] - 2026-07-24', `- ${ISSUE} - Reverts ${COMMIT} from the last release.`));
    assert.ok(rules(found).includes('commit-link'), `got: ${rules(found)}`);
  });

  test('a released `(no issue)` entry is exempt from the commit link', () => {
    // The generator finds commits through `Fixes #N`; with no issue there is
    // nothing to look up, and a hand-typed sha is what this format avoids.
    const found = lintText(doc('3.1.0] - 2026-07-24', '- (no issue) - A change with nothing filed for it.'));
    assert.strictEqual(found.length, 0, `exempt, got: ${JSON.stringify(found)}`);
  });

  test('a second paragraph inside one bullet is reported', () => {
    const text = [
      '## [Unreleased]',
      '',
      '### Added',
      `- ${ISSUE} - The short entry.`,
      '',
      '  And then a whole second paragraph of detail that belongs in the commit.',
      '',
    ].join('\n');
    assert.ok(rules(lintText(text)).includes('one-paragraph'), `got: ${rules(lintText(text))}`);
  });

  test('a blank line between two entries is not a second paragraph', () => {
    const found = lintText(doc('Unreleased', `- ${ISSUE} - First entry.`, `- ${ISSUE} - Second entry.`));
    assert.strictEqual(found.length, 0, `both clean, got: ${JSON.stringify(found)}`);
  });
});

describe('changelog: shapes a real CHANGELOG contains', () => {
  // Each shape here, misread, either bounces correct work or waves a violation
  // through in silence.

  test('a keepachangelog link-reference footer is not part of the entry above it', () => {
    const text = [
      '## [Unreleased]',
      '',
      '### Added',
      `- ${ISSUE} - A perfectly correct entry.`,
      '',
      '[Unreleased]: https://github.com/o/r/compare/v1.0.0...HEAD',
      '[1.0.0]: https://github.com/o/r/releases/tag/v1.0.0',
      '',
    ].join('\n');
    assert.strictEqual(lintText(text).length, 0, `the footer is not a second paragraph, got: ${JSON.stringify(lintText(text))}`);
  });

  test('a CRLF file parses exactly like an LF one', () => {
    // `$` sits before the `\r`: an unnormalized file reads as zero entries and
    // the guards pass anything in it.
    const lf = doc('Unreleased', '- An essay entry with no issue link.');
    assert.strictEqual(lintText(lf.replace(/\n/g, '\r\n')).length, lintText(lf).length, 'same violations');
    assert.ok(lintText(lf).length > 0, 'and the LF case really does violate');
  });

  test('a bullet inside a fenced code block is an example, not an entry', () => {
    const text = [
      '## [Unreleased]',
      '',
      '### Added',
      '```markdown',
      '- An example of the OLD format, with no link and a great many words indeed.',
      '```',
      '',
      `- ${ISSUE} - A real entry.`,
    ].join('\n');
    assert.strictEqual(lintText(text).length, 0, `the fenced example is not judged, got: ${JSON.stringify(lintText(text))}`);
  });

  test('a ~~~ line inside a backtick block closes nothing: a bullet after it is still the example, and the real entry below is judged', () => {
    const text = [
      '## [Unreleased]',
      '',
      '### Added',
      '```markdown',
      '~~~',
      '- not an entry',
      '```',
      '',
      '- A real entry with no link.',
    ].join('\n');
    assert.deepStrictEqual(parseEntries(text).map((entry) => entry.line), [9], 'the entry below the block alone');
    assert.deepStrictEqual(rules(lintText(text)), ['issue-link', 'separator']);
  });

  test('a bracketed prose heading with a digit is not a released section', () => {
    // A label with a digit is not a version: `## [Plans for 2026]` is prose,
    // and its bullets demand no commit links.
    const text = doc('Plans for 2026', '- ship the roadmap, someday, with no links at all');
    assert.strictEqual(parseEntries(text).length, 0, 'its bullets are not entries');
    assert.strictEqual(lintText(text).length, 0, `not judged, got: ${JSON.stringify(lintText(text))}`);
  });

  test('a `##` heading that is not a version section ends the section', () => {
    const text = [
      '## [Unreleased]',
      '',
      '### Added',
      `- ${ISSUE} - A real entry.`,
      '',
      '## Migration notes',
      '',
      '- run the thing by hand, then check the output, because this is prose and not a changelog entry',
    ].join('\n');
    assert.strictEqual(lintText(text).length, 0, `prose bullets are not entries, got: ${JSON.stringify(lintText(text))}`);
  });

  test('a `*` bullet is an entry too', () => {
    const found = lintText(doc('Unreleased', `* ${new Array(60).fill('word').join(' ')}`));
    assert.ok(rules(found).includes('word-cap'), `judged, got: ${rules(found)}`);
  });

  test('a spaced hyphen inside the prose does not stand in for the separator', () => {
    // The separator is anchored to the end of the links, so a prose hyphen
    // neither satisfies it nor moves the offset the words are counted from.
    const found = lintText(doc('Unreleased', `- ${ISSUE} The installer - which reads settings.json - now runs.`));
    assert.ok(rules(found).includes('separator'), `got: ${rules(found)}`);
  });
});

describe('changelog: the CLI and --added-only', () => {
  test('a clean file exits 0 and says nothing', () => {
    const dir = mkTmp('cl-');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, doc('Unreleased', `- ${ISSUE} - A short entry.`));
    const { code, out } = runCli(file, [], dir);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(out.trim(), '', `silent, got: ${out}`);
    cleanup(dir);
  });

  test('a violating file exits 1 and names the line and rule', () => {
    const dir = mkTmp('cl-');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, doc('Unreleased', '- An entry with no issue link at all.'));
    const { code, out } = runCli(file, [], dir);
    assert.strictEqual(code, 1, 'exit 1');
    assert.match(out, /line \d+ \[issue-link\]/, `names line + rule, got: ${out}`);
    cleanup(dir);
  });

  test('--added-only ignores a legacy entry the change did not touch', () => {
    // The whole point: adopting the format must not bounce a repo's history.
    const dir = mkRepo(doc('Unreleased', '- A legacy entry, no issue link, plenty of words.'));
    assert.strictEqual(runCli(path.join(dir, 'CHANGELOG.md'), [], dir).code, 1, 'the legacy entry does violate');
    assert.strictEqual(runCli(path.join(dir, 'CHANGELOG.md'), ['--added-only'], dir).code, 0, 'but nothing was added');
    cleanup(dir);
  });

  test('--added-only catches a new violating entry beside a legacy one', () => {
    const dir = mkRepo(doc('Unreleased', '- A legacy entry, no issue link.'));
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}- Another essay entry with no link.\n`);
    const { code, out } = runCli(file, ['--added-only'], dir);
    assert.strictEqual(code, 1, 'the added entry is judged');
    assert.match(out, /Another essay entry|issue-link/, `reports it, got: ${out}`);
    cleanup(dir);
  });

  test('--added-only accepts a new entry in the format', () => {
    const dir = mkRepo(doc('Unreleased', '- A legacy entry, no issue link.'));
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}- ${ISSUE} - A properly formatted new entry.\n`);
    assert.strictEqual(runCli(file, ['--added-only'], dir).code, 0, 'clean');
    cleanup(dir);
  });

  test('--staged judges the index, not the working tree', () => {
    const dir = mkRepo(doc('Unreleased', `- ${ISSUE} - A clean entry.`));
    const file = path.join(dir, 'CHANGELOG.md');
    // Stage a good entry, then leave a bad one only in the working tree.
    fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}- ${ISSUE} - Staged and fine.\n`);
    git(dir, 'add', 'CHANGELOG.md');
    fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}- unstaged essay with no link.\n`);
    assert.strictEqual(runCli(file, ['--added-only', '--staged'], dir).code, 0, 'the index is clean');
    assert.strictEqual(runCli(file, ['--added-only'], dir).code, 1, 'the working tree is not');
    cleanup(dir);
  });

  test('an untracked CHANGELOG is judged in full', () => {
    // Nothing to diff against, so every entry is new. A first CHANGELOG must
    // not slip in unjudged.
    const dir = mkTmp('cl-');
    git(dir, 'init', '-q', '-b', 'main');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, doc('Unreleased', '- An essay entry with no issue link.'));
    assert.strictEqual(runCli(file, ['--added-only'], dir).code, 1, 'judged');
    cleanup(dir);
  });

  test('--added-only judges an entry when only its CONTINUATION line changed', () => {
    // Editing a wrapped entry's second line rewrites the entry, so both hooks
    // judge it whole.
    const dir = mkRepo([...doc('Unreleased').split('\n'), `- ${ISSUE} - Short`, '  and a wrap.', ''].join('\n'));
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('  and a wrap.', `  ${new Array(60).fill('word').join(' ')}`));
    const { code, out } = runCli(file, ['--added-only'], dir);
    assert.strictEqual(code, 1, `judged, got: ${out}`);
    assert.ok(out.includes('word-cap'), `names the rule, got: ${out}`);
    cleanup(dir);
  });

  test('a diff content line starting with + does not misnumber the lines after it', () => {
    // A content line `+++` is not a header: skipped without advancing the
    // cursor, every added line after it would be numbered low and go unjudged.
    const dir = mkRepo(doc('Unreleased'));
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}++ a note line\n- an added essay entry with no issue link at all\n`);
    const { code, out } = runCli(file, ['--added-only'], dir);
    assert.strictEqual(code, 1, `the entry after it is still judged, got: ${out}`);
    cleanup(dir);
  });

  test('every violation survives being piped to a consumer', () => {
    // The heal derives a count from this output, and `process.exit()` drops
    // buffered stderr on a pipe. The truncation is timing-dependent, so this
    // pins the contract rather than the race.
    const dir = mkTmp('cl-');
    const file = path.join(dir, 'CHANGELOG.md');
    const bullets = Array.from({ length: 1000 }, (_, i) => `- **Essay ${i}** with no link and no separator at all.`);
    fs.writeFileSync(file, doc('1.0.0] - 2020-01-01', ...bullets));
    const { code, out } = runCli(file, [], dir);
    assert.strictEqual(code, 1, 'exit 1');
    const reported = new Set(out.split('\n').map((l) => /^ {2}line (\d+)/.exec(l)).filter(Boolean).map((m) => m[1]));
    assert.strictEqual(reported.size, 1000, `every entry reported, got ${reported.size}`);
    cleanup(dir);
  });

  test('a missing file exits 0 rather than erroring', () => {
    const dir = mkTmp('cl-');
    assert.strictEqual(runCli(path.join(dir, 'CHANGELOG.md'), [], dir).code, 0, 'fail open');
    cleanup(dir);
  });

});

describe('changelog: --unreleased-only (the CI mode)', () => {
  test('released history never fails the check', () => {
    const dir = mkTmp('cl-');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, mixed(`- ${ISSUE} - A clean unreleased entry.`));
    assert.strictEqual(runCli(file, [], dir).code, 1, 'the whole file does violate');
    assert.strictEqual(runCli(file, ['--unreleased-only'], dir).code, 0, 'but published history is not this gate\'s business');
    cleanup(dir);
  });

  test('a violating unreleased entry fails, naming its rule', () => {
    const dir = mkTmp('cl-');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, mixed('- An unreleased entry with no issue link.'));
    const { code, out } = runCli(file, ['--unreleased-only'], dir);
    assert.strictEqual(code, 1, 'exit 1');
    assert.match(out, /line \d+ \[issue-link\]/, `names line + rule, got: ${out}`);
    assert.doesNotMatch(out, /great many words/, 'and reports only the unreleased section');
    cleanup(dir);
  });

  test('a released entry missing its commit link is not judged either', () => {
    // The rule that only applies to released sections is the one a CI run has
    // no business enforcing: the links are generated at release time.
    const dir = mkTmp('cl-');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, doc('1.0.0] - 2020-01-01', `- ${ISSUE} - Released without its commit link.`));
    assert.strictEqual(runCli(file, [], dir).code, 1, 'the commit-link rule does apply to it');
    assert.strictEqual(runCli(file, ['--unreleased-only'], dir).code, 0, 'but not in the CI mode');
    cleanup(dir);
  });

  test('a file with no [Unreleased] section passes', () => {
    const dir = mkTmp('cl-');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, doc('1.0.0] - 2020-01-01', '- An old entry with nothing right about it.'));
    assert.strictEqual(runCli(file, ['--unreleased-only'], dir).code, 0, 'nothing to judge');
    cleanup(dir);
  });
});

describe('changelog: --added-only --base=<ref> (the pull request mode)', () => {
  // A pull request that carries its own release commit: the base has published
  // history out of format, and the head moves the new entries into [1.1.0], so
  // its [Unreleased] is empty again.
  const released = (entry) => mixed('').replace('## [1.0.0]', `## [1.1.0] - 2020-02-01\n\n### Fixed\n\n${entry}\n\n## [1.0.0]`);

  test('an entry the pull request released out of format fails against the base, the legacy one never named', () => {
    const dir = mkRepo(mixed(''));
    const base = git(dir, 'rev-parse', 'HEAD').trim();
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, released(`- ${ISSUE} ${COMMIT} An entry with no separator.`));
    git(dir, 'commit', '-qam', 'chore(release): 1.1.0');
    assert.strictEqual(runCli(file, ['--unreleased-only'], dir).code, 0, 'the CI mode sees an empty [Unreleased]');
    const { code, out } = runCli(file, ['--added-only', `--base=${base}`], dir);
    assert.strictEqual(code, 1, `the released entry is judged, got: ${out}`);
    assert.match(out, /line \d+ \[separator\]/, `names line + rule, got: ${out}`);
    assert.doesNotMatch(out, /great many words/, `and never the base's history, got: ${out}`);
    cleanup(dir);
  });

  test('an entry the pull request released in format passes against the base', () => {
    const dir = mkRepo(mixed(''));
    const base = git(dir, 'rev-parse', 'HEAD').trim();
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, released(`- ${ISSUE} ${COMMIT} - A released entry.`));
    git(dir, 'commit', '-qam', 'chore(release): 1.1.0');
    const { code, out } = runCli(file, ['--added-only', `--base=${base}`], dir);
    assert.strictEqual(code, 0, `clean, got: ${out}`);
    cleanup(dir);
  });

  test('a --base naming no commit is one line, exit 2, never the whole file judged', () => {
    const dir = mkRepo(mixed(''));
    const { code, out } = runCli(path.join(dir, 'CHANGELOG.md'), ['--added-only', '--base=nope'], dir);
    assert.strictEqual(code, 2, `exit 2, got: ${out}`);
    assert.match(out, /--base=nope names no commit/, `names the ref, got: ${out}`);
    assert.doesNotMatch(out, /great many words/, `and judges nothing, got: ${out}`);
    cleanup(dir);
  });
});
