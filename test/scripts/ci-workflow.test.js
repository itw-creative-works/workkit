/* eslint-disable no-console */
// The kit's workflows: each parses, holds no plain value with a colon and no `run:` line
// but a program start; the caller's name and jobs, the kit running it as rendered; ci.yml's
// scope, suite and test jobs, the suite's steps in order; every kit script runs on the
// kit's own Node ("$WORKKIT_NODE"), the repo on its own. A run split over machines is ci-workflow-parts.test.js's.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('../lib/platform');
const assert = require('node:assert/strict');
const {
  describe, test, run, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  block, inlineValue, unquote, plainColonLines, runLines,
} = require('../lib/workflow-yaml');
const {
  childIndent, keysOf, needsOf, jobKey, parseSteps, nestedValue, jobNames, stepJobs, kitCalls,
} = require('../lib/workflow-jobs');
const { exprOf, valueIn } = require('../lib/workflow-expr');
const {
  CI, ciSteps, runOf, legsIn,
} = require('../lib/ci-run');
const { CALLER, kitCallerOn } = require('../lib/checks-template');
const { relSlashed } = require('../../workflow/lib/platform');

const ROOT = path.join(__dirname, '..', '..');
const KIT_WORKFLOWS = path.join(ROOT, '.github', 'workflows');
const KIT_ACTIONS = path.join(ROOT, '.github', 'actions');
const SCRIPTS = path.join(ROOT, '.github', 'scripts');
// The kit's own workflows and the workflow templates it installs into a repo.
const WORKFLOW_DIRS = [KIT_WORKFLOWS, path.join(ROOT, 'workflow', 'templates', 'github-workflows')];
// Every workflow, template and kit action file, as `{ rel, file }`, `rel` from the kit's root with `/`.
const workflowFiles = () => [...WORKFLOW_DIRS, ...fs.readdirSync(KIT_ACTIONS).map((d) => path.join(KIT_ACTIONS, d))]
  .flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.yml'))
    .map((f) => ({ rel: relSlashed(ROOT, path.join(dir, f)), file: path.join(dir, f) })));

// Ruby's YAML is the real parser the kit reads with, so no dependency ships for it.
const HAS_RUBY = spawnSync('ruby', ['-ryaml', '-e', ''], { timeout: SPAWN_TIMEOUT }).status === 0;
// Parses each file named for syntax alone, so an anchor or a date value passes,
// printing `<file>: <message>` for one YAML refuses.
const RUBY_PARSE = 'ARGV.each { |f| begin; YAML.parse_file(f); rescue => e; puts "#{f}: #{e.message.delete_prefix("(#{f}): ")}"; end }';

const isSetupNode = (step) => (step.uses || '').startsWith('actions/setup-node@');
// The kit's own Node: setup-node at lts/*.
const isKitNode = (step) => isSetupNode(step) && step.with['node-version'] === 'lts/*';
// The step that writes WORKKIT_NODE for the later steps: `ci-env.js node`.
const setsKitNode = (step) => kitCalls(step).some((c) => c.script === 'ci-env.js' && c.arg === 'node');
// A kit script started on the kit's Node by the variable ci-env.js wrote.
const onKitNode = (call) => call.starter === '$WORKKIT_NODE';

// The word a step's run line passes .github/scripts/ci-hooks.js, or null when it runs no such script.
const hooksEvent = (step) => (kitCalls(step).find((c) => c.script === 'ci-hooks.js') || { arg: null }).arg;

// Shell words that make a line logic rather than a program start.
const SHELL_WORDS = new Set(['if', 'then', 'elif', 'else', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac',
  'select', 'function', '{', '}', '(', ')', '!', '[[']);

// What makes one shell line more than one program start, each named: a shell word
// first, and outside quotes a `$(`, a backtick, a pipe, `&&`, `>>` or `;` (`$(` and
// the backtick inside double quotes too). A `${{ }}` expression is GitHub's, gone before the shell reads.
const lineFaults = (text) => {
  const line = text.replace(/\$\{\{.*?\}\}/g, 'X');
  const faults = [];
  const first = line.split(/\s+/)[0];
  if (SHELL_WORDS.has(first)) faults.push(`\`${first}\``);
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const two = line.slice(i, i + 2);
    if (quote === "'") {
      if (c === "'") quote = null;
    } else if (two === '$(' || c === '`') {
      faults.push(`\`${two === '$(' ? '$(' : '`'}\``);
    } else if (quote === '"') {
      if (c === '\\') i++;
      else if (c === '"') quote = null;
    } else if (c === '\\') {
      i++;
    } else if (c === "'" || c === '"') {
      quote = c;
    } else if (two === '&&' || two === '>>' || two === '||') {
      faults.push(`\`${two}\``);
      i++;
    } else if (c === '|' || c === ';') {
      faults.push(c === '|' ? 'a pipe' : '`;`');
    }
  }
  return [...new Set(faults)];
};

