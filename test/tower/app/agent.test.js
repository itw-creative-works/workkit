//
// Tests for the tower dashboard's agent.js and clock.js: the activity indicator.
// The shared prologue (the lib loader, the DOM double, the fixtures) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, drawnIndicator, NOW } = require('./helpers');

describe('tower/app: agent - the activity indicator', () => {
  let format, agent, secondHand, modal;
  before(async () => { ({ format, agent, secondHand, modal } = await loadLibs()); });

  test('an agent that is moving is working, one that just stopped is idle, and a quiet one is gone', () => {
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 5000 }, NOW), 'working', 'running and fresh');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - 2000 }, NOW), 'idle', 'stopped, but only just');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 10 * 60000 }, NOW), 'none', 'a session quiet ten minutes shows nothing, whatever the API still calls it');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - 10 * 60000 }, NOW), 'none', 'and neither does one that finished ten minutes ago');
  });

  test('the gray band is reachable - the state word alone can never decide it', () => {
    // Gating gray on `state !== 'working'` makes it unreachable: the API drops
    // that word only after its own 45-minute window, long after the indicator is
    // gone. Freshness decides the motion; the word is only necessary for it.
    assert.strictEqual(agent.WORKING_MS, 20000, 'two poll cycles of the live feeds');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 30000 }, NOW), 'idle', 'still called working by the API, but quiet half a minute - gray');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 20000 }, NOW), 'working', 'exactly two cycles still spins');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 20001 }, NOW), 'idle', 'a millisecond past it does not');
    assert.strictEqual(agent.activityPhase({ state: 'stale', lastActivity: NOW - 3000 }, NOW), 'idle', 'a lapsed assertion over a fresh transcript is gray, not gone');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - 10000 }, NOW), 'idle', 'and a subagent that just finished stays on screen, still');
  });

  test('the cutoff is a minute, and the boundary belongs to the indicator', () => {
    assert.strictEqual(agent.ACTIVITY_WINDOW_MS, 60000, 'one minute');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - 60000 }, NOW), 'idle', 'exactly a minute is still gray-but-live');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - 60001 }, NOW), 'quiet', 'a millisecond past it is muted, not gone');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 61000 }, NOW), 'quiet', 'the word working does not exempt anything from it');
  });

  test('a briefly quiet agent stays on the page for five minutes, muted (#99)', () => {
    // A ninety-second pause between turns must not empty the Crew page while
    // agents are running: muted and still is the honest middle.
    assert.strictEqual(agent.QUIET_WINDOW_MS, 5 * 60000, 'five minutes before it leaves');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 5000 }, NOW), 'working', 'inside the working window it still spins');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 60000 }, NOW), 'idle', 'at the minute it is gray and still on the clock');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW - 60001 }, NOW), 'quiet', 'a millisecond past the minute it goes muted');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - 3 * 60000 }, NOW), 'quiet', 'three minutes in it is still there');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - 5 * 60000 }, NOW), 'quiet', 'exactly five minutes is the last second it is drawn');
    assert.strictEqual(agent.activityPhase({ state: 'done', lastActivity: NOW - (5 * 60000 + 1) }, NOW), 'none', 'and a millisecond past THAT it is gone');
  });

  test('the muted band is a class the page already ships, on the card and on the row', () => {
    assert.strictEqual(agent.mutedClass('working'), '', 'a working agent is not muted');
    assert.strictEqual(agent.mutedClass('idle'), '', 'nor one that only just stopped');
    assert.strictEqual(agent.mutedClass('quiet'), agent.MUTED_CLASS, 'a quiet one wears the muted class');
    assert.strictEqual(agent.mutedClass('none'), agent.MUTED_CLASS, 'and so does one whose indicator has gone entirely');
    assert.strictEqual(agent.MUTED_CLASS, 'text-body-secondary', 'the framework\'s own muted text class - no new colour pairing');
    assert.strictEqual(agent.cardMuted({ state: 'working', lastActivity: NOW - 5000 }, NOW), '', 'a card draws it from the node it already has');
    assert.strictEqual(agent.cardMuted({ state: 'working', lastActivity: NOW - 90000 }, NOW), agent.MUTED_CLASS, 'through the one arithmetic, never a second threshold');
  });

  test('the Board draws the glyph only for work an agent actually holds', () => {
    // The claim is the agent:claimed label; an assignee is a person, never a claim.
    const claimed = agent.claimGlyph({ status: 'specced', agentClaimed: true, assignees: [] });
    assert.ok(claimed.includes('omega-tower-activity--idle'), 'a specced issue carrying agent:claimed wears the still glyph');
    assert.strictEqual(agent.claimGlyph({ status: 'specced', agentClaimed: false, assignees: ['alice'] }), '', 'an assignee alone draws nothing');
    assert.strictEqual(agent.claimGlyph({ status: 'specced', assignees: ['alice'] }), '', 'nor one with no agentClaimed field at all');
    assert.strictEqual(agent.claimGlyph({ status: 'specced', agentClaimed: false, assignees: [] }), '', 'specced but unclaimed is not work in flight');
    assert.strictEqual(agent.claimGlyph({ status: 'inbox', agentClaimed: true }), '', 'a claim before the spec is written is not either');
    assert.strictEqual(agent.claimGlyph({ status: 'blocked', agentClaimed: true }), '', 'nor a claim on something blocked');
    assert.strictEqual(agent.claimGlyph({}), '', 'and an issue with nothing on it draws nothing');
  });

  test('a building card spins the gear - the status says the work is in motion (#141)', () => {
    const building = agent.claimGlyph({ status: 'building', agentClaimed: true, assignees: ['alice'] });
    assert.ok(building.includes('omega-tower-activity--working'), 'a building issue wears the working glyph');
    assert.ok(building.includes('fa-spin'), 'and the gear turns');
    assert.ok(building.includes('title="held by workkit-agent[bot]"'), 'saying the agent has it, the label being the claim');
    assert.ok(!building.includes('@alice'), 'and never naming the assignee, who is a person, not the holder');
    assert.ok(building.includes('<span class="visually-hidden">building</span>'), 'a screen reader hears the honest word');
    const assigned = agent.claimGlyph({ status: 'building', agentClaimed: false, assignees: ['alice'] });
    assert.ok(assigned.includes('fa-spin'), 'building without the claim label is still work in flight, so it spins too');
    assert.ok(assigned.includes('title="building"'), 'with the status as its hover text: an assignee is not a holder');
    const unheld = agent.claimGlyph({ status: 'building', assignees: [] });
    assert.ok(unheld.includes('fa-spin'), 'and so does one with nothing on it but the status');
    assert.ok(unheld.includes('title="building"'), 'with the same hover text');
  });

  test('a claim announces itself as a claim, not as an idle agent', () => {
    assert.ok(agent.claimGlyph({ status: 'specced', agentClaimed: true }).includes('<span class="visually-hidden">claimed</span>'), 'the word a screen reader hears is the caller\'s');
    assert.ok(agent.activityIcon('idle').includes('<span class="visually-hidden">idle</span>'), 'and the phase name is still the default');
    for (const status of ['specced', 'building']) {
      assert.ok(!agent.claimGlyph({ status, agentClaimed: true, assignees: ['<img src=x>'] }).includes('<img'), `a hostile handle never reaches a ${status} glyph: the glyph reads no assignee`);
    }
  });

  test('a roster with no timestamps falls back to the word it does carry', () => {
    assert.strictEqual(agent.activityPhase({ state: 'working' }, NOW), 'working', 'the fallback roster still says who is running');
    assert.strictEqual(agent.activityPhase({ state: 'idle' }, NOW), 'none', 'and anything else draws nothing rather than a guess');
    assert.strictEqual(agent.activityPhase({}, NOW), 'none', 'an empty node is nothing at all');
    assert.strictEqual(agent.activityPhase({ state: 'working', lastActivity: NOW + 5000 }, NOW), 'working', 'a clock ahead of ours is this instant, not the future');
  });

  test('a span is named in the largest unit that is still true', () => {
    assert.strictEqual(agent.sinceLabel(0), '0s', 'this instant');
    assert.strictEqual(agent.sinceLabel(12000), '12s', 'seconds');
    assert.strictEqual(agent.sinceLabel(59999), '59s', 'up to the minute');
    assert.strictEqual(agent.sinceLabel(60000), '1m', 'and over it');
    assert.strictEqual(agent.sinceLabel(3 * 60000), '3m', 'minutes');
    assert.strictEqual(agent.sinceLabel(2 * 3600000), '2h', 'hours');
    assert.strictEqual(agent.sinceLabel(50 * 3600000), '2d', 'days');
    assert.strictEqual(agent.sinceLabel(-5000), '0s', 'a negative span is now, never a minus sign on the card');
    assert.strictEqual(agent.sinceLabel('nope'), '', 'and a non-number says nothing at all');
  });

  test('the indicator is one wordless glyph, animated only while the agent is', () => {
    const working = agent.activityIcon('working', 'running for 3m');
    assert.ok(working.includes('fa-gear') && working.includes('fa-spin'), 'the working glyph spins');
    assert.ok(working.includes('omega-tower-activity--working'), 'and carries the class its colour is on');
    assert.ok(working.includes('title="running for 3m"'), 'the hover text is how long it has been up');
    const idle = agent.activityIcon('idle');
    assert.ok(idle.includes('fa-gear') && !idle.includes('fa-spin'), 'the same glyph, still');
    assert.ok(!idle.includes('title='), 'with no hover text when none was given');
    const quiet = agent.activityIcon('quiet');
    assert.ok(quiet.includes('omega-tower-activity--quiet') && !quiet.includes('fa-spin'), 'the muted band is the same glyph, still');
    assert.strictEqual(agent.activityIcon('none'), '', 'and an agent past the five minutes draws nothing at all');
    assert.ok(agent.activityIcon('working').includes('visually-hidden'), 'the word survives for a screen reader, which has no colour to read');
  });

  test('a hostile hover text reaches the indicator as text', () => {
    assert.ok(!agent.activityIcon('idle', '"><script>alert(1)</script>').includes('<script>'), 'escaped like every other interpolated field');
  });

  test('a crew card says the freshness beside the glyph and the uptime on it', () => {
    const markup = agent.crewActivity({ state: 'working', lastActivity: NOW - 12000, aliveSince: NOW - 3 * 60000 }, NOW);
    assert.ok(markup.includes('fa-spin'), 'the working glyph');
    assert.ok(markup.includes('>12s<'), 'twelve seconds since it last moved');
    assert.ok(markup.includes('title="running for 3m"'), 'and three minutes since it started');
    assert.strictEqual(agent.crewActivity({ state: 'done', lastActivity: NOW - 10 * 60000 }, NOW), '', 'a card whose agent went quiet loses the indicator entirely');
    const muted = agent.crewActivity({ state: 'working', lastActivity: NOW - 90000, aliveSince: NOW - 3 * 60000 }, NOW);
    assert.ok(muted.includes('omega-tower-activity--quiet'), 'ninety seconds in, the glyph is still drawn - muted');
    assert.ok(!muted.includes('fa-spin'), 'and it has stopped turning');
    assert.ok(muted.includes('>1m<'), 'with the same age beside it as ever');
    assert.ok(agent.crewActivity({ state: 'working' }, NOW).includes('up for an unknown span'), 'a node with no times still says the honest thing');
  });

  test('a drawn indicator carries the stamps the clock reads back off it', () => {
    // The element holds the raw epochs: feeds land every ten seconds, and the
    // second hand re-decides the phase and the age in between from them alone.
    const markup = agent.crewActivity({ state: 'working', lastActivity: NOW - 12000, aliveSince: NOW - 3 * 60000 }, NOW);
    assert.ok(markup.includes(`data-live-ts="${NOW - 12000}"`), 'the epoch it last moved, raw');
    assert.ok(markup.includes(`data-live-alive="${NOW - 3 * 60000}"`), 'and the one it started at');
    assert.ok(markup.includes('data-live-state="working"'), 'plus the state word, which the phase needs and no arithmetic can recover');
    assert.ok(markup.includes('data-live-age'), 'the age label is findable - it is the one text the tick rewrites');
    const timeless = agent.crewActivity({ state: 'working' }, NOW);
    assert.ok(!timeless.includes('data-live-ts'), 'a node with no timestamp carries no stamp - an absent one must not become the epoch');
  });

  test('the second hand decides exactly what the paint decided', () => {
    // Same thresholds, one home: the tick reads the dataset the markup above
    // wrote, and any drift between the two is a card whose colour and whose
    // label disagree for up to ten seconds.
    const stamps = (last, state = 'working') => ({ liveState: state, liveTs: String(NOW - last), liveAlive: String(NOW - 3 * 60000) });
    assert.strictEqual(agent.activityTick(stamps(5000), NOW).phase, 'working', 'running and fresh');
    assert.strictEqual(agent.activityTick(stamps(20000), NOW).phase, 'working', 'exactly two poll cycles still spins');
    assert.strictEqual(agent.activityTick(stamps(20001), NOW).phase, 'idle', 'a millisecond past it goes gray');
    assert.strictEqual(agent.activityTick(stamps(60000), NOW).phase, 'idle', 'exactly a minute is still on the clock');
    assert.strictEqual(agent.activityTick(stamps(60001), NOW).phase, 'quiet', 'and a millisecond past THAT is muted');
    assert.strictEqual(agent.activityTick(stamps(5 * 60000), NOW).phase, 'quiet', 'five minutes is the last second it is drawn');
    assert.strictEqual(agent.activityTick(stamps(5 * 60000 + 1), NOW).phase, 'none', 'past five minutes it is gone');
    assert.strictEqual(agent.activityTick(stamps(2000, 'done'), NOW).phase, 'idle', 'the state word still decides the motion');
    assert.strictEqual(agent.activityTick({ liveState: 'working' }, NOW).phase, 'working', 'a stampless element falls back to the word, as the paint does');
    assert.strictEqual(agent.activityTick({}, NOW).phase, 'none', 'and an element carrying nothing draws nothing');
  });

  test('a tick a second later moves the number, and one in the same second moves nothing', () => {
    const stamps = { liveState: 'working', liveTs: String(NOW - 12000), liveAlive: String(NOW - 3 * 60000) };
    const first = agent.activityTick(stamps, NOW);
    assert.strictEqual(first.age, '12s', 'the seconds since it last moved');
    assert.strictEqual(first.title, 'running for 3m', 'and how long it has been up, for the hover');
    assert.strictEqual(agent.activityTick(stamps, NOW + 1000).age, '13s', 'a second later the label has moved');
    // Idempotence is what makes a 1s timer cheap: the same second in gives the
    // same answer out, so the DOM comparison behind every write finds nothing
    // to do rather than recalculating a style sixty times a minute.
    const again = agent.activityTick(stamps, NOW);
    assert.strictEqual(again.age, first.age, 'the same second in, the same label out');
    assert.strictEqual(again.phase, first.phase, 'and the same phase');
    assert.strictEqual(again.title, first.title, 'and the same hover text');
  });

  test('a tick a second later moves the label and touches nothing else', () => {
    const drawn = drawnIndicator({
      phase: 'working', age: '12s', title: 'running for 3m',
      stamps: { liveState: 'working', liveTs: String(NOW - 12000), liveAlive: String(NOW - 3 * 60000) },
    });
    secondHand.applyLive(drawn.host, NOW + 1000);
    assert.strictEqual(drawn.label.textContent, '13s', 'the number moved');
    assert.strictEqual(drawn.label.writes, 1, 'in one write');
    assert.strictEqual(drawn.icon.writes, 0, 'the icon was left alone - same phase, same hover text');
    assert.strictEqual(drawn.glyph.writes, 0, 'and the glyph never stopped turning');
    assert.strictEqual(drawn.wrapper.wipes, 0, 'nothing was replaced');
    assert.strictEqual(drawn.host.querySelector('[data-live-ts]'), drawn.wrapper, 'the element the walk finds is the same object it found before');
    assert.strictEqual(drawn.icon.querySelector('i'), drawn.glyph, 'and so is the glyph under it - a replaced node is a restarted animation');
  });

  test('a tick in the same second writes nothing at all', () => {
    const drawn = drawnIndicator({
      phase: 'working', age: '12s', title: 'running for 3m',
      stamps: { liveState: 'working', liveTs: String(NOW - 12000), liveAlive: String(NOW - 3 * 60000) },
    });
    secondHand.applyLive(drawn.host, NOW);
    secondHand.applyLive(drawn.host, NOW);
    const writes = [drawn.wrapper, drawn.icon, drawn.glyph, drawn.spoken, drawn.label].map((part) => part.writes);
    assert.deepStrictEqual(writes, [0, 0, 0, 0, 0], 'every mutation is behind a comparison, so a second that says the same thing costs nothing');
  });

  test('the idle crossing flips the classes on the element that is already there', () => {
    const drawn = drawnIndicator({
      phase: 'working', age: '20s', title: 'running for 3m',
      stamps: { liveState: 'working', liveTs: String(NOW - 20000), liveAlive: String(NOW - 3 * 60000) },
    });
    secondHand.applyLive(drawn.host, NOW + 1);
    assert.strictEqual(drawn.icon.className, 'omega-tower-activity omega-tower-activity--idle', 'the colour went gray');
    assert.strictEqual(drawn.glyph.className, 'fa-solid fa-gear', 'the motion stopped');
    assert.strictEqual(drawn.spoken.textContent, 'idle', 'and what a screen reader hears went with it');
    assert.strictEqual(drawn.wrapper.wipes, 0, 'in place - the crossing replaced no node');
    assert.strictEqual(drawn.icon.querySelector('i'), drawn.glyph, 'it is the same glyph, restyled');
  });

  test('the sixtieth second mutes the card instead of taking it off the page (#99)', () => {
    const drawn = drawnIndicator({
      phase: 'idle', age: '60s', title: 'running for 3m',
      stamps: { liveState: 'done', liveTs: String(NOW - 60000), liveAlive: String(NOW - 3 * 60000) },
    });
    secondHand.applyLive(drawn.host, NOW + 1);
    assert.strictEqual(drawn.wrapper.wipes, 0, 'the indicator is still there');
    assert.strictEqual(drawn.icon.className, 'omega-tower-activity omega-tower-activity--quiet', 'wearing the muted band');
    assert.strictEqual(drawn.spoken.textContent, 'quiet', 'and saying so to a screen reader');
    assert.ok(drawn.card.className.split(' ').includes('text-body-secondary'), 'the card it sits on is muted with it, live - not at the next poll');
    assert.strictEqual(drawn.host.querySelectorAll('[data-live-ts]').length, 1, 'and it stays in the walk, so it can come back');
    // Coming back is a fresher stamp, which a feed brings; the mute comes off
    // the same second the phase does.
    drawn.wrapper.dataset.liveTs = String(NOW - 1000);
    secondHand.applyLive(drawn.host, NOW + 2);
    assert.ok(!drawn.card.className.split(' ').includes('text-body-secondary'), 'an agent that moves again is not muted a second longer');
  });

  test('the five-minute mark empties the wrapper and takes it out of the walk', () => {
    const drawn = drawnIndicator({
      phase: 'quiet', age: '5m', title: 'running for 3m',
      stamps: { liveState: 'done', liveTs: String(NOW - 5 * 60000), liveAlive: String(NOW - 3 * 60000) },
    });
    secondHand.applyLive(drawn.host, NOW + 1);
    assert.ok(drawn.card.className.split(' ').includes('text-body-secondary'), 'the card is muted on its way out');
    assert.strictEqual(drawn.wrapper.wipes, 1, 'past the cutoff the indicator is not gray, it is gone');
    assert.strictEqual(drawn.wrapper.children.length, 0, 'the glyph and its label with it');
    assert.strictEqual(drawn.wrapper.dataset.liveTs, undefined, 'and the stamp is gone too');
    assert.strictEqual(drawn.host.querySelectorAll('[data-live-ts]').length, 0, 'so the walk no longer finds it - only a paint can bring it back');
    secondHand.applyLive(drawn.host, NOW + 120000);
    assert.strictEqual(drawn.wrapper.wipes, 1, 'and every later tick passes it by');
  });

  test('the agent dialog carries the stamps too, so an open one ages like the card behind it', () => {
    const body = modal.agentDialog({
      id: 'a1', role: 'worker', state: 'working', lastActivity: NOW - 6000, aliveSince: NOW - 4 * 60000,
    }, NOW).body;
    assert.ok(body.includes(`data-live-ts="${NOW - 6000}"`), 'the stamp the tick reads back');
    assert.ok(body.includes('data-live-state="working"'), 'and the state word it decides the motion from');
    assert.ok(body.includes('data-live-age'), 'plus the label the tick rewrites');
  });

  test('the Overview draws its state cell with the one shared builder, stamps and all', () => {
    // What that builder hands it, for a session in the shape /api/crew
    // sends one - the stamps are the whole point of the delegation.
    const cell = agent.crewActivity({ state: 'working', lastActivity: NOW - 4000, aliveSince: NOW - 90000 }, NOW);
    assert.ok(cell.includes(`data-live-ts="${NOW - 4000}"`), 'so the Overview markup carries the stamp the tick reads back');
    assert.ok(cell.includes('data-live-age'), 'and the label the tick rewrites');
  });

  test('the indicator is a gear, so a still one does not read as a broken spinner (#137)', () => {
    // A specced claim is still on purpose (work at rest), so its glyph has to
    // read at rest rather than as a stalled loading ring.
    const held = agent.claimGlyph({ status: 'specced', agentClaimed: true });
    assert.ok(held.includes('fa-gear'), 'the Board says a claim with a gear at rest');
    assert.ok(!held.includes('fa-spin'), 'still - a specced claim is held, not running');
    assert.ok(agent.activityIcon('working').includes('fa-gear'), 'and the Crew turns the same one');
    for (const markup of [held, agent.activityIcon('working'), agent.activityIcon('quiet')]) {
      assert.ok(!markup.includes('circle-notch'), 'the loader\'s ring is gone from every phase - one glyph, one story');
    }
  });

  test('every role has its own glyph, in the colour that class is drawn in everywhere else', () => {
    const roles = ['manager', 'worker', 'scout', 'verifier', 'advisor', 'reviewer'];
    const glyphs = roles.map((name) => agent.roleGlyph(name));
    assert.strictEqual(new Set(glyphs).size, roles.length, 'no two roles share a glyph');
    assert.strictEqual(agent.roleGlyph('workkit:worker'), agent.roleGlyph('worker'), 'a prefixed class is the same role');
    assert.strictEqual(agent.roleGlyph('general-purpose'), agent.roleGlyph('nobody'), 'and everything the crew does not name is the one neutral glyph');
    const icon = agent.roleIcon('workkit:scout');
    assert.ok(icon.includes(agent.roleGlyph('scout')), 'the glyph');
    assert.ok(icon.includes(format.badgeColor('scout')), 'in the same colour as the chip under it');
    assert.ok(icon.includes('title="workkit:scout"'), 'named on hover');
    assert.ok(!agent.roleIcon('<img src=x>').includes('<img'), 'and a hostile class name is text');
  });
});
