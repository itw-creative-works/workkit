// Tests for ci.yml where the tests of a system are split over several machines: the legs and their names, what each is
// handed, what runs after its tests, and how the times of one run reach the next. Every `${{ }}` is answered as GitHub
// answers it (test/lib/ci-run.js), so a case says what a run does, never how a line is written.

const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  NO_RC, SYSTEM_PATH, joinPath, spawnBash, stubToolJs,
} = require('../lib/platform');
const { recordArgvJs, readArgv } = require('../lib/argv-log');
const {
  childIndent, jobKey, jobValue, valueOf, kitCalls, matrixOf,
} = require('../lib/workflow-jobs');
const { valueIn, runsIf } = require('../lib/workflow-expr');
const {
  CI, LINUX, WINDOWS, MACHINES, ciSteps, starts, uses, whatIs, stepOf, runOf, legsIn, ranOn,
} = require('../lib/ci-run');
const { MINUTE, timesFile, ciLegs } = require('../lib/ci-leg');

// The legs of a run that is not split, and of one where both systems are.
const WHOLE = [LINUX, WINDOWS];
const SPLIT = [`${LINUX} 1/2`, `${LINUX} 2/2`, `${WINDOWS} 1/3`, `${WINDOWS} 2/3`, `${WINDOWS} 3/3`];

const slashed = (file) => file.replaceAll('\\', '/');
const pathsOn = (system) => (MACHINES[system].runner.os === 'Windows' ? path.win32 : path.posix);
/** A path as a step on a machine of `system` names it, from the checkout's root there; one past it starts with `..` or a root. */
const fromCheckout = (place, system) => {
  const { workspace, home } = MACHINES[system];
  const { resolve, relative } = pathsOn(system);
  return slashed(relative(workspace, resolve(workspace, place.replace(/^~(?=\/)/, () => home))));
};
/** Where a file that GitHub's cache took at `place` on a machine of `from` lies on one of `to`, from the checkout's root: it packs each by its path from the checkout, and unpacks it from there (actions/toolkit, resolvePaths). */
const landsAt = (place, from, to) => fromCheckout(fromCheckout(place, from), to);
/** Whether an upload takes the files at `place`: it leaves out what lies in a folder whose name starts with a dot, unless told (actions/upload-artifact, Uploading Hidden Files). */
const takesUp = (step, place) => step.with['include-hidden-files'] === 'true' || !slashed(place).split('/').some((name) => /^\.[^.]/.test(name));
/** The steps of <job> once the repo is checked out: a checkout empties the folder, and `.git` with it. */
const sinceCheckout = (job) => {
  const steps = ciSteps(job);
  const at = steps.findIndex((step) => uses(step, 'actions/checkout'));
  assert.ok(at >= 0, `jobs.${job} checks the repo out`);
  return steps.slice(at + 1);
};
const isUpload = (step) => uses(step, 'actions/upload-artifact');
const isDownload = (step) => uses(step, 'actions/download-artifact');
const isSave = (step) => uses(step, 'actions/cache/save');
const isRestore = (step) => uses(step, 'actions/cache/restore');

/** The scalars a matrix value holds, in order. */
const scalarsOf = (value) => (value !== null && typeof value === 'object' ? Object.values(value).flatMap(scalarsOf) : [String(value)]);
/** The name GitHub shows for a leg of <job>, null for the job when it was skipped before it had legs: its `name:`, else the job's own with the leg's values in brackets. */
const shownName = (job, leg) => {
  const name = jobValue(CI, job, 'name');
  if (leg === null) return name ?? job;
  return name === null ? `${job} (${scalarsOf(leg.matrix).join(', ')})` : valueIn(name, leg);
};
/** Whether `continue-on-error` is on, as a job or a step says it. */
const mayFail = (said, contexts) => said !== null && String(valueIn(said, contexts)) === 'true';

