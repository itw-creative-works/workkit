/* eslint-disable no-console */
// The kit's workflows: each parses, holds no plain value with a colon and no `run:` line
// but a program start; checks.yml's triggers and jobs; ci.yml's Scope step gates the rest
// and is checks.yml's but name and path; the hook lists around the install; the 60 minute
// limits; every kit script runs on the kit's own Node ("$WORKKIT_NODE"), the repo on its own.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('../lib/platform');
const assert = require('node:assert/strict');
const {
  describe, test, run, SPAWN_DEADLINE,
} = require('../lib/harness');
const {
  indentOf, isContent, block, inlineValue, listValue, listItems, unquote, plainColonLines, runLines,
} = require('../lib/workflow-yaml');

const ROOT = path.join(__dirname, '..', '..');
const KIT_WORKFLOWS = path.join(ROOT, '.github', 'workflows');
const WORKFLOW = path.join(KIT_WORKFLOWS, 'checks.yml');
const CI = path.join(KIT_WORKFLOWS, 'ci.yml');
// The kit's own workflows and the workflow templates it installs into a repo.
const WORKFLOW_DIRS = [KIT_WORKFLOWS, path.join(ROOT, 'workflow', 'templates', 'github-workflows')];
// Every workflow and template, as `{ rel, file }`, `rel` from the kit's root with `/`.
const workflowFiles = () => WORKFLOW_DIRS.flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.yml'))
  .map((f) => ({ rel: path.relative(ROOT, path.join(dir, f)).split(path.sep).join('/'), file: path.join(dir, f) })));

// Ruby's YAML is the real parser the kit reads with, so no dependency ships for it.
const HAS_RUBY = spawnSync('ruby', ['-ryaml', '-e', ''], { timeout: SPAWN_DEADLINE }).status === 0;
// Parses each file named for syntax alone, so an anchor or a date value passes,
// printing `<file>: <message>` for one YAML refuses.
const RUBY_PARSE = 'ARGV.each { |f| begin; YAML.parse_file(f); rescue => e; puts "#{f}: #{e.message.delete_prefix("(#{f}): ")}"; end }';

// The children of a block, at the indent of its first content line.
const childIndent = (keyBlock) => {
  const first = keyBlock.slice(1).find(isContent);
  return first ? indentOf(first) : -1;
};

// `needs:` as a list, whether written as one name or as a list.
const needsOf = (keyBlock) => {
  const one = inlineValue(keyBlock);
  return one && !one.startsWith('[') ? [one] : listValue(keyBlock);
};

// A reader of `jobs.<name>.<key>` blocks in `file`, each asserted present.
const jobKey = (file = WORKFLOW) => {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const jobs = block(lines, 'jobs', 0);
  assert.ok(jobs, `${path.basename(file)} has a top-level \`jobs:\``);
  const at = childIndent(jobs);
  return (name, k) => {
    const job = block(jobs, name, at);
    assert.ok(job, `jobs.${name} exists`);
    const found = block(job, k, childIndent(job));
    assert.ok(found, `jobs.${name} carries \`${k}\``);
    return found;
  };
};

// The value of `k` at `indent` in `lines`, null when absent; a `|` or `>` body as its trimmed lines.
const valueOf = (lines, k, indent) => {
  const found = block(lines, k, indent);
  if (!found) return null;
  const inline = inlineValue(found);
  return /^[|>]/.test(inline) ? found.slice(1).filter(isContent).map((l) => l.trim()).join('\n') : unquote(inline);
};

// A job's steps parsed from its `steps:` block, each `{ name, id, if, run, uses, nodeVersion }`.
const parseSteps = (stepsBlock) => listItems(stepsBlock).map((item) => {
  const at = indentOf(item[0]);
  const withs = block(item, 'with', at);
  const step = Object.fromEntries(['name', 'id', 'if', 'run', 'uses'].map((k) => [k, valueOf(item, k, at)]));
  return { ...step, nodeVersion: withs ? valueOf(withs, 'node-version', childIndent(withs)) : null };
});

// ci.yml's `jobs.test.steps`, parsed.
const ciSteps = () => parseSteps(jobKey(CI)('test', 'steps'));

// Every job of `file` that has steps, as `{ job, steps }`.
const stepJobs = (file) => {
  const jobs = block(fs.readFileSync(file, 'utf8').split(/\r?\n/), 'jobs', 0);
  const at = childIndent(jobs);
  return jobs.slice(1).filter((l) => isContent(l) && indentOf(l) === at).map((l) => l.trim().replace(/:.*$/, ''))
    .map((job) => {
      const jobBlock = block(jobs, job, at);
      return { job, stepsBlock: block(jobBlock, 'steps', childIndent(jobBlock)) };
    })
    .filter((j) => j.stepsBlock).map(({ job, stepsBlock }) => ({ job, steps: parseSteps(stepsBlock) }));
};