// Each `run:` line of `text` that is more than one program start, as `<rel>:<line>: <faults>: <text>`.
const runFaults = (rel, text) => runLines(text).flatMap(({ line, text: shell }) => {
  const faults = lineFaults(shell);
  return faults.length ? [`${rel}:${line}: ${faults.join(', ')}: ${shell}`] : [];
});

describe('workflows: a plain value holding a colon', () => {
  test('names a run line whose plain value holds `: `, and only that line', () => {
    const text = 'jobs:\n  a:\n    steps:\n      - name: x\n        run: echo "a release push: no suite"\n';
    assert.deepStrictEqual(plainColonLines(text), [5], 'lines named');
  });

  test('every kit workflow, installed workflow template and kit action is free of such a line', () => {
    const named = [];
    for (const { rel, file } of workflowFiles()) {
      const text = fs.readFileSync(file, 'utf8');
      const lines = text.split(/\r?\n/);
      for (const n of plainColonLines(text)) named.push(`${rel}:${n}: ${lines[n - 1].trim()}`);
    }
    assert.deepStrictEqual(named, [], 'lines YAML refuses');
  });
});

describe('workflows: a run: line starts one program', () => {
  test('names the file and each line holding an if, a $(, a pipe, a >>, an && or an ||, and only those', () => {
    const text = [
      'jobs:', //                                                              1
      '  a:', //                                                               2
      '    defaults:', //                                                      3
      '      run:', //                                                         4
      '        shell: bash', //                                                5
      '    steps:', //                                                         6
      '      - run: |', //                                                     7
      '          if [ -f package-lock.json ]; then', //                        8
      '            npm ci', //                                                 9
      '          fi', //                                                       10
      '      - run: echo "v=$(node x.js)" >> "$GITHUB_OUTPUT"', //             11
      '      - run: npm test | tee log', //                                    12
      '      - name: fine', //                                                 13
      '        run: |', //                                                     14
      '          git config --global user.name "checks"', //                   15
      '          node "$RUNNER_TEMP/kit/.github/scripts/ci-env.js" node', //   16
      "          echo 'a | b && c >> d'", //                                   17
      '      - run: test "$A" = x || exit 1', //                               18
      "      - run: 'node a.js && node b.js'", //                              19
      '      - run: exit 1', //                                                20
    ].join('\n');
    const named = runFaults('x.yml', text).map((f) => f.replace(/: .*$/, ''));
    assert.deepStrictEqual(named, ['x.yml:8', 'x.yml:10', 'x.yml:11', 'x.yml:12', 'x.yml:18', 'x.yml:19'], 'the lines named');
  });

  test('every kit workflow, installed workflow template and kit action holds program starts only', () => {
    const faults = workflowFiles().flatMap(({ rel, file }) => runFaults(rel, fs.readFileSync(file, 'utf8')));
    assert.deepStrictEqual(faults, [], 'run: lines holding shell logic');
  });
});

describe('workflows: a real YAML parse', () => {
  test('every kit workflow, installed workflow template and kit action parses as YAML', { skip: !HAS_RUBY && 'ruby with its YAML library does not run on this machine' }, () => {
    const files = workflowFiles().map(({ rel }) => rel);
    assert.ok(files.length > 0, 'workflow files to parse');
    const res = run('ruby', ['-ryaml', '-e', RUBY_PARSE, ...files], { cwd: ROOT });
    assert.strictEqual(res.status, 0, `ruby exit (${res.stderr.trim()})`);
    assert.deepStrictEqual(res.stdout.trim().split(/\r?\n/).filter(Boolean), [], 'files YAML refuses');
  });
});

