// Tests for the one settings view in hooks/mods/settings.js: the kit defaults, the
// machine file, then the repo file, merged key by key, the more specific winning, and
// `enabled` the repo file's alone. Every file reaches the loader through a case's read
// function; the kit defaults are the real defaults/settings.json unless a case replaces them.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { parserSays } = require('../lib/json-words');

const KIT_DEFAULTS = path.join(__dirname, '..', '..', 'defaults', 'settings.json');
// The event list, whose own suite pins it to the issue's event table.
const HOOKS_LIB = path.join(__dirname, '..', '..', 'workflow', 'lib', 'hooks.js');

const HOME = '/w/home';
const ROOT = '/w/repo';
const KIT = '/w/kit';
const USER = `${HOME}/.workkit/settings.json`;

/**
 * One world's read: `repo` and `user` the two files' bodies (a string as written,
 * an object as JSON, undefined for no file), `defaults` the kit file's text in
 * place of the real one (null for no file), `machine` where the machine file sits.
 */
const world = ({
  repo, user, defaults, machine = USER,
}) => {
  const files = {};
  const put = (p, body) => { if (body !== undefined) files[p] = typeof body === 'string' ? body : JSON.stringify(body); };
  put(machine, user);
  put(`${ROOT}/.workkit/settings.json`, repo);
  const read = (p) => {
    const at = String(p).replace(/\\/g, '/');
    if (at !== `${KIT}/defaults/settings.json`) return files[at] ?? null;
    if (defaults !== undefined) return defaults;
    return fs.existsSync(KIT_DEFAULTS) ? fs.readFileSync(KIT_DEFAULTS, 'utf8') : null;
  };
  return { read };
};

/** The merged view a world gives the repo at ROOT, or no repo at all when `root` is null. */
const view = (w, root = ROOT) => mods('settings').loadSettings(w.read, { kit: KIT, root, user: USER });

/** The faults the same world's merge set aside, over `read` in place of the world's own when given. */
const faults = (w, read = w.read) => mods('settings').settingsFaults(read, { kit: KIT, root: ROOT, user: USER });

// A fault's line names its file as the loader spells it, so a Windows separator is read as `/`.
const slashed = (found) => found.map(({ line }) => line.replace(/\\/g, '/'));

const REPO_FILE = `${ROOT}/.workkit/settings.json`;

describe('settings: a key set in neither file', () => {
  test('reads the kit default: enabled and findings.file false, an empty hooks list for every event and no other, the unset keys null', async () => {
    const s = await view(world({}));
    assert.strictEqual(s.enabled, false, 'enabled');
    assert.strictEqual(s.findings.file, false, 'findings.file');
    const { EVENTS } = require(HOOKS_LIB);
    assert.deepStrictEqual(s.hooks, Object.fromEntries([...EVENTS].map((event) => [event, []])), 'the defaults and the event list agree');
    assert.strictEqual(s.tests.budget, null, 'tests.budget');
    assert.strictEqual(s.public, null, 'public');
    assert.strictEqual(s.site.publish, null, 'site.publish');
  });

  test('reads the manager block of the kit defaults: rewrite, on, and its three tiers', async () => {
    const s = await view(world({ repo: { enabled: true }, user: {} }));
    assert.deepStrictEqual(s.manager, { mode: 'rewrite', enabled: true, tiers: { frontier: 'fable', workhorse: 'opus', fast: 'sonnet' } }, 'manager');
  });
});

