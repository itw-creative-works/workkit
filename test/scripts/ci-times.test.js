// Tests for .github/scripts/ci-times.js, which makes a system's kept times of the shared files its legs left. Each shared
// file is one a real leg wrote, told over as a run of the minutes a case names (retold, test/lib/ci-leg.js), so no case
// writes the file's format by hand and none runs for minutes. How the check's tests ended reaches the script as ci.yml says it.

const assert = require('node:assert/strict');
const { describe, test, before } = require('../lib/harness');
const { says, packageOf } = require('../lib/runner-world');
const { skipWithoutNpm } = require('../lib/core-repo');
const {
  MINUTE, LINUX, WINDOWS, saidIn, ciLegs, leg, endsIn, retold, ciTimes,
} = require('../lib/ci-leg');

// The path from a workspace package's folder to the root.
const UP = '../../';
/** The root's package.json, its test script `script`. */
const manifest = (script, more = {}) => ({ 'package.json': `${JSON.stringify({ name: 'app', private: true, scripts: { test: script }, ...more })}\n` });
const WORKSPACES = { workspaces: ['packages/*'] };
// The package p has a test file of the same name as one of the root's own.
const PACKAGES = {
  ...packageOf('p', { a: says('p1', '', UP) }),
  ...packageOf('q', { q1: says('q1', '', UP) }),
};
/** Three test files of the root's own, `body` in the case of each. */
const threeFiles = (body) => Object.fromEntries(['a', 'b', 'c'].map((name) => [`test/${name}.test.js`, says(name, body)]));
const THREE = { ...manifest('workkit test'), ...threeFiles() };
/** The legs the next check on Linux has by the times `kept`. */
const legsBy = (kept) => ciLegs(null, { [LINUX]: kept }).legs;

describe('ci-times.js: the times of a leg that is a whole system', { skip: skipWithoutNpm() }, () => {
  test('case 9: a green run of 12 minutes: its length, a shorter one than before too, the time of each file and package by its name from the root and no other name, and keep=true; one of 10 or 5 minutes: keep=false', () => {
    const {
      code, all, ends, repo,
    } = leg({
      ...manifest('workkit test', WORKSPACES), 'test/a.test.js': says('a'), 'test/b.test.js': says('b'), ...PACKAGES,
    }, '1/1');
    assert.strictEqual(code, 0, `the leg is green, got: ${all}`);
    const took = {
      'packages/p': 150000, 'packages/q': 70000, 'test/a.test.js': 300000, 'test/b.test.js': 200000,
    };
    for (const [minutes, keep] of [[12, true], [10, false], [5, false]]) {
      const res = ciTimes(WINDOWS, [retold(ends, minutes, { took })], { repo, old: { ms: 19 * MINUTE, times: {} } });
      assert.deepStrictEqual([res.code, res.appended], [0, `keep=${keep}\n`], `${minutes} minutes, got: ${res.all}`);
      // The root's own a, never the one in p, whose files the root's run timed as one package.
      if (keep) assert.deepStrictEqual(res.kept, { ms: minutes * MINUTE, times: took });
    }
  });

  test('case 9: where the script has npm start each package by itself, each test file is named from the root, from a checkout at another path than the leg\'s too', () => {
    const { code, all, ends, repo } = leg({ ...manifest('npm test --workspaces', WORKSPACES), ...PACKAGES }, '1/1');
    assert.strictEqual(code, 0, `the leg is green, got: ${all}`);
    for (const root of [repo, 'D:\\a\\app\\app']) {
      const { kept, all: said } = ciTimes(WINDOWS, [retold(ends, 12, { root })], { repo });
      assert.deepStrictEqual(Object.keys(kept.times), ['packages/p/test/a.test.js', 'packages/q/test/q1.test.js'], `the leg at ${root}, got: ${said}`);
    }
  });

  describe('of a repo of three test files', () => {
    let ends;
    let repo;
    before(() => {
      const whole = leg(THREE, '1/1');
      assert.strictEqual(whole.code, 0, `the leg is green, got: ${whole.all}`);
      ({ ends, repo } = whole);
    });

    test('case 11: a run of 18 minutes cut off in the middle of its third file\'s line: the two that ended have their new times, the third its older one, and the length is up to the second, or the older one where that is more', () => {
      const [took, old] = [1000, 9].map((ms) => ({ 'test/a.test.js': ms, 'test/b.test.js': ms, 'test/c.test.js': ms }));
      const lines = retold(ends, 18, { took }).split('\n');
      const last = lines.findLastIndex((line) => line.includes('"end"'));
      const cutOff = [...lines.slice(0, last), lines[last].slice(0, lines[last].length / 2)].join('\n');
      const { name } = JSON.parse(lines[last]);
      for (const [older, length] of [[1, 12], [19, 19]]) {
        const res = ciTimes(LINUX, [cutOff], { repo, old: { ms: older * MINUTE, times: old }, tests: 'failure' });
        assert.deepStrictEqual([res.code, res.appended], [0, 'keep=true\n'], res.all);
        assert.deepStrictEqual(res.kept, { ms: length * MINUTE, times: { ...took, [name]: old[name] } }, `after ${older} minutes`);
      }
    });

    test('case 13: an older runner, whose ends tell no times: the length alone is kept, and the next check is three parts that run each file once between them', () => {
      const older = retold(ends, 53, { tellsTimes: false });
      assert.deepStrictEqual(endsIn(older).filter(({ ms }) => ms !== undefined), [], 'no end tells a time');
      const { code, all, appended, kept } = ciTimes(LINUX, [older], { repo });
      assert.deepStrictEqual([code, appended], [0, 'keep=true\n'], all);
      assert.deepStrictEqual([kept.ms, Object.keys(kept.times ?? {})], [53 * MINUTE, []]);

      const legs = legsBy(kept);
      assert.deepStrictEqual(legs, [`${LINUX} 1/3`, `${LINUX} 2/3`, `${LINUX} 3/3`]);
      const parts = legs.map((each) => leg(THREE, each.split(' ')[1], { times: kept }));
      for (const part of parts) assert.deepStrictEqual([part.code, part.ran.length], [0, 1], `one file each, got: ${part.all}`);
      assert.deepStrictEqual(parts.flatMap(({ ran }) => ran).sort(), ['a', 'b', 'c']);
    });
  });
});