// Each kit script a step's run starts, as `{ script, starter, arg }`: its file name
// under .github/scripts/, the word before it and the word after it (null when none).
const kitCalls = (step) => (step.run || '').split('\n').flatMap((line) => {
  const words = line.trim().split(/\s+/).map(unquote);
  return words.flatMap((word, at) => {
    const m = word.match(/(?:^|\/)\.github\/scripts\/([^/]+)$/);
    return m ? [{ script: m[1], starter: words[at - 1] || null, arg: words[at + 1] || null }] : [];
  });
});

const isSetupNode = (step) => (step.uses || '').startsWith('actions/setup-node@');
// The kit's own Node: setup-node at lts/*.
const isKitNode = (step) => isSetupNode(step) && step.nodeVersion === 'lts/*';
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

// Every content line of the step with id scope in `jobs.<job>.steps` of `file`,
// trimmed, its `name:` left out and the release-push.js argument as one fixed
// word: the two parts the two copies spell apart.
const scopeStep = (file, job) => {
  const step = listItems(jobKey(file)(job, 'steps')).find((item) => {
    const id = block(item, 'id', indentOf(item[0]));
    return id && unquote(inlineValue(id)) === 'scope';
  });
  assert.ok(step, `${path.basename(file)} jobs.${job} has a step with id scope`);
  const name = new RegExp(`^ {${indentOf(step[0])}}name:`);
  return step.filter((line) => isContent(line) && !name.test(line))
    .map((line) => line.trim().replace(/"[^"\s]*release-push\.js"|\S*release-push\.js/, 'RELEASE_PUSH')).join('\n');
};

describe('workflows: a plain value holding a colon', () => {
  test('names a run line whose plain value holds `: `, and only that line', () => {
    const text = 'jobs:\n  a:\n    steps:\n      - name: x\n        run: echo "a release push: no suite"\n';
    assert.deepStrictEqual(plainColonLines(text), [5], 'lines named');
  });

  test('every kit workflow and installed workflow template is free of such a line', () => {
    const named = [];
    for (const dir of WORKFLOW_DIRS) {
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
        const text = fs.readFileSync(path.join(dir, file), 'utf8');
        const lines = text.split(/\r?\n/);
        for (const n of plainColonLines(text)) named.push(`${path.relative(ROOT, dir)}/${file}:${n}: ${lines[n - 1].trim()}`);
      }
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

  test('every kit workflow and installed workflow template holds program starts only', () => {
    const faults = workflowFiles().flatMap(({ rel, file }) => runFaults(rel, fs.readFileSync(file, 'utf8')));
    assert.deepStrictEqual(faults, [], 'run: lines holding shell logic');
  });
});

describe('workflows: a real YAML parse', () => {
  test('every kit workflow and installed workflow template parses as YAML', { skip: !HAS_RUBY && 'ruby with its YAML library does not run on this machine' }, () => {
    const files = WORKFLOW_DIRS.flatMap((dir) => fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))
      .map((f) => path.relative(ROOT, path.join(dir, f)).split(path.sep).join('/')));
    assert.ok(files.length > 0, 'workflow files to parse');
    const res = run('ruby', ['-ryaml', '-e', RUBY_PARSE, ...files], { cwd: ROOT });
    assert.strictEqual(res.status, 0, `ruby exit (${res.stderr.trim()})`);
    assert.deepStrictEqual(res.stdout.trim().split(/\r?\n/).filter(Boolean), [], 'files YAML refuses');
  });
});

describe('checks.yml: the triggers', () => {
  test('a push runs only on main; a pull request still runs', () => {
    const lines = fs.readFileSync(WORKFLOW, 'utf8').split(/\r?\n/);
    const on = block(lines, 'on', 0);
    assert.ok(on, 'checks.yml has a top-level `on:`');
    const triggers = childIndent(on);
    assert.ok(block(on, 'pull_request', triggers), 'pull_request is still a trigger');
    const push = block(on, 'push', triggers);
    assert.ok(push, 'push is a trigger');
    const filters = childIndent(push);
    const branches = filters === -1 ? null : block(push, 'branches', filters);
    assert.ok(branches, 'on.push carries `branches`');
    assert.deepStrictEqual(listValue(branches), ['main'], 'on.push.branches');
  });
});

describe('checks.yml: the jobs', () => {
  test('suite and changelog need scope and run only on its run answer; test needs scope and suite', () => {
    const key = jobKey();
    for (const name of ['suite', 'changelog']) {
      assert.deepStrictEqual(needsOf(key(name, 'needs')), ['scope'], `jobs.${name}.needs`);
      assert.strictEqual(inlineValue(key(name, 'if')), "needs.scope.outputs.run == 'true'", `jobs.${name}.if`);
    }
    assert.deepStrictEqual(needsOf(key('test', 'needs')).sort(), ['scope', 'suite'], 'jobs.test.needs');
  });

  test('release runs on a push only, with contents and actions write, calling the kit\'s own release.yml', () => {
    const key = jobKey();
    assert.strictEqual(inlineValue(key('release', 'if')), "github.event_name == 'push'", 'jobs.release.if');
    const permissions = key('release', 'permissions');
    const at = childIndent(permissions);
    for (const scope of ['contents', 'actions']) {
      const found = block(permissions, scope, at);
      assert.ok(found, `jobs.release.permissions carries \`${scope}\``);
      assert.strictEqual(inlineValue(found), 'write', `jobs.release.permissions.${scope}`);
    }
    assert.strictEqual(inlineValue(key('release', 'uses')), './.github/workflows/release.yml', 'jobs.release.uses');
  });
});

describe("ci.yml: the release-push skip is decided before the repo's own setup", () => {
  test('the Scope step (id scope) comes before Setup (hooks.ciSetup)', () => {
    const steps = ciSteps();
    const scope = steps.findIndex((s) => s.id === 'scope');
    const setup = steps.findIndex((s) => s.name === 'Setup (hooks.ciSetup)');
    assert.ok(scope >= 0, `a step with id scope, got: ${JSON.stringify(steps)}`);
    assert.ok(setup >= 0, `a Setup (hooks.ciSetup) step, got: ${JSON.stringify(steps)}`);
    assert.ok(scope < setup, `Scope (step ${scope}) before Setup (step ${setup})`);
  });

  test('Setup, Install dependencies, Post-install and Test each run only on the scope step\'s run answer', () => {
    const steps = ciSteps();
    for (const name of ['Setup (hooks.ciSetup)', 'Install dependencies', 'Post-install (hooks.ciPostInstall)', 'Test']) {
      const step = steps.find((s) => s.name === name);
      assert.ok(step, `a ${name} step, got: ${JSON.stringify(steps)}`);
      assert.strictEqual(step.if, "steps.scope.outputs.run == 'true'", `${name}: if`);
    }
  });

  test('ci.yml\'s scope step is checks.yml\'s whole step, its name and the release-push.js path aside', () => {
    const ci = scopeStep(CI, 'test');
    assert.notStrictEqual(ci, '', 'ci.yml scope step has content lines');
    assert.strictEqual(ci, scopeStep(WORKFLOW, 'scope'), 'ci.yml scope step against checks.yml');
  });
});

describe('ci.yml: a repo\'s two hook lists', () => {
  test('the steps run setup, install, post-install, test, each hook step running ci-hooks.js with its own event', () => {
    const steps = ciSteps();
    const order = ['Setup (hooks.ciSetup)', 'Install dependencies', 'Post-install (hooks.ciPostInstall)', 'Test'];
    const at = order.map((name) => steps.findIndex((s) => s.name === name));
    assert.ok(at.every((i) => i >= 0), `each of ${order.join(', ')}, got: ${JSON.stringify(steps.map((s) => s.name))}`);
    assert.ok(at.every((i, n) => n === 0 || at[n - 1] < i), `in that order, got steps ${at.join(', ')}`);
    assert.strictEqual(hooksEvent(steps[at[0]]), 'ciSetup', `Setup runs ci-hooks.js ciSetup, got: ${steps[at[0]].run}`);
    assert.strictEqual(hooksEvent(steps[at[2]]), 'ciPostInstall', `Post-install runs ci-hooks.js ciPostInstall, got: ${steps[at[2]].run}`);
  });
});

describe('ci.yml and checks.yml: the kit\'s scripts on the kit\'s Node, the repo on its own', () => {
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
    for (const where of ['ci.yml jobs.test', 'checks.yml jobs.scope', 'changelog.yml jobs.changelog']) {
      assert.ok(seen.includes(where), `${where} starts a kit script, got: ${JSON.stringify(seen)}`);
    }
  });

  test('ci.yml jobs.test and checks.yml jobs.scope write WORKKIT_NODE after the lts/* setup, before the first script on it and any later setup-node', () => {
    for (const [file, job] of [[CI, 'test'], [WORKFLOW, 'scope']]) {
      const steps = parseSteps(jobKey(file)(job, 'steps'));
      const kitNode = steps.findIndex(isKitNode);
      const sets = steps.findIndex(setsKitNode);
      const first = steps.findIndex((s) => kitCalls(s).some(onKitNode));
      const nextSetup = steps.findIndex((s, i) => i > kitNode && isSetupNode(s));
      const at = `the lts/* setup ${kitNode}, the ci-env.js node step ${sets}, the first script on "$WORKKIT_NODE" ${first}, the next setup-node ${nextSetup}`;
      assert.ok(kitNode >= 0 && sets > kitNode && first > sets && (nextSetup === -1 || nextSetup > sets), `${path.basename(file)} jobs.${job}: ${at}`);
    }
  });

  test('ci-env.js node starts on PATH\'s node, every kit script after it on "$WORKKIT_NODE", and ci.yml starts all six', () => {
    const wrong = [];
    for (const [file, job] of [[CI, 'test'], [WORKFLOW, 'scope']]) {
      const steps = parseSteps(jobKey(file)(job, 'steps'));
      const sets = steps.findIndex(setsKitNode);
      steps.forEach((step, at) => {
        for (const call of kitCalls(step)) {
          const writes = call.script === 'ci-env.js' && call.arg === 'node';
          const fine = writes ? call.starter === 'node' && at === sets : at > sets && onKitNode(call);
          if (!fine || !call.script.endsWith('.js')) wrong.push(`${path.basename(file)} jobs.${job} ${step.name || step.id}: ${call.starter} ${call.script}`);
        }
      });
    }
    assert.deepStrictEqual(wrong, [], 'kit scripts started on the wrong Node, or not a .js file');
    const scripts = [...new Set(ciSteps().flatMap((s) => kitCalls(s).map((c) => c.script)))].sort();
    assert.deepStrictEqual(scripts, ['ci-env.js', 'ci-hooks.js', 'ci-install.js', 'ci-node-version.js', 'ci-test.js', 'release-push.js'], 'the kit scripts ci.yml starts');
  });

  test('checks.yml jobs.scope checks out on every event, before the scope step starts release-push.js from the workspace', () => {
    const steps = parseSteps(jobKey(WORKFLOW)('scope', 'steps'));
    const scope = steps.findIndex((s) => s.id === 'scope');
    const checkout = steps.findIndex((s) => (s.uses || '').startsWith('actions/checkout@'));
    assert.ok(scope >= 0 && kitCalls(steps[scope]).some((c) => c.script === 'release-push.js'), `the scope step starts release-push.js, got: ${JSON.stringify(steps)}`);
    assert.ok(checkout >= 0 && checkout < scope, `a checkout (step ${checkout}) before the scope step (step ${scope})`);
    assert.strictEqual(steps[checkout].if, null, 'the checkout\'s if: a pull request reaches the scope step too, and its script must be there');
  });

  test('ci.yml sets up the Node ci-node-version.js names after the kit\'s, before the repo\'s hooks and install', () => {
    const steps = ciSteps();
    const named = steps.findIndex((s) => kitCalls(s).some((c) => c.script === 'ci-node-version.js'));
    assert.ok(named >= 0 && Boolean(steps[named].id), `a step with an id starting ci-node-version.js, got: ${JSON.stringify(steps)}`);
    const repoNode = steps.findIndex((s) => isSetupNode(s) && (s.nodeVersion || '').includes(`steps.${steps[named].id}.outputs.`));
    assert.ok(repoNode >= 0, `a setup-node taking its version from steps.${steps[named].id}, got: ${JSON.stringify(steps)}`);
    const kitNode = steps.findIndex(isKitNode);
    const setup = steps.findIndex((s) => s.name === 'Setup (hooks.ciSetup)');
    const install = steps.findIndex((s) => s.name === 'Install dependencies');
    const order = [['the kit\'s lts/* setup', kitNode], ['the version step', named], ['the repo\'s setup-node', repoNode], ['Setup (hooks.ciSetup)', setup], ['Install dependencies', install]];
    assert.ok(order.every(([, i], n) => i >= 0 && (n === 0 || order[n - 1][1] < i)), `in order: ${order.map(([what, i]) => `${what} ${i}`).join(', ')}`);
  });
});

describe('workflows: a hung run ends at a time limit', () => {
  test('ci.yml jobs.test and checks.yml jobs.suite each end after 60 minutes', () => {
    assert.strictEqual(inlineValue(jobKey(CI)('test', 'timeout-minutes')), '60', 'ci.yml jobs.test.timeout-minutes');
    assert.strictEqual(inlineValue(jobKey(WORKFLOW)('suite', 'timeout-minutes')), '60', 'checks.yml jobs.suite.timeout-minutes');
  });
});