describe('settings: the machine file, then the repo file', () => {
  test('the machine file sets a key the repo file does not: the machine value', async () => {
    const s = await view(world({ repo: { enabled: true }, user: { findings: { file: true } } }));
    assert.strictEqual(s.findings.file, true, 'the machine file answers');
  });

  test('both set it: the repo value, false included', async () => {
    const off = await view(world({ repo: { enabled: true, findings: { file: false } }, user: { findings: { file: true } } }));
    assert.strictEqual(off.findings.file, false, 'a repo false beats a machine true');
    const on = await view(world({ repo: { enabled: true, findings: { file: true } }, user: { findings: { file: false } } }));
    assert.strictEqual(on.findings.file, true, 'a repo true beats a machine false');
  });

  test('key by key: a nested key from each layer and the default beside them', async () => {
    const s = await view(world({ repo: { enabled: true, site: { url: 'acme.dev' } }, user: { site: { repo: 'acme/home' } } }));
    assert.deepStrictEqual([s.site.repo, s.site.url, s.site.publish], ['acme/home', 'acme.dev', null], 'site.repo, site.url, site.publish');
  });

  test('outside any repo: the machine file over the defaults', async () => {
    const s = await view(world({ user: { findings: { file: true } } }), null);
    assert.strictEqual(s.findings.file, true, 'the machine file answers');
  });

  test('a machine or repo file that does not parse adds nothing, and the layers under it still answer', async () => {
    const repoBroken = await view(world({ repo: '{ "findings": ', user: { findings: { file: true } } }));
    assert.strictEqual(repoBroken.findings.file, true, 'a broken repo file: the machine file answers');
    const userBroken = await view(world({ repo: { enabled: true, tests: { budget: 4 } }, user: '{ "findings": ' }));
    assert.deepStrictEqual([userBroken.tests.budget, userBroken.findings.file], [4, false], 'a broken machine file: the repo file and the defaults answer');
  });

  test('WORKKIT_USER_DIR moves the machine file', async () => {
    const w = world({ user: { findings: { file: true } }, machine: '/w/moved/settings.json' });
    const moved = await mods('settings').rootSettings(ROOT, { HOME, WORKKIT_USER_DIR: '/w/moved' }, { read: w.read, pluginRoot: KIT });
    assert.strictEqual(moved.findings.file, true, 'the file under WORKKIT_USER_DIR answers');
  });
});

describe('settings: null and arrays', () => {
  test('a null in a higher layer leaves the lower layer\'s value', async () => {
    const s = await view(world({
      repo: { enabled: true, tests: { budget: null }, site: null },
      user: { tests: { budget: 5 }, site: { repo: 'acme/home' }, hooks: { afterRelease: null } },
    }));
    assert.strictEqual(s.tests.budget, 5, 'a repo null leaves the machine budget');
    assert.strictEqual(s.site.repo, 'acme/home', 'a repo null object leaves the machine one');
    assert.deepStrictEqual(s.hooks.afterRelease, [], 'a machine null leaves the default list');
  });

  test('a higher-layer value whose type differs from an object default is skipped like a null', async () => {
    const s = await view(world({ repo: { enabled: true, identity: 'x' }, user: { manager: 'off' } }));
    assert.deepStrictEqual(s.manager, { mode: 'rewrite', enabled: true, tiers: { frontier: 'fable', workhorse: 'opus', fast: 'sonnet' } },
      'a string manager keeps the default block');
    assert.strictEqual(s.identity.tokenUrl, 'https://workkit.itwcreativeworks.com/token', 'a string identity keeps the default tokenUrl');
  });

  test('an array in a higher layer replaces the lower one, never appends to it', async () => {
    const s = await view(world({
      repo: { enabled: true, proof: { rootOnly: ['c'] }, hooks: { afterRelease: [{ command: 'two' }] } },
      user: { proof: { rootOnly: ['a', 'b'] }, hooks: { afterRelease: [{ command: 'one' }] } },
    }));
    assert.deepStrictEqual(s.proof.rootOnly, ['c'], 'proof.rootOnly');
    assert.deepStrictEqual(s.hooks.afterRelease, [{ command: 'two' }], 'hooks.afterRelease');
  });
});

describe('settings: enabled is the repo file\'s alone', () => {
  test('a machine "enabled": true turns no repo on: no repo file, one with no key, and no repo at all read false', async () => {
    const user = { enabled: true };
    assert.strictEqual((await view(world({ user }))).enabled, false, 'no repo file');
    assert.strictEqual((await view(world({ user, repo: {} }))).enabled, false, 'a repo file with no enabled key');
    assert.strictEqual((await view(world({ user }), null)).enabled, false, 'no repo');
  });

  test('the repo file\'s own value wins over a machine value either way', async () => {
    assert.strictEqual((await view(world({ repo: { enabled: true }, user: { enabled: false } }))).enabled, true, 'a repo true');
    assert.strictEqual((await view(world({ repo: { enabled: false }, user: { enabled: true } }))).enabled, false, 'a repo false');
  });
});

