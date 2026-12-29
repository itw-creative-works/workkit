// A stateful GitHub behind a PATH `gh`, for a script that reads back what it
// wrote (the public pairing's intake, mirror and close): every repo's issues,
// labels and comments live in one JSON file each call that changes them rewrites,
// and each call's argv in a file of its own. `gh issue`, `gh release view` and the
// `gh api graphql` issues read are served; a command, flag or field it does not know exits 1 naming it (gh-world-answers.js).

const fs = require('fs');
const path = require('path');
const { mkTmp } = require('./harness');
const { writeGh } = require('./gh-stub');
const { queriedIn } = require('./issues-read-answers');
const { FAKE_LIFE_MS } = require('./supervise');

/**
 * A `gh` on its own bin folder answering from `repos`, each slug's issues as
 * `{ number, title, body, author, labels: [names], state, comments: [{ author, body }], url }` (author `octocat`, state `open`, `url` its issue page by default).
 * @param {object} repos - `owner/name` to its issue list
 * @param {{fail?: Array<{slug: string, number: number, op: string}>, unreadable?: string[], releases?: string[], held?: boolean}} [opts] - each `fail`
 *   entry refuses the first label edit (`op` 'labels') or comment (`op` 'comment') of that issue once, as GitHub's 502; every
 *   `issue list`, `issue view` and issues read of an `unreadable` slug is that 502; `release view <tag>` prints a `releases` tag, else exits 1;
 *   `held`: every `issue view` and issues read waits for `release()` before it answers, and one never let go ends unanswered after FAKE_LIFE_MS
 * @returns {{binDir: string, issue: Function, issues: Function, writes: Function, calls: Function, queried: Function, asked: Function, answered: Function, release: Function}}
 *   `issue(slug, n)` and `issues(slug)` read the state now; `writes()` lists each change as `{ slug, number, op }` in order;
 *   `calls()` every argv answered, `queried()` each `owner/name#n` the issues reads asked, in order; `asked()` counts the held reads begun, `answered()` the asked count each saw as it answered; `release()` lets every held read go, one still to come too
 */
const mkGhWorld = (repos, {
  fail = [], unreadable = [], releases = [], held = false,
} = {}) => {
  const dir = mkTmp('gh-world-');
  const stateFile = path.join(dir, 'state.json');
  const goFile = path.join(dir, 'go');
  const full = (i) => ({
    title: '', body: '', author: 'octocat', labels: [], state: 'open', comments: [], ...i,
  });
  const state = {
    repos: Object.fromEntries(Object.entries(repos).map(([slug, list]) => [slug, list.map(full)])),
    writes: [],
    fail,
    unreadable,
    releases,
    hold: held ? { goFile, lifeMs: FAKE_LIFE_MS } : null,
  };
  fs.writeFileSync(stateFile, JSON.stringify(state));
  const binDir = path.join(dir, 'bin');
  fs.mkdirSync(binDir);
  writeGh(binDir, { answer: { module: require.resolve('./gh-world-answers'), name: 'answerWorld' }, config: stateFile });
  const read = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  // Each call's files, in the order written: their names sort by the clock (gh-world-answers.js).
  const recorded = (kind) => (fs.existsSync(path.join(dir, kind)) ? fs.readdirSync(path.join(dir, kind)).sort().map((f) => fs.readFileSync(path.join(dir, kind, f), 'utf8')) : []);
  const calls = () => recorded('calls').map((text) => JSON.parse(text));
  return {
    asked: () => recorded('asked').length,
    answered: () => recorded('answered').map(Number),
    release: () => fs.writeFileSync(goFile, ''),
    binDir,
    dir,
    issues: (slug) => read().repos[slug] || [],
    issue: (slug, n) => (read().repos[slug] || []).find((i) => i.number === n),
    writes: () => read().writes,
    calls,
    queried: () => queriedIn(calls()),
  };
};

module.exports = { mkGhWorld };
