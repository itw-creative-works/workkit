// Tests for the one pipeline every writer of the batch plan runs through, judged on the file on disk: a plan file
// with every fault at once (out of order, a missing, repeated or absent id, no name, a status no batch has, a field
// the plan does not define, an issue listed twice, an empty batch) is healed by each writer alone and left as it was
// by a refused call; a file that is no plan, or cannot be read, is said, left as it was, and leaves no lock behind. Each case runs the
// verb, or the hook's program, whole against the fake GitHub in ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, WORKKIT_DIR: W } = require('../../lib/harness');
const { skipWithoutModes } = require('../../lib/platform');
const {
  mkBatchWorld, shownWorld, ghIssue, issue, batchOf, event, eventsOf, naming, said, outLines, UUID_V4, APP, SESSION,
} = require('./helpers');

const FIRST_ID = '00000000-0000-4000-8000-00000000000a';
const THIRD_ID = '00000000-0000-4000-8000-00000000000c';

// Six batches: 1 waiting ahead of a complete and a building one, 2 with no id, 3 with no name, 4 under batch 1's id,
// an unknown status, a stray field, app#2 again and app#4, at status:building, again (which must not start it),
// 5 with no issue, 6 holding app#1 again and nothing else.
const BROKEN = {
  batches: [
    { id: FIRST_ID, ...batchOf('the first batch', 'waiting', issue(1), issue(2)) },
    batchOf('the second batch', 'complete', issue(3)),
    { id: THIRD_ID, status: 'building', issues: [issue(4)] },
    { id: FIRST_ID, ...batchOf('the fourth batch', 'done', issue(5), issue(2), issue(4)), parked: true },
    { id: '00000000-0000-4000-8000-00000000000e', ...batchOf('the empty batch', 'waiting') },
    { id: '00000000-0000-4000-8000-00000000000f', ...batchOf('the repeated batch', 'waiting', issue(1)) },
  ],
};

// GitHub agrees with every status, so only the heal changes the plan.
const BOARD = {
  [APP]: [
    ghIssue(1, ['status:specced']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:qa']), ghIssue(4, ['status:building']),
    ghIssue(5, ['status:specced']), ghIssue(20, ['status:building']), ghIssue(30, ['status:qa']),
  ],
};

// The same plan healed, batch by batch.
const FIRST = batchOf('the first batch', 'waiting', issue(1), issue(2));
const SECOND = batchOf('the second batch', 'complete', issue(3));
const THIRD = batchOf('app#4', 'building', issue(4));
const FOURTH = batchOf('the fourth batch', 'waiting', issue(5));

/** The broken plan on disk under a list of its healed rows: there numbers 2 and 3 name the third and the first batch, whose ids the file holds. */
const brokenWorld = () => {
  const world = shownWorld({ issues: BOARD, plans: { app: BROKEN } });
  world.writePlan(BROKEN);
  return world;
};

/** Asserts the file on disk holds `batches`, each with an id of its own, the first and the third batch's as they were. */
const healedTo = (world, batches) => {
  const plan = world.plan();
  assert.deepStrictEqual(plan, { batches }, 'the file on disk');
  const ids = world.ids();
  for (const id of ids) assert.match(id, UUID_V4);
  assert.strictEqual(new Set(ids).size, batches.length, `each id once, got: ${ids}`);
  const idOf = (number) => ids[plan.batches.findIndex((b) => b.issues.some((i) => i.number === number))];
  assert.deepStrictEqual([idOf(1), idOf(4)], [FIRST_ID, THIRD_ID], 'the ids two batches keep');
};

/** The feed run on a claim of an issue no batch lists. */
const feedClaim = (world) => world.feed(eventsOf(world, [event(20, 'claim')]));

/** The feed's catch-up of the app plan. */
const feedStart = (world) => world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });

