// Tests for `workkit setup --cloud-tests`: the walkthrough to the task a person makes on claude.ai, whose address and token it
// keeps in ~/.workkit/cloud/test-task.json. Each run is a scratch machine with a private home repo, gh, the browser opener and
// the clipboard stand-ins, and claude.ai a stand-in for `fetch` (claudeAi), so no request leaves the machine. The answers are on
// stdin in the order they are asked (TASK_THERE, NO_TASK). The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const { IS_WINDOWS, RUN_JS, joinPath, jsPath } = require('../../lib/platform');
const { fmtCalls } = require('../../lib/argv-log');
const { makeGhStub, ghCalls } = require('../../lib/gh-stub');
const { atTerminal, NO_TERMINAL } = require('../../lib/terminal');
const { writeAt } = require('../../lib/git-repo');
const { kitWith } = require('../../lib/cloud-world');
const {
  CLI, HOME, mkWorld, runCli, inNode, seedSettings, lines,
} = require('./helpers');

// The shape claude.ai gives a task's address, and a made-up token no line of the kit's shares six letters with.
const ADDRESS = 'https://api.anthropic.com/v1/claude_code/routines/trig_01FAKEfakeFAKEfake/fire';
const TOKEN = 'FAKEqx7rk2zp9lm4vt8wn3ys6hb1jd5gf0';
const TASKS = 'https://claude.ai/code/routines';

// The answers up to the address: the page opened, the task that is there and switched on; or none there, its text copied and the task made.
const TASK_THERE = ['', 'y', ''];
const NO_TASK = ['', 'n', '', ''];

/**
 * claude.ai as the kit's own process meets it: `fetch` replaced before the kit loads, its requests kept outside the machine's folders.
 * @param {number[]} answers the status of each start in turn, the last one repeating; 0 for no network
 * @returns {{NODE_OPTIONS: string, asked: function(): object[]}}
 */
const claudeAi = (answers) => {
  const dir = mkTmp('claude-ai-');
  const [log, file] = [path.join(dir, 'asked.jsonl'), path.join(dir, 'fetch.js')];
  const asked = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  fs.writeFileSync(file, [
    "const fs = require('fs');",
    `const [log, answers] = ${JSON.stringify([log, answers])};`,
    'globalThis.fetch = async (url, { headers, body }) => {',
    "  const past = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\\n').length : 0;",
    '  fs.appendFileSync(log, `${JSON.stringify({ url, auth: headers.Authorization, ...JSON.parse(body) })}\\n`);',
    '  const status = answers[Math.min(past, answers.length - 1)];',
    "  if (status === 0) throw new TypeError('fetch failed');",
    "  return Response.json(status === 200 ? { claude_code_session_id: 'cse_01FAKE' } : {}, { status });",
    '};',
  ].join('\n'));
  return { NODE_OPTIONS: `--require ${jsPath(file)}`, asked };
};

/** A machine whose machine folder is its home's `.workkit`, its home repo named and private unless said, with no task file yet. */
const mkMachine = ({ isPrivate = true, answers = [200], clipboard = true } = {}) => {
  const made = mkWorld({ clipboard });
  const workflowHome = path.join(made.home, '.workkit');
  const gh = makeGhStub({ api: { [`GET repos/${HOME}`]: { body: { full_name: HOME, private: isPrivate, visibility: isPrivate ? 'private' : 'public' } } } });
  const { NODE_OPTIONS, asked: starts } = claudeAi(answers);
  const world = {
    ...made, workflowHome, gh, starts, env: { ...made.env, PATH: joinPath(gh.binDir, made.env.PATH), WORKKIT_USER_DIR: workflowHome, NODE_OPTIONS },
  };
  seedSettings(world, { repo: HOME, publish: false, url: null });
  return world;
};

const taskFile = (world) => path.join(world.workflowHome, 'cloud', 'test-task.json');
const keptTask = (world) => (fs.existsSync(taskFile(world)) ? JSON.parse(fs.readFileSync(taskFile(world), 'utf8')) : null);
const settingsOf = (world) => JSON.parse(fs.readFileSync(path.join(world.workflowHome, 'settings.json'), 'utf8'));

/** `setup --cloud-tests` as a terminal starts it, its stdin the answers, one a line; no answer at all is a closed stdin. */
const asked = (world, ...answers) => inNode(world, {
  file: 'workkit/setup.js', fn: 'setup', args: ['--cloud-tests'], kit: { interactive: true }, input: answers.map((answer) => `${answer}\n`).join(''),
});

