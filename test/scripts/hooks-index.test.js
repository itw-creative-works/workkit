// Hooks index parity: every hook the kit runs is the hooks module's, read from
// the module itself (the names hooks/register.js and hooks/mods/ log under).
// hooks/hooks.json names the module and nothing else, and the module registers
// on the sixteen events.
const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');

const REPO = path.join(__dirname, '..', '..');
const HOOKS_DIR = path.join(REPO, 'hooks');
const MODS_DIR = path.join(HOOKS_DIR, 'mods');
const HOOKS_JSON = path.join(HOOKS_DIR, 'hooks.json');

// The former shell hooks the module runs; the gh and commit guards run in the
// gh shim's gate and git's own hooks, tree-guard in the git shim.
const MIGRATED = ['docs:change-tracker', 'safety:capture-guard', 'safety:vendor-guard', 'workflow:snapshot'];

// The guards that run outside the module alone, which its files never name; safety:spec-guard runs in both.
const OUTSIDE = [
  'safety:commit-attribution', 'safety:commit-gate', 'safety:commit-language', 'safety:findings-guard', 'safety:issue-guard',
  'safety:proof-guard', 'safety:reach-guard', 'safety:release-taken', 'safety:ship-guard', 'safety:tree-guard',
];

// A hook's name as the module logs it, `<group>:<name>` in single quotes.
const HOOK_NAME = /'((?:docs|manager|safety|workflow):[a-z-]+)'/g;

const wiring = () => JSON.parse(fs.readFileSync(HOOKS_JSON, 'utf8'));

// docs/hooks.md's counts, spelled as words or digits.
const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const NUMBER = '([0-9]+|[A-Za-z]+(?:-[a-z]+)?)';
const numberOf = (word) => {
  if (/^[0-9]+$/.test(word)) return Number(word);
  const [tens, unit] = word.toLowerCase().split('-');
  if (UNITS.includes(tens)) return UNITS.indexOf(tens);
  assert.ok(tens in TENS && (unit === undefined || UNITS.indexOf(unit) > 0), `a count docs/hooks.md spells as a number: ${word}`);
  return TENS[tens] + (unit === undefined ? 0 : UNITS.indexOf(unit));
};

/** Every file under `dir`, recursively, node_modules left out. */
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.name === 'node_modules' || e.name === '.git') return [];
  const full = path.join(dir, e.name);
  return e.isDirectory() ? walk(full) : [full];
});

// Every hook the kit runs: the names the module's files log under.
const moduleHooks = () => {
  const files = [path.join(HOOKS_DIR, 'register.js'), ...walk(MODS_DIR).filter((f) => f.endsWith('.js'))];
  const names = files.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(HOOK_NAME)].map((m) => m[1]));
  assert.ok(names.length > 0, 'the hooks module names no hook');
  return [...new Set(names)].sort();
};

// Each event the hooks module registers a handler on, read by calling its
// register with an `on` that records instead of hooking.
const moduleEvents = () => {
  const events = [];
  const on = (event) => {
    events.push(event);
    const chain = { catch: () => chain };
    return chain;
  };
  require(path.join(HOOKS_DIR, 'register.js')).register(on, {});
  assert.ok(events.length > 0, 'hooks/register.js registers no handler');
  return [...new Set(events)].sort();
};

