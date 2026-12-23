// The kit's two reply-shape homes and the skills that show them: every issue line reads
// `- **N. [repo#N](url) [status]: short summary:** longer summary`, its short summary naming what
// the issue is for, never a pipeline act done to it; every issue link carries its repo word, and a
// question under a numbered item N is numbered N.1, N.2 and on, worded so that a plain yes means its choice a.
const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mdSection } = require('../lib/md-section');
const { mods } = require('../lib/mods-inputs');

const REPO = path.join(__dirname, '..', '..');

const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
// A section's lines with the file line it starts on.
const section = (rel, heading) => {
  const { start, lines } = mdSection(read(rel), `## ${heading}`);
  return { rel, first: start + 1, lines };
};
const whole = (rel) => ({ rel, first: 1, lines: read(rel).split('\n') });

const HOMES = [
  section('docs/project-state.md', 'Restating an issue'),
  whole('skills/interview/SKILL.md'),
  whole('skills/triage/SKILL.md'),
  whole('skills/checkpoint/SKILL.md'),
];

// Every file that shows or describes the question shape, whole.
const QUESTION_HOMES = [
  'docs/project-state.md', 'docs/agents.md', 'docs/hooks.md',
  'skills/interview/SKILL.md', 'skills/triage/SKILL.md', 'skills/checkpoint/SKILL.md',
  'skills/ship/SKILL.md',
].map(whole);

const ISSUE_OPENING = /^\s*[-*+]\s+(?:\*\*\s*)?(?:(?:\d+|N)[.)]\s*)?\[[^\]]*#(?:\d+|N)\]\(/;
const ISSUE_LINE = /^\s*- \*\*(?:\d+|N)\. \[[\w.-]+#(?:\d+|N)\]\(url\) \[[^\]]+\]: [^*]+:\*\* \S/;
const BARE_LINK = /\[#(?:\d+|N)\]\(/;
// An issue line's short summary: between the status token's `]: ` and the closing `:**`.
const SHORT_SUMMARY = /^\s*- \*\*(?:\d+|N)\. \[[\w.-]+#(?:\d+|N)\]\(url\) \[[^\]]+\]: ([^*]+):\*\*/;
const PIPELINE_ACT = /\b(?:parked|rode|rides|shipped|closed|flipped|filed|recorded|commented|labeled|reopened|passed)\b/i;

// Each line of a home that `bad` flags, as `file:line: text`.
const offending = (bad) => HOMES.flatMap(({ rel, first, lines }) =>
  lines.map((line, i) => (bad(line) ? `${rel}:${first + i}: ${line.trim()}` : null)).filter(Boolean));

const indentOf = (line) => line.match(/^\s*/)[0].length;

// A bullet's bold lead: its number as written (`12` an item, `12.1` a question under item 12),
// whether a period follows the number, and whether the lead asks a question.
const leadOf = (line) => {
  const bold = line.match(/^\s*- \*\*([^*]+)\*\*/);
  const number = bold && bold[1].match(/^((?:\d+|N)(?:\.(?:\d+|M))?)(\.?) /);
  if (!number) return null;
  return { number: number[1], dotted: number[2] === '.', question: bold[1].trimEnd().endsWith('?') };
};

// The index of the bullet `lines[i]` sits under, or -1 at the top level or a fence's edge.
const parentOf = (lines, i) => {
  for (let j = i - 1; j >= 0; j--) {
    if (lines[j].trim().startsWith('```')) return -1;
    if (lines[j].trim() && indentOf(lines[j]) < indentOf(lines[i])) return /^\s*[-*+] /.test(lines[j]) ? j : -1;
  }
  return -1;
};

describe('docs: the item line and the question shape', () => {
  test('the interview\'s example nests a numbered question under its numbered subject and choice a. under that', () => {
    const { lines } = section('skills/interview/SKILL.md', 'How questions are asked');
    const subject = lines.findIndex((line) => /^\s*- \*\*\d+\. /.test(line));
    assert.ok(subject >= 0, 'the example has no numbered subject');
    const question = lines.findIndex((line, i) => i > subject && leadOf(line)?.question && parentOf(lines, i) === subject);
    assert.ok(question >= 0, 'the example has no numbered question under its subject');
    const choice = lines.findIndex((line, i) => i > question && /^\s*- (?:\*\*)?a\. /.test(line));
    assert.ok(choice >= 0, 'the example has no choice a. after its question');
    assert.ok(indentOf(lines[choice]) > indentOf(lines[question]), `choice a. sits beside its question: ${lines[choice].trim()}`);
    assert.ok(lines[choice].includes('(Recommended)'), `choice a. is not the (Recommended) one: ${lines[choice].trim()}`);
  });

  test('every question under a numbered item takes the item\'s number plus a sub-number, 1 up, no period after it', () => {
    const off = QUESTION_HOMES.flatMap(({ rel, first, lines }) => {
      const asked = new Map();
      return lines.flatMap((line, i) => {
        const lead = leadOf(line);
        const parent = lead?.question ? parentOf(lines, i) : -1;
        const item = parent >= 0 ? leadOf(lines[parent]) : null;
        if (!item || item.number.includes('.')) return [];
        asked.set(parent, (asked.get(parent) || 0) + 1);
        const right = [`${item.number}.${asked.get(parent)}`, `${item.number}.M`].includes(lead.number) && !lead.dotted;
        return right ? [] : [`${rel}:${first + i}: ${line.trim()} (under item ${item.number})`];
      });
    });
    assert.strictEqual(off.length, 0, `${off.length} questions off the N.M form:\n${off.join('\n')}`);
  });

  test('case 61: every question shown with lettered choices is one a plain yes answers: never open, never one thing or another, its choice a. never a no or a wait', () => {
    const shown = QUESTION_HOMES.flatMap(({ rel, first, lines }) => lines.flatMap((line, i) => {
      const choice = line.match(/^\s*- (?:\*\*)?a\. (.+)/);
      const parent = choice ? parentOf(lines, i) : -1;
      const question = parent >= 0 ? lines[parent].match(/^\s*- \*\*(?:[\dNM.]+ )?(.+\?)\*\*/) : null;
      return question ? [{ at: `${rel}:${first + parent}`, question: question[1], a: choice[1] }] : [];
    }));
    assert.ok(shown.length > 0, 'the homes show no question with lettered choices');
    const refuses = new RegExp(`^(?:no|${mods('asks').NOT_ASKED.join('|')})\\b`, 'i');
    const off = shown.filter(({ question, a }) => /^(?:which|what|where|when|who|why|how)\b/i.test(question)
      || /\bor\b/i.test(question)
      || refuses.test(a));
    assert.deepStrictEqual(off, []);
  });

  test('every line that opens as an issue line, fenced examples included, is the one issue-line form', () => {
    const off = offending((line) => ISSUE_OPENING.test(line) && !ISSUE_LINE.test(line));
    assert.strictEqual(off.length, 0, `${off.length} issue lines off the form:\n${off.join('\n')}`);
  });

  test('no issue link in the homes lacks its repo word', () => {
    const off = offending((line) => BARE_LINK.test(line));
    assert.strictEqual(off.length, 0, `${off.length} lines link an issue as #N:\n${off.join('\n')}`);
  });

  test('no issue line\'s short summary names a pipeline act done to the issue', () => {
    const off = offending((line) => PIPELINE_ACT.test(line.match(SHORT_SUMMARY)?.[1] ?? ''));
    assert.strictEqual(off.length, 0, `${off.length} issue lines name a pipeline act in the short summary:\n${off.join('\n')}`);
  });
});