describe('settings: the kit defaults file is required', () => {
  test('a missing or unparsable defaults file is an error naming the file, never a silent fallback', () => {
    for (const [what, defaults] of [['missing', null], ['unparsable', '{ "enabled": ']]) {
      assert.throws(() => view(world({ defaults, user: { findings: { file: true } }, repo: { enabled: true } })), { message: /defaults[\\/]settings\.json/ }, `${what}: the read throws, the error naming the file`);
    }
  });
});

describe('settings: settingsFaults names each value the merge set aside', () => {
  test('case 1: a clean machine file and repo file: no fault', () => {
    assert.deepStrictEqual(faults(world({ repo: { enabled: true, site: { url: 'acme.dev' } }, user: { findings: { file: true } } })), [], 'no line');
  });

  test('case 2: a repo proof that is an array: one line naming the repo file and proof', () => {
    assert.deepStrictEqual(slashed(faults(world({ repo: { enabled: true, proof: ['backend'] } }))),
      [`${REPO_FILE}: proof is not an object, so the value below it stands`], 'the proof line');
  });

  test('case 3: a repo file that does not parse: one line, the file adds nothing', () => {
    assert.deepStrictEqual(slashed(faults(world({ repo: '{ not json' }))), [`${REPO_FILE} is not valid JSON: ${parserSays('{ not json')}, so it adds nothing`], 'the parse line');
  });

  test('case 36: a machine file with a stray comma: one line with the file and settingsFault\'s words; one that holds null: none', () => {
    const comma = '{ "findings": { "file": true }, }';
    assert.deepStrictEqual(slashed(faults(world({ repo: { enabled: true }, user: comma }))),
      [`${USER} is not valid JSON: ${parserSays(comma)}, so it adds nothing`], 'the stray comma');
    assert.deepStrictEqual(faults(world({ repo: { enabled: true }, user: 'null' })), [], 'null adds nothing, and is no fault');
  });

  test('case 4: a machine file that parses to an array is a fault; an empty or blank one is none', () => {
    assert.deepStrictEqual(slashed(faults(world({ repo: { enabled: true }, user: '[]' }))),
      [`${USER} is not a JSON object, so it adds nothing`], 'an array');
    for (const user of ['', '  \n']) {
      assert.deepStrictEqual(faults(world({ repo: { enabled: true }, user })), [], `the text ${JSON.stringify(user)}`);
    }
  });

  test('case 5: a machine manager that is a string, or a tiers that is, is a fault naming the dotted key; an object or a null is none', () => {
    const line = (key) => `${USER}: ${key} is not an object, so the value below it stands`;
    assert.deepStrictEqual(slashed(faults(world({ repo: { enabled: true }, user: { manager: 'off' } }))), [line('manager')], 'a string manager');
    assert.deepStrictEqual(slashed(faults(world({ repo: { enabled: true }, user: { manager: { tiers: 'x' } } }))), [line('manager.tiers')], 'a string tiers');
    assert.deepStrictEqual(faults(world({ repo: { enabled: true }, user: { manager: { enabled: true }, site: null } })), [], 'an object manager and a null site');
  });

  test('case 6: an async read answers a promise of the same lines', async () => {
    const w = world({ repo: { enabled: true, proof: ['backend'] } });
    const answer = faults(w, async (p) => w.read(p));
    assert.strictEqual(typeof answer.then, 'function', `a promise, got: ${answer}`);
    assert.deepStrictEqual(slashed(await answer), [`${REPO_FILE}: proof is not an object, so the value below it stands`], 'the proof line');
  });

  test('case 7: each fault is its file, its dotted key (null for a whole file) and its line', () => {
    assert.deepStrictEqual(faults(world({ repo: '{ not json', user: { manager: { tiers: 'x' } } })), [
      { file: USER, key: 'manager.tiers', line: `${USER}: manager.tiers is not an object, so the value below it stands` },
      { file: REPO_FILE, key: null, line: `${REPO_FILE} is not valid JSON: ${parserSays('{ not json')}, so it adds nothing` },
    ], 'the two faults in walk order');
  });

  test('case 8: faultsUnder answers the faults whose key is the prefix or under it, in order', () => {
    const at = (key) => ({ file: USER, key, line: `${key}` });
    const found = [at('proof'), at(null), at('proofing'), at('hooks.afterRelease'), at('proof.rootOnly')];
    assert.deepStrictEqual(mods('settings').faultsUnder(found, 'proof'), [at('proof'), at('proof.rootOnly')], 'proof and proof.rootOnly alone');
    assert.deepStrictEqual(mods('settings').faultsUnder(found, 'identity'), [], 'none under identity');
  });

  test('case 9: a missing or unparsable defaults file throws the error loadSettings throws', () => {
    for (const [what, defaults] of [['missing', null], ['unparsable', '{ "enabled": ']]) {
      const w = world({ defaults, repo: { enabled: true } });
      assert.throws(() => faults(w), (err) => {
        assert.throws(() => view(w), { message: err.message }, `${what}: the same error`);
        return true;
      }, `${what}: settingsFaults throws`);
    }
  });
});

