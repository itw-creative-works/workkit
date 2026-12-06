// Tests for workflow/workkit.js: the kit's allow and ask rules in the global
// ~/.claude/settings.json, kept by the machine steps every setup and update
// runs, the retired ones taken out, and named by doctor when one is missing or retired.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../../lib/harness');
const { IS_WINDOWS, skipWithoutFileLink } = require('../../lib/platform');
const {
  COMMAND_TABLE, RETIRED_WORKER, WORKFLOW_DIR, cleanup, mkWorld, runCli, mkSetupKit,
} = require('./helpers');

// The kit's rules, from the issue's table: one allow rule per `allow` command,
// in the table's order, and nothing else; and an ask rule so a deploy always prompts.
const ALLOWED = COMMAND_TABLE.filter(([, p]) => p === 'allow').map(([c]) => c);
const rule = (command) => `Bash(workkit ${command}:*)`;
const RULES = ALLOWED.map(rule);
const DEPLOY = rule('ship deploy');
const ASK = [DEPLOY];
// The whole ship verb's rule, which let a deploy through with no prompt.
const RETIRED = 'Bash(workkit ship:*)';
const without = (...gone) => RULES.filter((r) => !gone.includes(r));
// A rule of the owner's own, which no kit rule repeats.
const OWNER = 'Bash(ls:*)';
// The owner's own gh rule in the README's spelling, which no retired rule is.
const OWNER_GH = 'Bash(gh issue *)';
// The owner's own read-only git and gh rules, spelled as the ship worker's once were: no retired rule.
const OWNER_READS = [
  'Bash(git diff:*)', 'Bash(git ls-files:*)', 'Bash(git log:*)', 'Bash(git status:*)', 'Bash(git rev-parse:*)',
  'Bash(git stash list:*)', 'Bash(git branch:*)',
  'Bash(gh release view:*)', 'Bash(gh issue list:*)', 'Bash(gh issue view:*)', 'Bash(gh pr checks:*)', 'Bash(gh pr view:*)',
  'Bash(gh run list:*)', 'Bash(gh run view:*)', 'Bash(gh workflow list:*)',
];
// A rule letting a git, gh or npm command run.
const TOOL_RULE = /^Bash\((git|gh|npm) /;

const settingsFile = (world) => path.join(world.claudeHome, 'settings.json');

// The machine's global Claude settings, written as the owner left them.
const seedClaude = (world, text) => {
  fs.mkdirSync(world.claudeHome, { recursive: true });
  fs.writeFileSync(settingsFile(world), text);
};
const seedJson = (world, value) => seedClaude(world, `${JSON.stringify(value, null, 2)}\n`);

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const json = (value) => JSON.stringify(value);

// The attention total doctor ends on, or 0 when it calls everything current.
const attention = (said) => Number((said.match(/(\d+) item\(s\) need attention/) || [0, 0])[1]);

// Whether the allow rule `r` lets `command` run with no prompt, as Claude Code's
// permissions doc reads it: a `:*` suffix is a trailing ` *`, every `*` matches
// any text, and a trailing ` *` that is the rule's only wildcard also matches
// the bare command before it.
const covers = (r, command) => {
  const inner = /^Bash\((.*)\)$/.exec(r);
  if (!inner) return false;
  const pattern = inner[1].replace(/:\*$/, ' *');
  const body = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  if (new RegExp(`^${body}$`).test(command)) return true;
  const stem = pattern.slice(0, -2);
  return pattern.endsWith(' *') && !stem.includes('*') && command === stem;
};

// Each entry of the ship skill's allowed-tools, as the real skill file lists it.
const shipSkillEntries = () => {
  const skill = fs.readFileSync(path.join(path.dirname(WORKFLOW_DIR), 'skills', 'ship', 'SKILL.md'), 'utf8');
  const line = skill.split('\n').find((l) => l.startsWith('allowed-tools:'));
  assert.ok(line, 'the ship skill has an allowed-tools line');
  return line.slice('allowed-tools:'.length).split(',').map((entry) => entry.trim()).filter(Boolean);
};
// The command an entry grants: `Bash(workkit review *)` is `workkit review`.
const commandOf = (entry) => entry.replace(/^Bash\((.*)\)$/, '$1').replace(/ \*$/, '');

describe('workkit: the allow and ask rules in the global settings', () => {
  test('a settings file with none of the rules gains every allow rule in the table\'s order, the ship\'s commit, push and close among them and no git, gh or npm rule, then the ask rule', () => {
    const world = mkWorld();
    seedJson(world, { permissions: { allow: [OWNER] } });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const { allow, ask } = readJson(settingsFile(world)).permissions;
    assert.strictEqual(allow[0], OWNER, `the owner’s rule first, got: ${said}`);
    assert.deepStrictEqual(allow.slice(1), RULES, `then the kit’s, got: ${said}`);
    for (const verb of ['commit', 'push', 'close']) {
      assert.strictEqual(allow.includes(rule(`ship ${verb}`)), true, `the ship ${verb} rule is kept, got: ${json(allow)}`);
    }
    assert.deepStrictEqual(allow.filter((r) => TOOL_RULE.test(r)), [], 'no git, gh or npm rule is added');
    assert.deepStrictEqual(ask, ASK, `the deploy rule is at permissions.ask, got: ${said}`);
    cleanup(world.root);
  });

  test('the 17 retired ship worker write rules are taken out, the owner\'s gh and ls rules keep their places, and the took-the-retired line names each', () => {
    const world = mkWorld();
    const half = RETIRED_WORKER.length / 2;
    seedJson(world, { permissions: { allow: [OWNER, ...RETIRED_WORKER.slice(0, half), OWNER_GH, ...RETIRED_WORKER.slice(half)] } });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const { allow } = readJson(settingsFile(world)).permissions;
    assert.deepStrictEqual(allow.filter((r) => RETIRED_WORKER.includes(r)), [], `no retired rule is left, got: ${said}`);
    assert.deepStrictEqual(allow.slice(0, 2), [OWNER, OWNER_GH], 'the owner\'s two rules stay first, in their order');
    assert.deepStrictEqual(allow.slice(2), RULES, `then the kit's, got: ${said}`);
    const took = said.split('\n').find((l) => l.includes('allow: took the retired'));
    assert.ok(took, `a took-the-retired line, got: ${said}`);
    assert.deepStrictEqual(RETIRED_WORKER.filter((r) => !took.includes(r)), [], `the rules the line leaves out, got: ${took}`);
    cleanup(world.root);
  });

  test('the owner\'s read-only git and gh rules survive the run in their order, beside the retired write rules it takes out', () => {
    const world = mkWorld();
    seedJson(world, { permissions: { allow: [OWNER, ...OWNER_READS, ...RETIRED_WORKER] } });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const { allow } = readJson(settingsFile(world)).permissions;
    assert.deepStrictEqual(allow.slice(0, OWNER_READS.length + 1), [OWNER, ...OWNER_READS], `the owner's read rules stay, got: ${said}`);
    assert.deepStrictEqual(allow.slice(OWNER_READS.length + 1), RULES, `then the kit's, got: ${said}`);
    cleanup(world.root);
  });

  test('a missing settings file gets one holding only the rules, none for a command that runs other code', () => {
    const world = mkWorld();
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(fs.existsSync(settingsFile(world)), `a settings file is made, got: ${said}`);
    const written = readJson(settingsFile(world));
    assert.deepStrictEqual(Object.keys(written), ['permissions'], 'it holds permissions and nothing else');
    const { allow, ask } = written.permissions;
    assert.deepStrictEqual(Object.keys(written.permissions).sort(), ['allow', 'ask'], 'whose keys are the allow and ask lists');
    assert.deepStrictEqual(allow, RULES, `the allow list is the kit's rules, got: ${said}`);
    assert.deepStrictEqual(ask, ASK, `and the ask list the deploy rule, got: ${said}`);
    const runsCode = [...allow, ...ask].filter((r) => /^Bash\(workkit (test|tower|prove|supervise|proof)\b/.test(r));
    assert.deepStrictEqual(runsCode, [], 'no rule names test, tower, prove, supervise or proof');
    assert.ok(![...allow, ...ask].includes('Bash(workkit:*)'), `no rule is the wide one, got: ${json(written)}`);
    assert.ok(!allow.includes(RETIRED), `no allow rule is the whole ship verb, got: ${json(allow)}`);
    assert.ok(!allow.some((r) => r.includes('deploy')), `no allow rule names a deploy, got: ${json(allow)}`);
    cleanup(world.root);
  });

  test('the retired ship rule is taken out, the kit rules a file holds stay where they are, and only the missing ones follow', () => {
    const world = mkWorld();
    // Two kit rules out of the table's order, around the owner's own, so a run
    // that re-sorted or re-appended them would show.
    const kept = [rule('watch'), OWNER, rule('setup')];
    seedJson(world, { permissions: { allow: [kept[0], kept[1], RETIRED, kept[2]] } });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const { allow } = readJson(settingsFile(world)).permissions;
    assert.deepStrictEqual(allow.slice(0, kept.length), kept, `the retired rule is gone and the kept ones stay first, got: ${said}`);
    assert.deepStrictEqual(allow.slice(kept.length), without(rule('watch'), rule('setup')), `the missing kit rules follow them, got: ${said}`);
    cleanup(world.root);
  });

  test('the retired checkpoint rule, whose verb is gone, is taken out, and the owner\'s rule keeps its place', () => {
    const world = mkWorld();
    seedJson(world, { permissions: { allow: [OWNER, 'Bash(workkit checkpoint:*)', ...RULES] } });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const { allow } = readJson(settingsFile(world)).permissions;
    assert.deepStrictEqual(allow, [OWNER, ...RULES], `the checkpoint rule is gone, got: ${said}`);
    cleanup(world.root);
  });

  test('an ask list of the owner\'s keeps its rules in order, its place among the keys, and gains the deploy rule after them', () => {
    const world = mkWorld();
    const before = ['Bash(git push:*)', 'Bash(rm:*)'];
    seedJson(world, { permissions: { deny: ['Bash(sudo:*)'], ask: before, allow: [] } });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const { permissions } = readJson(settingsFile(world));
    assert.deepStrictEqual(permissions.ask, [...before, DEPLOY], `the owner’s ask rules stay first, the deploy rule after, got: ${said}`);
    assert.deepStrictEqual(Object.keys(permissions), ['deny', 'ask', 'allow'], 'and the permissions keys keep their order');
    cleanup(world.root);
  });

  test('a file that holds every rule and no retired one is byte-identical after a run', () => {
    const world = mkWorld();
    // Spaced the way no JSON writer would print it, so a rewrite of the same
    // value still shows in the bytes.
    const text = `{"permissions":{ "allow":${json(RULES)}, "ask":${json(ASK)} },"model":"opus"}`;
    seedClaude(world, text);
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(fs.readFileSync(settingsFile(world), 'utf8'), text, 'the file is not written at all');
    cleanup(world.root);
  });

  for (const key of ['allow', 'ask']) {
    test(`a settings file whose permissions.${key} is not a list is warned about, never written over`, () => {
      const world = mkWorld();
      const text = `${JSON.stringify({ permissions: { [key]: 'Bash(git status:*)' } }, null, 2)}\n`;
      seedClaude(world, text);
      const { code, said } = runCli(world, ['update']);
      assert.strictEqual(code, 0, `a wrong shape is not a crash, got: ${said}`);
      assert.strictEqual(fs.readFileSync(settingsFile(world), 'utf8'), text, 'the owner’s file is untouched');
      assert.ok(said.split('\n').some((l) => l.includes('⚠') && l.includes('settings.json') && l.includes(`permissions.${key}`)), `a warning names the file and the key, got: ${said}`);
      cleanup(world.root);
    });
  }

  test('a symlinked settings file stays a symlink, and its target gains the rules', { skip: skipWithoutFileLink() }, () => {
    const world = mkWorld();
    const target = path.join(world.root, 'dotfiles', 'settings.json');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify({ model: 'opus' }, null, 2)}\n`);
    fs.mkdirSync(world.claudeHome, { recursive: true });
    fs.symlinkSync(target, settingsFile(world));
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(fs.lstatSync(settingsFile(world)).isSymbolicLink(), `the settings file is still a link, got: ${said}`);
    assert.strictEqual(fs.readlinkSync(settingsFile(world)), target, 'pointing where it pointed');
    const written = readJson(target);
    assert.deepStrictEqual(written.permissions.allow, RULES, 'the target holds the allow rules');
    assert.deepStrictEqual(written.permissions.ask, ASK, 'and the ask rule');
    assert.strictEqual(written.model, 'opus', 'and what it held before');
    cleanup(world.root);
  });

  test('every other key, and its order, survives the write', () => {
    const world = mkWorld();
    seedJson(world, {
      model: 'opus',
      permissions: { deny: ['Bash(rm -rf:*)'], allow: [], defaultMode: 'auto' },
      env: { FOO: 'bar' },
      enabledPlugins: { 'workkit@workkit': true },
    });
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const written = readJson(settingsFile(world));
    assert.deepStrictEqual(Object.keys(written), ['model', 'permissions', 'env', 'enabledPlugins'], 'the top-level keys keep their order');
    assert.deepStrictEqual(Object.keys(written.permissions).filter((k) => k !== 'ask'), ['deny', 'allow', 'defaultMode'], 'and so do the permissions keys');
    assert.deepStrictEqual(written.permissions.deny, ['Bash(rm -rf:*)'], 'the deny list is untouched');
    assert.strictEqual(written.permissions.defaultMode, 'auto', 'and so is the mode');
    assert.deepStrictEqual(written.env, { FOO: 'bar' }, 'and the env block');
    assert.deepStrictEqual(written.enabledPlugins, { 'workkit@workkit': true }, 'and the plugins');
    assert.deepStrictEqual(written.permissions.allow, RULES, 'while the allow list gains the rules');
    assert.deepStrictEqual(written.permissions.ask, ASK, 'and the ask list the deploy rule');
    cleanup(world.root);
  });

  test('a settings file that does not parse is warned about, never written over', () => {
    const world = mkWorld();
    const broken = '{ "permissions": {\n';
    seedClaude(world, broken);
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `a broken file is not a crash, got: ${said}`);
    assert.strictEqual(fs.readFileSync(settingsFile(world), 'utf8'), broken, 'the owner’s file is untouched');
    assert.ok(said.split('\n').some((l) => l.includes('⚠') && l.includes('settings.json')), `a warning names the file, got: ${said}`);
    const auto = runCli(world, ['update', '--auto']);
    assert.strictEqual(auto.code, 0, `the daily run finishes, got: ${auto.said}`);
    assert.ok(!auto.said.includes('settings.json'), `and says nothing of it every morning, got: ${auto.said}`);
    assert.strictEqual(fs.readFileSync(settingsFile(world), 'utf8'), broken, 'nor writes it');
    cleanup(world.root);
  });
});

describe('workkit: every machine run keeps the rules', () => {
  // A settings file the owner already has, holding none of the kit's rules.
  const OWNER_FILE = `${JSON.stringify({ model: 'opus' }, null, 2)}\n`;

  // Plain `update` is every case above.
  for (const [name, args, env] of [
    ['setup', ['setup'], {}],
    ['setup --cloud', ['setup', '--cloud'], { CLAUDE_CODE_REMOTE: 'true' }],
    ['update --auto', ['update', '--auto'], {}],
  ]) {
    test(`${name} adds the allow and ask rules to the global settings and takes the retired ship worker rules out`, () => {
      const world = mkWorld({ pluginInstalled: true });
      seedJson(world, { model: 'opus', permissions: { allow: RETIRED_WORKER } });
      const { kit, script } = mkSetupKit();
      const { code, said } = runCli(world, args, { script, env });
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      const written = readJson(settingsFile(world));
      assert.deepStrictEqual(written.permissions.allow, RULES, `${name} leaves the kit's allow rules alone in place, got: ${said}`);
      assert.deepStrictEqual(written.permissions.ask, ASK, `and the ask rule, got: ${said}`);
      assert.strictEqual(written.model, 'opus', 'beside what the file held');
      cleanup(world.root); cleanup(kit);
    });
  }

  // The file can hold secrets, so the edit must not widen who may read it.
  test('setup keeps a 0600 settings file at 0600 while it adds the rules', { skip: IS_WINDOWS && 'Windows has no POSIX file modes to keep' }, () => {
    const world = mkWorld({ pluginInstalled: true });
    seedClaude(world, OWNER_FILE);
    fs.chmodSync(settingsFile(world), 0o600);
    const { kit, script } = mkSetupKit();
    const { code, said } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const written = readJson(settingsFile(world));
    assert.deepStrictEqual(written.permissions.allow, RULES, `the allow rules were written, got: ${said}`);
    assert.deepStrictEqual(written.permissions.ask, ASK, 'and the ask rule');
    assert.strictEqual((fs.statSync(settingsFile(world)).mode & 0o777).toString(8), '600', 'and the file is still owner-only');
    cleanup(world.root); cleanup(kit);
  });

  // The rules one setup run leaves in a file that held none of them, run once
  // for the cases that read them.
  let kept;
  const keptBySetup = () => {
    if (kept) return kept;
    const world = mkWorld({ pluginInstalled: true });
    seedClaude(world, OWNER_FILE);
    const { kit, script } = mkSetupKit();
    const { code, said } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const { permissions } = readJson(settingsFile(world));
    cleanup(world.root); cleanup(kit);
    kept = { ...permissions, said };
    return kept;
  };

  test('the ship skill grants the kit\'s commands alone, each but prove covered by a kept rule, the ship\'s commit, push and close among them and the deploy not', () => {
    const { allow, said } = keptBySetup();
    const entries = shipSkillEntries();
    const commands = entries.map(commandOf);
    assert.deepStrictEqual(commands.filter((c) => /^(git|gh|npm) /.test(c)), [], 'no git, gh or npm command');
    assert.deepStrictEqual(commands.filter((c) => !c.startsWith('workkit ')), [], 'each entry is a workkit command');
    const bare = commands.filter((c) => c !== 'workkit prove' && !allow.some((r) => covers(r, c)));
    assert.deepStrictEqual(bare, [], `each but workkit prove is covered by a kept allow rule, got: ${said}`);
    for (const verb of ['commit', 'push', 'close']) {
      assert.strictEqual(commands.includes(`workkit ship ${verb}`), true, `the skill grants workkit ship ${verb}, got: ${json(entries)}`);
    }
    assert.deepStrictEqual(entries.filter((e) => covers(e, 'workkit ship deploy')), [], 'no entry covers workkit ship deploy');
  });

  test('the deploy still asks: its ask rule is kept and no kept allow rule covers it', () => {
    const { allow, ask, said } = keptBySetup();
    assert.ok(ask.includes(DEPLOY), `permissions.ask holds ${DEPLOY}, got: ${json(ask)}`);
    assert.deepStrictEqual(allow.filter((r) => covers(r, 'workkit ship deploy')), [], `no allow rule lets a deploy through, got: ${said}`);
  });

  test('update --auto on a machine with no ~/.claude creates none', () => {
    const world = mkWorld();
    const { code, said } = runCli(world, ['update', '--auto']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(!fs.existsSync(world.claudeHome), `the daily run makes no ~/.claude, got: ${said}`);
    cleanup(world.root);
  });
});

describe('workkit doctor: the allow and ask rules', () => {
  // Doctor on two machines alike but for the settings file, so the difference
  // in what it says and counts is the rule check's alone.
  const doctorOn = (allow, ask, env) => {
    const world = mkWorld();
    seedJson(world, { permissions: { allow, ask } });
    const res = runCli(world, ['doctor'], { env });
    cleanup(world.root);
    return res;
  };
  // The rule whose absence let auto mode refuse a step of the ship.
  const SETUP = rule('setup');

  test('a missing allow rule is named with workkit setup as its fix, and counted', () => {
    const all = doctorOn(RULES, ASK);
    const short = doctorOn(without(SETUP), ASK);
    assert.strictEqual(short.code, 0, `a report is a report: exit 0, got: ${short.said}`);
    const line = short.said.split('\n').find((l) => l.includes(SETUP));
    assert.ok(line, `the missing rule is named, got: ${short.said}`);
    assert.ok(line.includes('workkit setup'), `with workkit setup as the fix on its line, got: ${line}`);
    assert.strictEqual(attention(short.said), attention(all.said) + 1, 'and it is one more item needing attention');
  });

  test('a missing ask rule is named with permissions.ask and workkit setup as its fix, and counted', () => {
    const all = doctorOn(RULES, ASK);
    const short = doctorOn(RULES, []);
    assert.strictEqual(short.code, 0, `a report is a report: exit 0, got: ${short.said}`);
    const line = short.said.split('\n').find((l) => l.includes(DEPLOY));
    assert.ok(line, `the missing ask rule is named, got: ${short.said}`);
    assert.ok(line.includes('permissions.ask'), `its line names permissions.ask, got: ${line}`);
    assert.ok(line.includes('workkit setup'), `with workkit setup as the fix on its line, got: ${line}`);
    assert.strictEqual(attention(short.said), attention(all.said) + 1, 'and it is one more item needing attention');
  });

  test('in a cloud session the fix a missing rule names is workkit setup --cloud', () => {
    const { said } = doctorOn(without(SETUP), ASK, { CLAUDE_CODE_REMOTE: 'true' });
    const line = said.split('\n').find((l) => l.includes(SETUP));
    assert.ok(line && line.includes('`workkit setup --cloud`'), `the cloud fix on its line, got: ${said}`);
  });

  test('a retired rule still held is named with workkit setup as its fix, and counted', () => {
    const all = doctorOn(RULES, ASK);
    const stale = doctorOn([...RULES, RETIRED], ASK);
    assert.strictEqual(stale.code, 0, `a report is a report: exit 0, got: ${stale.said}`);
    const line = stale.said.split('\n').find((l) => l.includes(RETIRED));
    assert.ok(line && line.includes('workkit setup'), `the retired rule is named with its fix, got: ${stale.said}`);
    assert.strictEqual(attention(stale.said), attention(all.said) + 1, 'and it is one more item needing attention');
  });

  test('each of the 17 retired ship worker write rules still held has its own retired line with workkit setup as its fix, and each is counted', () => {
    const all = doctorOn(RULES, ASK);
    const stale = doctorOn([...RULES, ...RETIRED_WORKER, OWNER_GH], ASK);
    assert.strictEqual(stale.code, 0, `a report is a report: exit 0, got: ${stale.said}`);
    const said = stale.said.split('\n');
    const unnamed = RETIRED_WORKER.filter((r) => !said.some((l) => l.includes(r) && l.includes('retired') && l.includes('workkit setup')));
    assert.deepStrictEqual(unnamed, [], `the retired rules with no line of their own, got: ${stale.said}`);
    assert.strictEqual(attention(stale.said), attention(all.said) + 17, 'and they are 17 more items needing attention');
  });

  test('the owner\'s read-only git and gh rules are no retired rule: doctor names none of them', () => {
    const all = doctorOn(RULES, ASK);
    const held = doctorOn([...RULES, ...OWNER_READS], ASK);
    const named = OWNER_READS.filter((r) => held.said.includes(r));
    assert.deepStrictEqual(named, [], `the read rules doctor names, got: ${held.said}`);
    assert.strictEqual(attention(held.said), attention(all.said), 'and they add no item needing attention');
  });

  test('with every rule present doctor names none of them', () => {
    const { code, said } = doctorOn([OWNER, ...RULES], ['Bash(git push:*)', ...ASK]);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    for (const r of [...RULES, ...ASK]) {
      assert.ok(!said.includes(r), `${r} is not named, got: ${said}`);
    }
  });
});
