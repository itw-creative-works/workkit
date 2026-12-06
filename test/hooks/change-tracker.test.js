// Tests for docs:change-tracker's logic in hooks/mods/change-tracker.js: endpointCall(lines), a Bash call's gh
// journal line that parked, blocked or closed an issue, and changeTrackerVerdict: uncommitted code or unfiled
// entries give the reason line and the nag, once per fingerprint of the state. Gathering the facts on the chain
// after a Bash call is the wiring's, cased in test/mods/guards-change-tracker.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, ghEntry } = require('../lib/mods-inputs');

const PROMPT_FILE = path.join(__dirname, '..', '..', 'hooks', 'mods', 'change-tracker', 'prompt.md');
const PROMPT = 'The working tree has uncommitted code/config changes. Keep the issue true before you stop.';

const CODE = 'Change tracker: uncommitted code changes detected.';
const ENTRIES = 'Change tracker: unfiled entries detected.';
const BOTH = 'Change tracker: uncommitted code changes + unfiled entries detected.';

// One journal line of the call: an edit unless `over` says otherwise.
const line = (over) => ghEntry({ numbers: [12], ...over });
const endpoint = (lines) => mods('change-tracker').endpointCall(lines);

const judge = (facts) => mods('change-tracker').changeTrackerVerdict({
  porcelain: '', diff: '', untracked: [], inbox: 0, capture: 0, previous: null, prompt: PROMPT, ...facts,
});

// A new app.js, untracked: a name in the status, its content in the file alone.
const NEW_APP = { porcelain: '?? app.js\n', untracked: [{ path: 'app.js', text: 'console.log("hi")' }] };
// A committed app.js edited in place: a status line and a diff.
const EDITED = (to) => ({ porcelain: ' M app.js\n', diff: `diff --git a/app.js b/app.js\n--- a/app.js\n+++ b/app.js\n@@ -1 +1 @@\n-one\n+${to}\n` });

const nagsWith = async (facts, reason) => {
  const r = await judge(facts);
  assert.ok(r && typeof r.reason === 'string', `must nag, got: ${JSON.stringify(r)}`);
  assert.strictEqual(r.reason, reason, 'the reason');
  return r;
};

const silent = async (facts, label) => {
  const r = await judge(facts);
  assert.strictEqual(r ?? null, null, label);
};

const prompt = () => fs.readFileSync(PROMPT_FILE, 'utf8');

describe('change-tracker: dirty tree detection', () => {
  test('clean repo: no output (no nag)', async () => {
    await silent({}, 'a clean repo does not nag');
  });

  test('code change: the reason line, and the nag in the context', async () => {
    const r = await nagsWith(NEW_APP, CODE);
    assert.ok(r.context.includes(PROMPT), 'the context carries the nag');
  });

  test('doc-only changes: no nag (only code triggers)', async () => {
    await silent({ porcelain: '?? README.md\n', untracked: [{ path: 'README.md', text: '# hi' }] }, 'doc-only changes do not nag');
  });

  test('a script under a docs PATH is code: nags (review finding)', async () => {
    await nagsWith({ porcelain: ' M hooks/docs/x/run.sh\n', diff: '-echo hi\n+echo tweaked\n' }, CODE);
  });

  test('a .md under a docs path is still docs: no nag', async () => {
    await silent({ porcelain: ' M docs/notes.md\n', diff: '-# notes\n+# notes, edited\n' }, 'the docs basenames are unchanged');
  });

  test('mixed code + docs: nags', async () => {
    await nagsWith({
      porcelain: '?? README.md\n?? app.js\n',
      untracked: [{ path: 'README.md', text: 'docs' }, { path: 'app.js', text: 'code' }],
    }, CODE);
  });
});

