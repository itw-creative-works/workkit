// Tests for the clock of jobs/claude-nightly.js: which cadences a day adds, and
// where a rollup's window opens, each rule handed a fixed time. The zone is
// pinned to one whose date differs from UTC's at these times, so a rule that
// read the UTC date instead of the local one answers wrong.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, before, after,
} = require('../lib/harness');
const { savedEnv } = require('../lib/under-env');

const { cadencesOn, sinceOf } = require(path.join(__dirname, '..', '..', 'jobs', 'claude-nightly.js'));

// UTC+13 in November: each instant below is 00:30 or 09:00 local, the day before in UTC.
const ZONE = 'Pacific/Auckland';
const TUESDAY = new Date('2026-11-23T20:00:00Z');
const SUNDAY = new Date('2026-11-21T11:30:00Z');
const FIRST = new Date('2026-11-30T11:30:00Z');
const SUNDAY_FIRST = new Date('2026-10-31T11:30:00Z');
const NEW_YEAR = new Date('2026-12-31T11:30:00Z');

describe('jobs/claude-nightly: the clock', () => {
  let restoreZone;
  before(() => {
    restoreZone = savedEnv(['TZ']);
    process.env.TZ = ZONE;
  });
  after(() => restoreZone());

  test('a Sunday adds the weekly summary to the daily one', () => {
    assert.deepStrictEqual(cadencesOn(TUESDAY), ['daily'], 'a weekday is the daily alone');
    assert.deepStrictEqual(cadencesOn(SUNDAY), ['daily', 'weekly'], 'the local Sunday, a Saturday in UTC');
  });

  test('the 1st adds the monthly summary', () => {
    assert.deepStrictEqual(cadencesOn(FIRST), ['daily', 'monthly'], 'the local 1st, the 30th in UTC');
    assert.deepStrictEqual(cadencesOn(SUNDAY_FIRST), ['daily', 'weekly', 'monthly'], 'a Sunday that is the 1st adds both');
  });

  test('the weekly window opens 7 days back, at 00:00:00Z of the local date', () => {
    assert.strictEqual(sinceOf('weekly', SUNDAY), '2026-11-15T00:00:00Z', 'Sunday the 22nd');
    assert.strictEqual(sinceOf('weekly', SUNDAY_FIRST), '2026-10-25T00:00:00Z', 'across a month');
  });

  test('the monthly window opens 1 month back, at 00:00:00Z of the local date', () => {
    assert.strictEqual(sinceOf('monthly', FIRST), '2026-11-01T00:00:00Z', 'the 1st of December');
    assert.strictEqual(sinceOf('monthly', NEW_YEAR), '2026-12-01T00:00:00Z', 'across a year');
  });
});
