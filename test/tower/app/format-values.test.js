//
// Tests for the tower dashboard's format.js: values into markup.
// The shared prologue (the lib loader, the DOM double, the fixtures) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs } = require('./helpers');

describe('tower/app: format - values into markup', () => {
  let format;
  before(async () => { ({ format } = await loadLibs()); });

  test('esc turns every markup character into text', () => {
    assert.strictEqual(format.esc('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;', 'escaped');
    assert.strictEqual(format.esc('a & b'), 'a &amp; b', 'the ampersand goes first, so nothing is double-escaped');
    assert.strictEqual(format.esc(null), '', 'null is nothing, never the word null');
    assert.strictEqual(format.esc(0), '0', 'and zero is still zero');
  });

  test('num keeps a real zero and only shows a dash for the unknown', () => {
    assert.strictEqual(format.num(0), '0', 'zero open issues is a fact');
    assert.strictEqual(format.num(null), '-', 'unknown is not zero');
    assert.strictEqual(format.num(undefined), '-', 'and neither is absent');
  });

  test('compact scales at each threshold and refuses a non-number', () => {
    assert.strictEqual(format.compact(999), '999', 'under a thousand is itself');
    assert.strictEqual(format.compact(1000), '1.0K', 'the thousand boundary');
    assert.strictEqual(format.compact(1234567), '1.23M', 'millions to two places');
    assert.strictEqual(format.compact(2500000000), '2.50B', 'billions too');
    assert.strictEqual(format.compact(-1500), '-1.5K', 'a negative scales the same way');
    assert.strictEqual(format.compact('nope'), '-', 'a non-number is unknown, not NaN on the page');
  });

  test('money is precise where a cost is small and rounder where it is not', () => {
    assert.strictEqual(format.money(0.0125), '$0.013', 'three places under ten dollars');
    assert.strictEqual(format.money(42.5), '$42.50', 'two places above it');
    // An unpriced model is `null`, and every caller checks for it before asking
    // for a dollar amount - what reaches here is always a number or a mistake.
    assert.strictEqual(format.money('nope'), '-', 'a non-number is a dash, never $NaN');
  });

  test('day draws the day, and the caller says what no date looks like', () => {
    const stamp = '2026-08-19T09:00:00Z';
    const drawn = format.day(stamp);
    assert.ok(drawn.includes('2026') && drawn !== stamp, `a timestamp is drawn as its day, never as the string it arrived as: ${drawn}`);
    // The two surfaces want opposite things out of an absent date, which is why
    // the fallback is an argument rather than a decision made here.
    assert.strictEqual(format.day(''), '', 'a line that is only a date would rather be absent than be a dash');
    assert.strictEqual(format.day(undefined), '', 'and an absent value is the same nothing');
    assert.strictEqual(format.day('not a date', '-'), '-', 'while a labelled row asks for the dash it draws');
    assert.strictEqual(format.day(undefined, '-'), '-', 'whatever shape the missing date arrived in');
  });

  test('documentMeta is what a post is and when, and never a lone separator', () => {
    const stamp = '2026-08-19T09:00:00Z';
    assert.strictEqual(format.documentMeta({ kind: 'brief', createdAt: stamp }), `brief · ${format.day(stamp)}`, 'what it is and the day it was published');
    assert.strictEqual(format.documentMeta({ kind: 'summary' }), 'summary', 'a post with no date is its kind alone');
    assert.strictEqual(format.documentMeta({ createdAt: stamp }), format.day(stamp), 'and one with no kind is the day alone');
    assert.strictEqual(format.documentMeta({}), '', 'a document that says neither says nothing at all');
  });

  test('shortPath names a repo by its last segment', () => {
    assert.strictEqual(format.shortPath('/Users/alice/Developer/Repositories/acme/workkit'), 'workkit', 'the leaf');
    assert.strictEqual(format.shortPath('/trailing/slash/'), 'slash', 'a trailing slash is not a segment');
    assert.strictEqual(format.shortPath(''), '', 'nothing in, nothing out');
  });

  test('the board’s columns are the pipeline in stage order, the waiting states apart from it', () => {
    assert.deepStrictEqual(format.STATUSES.map((s) => s.key), ['inbox', 'specced', 'building', 'qa', 'complete', 'blocked', 'backlog'], 'the stages in the order the spec defines them, `complete` between the check and the ship (#196)');
    assert.deepStrictEqual(format.STATUSES.map((s) => s.label), ['Inbox', 'Specced', 'Building', 'QA', 'Complete', 'Blocked', 'Backlog'], 'and each column is titled the way a human reads it');
    assert.strictEqual(format.STATUSES.length, 7, 'seven lanes - a missing label is not a place an issue lives (#118)');
    assert.ok(!format.STATUSES.some((s) => !s.key), 'so no column stands for the absence of one');
    // The pocket flag splits the Board's two regions, so a status added without
    // one lands in the pipeline as a stage; a waiting state has to say so.
    assert.deepStrictEqual(format.STATUSES.filter((s) => !s.pocket).map((s) => s.key), ['inbox', 'specced', 'building', 'qa', 'complete'], 'the pipeline is the five stages, and they read as a flow');
    assert.deepStrictEqual(format.STATUSES.filter((s) => s.pocket).map((s) => s.key), ['blocked', 'backlog'], 'and the pockets are the two states of waiting, which are no stage at all');
  });

  test('every status has a colour, and one the pipeline does not name still has one', () => {
    for (const status of format.STATUSES) {
      assert.ok(format.statusColor(status.key).startsWith('var(--omega-'), `${status.key || 'no status'} resolves to a theme token`);
    }
    assert.strictEqual(format.statusToken('nonsense'), '--omega-ink-muted', 'an unknown status is drawn, not dropped');
    assert.notStrictEqual(format.statusToken('building'), format.statusToken(''), 'in-flight work and a status the vocabulary does not name never share a colour');
    // One lane, one colour: a column header, a card chip and a chart slice are
    // all read by hue.
    const tokens = format.STATUSES.map((status) => format.statusToken(status.key));
    assert.strictEqual(new Set(tokens).size, tokens.length, 'no two statuses are drawn in one colour');
    // The ok green is a verdict: `complete` is the check passed, and `qa`, the
    // wait for it, wears the one ramp slot no vocabulary had taken.
    assert.strictEqual(format.statusToken('complete'), '--omega-ok', 'complete wears the ok green - the check passed, ready to ship');
    assert.strictEqual(format.statusToken('qa'), '--omega-chart-4', 'qa gives that green up for the magenta - waiting on a check is no verdict (#203)');
    assert.strictEqual(format.statusToken('specced'), '--omega-chart-3', 'and specced gave it up for the categorical purple before either');
  });

  test('a priority is drawn from the theme, and the unlabelled middle is neutral', () => {
    assert.strictEqual(format.priorityToken('high'), '--omega-danger', 'high takes the theme’s alarm red');
    assert.strictEqual(format.priorityToken('low'), '--omega-ink-faint', 'and low the faint end');
    assert.strictEqual(format.priorityToken(''), '--omega-ink-muted', 'normal priority is never written on an issue and is drawn neutral');
    assert.strictEqual(format.priorityToken('nonsense'), '--omega-ink-muted', 'and so is a priority the vocabulary does not name');
    // A hue is unique inside a vocabulary and free across them, since every chip
    // carries its own word and glyph. "High" and "blocked" both want attention;
    // "low" and "backlog" both say the opposite about urgency.
    assert.strictEqual(format.priorityToken('high'), format.statusToken('blocked'), 'the loud end is the one the pipeline raises its hand in');
    assert.strictEqual(format.priorityToken('low'), format.statusToken('backlog'), 'and the quiet end is the one the pipeline parks in');
    assert.strictEqual(new Set([format.priorityToken('high'), format.priorityToken('low')]).size, 2, 'and the two ends of the one vocabulary are never the same colour');
  });

  test('a status chip is the colour its Board column header carries', () => {
    for (const status of format.STATUSES) {
      const chip = format.statusChip(status.key);
      assert.ok(chip.includes(`--omega-tone: ${format.statusColor(status.key)}`), `${status.key} is drawn in the column’s own token`);
      assert.ok(chip.includes('omega-badge-tone'), 'through the framework’s tone chip, never a colour of its own');
      assert.ok(chip.includes(`>${status.key}<`), 'labelled with the status itself');
    }
    assert.strictEqual(format.statusChip(''), '', 'an issue carrying no status draws no chip');
    assert.ok(!format.statusChip('<img src=x>').includes('<img'), 'a hostile status is escaped');
  });

  // ── The missing-status alert ─────────────────────────────────────────────
  // A missing `status:` label is a pipeline fault the daily heal repairs, not a
  // place an issue lives, so it is drawn as an alarm above the board.

  test('issues carrying no status label become one danger alert, not a column', () => {
    const markup = format.noStatusAlert([
      { repo: 'ITW/workkit', number: 4, title: 'Wire the thing', url: 'https://github.com/ITW/workkit/issues/4' },
      { repo: 'ITW/workkit', number: 9, title: 'Other thing', status: '', url: 'https://github.com/ITW/workkit/issues/9' },
      { repo: 'ITW/workkit', number: 12, title: 'Fine', status: 'building', url: 'https://github.com/ITW/workkit/issues/12' },
    ]);
    assert.ok(markup.includes('alert-danger'), 'in the theme’s danger tone, which no ordinary board state uses');
    assert.ok(markup.includes('2 issues carry no status label'), 'counting only the ones missing a label');
    assert.ok(markup.includes('href="https://github.com/ITW/workkit/issues/4"'), 'each one a link to its GitHub page');
    assert.ok(markup.includes('href="https://github.com/ITW/workkit/issues/9"'), 'including the one whose label is the empty string');
    assert.ok(!markup.includes('/issues/12'), 'and an issue that carries a status is not in it');
    assert.ok(markup.includes('target="_blank"') && markup.includes('rel="noopener"'), 'opening away from the board, like every other external link');
  });

  test('the alert says the singular when there is one, and nothing at all when there are none', () => {
    const one = format.noStatusAlert([{ repo: 'ITW/workkit', number: 4, title: 'Alone', url: 'u' }]);
    assert.ok(one.includes('1 issue carries no status label'), 'one issue is not "1 issues"');
    assert.strictEqual(format.noStatusAlert([{ repo: 'ITW/workkit', number: 4, status: 'inbox', title: 'Fine', url: 'u' }]), '', 'a board whose every issue is labelled draws nothing - the normal day');
    assert.strictEqual(format.noStatusAlert([]), '', 'and neither does an empty board');
  });

  test('the alert names the repo only when the board is showing several', () => {
    const issues = [{ repo: 'ITW/workkit', number: 4, title: 'Wire the thing', url: 'u' }];
    const many = format.noStatusAlert(issues, true);
    assert.ok(many.includes('ITW/workkit') && many.includes('#4'), 'a multi-repo board qualifies the issue by repo, as its cards do');
    const one = format.noStatusAlert(issues, false);
    assert.ok(!one.includes('ITW/workkit') && one.includes('#4'), 'and a single-repo board does not repeat what the whole page already says');
  });

  test('a hostile title in the alert renders as text', () => {
    const markup = format.noStatusAlert([{
      repo: '<img src=x>', number: 4, title: '<script>alert(1)</script>', url: '" onmouseover="x',
    }], true);
    assert.ok(!markup.includes('<script>'), 'the title is escaped');
    assert.ok(!markup.includes('<img'), 'and so is the repo slug');
    assert.ok(!markup.includes('" onmouseover="x"'), 'and a url cannot break out of its attribute');
  });

  test('the chart series keeps unlabeled issues visible, and only while they exist', () => {
    // A chart that dropped unlabeled issues would sum short of the open count
    // beside it. Hard-coded expectations either side of the boundary.
    const clean = format.statusBreakdown([
      { status: 'inbox' }, { status: 'building' }, { status: 'building' },
    ]);
    assert.deepStrictEqual(clean.labels, ['Inbox', 'Specced', 'Building', 'QA', 'Complete', 'Blocked', 'Backlog'], 'no drift means seven slices, nothing more');
    assert.deepStrictEqual(clean.values, [1, 0, 2, 0, 0, 0, 0], 'each status counts its own');
    assert.strictEqual(clean.labels.length, clean.colors.length, 'labels and colors stay in step');
    // The series is the column list's own: STATUSES, never a list of its own.
    assert.strictEqual(clean.labels.length, format.STATUSES.length, 'one slice per lane, and the lanes are format.js’s');

    const drifted = format.statusBreakdown([{ status: 'inbox' }, { status: '' }, {}]);
    assert.strictEqual(drifted.labels[drifted.labels.length - 1], 'No status', 'an unlabeled issue is a visible slice');
    assert.deepStrictEqual(drifted.values, [1, 0, 0, 0, 0, 0, 0, 2], 'counted, so the ring sums to the open count');
    assert.strictEqual(drifted.values.reduce((sum, value) => sum + value, 0), 3, 'nothing dropped');
    assert.notStrictEqual(drifted.colors[drifted.colors.length - 1], format.statusColor('blocked'), 'and its color is no pipeline status’s');
  });

  test('a priority chip is drawn through the same system, at both ends', () => {
    const high = format.priorityChip('high');
    const low = format.priorityChip('low');
    assert.ok(high.includes('--omega-tone: var(--omega-danger)') && high.includes('>high<'), 'high in the alarm colour');
    assert.ok(low.includes('--omega-tone: var(--omega-ink-faint)') && low.includes('>low<'), 'low in the faint one');
    assert.ok(high.includes('omega-badge-tone') && low.includes('omega-badge-tone'), 'both through the tone chip');
    assert.strictEqual(format.priorityChip(''), '', 'the unlabelled middle draws nothing');
    assert.strictEqual(format.priorityChip('nonsense'), '', 'and neither does a priority that is not one');
  });

  test('a column reads in three priority bands, newest first inside each', () => {
    const issue = (priority, updatedAt) => ({ priority, updatedAt });
    const shuffled = [
      issue('low', '2026-07-30'),
      issue(null, '2026-07-28'),
      issue('high', '2026-07-20'),
      issue(null, '2026-07-29'),
      issue('high', '2026-07-21'),
      issue('low', '2026-07-31'),
    ];
    const sorted = [...shuffled].sort(format.byPriority);
    assert.deepStrictEqual(sorted.map((one) => one.priority || 'normal'), ['high', 'high', 'normal', 'normal', 'low', 'low'], 'high above the unlabelled middle, and low below it');
    assert.deepStrictEqual(sorted.map((one) => one.updatedAt), ['2026-07-21', '2026-07-20', '2026-07-29', '2026-07-28', '2026-07-31', '2026-07-30'], 'and the band is broken by the most recently touched');
    assert.ok(format.byPriority(issue('high', '2026-07-01'), issue('low', '2026-07-31')) < 0, 'a stale high still outranks a fresh low');
    assert.strictEqual(format.byPriority(issue(null, ''), issue(null, '')), 0, 'two issues with nothing to sort by tie');
  });

  test('an empty state is an icon above a line, and says which nothing it is', () => {
    const state = format.empty('nothing here');
    assert.ok(state.includes('fa-regular fa-folder-open'), 'the neutral default icon');
    assert.ok(state.includes('aria-hidden="true"'), 'which is decorative - the line carries the meaning');
    assert.ok(state.includes('>nothing here<'), 'and the line itself');
    assert.ok(state.includes('text-body-secondary'), 'drawn in the theme’s quiet ink, never as an alarm');
    const chosen = format.empty('no live sessions', 'fa-regular fa-moon');
    assert.ok(chosen.includes('fa-regular fa-moon') && !chosen.includes('fa-folder-open'), 'the caller’s icon replaces the default');
    assert.ok(!format.empty('<script>x</script>', '"><img src=x>').includes('<script>'), 'a hostile message is escaped');
    assert.ok(!format.empty('nothing', '"><img src=x>').includes('<img'), 'and so is an icon name');
  });

  test('a refused move is said by a screen reader, and a feed that did not answer is not', () => {
    assert.ok(format.refusal('it is not specced yet').includes('role="alert"'), 'the refusal is said when it appears');
    assert.ok(!format.problem('the board did not answer').includes('role='), 'a page that repaints would say the feed\'s box each time');
  });

  test('that icon is centred by a rule of its own, over the line it sits above (#142)', () => {
    // `text-center` centres inline content, and `d-block` (a Bootstrap
    // `!important` utility) beats the framework's `i[data-omega-fa] { display:
    // inline-flex }`, leaving a block box hugging the left edge.
    assert.ok(format.empty('nothing here').includes('class="omega-tower-empty '), 'the helper carries the hook the sheet centres from');
  });

  test('a model id falls in its family whatever it is decorated with', () => {
    assert.strictEqual(format.modelKey('claude-opus-5'), 'opus', 'the plain id');
    assert.strictEqual(format.modelKey('claude-opus-5[1m]'), 'opus', 'a context variant is the same model');
    assert.strictEqual(format.modelKey('claude-opus-4-1-20250805'), 'opus', 'and so is a dated build');
    assert.strictEqual(format.modelKey('claude-3-7-sonnet'), 'sonnet', 'the family is not always last in the id');
    assert.strictEqual(format.modelKey('claude-haiku-4-5'), 'haiku', 'haiku');
    assert.strictEqual(format.modelKey('fable'), 'fable', 'and the top rung');
    assert.strictEqual(format.modelKey('<synthetic>'), 'other', 'a locally generated message belongs to no model');
    assert.strictEqual(format.modelKey(null), 'other', 'and an unknown model still has a slot');
  });

  test('an agent class falls in its own slot, prefixed or not', () => {
    assert.strictEqual(format.classKey('worker'), 'worker', 'the bare name the API sends');
    assert.strictEqual(format.classKey('workkit:verifier'), 'verifier', 'and the namespaced one');
    assert.strictEqual(format.classKey('manager'), 'manager', 'the root tier telemetry counts');
    assert.strictEqual(format.classKey('general-purpose'), 'other', 'a built-in agent is drawn neutral, not as crew');
    assert.strictEqual(format.classKey(''), 'other', 'and so is no class at all');
  });

  test('a badge is a chip in its tone, and its label is text', () => {
    const badge = format.modelBadge('claude-opus-5[1m]');
    assert.ok(badge.includes('omega-chip omega-badge-tone omega-tone-2'), 'the theme chip, in the opus tone');
    assert.ok(badge.includes('claude-opus-5[1m]'), 'labelled with the id itself');
    assert.strictEqual(format.badgeColor('opus'), 'var(--omega-chart-2)', 'and the chart reads the same tone as a token');
    assert.ok(!format.classBadge('<img src=x>').includes('<img'), 'a hostile class name is escaped');
    assert.ok(format.modelBadge(null).includes('model unknown'), 'an unknown model says so rather than drawing empty');
  });

  test('every name the tower draws has a tone, and no vocabulary repeats one', () => {
    const models = ['fable', 'opus', 'sonnet', 'haiku'].map((key) => format.badgeColor(key));
    const classes = ['manager', 'advisor', 'worker', 'verifier', 'scout', 'reviewer'].map((key) => format.badgeColor(key));
    assert.ok(models.every((color) => color.startsWith('var(--omega-chart-')), 'a model is drawn from the ramp');
    assert.ok(classes.every((color) => color.startsWith('var(--omega-chart-')), 'and so is a crew class');
    assert.strictEqual(new Set(models).size, models.length, 'two models never share a tone');
    assert.strictEqual(new Set(classes).size, classes.length, 'and neither do two classes');
    // Ten names over a six-slot ramp: a name with no tone is drawn in the muted
    // ink `.omega-badge-tone` falls back to, never in another name's colour.
    assert.strictEqual(format.badgeColor('other'), 'var(--omega-ink-muted)', 'and everything else is neutral');
    assert.ok(!format.classBadge('general-purpose').includes('omega-tone-'), 'which is no tone class at all');
    // Ten names over six slots forces sharing, so the table pins who shares: a
    // class chip and the model chip beside it on a real crew card never match
    // (pairings per hooks/manager/resources/ladder.json; a reviewer inherits the
    // session's model, so it pairs with fable and opus both).
    const pairings = [
      ['manager', 'fable'], ['advisor', 'fable'], ['scout', 'sonnet'],
      ['worker', 'opus'], ['verifier', 'opus'], ['reviewer', 'opus'], ['reviewer', 'fable'],
    ];
    for (const [cls, model] of pairings) {
      assert.notStrictEqual(format.badgeColor(cls), format.badgeColor(model), `${cls} and ${model} appear side by side and must differ`);
    }
  });

  test('cap shows the head of a list and counts what it held back', () => {
    const five = [1, 2, 3, 4, 5];
    assert.strictEqual(format.cap(five).shown.length, 5, 'exactly five fits');
    assert.strictEqual(format.cap(five).hidden, 0, 'with nothing behind it');
    assert.strictEqual(format.cap([...five, 6, 7]).shown.length, 5, 'a longer list is cut');
    assert.strictEqual(format.cap([...five, 6, 7]).hidden, 2, 'and says how many are on the other page');
    assert.strictEqual(format.cap([]).hidden, 0, 'an empty list hides nothing');
    assert.strictEqual(format.cap(undefined).shown.length, 0, 'and a list that is not there is empty, not a crash');
    assert.strictEqual(format.cap(five, 2).shown.length, 2, 'the caller can set the limit');
  });

  test('a stat cell is a link only when it is given somewhere to go', () => {
    assert.ok(format.statCell('Open', 3).startsWith('<div'), 'a plain tile is a div');
    const linked = format.statCell('Open', 3, '/board');
    assert.ok(linked.startsWith('<a') && linked.includes('href="/board"'), 'and a linked one is an anchor');
  });

  test('a tile with no reading says a dash and carries why as its tooltip', () => {
    const cell = format.statCell('Live sessions', format.num(null), '/crew', format.LOCAL_ONLY_NOTICE);
    assert.ok(cell.includes('>-</h3>'), 'the value is a dash, never a fabricated 0');
    assert.ok(cell.includes(`title="${format.LOCAL_ONLY_NOTICE}"`), 'and the sentence behind it is one hover away');
    assert.ok(!format.statCell('Open', 3, '/board').includes('title='), 'a tile with a real number needs none');
  });

  test('a tile wears a sub-line only when there is a comparison to draw', () => {
    // The sub-line compares the number with a week ago; a tile with no history
    // behind it keeps its plain shape.
    const cell = format.statCell('Open issues', 12, '/board', undefined, 'down 3 from last week');
    assert.ok(cell.includes('>down 3 from last week</p>'), 'the comparison is drawn as its own line');
    assert.ok(cell.indexOf('</h3>') < cell.indexOf('down 3'), 'under the number, not beside the label');
    assert.ok(!format.statCell('Open issues', 12, '/board').includes('<p'), 'and a tile with nothing to compare carries no line');
    assert.ok(format.statCell('Open', 1, '', undefined, '<img src=x>').includes('&lt;img'), 'a sub-line is escaped like every other value');
  });
});
