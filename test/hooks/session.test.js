// Tests for docs:session's logic: sessionContext({ path, work, state, brief, repoSlug, now, faults }) and briefLine(brief, repoSlug,
// now) in hooks/mods/session.js. The held work folder's state handed back with its closing lines, the light bar, the line naming a cloud brief
// that stopped arriving, a line per settings fault, and the block of a chat holding no work folder (noFolderBlock); every date counts from SESSION_NOW. The wiring (every source, the repo root, the
// opt-in, the visible channel, the brief marker's read) is test/mods/session-start.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, WORKKIT_DIR: W } = require('../lib/harness');
const {
  mods, textOf, sessionFacts, daysBefore, briefMarker,
} = require('../lib/mods-inputs');

const TEMPLATE = path.join(__dirname, '..', '..', 'workflow', 'templates', 'session.md');
const OWNER = 'Owner: this chat holds the work folder harness. Say "continue" and it resumes the queue above.';
const MANAGER = 'Manager: open your first reply after a restart or compaction with this state in plain words.';

// The held work folder's session.md, which the SESSION STATE line names, and its work name; every call carries both.
const STATE_PATH = `/w/repo/${W}/state/harness/session.md`;
const session = (facts) => mods('session').sessionContext({ ...sessionFacts(facts), path: STATE_PATH, work: 'harness' });
const ctx = (facts) => session(facts).context || '';
const brief = (marker, repoSlug = null) => textOf(mods('session').briefLine(marker, repoSlug, sessionFacts().now));

const filled = (lines) => [
  '# Session',
  '',
  '## Active',
  ...lines.map((l) => `- ${l}`),
  '',
  '## Queue',
  '',
  '## Notes',
  '',
].join('\n');

const notes = (n) => Array.from({ length: n }, (_, i) => `note ${i}`);

describe('session: the file is injected when it has content', () => {
  test('a non-empty session.md is handed back, with the path named', () => {
    const out = session({ state: filled(['#12: the board sweep, mid-build']) });
    assert.ok(out.context.includes('#12: the board sweep, mid-build'), `the content is in the context: ${out.context}`);
    assert.ok(out.context.includes(`SESSION STATE: ${STATE_PATH}`), `the preamble names the file by its path: ${out.context}`);
  });
});

describe('session: the closing lines', () => {
  test('the context ends with the owner resume line', () => {
    const lines = ctx({ state: filled(['#12: the board sweep, mid-build']) }).trimEnd().split('\n');
    assert.strictEqual(lines.pop(), OWNER, 'the last line is addressed to the owner');
  });

  test('the context carries the manager duty line', () => {
    assert.ok(ctx({ state: filled(['#12: mid-build']) }).includes(MANAGER), 'the first reply after a restart opens with the state');
  });

  test('a rule separates the file body from the closing lines', () => {
    const lines = ctx({ state: filled(['#12: mid-build']) }).split('\n');
    const rule = lines.indexOf('---');
    assert.ok(rule > 0, 'the injection carries a --- rule');
    assert.ok(lines.findIndex((l) => l.includes('#12: mid-build')) < rule, 'the file body is above the rule');
    assert.ok(lines.findIndex((l) => l.startsWith('Manager:')) > rule, 'the closing lines are below it');
  });
});

describe('session: silence', () => {
  test('no session.md at all: silent exit 0', () => {
    const out = session({ state: null });
    assert.strictEqual(out.context || '', '', 'says nothing');
  });

  test('an empty session.md: silent', () => {
    const out = session({ state: '' });
    assert.strictEqual(out.context || '', '', 'says nothing');
  });

  test('the shipped template, untouched: headings and notes only, silent', () => {
    const out = session({ state: fs.readFileSync(TEMPLATE, 'utf8') });
    assert.strictEqual(out.context || '', '', 'a freshly seeded file counts zero content lines');
  });

  test('a header-only session.md: silent, and the closing lines do not leak', () => {
    const out = session({ state: filled([]) });
    assert.strictEqual(out.context || '', '', 'headings alone inject nothing, not even the closing lines');
  });
});

