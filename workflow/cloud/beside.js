/**
 * workflow/cloud/beside.js: the code outside a repo that its tests load, for a
 * test run that goes to cloud sessions (docs/tests.md § A run in the cloud): the
 * git repos its packages are linked from, and theirs in turn. They go along, each
 * at its own place beside the others, so a link leads there where it leads here.
 * Usage: const { besideOf } = require('./beside');
 */

const fs = require('fs');
const path = require('path');
const { codeOf } = require('../lib/code-files');
const { gitIn, repoRoot } = require('../lib/git');
const { nativePath, relSlashed } = require('../lib/platform');
const { repoSlug } = require('../lib/repo');
const { packageLinks, isOutside } = require('../lib/seal');
const { Refused } = require('./stay');

/** The folder that holds every one of <folders>, each absolute. */
const holderOf = (folders) => {
  let holder = path.dirname(folders[0]);
  while (folders.some((folder) => isOutside(relSlashed(holder, folder)))) {
    if (path.dirname(holder) === holder) throw new Refused('a package is linked from another drive');
    holder = path.dirname(holder);
  }
  return holder;
};

/** A repo's code (codeOf), where all of it can go. */
const wholeCode = (root, pkg) => {
  const code = codeOf(root, pkg);
  if (code === null) throw new Refused(`git cannot list the files of ${nativePath(root)}`);
  if (code.innerRepo !== null) throw new Refused(`${nativePath(root)} holds another repo, ${code.innerRepo}`);
  return code;
};

/** The repo the folder <to> of a linked package lies in, a physical path; null for a package installed in some node_modules. */
const homeOfPackage = (to) => {
  const top = repoRoot(to);
  const home = top === null ? path.parse(to).root : fs.realpathSync(top);
  const inside = relSlashed(home, to);
  if (inside.split('/').includes('node_modules')) return null;
  if (top === null) throw new Refused(`a package is linked from ${nativePath(to)}, which lies in no git repo`);
  if (inside !== '' && gitIn(home, ['check-ignore', '--', inside], { stdio: 'ignore' }).status !== 1) throw new Refused(`a package is linked from ${nativePath(to)}, which git ignores`);
  return home;
};

/**
 * The repos a run needs beside its own. A package that is only installed somewhere is none of theirs, since a session installs it itself.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @returns {{at: string, repos: Array<{root: string, at: string, slug: string}>, links: Array<{from: string, to: string}>, packages: string[]}}
 *   the repo's own place, and the others', one that another needs before it, each `at` from the folder that holds them all; every
 *   link between two of them, by its ends from there; and the linked packages' folders here
 * @throws {Refused} why some of that code cannot go
 */
const besideOf = (root, pkg) => {
  const own = fs.realpathSync(root);
  const seen = new Set();
  const roots = [];
  const links = [];
  const visit = (repo, rel) => {
    seen.add(repo);
    for (const { at, to } of packageLinks(repo, wholeCode(repo, rel), rel)) {
      const home = homeOfPackage(to);
      if (home === null || home === repo) continue;
      links.push({ at, to });
      if (!seen.has(home)) visit(home, '.');
    }
    roots.push(repo);
  };
  visit(own, pkg);
  const holder = holderOf(roots);
  const placeOf = (file) => relSlashed(holder, file);
  // The folder a link lies in may itself be reached by one, and there it has a place only in a repo that goes.
  const placeOfLink = (at) => {
    const dir = fs.realpathSync(path.dirname(at));
    if (roots.every((repo) => isOutside(relSlashed(repo, dir)))) throw new Refused(`a package is linked in ${nativePath(dir)}, which lies in none of the repos that go`);
    return placeOf(path.join(dir, path.basename(at)));
  };
  return {
    at: placeOf(own),
    repos: roots.slice(0, -1).map((repo) => ({ root: repo, at: placeOf(repo), slug: repoSlug(repo) })),
    links: links.map(({ at, to }) => ({ from: placeOfLink(at), to: placeOf(to) })),
    packages: [...new Set(links.map(({ to }) => to))],
  };
};

module.exports = { besideOf };