// GitHub finds a cache by the start of its key and by the words of its `path`, and one made on Windows only on
// Windows unless the step says `enableCrossOsArchive` (actions/toolkit, getCacheVersion).
const versionOf = (step, leg) => [valueIn(step.with.path, leg), leg.runner.os === 'Windows' && step.with.enableCrossOsArchive !== 'true'];
/** Whether the restore `step` on the machine of `leg` finds what `saved` (savedBy) holds. */
const isFoundBy = (step, leg, { version, key }) => isDeepStrictEqual(versionOf(step, leg), version)
  && valueIn(step.with['restore-keys'] || '', leg).split('\n').some((start) => start !== '' && key.startsWith(start.trim()));
/** What <job> saves in the cache on each leg of a run on `legs`: whose times (`of`) on which system (`on`), the cache's version and key, and the key of a second attempt. */
const savedBy = (job, legs) => {
  const [save, writes] = [stepOf(job, isSave), stepOf(job, (step) => starts(step, 'ci-times.js'))];
  const [first, again] = ['1', '2'].map((attempt) => legsIn(job, runOf(legs, { github: { run_attempt: attempt } })));
  return first.map((leg, i) => ({
    of: kitCalls({ run: valueIn(writes.run, leg) })[0].arg,
    on: leg.system,
    version: versionOf(save, leg),
    key: valueIn(save.with.key, leg),
    keyAgain: valueIn(save.with.key, again[i]),
  }));
};

