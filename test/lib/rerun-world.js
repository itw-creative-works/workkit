// The world of an `npm test` that need not do all of its work again: a repo on the kit's runner in a Claude session,
// whose suites do what the case leaves for them in a folder beside the repo, so what one does is no part of the code
// and no part of the environment. Consumers: test/scripts/test-again.test.js and test-resume.test.js, and again.test.js
// (OPTED_IN, PRIVATE), which asks the same rules with no run.

const fs = require('fs');
const path = require('path');
const { SPAWN_TIMEOUT } = require('./harness');
const {
  NODE_DIR, SYSTEM_PATH, shellPath, jsPath, joinPath, spawnSync,
} = require('./platform');
const {
  mkWorld, testCall, linesOfBoth, wiredNpmEnv,
} = require('./script-shell');
const { workkitBin } = require('./workkit-bin');
const { suiteMarkerPath, suiteLockPath } = require('./suite-record');
const { OPT_IN_SHAPES } = require('./git-repo');
const { RUNNER, SUITE } = require('./runner-world');

/** The settings file that opts a repo in, as repoSeed's files. */
const OPTED_IN = { '.workkit/settings.json': OPT_IN_SHAPES.current };

/**
 * A test script for the package at <folder>: it writes what it was handed, its own pid, which becomes the runner's, and its
 * parent's, then runs the kit's runner on <args>, one suite at a time so the order is by name.
 */
const testScript = (folder, args = '') => `echo "${folder} $WORKKIT_TEST_DONE" >> "$WORKKIT_CASE_OUT/handed"; `
  + `echo $$ > "$WORKKIT_CASE_OUT/runner.pid"; echo $PPID > "$WORKKIT_CASE_OUT/body.pid"; exec node "${shellPath(RUNNER)}" --pool=1${args && ` ${args}`}`;

/**
 * A test script that calls the kit's runner once for each of <passes>, whatever the one before it exits, and exits 0 when
 * all were green. Each pass is its `state`, a word its suites find beside the repo, where git sees nothing of it, and `skip`,
 * the name of a file there that keeps it from starting.
 */
const passesScript = (passes) => [
  'echo "root $WORKKIT_TEST_DONE" >> "$WORKKIT_CASE_OUT/handed"',
  'RED=0',
  ...passes.map(({ state, skip }) => {
    const run = `echo ${state} > "$WORKKIT_CASE_OUT/state"; node "${shellPath(RUNNER)}" --pool=1 || RED=1`;
    return skip ? `if [ ! -e "$WORKKIT_CASE_OUT/${skip}" ]; then ${run}; fi` : run;
  }),
  'exit $RED',
].join('; ');

/**
 * A suite of one case that writes its name, with ` on <state>` where the test script left one, and whether the runner let
 * the variable through to it, then does what the world's `does` left it.
 */
const steeredSuite = (name) => SUITE(`
const fs = require('fs');
const out = (file) => require('path').join(process.env.WORKKIT_CASE_OUT, file);
test('the ${name} case', async (t) => {
  const state = fs.existsSync(out('state')) ? ' on ' + fs.readFileSync(out('state'), 'utf8').trim() : '';
  fs.appendFileSync(out('ran'), '${name}' + state + (process.env.WORKKIT_TEST_DONE ? ', handed the file' : '') + '\\n');
  if (fs.existsSync(out('${name}.js'))) await require(out('${name}.js'))(t);
});`);

/** A variable's value and an ignored root file's text, which a seal may hold as hashes alone. */
const PRIVATE = { value: 'a-value-for-nobody', text: 'a-text-for-nobody' };

// What a suite can be left to do, each the text of a function's body over `t`, `fs`, `assert`, `state` and `pidOf`.
/** Fail. */
const RED = "assert.fail('red as the case asked');";
/** Fail in the pass the script calls <word>. */
const redOn = (word) => `assert.notStrictEqual(state(), '${word}', 'red as the case asked');`;
/** Take the time a slow suite does. */
const TAKES_A_SECOND = 'await new Promise((done) => { setTimeout(done, 1000); });';
/** Write <text> to <file>. */
const writes = (file, text) => `fs.writeFileSync(${jsPath(file)}, ${JSON.stringify(text)});`;
/** Write another text to <file> and its own text back. */
const putsBack = (file) => `const was = fs.readFileSync(${jsPath(file)}, 'utf8'); fs.writeFileSync(${jsPath(file)}, '// between'); fs.writeFileSync(${jsPath(file)}, was);`;
/** Stop its run with TERM, as an end that was asked for does, the script shell and then the runner, and still be running when they are. */
const STOPS = "for (const file of ['body.pid', 'runner.pid']) process.kill(pidOf(file), 'SIGTERM'); setInterval(() => {}, 1000); await new Promise(() => {});";
/** End its runner with KILL. */
const KILLS = "process.kill(pidOf('runner.pid'), 'SIGKILL');";

