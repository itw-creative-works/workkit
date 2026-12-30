// Tests for where a test run goes, here or to cloud sessions (workflow/cloud/where.js): how long it is expected to take,
// into how many parts, the setting, the load, the flags, what keeps a run here, and the hour's number of starts. A run is
// asked about through planOf, which starts nothing; the flags are typed for real. What a run does once it goes is send.test.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, before, after, mkTmp, run,
} = require('../../lib/harness');
const {
  IS_WINDOWS, gitPath, joinPath, skipWithoutModes,
} = require('../../lib/platform');
const { initRepo, writeAt } = require('../../lib/git-repo');
const { makeGhStub } = require('../../lib/gh-stub');
const { cacheBase } = require('../../lib/workflow-home');
const {
  skipWithoutWrapper, wiredNpmEnv, linesOfBoth, assertRecord,
} = require('../../lib/script-shell');
const { treeHash } = require('../../lib/suite-record');
const { timesIn } = require('../../lib/runner-world');
const { workkitBin } = require('../../lib/workkit-bin');
const {
  cloudWorld, each, plansOf, said, HOME_ROUTE, MINUTE_MS,
} = require('../../lib/cloud-world');

const WHERE = path.join(__dirname, '..', '..', '..', 'workflow', 'cloud', 'where.js');

const HOUR_MS = 60 * MINUTE_MS;
const STAYS = /^cloud: .+, so this run stays here$/;

const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((name) => `test/${name}.test.js`);
const TWENTY = Array.from({ length: 20 }, (_, i) => `test/s${String(i + 1).padStart(2, '0')}.test.js`);
const SETTINGS = '.workkit/settings.json';
const DECLINED = '{ "enabled": false }\n';
/** A repo's files whose test script adds a line to the world's file `args`: the words it was handed, and the flag's variable. */
const WRITES_ARGS = {
  'package.json': '{ "name": "fixture", "private": true, "scripts": { "test": "node args.js" } }\n',
  'args.js': "require('fs').appendFileSync(require('path').join(require('./world.json').out, 'args'), JSON.stringify([process.argv.slice(2), process.env.WORKKIT_TEST_CLOUD ?? null]) + '\\n');\n",
};
/** One case per suite of <files>, in the package <name>. */
const inPackage = (name, files) => Object.fromEntries(files.map((file) => [`packages/${name}/${file}`, ['one']]));

/** Another computer's folder beside <w>'s: its settings with <cloud> over `tests.cloud`, and the task file. */
const machineOf = (w, { cloud = {}, site = w.settings.site } = {}) => {
  const dir = mkTmp('cloud-machine-');
  w.saveSettings({ site, tests: { cloud: { ...w.settings.tests.cloud, ...cloud } } }, dir);
  return { dir, task: w.saveTask(dir), vars: { WORKKIT_USER_DIR: dir } };
};

/** Where <w>'s computer keeps the starts of the last hour. */
const startsFile = (w) => path.join(cacheBase(w.home), 'cloud-starts.json');

/** What each ask answered: whether it goes, and the lines it said. */
const roadsOf = (w, asks) => plansOf(w, asks).map(({ plan, lines }) => ({ goes: plan !== null, lines }));

/** A copy of <w>'s repo, its runner linked within it again, after <change>; its path. */
const variantOf = (w, change) => {
  const repo = mkTmp('cloud-variant-');
  fs.cpSync(w.repo, repo, { recursive: true, verbatimSymlinks: true });
  const linkAt = path.join(repo, 'node_modules', 'workkit-core');
  // On Windows the copy holds the linked folder itself.
  fs.rmSync(linkAt, { recursive: true });
  fs.symlinkSync(path.join(repo, 'core'), linkAt, 'junction');
  change(repo);
  return repo;
};