describe('ci.yml: the legs of a split run', () => {
  test('case 1: by the answer of ci-legs.js a whole leg shows as `suite (<system>)`, as today, a part as `suite (<system>, <index>/<of>)`, and on a release push the skipped job as `suite`', () => {
    const { outputs } = ciLegs('{ "enabled": true, "ci": { "windows": true } }\n', { [WINDOWS]: { ms: 34 * MINUTE, times: { 'test/a.test.js': 2, 'test/b.test.js': 1 } } });
    const run = runOf([]);
    Object.assign(run.needs.scope.outputs, outputs);
    assert.deepStrictEqual(legsIn('suite', run).map((leg) => shownName('suite', leg)), ['suite (ubuntu-latest)', 'suite (windows-latest, 1/2)', 'suite (windows-latest, 2/2)']);
    assert.strictEqual(shownName('suite', null), 'suite', 'skipped');
  });

  test('case 14: no leg of a run ends another, two parts of one system no more than two systems, and a newer push to the pull request ends each', () => {
    const concurrency = jobKey(CI)('suite', 'concurrency');
    const group = valueOf(concurrency, 'group', childIndent(concurrency));
    const groupsOf = (github) => legsIn('suite', runOf([`${LINUX} 1/2`, `${LINUX} 2/2`, WINDOWS], { github })).map((leg) => valueIn(group, leg));
    const first = groupsOf();
    assert.strictEqual(new Set(first).size, 3, `a group for each leg, got: ${first.join(', ')}`);
    assert.deepStrictEqual(groupsOf({ sha: 'b'.repeat(40), run_id: '502' }), first, 'the same groups on the newer push');
  });

  test('case 14: the times job runs once for each system that was split, its legs green or red, and neither where none was, nor where they were cancelled, nor on a release push', () => {
    const split = runOf(SPLIT);
    // How the suite job ended is what a status function reads here, but `cancelled()`, which asks for the whole run.
    const runs = (run, suite, state = suite) => runsIf(jobValue(CI, 'times', 'if'), { ...run, needs: { ...run.needs, suite: { result: suite } } }, state);
    assert.deepStrictEqual([runs(split, 'success'), runs(split, 'failure')], [true, true], 'a split run');
    assert.strictEqual(matrixOf(CI, 'times', split).length, 2, 'one for each system');
    assert.deepStrictEqual([runs(runOf(WHOLE), 'success'), runs(runOf(WHOLE), 'failure')], [false, false], 'a run on whole legs');
    assert.deepStrictEqual([runs(split, 'cancelled'), runs(split, 'cancelled', 'skipped')], [false, false], 'the run cancelled, and the suite job alone, as at its limit');

    // The times kept say `split` on a release push too, unless scope does not ask ci-legs.js there.
    const push = stepOf('scope', (step) => starts(step, 'release-push.js'));
    const isAsked = runsIf(stepOf('scope', (step) => starts(step, 'ci-legs.js')).if, { ...split, steps: { [push.id]: { outputs: { run: 'false' } } } });
    const outputs = { ...split.needs.scope.outputs, run: 'false', ...(isAsked ? {} : { legs: '', split: '' }) };
    assert.strictEqual(runs({ ...split, needs: { scope: { result: 'success', outputs } } }, 'skipped'), false, 'a release push, whose tests never ran');
  });

  test('case 14: nothing that keeps the times turns a check red: each step after a leg\'s tests may fail, and so may the times job and each step of it that keeps them', () => {
    for (const legs of [WHOLE, SPLIT]) {
      for (const leg of legsIn('suite', runOf(legs))) {
        for (const tests of ['success', 'failure']) {
          const { after } = ranOn(leg, tests);
          assert.ok(after.length > 0, 'steps after the tests');
          assert.deepStrictEqual(after.filter((step) => !mayFail(step['continue-on-error'], leg)).map(whatIs), [], `${shownName('suite', leg)}, its tests: ${tests}`);
        }
      }
    }
    assert.ok(mayFail(jobValue(CI, 'times', 'continue-on-error'), runOf(SPLIT)), 'the times job');
    // GitHub shows a failed job as red, though the job may fail.
    const [leg] = legsIn('times', runOf(SPLIT));
    const keeping = ciSteps('times').filter((step) => isDownload(step) || starts(step, 'ci-times.js') || isSave(step));
    assert.deepStrictEqual([keeping.length, keeping.filter((step) => !mayFail(step['continue-on-error'], leg)).map(whatIs)], [4, []], 'the times job\'s own steps');
  });

  test('case 14: the times job writes nothing new where the older times never came, since a red file\'s and the longer length would be lost', () => {
    const [leg] = legsIn('times', runOf(SPLIT));
    const older = stepOf('times', (step) => isDownload(step) && step.with.name !== undefined);
    const writes = stepOf('times', (step) => starts(step, 'ci-times.js'));
    const runs = (outcome) => runsIf(writes.if, { ...leg, steps: { [older.id]: { outcome, conclusion: 'success' } } });
    assert.deepStrictEqual([runs('success'), runs('failure')], [true, false]);
  });
});

