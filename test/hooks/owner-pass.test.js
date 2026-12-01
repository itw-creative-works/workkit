// Tests for hooks/mods/owner-pass.js: passText(pass, held, said), the text a session's pass file takes after an owner
// prompt, `said` being what wordsIn read in it, a pass's text its lines joined by a newline; and the ship pass's
// reader and edits, grantFor, spend, endShip and openShip. The prompt step: test/mods/user-prompt-submit.test.ts.

const { describe, test, expect } = require('../lib/harness');
const { mods, said } = require('../lib/mods-inputs');

const text = (...lines) => lines.join('\n');
const after = (pass, held, what) => mods('owner-pass').passText(pass, held, what);

describe('owner-pass: passText', () => {
  test('case 11: the findings pass: a line for each filing ordered, the held text again when nothing is said, \'\' after a no', () => {
    expect(after('findings', null, said({ file: 1 })), 'one filing over no file').toBe('file');
    expect(after('findings', null, said({ file: 2 })), 'two filings over no file').toBe(text('file', 'file'));
    expect(after('findings', 'file', said()), 'nothing said over file').toBe('file');
    expect(after('findings', null, said()), 'nothing said over no file').toBe('');
    expect(after('findings', text('file', 'file'), said({}, ['file'])), 'a no to file').toBe('');
  });

  test('case 12: the ship pass with nothing held: a line for each commit or push ordered, ship once at most, \'\' when nothing is said or only reminder words are counted', () => {
    const table = [
      [said({ commit: 1 }), 'commit'],
      [said({ commit: 1, push: 1 }), text('commit', 'push')],
      [said({ ship: 1 }), 'ship'],
      [said({ ship: 3 }), 'ship'],
      [said({ commit: 2 }), text('commit', 'commit')],
      [said(), ''],
      [said({ pass: 2, compact: 1, issue: 1 }), ''],
    ];
    for (const [what, wanted] of table) expect(after('ship', null, what), `${JSON.stringify(what)} over no file`).toBe(wanted);
  });

  test('case 13: the ship pass holding ship and shipped /a: a no to its words drops every line, a no to a reminder word none, a ship order drops the shipped one, another order adds its line', () => {
    const held = text('ship', 'shipped /a');
    const table = [
      [said(), held],
      [said({ ship: 1 }), 'ship'],
      [said({ commit: 1 }), text('ship', 'shipped /a', 'commit')],
      [said({}, ['commit']), ''],
      [said({ commit: 1 }, ['ship']), 'commit'],
      [said({}, ['compact', 'issue']), held],
    ];
    for (const [what, wanted] of table) expect(after('ship', held, what), `${JSON.stringify(what)} over ${JSON.stringify(held)}`).toBe(wanted);
  });
});

describe('owner-pass: the ship pass\'s grant', () => {
  const grant = (held, kind, root) => mods('owner-pass').grantFor(held, kind, root);

  test('case 34: grantFor gives ship where ship covers the repo, else the call\'s own word where it is held, else null', () => {
    const table = [
      ['ship', 'commit', '/a', 'ship'],
      ['ship', 'push', '/a', 'ship'],
      [text('ship', 'shipped /a'), 'commit', '/a', null],
      [text('ship', 'shipped /a'), 'push', '/a', null],
      [text('ship', 'shipped /a'), 'commit', '/b', 'ship'],
      [text('ship', 'shipped /a'), 'push', '/b', 'ship'],
      ['commit', 'commit', '/a', 'commit'],
      ['commit', 'push', '/a', null],
      [text('ship', 'commit'), 'commit', '/a', 'ship'],
    ];
    for (const [held, kind, root, wanted] of table) {
      expect(grant(held, kind, root), `a ${kind} at ${root} over ${JSON.stringify(held)}`).toBe(wanted);
    }
  });

  test('case 35: spend drops one line of the word; endShip adds shipped <root> once, and only under ship; openShip adds ship and drops that root\'s shipped line', () => {
    const op = mods('owner-pass');
    expect(op.spend(text('commit', 'push'), 'commit'), 'commit spent from commit and push').toBe('push');
    expect(op.spend(text('commit', 'commit'), 'commit'), 'one commit spent from two').toBe('commit');
    expect(op.endShip('ship', '/a'), 'the ship at /a ended').toBe(text('ship', 'shipped /a'));
    expect(op.endShip(op.endShip('ship', '/a'), '/a'), 'ended twice at /a').toBe(text('ship', 'shipped /a'));
    expect(op.endShip('commit', '/a'), 'no ship held: unchanged').toBe('commit');
    expect(op.openShip(text('ship', 'shipped /a'), '/a'), 'opened again at /a').toBe('ship');
    expect(op.openShip('', '/a'), 'opened over an empty pass').toBe('ship');
  });
});