describe('the caller every repo runs, the kit included', () => {
  test('the rendered caller is named workkit checks, its jobs checks, calling ci.yml@main, and release', () => {
    const lines = CALLER.split(/\r?\n/);
    const name = block(lines, 'name', 0);
    assert.ok(name, `a top-level name:, got: ${CALLER}`);
    assert.strictEqual(unquote(inlineValue(name)), 'workkit checks', 'the workflow\'s name');
    assert.deepStrictEqual(jobNames(lines), ['checks', 'release'], 'its jobs');
    const jobs = block(lines, 'jobs', 0);
    const checks = block(jobs, 'checks', childIndent(jobs));
    const uses = block(checks, 'uses', childIndent(checks));
    assert.ok(uses, `jobs.checks carries uses:, got: ${checks.join('\n')}`);
    assert.strictEqual(inlineValue(uses), 'itw-creative-works/workkit/.github/workflows/ci.yml@main', 'jobs.checks calls the kit\'s ci.yml at main');
  });

  test('the kit\'s .github/workflows holds workkit-checks.yml, byte for byte the caller rendered for the kit on main, and no checks.yml', () => {
    assert.strictEqual(fs.readFileSync(path.join(KIT_WORKFLOWS, 'workkit-checks.yml'), 'utf8'), kitCallerOn('main'), 'the kit runs the caller as the heal writes it for the kit');
    assert.strictEqual(fs.existsSync(path.join(KIT_WORKFLOWS, 'checks.yml')), false, 'and no suite of its own beside it');
  });

  test('the kit\'s .workkit/settings.json turns ci.windows on', () => {
    const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.workkit', 'settings.json'), 'utf8'));
    assert.strictEqual(settings.ci && settings.ci.windows, true, `ci.windows, got: ${JSON.stringify(settings.ci)}`);
  });
});

