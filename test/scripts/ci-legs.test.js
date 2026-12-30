// Tests for .github/scripts/ci-legs.js, the machines a repo's check runs on: which systems, by the repo's `ci.windows`, and
// how many parts of each, by how long its last run took. The kept times are files each case writes (test/lib/ci-leg.js).

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  MINUTE, LINUX, WINDOWS, saidIn, ciLegs,
} = require('../lib/ci-leg');

const BOTH = '{ "enabled": true, "ci": { "windows": true } }\n';

/** The kept times of a run of `minutes` that ran `files` test files. */
const lasted = (minutes, files = 10) => ({
  ms: minutes * MINUTE, times: Object.fromEntries(Array.from({ length: files }, (_, i) => [`test/${i}.test.js`, 1000 * (i + 1)])),
});
/** The legs of <system> in <of> parts; a whole names no part. */
const partsOf = (system, of) => (of === 1 ? [system] : Array.from({ length: of }, (_, i) => `${system} ${i + 1}/${of}`));

describe('ci-legs.js: the systems a check runs on', () => {
  test('case 1: with no times kept, no settings file, no ci key, ci null and ci.windows false are one leg on Linux with no part, and no system is split', () => {
    const shapes = {
      'no settings file': null,
      'no ci key': '{ "enabled": true }\n',
      'ci null': '{ "enabled": true, "ci": null }\n',
      'ci.windows false': '{ "enabled": true, "ci": { "windows": false } }\n',
    };
    for (const [name, text] of Object.entries(shapes)) {
      const { code, all, legs, split } = ciLegs(text);
      assert.strictEqual(code, 0, `${name}: exit 0, got: ${all}`);
      assert.deepStrictEqual([legs, split], [['ubuntu-latest'], []], name);
    }
  });

  test('case 1: with no times kept, ci.windows true is one leg on Linux and one on Windows, neither with a part', () => {
    const { code, all, legs, split } = ciLegs(BOTH);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual([legs, split], [['ubuntu-latest', 'windows-latest'], []]);
  });

  test('case 5: ci.windows "yes" and ci 3: the line naming the value, exit 1, nothing appended', () => {
    const shapes = [
      ['ci.windows "yes"', '{ "ci": { "windows": "yes" } }\n', 'ci-legs: ci.windows in .workkit/settings.json is true or false, got: "yes"'],
      ['ci 3', '{ "ci": 3 }\n', 'ci-legs: ci in .workkit/settings.json is not an object'],
    ];
    for (const [name, text, line] of shapes) {
      const { code, all, appended } = ciLegs(text);
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${all}`);
      assert.ok(all.split(/\r?\n/).includes(line), `${name}: the line, got: ${all}`);
      assert.strictEqual(appended, '', `${name}: nothing appended`);
    }
  });

  test('case 5: a settings file that is not JSON, or not an object: the line naming the file, exit 1, nothing appended', () => {
    for (const [name, text, wanted] of [['not JSON', '{ nope\n', /^ci-legs: \.workkit\/settings\.json is not valid JSON: \S/], ['an array', '[]\n', /^ci-legs: \.workkit\/settings\.json is not a JSON object$/]]) {
      const { code, all, appended } = ciLegs(text);
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${all}`);
      assert.ok(all.split(/\r?\n/).some((l) => wanted.test(l)), `${name}: the line, got: ${all}`);
      assert.strictEqual(appended, '', `${name}: nothing appended`);
    }
  });
});

describe('ci-legs.js: how many parts a system is split into', () => {
  test('case 2: a system whose last run took over 20 minutes is one part for each 20 begun, and each system goes by its own times', () => {
    const rows = [
      ['both at 20 minutes or less', { [LINUX]: lasted(20), [WINDOWS]: lasted(1) }, [1, 1]],
      ['Linux at 53, Windows at 20', { [LINUX]: lasted(53), [WINDOWS]: lasted(20) }, [3, 1]],
      ['Windows at 34, no times of Linux', { [WINDOWS]: lasted(34) }, [1, 2]],
      ['Linux at 21, Windows at 53', { [LINUX]: lasted(21), [WINDOWS]: lasted(53) }, [2, 3]],
    ];
    for (const [name, times, [linux, windows]] of rows) {
      const { code, all, legs, split } = ciLegs(BOTH, times);
      assert.strictEqual(code, 0, `${name}: exit 0, got: ${all}`);
      assert.deepStrictEqual(legs, [...partsOf(LINUX, linux), ...partsOf(WINDOWS, windows)], name);
      assert.deepStrictEqual(split, [...(linux > 1 ? [LINUX] : []), ...(windows > 1 ? [WINDOWS] : [])], `${name}: the systems split`);
    }
  });

  test('case 2: the long times of Windows, kept from when the repo still ran there, make no leg', () => {
    const { legs, split } = ciLegs(null, { [WINDOWS]: lasted(53) });
    assert.deepStrictEqual([legs, split], [['ubuntu-latest'], []]);
  });

  test('case 3: never over 8 parts, and never more than the run had test files and packages', () => {
    const rows = [[lasted(300), 8], [lasted(53, 2), 2], [lasted(53, 1), 1]];
    for (const [kept, of] of rows) {
      const { legs, split } = ciLegs(null, { [LINUX]: kept });
      assert.deepStrictEqual([legs, split], [partsOf(LINUX, of), of > 1 ? [LINUX] : []], `${kept.ms / MINUTE} minutes in ${Object.keys(kept.times).length} files`);
    }
  });

  test('case 4: a file of times that does not parse, or holds no `ms`, counts as none, with one line', () => {
    const quiet = saidIn(ciLegs(BOTH, { [WINDOWS]: lasted(53) }));
    const { times } = lasted(53);
    for (const [name, text] of [['cut off', JSON.stringify(lasted(53)).slice(0, -20)], ['no ms', { times }], ['null', 'null']]) {
      const res = ciLegs(BOTH, { [LINUX]: text, [WINDOWS]: lasted(53) });
      assert.strictEqual(res.code, 0, `${name}: exit 0, got: ${res.all}`);
      assert.deepStrictEqual([res.legs, res.split], [['ubuntu-latest', ...partsOf(WINDOWS, 3)], [WINDOWS]], `${name}: the other system's times still count`);
      const said = saidIn(res).filter((line) => !quiet.includes(line));
      assert.strictEqual(said.length, 1, `${name}: one line more than with no file, got: ${res.all}`);
      assert.ok(said[0].startsWith('ci-legs: ') && said[0].includes(LINUX), `${name}: it names the system's file, got: ${said[0]}`);
    }
  });
});