describe('settings: settingsFault says why a settings text cannot be used', () => {
  test('case 10: a stray comma, a list and a file that did not open: its fault, the parser\'s words among them; a blank text, null and any object: none', () => {
    const { settingsFault } = mods('settings');
    const comma = '{ "enabled": true, }';
    assert.strictEqual(settingsFault(comma), `is not valid JSON: ${parserSays(comma)}`, 'a stray comma');
    assert.strictEqual(settingsFault('[]'), 'is not a JSON object', 'a list');
    assert.strictEqual(settingsFault(null), 'cannot be opened', 'no text for a file that is there');
    for (const text of ['', '  \n', 'null', '{}', '{ "enabled": false }']) {
      assert.strictEqual(settingsFault(text), null, `the text ${JSON.stringify(text)}`);
    }
  });

  test('case 10: the parser\'s words quote the lines around the fault: said on one line', () => {
    const text = '{\n  "enabled": yes\n}\n';
    const words = parserSays(text);
    assert.match(words, /\n/, 'the parser quotes more than one line here');
    const fault = mods('settings').settingsFault(text);
    assert.doesNotMatch(fault, /[\r\n]/, `one line, got: ${JSON.stringify(fault)}`);
    assert.ok(fault.startsWith(`is not valid JSON: ${words.split('\n')[0].trimEnd()}`), `opening with the parser's words, got: ${fault}`);
  });
});

describe('settings: the wiring suites\' copy of the defaults', () => {
  test('mod-fixtures.mjs DEFAULTS is defaults/settings.json, value for value', () => {
    const { DEFAULTS } = require('../lib/mod-fixtures.mjs');
    assert.deepStrictEqual(DEFAULTS, JSON.parse(fs.readFileSync(KIT_DEFAULTS, 'utf8')), 'the copy the mod world serves');
  });
});

describe('settings: findingsOn and findingsRoute over the merged view', () => {
  test('findingsOn: true only when findings.file reads true, absent reading the default off', async () => {
    const { findingsOn } = mods('settings');
    assert.strictEqual(findingsOn(await view(world({ user: { findings: { file: true } } }))), true, 'true reads on');
    assert.strictEqual(findingsOn(await view(world({ user: { findings: { file: false } } }))), false, 'false reads off');
    assert.strictEqual(findingsOn(await view(world({ user: {} }))), false, 'an absent key reads off');
  });

  test('findingsRoute: off and absent both name the chat route, on files a status:inbox issue', async () => {
    const { findingsRoute } = mods('settings');
    for (const user of [{ findings: { file: false } }, {}]) {
      const said = findingsRoute(await view(world({ user })));
      assert.ok(said.includes('chat under 🧭 Findings') && said.includes('file or drop'), `the chat route, got: ${said}`);
      assert.ok(!said.includes('status:inbox'), `files nothing, got: ${said}`);
    }
    const on = findingsRoute(await view(world({ user: { findings: { file: true } } })));
    assert.ok(on.includes('status:inbox'), `and on files a status:inbox issue, got: ${on}`);
  });
});