// What a run split over several machines adds to them is ci-workflow-parts.test.js's.
describe('ci.yml: the scope, suite, test and changelog jobs', () => {
  test('its jobs are scope, suite, times, test and changelog; suite needs scope, runs on its run answer, one leg on its system for each of its legs, a limit under GitHub\'s own of 6 hours, bash; case 14: no leg ends another\'s run by failing, and test needs scope and suite alone and always runs', () => {
    assert.deepStrictEqual(jobNames(fs.readFileSync(CI, 'utf8').split(/\r?\n/)).toSorted(), ['changelog', 'scope', 'suite', 'test', 'times'], 'ci.yml\'s jobs');
    const key = jobKey(CI);
    assert.deepStrictEqual(needsOf(key('suite', 'needs')), ['scope'], 'jobs.suite.needs');
    assert.strictEqual(exprOf(inlineValue(key('suite', 'if'))), "needs.scope.outputs.run == 'true'", 'jobs.suite.if');
    assert.strictEqual(nestedValue(CI, 'suite', 'strategy', 'fail-fast'), 'false', 'jobs.suite.strategy.fail-fast');
    const legs = legsIn('suite', runOf(['ubuntu-latest', 'windows-latest 1/2', 'windows-latest 2/2']));
    assert.deepStrictEqual(legs.map(({ system }) => system), ['ubuntu-latest', 'windows-latest', 'windows-latest'], 'the machine of each leg');
    assert.ok(Number(inlineValue(key('suite', 'timeout-minutes'))) < 360, 'jobs.suite.timeout-minutes');
    const defaults = key('suite', 'defaults');
    const runDefaults = block(defaults, 'run', childIndent(defaults));
    assert.ok(runDefaults, `jobs.suite.defaults carries run:, got: ${defaults.join('\n')}`);
    const shell = block(runDefaults, 'shell', childIndent(runDefaults));
    assert.ok(shell && inlineValue(shell) === 'bash', `jobs.suite.defaults.run.shell is bash, got: ${runDefaults.join('\n')}`);
    assert.deepStrictEqual(needsOf(key('test', 'needs')).toSorted(), ['scope', 'suite'], 'jobs.test.needs');
    assert.strictEqual(exprOf(inlineValue(key('test', 'if'))), 'always()', 'jobs.test.if');
  });

  test('the test job\'s one step exits 1 when the suite did not pass and the scope did not skip it', () => {
    const steps = ciSteps('test');
    assert.strictEqual(steps.length, 1, `one step, got: ${JSON.stringify(steps)}`);
    assert.strictEqual(exprOf(steps[0].if || ''), "needs.suite.result != 'success' && (needs.scope.result != 'success' || needs.scope.outputs.run != 'false')", 'its condition');
    assert.strictEqual(steps[0].run, 'exit 1', 'and it fails the job');
  });

  // Which flags the base ref picks is ci-changelog.js's, held in test/scripts/ci-changelog.test.js.
  test('the changelog job: its checkout keeps a merge commit\'s first parent, and a pull request\'s base reaches the step starting ci-changelog.js', () => {
    const steps = ciSteps('changelog');
    const checkout = steps.find((s) => (s.uses || '').startsWith('actions/checkout@'));
    assert.strictEqual(checkout && checkout.with['fetch-depth'], '2', `the checkout's fetch-depth, got: ${JSON.stringify(steps)}`);
    const lint = steps.find((s) => kitCalls(s).some((c) => c.script === 'ci-changelog.js'));
    assert.ok(lint, `a step starting ci-changelog.js, got: ${JSON.stringify(steps)}`);
    assert.strictEqual(exprOf(lint.env.WORKKIT_BASE_REF || ''), 'github.base_ref', 'its WORKKIT_BASE_REF');
  });

  test('the suite job: Configure git sets core.autocrlf false before the checkout, Long-form temp dir runs on Windows alone before the install, then Before install, Install, After install and Test, none gated on the scope answer', () => {
    const steps = ciSteps('suite');
    const names = JSON.stringify(steps.map((s) => s.name || s.uses));
    const configure = steps.findIndex((s) => s.name === 'Configure git');
    const checkout = steps.findIndex((s) => (s.uses || '').startsWith('actions/checkout@'));
    assert.ok(configure >= 0 && checkout > configure, `Configure git (step ${configure}) before the checkout (step ${checkout}), got: ${names}`);
    assert.ok((steps[configure].run || '').split('\n').includes('git config --global core.autocrlf false'), `Configure git turns autocrlf off, got: ${steps[configure].run}`);
    const temp = steps.findIndex((s) => s.name === 'Long-form temp dir');
    assert.ok(temp >= 0 && kitCalls(steps[temp]).some((c) => c.script === 'ci-env.js' && c.arg === 'temp'), `Long-form temp dir runs ci-env.js temp, got: ${names}`);
    assert.match(exprOf(steps[temp].if || ''), /windows/i, 'Long-form temp dir runs on Windows alone');
    const order = ['Before install (hooks.beforeInstall)', 'Install dependencies', 'After install (hooks.afterInstall)', 'Test'];
    const at = order.map((name) => steps.findIndex((s) => s.name === name));
    assert.ok(at.every((i) => i >= 0), `each of ${order.join(', ')}, got: ${names}`);
    assert.ok(at.every((i, n) => n === 0 || at[n - 1] < i), `in that order, got steps ${at.join(', ')}`);
    assert.ok(temp < at[1], `the temp dir (step ${temp}) before Install dependencies (step ${at[1]})`);
    for (const i of at) assert.strictEqual(steps[i].if, null, `${steps[i].name}: no if:, the job's own holds the scope answer`);
    assert.strictEqual(hooksEvent(steps[at[0]]), 'beforeInstall', `Before install runs ci-hooks.js beforeInstall, got: ${steps[at[0]].run}`);
    assert.strictEqual(hooksEvent(steps[at[2]]), 'afterInstall', `After install runs ci-hooks.js afterInstall, got: ${steps[at[2]].run}`);
  });

  test('the scope job: release-push.js, handed the push\'s before as WORKKIT_BEFORE_SHA, and ci-legs.js each start on "$WORKKIT_NODE" after the lts/* setup, and the job answers the run of the one and the legs and split of the other', () => {
    const steps = ciSteps('scope');
    const kitNode = steps.findIndex(isKitNode);
    const starts = ['release-push.js', 'ci-legs.js'].map((script) => {
      const at = steps.findIndex((s) => kitCalls(s).some((c) => c.script === script && onKitNode(c)));
      assert.ok(at >= 0, `a step starting ${script} on "$WORKKIT_NODE", got: ${JSON.stringify(steps.map((s) => s.run))}`);
      assert.ok(kitNode >= 0 && kitNode < at, `the lts/* setup (step ${kitNode}) before ${script} (step ${at})`);
      return steps[at];
    });
    const [push, legs] = starts;
    assert.strictEqual(exprOf(push.env.WORKKIT_BEFORE_SHA || ''), 'github.event.before', 'WORKKIT_BEFORE_SHA');
    const outputs = jobKey(CI)('scope', 'outputs');
    const said = { steps: { [push.id]: { outputs: { run: 'its run' } }, [legs.id]: { outputs: { legs: 'its legs', split: 'its split' } } } };
    const answers = Object.fromEntries(keysOf(outputs).map((k) => [k, valueIn(inlineValue(block(outputs, k, childIndent(outputs))), said)]));
    assert.deepStrictEqual(answers, { run: 'its run', legs: 'its legs', split: 'its split' }, 'jobs.scope.outputs');
  });
});

