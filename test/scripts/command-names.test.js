// Command names parity: each command's verbs are read from COMMANDS (verbCommands,
// commandVerbs) and against each typed place that lists them: the help text, the
// verbs lines of AGENTS.md and workflow/README.md, its commands table, the batch
// verbs line of docs/hooks.md, and each verb's file. A gap line names the place.
const path = require('path');
const fs = require('fs');
const { describe, test, expect } = require('../lib/harness');

const REPO = path.join(__dirname, '..', '..');
const WORKFLOW_DIR = path.join(REPO, 'workflow');
const { verbCommands, commandVerbs } = require(path.join(WORKFLOW_DIR, 'workkit', 'command-list.js'));
const { SUB_FILES } = require(path.join(WORKFLOW_DIR, 'workkit', 'verbs.js'));
const { HELP } = require(path.join(WORKFLOW_DIR, 'workkit', 'help.js'));

const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

// The tree's typed texts, each read as it stands.
const TREE = {
  help: HELP, agents: read('AGENTS.md'), readme: read('workflow/README.md'), hooks: read('docs/hooks.md'),
};

const AGENTS_MARKER = 'the verbs with subcommands, each running';
const README_MARKER = '- And: `';
const HOOKS_MARKER = '- **The verbs** are ';
const ONE_COMMAND = '## The one command';
const BATCH_SECTION = '### `workflow:batch`';

// batch's verbs, typed here so a gap case's list is the case's own.
const BATCH = ['show', 'add', 'remove', 'fill', 'move', 'go'];
const DANCE = [...BATCH, 'dance'];
const NO_GO = BATCH.filter((verb) => verb !== 'go');

/**
 * The one line of `text` holding `marker` as `{ line }`, else the gap line naming none or several as `{ gap }`.
 * A bullet's marker (`- ...`) is held only at the start of a line, after its indent.
 */
const lineHolding = (text, marker, file) => {
  const holds = marker.startsWith('- ') ? (l) => l.trimStart().startsWith(marker) : (l) => l.includes(marker);
  const held = text.split('\n').filter(holds);
  if (held.length === 1) return { line: held[0] };
  return { gap: held.length === 0 ? `${file}: no line holds "${marker}"` : `${file}: ${held.length} lines hold "${marker}"` };
};