describe('settings: askRule over the merged view', () => {
  test('askRule: no decisions key in either file reads the default, some, in one sentence naming the rule\'s home', async () => {
    assert.strictEqual(mods('settings').askRule(await view(world({ repo: { enabled: true }, user: {} }))),
      'decisions.ask is some: ask the owner by docs/project-state.md § Who decides.', 'the sentence');
  });

  test('askRule: the machine file sets few for a repo that sets none', async () => {
    assert.strictEqual(mods('settings').askRule(await view(world({ repo: { enabled: true }, user: { decisions: { ask: 'few' } } }))),
      'decisions.ask is few: ask the owner by docs/project-state.md § Who decides.', 'the machine value');
  });

  test('askRule: a repo all wins over a machine few', async () => {
    const w = world({ repo: { enabled: true, decisions: { ask: 'all' } }, user: { decisions: { ask: 'few' } } });
    assert.strictEqual(mods('settings').askRule(await view(w)),
      'decisions.ask is all: ask the owner by docs/project-state.md § Who decides.', 'the repo value');
  });

  test('askRule: a value that is none of the three asks every choice, the sentence showing it, and nothing is thrown', async () => {
    for (const [ask, shown] of [['often', '"often"'], [true, 'true']]) {
      assert.strictEqual(mods('settings').askRule(await view(world({ repo: { enabled: true, decisions: { ask } } }))),
        `decisions.ask must be all, some or few (got ${shown}), so ask the owner every choice and tell him (docs/project-state.md § Who decides).`, `the value ${shown}`);
    }
  });
});

describe('settings: autoEnableOn over the view with no repo', () => {
  test('autoEnableOn: the machine file\'s true alone is on; absent, false, null, an object or a string is off', async () => {
    const { autoEnableOn } = mods('settings');
    const read = async (user) => autoEnableOn(await view(world({ user }), null));
    assert.strictEqual(await read({ autoEnable: true }), true, 'true');
    for (const user of [{}, { autoEnable: false }, { autoEnable: null }, { autoEnable: { on: true } }, { autoEnable: 'true' }]) {
      assert.strictEqual(await read(user), false, JSON.stringify(user));
    }
  });
});

describe('settings: attributionOff over the merged view', () => {
  test('attributionOff: an absent commit.attribution, or a true one, reads false', async () => {
    const { attributionOff } = mods('settings');
    assert.strictEqual(attributionOff(await view(world({ repo: { enabled: true } }))), false, 'absent');
    assert.strictEqual(attributionOff(await view(world({ repo: { enabled: true, commit: { attribution: true } } }))), false, 'true');
  });

  test('attributionOff: false in the repo file or the machine file reads true, a repo true winning over a machine false', async () => {
    const { attributionOff } = mods('settings');
    const off = { commit: { attribution: false } };
    assert.strictEqual(attributionOff(await view(world({ repo: { enabled: true, ...off } }))), true, 'the repo file says false');
    assert.strictEqual(attributionOff(await view(world({ repo: { enabled: true }, user: off }))), true, 'the machine file says false');
    assert.strictEqual(attributionOff(await view(world({ repo: { enabled: true, commit: { attribution: true } }, user: off }))), false, 'the repo true wins');
  });
});

describe('settings: bulletsOn and shapePaths over the merged view', () => {
  test('bulletsOn: the machine file true and no repo value turns the check on, a repo false keeps it off', async () => {
    const { bulletsOn } = mods('settings');
    const user = { docs: { bullets: true } };
    assert.strictEqual(bulletsOn(await view(world({ user, repo: { enabled: true } }))), true, 'the machine value answers');
    assert.strictEqual(bulletsOn(await view(world({ user, repo: { enabled: true, docs: { bullets: false } } }))), false, 'the repo false wins');
  });

  test('shapePaths: the kit default is AGENTS.md, README.md and docs/', async () => {
    assert.deepStrictEqual(mods('settings').shapePaths(await view(world({ repo: { enabled: true } }))), ['AGENTS.md', 'README.md', 'docs/'], 'the default set');
  });

  test('shapePaths: the machine file sets the set for a repo that sets none, and a repo value wins over it', async () => {
    const { shapePaths } = mods('settings');
    const user = { docs: { paths: ['handbook/'] } };
    assert.deepStrictEqual(shapePaths(await view(world({ user, repo: { enabled: true } }))), ['handbook/'], 'the machine set');
    assert.deepStrictEqual(shapePaths(await view(world({ user, repo: { enabled: true, docs: { paths: ['./'] } } }))), ['./'], 'the repo set');
  });

  test('shapePaths: a value that is not an array of strings answers null', () => {
    const { shapePaths } = mods('settings');
    for (const paths of ['docs/', ['docs/', 7], { docs: true }]) {
      assert.strictEqual(shapePaths({ docs: { bullets: true, paths } }), null, `${JSON.stringify(paths)} answers null`);
    }
  });

  test('shapePaths: an entry that can match nothing answers null, and an empty array stands', () => {
    const { shapePaths } = mods('settings');
    for (const paths of [['docs'], ['.'], ['/docs/'], ['docs\\a.md']]) {
      assert.strictEqual(shapePaths({ docs: { bullets: true, paths } }), null, `${JSON.stringify(paths)} answers null`);
    }
    assert.deepStrictEqual(shapePaths({ docs: { bullets: true, paths: [] } }), [], 'an empty set is valid');
  });
});