/** A run's streams, for an assertion's message. */
const said = (res) => `got: ${res.code} ${res.out} ${res.err}`;

/**
 * A copy of <copy>'s repo (repoSeed) on a `machine` of its own, in a Claude session.
 * - `npm(args, vars, from)` and `workkit(args, vars, from)` are the two commands as typed in the repo, or in the folder
 *   <from>, on a machine whose npm names the script shell, <vars> over the session's environment.
 * - `call(words, vars, dir)` is `npm test -- <words>` in the package at <dir> with no npm run, as under a supervisor, so
 *   nothing of it is detached: the cheapest whole run. `detached` is the same as a person's, held by its own supervisor.
 * - Each answers the run with its `lines`; `ran`, the suites that ran, in order; `handed`, what each test script was
 *   handed, by its folder; `kept`, whether the file the root was handed is there after it; and `record`, the suite record then.
 * - `does(name, ...bodies)` leaves the suite <name> what to do from there on, nothing when none is given; `killsAll` is the
 *   body that ends a whole detached root run at once with KILL, its supervisor and its script shell before its runner.
 * - `write(rel, text)` writes a file of the repo; `out` is the folder beside it.
 */
const mkRerunWorld = (copy) => {
  const machine = mkWorld();
  const repo = copy();
  const out = path.join(machine.root, 'out');
  fs.mkdirSync(out);
  const marker = suiteMarkerPath(machine.workflowHome, repo);
  const session = { CLAUDECODE: '1', WORKKIT_CASE_OUT: out, PATH: joinPath(NODE_DIR, SYSTEM_PATH) };
  const wired = { ...wiredNpmEnv(machine), ...session, PATH: joinPath(workkitBin(), session.PATH) };
  const linesIn = (name) => {
    const file = path.join(out, name);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  };
  const fresh = (start) => {
    for (const name of ['ran', 'handed']) fs.rmSync(path.join(out, name), { force: true });
    const res = start();
    const handed = Object.fromEntries(linesIn('handed').map((line) => line.match(/^(\S+) (.*)$/).slice(1)));
    return {
      ...res,
      lines: linesOfBoth(res),
      ran: linesIn('ran'),
      handed,
      kept: fs.existsSync(handed.root || ''),
      record: fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : undefined,
    };
  };
  const typed = (program) => (args = ['test'], vars = {}, from = repo) => fresh(() => {
    const res = spawnSync(program, args, {
      cwd: from, env: { ...wired, ...vars }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
    });
    return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
  });
  const detached = (words = '', vars = {}, dir = '') => fresh(() => testCall(machine, path.join(repo, dir), words, { ...session, ...vars }));
  const lock = suiteLockPath(machine.workflowHome, repo);
  return {
    machine,
    repo,
    out,
    marker,
    // Its lock goes with it: the call that waits for the run asks after a supervisor whose lock stands every 5 s, else at once.
    killsAll: `process.kill(pidOf(${jsPath(path.join(lock, 'pid'))}), 'SIGKILL'); process.kill(pidOf('body.pid'), 'SIGKILL'); fs.rmSync(${jsPath(lock)}, { recursive: true }); ${KILLS}`,
    npm: typed('npm'),
    workkit: typed('workkit'),
    call: (words, vars, dir) => detached(words, { WORKKIT_SUPERVISED: '1', ...vars }, dir),
    detached,
    write: (rel, text) => {
      fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
      fs.writeFileSync(path.join(repo, rel), text);
    },
    does: (name, ...bodies) => fs.writeFileSync(path.join(out, `${name}.js`), [
      "const fs = require('fs');",
      "const assert = require('node:assert/strict');",
      "const beside = (file) => fs.readFileSync(require('path').resolve(__dirname, file), 'utf8').trim();",
      'const pidOf = (file) => Number(beside(file));',
      "const state = () => beside('state');",
      `module.exports = async (t) => { ${bodies.join('\n')} };`,
      '',
    ].join('\n')),
  };
};

module.exports = {
  OPTED_IN, PRIVATE, testScript, passesScript, steeredSuite,
  RED, redOn, TAKES_A_SECOND, writes, putsBack, STOPS, KILLS, said, mkRerunWorld,
};