/** Every file below `dir` that holds `text`, by its path from there. */
const holding = (dir, text) => fs.readdirSync(dir, { recursive: true }).map(String)
  .filter((rel) => fs.statSync(path.join(dir, rel), { throwIfNoEntry: false })?.isFile() && fs.readFileSync(path.join(dir, rel), 'utf8').includes(text));

/** The pages the machine's browser was handed, in order. */
const pagesOf = (world) => world.openerCalls().map((call) => call.at(-1));

/** Where each of <words> first stands in <said>, all there and in this order. */
const assertInOrder = (said, words) => {
  const at = words.map((word) => said.indexOf(word));
  assert.ok(at.every((place, i) => place >= 0 && (i === 0 || place > at[i - 1])), `${words.join(' | ')}, each after the one before, got: ${said}`);
};

/** The terminal's answers with the task there, `token` what is typed at its question. */
const typed = (token) => [
  ['Press Enter[^\\r\\n]*\\.\\.\\. $', ''], ['\\[y/N\\] $', 'y'], ['Fire URL[^\\r\\n]*: $', ADDRESS],
  ['token[^\\r\\n]*: $', token], ['\\[Y/n\\] $', 'n'],
];

/** Each part of the token six letters long that `text` holds. */
const partsIn = (text) => Array.from({ length: TOKEN.length - 5 }, (_, at) => TOKEN.slice(at, at + 6)).filter((part) => text.includes(part));

// The command started on this terminal and outlived, then a line saying how it ended and which of the terminal's two
// typing modes are on: a line shown as it is typed (echo), and handed over whole (icanon).
const OUTLIVES = [
  `const { spawnSync } = require(${JSON.stringify(RUN_JS)});`,
  "process.on('SIGINT', () => {});",
  `const { status, signal } = spawnSync(process.execPath, [${JSON.stringify(CLI)}, 'setup', '--cloud-tests'], { stdio: 'inherit' });`,
  "const modes = spawnSync('stty', ['-a'], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' }).stdout.split(/[\\s;]+/);",
  "console.log(`\\nafter: ${JSON.stringify({ end: signal ?? status, on: ['echo', 'icanon'].filter((mode) => modes.includes(mode)) })}`);",
].join('\n');