describe('settings: checkMinutes over the merged view', () => {
  test('checkMinutes: the kit default is 5', async () => {
    assert.strictEqual(mods('settings').checkMinutes(await view(world({ repo: { enabled: true } }))), 5, 'the default check');
  });

  test('checkMinutes: the machine file sets it for a repo that sets none, and a repo value wins over it, a fraction included', async () => {
    const { checkMinutes } = mods('settings');
    const user = { tests: { check: 2 } };
    assert.strictEqual(checkMinutes(await view(world({ user, repo: { enabled: true } }))), 2, 'the machine value');
    assert.strictEqual(checkMinutes(await view(world({ user, repo: { enabled: true, tests: { check: 0.5 } } }))), 0.5, 'the repo value');
  });

  test('checkMinutes: 0, a negative number or a word throws the line naming the key and the value', () => {
    const { checkMinutes } = mods('settings');
    for (const check of [0, -1, 'five']) {
      assert.throws(() => checkMinutes({ tests: { check } }), { message: `tests.check must be a number of minutes above 0 (got ${JSON.stringify(check)})` }, `${JSON.stringify(check)}: the line`);
    }
  });

  test('checkMinutes: 1e999 in the repo file, an infinite number, throws the line naming the key and the value as Infinity', async () => {
    const { checkMinutes } = mods('settings');
    const s = await view(world({ repo: '{ "enabled": true, "tests": { "check": 1e999 } }\n' }));
    assert.throws(() => checkMinutes(s), { message: 'tests.check must be a number of minutes above 0 (got Infinity)' }, 'the line');
  });
});

describe('settings: snapshotDays over the merged view', () => {
  test('snapshotDays: the kit default is 7', async () => {
    assert.strictEqual(mods('settings').snapshotDays(await view(world({ repo: { enabled: true } }))), 7, 'the default days');
  });

  test('snapshotDays: a machine 30 stands for a repo that sets none, and a repo 0.5, or false for no limit, wins over it', async () => {
    const { snapshotDays } = mods('settings');
    const user = { snapshot: { keepDays: 30 } };
    const read = async (keepDays) => snapshotDays(await view(world({ user, repo: { enabled: true, snapshot: { keepDays } } })));
    assert.strictEqual(await read(undefined), 30, 'the machine value');
    assert.strictEqual(await read(0.5), 0.5, 'the repo value');
    assert.strictEqual(await read(false), null, 'the repo false');
  });

  test('snapshotDays: 0, a negative or infinite number, a word or true throws the line naming the key and the value', () => {
    const { snapshotDays } = mods('settings');
    for (const [keepDays, shown] of [[0, '0'], [-1, '-1'], [Infinity, 'Infinity'], ['seven', '"seven"'], [true, 'true']]) {
      assert.throws(() => snapshotDays({ snapshot: { keepDays } }), { message: `snapshot.keepDays must be a number of days above 0, or false (got ${shown})` }, `${shown}: the line`);
    }
  });
});

describe('settings: batchCaps over the merged view', () => {
  test('batchCaps: the kit defaults and no other settings answer 10 batches of 40 issues', async () => {
    assert.deepStrictEqual(mods('settings').batchCaps(await view(world({}))), { maxBatches: 10, maxSize: 40 }, 'the default caps');
  });

  test('batchCaps: the machine file sets maxSize 60 for a repo that sets none, and a repo 25 wins over it', async () => {
    const { batchCaps } = mods('settings');
    const user = { batch: { maxSize: 60 } };
    assert.strictEqual(batchCaps(await view(world({ user, repo: { enabled: true } }))).maxSize, 60, 'the machine value');
    assert.strictEqual(batchCaps(await view(world({ user, repo: { enabled: true, batch: { maxSize: 25 } } }))).maxSize, 25, 'the repo value');
  });

  test('batchCaps: 0, a negative, a fraction, a string or true throws the line naming the key and the value', () => {
    const { batchCaps } = mods('settings');
    for (const maxSize of [0, -1, 2.5, '40', true]) {
      assert.throws(() => batchCaps({ batch: { maxBatches: 10, maxSize } }), { message: `batch.maxSize must be a whole number above 0 (got ${JSON.stringify(maxSize)})` }, `${JSON.stringify(maxSize)}: the line`);
    }
  });

  test('batchCaps: both keys bad throws the line naming batch.maxBatches', () => {
    assert.throws(() => mods('settings').batchCaps({ batch: { maxBatches: 0, maxSize: 'x' } }), { message: 'batch.maxBatches must be a whole number above 0 (got 0)' }, 'the maxBatches line');
  });
});