/** The text from the line that starts `heading` to the next heading of its level or higher; '' with no such line. */
const section = (text, heading) => {
  const lines = text.split('\n');
  const level = heading.match(/^#+/)[0].length;
  const start = lines.findIndex((l) => l.startsWith(heading));
  if (start < 0) return '';
  const next = lines.findIndex((l, i) => i > start && /^#+ /.test(l) && l.match(/^#+/)[0].length <= level);
  return lines.slice(start, next < 0 ? lines.length : next).join('\n');
};

/** The verbs of `command` the help text names: each line `  <command> <verb>`. */
const helpVerbs = (help, command) => [...help.matchAll(new RegExp(`^  ${command} ([a-z]+)\\b`, 'gm'))].map((m) => m[1]);

/** The verbs of the `` `<command> <verb>|<verb>` `` group on a verbs line. */
const pipeVerbs = (line, command) => {
  const group = line.match(new RegExp(`\`${command} ([^\`]+)\``));
  return group ? group[1].split('|').map((verb) => verb.trim()) : [];
};

/** The verbs of the one table row for `command`: the first word of each span of its first cell, as `{ named }`, else `{ gap }`. */
const tableVerbs = (text, command) => {
  const lead = `workkit ${command} `;
  const rows = text.split('\n').filter((l) => l.startsWith(`| \`${lead}`));
  if (rows.length !== 1) return { gap: `workflow/README.md commands table: ${rows.length === 0 ? 'no row' : `${rows.length} rows`} for ${command}` };
  const cell = rows[0].slice(0, rows[0].indexOf(' | ', 1));
  const spans = [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  spans[0] = spans[0].slice(lead.length);
  return { named: spans.map((span) => span.split(' ')[0]) };
};

/** The verbs docs/hooks.md's batch section names on its verbs line, as `{ named }`, else `{ gap }`. */
const hooksVerbs = (text) => {
  const held = lineHolding(text, HOOKS_MARKER, 'docs/hooks.md');
  if (held.gap) return held;
  const spans = [...held.line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  spans[0] = spans[0].slice('workkit batch '.length);
  return { named: spans };
};

/** The path under workflow/ that `<command> <verb>` runs. */
const verbFile = (command, verb, subFiles) => subFiles[`${command} ${verb}`] || `${command}/${verb}.js`;

/** No line when `listed` and `named` hold the same verbs, else a line for each way they differ. */
const gaps = (place, command, listed, named) => {
  const lacks = listed.filter((verb) => !named.includes(verb)).sort();
  const extra = named.filter((verb) => !listed.includes(verb)).sort();
  return [
    ...(lacks.length > 0 ? [`${place}: lacks ${command} ${lacks.join(', ')}`] : []),
    ...(extra.length > 0 ? [`${place}: names ${command} ${extra.join(', ')}, which COMMANDS does not`] : []),
  ];
};

/** A reader's gap, else the gap lines of what it read. */
const checked = (place, command, listed, read) => (read.gap ? [read.gap] : gaps(place, command, listed, read.named));

/** The verbs line of `file` read for `command`, as `{ named }`, else `{ gap }`. */
const pipeRead = (text, marker, file, command) => {
  const held = lineHolding(text, marker, file);
  return held.gap ? held : { named: pipeVerbs(held.line, command) };
};

// Each place's check: its gap lines for `command` and its `listed` verbs over the texts `t`.
const PLACES = {
  help: (t, command, listed) => gaps('workflow/workkit/help.js HELP', command, listed, helpVerbs(t.help, command)),
  agents: (t, command, listed) => checked('AGENTS.md verbs line', command, listed, pipeRead(t.agents, AGENTS_MARKER, 'AGENTS.md', command)),
  readmeLine: (t, command, listed) => checked('workflow/README.md verbs line', command, listed, pipeRead(t.readme, README_MARKER, 'workflow/README.md', command)),
  table: (t, command, listed) => checked('workflow/README.md commands table', command, listed, tableVerbs(section(t.readme, ONE_COMMAND), command)),
  hooks: (t, command, listed) => checked('docs/hooks.md workflow:batch verbs line', command, listed, hooksVerbs(section(t.hooks, BATCH_SECTION))),
};

/** The file check: a line for each listed verb with no file. */
const fileGaps = (command, listed, subFiles) => listed
  .filter((verb) => !fs.existsSync(path.join(WORKFLOW_DIR, verbFile(command, verb, subFiles))))
  .map((verb) => `workflow/${verbFile(command, verb, subFiles)}: no file for ${command} ${verb}`);

describe('command names: each typed place against COMMANDS', () => {
  test('the tree: every command with verbs is named whole in the help text, each doc place and its files, with no gap line', () => {
    const commands = verbCommands();
    expect(commands.length > 0, 'COMMANDS names a command with verbs').toBeTruthy();
    // The docs/hooks.md line lists batch's verbs alone.
    const found = commands.flatMap((command) => [
      ...Object.entries(PLACES)
        .filter(([place]) => place !== 'hooks' || command === 'batch')
        .flatMap(([, check]) => check(TREE, command, commandVerbs(command))),
      ...fileGaps(command, commandVerbs(command), SUB_FILES),
    ]);
    expect(found.join('\n'), 'the gap lines of the tree').toBe('');
  });

  test('batch with dance added: the help text lacks it', () => {
    expect(PLACES.help(TREE, 'batch', DANCE)).toEqual(['workflow/workkit/help.js HELP: lacks batch dance']);
  });

  test('batch with dance added: the AGENTS.md verbs line lacks it', () => {
    expect(PLACES.agents(TREE, 'batch', DANCE)).toEqual(['AGENTS.md verbs line: lacks batch dance']);
  });

  test('batch with dance added: the workflow/README.md verbs line lacks it', () => {
    expect(PLACES.readmeLine(TREE, 'batch', DANCE)).toEqual(['workflow/README.md verbs line: lacks batch dance']);
  });

  test('batch with dance added: the workflow/README.md commands table lacks it', () => {
    expect(PLACES.table(TREE, 'batch', DANCE)).toEqual(['workflow/README.md commands table: lacks batch dance']);
  });

  test('batch with dance added: the docs/hooks.md verbs line lacks it', () => {
    expect(PLACES.hooks(TREE, 'batch', DANCE)).toEqual(['docs/hooks.md workflow:batch verbs line: lacks batch dance']);
  });

  test('batch with dance added: the file check names the file that is not there', () => {
    expect(fileGaps('batch', DANCE, SUB_FILES)).toEqual(['workflow/batch/dance.js: no file for batch dance']);
  });

  test('batch with go taken out: each of the five places names go, which COMMANDS does not, and the file check gives no line', () => {
    const found = Object.values(PLACES).flatMap((check) => check(TREE, 'batch', NO_GO));
    expect(found).toEqual([
      'workflow/workkit/help.js HELP: names batch go, which COMMANDS does not',
      'AGENTS.md verbs line: names batch go, which COMMANDS does not',
      'workflow/README.md verbs line: names batch go, which COMMANDS does not',
      'workflow/README.md commands table: names batch go, which COMMANDS does not',
      'docs/hooks.md workflow:batch verbs line: names batch go, which COMMANDS does not',
    ]);
    expect(fileGaps('batch', NO_GO, SUB_FILES), 'the file check').toEqual([]);
  });

  test('public\'s row, whose cell holds an escaped pipe, reads intake, mirror and close from the one row', () => {
    expect(tableVerbs(section(TREE.readme, ONE_COMMAND), 'public')).toEqual({ named: ['intake', 'mirror', 'close'] });
  });

  test('checkpoint safe: SUB_FILES points the file check at checkpoint/mark.js, and with no entry it names checkpoint/safe.js', () => {
    expect(verbFile('checkpoint', 'safe', SUB_FILES), 'the file SUB_FILES names').toBe('checkpoint/mark.js');
    expect(fileGaps('checkpoint', ['safe'], SUB_FILES), 'with SUB_FILES').toEqual([]);
    expect(fileGaps('checkpoint', ['safe'], {}), 'with no entry').toEqual(['workflow/checkpoint/safe.js: no file for checkpoint safe']);
  });

  test('an AGENTS.md with its verbs line taken out, or held twice: the check names the file and the marker', () => {
    const lines = TREE.agents.split('\n');
    const without = lines.filter((l) => !l.includes(AGENTS_MARKER)).join('\n');
    const twice = lines.flatMap((l) => (l.includes(AGENTS_MARKER) ? [l, l] : [l])).join('\n');
    expect(PLACES.agents({ ...TREE, agents: without }, 'batch', BATCH), 'taken out')
      .toEqual(['AGENTS.md: no line holds "the verbs with subcommands, each running"']);
    expect(PLACES.agents({ ...TREE, agents: twice }, 'batch', BATCH), 'held twice')
      .toEqual(['AGENTS.md: 2 lines hold "the verbs with subcommands, each running"']);
  });

  test('a workflow/README.md that also quotes "- And: `" mid-line still reads its verbs line, with no gap line', () => {
    const quoted = `${TREE.readme}\n- The verbs line is the one that starts - And: \`batch show\`, never one quoting it.\n`;
    expect(PLACES.readmeLine({ ...TREE, readme: quoted }, 'batch', BATCH)).toEqual([]);
  });

  test('a workflow/README.md with the batch row of its commands table taken out: the check names no row for batch', () => {
    const without = TREE.readme.split('\n').filter((l) => !l.startsWith('| `workkit batch ')).join('\n');
    expect(without !== TREE.readme, 'the batch row was taken out').toBeTruthy();
    expect(PLACES.table({ ...TREE, readme: without }, 'batch', BATCH)).toEqual(['workflow/README.md commands table: no row for batch']);
  });
});