describe('ci.yml: the kit\'s scripts on the kit\'s Node, the repo on its own', () => {
  test('in each job that starts a kit script, setup-node at lts/* comes before the first one', () => {
    const seen = [];
    for (const file of fs.readdirSync(KIT_WORKFLOWS).filter((f) => f.endsWith('.yml')).map((f) => path.join(KIT_WORKFLOWS, f))) {
      for (const { job, steps } of stepJobs(file)) {
        const first = steps.findIndex((s) => kitCalls(s).length > 0);
        if (first === -1) continue;
        const where = `${path.basename(file)} jobs.${job}`;
        seen.push(where);
        const kitNode = steps.findIndex(isKitNode);
        assert.ok(kitNode >= 0 && kitNode < first, `${where}: the lts/* setup (step ${kitNode}) before the first kit script (step ${first})`);
      }
    }
    for (const where of ['ci.yml jobs.scope', 'ci.yml jobs.suite', 'ci.yml jobs.times', 'ci.yml jobs.changelog']) {
      assert.ok(seen.includes(where), `${where} starts a kit script, got: ${JSON.stringify(seen)}`);
    }
  });

  test('ci.yml jobs.scope and jobs.suite write WORKKIT_NODE after the lts/* setup, before the first script on it and any later setup-node', () => {
    for (const job of ['scope', 'suite']) {
      const steps = ciSteps(job);
      const kitNode = steps.findIndex(isKitNode);
      const sets = steps.findIndex(setsKitNode);
      const first = steps.findIndex((s) => kitCalls(s).some(onKitNode));
      const nextSetup = steps.findIndex((s, i) => i > kitNode && isSetupNode(s));
      const at = `the lts/* setup ${kitNode}, the ci-env.js node step ${sets}, the first script on "$WORKKIT_NODE" ${first}, the next setup-node ${nextSetup}`;
      assert.ok(kitNode >= 0 && sets > kitNode && first > sets && (nextSetup === -1 || nextSetup > sets), `ci.yml jobs.${job}: ${at}`);
    }
  });

  test('ci-env.js node starts on PATH\'s node, every kit script after it on "$WORKKIT_NODE", and the two jobs start all eight', () => {
    const wrong = [];
    for (const job of ['scope', 'suite']) {
      const steps = ciSteps(job);
      const sets = steps.findIndex(setsKitNode);
      steps.forEach((step, at) => {
        for (const call of kitCalls(step)) {
          const writes = call.script === 'ci-env.js' && call.arg === 'node';
          const fine = writes ? call.starter === 'node' && at === sets : at > sets && onKitNode(call);
          if (!fine || !call.script.endsWith('.js')) wrong.push(`ci.yml jobs.${job} ${step.name || step.id}: ${call.starter} ${call.script}`);
        }
      });
    }
    assert.deepStrictEqual(wrong, [], 'kit scripts started on the wrong Node, or not a .js file');
    const scripts = [...new Set(['scope', 'suite'].flatMap((job) => ciSteps(job).flatMap((s) => kitCalls(s).map((c) => c.script))))].sort();
    assert.deepStrictEqual(scripts, ['ci-env.js', 'ci-hooks.js', 'ci-install.js', 'ci-legs.js', 'ci-node-version.js', 'ci-test.js', 'ci-times.js', 'release-push.js'], 'the kit scripts they start');
  });

  test('ci.yml jobs.scope checks out on every event, before the scope step starts release-push.js from the workspace', () => {
    const steps = ciSteps('scope');
    const scope = steps.findIndex((s) => s.id === 'scope');
    const checkout = steps.findIndex((s) => (s.uses || '').startsWith('actions/checkout@'));
    assert.ok(scope >= 0 && kitCalls(steps[scope]).some((c) => c.script === 'release-push.js'), `the scope step starts release-push.js, got: ${JSON.stringify(steps)}`);
    assert.ok(checkout >= 0 && checkout < scope, `a checkout (step ${checkout}) before the scope step (step ${scope})`);
    assert.strictEqual(steps[checkout].if, null, 'the checkout\'s if: a pull request reaches the scope step too, and its script must be there');
  });

  test('ci.yml jobs.suite sets up the Node ci-node-version.js names after the kit\'s, before the repo\'s hooks and install', () => {
    const steps = ciSteps('suite');
    const named = steps.findIndex((s) => kitCalls(s).some((c) => c.script === 'ci-node-version.js'));
    assert.ok(named >= 0 && Boolean(steps[named].id), `a step with an id starting ci-node-version.js, got: ${JSON.stringify(steps)}`);
    const repoNode = steps.findIndex((s) => isSetupNode(s) && (s.with['node-version'] || '').includes(`steps.${steps[named].id}.outputs.`));
    assert.ok(repoNode >= 0, `a setup-node taking its version from steps.${steps[named].id}, got: ${JSON.stringify(steps)}`);
    const kitNode = steps.findIndex(isKitNode);
    const setup = steps.findIndex((s) => s.name === 'Before install (hooks.beforeInstall)');
    const install = steps.findIndex((s) => s.name === 'Install dependencies');
    const order = [['the kit\'s lts/* setup', kitNode], ['the version step', named], ['the repo\'s setup-node', repoNode], ['Before install (hooks.beforeInstall)', setup], ['Install dependencies', install]];
    assert.ok(order.every(([, i], n) => i >= 0 && (n === 0 || order[n - 1][1] < i)), `in order: ${order.map(([what, i]) => `${what} ${i}`).join(', ')}`);
  });
});