describe('workkit batch: a plan file with every fault at once', () => {
  test('show: the file on disk is healed, and the rows printed are its batches in its order', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: BROKEN } });
    const res = world.show();
    healedTo(world, [SECOND, THIRD, FIRST, FOURTH]);
    assert.deepStrictEqual(outLines(res), [
      '1 the second batch [complete]: app#3 qa',
      '2 app#4 [building]: app#4 building',
      '3 the first batch [waiting]: app#1 specced, app#2 specced',
      '4 the fourth batch [waiting]: app#5 specced',
      '[Batch 2/4 • app#4 • building]',
    ]);
  });

  // Each writer's call, the plan it leaves, and the one line it prints.
  const writers = [
    ['go 3, the first batch', (w) => w.run(['go', '3']), [SECOND, THIRD, { ...FIRST, status: 'building' }, FOURTH], 'the first batch: building'],
    ['edit 2, the batch with no name', (w) => w.run(['edit', '2', '--name', 'the', 'renamed', 'batch']), [SECOND, { ...THIRD, name: 'the renamed batch' }, FIRST, FOURTH], 'the renamed batch'],
    ['move 3 last, the first batch behind the fourth', (w) => w.run(['move', '3', 'last']), [SECOND, THIRD, FOURTH, FIRST], 'the first batch: app#1, app#2'],
    [
      'add of an issue at status:qa',
      (w) => w.run(['add', '30', ...naming('the parked batch', 'one issue parked outside every batch')]),
      [SECOND, { ...batchOf('the parked batch', 'complete', issue(30)), description: 'one issue parked outside every batch' }, THIRD, FIRST, FOURTH],
      'the parked batch: app#30',
    ],
    ['remove 5', (w) => w.run(['remove', '5']), [SECOND, THIRD, FIRST]],
    ['the feed\'s events, a claim of an unlisted issue', feedClaim, [SECOND, THIRD, batchOf('app#20', 'building', issue(20)), FIRST, FOURTH]],
    ['the feed\'s start', feedStart, [SECOND, THIRD, FIRST, FOURTH]],
  ];
  for (const [what, write, batches, line] of writers) {
    test(`${what}: the file on disk is healed${line ? `, and it prints ${line}` : ''}`, () => {
      const world = brokenWorld();
      const res = write(world);
      assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
      healedTo(world, batches);
      if (line) assert.deepStrictEqual(outLines(res), [line], said(res));
    });
  }

  test('a refused move, the waiting first batch to the building one\'s place: exit 1 naming both, and the file byte for byte as it was', () => {
    const world = brokenWorld();
    const before = world.planText();
    const res = world.run(['move', '3', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(res.err.includes('the first batch is waiting and app#4 is building; a batch moves only among those of its own status'), said(res));
    assert.strictEqual(world.planText(), before);
  });
});

describe('workkit batch: a plan file that is not a plan, or cannot be read', () => {
  const NOT_A_PLAN = '{ "queue": [] }\n';
  const SOUND = { batches: [batchOf('the only batch', 'waiting', issue(1))] };
  const UNREADABLE = 'could not be read or written';
  // The plan shown while it was sound, so each number below names its one batch.
  const CALLS = [
    ['show', (w) => w.run(['show']), 1, UNREADABLE],
    ['go', (w) => w.run(['go', '1']), 1, UNREADABLE],
    ['edit', (w) => w.run(['edit', '1', '--name', 'the', 'renamed', 'batch']), 1, UNREADABLE],
    ['move', (w) => w.run(['move', '1', '1']), 1, UNREADABLE],
    ['add', (w) => w.run(['add', '5', ...naming('the late batch', 'one issue added to no plan')]), 1, UNREADABLE],
    ['remove', (w) => w.run(['remove', '1']), 1, UNREADABLE],
    ['events', feedClaim, 1, UNREADABLE],
    ['start', feedStart, 0, 'could not be brought up to date'],
  ];

  /** Asserts each writer of CALLS says the failure, and leaves no lock folder and the file's text, as `textNow` reads it, as it was. */
  const eachFails = (world, textNow) => {
    const before = textNow();
    for (const [what, write, code, failure] of CALLS) {
      const res = write(world);
      assert.strictEqual(res.code, code, `${what}: exit ${code} (${said(res)})`);
      assert.ok(`${res.out}${res.err}`.includes(failure), `${what} says the failure (${said(res)})`);
      assert.strictEqual(textNow(), before, `${what}: the file as it was`);
      assert.strictEqual(world.lockLeft(), false, `${what}: the lock dropped`);
    }
  };

  test('a plan file nothing may read, show, go, edit, move, add, remove and the feed\'s events and start: each says the failure, leaves the file as it was and no lock folder', { skip: skipWithoutModes('a file with mode 0 still reads') }, () => {
    const world = shownWorld({ issues: BOARD, plans: { app: SOUND } });
    const file = path.join(world.roots.app, W, 'state', 'batch.json');
    // Readable for the look alone, then closed again for the next writer.
    eachFails(world, () => {
      fs.chmodSync(file, 0o600);
      const text = world.planText();
      fs.chmodSync(file, 0o000);
      return text;
    });
  });

  test('show, go, edit, move, add, remove and the feed\'s events and start: each says the failure, leaves the file as it was and no lock folder; once the file is fixed, the next go writes', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: SOUND } });
    const sound = world.planText();
    world.writePlan(NOT_A_PLAN);
    eachFails(world, () => world.planText());
    world.writePlan(sound);
    const res = world.run(['go', '1']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('the only batch', 'building', issue(1))] });
  });
});