describe('where a test run goes', { skip: skipWithoutWrapper() }, () => {
  test('case 11: with `never` and no flag a long run says no line, asks gh nothing, starts nothing and leaves the home repo as it was', async (t) => {
    const w = await cloudWorld({ suites: { [A]: ['a'] }, times: { fixture: { [A]: 9 } }, cloud: { when: 'never' } });
    t.after(w.end);
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran, res.cloud], [0, ['a here'], []], `it runs here as ever, ${said(res)}`);
    assert.deepStrictEqual([w.asks(), w.starts, w.branches()], [[], [], ['main']], 'nobody else heard of it');
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
  });

  test('case 12: files of 90, 90 and 60 seconds: 90 are expected on nine workers and 240 on one; with no time for two of them, none', () => {
    const { expectedOf } = require(WHERE);
    const times = { [A]: 90_000, [B]: 90_000, [C]: 60_000 };
    const expected = (over) => expectedOf({
      files: [A, B, C], times, workers: 9, ...over,
    });
    assert.deepStrictEqual([expected({}), expected({ workers: 1 }), expected({ times: { [A]: 90_000 } })], [90_000, 240_000, null]);
  });

  describe('a run asked about, by its kept times', () => {
    let w;
    let machines;
    /** The ask <more> under `busy`, at <load> per core. */
    const busyAt = (load, more = {}) => ({ ...more, vars: { ...machines.busy.vars, WORKKIT_CASE_LOAD: load } });
    before(async () => {
      w = await cloudWorld({
        suites: {
          [A]: ['a'], ...inPackage('three', [A, B, C]), ...inPackage('pair', [A, B]), ...inPackage('untimed', [A]),
          ...inPackage('two', TWENTY), ...inPackage('nine', TWENTY), ...inPackage('sixty', TWENTY), ...inPackage('edges', [A, B, C, D]),
        },
        times: {
          // On the three workers of this computer twenty files of a time take twenty thirds of it.
          fixture: { [A]: 9 }, three: { [A]: 1.5, [B]: 1.5, [C]: 1 }, pair: each([A, B, 'test/gone.test.js'], 60),
          two: each(TWENTY, 0.3), nine: each(TWENTY, 1.35), sixty: each(TWENTY, 9),
          // Each run of one of these is on its own side of 5 minutes or of 20.
          edges: { [A]: 4, [B]: 6, [C]: 20, [D]: 21 },
        },
        cloud: { maxPerHour: 1000 },
      });
      machines = {
        busy: machineOf(w, { cloud: { when: 'busy' } }),
        never: machineOf(w, { cloud: { when: 'never' } }),
        patient: machineOf(w, { cloud: { minutes: 20 } }),
        eager: machineOf(w, { cloud: { minutes: 2 } }),
        sparing: machineOf(w, { cloud: { maxPerHour: 2 } }),
      };
    });
    after(() => w.end());

    test('case 12: a script\'s own `--pool=1` counts: with `minutes` at 2, files of 90, 90 and 60 seconds stay on three workers, and go one at a time', () => {
      const ask = { dir: 'packages/three', vars: machines.eager.vars };
      assert.deepStrictEqual(roadsOf(w, [ask, { ...ask, flags: '--pool=1' }]).map(({ goes }) => goes), [false, true]);
    });

    test('case 13: 2, 9 and 60 minutes in 20 files are 1, 3 and 8 parts; two files are never over 2, and neither is `maxPerHour` at 2; a result has 8 minutes and three times what its longest part takes, an hour at most', () => {
      // The first one takes from an hour with no start in it.
      fs.rmSync(startsFile(w), { force: true });
      const plans = plansOf(w, [
        { dir: 'packages/sixty', vars: machines.sparing.vars },
        { dir: 'packages/two', vars: machines.eager.vars },
        ...['nine', 'sixty', 'pair'].map((name) => ({ dir: `packages/${name}` })),
        { dir: 'packages/untimed', vars: { WORKKIT_TEST_CLOUD: 'cloud' } },
      ]).map(({ plan }) => plan);
      assert.deepStrictEqual(plans.map((plan) => plan?.of), [2, 1, 3, 8, 2, 1]);
      const [, two, , sixty, pair, untimed] = plans.map((plan) => plan.limit / MINUTE_MS);
      // The longest part of the biggest holds three of its files, 9 minutes on three workers.
      assert.deepStrictEqual([two, sixty], [14, 35], 'of one part of 2 minutes, and of eight parts');
      assert.deepStrictEqual([pair, untimed], [60, 60], 'never over it, and all of it with no time to go by');
    });

    test('case 14: with `always` a full run and a narrowed one in a package\'s folder go when over `minutes`, 5 where none are set, so one of 6 does, and one of 4, one under a set number and one with no kept times stay with no line', () => {
      const roads = roadsOf(w, [
        {}, { dir: 'packages/edges', words: B },
        { dir: 'packages/edges', words: A }, { vars: machines.patient.vars }, { dir: 'packages/untimed' },
      ]);
      assert.deepStrictEqual(roads.map(({ goes }) => goes), [true, true, false, false, false]);
      assert.deepStrictEqual(roads.slice(2).flatMap(({ lines }) => lines), [], 'nothing is said of one that never was to go');
    });

    test('a run is sent with no time of a file its words leave out, and none of one that is gone', () => {
      const plans = plansOf(w, [{ dir: 'packages/pair' }, { dir: 'packages/pair', words: B }]).map(({ plan }) => plan);
      const named = (files) => each(files.map((file) => `packages/pair/${file}`), 60 * MINUTE_MS);
      assert.deepStrictEqual(plans.map((plan) => plan?.times), [named([A, B]), named([B])]);
    });

    test('of a full run whose script may start the packages itself, the times are the root\'s own first, then each package\'s together, so each start has a place of its own in the cut', () => {
      const file = w.lastTook({ '': 9 });
      const [{ plan }] = plansOf(w, [{}]);
      fs.rmSync(file);
      const folders = Object.keys(plan.times).map((name) => name.split('/').slice(0, -2).join('/'));
      assert.deepStrictEqual(folders.filter((folder, i) => folder !== folders[i - 1]), ['', ...['edges', 'nine', 'pair', 'sixty', 'three', 'two'].map((name) => `packages/${name}`)]);
    });

    test('case 15: with `busy` a long run of up to 20 minutes goes at a load of 2 per core and stays under it, each with its line; a short one says none', { skip: IS_WINDOWS && 'Windows has no load average: its look has a case of its own below' }, () => {
      const roads = roadsOf(w, [
        busyAt('9.2'), busyAt('0.8'), busyAt('0.8', { dir: 'packages/edges', words: C }),
        busyAt('2'), busyAt('1.9'), busyAt('9.2', { dir: 'packages/edges', words: A }),
      ]);
      assert.deepStrictEqual(roads.map(({ goes }) => goes), [true, false, false, true, false, false]);
      assert.deepStrictEqual(roads.map(({ lines }) => lines.length), [1, 1, 1, 1, 1, 0], JSON.stringify(roads));
      assert.deepStrictEqual(roads.slice(0, 3).flatMap(({ lines }) => lines), [
        'cloud: about 9 min expected at a load of 9.2 per core, so this run goes to the cloud',
        'cloud: about 9 min expected at a load of 0.8 per core, so this run stays here',
        'cloud: about 20 min expected at a load of 0.8 per core, so this run stays here',
      ]);
    });

    test('case 15: with `busy` a run of 21 minutes goes at a load of 0.8 per core too, and its line names no load', () => {
      assert.deepStrictEqual(roadsOf(w, [busyAt('0.8', { dir: 'packages/edges', words: D })]), [
        { goes: true, lines: ['cloud: about 21 min expected, so this run goes to the cloud'] },
      ]);
    });

    test('case 18: with `always` a run under CI, one whose cases another run counts, a package\'s inside a root run, one in a cloud session and one in a repo that has not joined stay with no line', () => {
      const outside = variantOf(w, (repo) => fs.writeFileSync(path.join(repo, SETTINGS), DECLINED));
      const roads = roadsOf(w, [
        { vars: { CI: 'true' } }, { vars: { WORKKIT_TEST_SUMMARY: path.join(w.out, 'summary') } }, { dir: 'packages/pair', vars: { WORKKIT_ROOT_RUN: w.repo } },
        { vars: { CLAUDE_CODE_REMOTE: 'true' } }, { root: outside },
      ]);
      assert.deepStrictEqual(roads, roads.map(() => ({ goes: false, lines: [] })));
    });

    describe('case 19: a long run under `always` that something keeps here, one line naming it', () => {
      const answering = (fixture) => ({ PATH: joinPath(makeGhStub({ api: { [HOME_ROUTE]: fixture } }).binDir, w.env.PATH) });
      const noTask = () => {
        const { task, vars } = machineOf(w);
        fs.rmSync(task);
        return { vars };
      };
      const readable = () => {
        const { task, vars } = machineOf(w);
        fs.chmodSync(task, 0o644);
        return { vars };
      };
      // A package as one from before the runner knew a part: its version is older, and it holds no more than a program that passes.
      const older = () => ({
        root: variantOf(w, (repo) => {
          const installed = path.join(repo, 'node_modules', 'workkit-core');
          fs.unlinkSync(installed);
          fs.mkdirSync(path.join(installed, 'bin'), { recursive: true });
          fs.writeFileSync(path.join(installed, 'package.json'), '{ "name": "workkit-core", "version": "0.100.0", "bin": { "workkit": "bin/workkit.js" } }\n');
          fs.writeFileSync(path.join(installed, 'bin', 'workkit.js'), '');
        }),
      });
      const linked = () => ({
        root: variantOf(w, (repo) => {
          const other = mkTmp('cloud-linked-');
          fs.writeFileSync(path.join(other, 'package.json'), '{ "name": "other", "version": "1.0.0" }\n');
          fs.symlinkSync(other, path.join(repo, 'node_modules', 'other'), 'junction');
        }),
      });
      const beside = () => ({
        root: variantOf(w, (repo) => {
          const other = initRepo(mkTmp('cloud-beside-'));
          fs.writeFileSync(path.join(other, 'package.json'), '{ "name": "other", "version": "1.0.0" }\n');
          fs.symlinkSync(other, path.join(repo, 'node_modules', 'other'), 'junction');
        }),
      });
      const ignored = () => ({
        root: variantOf(w, (repo) => {
          const other = initRepo(mkTmp('cloud-ignored-'));
          writeAt(other, '.gitignore', 'built/\n');
          writeAt(other, 'built/package.json', '{ "name": "other", "version": "1.0.0" }\n');
          fs.symlinkSync(path.join(other, 'built'), path.join(repo, 'node_modules', 'other'), 'junction');
        }),
      });
      // The folder the link lies in is one of neither repo, so there it would lie outside them both.
      const elsewhere = () => ({
        root: variantOf(w, (repo) => {
          const [store, other] = [path.join(mkTmp('cloud-store-'), 'modules'), initRepo(mkTmp('cloud-stored-'))];
          fs.renameSync(path.join(repo, 'node_modules'), store);
          fs.symlinkSync(store, path.join(repo, 'node_modules'), 'junction');
          writeAt(other, 'package.json', '{ "name": "other", "version": "1.0.0" }\n');
          fs.symlinkSync(other, path.join(store, 'other'), 'junction');
        }),
      });
      const inner = () => ({ root: variantOf(w, (repo) => fs.writeFileSync(path.join(initRepo(path.join(repo, 'inner')), 'x.js'), '')) });
      const CAUSES = {
        'no task file': noTask,
        'no home repo named': () => ({ vars: machineOf(w, { site: {} }).vars }),
        'a home repo GitHub calls public': () => ({ vars: answering({ body: { private: false } }) }),
        'no answer from gh': () => ({ vars: answering({ status: 500, body: { message: 'error connecting to api.github.com' } }) }),
        'an installed runner that cannot run a part': older,
        'a package linked from a folder that is no git repo': linked,
        'a package linked from a folder git ignores': ignored,
        'a package linked in a node_modules outside the repo': elsewhere,
        'a repo inside the repo': inner,
        'no answer from nodejs.org': () => ({ vars: { WORKKIT_CASE_NODES: 'none' } }),
      };

      test(`${Object.keys(CAUSES).join('; ')}: each stays, and no two say the same`, () => {
        const roads = roadsOf(w, Object.values(CAUSES).map((of) => of()));
        for (const [i, what] of Object.keys(CAUSES).entries()) {
          assert.deepStrictEqual([roads[i].goes, roads[i].lines.length], [false, 1], `${what}: ${JSON.stringify(roads[i])}`);
          assert.match(roads[i].lines[0], STAYS, what);
        }
        assert.strictEqual(new Set(roads.flatMap(({ lines }) => lines)).size, roads.length, JSON.stringify(roads));
      });

      test('nothing keeps one whose package is linked from another git repo, which goes along', () => {
        const [{ goes, lines }] = roadsOf(w, [beside()]);
        assert.deepStrictEqual([goes, lines], [true, []]);
      });

      test('a task file that others can read', { skip: skipWithoutModes('a file has no mode of its own') }, () => {
        const [{ goes, lines }] = roadsOf(w, [readable()]);
        assert.deepStrictEqual([goes, lines.length], [false, 1], JSON.stringify(lines));
        assert.match(lines[0], STAYS);
      });
    });
  });

  test('case 19: the run that a missing task file keeps here is recorded as ever, after its one line', async (t) => {
    const w = await cloudWorld({ suites: { [A]: ['a'] }, times: { fixture: { [A]: 9 } } });
    t.after(w.end);
    fs.rmSync(w.task);
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran, res.cloud.length], [0, ['a here'], 1], `it runs here, ${said(res)}`);
    assert.match(res.cloud[0], STAYS);
    assertRecord(res.record, treeHash(w.repo), 'a full green run');
  });

  describe('case 16: a flag typed after `npm test --` or `workkit test`, beside a path or alone: it wins, and the script sees neither it nor the variable', () => {
    let w;
    let typed;
    before(async () => {
      w = await cloudWorld({
        suites: { [A]: ['a'], [B]: ['b'] },
        times: { fixture: { [A]: 9, [B]: 1 } },
        files: WRITES_ARGS,
      });
      // So a run that would go says its one line and stays, with nothing sent.
      fs.rmSync(w.task);
      const wired = { ...w.env, NPM_CONFIG_USERCONFIG: wiredNpmEnv(w.machine).NPM_CONFIG_USERCONFIG, PATH: joinPath(workkitBin(), w.env.PATH) };
      typed = (when, program, ...args) => {
        w.saveSettings({ ...w.settings, tests: { cloud: { when } } });
        fs.rmSync(path.join(w.out, 'args'), { force: true });
        // Other code each time, so no green run before it stands for this one.
        w.write('app.js', `${[when, program, ...args].join(' ')}\n`);
        const { status, stdout, stderr } = run(program, args, { cwd: w.repo, env: wired });
        assert.strictEqual(status, 0, `${program} ${args.join(' ')}: ${stdout} ${stderr}`);
        return { cloud: linesOfBoth({ out: stdout, err: stderr }).filter((line) => line.startsWith('cloud: ')), saw: w.linesIn('args').map((line) => JSON.parse(line)) };
      };
    });
    after(() => w.end());

    for (const [args, saw] of [[['npm', 'test', '--', '--cloud', B], [B]], [['workkit', 'test', '--cloud'], []]]) {
      test(`\`${args.join(' ')}\` under \`never\`: a short run would go`, () => {
        const res = typed('never', ...args);
        assert.strictEqual(res.cloud.length, 1, JSON.stringify(res.cloud));
        assert.match(res.cloud[0], STAYS);
        assert.deepStrictEqual(res.saw, [[saw, null]]);
      });
    }

    for (const [args, saw] of [[['npm', 'test', '--', '--local'], []], [['workkit', 'test', A, '--local'], [A]]]) {
      test(`\`${args.join(' ')}\` under \`always\`: a long run stays, with no line`, () => {
        assert.deepStrictEqual(typed('always', ...args), { cloud: [], saw: [[saw, null]] });
      });
    }
  });

  test('case 16: `--cloud` where git cannot take the tree\'s id: the script sees neither the flag nor the variable', async (t) => {
    const w = await cloudWorld({ suites: { [A]: ['a'] }, files: WRITES_ARGS });
    t.after(w.end);
    fs.writeFileSync(path.join(w.repo, '.git', 'index'), 'no index');
    const res = await w.test('--cloud');
    assert.deepStrictEqual(w.linesIn('args').map((line) => JSON.parse(line)), [[[], null]], said(res));
    assert.strictEqual(res.record, undefined, said(res));
  });

  test('case 17: a `tests.cloud` value that does not fit: the run stops before it starts, one line naming the value, no stack', async (t) => {
    const w = await cloudWorld({ suites: { [A]: ['a'] }, times: { fixture: { [A]: 9 } }, cloud: { when: 'sometimes' } });
    t.after(w.end);
    const res = await w.test();
    assert.deepStrictEqual([res.code, res.ran, res.record], [1, [], undefined], said(res));
    assert.strictEqual(res.lines.filter((line) => line.includes('tests.cloud.when') && line.includes('"sometimes"')).length, 1, said(res));
    assert.deepStrictEqual(res.lines.filter((line) => /^\s+at /.test(line)), [], said(res));
    assert.deepStrictEqual([w.starts, w.branches()], [[], ['main']]);
  });

  test('case 18: a repo that has not joined workkit is left alone: a typed `--cloud` or `--local` reaches its own script as it was typed, with no line on the cloud and nothing sent', async (t) => {
    const w = await cloudWorld({
      suites: { [A]: ['a'] }, times: { fixture: { [A]: 9 } }, files: { ...WRITES_ARGS, [SETTINGS]: DECLINED },
    });
    t.after(w.end);
    const runs = [await w.test('--cloud'), await w.test(`${A} --local`)];
    for (const res of runs) assert.deepStrictEqual([res.code, res.cloud], [0, []], said(res));
    assert.deepStrictEqual(w.linesIn('args').map((line) => JSON.parse(line)), [[['--cloud'], null], [[A, '--local'], null]]);
    assert.deepStrictEqual([w.asks(), w.starts, w.branches()], [[], [], ['main']]);
  });

  test('case 15: on Windows, which has no load average, a processor in use for 75% of the look is busy and one under it is not', async () => {
    const { lookOf } = require(WHERE);
    // Each look reads the processors a second further on, <share> of it spent.
    const using = (share) => {
      let looks = 0;
      return () => {
        looks++;
        const times = {
          user: 1000 * looks * share, nice: 0, sys: 0, idle: 1000 * looks * (1 - share), irq: 0,
        };
        return Array.from({ length: 4 }, () => ({ model: '', speed: 0, times }));
      };
    };
    const look = (share) => lookOf(2, { platform: 'win32', loadavg: () => [0, 0, 0], cpus: using(share) });
    assert.deepStrictEqual((await Promise.all([look(0.75), look(0.7)])).map(({ isBusy }) => isBusy), [true, false]);
  });

  test('case 40: a whole run is expected to take as long as the last green one did; a narrowed one is not, and one on another runner, which keeps no time of its files, never goes by itself', async (t) => {
    const OTHER = 'packages/other';
    const w = await cloudWorld({
      suites: { [A]: ['a'], ...inPackage('three', [A, B, C]) },
      files: { [`${OTHER}/package.json`]: '{ "name": "other", "private": true, "scripts": { "test": "node own.js" } }\n', [`${OTHER}/own.js`]: '' },
      times: { three: { [A]: 0.1, [B]: 0.1, [C]: 0.1 } },
    });
    t.after(w.end);
    const lastTook = (minutes) => w.lastTook(minutes);
    const asked = () => plansOf(w, [{ dir: OTHER }, { dir: OTHER, words: 'own.js' }, { dir: 'packages/three', words: A }, { dir: 'packages/three' }]).map(({ plan }) => plan?.of ?? null);
    assert.deepStrictEqual(asked(), [null, null, null, null], 'no time, or a short one');
    lastTook({ [OTHER]: 11, 'packages/three': 11 });
    assert.deepStrictEqual(asked(), [null, null, null, 3], 'eleven minutes the last time');
  });

  test('case 45: a root run that starts a package nobody knows the time of has an hour for each part; with the package\'s own time, or none to test, it has what its times say', async (t) => {
    const w = await cloudWorld({
      suites: { [A]: ['a'], [B]: ['b'], ...inPackage('three', [A]) },
      files: { 'packages/bare/package.json': '{ "name": "bare", "private": true }\n' },
      times: { fixture: each([A, B], 4.5) },
      cloud: { minutes: 2 },
    });
    t.after(w.end);
    const limitOf = () => plansOf(w, [{}])[0].plan.limit / MINUTE_MS;
    assert.strictEqual(limitOf(), 60);
    writeAt(timesIn(w.home), 'fixture.json', JSON.stringify({ [A]: 4.5 * MINUTE_MS, [B]: 4.5 * MINUTE_MS, 'packages/three': MINUTE_MS }));
    assert.ok(limitOf() < 30, `${limitOf()} minutes`);
  });

  test('case 44: the time of a run is kept where it ran whole and green by itself: not of a red one, a narrowed one, one that goes on from another, or a package\'s inside a root run', async (t) => {
    const w = await cloudWorld({ suites: { [A]: ['a'], [B]: ['b'], ...inPackage('three', [A]) }, cloud: { when: 'never' } });
    t.after(w.end);
    const kept = () => Object.keys(w.keptRuns());
    const three = { dir: 'packages/three' };
    w.red('b here');
    const codes = [(await w.test()).code];
    w.red();
    const goesOn = await w.test();
    assert.deepStrictEqual(goesOn.ran, ['b here'], said(goesOn));
    codes.push(goesOn.code, (await w.test(A)).code, (await w.test('', { ...three, vars: { WORKKIT_ROOT_RUN: gitPath(fs.realpathSync(w.repo)) } })).code);
    assert.deepStrictEqual([codes, kept()], [[1, 0, 0, 0], []]);
    w.write('app.js', 'two\n');
    codes.push((await w.test()).code, (await w.test('', three)).code);
    assert.deepStrictEqual([codes.slice(-2), kept().sort()], [[0, 0], ['', path.join('packages', 'three')]]);
  });

  test('case 20: at 3 starts an hour, two of them taken half an hour ago, a run of two parts stays, its line giving the minutes, and one of a single part goes; a start 61 minutes old counts for nothing and is gone from the file', async (t) => {
    const w = await cloudWorld({
      suites: { [A]: ['a'], ...inPackage('pair', [A, B]) },
      times: { fixture: { [A]: 9 }, pair: each([A, B], 60) },
      cloud: { maxPerHour: 3 },
    });
    t.after(w.end);
    const pair = { dir: 'packages/pair' };
    const [old, taken, tooMany, last] = roadsOf(w, [{ ago: 61 }, { ...pair, ago: 30 }, pair, {}]);
    assert.deepStrictEqual([old, taken, tooMany, last].map(({ goes }) => goes), [true, true, false, true], JSON.stringify(tooMany));
    assert.strictEqual(tooMany.lines.length, 1, JSON.stringify(tooMany));
    assert.match(tooMany.lines[0], /^cloud: 2 of the 3 sessions tests\.cloud\.maxPerHour allows were started in the last hour, so this run stays here \(free in (?:29|30|31) min\)$/);
    const leaves = (value) => (typeof value === 'object' && value !== null ? Object.values(value).flatMap(leaves) : [new Date(value).getTime()]);
    const kept = leaves(JSON.parse(fs.readFileSync(startsFile(w), 'utf8')));
    assert.deepStrictEqual(kept.filter((at) => at > Date.now() - HOUR_MS).length, kept.length, `the last hour alone: ${kept}`);
    assert.ok(kept.length > 0, 'and those are in it');
  });
});
