// Tests for the commands' own hooks: the router runs each command naming an event
// in hooks/mods/commands.js through withHooks once, so its before hook
// runs before the work and its after hook after a clean exit, only in a repo whose
// own file turns workkit on; the read and plan commands fire none. Each case runs
// workflow/workkit.js in a hooked repo (./helpers.js), a `gh` first on PATH that
// marks each call in the same file the hooks mark, so the order reads from one file.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  NODE_DIR, joinPath, gitPath, stubToolJs, spawnSync,
} = require('../../lib/platform');
const { makeNpmStub, mkPackagesRepo, pub } = require('../../lib/publish-world');
const { mkOriginRepo } = require('../../lib/git-repo');
const {
  WORKFLOW_DIR, HOOK_MARKS, cleanup, mkWorld, runCli, mkSetupKit, hookSettings, hookedRepo, hookMarks,
} = require('./helpers');

const { COMMANDS } = require(path.join(WORKFLOW_DIR, '..', 'hooks', 'mods', 'commands.js'));

const ORIGIN = 'https://github.com/acme/here.git';
const BODY = 'A body for the issue.\n';

// One well-formed call of each write command, past every argument check: the
// commands naming an event, typed, so the wrap case below fails on one added or lost.
const CALLS = {
  setup: [],
  update: [],
  publish: [],
  brief: [],
  'public intake': [],
  'public mirror': ['--all'],
  'public close': ['1.2.3', '5'],
  'issue comment': ['acme/here', '7'],
  'issue create': ['acme/here', '--title', 'A title'],
  'issue edit': ['acme/here', '7', '--add-label', 'status:qa'],
  'issue close': ['acme/here', '7', '--reason', 'not planned'],
  'issue transfer': ['acme/here', '7', 'acme/web'],
  enable: [],
  heal: [],
  note: ['a', 'thought'],
};

const cap = (word) => `${word[0].toUpperCase()}${word.slice(1)}`;

/** Each command a COMMANDS entry naming an event wraps: its words and the event's name, one per write verb. */
const wrapped = () => COMMANDS.filter((entry) => entry.event).flatMap((entry) => (entry.writes || [null]).map((verb) => ({
  label: verb ? `${entry.command} ${verb}` : entry.command,
  name: `${entry.event}${verb ? cap(verb) : ''}`,
})));

/**
 * A `gh` first on PATH that marks `gh <its first two arguments>` in `repo`'s
 * HOOK_MARKS and exits 0; answers the env a run takes, node on its PATH too.
 */
const ghFirst = (world, repo) => {
  const bin = path.join(world.root, `gh-first-${path.basename(repo)}`);
  fs.mkdirSync(bin, { recursive: true });
  stubToolJs(bin, 'gh', `require('fs').appendFileSync(${JSON.stringify(path.join(repo, HOOK_MARKS))}, \`gh \${process.argv.slice(2, 4).join(' ')}\\n\`);`);
  return { PATH: joinPath(bin, NODE_DIR, world.env.PATH) };
};

/** `workkit <words> <args>` in `repo`, the kit copy's entry, BODY on stdin. */
const inRepo = (world, script, repo, words, { env = ghFirst(world, repo) } = {}) => runCli(world, words, {
  script, cwd: repo, env, input: BODY,
});