describe('ci-times.js: the times of a system that ran in three parts', { skip: skipWithoutNpm() }, () => {
  const FILES = {
    ...manifest('workkit test', WORKSPACES),
    'test/a.test.js': says('a'),
    'test/b.test.js': says('b'),
    'test/c.test.js': says('c'),
    'test/d.serial.test.js': says('d'),
    ...PACKAGES,
  };
  // By these the parts are a and d, the package p and c, and b and the package q.
  const times = {
    'test/a.test.js': 60, 'packages/p': 50, 'test/b.test.js': 40, 'packages/q': 30, 'test/c.test.js': 20, 'test/d.serial.test.js': 10,
  };
  const oldOf = (minutes) => ({ ms: minutes * MINUTE, times });
  const took = Object.fromEntries(Object.keys(times).map((name, i) => [name, 1000 * (i + 1)]));
  // The three parts' files, all green, those of a check whose third part had b red, and a checkout for the times job.
  let green;
  let red;
  let repo;
  /** `parts` as the times job has them, each told over as a run of its `minutes`, on a machine where the path of the parts' own checkout leads nowhere. */
  const toldAs = (parts, minutes) => parts.map((text, i) => retold(text, minutes[i], { took, root: '/home/runner/work/app/app' }));
  const timesJob = (texts, options) => ciTimes(LINUX, texts, { repo, job: 'times', ...options });
  before(() => {
    const legs = ['1/3', '2/3', '3/3'].map((part) => leg(FILES, part, { times: oldOf(59) }));
    assert.deepStrictEqual(legs.map(({ code }) => code), [0, 0, 0], `all green, got: ${legs.map(({ all }) => all).join('\n')}`);
    const broken = leg({ ...FILES, 'test/b.test.js': says('b', "assert.fail('b broke');") }, '3/3', { times: oldOf(59) });
    assert.notStrictEqual(broken.code, 0, `red by b, got: ${broken.all}`);
    green = legs.map(({ ends }) => ends);
    red = [green[0], green[1], broken.ends];
    ({ repo } = legs[0]);
  });

  test('case 10: of three green parts the length is the three together, shorter than before too, each file and package has its new time, by sorted names, and parts of 3 minutes make the next check whole again', () => {
    for (const [minutes, length] of [[[20, 18, 15], 53], [[1, 1, 1], 3]]) {
      const res = timesJob(toldAs(green, minutes), { old: oldOf(59) });
      assert.deepStrictEqual([res.code, res.appended], [0, 'keep=true\n'], res.all);
      assert.deepStrictEqual(res.kept, { ms: length * MINUTE, times: took });
      assert.deepStrictEqual(Object.keys(res.kept.times), Object.keys(took).toSorted(), 'the order of the names');
      if (length === 3) assert.deepStrictEqual(legsBy(res.next), [LINUX]);
    }
  });

  test('case 10: with a red file in one part, that file keeps its older time and the others have their new ones, and the length is the larger one of the older and the three together', () => {
    for (const [older, length] of [[59, 59], [40, 53]]) {
      const res = timesJob(toldAs(red, [20, 18, 15]), { old: oldOf(older), tests: 'failure' });
      assert.deepStrictEqual([res.code, res.appended], [0, 'keep=true\n'], res.all);
      assert.deepStrictEqual(res.kept, { ms: length * MINUTE, times: { ...took, 'test/b.test.js': times['test/b.test.js'] } }, `after ${older} minutes`);
    }
  });

  // An upload that failed leaves a check green with a part gone.
  test('case 12: the file of the second part missing, named or not, its tests green: the others count, its files keep their older times, the length is no shorter than the older one, one line more, exit 0', () => {
    const [first, second, third] = toldAs(green, [20, 18, 15]);
    const whole = saidIn(timesJob([first, second, third], { old: oldOf(59) }));
    for (const [name, texts] of [['named, and not there', [first, null, third]], ['not named', [first, third]]]) {
      for (const [older, length] of [[59, 59], [21, 35]]) {
        const res = timesJob(texts, { old: oldOf(older) });
        assert.deepStrictEqual([res.code, res.appended], [0, 'keep=true\n'], `${name}, got: ${res.all}`);
        const { 'packages/p': p, 'test/c.test.js': c } = times;
        assert.deepStrictEqual(res.kept, { ms: length * MINUTE, times: { ...took, 'packages/p': p, 'test/c.test.js': c } }, `${name}, after ${older} minutes`);
        assert.strictEqual(saidIn(res).length, whole.length + 1, `${name}: one line, got: ${res.all}`);
      }
    }
  });

  test('case 12: no part left a file, as when every install failed: exit 0, and the next check has the legs of this one', () => {
    const res = timesJob([null], { old: oldOf(59), tests: 'failure' });
    assert.strictEqual(res.code, 0, res.all);
    assert.deepStrictEqual(legsBy(res.next), [`${LINUX} 1/3`, `${LINUX} 2/3`, `${LINUX} 3/3`]);
  });

  test('case 16: a push that breaks every file in seconds leaves the next check its three legs, and so does one whose test script ends before a test starts', () => {
    const old = { ms: 59 * MINUTE, times: { 'test/a.test.js': 30, 'test/b.test.js': 20, 'test/c.test.js': 10 } };
    const legs = legsBy(old);
    assert.deepStrictEqual(legs, [`${LINUX} 1/3`, `${LINUX} 2/3`, `${LINUX} 3/3`], 'the check of the push');
    const pushes = {
      'every file broken': [{ ...manifest('workkit test'), ...threeFiles("assert.fail('broke');") }, 3],
      'no test started': [{ ...manifest('exit 1'), ...threeFiles() }, 0],
    };
    for (const [name, [files, red]] of Object.entries(pushes)) {
      const parts = legs.map((each) => leg(files, each.split(' ')[1], { times: old }));
      const ends = parts.flatMap((part) => endsIn(part.ends));
      assert.deepStrictEqual([parts.filter(({ code }) => code !== 0).length, ends.length, ends.filter(({ end }) => end === 'red').length], [3, red, red], `${name}: every part red, got: ${parts[0].all}`);
      const res = timesJob(parts.map((part) => part.ends), { repo: parts[0].repo, old, tests: 'failure' });
      assert.strictEqual(res.code, 0, `${name}, got: ${res.all}`);
      assert.deepStrictEqual(legsBy(res.next), legs, `${name}: the next check, by ${JSON.stringify(res.next)}`);
    }
  });
});
