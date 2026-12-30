// Tests for docs:state-check's logic, stateCheckContext(facts) in
// hooks/mods/state-check.js: the announcements a chat's first prompt brings about
// the inbox count, the capture file, a repo CLAUDE.md and an AGENTS.md past
// its budget; and the folder the look for issues out of the format keeps its
// marks in. The facts' shape is test/lib/mods-inputs.js's. The cases about
// gh, the cache, the look and the folder are test/mods/session-start.test.ts,
// what a later prompt asks GitHub again test/mods/session-open.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf, stateFacts } = require('../lib/mods-inputs');

const { FIX_NOW, inboxCacheDir, lookDir, stateCheckContext } = mods('state-check');
const say = (facts) => textOf(stateCheckContext(stateFacts(facts)));

describe('state-check: status:inbox issues', () => {
  test('three open inbox issues: announces the count and offers triage', () => {
    const out = say({ inbox: 3 });
    assert.ok(out.includes('3 open status:inbox issues'), `reports 3, got: ${out}`);
    assert.ok(out.includes('workkit:triage'), 'points at triage');
  });

  test('one issue: singular grammar', () => {
    const out = say({ inbox: 1 });
    assert.ok(out.includes('1 open status:inbox issue.'), `singular form, got: ${out}`);
  });
});

describe('state-check: the folder of the look\'s marks', () => {
  test('it sits beside the inbox counts\', never in it, since a gh call that moves the inbox empties each file there, and WORKKIT_STATE_CHECK_CACHE moves both', () => {
    const moved = { HOME: '/w/home', WORKKIT_STATE_CHECK_CACHE: '/w/cache' };
    assert.strictEqual(lookDir({ HOME: '/w/home' }), '/w/home/.claude/logs/state-check-format');
    assert.deepStrictEqual([inboxCacheDir(moved), lookDir(moved)], ['/w/cache', '/w/cache-format']);
  });
});

describe('state-check: local .workkit/capture.md', () => {
  test('a non-empty capture file: announces it', () => {
    const out = say({ capture: '# capture\n> dump anything\n\nan idea\nanother\n' });
    assert.ok(out.includes('the local capture file has entries'), `announces it, got: ${out}`);
    assert.ok(out.includes('triage drains it'), 'names the drain');
  });

  test('a header-only capture file: silent', () => {
    assert.strictEqual(say({ capture: '# capture\n> dump anything here\n\n' }), '', 'headings, blockquotes and blanks are not entries');
  });

  test('inbox issues + captures: both in one context', () => {
    const out = say({ inbox: 2, capture: 'note\n' });
    assert.ok(out.includes('2 open status:inbox') && out.includes('the local capture file has entries'), `both signals, got: ${out}`);
  });
});

describe('state-check: a repo CLAUDE.md is deleted, renamed or merged', () => {
  test('a pointer-only CLAUDE.md: says to delete it', () => {
    const out = say({ claude: '@AGENTS.md\n', agents: '# repo\n' });
    assert.ok(out.includes('git rm CLAUDE.md'), `names the delete, got: ${out}`);
    assert.ok(!out.includes('git mv'), 'never the rename');
    assert.ok(!out.includes('by hand'), 'never the merge');
  });

  test('a pointer with blank lines and trailing spaces: still pointer-only', () => {
    assert.ok(say({ claude: '\n  @AGENTS.md  \r\n\n' }).includes('git rm CLAUDE.md'), 'names the delete');
  });

  test('a content CLAUDE.md with no AGENTS.md beside it: says to rename it', () => {
    const out = say({ claude: '# Big Doc\n\nlots of rules\n' });
    assert.ok(out.includes('git mv CLAUDE.md AGENTS.md'), `names the rename, got: ${out}`);
    assert.ok(out.includes('history'), 'says the rename keeps history');
    assert.ok(!out.includes('@AGENTS.md'), `no pointer goes back in its place, got: ${out}`);
    assert.ok(!out.includes('git rm CLAUDE.md'), 'never the delete');
  });

  test('a content CLAUDE.md beside an AGENTS.md: says to merge by hand', () => {
    const out = say({ claude: '@AGENTS.md\n\nUse tabs.\n', agents: '# repo\n\nthe overview\n' });
    assert.ok(out.includes('by hand'), `names the hand merge, got: ${out}`);
    assert.ok(!out.includes('git mv'), 'never the rename: AGENTS.md is already there');
  });

  test('no CLAUDE.md: silent', () => {
    assert.ok(!say({}).includes('CLAUDE.md'), 'a missing file is fine');
  });
});

describe('state-check: oversized AGENTS.md', () => {
  test('AGENTS.md over 250 lines: announces the offload', () => {
    const out = say({ agents: `# repo\n${'line\n'.repeat(255)}` });
    assert.ok(out.includes('AGENTS.md'), `announces the oversized file, got: ${out}`);
    assert.ok(out.includes('250'), 'states the budget');
  });

  test('AGENTS.md within budget: silent', () => {
    assert.ok(!say({ agents: `# repo\n${'line\n'.repeat(100)}` }).includes('AGENTS.md'), 'a compliant file stays silent');
  });

  test('a dense AGENTS.md inside the line count: announces the density rule', () => {
    const out = say({ agents: `# repo\n${'x'.repeat(2100)}\n${'line\n'.repeat(100)}` });
    assert.ok(out.includes('1 line over 400 bytes'), `announces the dense line, got: ${out}`);
    assert.ok(out.includes('density rule'), 'names the rule');
    assert.ok(out.includes('board-guard'), 'says writes bounce until it fits');
    assert.ok(!out.includes('budget 250'), 'the line count is not the complaint');
  });

  test('several dense lines: the count is plural', () => {
    const out = say({ agents: `# repo\n${`${'x'.repeat(500)}\n`.repeat(3)}` });
    assert.ok(out.includes('3 lines over 400 bytes'), `counts them, got: ${out}`);
  });
});

describe('state-check: a mechanical fix is made now, never asked', () => {
  const times = (text, part) => text.split(part).length - 1;
  const mechanical = [
    ['a pointer-only CLAUDE.md', { claude: '@AGENTS.md\n', agents: '# repo\n' }],
    ['a content CLAUDE.md with no AGENTS.md', { claude: '# Big Doc\n\nlots of rules\n' }],
    ['a dense AGENTS.md', { agents: `# repo\n${'x'.repeat(500)}\n` }],
    ['an AGENTS.md over its line budget', { agents: `# repo\n${'line\n'.repeat(255)}` }],
  ];
  for (const [name, facts] of mechanical) {
    test(`${name}: the nudge carries the fix-now instruction once`, () => {
      const out = say(facts);
      assert.strictEqual(times(out, FIX_NOW), 1, `one fix-now instruction, got: ${out}`);
    });
  }

  test('the hand merge of a CLAUDE.md beside an AGENTS.md, a judgment call, carries no fix-now instruction', () => {
    const out = say({ claude: 'Use tabs.\n', agents: '# repo\n' });
    assert.ok(out.includes('by hand'), `the merge nudge fires, got: ${out}`);
    assert.strictEqual(times(out, FIX_NOW), 0, `no fix-now instruction, got: ${out}`);
  });

  test('the inbox and capture nudges, which need triage, carry no fix-now instruction', () => {
    const out = say({ inbox: 2, capture: 'note\n' });
    assert.ok(out.includes('workkit:triage'), `both nudges fire, got: ${out}`);
    assert.strictEqual(times(out, FIX_NOW), 0, `no fix-now instruction, got: ${out}`);
  });
});