describe('session: the light bar', () => {
  test('past ~40 content lines the injection says it is a queue, not a journal', () => {
    const text = ctx({ state: filled(notes(45)) });
    assert.ok(text.includes('note 44'), 'the content is still handed back');
    assert.ok(text.split('\n').some((l) => l.startsWith('NOTE:')), `a NOTE: line is appended: ${text}`);
    assert.match(text, /queue, not a journal/, 'the warning says what the file is');
    assert.ok(text.includes('45 content lines'), 'the warning counts content lines only');
  });

  test('at the bar there is no warning', () => {
    const text = ctx({ state: filled(notes(40)) });
    assert.doesNotMatch(text, /queue, not a journal/, '40 lines is still light');
    assert.ok(!text.split('\n').some((l) => l.startsWith('NOTE:')), 'no NOTE: line');
  });

  test('one more than the bar is the first warning: 41 content lines', () => {
    const text = ctx({ state: filled(notes(41)) });
    assert.ok(text.includes('41 content lines'), `41 is past the bar: ${text}`);
  });
});

describe('session: the cloud brief went quiet', () => {
  test('a brief days old is named, with the fix and the check', () => {
    const text = ctx({ brief: briefMarker(10), repoSlug: 'owner/private-home' });
    assert.ok(text.includes(`cloud brief: last posted ${daysBefore(10)} (10 days ago)`), `the line names the date and the gap: ${text}`);
    assert.ok(text.includes('workkit setup --token'), `the fix is the token mint: ${text}`);
    assert.ok(text.includes('gh run list --repo owner/private-home --workflow workkit-brief.yml'), `and the check names the home repo: ${text}`);
  });

  test('the line rides alone: no session.md is still a session that hears it', () => {
    const out = session({ brief: briefMarker(4) });
    assert.ok(out.context.startsWith('cloud brief: last posted'), `the alert is the whole context: ${out.context}`);
    assert.ok(!out.context.includes('SESSION STATE'), 'there is no state to hand back');
  });

  test('a machine that has not checked in days names itself, not the runner', () => {
    const text = ctx({ brief: briefMarker(10, 5), repoSlug: 'owner/private-home' });
    assert.ok(text.includes(`last posted ${daysBefore(10)} (10 days ago)`), `the staleness is still reported: ${text}`);
    assert.ok(text.includes(`this machine last checked ${daysBefore(5)}`), `and the marker's own age is named: ${text}`);
    assert.ok(!text.includes('fresh token'), 'the runner is not blamed for a machine that was off');
    assert.ok(!text.includes('workkit setup --token'), 'and no token is minted over it');
    assert.ok(text.includes('gh run list --repo owner/private-home --workflow workkit-brief.yml'), `the check still rides: ${text}`);
  });

  test('a check from yesterday is a current marker: the runner wording stands', () => {
    const text = brief(briefMarker(9, 1));
    assert.ok(text.includes('the runner likely needs a fresh token; fix: workkit setup --token'), `one day is the ordinary morning on this side of the marker too: ${text}`);
    assert.ok(!text.includes('this machine last checked'), 'the machine is not blamed for a board it did read');
  });

  test('a marker with no checkedAt at all: silent', () => {
    assert.strictEqual(brief({ lastBrief: daysBefore(8) }), '', 'without knowing when it was written, the marker cannot say whose silence it is');
    assert.strictEqual(ctx({ brief: { lastBrief: daysBefore(8) } }), '', 'and the whole context is silent');
  });

  test('with no home repo named, the check clause is left off rather than guessed', () => {
    const text = brief(briefMarker(3));
    assert.ok(text.includes('workkit setup --token'), 'the fix is still there');
    assert.ok(!text.includes('gh run list'), `and nothing is invented to check: ${text}`);
  });

  test('the alert leads, and the session state keeps its own closing lines', () => {
    const out = session({ state: filled(['#12: mid-build']), brief: briefMarker(5) });
    assert.ok(out.context.startsWith('cloud brief: last posted'), `the alert is first: ${out.context.slice(0, 80)}`);
    assert.ok(out.context.includes('#12: mid-build'), 'the state is still handed back');
    assert.ok(out.context.trimEnd().endsWith('resumes the queue above.'), 'and the owner line is still last');
  });

  test('a brief posted yesterday is not stale: one day is the ordinary morning', () => {
    assert.strictEqual(brief(briefMarker(1)), '', 'says nothing');
  });

  test('two days is the first stale morning', () => {
    const text = brief(briefMarker(2));
    assert.ok(text.includes('(2 days ago)'), `the bar is one whole day: ${text}`);
  });

  test('no marker at all: silent, the machine that has never run the job', () => {
    assert.strictEqual(brief(null), '', 'nothing is claimed about a board nobody has read');
    assert.strictEqual(ctx({ brief: null }), '', 'and the whole context is silent');
  });

  // Each HEAD marker, then the same marker checked today, so a missing checkedAt is not what silences it.
  test('a marker whose date is not one: silent', () => {
    assert.strictEqual(brief({ lastBrief: 'never' }), '', 'nothing is counted from a non-date');
    assert.strictEqual(brief({ lastBrief: 'never', checkedAt: `${daysBefore(0)}T09:00:00Z` }), '', 'nor from a non-date checked today');
  });

  test('a marker dated in the future: silent', () => {
    assert.strictEqual(brief({ lastBrief: daysBefore(-3) }), '', 'a negative gap is nobody\'s stale brief');
    assert.strictEqual(brief({ lastBrief: daysBefore(-3), checkedAt: `${daysBefore(0)}T09:00:00Z` }), '', 'checked today or not');
  });
});

