// Tests for workflow/ship/consumers.js (`workkit ship consumers`), the
// afterRelease hook that hands the manager every consumer after a release: the
// opted-in repos on this machine's roster and the released version's CHANGELOG
// entries, whatever it finds exiting 0. Each case starts the verb through
// workflow/workkit.js in a committed repo at 2.0.0, under a scratch home holding the roster.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, WORKKIT_DIR, SPAWN_DEADLINE,
} = require('../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, spawnSync,
} = require('../lib/platform');
const { mkRepo } = require('../lib/git-repo');
const { nativePath } = require('../../workflow/lib/platform');

const CLI = path.join(__dirname, '..', '..', 'workflow', 'workkit.js');

// The entries of each section, told apart by their text alone.
const RELEASED = ['The settings key moved to a new home.', 'The old setup verb is gone.'];
const OLDER = 'An older fix nobody needs now.';

// The key phrase of the line saying the roster lists no consumer.
const NO_OTHER = 'names no other';

const CHANGELOG = [
  '# Changelog', '',
  '## [Unreleased]', '',
  '## [2.0.0] - 2026-12-09', '',
  '### Changed', `- [#21](https://github.com/o/r/issues/21) - ${RELEASED[0]}`, '',
  '### Removed', `- [#22](https://github.com/o/r/issues/22) - ${RELEASED[1]}`, '',
  '## [1.9.0] - 2026-12-01', '',
  '### Fixed', `- [#9](https://github.com/o/r/issues/9) - ${OLDER}`, '',
].join('\n');

/** A committed repo whose package.json says `version`, the CHANGELOG holding 2.0.0 over 1.9.0. */
const mkReleased = (version = '2.0.0') => mkRepo('ship-consumers-', {
  'CHANGELOG.md': CHANGELOG,
  'package.json': `${JSON.stringify({ name: 'fixture', private: true, version })}\n`,
}, undefined, { forNode: true });

/** An opted-in repo folder beside the released one, by its roster spelling. */
const consumer = (g, name) => {
  const dir = path.join(fs.realpathSync.native(g.dir), name);
  fs.mkdirSync(path.join(dir, WORKKIT_DIR), { recursive: true });
  fs.writeFileSync(path.join(dir, WORKKIT_DIR, 'settings.json'), '{ "enabled": true }\n');
  return nativePath(dir);
};

/** This machine's roster in the scratch home: `repos` maps a root to its state, a string is written as it is, null writes no file. */
const writeRoster = (g, repos) => {
  if (repos === null) return;
  fs.mkdirSync(g.workflowHome, { recursive: true });
  fs.writeFileSync(path.join(g.workflowHome, '.repos.json'), typeof repos === 'string' ? repos : `${JSON.stringify({ repos })}\n`);
};