describe('workkit issue comment: its own hooks', () => {
  test('in an enabled repo: beforeIssueComment, the comment, then afterIssueComment, exit 0', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const repo = hookedRepo({ origin: ORIGIN });
    const { code, said } = inRepo(world, script, repo, ['issue', 'comment', 'acme/here', '7']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(hookMarks(repo), ['beforeIssueComment', 'gh issue comment', 'afterIssueComment'], 'the before hook, the comment, the after hook');
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  test('a failing beforeIssueComment: no comment is made, exit 1', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const repo = hookedRepo({ origin: ORIGIN, failing: ['beforeIssueComment'] });
    const { code, said } = inRepo(world, script, repo, ['issue', 'comment', 'acme/here', '7']);
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.deepStrictEqual(hookMarks(repo), ['beforeIssueComment'], 'the before hook alone: no gh call, no after hook');
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  test('a failing afterIssueComment: the comment stands, exit 1 naming the event', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const repo = hookedRepo({ origin: ORIGIN, failing: ['afterIssueComment'] });
    const { code, said } = inRepo(world, script, repo, ['issue', 'comment', 'acme/here', '7']);
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.deepStrictEqual(hookMarks(repo), ['beforeIssueComment', 'gh issue comment', 'afterIssueComment'], 'the comment was made before the after hook');
    assert.ok(said.includes('afterIssueComment'), `the event named, got: ${said}`);
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });
});

describe('workkit publish: its own hooks', () => {
  test('a publish that did not finish: beforeSitePublish ran, afterSitePublish did not, exit 1', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    fs.writeFileSync(path.join(kit, 'workflow', 'publish.js'), "process.stderr.write('publish: this one broke\\n');\nprocess.exit(1);\n");
    const repo = hookedRepo({ origin: ORIGIN });
    const { code, said } = inRepo(world, script, repo, ['publish']);
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.deepStrictEqual(hookMarks(repo), ['beforeSitePublish'], 'the before hook alone: no after hook for a failed publish');
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });
});

describe('workkit: no hook where the repo\'s own file does not turn workkit on', () => {
  test('issue comment from a repo with no settings, one with no enabled key, or "enabled": false, beside a machine file saying enabled with hooks: the verb runs, no hook does', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const machineMarks = path.join(world.root, 'machine-marks.txt');
    const hook = (event) => [{ command: `echo ${event} >> ${gitPath(machineMarks)}` }];
    fs.mkdirSync(world.workflowHome, { recursive: true });
    fs.writeFileSync(path.join(world.workflowHome, 'settings.json'), `${JSON.stringify({ enabled: true, hooks: { beforeIssueComment: hook('beforeIssueComment'), afterIssueComment: hook('afterIssueComment') } })}\n`);
    const repoHooks = JSON.parse(hookSettings()).hooks;
    for (const [name, settings] of Object.entries({ 'no settings file': null, 'no enabled key': { hooks: repoHooks }, '"enabled": false': { enabled: false, hooks: repoHooks } })) {
      const repo = mkOriginRepo(fs.mkdtempSync(path.join(world.root, 'off-')), 'https://github.com/acme/off.git');
      if (settings) {
        fs.mkdirSync(path.join(repo, '.workkit'));
        fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), `${JSON.stringify(settings)}\n`);
      }
      // The verb itself refuses a repo that does not participate; its own line shows the router reached it.
      const { said } = inRepo(world, script, repo, ['issue', 'comment', 'acme/off', '7']);
      assert.ok(said.split('\n').some((line) => line.startsWith('issue-comment: ')), `${name}: the verb ran, got: ${said}`);
      assert.deepStrictEqual((hookMarks(repo) || []).filter((mark) => !mark.startsWith('gh ')), [], `${name}: no repo hook, got: ${said}`);
      assert.strictEqual(fs.existsSync(machineMarks), false, `${name}: no machine hook`);
    }
    cleanup(world.root); cleanup(kit);
  });

  test('setup outside any repo, its folder, the folder above and home each holding a file saying enabled with beforeSetup and afterSetup, and the machine file declaring them: no hook runs', () => {
    const world = mkWorld({ pluginInstalled: true });
    const { kit, script } = mkSetupKit();
    const marks = path.join(world.root, 'marks.txt');
    const hook = (where, event) => [{ command: `echo ${where} ${event} >> ${gitPath(marks)}` }];
    const hooksOf = (where) => ({ beforeSetup: hook(where, 'beforeSetup'), afterSetup: hook(where, 'afterSetup') });
    const away = path.join(world.root, 'away');
    // A router handing runHooks any of these folders, none a repo, would fire its hooks.
    for (const [where, dir] of [['cwd', away], ['parent', world.root], ['home', world.home]]) {
      fs.mkdirSync(path.join(dir, '.workkit'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.workkit', 'settings.json'), `${JSON.stringify({ enabled: true, hooks: hooksOf(where) })}\n`);
    }
    fs.mkdirSync(world.workflowHome, { recursive: true });
    fs.writeFileSync(path.join(world.workflowHome, 'settings.json'), `${JSON.stringify({ hooks: hooksOf('machine') })}\n`);
    const { said } = runCli(world, ['setup'], { script, cwd: away });
    assert.strictEqual(fs.existsSync(marks) ? fs.readFileSync(marks, 'utf8') : null, null, `no hook ran, got: ${said}`);
    cleanup(world.root); cleanup(kit);
  });

  test('note in a repo whose settings file does not parse, inside a participating repo: exit 1, nothing noted in either, no hook of either runs', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const outer = hookedRepo({ origin: ORIGIN });
    const inner = path.join(outer, 'inner');
    fs.mkdirSync(path.join(inner, '.workkit'), { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: inner });
    // Cut off mid-object: it says enabled and declares every hook, but does not parse.
    fs.writeFileSync(path.join(inner, '.workkit', 'settings.json'), hookSettings().slice(0, -3));
    const { code, said } = inRepo(world, script, inner, ['note', 'a', 'thought']);
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    const captures = [inner, outer].filter((root) => fs.existsSync(path.join(root, '.workkit', 'capture.md')));
    assert.deepStrictEqual(captures, [], 'no capture file made in the broken repo or the one above');
    // ghFirst marks a gh call in the same file, so this reads no issue filed too.
    assert.strictEqual(hookMarks(inner), null, 'no hook in the repo the command ran in');
    assert.strictEqual(hookMarks(outer), null, 'no hook in the repo above');
    cleanup(world.root); cleanup(kit); cleanup(outer);
  });
});