describe('change-tracker: prompt.md content', () => {
  test('prompt.md exists and is non-empty', () => {
    assert.ok(fs.existsSync(PROMPT_FILE), `prompt.md should exist at ${PROMPT_FILE}`);
    assert.ok(prompt().length > 100, 'prompt.md should have substantial content');
  });

  test('prompt.md never offers the capture file as a filing destination', () => {
    const content = prompt();
    assert.match(content, /never write to `?\.workkit\/capture\.md/i, 'the rule is stated outright');
    for (const line of content.split('\n').filter((l) => /capture\.md/.test(l))) {
      assert.match(line, /never write to/i, `capture.md is only ever named to forbid it, got: ${line}`);
    }
  });
});

describe('change-tracker: repeat only when something changed', () => {
  test('unchanged tree on the next stop: silent', async () => {
    const first = await nagsWith(EDITED('two'), CODE);
    await silent({ ...EDITED('two'), previous: first.fingerprint }, 'nothing changed, so nothing to say');
  });

  test('a new edit behind an identical status line: nags again', async () => {
    const first = await nagsWith(EDITED('two'), CODE);
    const rerun = await nagsWith({ ...EDITED('six'), previous: first.fingerprint }, CODE);
    assert.notStrictEqual(rerun.fingerprint, first.fingerprint, 'and the new fingerprint replaces the old');
  });

  test('a new file: nags again', async () => {
    const first = await nagsWith(EDITED('two'), CODE);
    await nagsWith({
      porcelain: ' M app.js\n?? lib.js\n',
      diff: EDITED('two').diff,
      untracked: [{ path: 'lib.js', text: 'more code' }],
      previous: first.fingerprint,
    }, CODE);
  });

  test('an untracked file rewritten in place: nags again', async () => {
    const lib = (text) => ({ porcelain: '?? lib.js\n', untracked: [{ path: 'lib.js', text }] });
    const first = await nagsWith(lib('one\n'), CODE);
    const rerun = await nagsWith({ ...lib('two\n'), previous: first.fingerprint }, CODE);
    assert.notStrictEqual(rerun.fingerprint, first.fingerprint, 'and the new fingerprint replaces the old');
  });

  // The re-arm on a changed capture file is the wiring's: the file's text is
  // the gatherer's to fold in, the count alone is what this function sees.
  test('a new capture entry: nags again: the count, and silence on the same state', async () => {
    const first = await nagsWith({ capture: 1 }, ENTRIES);
    assert.ok(first.context.includes('SCRATCH: 1 unfiled'), 'first capture nudges');
    await silent({ capture: 1, previous: first.fingerprint }, 'the same capture does not nudge twice');
    const second = await nagsWith({ capture: 2 }, ENTRIES);
    assert.ok(second.context.includes('SCRATCH: 2 unfiled'), 'and carries the new count');
  });
});

describe('change-tracker: unfiled inbox surfacing', () => {
  test('clean tree + unfiled INBOX entries: nags with INBOX count', async () => {
    const r = await nagsWith({ inbox: 2 }, ENTRIES);
    assert.ok(r.context.includes('INBOX: 2 unfiled'), `context carries the count, got: ${r.context}`);
    assert.ok(r.context.includes('workkit:triage'), 'offers the triage skill');
  });

  test('code change + unfiled INBOX: one nag carrying both', async () => {
    const r = await nagsWith({ ...NEW_APP, inbox: 1 }, BOTH);
    assert.ok(r.context.includes('INBOX: 1 unfiled'), 'inbox line rides the code nudge');
  });
});

describe('change-tracker: local .workkit/capture.md', () => {
  test('code change + scratch entries: one nag carrying both', async () => {
    const r = await nagsWith({ ...NEW_APP, capture: 1 }, BOTH);
    assert.ok(r.context.includes('SCRATCH: 1 unfiled'), 'scratch line rides the code nudge');
  });
});

describe('change-tracker: the endpoint call', () => {
  test('a call whose journal lines hold no park, block or close is no endpoint', () => {
    assert.strictEqual(endpoint([line({ add: ['status:building'], remove: ['status:inbox'] })]), false, 'a claim is no endpoint');
    assert.strictEqual(endpoint([line({ add: ['status:building'], remove: ['status:qa'] })]), false, 'taking status:qa off is no park');
    assert.strictEqual(endpoint([line({ sub: 'comment' })]), false, 'a comment');
  });

  test('an edit adding status:qa among the call\'s lines is an endpoint', () => {
    assert.strictEqual(endpoint([line({ sub: 'comment' }), line({ add: ['status:qa'] })]), true, 'a park');
  });

  test('an edit adding status:blocked is an endpoint', () => {
    assert.strictEqual(endpoint([line({ add: ['status:blocked'] })]), true, 'a block');
  });

  test('a close is an endpoint', () => {
    assert.strictEqual(endpoint([line({ sub: 'close' })]), true, 'a close');
  });

  test('a call with no journal line: no endpoint', () => {
    assert.strictEqual(endpoint([]), false, 'a call that wrote nothing to gh');
  });
});
