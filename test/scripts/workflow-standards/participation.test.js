// Tests for standards.js: participation, the states and the file they live in.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W, mkTmp,
} = require('../../lib/harness');
const {
  IS_WINDOWS, gitPath, samePath, skipWithoutModes,
} = require('../../lib/platform');
const {
  SCRIPT, cleanup, rosterOf, makeRepo, makeGhStub, runScript, finishedPid,
} = require('./helpers');
const { settingsAt } = require('../../../workflow/lib/settings');

describe('standards.js: participation', () => {
  // One file, the repo's own settings.json: a yes, a no, or no answer yet. What
  // `--decline` writes there is ./own-repos.test.js's.
  const stateOf = (repo, opts) => runScript(repo, { ...opts, args: ['--state'] }).stdout.trim();

  // Nothing at all may land in a repo that has not said yes.
  const assertUntouched = (repo) => {
    assert.ok(!fs.existsSync(path.join(repo, '.github')), 'no issue templates written');
    assert.ok(!fs.existsSync(path.join(repo, '.gitignore')), 'no .gitignore written');
    assert.ok(!fs.existsSync(path.join(repo, W)), `no ${W} directory written`);
  };

  test('enabled: true heals the repo', () => {
    const repo = makeRepo();
    const { code, output: stdout } = runScript(repo);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(stateOf(repo), 'enabled', 'state');
    assert.ok(stdout.includes('issue forms'), `heals, got: ${stdout}`);
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'templates installed');
    cleanup(repo);
  });

  test('a file with no enabled answer offers to enable and heals nothing', () => {
    for (const [what, settings] of [['an empty file', ''], ['an empty object', '{}\n']]) {
      const repo = makeRepo({ settings });
      const { code, output } = runScript(repo);
      assert.strictEqual(code, 0, `${what}: exit 0`);
      assert.strictEqual(stateOf(repo), 'undecided', `${what}: state`);
      assert.ok(output.includes('not in the issue workflow'), `${what}: offers, got: ${output}`);
      assert.ok(output.includes('--enable'), `${what}: and says how to opt in`);
      assert.ok(!output.includes('issue forms'), `${what}: heals nothing, got: ${output}`);
      assert.ok(!fs.existsSync(path.join(repo, '.github')), `${what}: no issue templates written`);
      cleanup(repo);
    }
  });

  test('enabled: false heals nothing and says nothing', () => {
    const repo = makeRepo({ settings: '{ "enabled": false }\n' });
    const { code, output: stdout } = runScript(repo);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(stdout, '', `the project turned it off on purpose, got: ${stdout}`);
    assert.strictEqual(stateOf(repo), 'disabled', 'state');
    assert.ok(!fs.existsSync(path.join(repo, '.github')), 'nothing installed');
    assert.ok(!fs.existsSync(path.join(repo, '.gitignore')), 'nothing appended');
    cleanup(repo);
  });

  test('no file and no record: offers to enable, writes nothing', () => {
    const repo = makeRepo({ settings: null });
    const { code, output: stdout } = runScript(repo);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(stateOf(repo), 'undecided', 'state');
    assert.ok(stdout.includes('not in the issue workflow'), `offers, got: ${stdout}`);
    // The command a person pastes starts the Node file itself, with the repo's root.
    const enable = `node ${gitPath(SCRIPT)} --enable ${gitPath(fs.realpathSync(repo))}`;
    assert.ok(stdout.includes(enable), `and says how to opt in, as ${enable}, got: ${stdout}`);
    assert.ok(stdout.includes('--decline'), 'and how to be left alone');
    assertUntouched(repo);
    cleanup(repo);
  });

  // The tower clone at <WORKKIT_USER_DIR>/tower is engine territory:
  // it is a git repo, but it carries no committed opt-in, is never offered, and
  // the heal writes nothing into it.
  const makeHomeClone = () => {
    const home = mkTmp('wf-std-');
    const tower = path.join(home, 'tower');
    fs.mkdirSync(tower, { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: tower });
    return { home, tower };
  };

  test('the tower clone is the `home` state: no offer, nothing written', () => {
    const { home, tower } = makeHomeClone();
    assert.strictEqual(stateOf(tower, { workflowHome: home }), 'home', 'state');
    const { code, output: stdout } = runScript(tower, { workflowHome: home });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!stdout.includes('not in the issue workflow'), `never offered, got: ${stdout}`);
    assertUntouched(tower);
    // And it never joins the roster: the tower finds it by path instead.
    assert.deepStrictEqual(rosterOf(home), {}, 'not registered');
    cleanup(home);
  });

  test('--enable refuses on the tower clone', () => {
    const { home, tower } = makeHomeClone();
    const { code, output: stdout } = runScript(tower, { workflowHome: home, args: ['--enable'] });
    assert.notStrictEqual(code, 0, `the refusal is a failure, got exit ${code}`);
    assert.ok(stdout.includes('engine territory'), `says why, got: ${stdout}`);
    assertUntouched(tower);
    cleanup(home);
  });

  test('--decline refuses on the tower clone', () => {
    // Symmetric with --enable: the clone is the engine's, so no answer is written into it.
    const { home, tower } = makeHomeClone();
    const { code, output: stdout } = runScript(tower, { workflowHome: home, args: ['--decline'] });
    assert.notStrictEqual(code, 0, `the refusal is a failure, got exit ${code}`);
    assert.ok(stdout.includes('engine territory'), `says why, got: ${stdout}`);
    assertUntouched(tower);
    cleanup(home);
  });

  test('the user settings file exists from the first run, before any decision, the site options left to the defaults', () => {
    // A missing ~/.workkit reads as broken, so the file is seeded; every option
    // it does not set reads the kit default, the switch unanswered (null, never a
    // false nobody gave), which is what setup reads to know there is a question.
    const repo = makeRepo({ settings: null });
    const home = path.join(mkTmp('wf-std-'), 'never-touched');
    runScript(repo, { args: ['--state'], workflowHome: home });
    const file = path.join(home, 'settings.json');
    assert.ok(fs.existsSync(file), 'created without any answer');
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).repos, undefined, 'the roster is not in the hand-edited file');
    const { site } = settingsAt(null, file);
    assert.strictEqual(site.repo, null, 'the home repo is unset');
    assert.strictEqual(site.publish, null, 'the switch is unanswered: nobody has been asked yet');
    assert.strictEqual(site.url, null, 'and there is no custom domain');
    cleanup(repo);
  });

  test('an existing user settings file is never overwritten by the ensure', () => {
    const repo = makeRepo({ settings: null });
    const home = mkTmp('wf-std-');
    const file = path.join(home, 'settings.json');
    fs.writeFileSync(file, JSON.stringify({ site: { repo: 'owner/workkit', publish: true, url: null } }));
    runScript(repo, { args: ['--state'], workflowHome: home });
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.strictEqual(parsed.site.publish, true, 'what the owner typed survives');
    assert.strictEqual(parsed.site.repo, 'owner/workkit', 'home slug and all');
    cleanup(repo); cleanup(home);
  });

  test('case 36: a heal warns while the machine settings file has a fault, in settingsFault\'s words, and is silent once it has none: empty, {} or null', () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const file = path.join(home, 'settings.json');
    const warning = /settings: (.+) (is not valid JSON: |is not a JSON object)/;
    for (const [broken, fault] of [['{ "site": {}, }', 'is not valid JSON: '], ['[]', 'is not a JSON object']]) {
      fs.writeFileSync(file, broken);
      const { code, output } = runScript(repo, { workflowHome: home });
      assert.strictEqual(code, 0, `${broken}: a broken machine file never fails a heal`);
      const [, named, words] = output.match(warning) || [];
      assert.strictEqual(words, fault, `${broken}: it warns in those words, got: ${output}`);
      assert.doesNotMatch(output, /unreadable or not valid JSON/, `${broken}: and in no others, got: ${output}`);
      assert.ok(samePath(named, file, process.platform), `${broken}: it names ${file}, got: ${named}`);
      // samePath reads a drive mount as its drive, so the spelling is its own check:
      // a person on Windows reads `D:/...`, never Git Bash's `/d/...`.
      assert.strictEqual(/^[A-Za-z]:/.test(named), IS_WINDOWS, `${broken}: the native spelling, got: ${named}`);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), broken, `${broken}: the file is left as typed`);
    }
    for (const fine of ['', '{}', 'null']) {
      fs.writeFileSync(file, fine);
      const { output } = runScript(repo, { workflowHome: home });
      assert.doesNotMatch(output, warning, `${JSON.stringify(fine)}: no warning, got: ${output}`);
    }
    cleanup(repo); cleanup(home);
  });

  test('--enable writes the committed opt-in and then heals', () => {
    const repo = makeRepo({ settings: null });
    const { code, output: stdout } = runScript(repo, { args: ['--enable'] });
    assert.strictEqual(code, 0, 'exit 0');
    const settings = path.join(repo, W, 'settings.json');
    assert.ok(fs.existsSync(settings), 'the repo now carries its yes');
    const parsed = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.deepStrictEqual(parsed, { enabled: true }, 'enabled: true, and no version key');
    assert.ok(stdout.includes('commit it'), `says the file must be committed, got: ${stdout}`);
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'and the heal ran');
    assert.strictEqual(stateOf(repo), 'enabled', 'state');
    cleanup(repo);
  });

  test('--enable on an empty settings file writes the yes', () => {
    const repo = makeRepo({ settings: '' });
    const { code, output } = runScript(repo, { args: ['--enable'] });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(repo, W, 'settings.json'), 'utf8')).enabled, true, 'the file holds "enabled": true');
    cleanup(repo);
  });

  test('--enable flips an existing enabled: false back on', () => {
    const repo = makeRepo({ settings: '{ "enabled": false, "keep": "me" }\n' });
    runScript(repo, { args: ['--enable'] });
    const parsed = JSON.parse(fs.readFileSync(path.join(repo, W, 'settings.json'), 'utf8'));
    assert.strictEqual(parsed.enabled, true, 'flipped');
    assert.strictEqual(parsed.keep, 'me', 'other repo settings survive');
    cleanup(repo);
  });

  test('a temp file a killed write of the settings file left, its process gone, is removed with a line', () => {
    const repo = makeRepo({ settings: '{ "enabled": true }\n' });
    const stub = makeGhStub();
    const name = `settings.json.tmp.${finishedPid()}`;
    fs.writeFileSync(path.join(repo, W, name), '{ "enabled": true }\n');
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(fs.existsSync(path.join(repo, W, name)), false, `the temp removed, got: ${output}`);
    assert.ok(output.includes(`settings: removed ${W}/${name}, a temp file an interrupted write left`), `and said, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a settings file that cannot be read answers unreadable, and the heal writes nothing', { skip: skipWithoutModes('a mode-000 file is still readable') }, () => {
    // The text says enabled, so only the failed read can answer.
    const repo = makeRepo();
    const file = path.join(repo, W, 'settings.json');
    fs.chmodSync(file, 0o000);
    const { stdout, stderr } = runScript(repo, { args: ['--state'] });
    assert.strictEqual(stdout.trim(), 'unreadable', `never a decline or a yes, stderr: ${stderr}`);
    assert.match(runScript(repo, { args: ['--announce'] }).stdout, /settings\.json cannot be opened, so workkit is off in this repo; fix it or remove it$/m, 'said as a file that is there, never as none');
    const { code } = runScript(repo);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!fs.existsSync(path.join(repo, '.github')), 'healing nothing until it can be read');
    fs.chmodSync(file, 0o600);
    cleanup(repo);
  });

  test('case 19: --enable and --decline on a settings file that is there and cannot be read: each fails naming the file, and leaves it as it was', {
    skip: skipWithoutModes('a write-only file is still readable'),
  }, () => {
    const text = '{ "enabled": false, "keep": "me" }\n';
    for (const flag of ['--enable', '--decline']) {
      const repo = makeRepo({ settings: text });
      const file = path.join(repo, W, 'settings.json');
      // Write-only, so the read alone fails: a write over it would land.
      fs.chmodSync(file, 0o200);
      const { code, output } = runScript(repo, { args: [flag] });
      fs.chmodSync(file, 0o600);
      assert.notStrictEqual(code, 0, `${flag}: no answer was written, so it fails, got: ${output}`);
      assert.match(output, /\.workkit[\\/]settings\.json/, `${flag}: it names the file`);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), text, `${flag}: the file as it was, its other key too`);
      cleanup(repo);
    }
  });

  test('case 13: a settings file that does not parse: --state prints unreadable, --announce its line, and the heal prints that line, writes nothing in the repo and exits 0', () => {
    const broken = '{ "enabled": true, }\n';
    const repo = makeRepo({ settings: broken });
    const file = path.join(fs.realpathSync(repo), W, 'settings.json');
    // Every path in the repo but git's own folder.
    const held = () => fs.readdirSync(repo, { recursive: true }).filter((rel) => rel.split(path.sep)[0] !== '.git').sort();
    const before = held();
    assert.strictEqual(stateOf(repo), 'unreadable', 'the state');

    const line = runScript(repo, { args: ['--announce'] }).stdout.trim();
    const [, named, words] = line.match(/^(.+) is not valid JSON: (.+), so workkit is off in this repo; fix it or remove it$/) || [];
    assert.notStrictEqual(named, undefined, `the one line, its fault and its end, got: ${line}`);
    assert.ok(samePath(named, file, process.platform), `it names ${file}, got: ${named}`);
    assert.match(words, /JSON at position/, `the parser's words say where, got: ${words}`);

    const { code, output } = runScript(repo);
    assert.strictEqual(code, 0, `the heal exits 0, got: ${output}`);
    assert.ok(output.includes(`standards: ${line}`), `the heal says the same line, got: ${output}`);
    assert.deepStrictEqual(held(), before, 'no file made in the repo');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), broken, 'the settings file is left as typed');
    cleanup(repo);
  });

  test('--state on a non-git directory says so instead of guessing', () => {
    const dir = mkTmp('wf-std-');
    assert.strictEqual(stateOf(dir), 'nogit', 'a directory with no repo has no participation state');
    cleanup(dir);
  });
});