describe('settings: proofHomeFiles over the merged view', () => {
  test('proofHomeFiles: none by default, and a list of files below the home as it is given', async () => {
    const { proofHomeFiles } = mods('settings');
    assert.deepStrictEqual(proofHomeFiles(await view(world({ repo: { enabled: true } }))), []);
    assert.deepStrictEqual(proofHomeFiles({ proof: { homeFiles: ['.tool/list.json'] } }), ['.tool/list.json']);
  });

  test('proofHomeFiles: anything but a list of such paths throws, naming the key and the value', () => {
    const { proofHomeFiles } = mods('settings');
    for (const value of ['.tool/list.json', null, [''], [3], ['/etc/hosts'], ['C:\\x'], ['../beside'], ['.tool/../../beside'], ['~/.tool/list.json']]) {
      assert.throws(() => proofHomeFiles({ proof: { homeFiles: value } }), (err) => err.message.startsWith('proof.homeFiles ') && err.message.endsWith(`(got ${JSON.stringify(value)})`), JSON.stringify(value));
    }
  });
});

describe('settings: cloudTests over the merged view', () => {
  const DEFAULT_CLOUD = {
    when: 'never', minutes: 5, load: 2, parts: 8, maxPerHour: 30, provider: 'claude',
  };

  test('cloudTests: the six kit defaults; the machine file sets one for a repo that sets none, and a repo value wins over it', async () => {
    const { cloudTests } = mods('settings');
    const user = { tests: { cloud: { when: 'busy', parts: 4 } } };
    assert.deepStrictEqual(cloudTests(await view(world({ repo: { enabled: true } }))), DEFAULT_CLOUD, 'the defaults');
    assert.deepStrictEqual(cloudTests(await view(world({ user, repo: { enabled: true } }))), { ...DEFAULT_CLOUD, when: 'busy', parts: 4 }, 'the machine values');
    assert.deepStrictEqual(cloudTests(await view(world({ user, repo: { enabled: true, tests: { cloud: { when: 'never', minutes: 0.5 } } } }))), {
      ...DEFAULT_CLOUD, when: 'never', minutes: 0.5, parts: 4,
    }, 'the repo values, a fraction of a minute among them');
  });

  test('cloudTests: a when, minutes, load, parts, maxPerHour or provider that does not fit throws, naming the key and the value', () => {
    const { cloudTests } = mods('settings');
    const read = (key, value) => cloudTests({ tests: { cloud: { ...DEFAULT_CLOUD, [key]: value } } });
    const wrong = {
      when: [['sometimes', '"sometimes"'], [true, 'true']],
      minutes: [[0, '0'], [-1, '-1'], ['five', '"five"'], [Infinity, 'Infinity']],
      load: [[0, '0'], [-0.5, '-0.5'], ['2', '"2"']],
      parts: [[0, '0'], [31, '31'], [2.5, '2.5'], ['8', '"8"']],
      maxPerHour: [[0, '0'], [-1, '-1'], [1.5, '1.5'], ['30', '"30"']],
      provider: [['', '""'], [null, 'null'], [true, 'true']],
    };
    for (const [key, values] of Object.entries(wrong)) {
      for (const [value, shown] of values) {
        assert.throws(() => read(key, value), (err) => err.message.startsWith(`tests.cloud.${key} `) && err.message.endsWith(`(got ${shown})`), `${key} ${shown}: the line`);
      }
    }
    for (const [key, value] of [['when', 'always'], ['load', 0.5], ['parts', 1], ['parts', 30], ['maxPerHour', 1], ['provider', 'other']]) {
      assert.strictEqual(read(key, value)[key], value, `${key} ${value} fits`);
    }
  });
});