describe('workkit heal and enable: the hooks of the repo named', () => {
  test('heal <B> and enable <B> run from repo A, each before hook failing in both: B\'s before hook ran, A\'s none, exit 1', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    for (const [verb, name] of [['heal', 'Heal'], ['enable', 'Enable']]) {
      const a = hookedRepo({ origin: ORIGIN, failing: [`before${name}`] });
      const b = hookedRepo({ origin: 'https://github.com/acme/there.git', failing: [`before${name}`] });
      const { code, said } = inRepo(world, script, a, [verb, b]);
      assert.strictEqual(code, 1, `${verb}: exit 1, got: ${said}`);
      assert.deepStrictEqual(hookMarks(b), [`before${name}`], `${verb}: the named repo's before hook`);
      assert.strictEqual(hookMarks(a), null, `${verb}: no hook of the repo it ran from`);
      cleanup(a); cleanup(b);
    }
    cleanup(world.root); cleanup(kit);
  });
});

describe('workkit ship items and ship plan: no hook', () => {
  test('ship plan prints the plan and ship items refuses an unknown argument as before, and neither fires a hook', () => {
    const world = mkWorld();
    const npm = makeNpmStub();
    const g = mkPackagesRepo({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
      packages: { 'packages/a': pub('@s/a', '1.0.0') },
    }, { '.workkit/settings.json': hookSettings({ also: ['beforeShipItems', 'afterShipItems', 'beforeShipPlan', 'afterShipPlan'] }) });
    const env = { PATH: joinPath(npm.binDir, NODE_DIR, world.env.PATH) };
    const plan = runCli(world, ['ship', 'plan'], { cwd: g.repo, env });
    assert.strictEqual(plan.code, 0, `ship plan exits 0, got: ${plan.said}`);
    assert.strictEqual(plan.out, 'publish @s/a 1.0.0 scoped\n', 'the plan');
    const items = runCli(world, ['ship', 'items', '--nope'], { cwd: g.repo, env });
    assert.strictEqual(items.code, 2, `ship items refuses the argument, got: ${items.said}`);
    assert.strictEqual(hookMarks(g.repo), null, 'no hook fired');
    cleanup(world.root); cleanup(npm.dir); cleanup(g.dir);
  });
});

describe('workkit: every COMMANDS entry naming an event is wrapped by withHooks once', () => {
  test('each write command, its before hook failing: that hook ran once, nothing else ran, exit 1', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    // The ship's pair fires in its detached body, never the router's process; the ship suite pins it.
    const commands = wrapped().filter(({ label }) => label !== 'ship');
    assert.deepStrictEqual(commands.map(({ label }) => label).sort(), Object.keys(CALLS).sort(), 'the commands naming an event are the ones a call is typed for');
    for (const { label, name } of commands) {
      const repo = hookedRepo({ origin: ORIGIN, failing: [`before${name}`] });
      const { code, said } = inRepo(world, script, repo, [...label.split(' '), ...CALLS[label]]);
      assert.strictEqual(code, 1, `${label}: exit 1, got: ${said}`);
      assert.deepStrictEqual(hookMarks(repo), [`before${name}`], `${label}: its before hook once, and no work, no gh call, no other hook`);
      cleanup(repo);
    }
    cleanup(world.root); cleanup(kit);
  });

  test('each write command, every hook passing: its before hook once, then its after hook once if the work exited 0, and no other hook; issue comment, issue edit and note exit 0', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const clean = ['issue comment', 'issue edit', 'note'];
    // A second wrap anywhere in the run, here or in a program it starts, marks a second before hook.
    for (const { label, name } of wrapped().filter((each) => each.label !== 'ship')) {
      const repo = hookedRepo({ origin: ORIGIN });
      const { code, said } = inRepo(world, script, repo, [...label.split(' '), ...CALLS[label]]);
      if (clean.includes(label)) assert.strictEqual(code, 0, `${label}: exit 0, got: ${said}`);
      const marks = (hookMarks(repo) || []).filter((mark) => !mark.startsWith('gh '));
      assert.deepStrictEqual(marks, [`before${name}`, ...(code === 0 ? [`after${name}`] : [])], `${label}: one pair, in order, got: ${said}`);
      cleanup(repo);
    }
    cleanup(world.root); cleanup(kit);
  });
});