describe('session: the settings faults are named', () => {
  const FAULT = { file: 'X', key: 'tests', line: 'X: tests is not an object, so the value below it stands' };
  const FACTS = { state: filled(['#12: mid-build']), brief: briefMarker(5) };
  const withFaults = (faults) => mods('session').sessionContext({
    ...sessionFacts(FACTS), path: STATE_PATH, work: 'harness', faults,
  }).context || '';

  test('one fault: its settings: line rides after the brief alert and before the state block; no fault: no settings: line', () => {
    const lines = withFaults([FAULT]).split('\n');
    const at = lines.indexOf('settings: X: tests is not an object, so the value below it stands');
    assert.ok(at >= 0, `the fault's line: ${lines.join('\n')}`);
    assert.ok(lines.findIndex((l) => l.startsWith('cloud brief:')) < at, 'after the brief alert');
    assert.ok(at < lines.findIndex((l) => l.startsWith('SESSION STATE')), 'before the state block');

    const none = withFaults([]);
    assert.ok(!none.split('\n').some((l) => l.startsWith('settings:')), `no settings: line: ${none}`);
  });
});

describe('session: a chat holding no work folder', () => {
  const block = (none) => mods('session').noFolderBlock(none).split('\n');
  const ASK = 'Manager: at the first edit or new issue, run workkit work show, take a released folder whose Active line fits the work (workkit work take <work>), else start one (workkit work new <work>), asking the owner nothing, then tell the owner in one line which folder this chat holds.';

  test('harness taken by sessB, docs released and notes with nothing active: the taken line, each folder\'s line, then the ask', () => {
    const folders = [
      { work: 'docs', holder: null, active: '#30: the docs pass' },
      { work: 'harness', holder: 'sessB', active: '#12: the harness hooks' },
      { work: 'notes', holder: null, active: null },
    ];
    assert.deepStrictEqual(block({ folders, takenBy: { work: 'harness', holder: 'sessB' } }), [
      'WORK FOLDER: this chat holds no work folder yet.',
      'The work folder harness this chat held is held now by the chat sessB.',
      "The repo's work folders:",
      '- docs [released]: #30: the docs pass',
      '- harness [held by another chat]: #12: the harness hooks',
      '- notes [released]: nothing active',
      ASK,
    ]);
  });

  test('no work folder and none taken: the repo has none yet, then the ask', () => {
    assert.deepStrictEqual(block({ folders: [], takenBy: null }), ['WORK FOLDER: this chat holds no work folder yet.', 'The repo has no work folder yet.', ASK]);
  });
});