// The words of a step's one line, unquoted.
const wordsOf = (step) => step.run.split(/\s+/).map(unquote);
// The step that puts sfw, Socket Firewall, on PATH.
const isFirewall = (step) => (step.uses || '').startsWith('SocketDev/action@');
// The lines of a step that can install npm packages: npm's own install or ci, the kit's two
// installers, and the hook steps, whose commands are the repo's.
const installLines = (step) => (step.run || '').split('\n').map((line) => line.trim())
  .filter((line) => /\bnpm (?:.* )?(?:install|i|add|ci)\b|\/ci-install\.js\b|\/ci-hooks\.js\b|\/build\.js install\b/.test(line));

describe('the kit\'s workflows: every npm install goes through Socket Firewall', () => {
  test('in every kit workflow and template, a job that installs with npm has one Socket Firewall step after its Node and before its first install, all at one release, and starts each install with sfw', () => {
    const seen = [];
    const pins = new Set();
    for (const { file } of workflowFiles().filter((w) => !w.file.startsWith(KIT_ACTIONS))) {
      for (const { job, steps } of stepJobs(file)) {
        const first = steps.findIndex((step) => installLines(step).length > 0);
        if (first === -1) continue;
        const where = `${path.basename(file)} jobs.${job}`;
        seen.push(where);
        const at = steps.flatMap((step, i) => (isFirewall(step) ? [i] : []));
        assert.strictEqual(at.length, 1, `${where}: one Socket Firewall step, got: ${JSON.stringify(steps.map((step) => step.name || step.uses))}`);
        // The job's last setup-node is the Node its installs run on.
        const node = steps.findLastIndex(isSetupNode);
        assert.ok(node >= 0 && node < at[0] && at[0] < first, `${where}: the setup-node ${node}, Socket Firewall ${at[0]}, the first install ${first}`);
        assert.strictEqual(steps[at[0]].if, null, `${where}: the step's if, since every runner installs`);
        assert.match(fs.readFileSync(file, 'utf8'), /mode: firewall-free\n +job-summary: none\n/, `${where}: no job summary, so a step's own log names what it blocked`);
        pins.add(steps[at[0]].uses);
        for (const line of steps.flatMap(installLines)) assert.ok(line.startsWith('sfw '), `${where}: an install past Socket Firewall: ${line}`);
      }
    }
    for (const where of ['ci.yml jobs.suite', 'pages.yml jobs.build', 'workkit-brief.yml jobs.brief']) {
      assert.ok(seen.includes(where), `${where} installs with npm, got: ${JSON.stringify(seen)}`);
    }
    assert.strictEqual(pins.size, 1, `one release for all, got: ${[...pins].join(', ')}`);
    assert.match([...pins][0], /@v\d+\.\d+\.\d+$/, 'pinned to a release tag, never a branch');
  });

  test('ci.yml\'s Test step starts ci-test.js without sfw, so the repo\'s suite runs as on a developer\'s machine', () => {
    const step = ciSteps('suite').find((s) => s.name === 'Test');
    assert.deepStrictEqual(wordsOf(step), ['$WORKKIT_NODE', '$RUNNER_TEMP/workkit-kit/.github/scripts/ci-test.js']);
  });
});

