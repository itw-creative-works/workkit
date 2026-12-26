// Tests for standards.js: the four issue forms the kit owns in every repo, built from
// the issue format's definition; the workkit-checks.yml caller is ./checks-caller.test.js.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { makeRepo, makeGhStub, readFile, runScript } = require('./helpers');
const { FORMAT, misses } = require('../../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js');

const FORMS = ['bug', 'enhancement', 'idea', 'dump'];
// type: is required on every issue; a dump of unshaped notes is type:idea by convention.
const TYPES = { bug: 'type:bug', enhancement: 'type:enhancement', idea: 'type:idea', dump: 'type:idea' };
const DUE_AT_FILING = FORMAT.filter(({ by }) => by === 'inbox').map(({ heading }) => heading);

// A form as the kit wrote one before this format.
const OLD_FORM = '---\nname: Bug\nabout: Something is broken\nlabels: status:inbox, type:bug\n---\n\n## Description\n\n## Spec\n\nNone needed: small item.\n';

const formAt = (repo, name) => path.join(repo, '.github', 'ISSUE_TEMPLATE', `${name}.md`);
const formsIn = (repo) => Object.fromEntries(FORMS.map((name) => [name, readFile(formAt(repo, name))]));

/** The heal of `repo`: what it said of the issue forms, one line each. */
const heal = (repo, stub) => {
  const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
  assert.strictEqual(code, 0, output);
  return output.split('\n').filter((line) => line.includes('issue forms')).join('\n');
};

/** A form's front matter labels line, and the body GitHub opens a new issue with. */
const partsOf = (form) => {
  const [, front, ...rest] = form.split(/^---$/m);
  return { labels: front.split('\n').find((line) => line.startsWith('labels:')) ?? '', body: rest.join('---') };
};

describe('standards.js: issue forms', () => {
  test('case 31: a repo with no forms gets four, each with its labels and the definition\'s five headings, each heading still to fill', () => {
    const repo = makeRepo();
    heal(repo, makeGhStub());
    for (const [name, form] of Object.entries(formsIn(repo))) {
      const { labels, body } = partsOf(form);
      for (const label of ['status:inbox', TYPES[name]]) assert.ok(labels.includes(label), `${name}.md applies ${label}, got: ${labels}`);
      assert.deepStrictEqual(body.split('\n').filter((line) => line.startsWith('#')), DUE_AT_FILING, `${name}.md's headings`);
      assert.deepStrictEqual(misses({ title: 'desktop: the window flickers', body }, 'inbox'), DUE_AT_FILING.map((heading) => `${heading} is empty`), `${name}.md sent untouched says nothing yet`);
    }
  });

  test('case 32: an old copy of a form and one changed by hand are written again and said so; the next heal writes nothing', () => {
    const [repo, stub] = [makeRepo(), makeGhStub()];
    heal(repo, stub);
    const kits = formsIn(repo);
    fs.writeFileSync(formAt(repo, 'bug'), OLD_FORM);
    fs.writeFileSync(formAt(repo, 'idea'), `${kits.idea}\nA line of our own.\n`);
    const rewrote = heal(repo, stub);
    assert.deepStrictEqual(formsIn(repo), kits, 'every form is the kit\'s');

    const longAgo = new Date('2026-01-01T00:00:00Z');
    for (const name of FORMS) fs.utimesSync(formAt(repo, name), longAgo, longAgo);
    const quiet = heal(repo, stub);
    for (const name of FORMS) assert.strictEqual(fs.statSync(formAt(repo, name)).mtimeMs, longAgo.getTime(), `${name}.md is not written again`);
    assert.notStrictEqual(rewrote, quiet, `the heal that rewrote two says so, got both times: ${quiet}`);
  });

  test('the forms a Windows checkout gave \\r\\n line ends are the kit\'s: the heal writes none again', () => {
    const [repo, stub] = [makeRepo(), makeGhStub()];
    heal(repo, stub);
    for (const [name, form] of Object.entries(formsIn(repo))) fs.writeFileSync(formAt(repo, name), form.replaceAll('\n', '\r\n'));
    const checkedOut = formsIn(repo);
    heal(repo, stub);
    assert.deepStrictEqual(formsIn(repo), checkedOut, 'each form as the checkout left it');
  });

  test('case 33: a form with another name is left as it is, beside an old one the heal rewrites', () => {
    const repo = makeRepo();
    fs.mkdirSync(path.dirname(formAt(repo, 'release')), { recursive: true });
    fs.writeFileSync(formAt(repo, 'bug'), OLD_FORM);
    fs.writeFileSync(formAt(repo, 'release'), OLD_FORM);
    heal(repo, makeGhStub());
    assert.strictEqual(readFile(formAt(repo, 'release')), OLD_FORM, 'the repo\'s own form');
    assert.notStrictEqual(readFile(formAt(repo, 'bug')), OLD_FORM, 'the kit\'s');
  });
});
