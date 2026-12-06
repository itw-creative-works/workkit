// Tests for standards.js: it fails loudly, never silently.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const { handLock, claimNaming, tagOf } = require('../../lib/supervise');
const {
  SYSTEM_PATH, NODE_DIR, gitPath, which, linkTool, joinPath,
} = require('../../lib/platform');
const {
  WORKFLOW_DIR, cleanup, rosterOf, makeRepo, makeGhStub, heal, runScript, copyKitSiblings,
} = require('./helpers');

describe('standards.js: it fails loudly, never silently', () => {
  test('a missing template warns, keeps healing, and exits non-zero', () => {
    const kit = mkTmp('wf-std-');
    const engine = path.join(kit, 'workflow');
    fs.mkdirSync(engine);
    fs.cpSync(WORKFLOW_DIR, engine, { recursive: true });
    copyKitSiblings(kit);
    fs.rmSync(path.join(engine, 'templates', 'session.md'));
    const repo = makeRepo();
    const stub = makeGhStub();
    const res = heal([repo], {
      ...process.env, PATH: joinPath(stub.binDir, SYSTEM_PATH, NODE_DIR),
      WORKFLOW_HOME: path.join(mkTmp('wf-std-'), 'wh'), WORKFLOW_CLAUDE_HOME: path.join(mkTmp('wf-std-'), 'ch'),
    }, { engine: path.join(engine, 'standards.js') });
    const out = (res.stdout || '') + (res.stderr || '');
    assert.ok(out.includes('template missing'), `names the missing template, got: ${out}`);
    assert.strictEqual(res.status, 1, 'a partial heal exits non-zero so the caller can tell');
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'and the rest of the heal still ran');
    cleanup(repo); cleanup(stub.dir); cleanup(kit);
  });

  test('a missing labels.json still answers --state and --announce, and the heal says what broke', () => {
    // A manifest check ahead of mode dispatch would answer --state with exit 1,
    // which the hook reads as nogit and goes silent forever.
    const kit = mkTmp('wf-std-');
    const engine = path.join(kit, 'workflow');
    fs.mkdirSync(engine);
    fs.cpSync(WORKFLOW_DIR, engine, { recursive: true });
    copyKitSiblings(kit);
    fs.rmSync(path.join(engine, 'labels.json'));
    const repo = makeRepo();
    const env = {
      ...process.env, PATH: joinPath(SYSTEM_PATH, NODE_DIR),
      WORKFLOW_HOME: path.join(mkTmp('wf-std-'), 'wh'), WORKFLOW_CLAUDE_HOME: path.join(mkTmp('wf-std-'), 'ch'),
    };
    const copy = { engine: path.join(engine, 'standards.js') };
    const state = heal(['--state', repo], env, copy);
    assert.strictEqual(state.status, 0, '--state answers without the manifest');
    assert.strictEqual((state.stdout || '').trim(), 'enabled', 'and answers correctly');
    const announce = heal(['--announce', repo], env, copy);
    assert.strictEqual(announce.status, 0, '--announce answers without the manifest');
    assert.ok((announce.stdout || '').includes('--enable'), 'and still offers');
    const healed = heal([repo], env, copy);
    const out = (healed.stdout || '') + (healed.stderr || '');
    assert.ok(out.includes('labels.json missing'), `the heal names the broken install, got: ${out}`);
    assert.strictEqual(healed.status, 1, 'and exits non-zero so the caller retries');
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'the local heals still ran');
    cleanup(repo); cleanup(kit);
  });

  test('a timed-out decline leaves the other run\'s lock in place', () => {
    // The rmdir trap belongs to a run that acquired the lock, or a run that gave
    // up after 5s would delete another run's mutex on its way out.
    const repo = makeRepo({ settings: null });
    const home = mkTmp('wf-std-');
    // The other run is this suite's own process, so its lock names a holder that still runs.
    const tag = tagOf(process.pid);
    handLock(path.join(home, '.state.lock'), { claim: claimNaming(tag), [`id.${tag}`]: '' });
    const { output } = runScript(repo, { args: ['--decline'], workflowHome: home });
    assert.ok(output.includes('without the lock'), `says it proceeded unlocked, got: ${output}`);
    assert.ok(fs.existsSync(path.join(home, '.state.lock')), 'the mutex it never held survives');
    assert.strictEqual(rosterOf(home)[gitPath(fs.realpathSync(repo))], 'declined', 'the decline is still recorded');
    // And a decline that did acquire the lock removes its own on exit.
    const home2 = mkTmp('wf-std-');
    runScript(repo, { args: ['--decline'], workflowHome: home2 });
    assert.ok(!fs.existsSync(path.join(home2, '.state.lock')), 'a held lock is released');
    cleanup(repo); cleanup(home); cleanup(home2);
  });

  test('a repo settings.json that is not valid JSON never resolves to enabled', () => {
    const repo = makeRepo({ settings: 'garbage{\n' });
    assert.strictEqual(runScript(repo, { args: ['--state'] }).stdout.trim(), 'unreadable', 'an unparseable answer is not a yes');
    const { output } = runScript(repo);
    assert.ok(output.includes('not valid JSON'), `and it says so, got: ${output}`);
    assert.ok(!fs.existsSync(path.join(repo, '.github')), 'healing nothing until it is fixed');
    cleanup(repo);
  });

  test('a whole yes or no with a severed tail, or a second value after it, is unreadable: no heal, the file as it was', () => {
    // The whole text is one value or it is no answer, so a yes before a broken
    // tail never turns a repo on.
    for (const text of ['{ "enabled": true }{\n', '{ "version": 1, "enabled": false }{\n', '{ "enabled": true }\n{ "enabled": true }\n']) {
      const repo = makeRepo({ settings: text });
      assert.strictEqual(runScript(repo, { args: ['--state'] }).stdout.trim(), 'unreadable', `${JSON.stringify(text)} is no answer`);
      const { output } = runScript(repo);
      assert.ok(!fs.existsSync(path.join(repo, '.github')), `${JSON.stringify(text)}: nothing is written into the repo, got: ${output}`);
      assert.strictEqual(fs.readFileSync(path.join(repo, '.workkit', 'settings.json'), 'utf8'), text, `${JSON.stringify(text)}: the file stands as it was`);
      cleanup(repo);
    }
  });

  test('a malformed roster file: declines cleanly, records nothing, leaves no litter', () => {
    const home = mkTmp('wf-std-');
    fs.writeFileSync(path.join(home, '.repos.json'), '{ this is not json\n');
    const repo = makeRepo({ settings: null });
    const { output } = runScript(repo, { args: ['--decline'], workflowHome: home });
    assert.ok(output.includes('not valid JSON'), `says what is wrong, got: ${output}`);
    assert.strictEqual(fs.readdirSync(home).filter((f) => f.includes('.tmp.')).length, 0, 'and leaves no temp file behind');
    cleanup(repo); cleanup(home);
  });

  test('a symlinked roster file is updated in place, not replaced', () => {
    // This repo's whole model is symlinking config out of ~, so writing over the
    // link would replace it with a regular file and orphan the real one.
    const home = mkTmp('wf-std-');
    const realDir = mkTmp('wf-std-');
    const realFile = path.join(realDir, '.repos.json');
    fs.writeFileSync(realFile, '{\n  "version": 1,\n  "repos": {},\n  "digest": { "hour": 9 }\n}\n');
    fs.symlinkSync(realFile, path.join(home, '.repos.json'));
    const repo = makeRepo({ settings: null });
    runScript(repo, { args: ['--decline'], workflowHome: home });
    assert.ok(fs.lstatSync(path.join(home, '.repos.json')).isSymbolicLink(), 'still a symlink');
    const written = JSON.parse(fs.readFileSync(realFile, 'utf8'));
    assert.strictEqual(written.repos[gitPath(fs.realpathSync(repo))] || written.repos[gitPath(repo)], 'declined', 'the real target got the decline');
    assert.strictEqual(written.digest.hour, 9, 'and an unrelated key survived');
    cleanup(repo); cleanup(home); cleanup(realDir);
  });

  test('declining a repo whose committed file says yes admits it will not take effect', () => {
    const home = mkTmp('wf-std-');
    const repo = makeRepo();
    const { output } = runScript(repo, { args: ['--decline'], workflowHome: home });
    assert.match(output, /committed answer, which wins/, `does not claim a decline it cannot deliver, got: ${output}`);
    assert.strictEqual(runScript(repo, { args: ['--state'], workflowHome: home }).stdout.trim(), 'enabled', 'and the repo file still wins');
    cleanup(repo); cleanup(home);
  });

  test('no jq: a committed enabled:false is still a no, and a file with no enabled key no yes', () => {
    // A committed answer, read on a machine with no jq.
    const binDir = mkTmp('wf-std-');
    // cygpath is the engine's path spelling on Windows (nativePath), as much a
    // need there as git; `which` answers nothing for it on macOS and Linux.
    for (const tool of ['git', 'grep', 'tail', 'head', 'cp', 'mkdir', 'tr', 'cat', 'dirname', 'basename', 'cygpath']) {
      const real = which(tool);
      if (real) linkTool(binDir, real);
    }
    for (const [settings, want] of [['{ "version": 1, "enabled": false }\n', 'disabled'], ['{ "version": 1 }\n', 'undecided']]) {
      const repo = makeRepo({ settings });
      const res = heal(['--state', repo], { PATH: joinPath(binDir, NODE_DIR), WORKFLOW_HOME: path.join(binDir, 'wh') });
      assert.strictEqual((res.stdout || '').trim(), want, `${settings.trim()} on a jq-less machine, stderr: ${res.stderr}`);
      cleanup(repo);
    }
    cleanup(binDir);
  });

  test('the offer line survives a repo path containing a space', () => {
    const parent = mkTmp('wf-std-');
    const repo = path.join(parent, 'has space');
    fs.mkdirSync(repo);
    spawnSync('git', ['init', '-q'], { cwd: repo });
    const { stdout } = runScript(repo, { args: ['--announce'] });
    assert.doesNotMatch(stdout, /--enable [^'"]*has space/, `the suggested command must survive a paste, got: ${stdout}`);
    cleanup(parent);
  });
});