describe('workkit setup --cloud-tests', () => {
  test('a task that is there: each step in its turn, the task started once, its file for this user alone, no line says the token; a second call is one skip line', async (t) => {
    const world = mkMachine();
    const first = asked(world, ...TASK_THERE, ADDRESS, TOKEN);
    assert.strictEqual(first.code, 0, `exit 0, got: ${first.said}`);
    assertInOrder(first.out, ['Step 1 of 5', 'Step 2 of 5', 'the switch', 'Step 3 of 5', 'Fire URL', 'Step 4 of 5', 'Generate token', 'Step 5 of 5', 'cloud tests: ']);
    assert.deepStrictEqual([pagesOf(world), world.clipboard()], [[TASKS], undefined], 'the tasks page alone opens, and nothing is copied');
    assert.deepStrictEqual(world.starts(), [{ url: ADDRESS, auth: `Bearer ${TOKEN}`, text: 'check' }], 'one start, of no run');
    const text = fs.readFileSync(taskFile(world), 'utf8');
    assert.deepStrictEqual(JSON.parse(text), { url: ADDRESS, token: TOKEN }, 'the task file');
    await t.test('the file and its folder are this user\'s alone', { skip: IS_WINDOWS && 'Windows keeps no POSIX file mode' }, () => {
      const modes = [taskFile(world), path.dirname(taskFile(world))].map((file) => (fs.statSync(file).mode & 0o777).toString(8));
      assert.deepStrictEqual(modes, ['600', '700']);
    });
    const handed = `${first.said}${fmtCalls(world.openerCalls())}${fmtCalls(ghCalls(world.gh))}`;
    assert.ok(!handed.includes(TOKEN), `no line and no program's argument holds the token, got: ${handed}`);
    assert.deepStrictEqual(holding(world.root, TOKEN).filter((rel) => path.basename(rel) !== 'inNode-stdin'), [path.relative(world.root, taskFile(world))], 'and no other file does');

    const second = asked(world);
    assert.strictEqual(second.code, 0, `a second call: exit 0, got: ${second.said}`);
    assert.strictEqual(lines(second.said).filter((line) => line.startsWith('· ')).length, 1, `one skip line, got: ${second.said}`);
    assert.ok(!second.said.includes('Step 1') && pagesOf(world).length === 1 && world.starts().length === 1, `nothing asked, opened or started again, got: ${second.said}`);
    assert.strictEqual(fs.readFileSync(taskFile(world), 'utf8'), text, 'the file as it was');
  });

  test('no task yet: its text is on the clipboard before the line that says to paste it, and the home repo and the end of the form come after', () => {
    const world = mkMachine();
    const { code, said, out } = asked(world, ...NO_TASK, ADDRESS, TOKEN);
    assert.deepStrictEqual([code, keptTask(world)], [0, { url: ADDRESS, token: TOKEN }], said);
    assertInOrder(out, ['New task', 'clipboard', 'Paste it', HOME, 'Create', 'Step 3 of 5']);
    assert.match(world.clipboard(), /^Run one program and nothing else\.[^]*kit\/workflow\/cloud\/session\.js[^]*echo over$/, 'the whole prompt');
    assert.ok(!said.includes('Run one program'), `and not on the terminal too, got: ${said}`);
  });

  test('no clipboard here: the text stands on the terminal whole, to copy by hand', () => {
    const [world, copied] = [mkMachine({ clipboard: false }), mkMachine()];
    asked(copied, ...NO_TASK);
    const { code, said, out } = asked(world, ...NO_TASK, ADDRESS, TOKEN);
    assert.strictEqual(code, 0, said);
    assert.ok(out.includes(`\n${copied.clipboard()}\n`), `each line of it as it is, got: ${said}`);
  });

  describe('what the one start answers decides', () => {
    const [OTHER_ADDRESS, OTHER_TOKEN] = [ADDRESS.replace('01FAKE', '02FAKE'), 'FAKEother'];
    const RUNS = {
      'a 401: the address and the token are asked again, and the pair that starts is kept': {
        answers: [401, 200], then: [OTHER_ADDRESS, OTHER_TOKEN], kept: { url: OTHER_ADDRESS, token: OTHER_TOKEN }, starts: 2,
      },
      'a 400, a task that is off: the switch is named, and after an Enter it is started again': {
        answers: [400, 200], then: [''], kept: { url: ADDRESS, token: TOKEN }, starts: 2, says: 'switched off',
      },
      'a 400 each time: kept, with the switch named at the end': {
        answers: [400], then: ['', '', ''], kept: { url: ADDRESS, token: TOKEN }, starts: 3, says: 'a paused one answers so',
      },
      'a 500: kept, with a line that says so': { answers: [500], kept: { url: ADDRESS, token: TOKEN }, starts: 1, says: 'got a 500' },
      'no network: kept, with a line that says so': { answers: [0], kept: { url: ADDRESS, token: TOKEN }, starts: 1, says: 'could not reach' },
      'a 401 each time: nothing is written, exit 1': {
        answers: [401], then: [ADDRESS, TOKEN, ADDRESS, TOKEN], code: 1, kept: null, starts: 3, says: 'nothing was written',
      },
    };
    for (const [what, {
      answers, then = [], code = 0, kept, starts, says = '',
    }] of Object.entries(RUNS)) {
      test(what, () => {
        const world = mkMachine({ answers });
        const res = asked(world, ...TASK_THERE, ADDRESS, TOKEN, ...then);
        assert.deepStrictEqual([res.code, keptTask(world), world.starts().length], [code, kept, starts], res.said);
        assert.ok(res.said.includes(says) && !res.said.includes(TOKEN), `${says} is said and the token is not, got: ${res.said}`);
      });
    }
  });

  test('case 58: on `never` it asks last whether long runs go there while the computer is busy, and those of over 20 minutes at any time: a yes is written beside the other settings, a no is not, and a `when` that is set is no question', () => {
    const [yes, no, set] = [mkMachine(), mkMachine(), mkMachine()];
    const before = settingsOf(yes);
    const cloud = { cloud: { when: 'always', parts: 4 } };
    writeAt(set.workflowHome, 'settings.json', `${JSON.stringify({ ...before, tests: cloud })}\n`);
    const [said, unsaid, held] = [[yes, ''], [no, 'n'], [set, '']].map(([world, answer]) => asked(world, ...TASK_THERE, ADDRESS, TOKEN, answer));
    assert.deepStrictEqual([said.code, settingsOf(yes)], [0, { ...before, tests: { cloud: { when: 'busy' } } }], said.said);
    assert.ok(said.said.includes('tests.cloud.when is busy'), said.said);
    assert.deepStrictEqual([unsaid.code, settingsOf(no)], [0, before], unsaid.said);
    assert.ok(unsaid.said.includes('tests.cloud.when is never'), unsaid.said);
    assert.deepStrictEqual([held.code, settingsOf(set).tests], [0, cloud], held.said);
    const question = lines(said.said).find((line) => line.includes('[Y/n]')) ?? '';
    assert.deepStrictEqual(['computer is busy', 'over 20 minutes at any time'].filter((fact) => !question.includes(fact)), [], `both halves of what a yes sends, got: ${said.said}`);
    assert.ok(!held.said.includes('[Y/n]'), held.said);
  });

  test('the same at a real terminal, through the command: no part of the token shows there, and its log is written and holds none', { skip: NO_TERMINAL }, () => {
    const world = mkMachine();
    const { status, stdout } = atTerminal(CLI, ['setup', '--cloud-tests'], { cwd: world.root, env: world.env, answers: typed(TOKEN) });
    assert.strictEqual(status, 0, `exit 0, said: ${stdout}`);
    assert.deepStrictEqual(keptTask(world), { url: ADDRESS, token: TOKEN }, 'both answers reached the file');
    assert.ok(fs.existsSync(path.join(world.workflowHome, 'logs', 'setup.log')), 'setup.log is written');
    assert.deepStrictEqual(holding(world.root, TOKEN), [path.relative(world.root, taskFile(world))], 'the task file alone holds the token');
    assert.deepStrictEqual(partsIn(stdout), [], `the terminal shows no part of the token, its own echo included, said: ${stdout}`);
  });

  test('Ctrl+C at the token\'s question: nothing is written, the command ends as interrupted, and the terminal shows what is typed again', { skip: NO_TERMINAL }, () => {
    const world = mkMachine();
    const outlives = path.join(world.root, 'outlives.js');
    fs.writeFileSync(outlives, OUTLIVES);
    const { status, stdout } = atTerminal(outlives, [], { cwd: world.root, env: world.env, answers: typed('\\003') });
    const after = stdout.split(/\r?\n/).find((line) => line.startsWith('after: '));
    assert.ok(status === 0 && after, `the command was outlived, said: ${stdout}`);
    const { end, on } = JSON.parse(after.slice('after: '.length));
    // An interrupt's own end: a Ctrl+C read as part of the token would end 1, refused as none.
    assert.ok(['SIGINT', 130].includes(end), `ended by the interrupt, got ${end}, said: ${stdout}`);
    assert.deepStrictEqual(on, ['echo', 'icanon'], `the terminal as it was, said: ${stdout}`);
    assert.strictEqual(fs.existsSync(path.dirname(taskFile(world))), false, 'nothing written');
  });

  test('a wrong address or no token is asked again; three of them, a closed stdin, or a home repo GitHub calls public: nothing is started or written', () => {
    const elsewhere = {
      'another host': ADDRESS.replace('api.anthropic.com', 'example.invalid'),
      'a host that begins alike': ADDRESS.replace('api.anthropic.com', 'api.anthropic.com.example.invalid'),
      'a user before another host': ADDRESS.replace('api.anthropic.com', 'api.anthropic.com@example.invalid'),
      'no TLS': ADDRESS.replace('https:', 'http:'),
      'another path': 'https://api.anthropic.com/v1/messages',
      'an empty line': '',
    };
    const again = mkMachine();
    const { code: ended, said: heard } = asked(again, ...TASK_THERE, elsewhere['another host'], '', ADDRESS, 'two words', TOKEN);
    assert.deepStrictEqual([ended, keptTask(again)], [0, { url: ADDRESS, token: TOKEN }], heard);

    const thrice = (answer) => [answer, answer, answer];
    const runs = {
      'no token': [...TASK_THERE, ADDRESS, ...thrice('')],
      'a token of two words': [...TASK_THERE, ADDRESS, ...thrice('two words')],
      'a closed stdin': [],
      ...Object.fromEntries(Object.entries(elsewhere).map(([name, address]) => [name, [...TASK_THERE, ...thrice(address), ADDRESS, TOKEN]])),
      'a public home repo': [...TASK_THERE, ADDRESS, TOKEN],
    };
    const [closed, open] = [mkMachine(), mkMachine({ isPrivate: false })];
    for (const [name, answers] of Object.entries(runs)) {
      const [world, ...reached] = name === 'a public home repo' ? [open, `${HOME} is public`, 'make it private on GitHub'] : [closed, 'nothing was written'];
      const { code, said } = asked(world, ...answers);
      assert.ok(code !== 0 && reached.every((words) => said.includes(words)), `${name}: refused where ${reached.join(' and ')} is said, exit ${code}, got: ${said}`);
      assert.ok(!said.includes('setup --home'), `${name}: the home repo there is, so no step that makes one is named, got: ${said}`);
      assert.strictEqual(fs.existsSync(path.dirname(taskFile(world))), false, `${name}: nothing written, got: ${said}`);
      assert.ok(!said.includes(TOKEN), `${name}: no line holds the token, got: ${said}`);
    }
    assert.deepStrictEqual([closed.starts(), open.starts(), pagesOf(open)], [[], [], []], 'no task was started, and with a public home repo no page opens');
  });

  test('a folder nobody can write the file in: one line says that nothing was written, exit 1, no stack', () => {
    const world = mkMachine();
    writeAt(world.workflowHome, 'cloud', 'a file where the folder goes\n');
    const { code, said } = asked(world, ...TASK_THERE, ADDRESS, TOKEN);
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.strictEqual(lines(said).filter((line) => line.includes('so nothing was written')).length, 1, `one line, got: ${said}`);
    assert.ok(!/^\s+at /m.test(said) && !said.includes(TOKEN), `no stack and no token, got: ${said}`);
  });

  describe('a kept file that does not fit: one line says how to mend it, exit 1, and no step starts, so the file stands', () => {
    const KEPT = {
      'no task in it': { text: '{}', says: 'remove it, then' },
      'open to others': { text: JSON.stringify({ url: ADDRESS, token: TOKEN }), mode: 0o644, says: 'chmod 600', skip: IS_WINDOWS && 'Windows keeps no POSIX file mode' },
    };
    for (const [name, { text, mode = 0o600, says, skip = false }] of Object.entries(KEPT)) {
      test(name, { skip }, () => {
        const world = mkMachine();
        writeAt(world.workflowHome, 'cloud/test-task.json', text);
        fs.chmodSync(taskFile(world), mode);
        const { code, said } = asked(world, ...TASK_THERE, ADDRESS, TOKEN);
        assert.deepStrictEqual([code, lines(said).filter((line) => line.includes(says)).length, said.includes('Step 1')], [1, 1, false], said);
        assert.deepStrictEqual([fs.readFileSync(taskFile(world), 'utf8'), pagesOf(world)], [text, []], 'the file as it was');
      });
    }
  });

  test('a cloud whose setup needs nobody: it runs with no terminal, asks nothing, and a second call is one skip line', () => {
    const world = mkMachine();
    const kit = kitWith('alone', [
      "const fs = require('fs');",
      "const file = require('path').join(process.env.WORKKIT_USER_DIR, 'alone');",
      'module.exports = {',
      "  title: 'the machine', fault: async () => (fs.existsSync(file) ? null : 'no machine is made'), start: async () => [], startMs: 1,",
      "  kept: () => null, isByHand: false, setUp: async (home) => { fs.writeFileSync(file, ''); return `a machine is made for ${home}`; },",
      '};',
      '',
    ].join('\n'));
    writeAt(world.workflowHome, 'settings.json', `${JSON.stringify({ site: { repo: HOME }, tests: { cloud: { provider: 'alone' } } })}\n`);
    const setUp = () => inNode(world, {
      engine: path.join(kit, 'workflow'), file: 'workkit/setup.js', fn: 'setup', args: ['--cloud-tests'],
    });
    const [first, second] = [setUp(), setUp()];
    assert.ok(first.code === 0 && first.said.includes(`a machine is made for ${HOME}`), `made, got: ${first.code} ${first.said}`);
    assert.ok(second.code === 0 && lines(second.said).some((line) => line.startsWith('· ') && line.includes('the machine is set up')), `there already, got: ${second.code} ${second.said}`);
  });

  test('no terminal: one line names the command to run at one, no page opens, nothing is copied, started or written, exit 1', () => {
    const world = mkMachine();
    const { code, said } = runCli(world, ['setup', '--cloud-tests'], { input: [...TASK_THERE, ADDRESS, TOKEN, ''].join('\n') });
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.strictEqual(lines(said).filter((line) => line.includes('run `workkit setup --cloud-tests` at a terminal')).length, 1, said);
    assert.ok(!said.includes('Step 1'), said);
    assert.deepStrictEqual([world.openerCalls(), world.clipboard(), world.starts(), fs.existsSync(path.dirname(taskFile(world)))], [[], undefined, [], false], said);
  });
});