describe('hooks: hooks.json and the hooks folder', () => {
  test('hooks.json holds only `modules`, naming ./register.js, and the file is there', () => {
    const json = wiring();
    assert.deepStrictEqual(Object.keys(json), ['modules'], 'the one key');
    assert.ok(Array.isArray(json.modules), `modules is a list, got: ${JSON.stringify(json.modules)}`);
    assert.deepStrictEqual(json.modules, ['./register.js'], 'the one module');
    assert.ok(fs.existsSync(path.join(HOOKS_DIR, 'register.js')), 'hooks/register.js exists');
  });

  test('the module registers on the sixteen events and nothing else', () => {
    const sixteen = [
      'agent.spawn', 'classic.PostToolUse', 'classic.PostToolUseFailure', 'classic.PreToolUse', 'classic.SessionStart',
      'classic.Stop', 'classic.SubagentStart', 'classic.SubagentStop', 'classic.UserPromptSubmit', 'engine.create', 'prompt.submit',
      'session.end', 'tool.call', 'workkit.holdAwake', 'workkit.letSleep', 'workkit.runBeside',
    ];
    assert.deepStrictEqual(moduleEvents(), sixteen, 'the events hooks/register.js hooks');
  });

  test('case 65: docs/hooks.md\'s counts match the code: its in-process count is the hooks the module names, and the whole is that plus the guards outside', () => {
    const doc = fs.readFileSync(path.join(REPO, 'docs', 'hooks.md'), 'utf8');
    const totals = [...doc.matchAll(new RegExp(`Of the ${NUMBER} hooks, ${NUMBER} run`, 'gi'))].map((m) => [numberOf(m[1]), numberOf(m[2])]);
    const outside = [...doc.matchAll(new RegExp(`^\\s*-?\\s*${NUMBER} guards run in the`, 'gim'))].map((m) => numberOf(m[1]));
    assert.ok(totals.length > 0, 'docs/hooks.md states its hook counts');
    assert.ok(outside.length > 0, 'docs/hooks.md states how many guards run outside the module');
    const inProcess = moduleHooks().length;
    for (const [whole, inside] of totals) {
      assert.strictEqual(inside, inProcess, 'the in-process count against the hooks the module names');
      for (const n of outside) assert.strictEqual(whole, inside + n, 'the whole count against in-process plus the guards outside');
    }
  });

  test('case 27: docs/hooks.md holds one section per hook, each one the module names and each guard outside it, safety:ship-guard among them', () => {
    const doc = fs.readFileSync(path.join(REPO, 'docs', 'hooks.md'), 'utf8');
    const sections = [...doc.matchAll(/^### `((?:docs|manager|safety|workflow):[a-z-]+)`/gm)].map((m) => m[1]).sort();
    assert.deepStrictEqual(sections, [...new Set([...moduleHooks(), ...OUTSIDE])].sort(), 'the hooks docs/hooks.md gives a section');
  });

  test('case 65: docs/hooks.md\'s hook table holds one row per hook, and its handler table names each hook the module runs, workflow:batch and workflow:pass among them', () => {
    const doc = fs.readFileSync(path.join(REPO, 'docs', 'hooks.md'), 'utf8');
    const hooks = [...new Set([...moduleHooks(), ...OUTSIDE])].sort();
    assert.ok(hooks.includes('workflow:batch'), 'the hooks the kit runs');
    assert.ok(hooks.includes('workflow:pass'), 'the hooks the kit runs');
    const rows = [...doc.matchAll(/^\| `((?:docs|manager|safety|workflow):[a-z-]+)` \|/gm)].map((m) => m[1]).sort();
    assert.deepStrictEqual(rows, hooks, 'the hook table\'s rows');
    const passRow = doc.split('\n').find((line) => line.startsWith('| `safety:owner-pass` |')) ?? '';
    const events = [...passRow.split('|')[2].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    assert.deepStrictEqual(events, ['classic.UserPromptSubmit', 'classic.Stop'], 'safety:owner-pass reads his message and records the reply\'s asks');
    const handlers = doc.slice(doc.indexOf('\n| Handler |')).split('\n\n')[0];
    const stop = handlers.split('\n').find((line) => line.startsWith('| `classic.Stop` |')) ?? '';
    assert.ok(stop.includes('`safety:owner-pass`'), `the stop\'s handler row names safety:owner-pass, got: ${stop}`);
    const unnamed = moduleHooks().filter((name) => !handlers.includes(`\`${name}\``));
    assert.deepStrictEqual(unnamed, [], 'the hooks no handler row names');
  });

  test('the module names every hook, the four former shell hooks it still runs among them', () => {
    const missing = MIGRATED.filter((name) => !moduleHooks().includes(name));
    assert.deepStrictEqual(missing, [], 'the former shell hooks the module does not name');
  });
});
