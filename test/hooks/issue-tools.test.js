// Tests for safety:spec-guard on a GitHub tool that is not gh, issueToolGuard(facts) in hooks/mods/issue-tools.js: a
// call that files or edits an issue is refused, and sent to gh, on a repo that takes part (the chat's own, one on the
// roster, the home repo), and runs on any other. Over the real work world (test/lib/work-world.js): app and lib opted
// in, plain not, and a home repo in the machine settings. Which tools it is asked of, the chat's own opt-in and the
// wiring: test/mods/guards-issue-tools.test.ts. The same rule at the shell: ./spec-guard.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { gitPath, spawnSync } = require('../lib/platform');
const { ioIn } = require('../../workflow/lib/io');
const {
  mkWorkRepos, APP, LIB, PLAIN,
} = require('../lib/work-world');
const { AS_FILED, TITLE } = require('../tower/spec-bodies');

const HOME = 'me/home';
const TOOL = 'mcp__github__issue_write';

/** The guard's answer on a `TOOL` call with `input`, made by a chat in `cwd`, app by default. */
const guard = (w, input, cwd = gitPath(w.roots.app)) => {
  return mods('issue-tools').issueToolGuard({
    ...ioIn(w.env), env: w.env, tool: TOOL, input, cwd, gateDir: cwd, session: 'sessA', agent: null,
  });
};

const mkWorld = () => {
  const w = mkWorkRepos({ prefix: 'wk-issue-tools-', enabled: ['app', 'lib'], repos: {} });
  fs.writeFileSync(path.join(w.workflowHome, 'settings.json'), `${JSON.stringify({ site: { repo: HOME } })}\n`);
  return w;
};

/** A filing in the format on `slug`, so nothing but the way it is made is amiss. */
const filingOn = (slug) => {
  const [owner, repo] = slug.split('/');
  return { method: 'create', owner, repo, title: TITLE, body: AS_FILED };
};

describe('issue-tools: a GitHub tool that files or edits an issue', () => {
  test('case 60: on the chat\'s own repo, one on the roster in any letter case and the home repo it is refused, naming the tool, the repo and the gh commands that file, edit and close one', async () => {
    const w = mkWorld();
    for (const slug of [APP, LIB, 'Acme/Lib', HOME]) {
      const verdict = await guard(w, filingOn(slug));
      for (const fact of ['spec-guard: BLOCKED', 'issue_write', slug, 'gh issue create', 'gh issue edit', 'gh issue close']) {
        assert.ok(verdict?.deny?.toLowerCase().includes(fact.toLowerCase()), `on ${slug}: names ${fact}, got: ${JSON.stringify(verdict)}`);
      }
    }
  });

  test('case 61: on a repo that takes no part, or with no owner and repo, it is not refused', async () => {
    const w = mkWorld();
    for (const input of [filingOn(PLAIN), filingOn('o/outside'), { method: 'create', title: TITLE, body: AS_FILED }]) {
      const verdict = await guard(w, input);
      assert.strictEqual(verdict?.deny ?? null, null, `${JSON.stringify(input)}, got: ${JSON.stringify(verdict)}`);
    }
  });

  test('the repos the shell asks are the ones it is refused on: a repo on the roster as enabled whose own settings file says enabled false takes no part, nor does the one the chat\'s repo was forked from', async () => {
    const w = mkWorld();
    fs.writeFileSync(path.join(w.roots.lib, '.workkit', 'settings.json'), '{ "enabled": false }\n');
    spawnSync('git', ['remote', 'add', 'upstream', 'https://github.com/them/app.git'], { cwd: w.roots.app });
    for (const slug of [LIB, 'them/app']) assert.strictEqual(await guard(w, filingOn(slug)), null, `on ${slug}`);
  });

  test('a check that fails itself, here from a folder no program can start in, lets the call run, one line saying why', async () => {
    const verdict = await guard(mkWorld(), filingOn(LIB), 'a\0b');
    assert.deepStrictEqual(Object.keys(verdict), ['context'], `no refusal, got: ${JSON.stringify(verdict)}`);
    assert.match(verdict.context, /^spec-guard: could not tell whether acme\/lib takes part in workkit \(.+\), so the spec gate did not run on this mcp__github__issue_write call\.$/s);
  });
});
