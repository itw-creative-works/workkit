//
// Tests for tower/api/lib/board.js: the label vocabulary, read from the real
// workflow/labels.json. Prologue: ./helpers.js.
//

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const {
  REPO, fetchBoard, labelGroups, LABELS_FILE, cleanup, labels, assignees, issue, fakeGh, ROSTER,
} = require('./helpers');

describe('tower/board: the label vocabulary', () => {
  test('the group names come from the real workflow/labels.json', () => {
    const groups = labelGroups();
    assert.strictEqual(LABELS_FILE, path.join(REPO, 'workflow', 'labels.json'), 'points at the SSOT');
    for (const g of ['status', 'type', 'priority', 'agent']) {
      assert.ok(groups.has(g), `${g} is a known group`);
    }
  });

  test('status, type, priority and the agent flags parse; unknown groups are ignored', () => {
    const res = fetchBoard([ROSTER[0]], {
      exec: fakeGh({
        data: {
          r0: {
            issues: {
              totalCount: 2,
              nodes: [
                issue(17, {
                  labels: labels('status:specced', 'type:enhancement', 'priority:high', 'agent:ok', 'agent:claimed', 'area:tower'),
                  assignees: assignees('alice'),
                }),
                issue(18, { labels: labels('bug', 'wontfix') }),
              ],
            },
          },
        },
      }),
    });
    const [a, b] = res.issues;
    assert.strictEqual(a.status, 'specced', 'status');
    assert.strictEqual(a.type, 'enhancement', 'type');
    assert.strictEqual(a.priority, 'high', 'priority');
    assert.strictEqual(a.agentOk, true, 'agent:ok');
    assert.strictEqual(a.agentClaimed, true, 'agent:claimed');
    assert.deepStrictEqual(a.assignees, ['alice'], 'assignees are logins');
    assert.strictEqual(b.status, null, 'a bare label is not a group');
    assert.strictEqual(b.type, null, 'no type');
    assert.strictEqual(b.priority, null, 'absence of priority means normal');
    assert.strictEqual(b.agentOk, false, 'humans only');
  });

  // The claim is the agent:claimed label and an assignee is a person, so the
  // projection's agentClaimed reads the label and nothing else.
  test('agentClaimed is the agent:claimed label, never the assignee', () => {
    const res = fetchBoard([ROSTER[0]], {
      exec: fakeGh({
        data: {
          r0: {
            issues: {
              totalCount: 3,
              nodes: [
                issue(17, { labels: labels('status:specced', 'agent:claimed'), assignees: assignees() }),
                issue(18, { labels: labels('status:specced'), assignees: assignees('alice') }),
                issue(19, { labels: labels('status:building', 'agent:claimed'), assignees: assignees('alice') }),
              ],
            },
          },
        },
      }),
    });
    const by = Object.fromEntries(res.issues.map((i) => [i.number, i]));
    assert.strictEqual(by[17].agentClaimed, true, 'the label with nobody assigned is a claim');
    assert.strictEqual(by[18].agentClaimed, false, 'an assignee without the label is not');
    assert.strictEqual(by[19].agentClaimed, true, 'and the label beside an assignee is still the claim');
    assert.deepStrictEqual(by[19].assignees, ['alice'], 'while the assignee is carried as the person it is');
  });

  // Documentation, not a vocabulary proof: parseLabels matches on the group
  // name and passes any status value through, so this case also passes without
  // the fifth label. The vocabulary itself is proven by the server and app
  // suites (MOVE_STATUSES, STATUSES).
  test('status:building parses like any other status - in-flight work reaches the board', () => {
    const res = fetchBoard([ROSTER[0]], {
      exec: fakeGh({
        data: {
          r0: {
            issues: {
              totalCount: 1,
              nodes: [issue(17, { labels: labels('status:building', 'type:bug'), assignees: assignees('alice') })],
            },
          },
        },
      }),
    });
    assert.strictEqual(res.issues[0].status, 'building', 'the status group passes the value through');
    assert.deepStrictEqual(res.issues[0].assignees, ['alice'], 'and the assignee still says who holds it');
  });

  test('an unparseable vocabulary file leaves every group unparsed rather than crashing', () => {
    const tmp = mkTmp('tower-board-');
    const file = path.join(tmp, 'labels.json');
    fs.writeFileSync(file, '{ not json');
    const res = fetchBoard([ROSTER[0]], {
      labelsFile: file,
      exec: fakeGh({ data: { r0: { issues: { totalCount: 1, nodes: [issue(17, { labels: labels('status:specced') })] } } } }),
    });
    assert.strictEqual(res.ok, true, 'still renders');
    assert.strictEqual(res.issues[0].status, null, 'no vocabulary, no groups');
    cleanup(tmp);
  });
});