/** `workkit ship consumers` from `cwd` (the repo's root by default), `env` laid over the world's; stdout in `out`, both streams in `all`. */
const runConsumers = (g, { cwd = g.repo, env = {} } = {}) => {
  const res = spawnSync(process.execPath, [CLI, 'ship', 'consumers'], {
    cwd,
    env: { ...g.env, PATH: joinPath(NODE_DIR, SYSTEM_PATH), ...env },
    input: '',
    encoding: 'utf8',
    timeout: SPAWN_DEADLINE,
  });
  assert.notStrictEqual(res.status, null, `workkit ship consumers finished (no timeout, no signal): ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', all: `${res.stdout || ''}${res.stderr || ''}` };
};

/** The entries of the section for `version` printed, and the other section's not. */
const assertSection = (all, version, label) => {
  const [shown, hidden] = version === '2.0.0' ? [RELEASED, [OLDER]] : [[OLDER], RELEASED];
  for (const entry of shown) assert.ok(all.includes(entry), `${label}: the ${version} entry "${entry}" printed, got: ${all}`);
  for (const entry of hidden) assert.ok(!all.includes(entry), `${label}: "${entry}" from the other section not printed, got: ${all}`);
};

describe('ship consumers: the roster', () => {
  test('opted-in and declined repos: each opted-in one printed, the declined one not, 0', () => {
    const g = mkReleased();
    const opted = [consumer(g, 'consumer-alpha'), consumer(g, 'consumer-beta')];
    const declined = consumer(g, 'declined-gamma');
    writeRoster(g, { [opted[0]]: 'enabled', [declined]: 'declined', [opted[1]]: 'enabled' });
    const { code, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    for (const dir of opted) assert.ok(all.includes(dir), `the opted-in ${dir} printed, got: ${all}`);
    assert.ok(!all.includes(declined), `the declined ${declined} not printed, got: ${all}`);
  });

  test('no roster file, an empty roster, or one holding only a decline: no repo printed, the entries still printed, 0', () => {
    const shapes = {
      'no roster file': () => null,
      'an empty roster': () => ({}),
      'only a declined repo': (g) => ({ [consumer(g, 'declined-gamma')]: 'declined' }),
    };
    for (const [name, rosterOf] of Object.entries(shapes)) {
      const g = mkReleased();
      const repos = rosterOf(g);
      writeRoster(g, repos);
      const { code, all } = runConsumers(g);
      assert.strictEqual(code, 0, `${name}: exit 0, got ${code}: ${all}`);
      for (const dir of Object.keys(repos || {})) assert.ok(!all.includes(dir), `${name}: ${dir} not printed, got: ${all}`);
      assert.ok(all.includes(NO_OTHER), `${name}: the line saying no repo is listed, got: ${all}`);
      assertSection(all, '2.0.0', name);
    }
  });

  test('the releasing repo on the roster beside a consumer: the consumer printed, the releasing repo not listed, 0', () => {
    const g = mkReleased();
    const self = nativePath(fs.realpathSync.native(g.repo));
    const opted = consumer(g, 'consumer-alpha');
    // The lines naming the releasing repo with it off the roster: any heading that names it, and nothing else.
    writeRoster(g, { [opted]: 'enabled' });
    const naming = (all) => all.split('\n').filter((line) => line.includes(self));
    const alone = naming(runConsumers(g).all);
    writeRoster(g, { [self]: 'enabled', [opted]: 'enabled' });
    const { code, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assert.ok(all.includes(opted), `the consumer ${opted} printed, got: ${all}`);
    assert.deepStrictEqual(naming(all), alone, `no line lists the releasing repo ${self}, got: ${all}`);
  });

  test('a roster that does not parse: the repo it names not printed, the entries still printed, 0', () => {
    const g = mkReleased();
    const opted = consumer(g, 'consumer-alpha');
    writeRoster(g, JSON.stringify({ repos: { [opted]: 'enabled' } }).slice(0, -2));
    const { code, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assert.ok(!all.includes(opted), `${opted} not printed, got: ${all}`);
    assertSection(all, '2.0.0', 'an unreadable roster');
  });

  test('a folder outside any repo: 0', () => {
    const g = mkReleased();
    writeRoster(g, { [consumer(g, 'consumer-alpha')]: 'enabled' });
    const { code, all } = runConsumers(g, { cwd: mkTmp('ship-consumers-away-') });
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
  });
});

describe('ship consumers: the block\'s shape', () => {
  // An upstream on github.com that the heading never takes: a fork clone's upstream is someone else's repo.
  const UPSTREAM = 'acme/widgets';
  // The repo the cut released, which it hands every afterRelease hook as WORKKIT_REPO.
  const RELEASED_REPO = 'me/widgets';
  const SECTION = [
    '### Changed', `- [#21](https://github.com/o/r/issues/21) - ${RELEASED[0]}`, '',
    '### Removed', `- [#22](https://github.com/o/r/issues/22) - ${RELEASED[1]}`,
  ];
  const MANAGER = [
    'The manager: bring every repo above to v2.0.0.',
    'The manager: for each entry that changes what a repo must do, check each repo and fix by hand what its next heal or setup does not.',
    "The manager: name each repo's state in the ship summary.",
  ];

  /** A released repo whose upstream is UPSTREAM, one opted-in consumer on the roster; `files` committed beside the fixture's. */
  const mkShaped = (files = {}) => {
    const g = mkReleased();
    for (const [rel, body] of Object.entries(files)) g.write(rel, body);
    g.git('remote', 'add', 'upstream', `https://github.com/${UPSTREAM}.git`);
    const opted = consumer(g, 'consumer-alpha');
    writeRoster(g, { [opted]: 'enabled' });
    return { g, opted };
  };

  test('a repo with a consumer: the heading by the released repo (WORKKIT_REPO, never the upstream), the entries, the other repos, then the three manager lines, in that order, 0', () => {
    const { g, opted } = mkShaped();
    const { code, out, all } = runConsumers(g, { env: { WORKKIT_REPO: RELEASED_REPO } });
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assert.deepStrictEqual(out.split('\n'), [
      `ship-consumers: ${RELEASED_REPO} v2.0.0. This list is for the manager: the ship worker passes it on whole and acts on none of it.`,
      'Entries of v2.0.0:', ...SECTION,
      'The other repos:', `- ${opted}`,
      ...MANAGER, '',
    ], 'the block line for line');
  });

  test('a checkout of the kit itself: a fourth manager line brings every other machine that runs the kit to the release, 0', () => {
    const { g } = mkShaped({ 'workflow/workkit.js': '#!/usr/bin/env node\n' });
    const { code, out, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assert.deepStrictEqual(out.split('\n').slice(-5), [
      ...MANAGER, 'The manager: bring every other machine that runs the kit to v2.0.0.', '',
    ], 'the manager lines last, the machines line fourth');
  });
});

describe('ship consumers: the entries', () => {
  test('the released version\'s CHANGELOG section printed, every entry of it and none of the older section, 0', () => {
    const g = mkReleased();
    writeRoster(g, { [consumer(g, 'consumer-alpha')]: 'enabled' });
    const { code, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assert.ok(all.includes('2.0.0'), `the released version printed, got: ${all}`);
    assertSection(all, '2.0.0', 'released at 2.0.0');
  });

  test('no WORKKIT_VERSION, a package.json with no version beside a plugin manifest at 2.0.0: the manifest\'s version read, 2.0.0\'s entries printed, 0', () => {
    const g = mkRepo('ship-consumers-', {
      'CHANGELOG.md': CHANGELOG,
      'package.json': `${JSON.stringify({ name: 'fixture', private: true })}\n`,
      '.claude-plugin/plugin.json': `${JSON.stringify({ name: 'fixture', version: '2.0.0' })}\n`,
    }, undefined, { forNode: true });
    const { code, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assertSection(all, '2.0.0', 'the manifest at 2.0.0');
  });

  test('no WORKKIT_VERSION, a package.json at "next": the heading names no x.y.z version, no entries printed, 0', () => {
    const g = mkRepo('ship-consumers-', {
      'CHANGELOG.md': CHANGELOG,
      'package.json': `${JSON.stringify({ name: 'fixture', version: 'next', private: true })}\n`,
    }, undefined, { forNode: true });
    const { code, out, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assert.ok(out.split('\n')[0].includes(' has no x.y.z version in package.json or .claude-plugin/plugin.json.'), `the heading, got: ${out}`);
    assert.ok(!all.includes('Entries of'), `no entries printed, got: ${all}`);
  });

  test('WORKKIT_VERSION names the release over package.json: 1.9.0\'s entries printed and 2.0.0\'s not, 0', () => {
    const g = mkReleased();
    const { code, all } = runConsumers(g, { env: { WORKKIT_VERSION: '1.9.0' } });
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    assertSection(all, '1.9.0', 'WORKKIT_VERSION=1.9.0');
  });

  test('a version the CHANGELOG has no section for: no section\'s entries printed, the roster still printed, 0', () => {
    const g = mkReleased('3.0.0');
    const opted = consumer(g, 'consumer-alpha');
    writeRoster(g, { [opted]: 'enabled' });
    const { code, all } = runConsumers(g);
    assert.strictEqual(code, 0, `exit 0, got ${code}: ${all}`);
    for (const entry of [...RELEASED, OLDER]) assert.ok(!all.includes(entry), `"${entry}" not printed, got: ${all}`);
    assert.ok(all.includes(opted), `the opted-in ${opted} still printed, got: ${all}`);
  });
});
