// Rules the kit keeps in one home each, read against the tree's own text: each case names
// every file outside the home that spells the rule by hand, a write's temp name
// (workflow/lib/whole-write.js, its judge workflow/lib/temp.js's and hooks/mods/text.js's), whether a pid runs (workflow/lib/proc-state.js), a path from a
// root with `/` (workflow/lib/platform.js), an issue's headings (the dashboard's github/issue-format.js) or a form's
// wiring (the dashboard's page.js); then each check runs over the spellings it must catch.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { ISSUE_FORMAT } = require('../lib/hooks-reach');
const { treeFiles } = require('../lib/tree-files');
const { relSlashed } = require('../../workflow/lib/platform');
const { maskSpans } = require('../../packages/core/test/lib/lexer.js');

const ROOT = path.join(__dirname, '..', '..');

// The headings of the issue format's definition.
const HEADINGS = require(path.join(ROOT, ISSUE_FORMAT)).FORMAT.map(({ heading }) => heading);

// This suite, whose fixtures spell each rule on purpose.
const SELF = relSlashed(ROOT, __filename);

// Space and comments between a call's parts.
const GAP = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*`;

// A write's temp name by hand: this process's id put after a name some value holds. A name of its own
// that ends with the id (`used.<pid>`), and one that starts with it, are other jobs.
const PID_NAME = /`[^`\s]*\$\{(?!process\.pid\})[^`{}]*\}[^`$\s]*\$\{process\.pid\}`|\+\s*process\.pid\b/;

// A zero signal to one pid, `process.kill` or a bare `kill`; a group's (`-pid`) is another question.
const ZERO_SIGNAL = new RegExp(String.raw`\bkill\(${GAP}(?=[\w$])(?:[^,()]|\([^()]*\))+,${GAP}0${GAP},?${GAP}\)`);

// The platform's separator (`path.sep`, `SEP`), Windows' as a literal, and `/` as a literal or `path.posix.sep`.
const SEP_NAME = String.raw`[\w$.]*(?:sep|SEP)\b`;
const SEP_ARG = String.raw`(?:${SEP_NAME}|'\\\\'|"\\\\")`;
const SLASH_ARG = String.raw`(?:'\/'|"\/"|\x60\/\x60|[\w$.]*\bposix\.sep\b)`;

// A relative path's parts joined with `/` by hand: split and joined, or the platform's separator
// replaced. A `\` replaced in a path someone typed (`.replaceAll('\\', '/')`) is another job.
const SLASH_JOIN = new RegExp(String.raw`\.split\(\s*${SEP_ARG}\s*\)\s*\.join\(\s*${SLASH_ARG}\s*\)|\.replaceAll\(\s*${SEP_NAME}\s*,\s*${SLASH_ARG}\s*\)`);

// One of the issue format's headings in a string, a template or a regex; a comment may name one.
const HEADING_WORDS = new RegExp(`(?<!#)(?:${HEADINGS.join('|')})\\b`);
const HEADING = { test: (text) => HEADING_WORDS.test(maskSpans(text, { comment: ' ', literal: null }).code) };

// A form wired by hand: a `submit` listener, an `onsubmit` set in code or in markup, a form manager
// of its own, the fields read whole, or the form sent from code.
const FORM_WIRING = new RegExp([
  String.raw`\b(?:addEventListener|on)\(${GAP}(['"\x60])submit\1`,
  String.raw`\bonsubmit\s*=(?!=)`,
  String.raw`\bnew\s+(?:FormManager|FormData)\s*\(`,
  String.raw`\brequestSubmit\s*\(`,
].join('|'));

// Every code file in the kit's tree, by its path from the root with `/`.
const codeFiles = () => treeFiles().filter((rel) => /\.(c|m)?[jt]s$/.test(rel));

// Every kit code file outside test/ and the suites.
const kitCode = () => codeFiles().filter((rel) => !rel.startsWith('test/') && !/\.test\.(c|m)?[jt]s$/.test(rel));

// The dashboard's sources, and the html ones among them, where a form's markup stands.
const DASHBOARD = 'tower/app/targets/web/src/';
const dashboardHtml = () => treeFiles().filter((rel) => rel.startsWith(DASHBOARD) && rel.endsWith('.html'));

/** Each of `files` but `homes` whose text `spells` holds. */
const spelledOutside = (files, homes, spells) => files.filter((rel) => !homes.includes(rel)
  && spells(fs.readFileSync(path.join(ROOT, rel), 'utf8')));

describe('one home per rule', () => {
  test('no kit code file, workkit-core\'s included, but workflow/lib/whole-write.js, the judge in workflow/lib/temp.js and its twin hooks/mods/text.js spells `.tmp.`, builds on TEMP_INFIX or ends a file\'s name with its process id: every writer names its temp through tempOf, every reader judges one through isTempName', () => {
    const homes = ['workflow/lib/whole-write.js', 'workflow/lib/temp.js', 'hooks/mods/text.js'];
    const spelled = spelledOutside(kitCode(), homes, (text) => text.includes('.tmp.') || text.includes('TEMP_INFIX') || PID_NAME.test(text));
    assert.deepStrictEqual(spelled, [], `each of these builds a temp name by hand: ${spelled.join(', ')}`);
  });

  test('the temp-name twins agree: hooks/mods/text.js and workflow/lib/temp.js hold one infix and judge every name alike', async () => {
    const hook = await import('../../hooks/mods/text.js');
    const lib = require('../../workflow/lib/temp.js');
    assert.equal(hook.TEMP_INFIX, lib.TEMP_INFIX);
    const names = ['batch.json.tmp.123', 'batch.json.tmp.', 'batch.json.tmp.12a', 'batch.jsonx.tmp.1', 'session.md.tmp.9', 'batch.json'];
    assert.deepEqual(names.map((n) => hook.isTempName(n, 'batch.json')), names.map((n) => lib.isTempName(n, 'batch.json')));
    assert.deepEqual(names.map((n) => lib.isTempName(n, 'batch.json')), [true, false, false, false, false, false]);
  });

  test('no kit code file but workflow/lib/proc-state.js asks one pid a zero signal: every liveness question goes through pidAlive', () => {
    const spelled = spelledOutside(kitCode(), ['workflow/lib/proc-state.js'], (text) => ZERO_SIGNAL.test(text));
    assert.deepStrictEqual(spelled, [], `each of these asks whether a pid runs by hand: ${spelled.join(', ')}`);
  });

  test('no code file, suites included, but workflow/lib/platform.js and workkit-core\'s twin joins a path\'s parts with `/` by hand', () => {
    const homes = ['workflow/lib/platform.js', 'packages/core/test/lib/suites.js', SELF];
    const spelled = spelledOutside(codeFiles(), homes, (text) => SLASH_JOIN.test(text));
    assert.deepStrictEqual(spelled, [], `each of these spells a path from a root by hand, where relSlashed belongs: ${spelled.join(', ')}`);
  });

  test('case 35: no kit code file but the issue format\'s definition holds one of its headings in a string: every reader asks the definition', () => {
    const spelled = spelledOutside(kitCode(), [ISSUE_FORMAT], (text) => HEADING.test(text));
    assert.deepStrictEqual(spelled, [], `each of these spells a heading of the issue format by hand: ${spelled.join(', ')}`);
  });

  test('no kit code file but the dashboard\'s page.js, and none of its html, wires a form by hand: every form goes through manageForm', () => {
    const home = `${DASHBOARD}assets/js/libs/tower/page.js`;
    const spelled = spelledOutside([...kitCode(), ...dashboardHtml()], [home], (text) => FORM_WIRING.test(text));
    assert.deepStrictEqual(spelled, [], `each of these wires a form by hand, where manageForm belongs: ${spelled.join(', ')}`);
  });
});

describe('one home per rule: the checks\' own reach', () => {
  // [rule, its check, the spellings it must catch, the ones it must pass].
  const REACH = [
    ['a temp name by the process id', PID_NAME, [
      'const part = `${file}.${process.pid}`;',
      'const part = `${path.join(dir, name)}.part-${process.pid}`;',
      'const part = `/tmp/${name}.${process.pid}`;',
      "const part = file + '.' + process.pid;",
    ], ['`used.${process.pid}`', '`${process.pid}.${count}`', 'path.join(dir, String(process.pid))', '`${file}.${pid}`']],
    ['a zero signal', ZERO_SIGNAL, [
      'process.kill(pid, 0)',
      'process.kill(Number(pid), 0)',
      'process.kill(\n  pid,\n  0,\n)',
      'const { kill } = process;\nkill(pid, 0);',
      'process.kill(pid, 0 /* c */)',
    ], ['process.kill(-pid, 0)', 'process.kill(-Number(pid), 0)', 'kill(-pid, 0)', 'process.kill(pid, signal)', 'child.kill(0)']],
    ['a slash join', SLASH_JOIN, [
      "rel.split(path.sep).join('/')",
      "rel.replaceAll(path.sep, '/')",
      'rel.split(path.sep).join(path.posix.sep)',
      "rel.split(SEP).join('/')",
      "rel.split('\\\\').join('/')",
      "rel\n  .split(paths.sep)\n  .join('/')",
    ], ["line.split(',').join('/')", "rel.split('/').join(path.sep)", "p.replace(/\\\\/g, '/')", "typed.replaceAll('\\\\', '/')"]],
    ['an issue heading', HEADING, [
      "const at = '## Done';",
      'const body = `intro\n\n## Problem\n\n${text}`;',
      'if (/^### Contract\\s*$/.test(line)) return true;',
    ], ['// the ## Spec of an issue', '/**\n * its ### Plan\n */', "'#### Contract'", "'## Problems'", "'## Unreleased'"]],
    ['a form wired by hand', FORM_WIRING, [
      "form.addEventListener('submit', save)",
      'form.addEventListener(\n  "submit",\n  save,\n)',
      'manager.on(`submit`, save)',
      "manager.on(\n  // the save\n  'submit',\n  save,\n)",
      'form.onsubmit = save',
      '`<form onsubmit="return false">`',
      'new FormManager(omega, form)',
      'new FormData(form)',
      'form.requestSubmit()',
    ], [
      'manageForm(form, { submit: save })',
      '`<button type="submit">`',
      "if (state === 'submitting') return;",
      "dialog.addEventListener('show.bs.modal', fill)",
    ]],
  ];

  for (const [rule, check, caught, passed] of REACH) {
    test(`${rule}: every spelling of it is caught, and only those`, () => {
      assert.deepStrictEqual(caught.filter((text) => !check.test(text)), [], `${rule}: missed`);
      assert.deepStrictEqual(passed.filter((text) => check.test(text)), [], `${rule}: caught by mistake`);
    });
  }
});
