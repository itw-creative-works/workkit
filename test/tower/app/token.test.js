//
// Tests for the tower dashboard's token.js: the card the Settings page owns.
// The shared prologue (the lib loader, the storage stub, the fixtures) is ./helpers.js.
//

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, mkStorage } = require('./helpers');

describe('tower/app: token - the card the Settings page owns', () => {
  let format, scope, api, github, token;
  before(async () => { ({ format, scope, api, github, token } = await loadLibs()); });

  // The nodes `mountTokenCard` reaches for: the form with its field and, where
  // there is a token to forget, the Clear button. `manageForm` stands in for
  // page.js's, whose framework no Node suite loads: it keeps what it is handed,
  // and `send` gives the submit listener the field as typed, as that one does.
  const mkCardHost = (options = {}) => {
    const input = { value: options.value || '' };
    const clear = options.clear === false ? null : {
      listeners: [],
      addEventListener: (type, fn) => clear.listeners.push({ type, fn }),
      fire: () => clear.listeners.forEach((one) => one.fn()),
    };
    const form = {
      querySelector: (sel) => {
        if (sel === '[data-token-input]') return input;
        if (sel === '[data-token-clear]') return clear;
        return null;
      },
    };
    const host = { querySelector: (sel) => (sel === '[data-token-form]' ? form : null) };
    const managed = [];
    return {
      host,
      form,
      clear,
      managed,
      manageForm: (handed, listeners) => { managed.push({ form: handed, listeners }); },
      send: () => managed[0].listeners.submit({ data: { token: input.value } }),
    };
  };

  test('the card takes a token and hides what is typed', () => {
    const markup = token.tokenCard();
    assert.ok(!markup.includes(`href="${github.TOKEN_URL}"`), 'making one is the guidance card\'s button, not this card\'s (#241)');
    assert.ok(markup.includes('type="password"'), 'the field does not display the token');
    assert.ok(markup.includes('<label class="form-label" for="tower-token-input">'), 'the field carries a real label');
    assert.ok(markup.includes('localStorage'), 'and it says where the token is kept');
    assert.ok(markup.includes('data-token-save'), 'with the save that stores it');
    assert.ok(!token.tokenCard().includes('data-token-problem'), 'a first visit is not an error state');
    assert.ok(token.tokenCard({ problem: 'the token was refused' }).includes('the token was refused'), 'and a refusal is shown when there is one');
  });

  test('the box saying GitHub refused the token is one a screen reader says when it appears', () => {
    const box = token.tokenCard({ problem: 'the token was refused' }).split('<').find((tag) => tag.includes('data-token-problem'));
    assert.ok(box.includes('role="alert"'), `the box's own tag, got: <${box}`);
  });

  test('an empty field is refused by the form manager, in one box a screen reader says', () => {
    // `required` is all that keeps an empty save from clearing the stored token,
    // and the form manager writes its error into the box drawn after the field.
    for (const held of [true, false]) {
      const tags = token.tokenCard({ held }).split('<').map((tag) => tag.trim());
      const has = (tag, attribute) => tag.split(/[\s>]+/).includes(attribute);
      const at = tags.findIndex((tag) => tag.startsWith('input'));
      assert.ok(has(tags.find((tag) => tag.startsWith('form')), 'novalidate'), `held ${held}: the browser's own check stands aside`);
      assert.ok(has(tags[at], 'name="token"'), `held ${held}: the field has the name its value is sent under, got: <${tags[at]}`);
      assert.ok(has(tags[at], 'required'), `held ${held}: an empty field is refused, got: <${tags[at]}`);
      assert.ok(tags[at + 1].includes('invalid-feedback') && has(tags[at + 1], 'role="alert"'), `held ${held}: its error box is next, got: <${tags[at + 1]}`);
      assert.ok(tags[at + 1].endsWith('>') && tags[at + 2].startsWith('/'), `held ${held}: with nothing in it yet, got: <${tags[at + 1]}<${tags[at + 2]}`);
      assert.strictEqual(tags.filter((tag) => tag.includes('invalid-feedback')).length, 1, `held ${held}: and it is the only one`);
    }
  });

  test('the clear button is drawn only where there is a token to forget', () => {
    // Clear forgets and reloads, on the page that also types the replacement.
    const held = token.tokenCard({ held: true });
    assert.ok(held.includes('data-token-clear'), 'a browser holding one can forget it');
    assert.ok(held.includes('This browser holds a token.'), 'and is told that it holds one');
    const none = token.tokenCard();
    assert.ok(!none.includes('data-token-clear'), 'a browser holding none has nothing to forget');
    assert.ok(none.includes('This browser holds no token yet.'), 'and is told that too');
    assert.ok(none.includes('data-token-input'), 'the field is on both - replacing a token is typing the next one');
  });

  test('the guidance names the fine-grained permissions AND the classic token a two-owner board needs', () => {
    const markup = token.tokenGuidance();
    assert.ok(markup.includes('Issues: Read and write'), 'it names the permissions, and the board moves cards, so writing issues is one');
    assert.ok(markup.includes('Contents: Read'), 'and the one read that is not an issue: the private roster on the home repo (issue #110)');
    assert.doesNotMatch(markup, /admin|workflow/i, 'and asks for nothing beyond that');
    // A fine-grained token belongs to one resource owner, so a board spanning
    // two cannot be read by one at all: the page says which token can.
    assert.ok(markup.includes('classic token with the repo scope'), 'the other kind is named');
    assert.match(markup, /two owners/, 'with the one case that requires it');
    // One create button on the page, and it is this card's, under the
    // permissions it names. The classic URL rides the words that name that
    // token, inside the sentence, rather than a second button.
    const classicLink = `<a href="${format.esc(github.TOKEN_CLASSIC_URL)}" target="_blank" rel="noopener">a classic token with the repo scope</a>`;
    assert.ok(markup.includes(`${classicLink} works too`), 'the link that makes one with the scope already ticked sits on the words that name it');
    assert.ok(github.TOKEN_CLASSIC_URL.includes('scopes=repo'), 'which is the repo scope and nothing wider');
    assert.ok(markup.includes(`href="${github.TOKEN_URL}"`), 'the creation page is one click away, from this card');
    assert.strictEqual((markup.match(/class="btn /g) || []).length, 1, 'as the one button on it');
    assert.strictEqual((markup.match(/<a /g) || []).length, 2, 'the inline link and that button being the only links here');
  });

  test('a copy with a TOWER behind it is told the token is not its credential', () => {
    const note = token.towerTokenNote();
    assert.match(note, /the Workkit API on this machine/, 'the machine holds the gh login');
    assert.match(note, /needs no token of its own/, 'so this copy needs nothing typed');
    assert.match(note, /published copy/, 'and what is saved here is for the copy that does');
  });

  test('a locked copy on this machine is told the tower is down, and is never asked for a token', () => {
    // A local dashboard has no use for a GitHub token (the tower API holds the
    // `gh` login), so the fork is on the hostname alone; the mode is untouched.
    const markup = token.towerDownNotice('http://localhost:4300/board?repo=ITW/workkit');
    for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
      assert.ok(token.isLocalHost(hostname), `${hostname} is this machine`);
      assert.ok(markup.includes('npm run tower'), `${hostname} is told how to start the tower`);
      assert.ok(!markup.includes('data-token-input') && !markup.includes('data-token-save'), `${hostname} gets no field and no save button`);
      assert.ok(!markup.includes(github.TOKEN_URL), `${hostname} is not sent to GitHub to make a token`);
    }
  });

  test('the local notice carries the connect link, because starting the tower alone changes nothing', () => {
    // The mode is decided from the build, never from a probe (api.js): a locked
    // page on this machine is a production build, so a reload after `npm run
    // tower` is locked all over again. `?api=` is what flips decideLive, and it
    // rides the URL through that reload.
    const href = token.connectHref('http://localhost:4300/board?repo=ITW/workkit');
    const url = new URL(href);
    assert.strictEqual(url.searchParams.get('api'), 'http://127.0.0.1:8693', 'pointed at the tower’s own origin');
    assert.strictEqual(url.searchParams.get('api'), api.API_BASE, 'which is api.js’s own default - the two copies of the origin cannot drift apart');
    assert.strictEqual(url.searchParams.get('repo'), 'ITW/workkit', 'and every other parameter survives');
    assert.strictEqual(url.pathname, '/board', 'on the page the viewer was already looking at');
    assert.strictEqual(new URL(token.connectHref('http://localhost:4300/?api=http://box:8693')).searchParams.getAll('api').length, 1, 'an api already in the URL is replaced, never doubled');
    assert.ok(token.towerDownNotice('http://localhost:4300/board?repo=ITW/workkit').includes(`href="${format.esc(href)}"`), 'and the notice links to exactly that URL');
    assert.strictEqual(api.decideMode('production', 'http://127.0.0.1:8693', false), 'tower', 'which is the override that unlocks the page - the advice resolves the state it appears in');
  });

  test('the intake dialog tells the same story the body does, forked on the same predicate', () => {
    assert.strictEqual(token.lockedIntakeNotice('localhost'), format.localLockedNotice(), 'on this machine it asks for the tower');
    assert.ok(format.LOCAL_LOCKED_NOTICE.includes('npm run tower'), 'in the same words, and no token among them');
    assert.doesNotMatch(format.LOCAL_LOCKED_NOTICE, /token/i, 'a local dialog never asks for one');
    assert.strictEqual(token.lockedIntakeNotice('alice.github.io'), format.lockedNotice(), 'and anywhere else it is the token wording, unchanged');
  });

  test('Settings names the tier the copy is, and a copy with no roster names none', () => {
    const textOf = (markup) => markup.replace(/<[^>]*>/g, '');
    assert.match(textOf(token.tierNote('tower', null)), /This is the local copy, on this machine\./, 'an API behind the page is the local copy');
    const published = textOf(token.tierNote('github', { ok: true, source: 'home.json', home: 'other/workkit' }));
    assert.match(published, /published from other\/workkit/i, `a baked pointer names its home, got: ${published}`);
    const central = textOf(token.tierNote('github', { ok: true, source: 'login', home: 'someone/workkit' }));
    assert.match(central, /central copy/i, `the login's home is the central copy, got: ${central}`);
    assert.ok(central.includes('someone/workkit'), `the login's home is the central copy, got: ${central}`);
    assert.strictEqual(token.tierNote('locked', { ok: true, source: 'login', home: 'someone/workkit' }), '', 'a locked copy states no tier');
    assert.strictEqual(token.tierNote('github', { ok: false }), '', 'nor does a copy whose login read was refused - there is no home to name');
    const looked = textOf(token.tierNote('github', { ok: false, home: 'someone/workkit', source: 'login' }));
    assert.ok(looked.includes('someone/workkit'), `a home that was found is named even when its roster read failed, got: ${looked}`);
    const hostile = token.tierNote('github', { ok: true, source: 'home.json', home: '<img src=x onerror=1>' });
    assert.ok(!hostile.includes('<img'), 'a hostile home is escaped');
    assert.ok(hostile.includes('&lt;img src=x'), 'and shows as what it says');
  });

  test('saving stores what was typed and reads the page again with it', async () => {
    for (const hostname of ['alice.github.io', 'tower.example.com', '203.0.113.5']) {
      assert.ok(!token.isLocalHost(hostname), `${hostname} is not this machine`);
    }

    const { host, manageForm, send } = mkCardHost({ value: '  github_pat_TEST  ' });
    const storage = mkStorage();
    const reloads = [];
    token.mountTokenCard(host, { manageForm, storage, reload: () => reloads.push(1) });

    await send();
    assert.strictEqual(storage.held[github.TOKEN_KEY], 'github_pat_TEST', 'sending the form stores what was typed, trimmed');
    assert.strictEqual(reloads.length, 1, 'and reads the page again with it - the mode is decided at module load');
    assert.strictEqual(github.readToken(storage), 'github_pat_TEST', 'through the one door every other reader uses');
  });

  test('Clear forgets the stored token and reads the page again without it', () => {
    const storage = mkStorage({ [github.TOKEN_KEY]: 'fake-token-for-tests' });
    const { host, manageForm, clear } = mkCardHost();
    const reloads = [];
    token.mountTokenCard(host, { manageForm, storage, reload: () => reloads.push(1) });

    clear.fire();
    assert.strictEqual(github.readToken(storage), '', 'the Clear button is what forgets it');
    assert.strictEqual(reloads.length, 1, 'and that reloads - a copy with no token is a different copy');
  });

  test('a card with nothing to forget still hands its form to the form manager, once', () => {
    const { host, form, manageForm, managed } = mkCardHost({ clear: false });
    token.mountTokenCard(host, { manageForm, storage: mkStorage(), reload: () => {} });
    assert.strictEqual(managed.length, 1, 'one form manager, never two on one form');
    assert.strictEqual(managed[0].form, form, 'on the card\'s own form');
    assert.strictEqual(typeof managed[0].listeners.submit, 'function', 'with the save as its submit listener');
  });

  test('a page that drew no card gets no form manager, and mounting it is no error', () => {
    const { manageForm, managed } = mkCardHost();
    token.mountTokenCard({ querySelector: () => null }, { manageForm, storage: mkStorage(), reload: () => {} });
    assert.strictEqual(managed.length, 0, 'there is no form to hand over');
  });

  test('every other page points at Settings in one line, carrying the scope', () => {
    const line = token.settingsNotice(scope.settingsHref('workkit'));
    assert.ok(line.includes('href="/settings?repo=workkit"'), 'the link is the Settings page, still narrowed to the same repo');
    assert.ok(line.includes('>Settings</a>'), 'named by the page it goes to, never "here"');
    assert.strictEqual((line.match(/<p/g) || []).length, 1, 'one line, not a card - there is no data on this page to dress up');
    assert.ok(!line.includes('data-token-input'), 'and no second field: a token is typed in one place');
    const refused = token.settingsNotice(scope.settingsHref(''), 'the token was refused');
    assert.ok(refused.includes('the token was refused'), 'a refusal is carried in the same line');
    assert.ok(!token.settingsNotice(scope.settingsHref('')).includes('undefined'), 'and no refusal draws no reason');
    assert.ok(!token.settingsNotice(scope.settingsHref(''), '<img src=x>').includes('<img'), 'a hostile reason is escaped');
  });

  test('Settings is a tower page like the other six, so the nav carries the scope onto it', () => {
    assert.ok(scope.SCOPED_PATHS.includes('/settings'), 'it is one of the tower’s own pages');
    assert.strictEqual(scope.SETTINGS_PATH, '/settings', 'at the one address the runtime navigates to by itself');
    assert.ok(scope.isScopedPath('/settings'), 'so a sidebar link to it is rewritten');
    assert.strictEqual(scope.settingsHref('workkit,omega'), '/settings?repo=workkit,omega', 'with the whole subset');
    assert.strictEqual(scope.settingsHref(''), '/settings', 'and no parameter at all for every repo');
    assert.strictEqual(scope.settingsHref(''), scope.scopedHref(scope.SETTINGS_PATH, ''), 'through the one formatter every nav link uses');
  });

  test('nothing token-shaped is committed anywhere in the app', () => {
    // The whole doctrine: the token is the viewer's, typed into their browser.
    // A literal in the source would be published to anyone with the URL.
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
    const src = path.join(__dirname, '..', '..', '..', 'tower', 'app', 'targets', 'web', 'src');
    for (const file of walk(src)) {
      const text = fs.readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /gh[pousr]_[A-Za-z0-9]{20,}/, `${path.basename(file)} carries no classic token`);
      assert.doesNotMatch(text, /github_pat_[A-Za-z0-9_]{20,}/, `${path.basename(file)} carries no fine-grained token`);
    }
  });
});