describe('the kit\'s workflows: main\'s kit in every other repo, the commit under test in the kit\'s own', () => {
  // `$/` resolves to the repo of the running workflow at its running commit: the kit at
  // main for a caller, the commit under test in the kit's own repo.
  const KIT_STEP = '$/.github/actions/workkit-kit';
  const KIT_SCRIPTS = '$RUNNER_TEMP/workkit-kit/.github/scripts/';
  const { KIT_FILE } = require(path.join(ROOT, 'workflow', 'lib', 'repo.js'));
  const table = [['ci.yml', 'scope'], ['ci.yml', 'suite'], ['ci.yml', 'times'], ['ci.yml', 'changelog'], ['release.yml', 'release']];
  const stepsOf = (file, job) => stepJobs(path.join(KIT_WORKFLOWS, file)).find((j) => j.job === job).steps;

  for (const [file, job] of table) {
    test(`${file} jobs.${job}: one The workkit kit step after the workspace's checkout and before the first kit script, and no other placing of the kit`, () => {
      const steps = stepsOf(file, job);
      const names = JSON.stringify(steps.map((s) => s.name || s.uses));
      const placed = steps.flatMap((s, i) => (s.uses === KIT_STEP ? [i] : []));
      assert.strictEqual(placed.length, 1, `one ${KIT_STEP} step, got: ${names}`);
      assert.strictEqual(steps[placed[0]].name, 'The workkit kit', 'the step\'s name');
      const checkout = steps.findIndex((s) => (s.uses || '').startsWith('actions/checkout@'));
      const first = steps.findIndex((s) => kitCalls(s).length > 0);
      assert.ok(checkout >= 0 && checkout < placed[0] && placed[0] < first, `the checkout ${checkout}, the kit ${placed[0]}, the first kit script ${first}, got: ${names}`);
      const others = steps.filter((s) => (s.if || '').includes(`hashFiles('${KIT_FILE}')`) || /\bgit (clone|worktree add)\b/.test(s.run || ''));
      assert.deepStrictEqual(others.map((s) => s.name || s.uses), [], 'steps placing the kit another way');
    });
  }

  test('every kit script those jobs start runs from $RUNNER_TEMP/workkit-kit/.github/scripts/', () => {
    const wrong = [];
    for (const [file, job] of table) {
      const calls = stepsOf(file, job).flatMap((s) => kitCalls(s).map((c) => ({ ...c, step: s.name || s.id })));
      assert.ok(calls.length > 0, `${file} jobs.${job} starts a kit script`);
      for (const c of calls) if (!c.file.startsWith(KIT_SCRIPTS)) wrong.push(`${file} jobs.${job} ${c.step}: ${c.file}`);
    }
    assert.deepStrictEqual(wrong, [], 'kit scripts started from elsewhere');
  });

  test('the workkit-kit action: a composite of one step, under bash, whose run starts .github/scripts/ci-kit.js on node and nothing else', () => {
    const dir = path.join(KIT_ACTIONS, 'workkit-kit');
    const lines = fs.readFileSync(path.join(dir, 'action.yml'), 'utf8').split(/\r?\n/);
    const runs = block(lines, 'runs', 0);
    assert.ok(runs, 'a top-level `runs:`');
    const using = block(runs, 'using', childIndent(runs));
    assert.strictEqual(using && inlineValue(using), 'composite', 'runs.using');
    const steps = parseSteps(block(runs, 'steps', childIndent(runs)));
    assert.strictEqual(steps.length, 1, `one step, got: ${JSON.stringify(steps)}`);
    assert.strictEqual(steps[0].shell, 'bash', 'its shell');
    const words = wordsOf(steps[0]);
    assert.strictEqual(words.length, 2, `one program start, got: ${steps[0].run}`);
    assert.strictEqual(words[0], 'node', 'started on node');
    assert.ok(words[1].startsWith('$GITHUB_ACTION_PATH/'), `a path from the action's folder, got: ${words[1]}`);
    assert.strictEqual(path.resolve(dir, words[1].slice('$GITHUB_ACTION_PATH/'.length)), path.join(SCRIPTS, 'ci-kit.js'), 'the script it starts');
  });
});