describe('ci.yml: what a leg is handed, and what it leaves', () => {
  test('scope hands the times on where a system is split alone, and each part has them before its tests, which get its part and its system\'s file', () => {
    const split = runOf([`${LINUX} 1/2`, `${LINUX} 2/2`, WINDOWS]);
    const upload = stepOf('scope', isUpload);
    const answered = stepOf('scope', (step) => starts(step, 'ci-legs.js')).id;
    const isHandedOn = (run) => runsIf(upload.if, { ...run, steps: { [answered]: { outputs: run.needs.scope.outputs } } });
    assert.deepStrictEqual([split, runOf(WHOLE)].map(isHandedOn), [true, false], 'scope\'s upload, on a split run and on one that is not');
    const from = valueIn(upload.with.path, { ...split, runner: MACHINES[LINUX].runner });
    assert.deepStrictEqual([fromCheckout(from, LINUX), takesUp(upload, from)], [path.posix.dirname(timesFile(LINUX)), true], 'the folder of the times goes up, a hidden one too');

    const steps = sinceCheckout('suite');
    const at = steps.findIndex((step) => starts(step, 'ci-test.js'));
    const takenBy = (leg) => steps.slice(0, at).filter((step) => isDownload(step) && runsIf(step.if, leg));
    assert.deepStrictEqual(legsIn('suite', runOf(WHOLE)).flatMap(takenBy), [], 'a run that is not split waits for no times');
    for (const [i, part] of ['1/2', '2/2', '1/1'].entries()) {
      const leg = legsIn('suite', split)[i];
      const { WORKKIT_CI_PART = '', WORKKIT_CI_TIMES = '' } = steps[at].env;
      const file = fromCheckout(valueIn(WORKKIT_CI_TIMES, leg), leg.system);
      assert.deepStrictEqual([valueIn(WORKKIT_CI_PART, leg), file], [part, timesFile(leg.system)], `${leg.system} ${part}: what its tests are told`);
      if (part === '1/1') continue;
      const taken = takenBy(leg).map((step) => [valueIn(step.with.name || '', leg), fromCheckout(valueIn(step.with.path || '', leg), leg.system)]);
      assert.deepStrictEqual(taken, [[valueIn(upload.with.name, split), path.posix.dirname(file)]], `${leg.system} ${part}: scope's times, where its tests look`);
    }
  });

  test('after its tests, green, red or cut off at their limit, a whole leg writes its times and saves them where ci-times.js says so, and a part hands its file up; in a cancelled run neither does', () => {
    const [whole, part] = legsIn('suite', runOf([LINUX, `${WINDOWS} 1/2`]));
    const kept = { success: [['ci-times.js', 'actions/cache/save'], ['ci-times.js'], ['actions/upload-artifact']], cancelled: [[], [], []] };
    for (const [tests, wanted] of [['success', kept.success], ['failure', kept.success], ['cancelled', kept.cancelled]]) {
      const ran = [[whole, 'true'], [whole, 'false'], [part, 'false']]
        .map(([leg, keep]) => ranOn(leg, tests, keep).after.filter((step) => !isRestore(step)).map(whatIs));
      assert.deepStrictEqual(ran, wanted, `the tests' step: ${tests}`);
    }
    // GitHub calls a step past its own limit failed, and ends a job past its limit with nothing after it.
    const limit = Number(stepOf('suite', (step) => starts(step, 'ci-test.js'))['timeout-minutes']);
    assert.ok(limit > 20, `tests cut off at their limit are long enough to be split, got: ${limit} minutes`);
    assert.ok(Number(jobValue(CI, 'suite', 'timeout-minutes')) - limit >= 15, 'the job\'s own limit has room for a slow install and the steps after the tests');
  });

  test('the times job starts ci-times.js on the file of each part of its own system, over the times scope handed on', () => {
    const run = runOf(SPLIT);
    const upload = stepOf('suite', isUpload);
    const sent = legsIn('suite', run).map((leg) => {
      const from = valueIn(upload.with.path, leg);
      assert.deepStrictEqual([slashed(from), takesUp(upload, from)], [`${slashed(leg.runner.temp)}/workkit-ends`, true], 'the shared file goes up');
      return { system: leg.system, name: valueIn(upload.with.name, leg) };
    });
    assert.strictEqual(new Set(sent.map(({ name }) => name)).size, sent.length, `a name for each part, got: ${JSON.stringify(sent)}`);
    assert.deepStrictEqual(sent.filter(({ name }) => /["<>:|*?\r\n\\/]/.test(name)), [], 'names GitHub takes no artifact by');
    const times = valueIn(stepOf('scope', isUpload).with.name, run);

    const systems = legsIn('times', run).map((leg) => {
      const [temp, bin, checkout] = ['ci-times-job-', 'ci-times-node-', 'ci-times-repo-'].map((prefix) => mkTmp(prefix));
      const here = { ...leg, runner: { ...leg.runner, temp } };
      // Each download as the action places it: one artifact by its name in `path` itself, those of a pattern in a folder each.
      const taken = sinceCheckout('times').filter(isDownload).flatMap(({ with: asked }) => {
        const into = path.resolve(checkout, valueIn(asked.path, here));
        if (asked.name) return [[valueIn(asked.name, here), into]];
        const pattern = valueIn(asked.pattern, here);
        const isMerged = asked['merge-multiple'] === 'true';
        return sent.filter(({ name }) => path.matchesGlob(name, pattern)).map(({ name }) => [name, path.join(into, isMerged ? '' : name)]);
      });
      const handedOn = taken.find(([name]) => name === times);
      assert.strictEqual(handedOn?.[1], path.dirname(path.join(checkout, timesFile(LINUX))), `scope's times, got: ${JSON.stringify(taken)}`);
      for (const [name, into] of taken.filter((each) => each !== handedOn)) {
        fs.mkdirSync(into, { recursive: true });
        fs.writeFileSync(path.join(into, 'workkit-ends'), name);
      }
      const log = path.join(bin, 'argv.log');
      const node = stubToolJs(bin, 'node', recordArgvJs(JSON.stringify(log)));
      const { status, stderr } = spawnBash([...NO_RC, '-e', '-c', valueIn(stepOf('times', (step) => starts(step, 'ci-times.js')).run, here)], {
        cwd: checkout, env: { PATH: joinPath(bin, SYSTEM_PATH), WORKKIT_NODE: node, RUNNER_TEMP: temp }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
      });
      assert.strictEqual(status, 0, `the step's line, got: ${stderr}`);
      const [[, system, ...files]] = readArgv(log);
      assert.deepStrictEqual(files.map((file) => fs.readFileSync(path.resolve(checkout, file), 'utf8')).toSorted(), sent.filter((part) => part.system === system).map(({ name }) => name).toSorted(), `${system}: its parts' files`);
      return system;
    });
    assert.deepStrictEqual(systems, [LINUX, WINDOWS], 'one leg for each system');
  });

  test('case 17: the times a leg or the times job saves, those of Windows too, are the ones the next run\'s scope finds on Linux, each system\'s file by itself and each attempt\'s under a key of its own', () => {
    const scope = sinceCheckout('scope');
    const restores = scope.slice(0, scope.findIndex((step) => starts(step, 'ci-legs.js'))).filter(isRestore);
    const next = { ...runOf([LINUX], { github: { run_id: '502' } }), runner: MACHINES[LINUX].runner };
    const saved = [...savedBy('suite', WHOLE), ...savedBy('times', SPLIT)];
    assert.deepStrictEqual(saved.map((each) => each.of), [LINUX, WINDOWS, LINUX, WINDOWS], 'whose times are saved');
    for (const each of saved) {
      const { of, on, key, version: [at] } = each;
      const what = `the times of ${of}, saved on ${on} as ${key} from ${at}`;
      assert.strictEqual(fromCheckout(at, on), timesFile(of), `${what}: the file ci-times.js wrote, and it alone`);
      assert.notStrictEqual(each.keyAgain, key, `${what}: a second attempt's key`);
      assert.strictEqual(restores.filter((step) => isFoundBy(step, next, each)).length, 1, `${what}: found by scope, whose restores are: ${JSON.stringify(restores.map((step) => step.with))}`);
      assert.strictEqual(landsAt(at, on, LINUX), timesFile(of), `${what}: where ci-legs.js reads it`);
    }
  });

  test('a whole leg that is red finds its system\'s older times, on Windows too, before ci-times.js writes the new ones over them', () => {
    const saved = savedBy('suite', WHOLE);
    for (const [i, leg] of legsIn('suite', runOf(WHOLE, { github: { run_id: '502' } })).entries()) {
      const { before, after } = ranOn(leg, 'failure');
      const restores = [...before, ...after.slice(0, after.findIndex((step) => starts(step, 'ci-times.js')))].filter(isRestore);
      assert.strictEqual(restores.filter((step) => isFoundBy(step, leg, saved[i])).length, 1, `${leg.system}, whose restores are: ${JSON.stringify(restores.map((step) => step.with))}`);
    }
  });
});
