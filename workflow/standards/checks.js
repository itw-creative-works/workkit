/**
 * workflow/standards/checks.js: the repo's workkit-checks.yml, the caller the kit
 * owns, rewritten whenever it differs from the template (changelog/job.js renders
 * it); each customization a replaced copy held named, and each temp file a killed
 * write left removed.
 * Usage: const { ensureCiWorkflow } = require('./standards/checks');
 */

const fs = require('fs');
const path = require('path');
const { ok, skip } = require('../lib/voice');
const { nativePath } = require('../lib/platform');
const { gitIn } = require('../lib/git');
const { isFile } = require('../lib/lock');
const { readOrNull } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { checksLeaves, splitLeaf, SEP, trim } = require('../lib/checks-leaves');
const { CALLER } = require('../ship/caller');
const { TEMPLATE, checksRewrite } = require('../changelog/job');
const { flag } = require('./flag');
const { repoRead } = require('./labels');
const { removeLeftTemps, repoSpell } = require('./temps');

const cat = (a, b, sep) => (a === '' ? b : b === '' ? a : `${a}${sep}${b}`);

/**
 * Each customization a caller file holds that the caller does not keep, in file
 * order: a step of the repo's own, a trigger, filter, job or workflow setting
 * the caller lacks (one it holds at the same value is none).
 * The caller is the template and the repo's render of it, so the kit's own form is none either.
 * @param {string} text - the repo's workkit-checks.yml
 * @param {string} branch - the repo's default branch
 * @param {string} rendered - the caller as the heal writes it for this repo
 * @returns {Array<[string, string]>} `[reason, what]` pairs, an empty what standing alone
 * @throws {Error} when the template cannot be read
 */
const checksKeptOut = (text, branch, rendered) => {
  const caller = new Set([...checksLeaves(fs.readFileSync(TEMPLATE, 'utf8')), ...checksLeaves(rendered)]);
  const out = [];
  const order = [];
  const reason = new Map();
  const label = new Map();
  const parts = new Map();
  const steps = new Map();
  let pbflow = '';
  let pbitems = '';
  let k = [];
  let np = 0;
  let v = '';
  const K = (i) => k[i] ?? '';
  const rel = (from) => {
    let r = '';
    for (let i = from; i <= np; i++) if (!K(i).startsWith('[')) r = cat(r, K(i), '.');
    return r;
  };
  const part = (from) => {
    const r = rel(from);
    return r === '' ? v : v === '' ? '' : `${r}=${v}`;
  };
  const open = (gid, why, what) => {
    if (reason.has(gid)) return;
    order.push(gid);
    reason.set(gid, why);
    label.set(gid, what);
  };
  const note = (gid, why, what, p) => {
    open(gid, why, what);
    parts.set(gid, cat(parts.get(gid) ?? '', p, ', '));
  };

  // The template triggers on pull_request and on push to the default branch.
  // Anything past that is named; the branches are judged whole at the end.
  const trigger = (t, from) => {
    if (t !== 'push' && t !== 'pull_request') {
      note(`on${SEP}${t}`, 'this trigger is not kept', t, np < from ? '' : part(from));
      return;
    }
    if (np < from) return;
    if (t === 'push' && K(from) === 'branches') {
      open('branches', 'this trigger filter is not kept', 'push.branches');
      if (np === from) pbflow = v;
      else pbitems = cat(pbitems, v, ', ');
      return;
    }
    note(`on${SEP}${t}${SEP}${K(from)}`, 'this trigger filter is not kept', `${t}.${K(from)}`, part(from + 1));
  };
  const branches = () => {
    const val = pbflow !== '' ? pbflow : `[${pbitems}]`;
    if (val === `[${branch}]` || val === branch) return;
    out.push([reason.get('branches'), `${label.get('branches')}: ${val}`]);
  };
  const step = () => {
    const sid = `step${SEP}${K(2)}${SEP}${K(4)}`;
    if (!reason.has(sid)) {
      open(sid, '', '');
      steps.set(sid, { name: '', uses: '', run: '', with: '', env: '', other: '' });
    }
    const s = steps.get(sid);
    const f = K(5);
    if (f === 'name') s.name = v;
    else if (f === 'uses') s.uses = v;
    else if (f === 'run') s.run = v;
    else if (f === 'with') s.with = cat(s.with, part(6), ', ');
    else if (f === 'env') s.env = cat(s.env, part(6), ', ');
    else if (f !== '') s.other = cat(s.other, part(5), ', ');
  };
  const judge = (sid) => {
    const s = steps.get(sid);
    let what = s.run !== '' ? s.run : `uses: ${s.uses}`;
    if (s.with !== '') what += ` (with: ${s.with})`;
    if (s.env !== '') what += ` (env: ${s.env})`;
    if (s.other !== '') what += ` (${s.other})`;
    const why = s.uses !== '' ? 'a uses: step cannot run in the kit\'s CI; do its work as a command in hooks.beforeInstall or hooks.afterInstall'
      : 'move this step into hooks.beforeInstall, or into hooks.afterInstall when it needs the installed packages';
    out.push([why, `${s.name || s.uses || 'a nameless step'}: ${what}`]);
  };

  for (const line of checksLeaves(text)) {
    if (caller.has(line)) continue;
    const leaf = splitLeaf(line);
    v = leaf.value;
    k = ['', ...leaf.keys];
    np = k.length - 1;
    if (K(1) === 'name' || (K(1) === 'jobs' && np < 3)) continue;
    if (K(1) === 'on') {
      if (np === 1) {
        v = v.replace(/^\[|\]$/g, '');
        for (const t of v.split(',').map(trim)) if (t !== '') trigger(t, 3);
      } else if (K(2).startsWith('[')) trigger(v, 3);
      else trigger(K(2), 3);
      continue;
    }
    if (K(1) !== 'jobs') {
      note(`wf${SEP}${K(1)}`, 'this workflow setting is not kept', K(1), part(2));
      continue;
    }
    if (K(3) === 'steps') {
      if (np >= 5) step();
      continue;
    }
    if (K(3) === 'name') continue;
    note(`job${SEP}${K(2)}${SEP}${K(3)}`, 'this job setting is not kept', `${K(2)}.${K(3)}`, part(4));
  }

  for (const gid of order) {
    if (gid.startsWith('step')) judge(gid);
    else if (gid === 'branches') branches();
    else out.push([reason.get(gid), `${label.get(gid)}${parts.get(gid) ? `: ${parts.get(gid)}` : ''}`]);
  }
  return out;
};

// Each customization a replaced copy held, the line led by that file's name.
const nameKept = (run, file, kept) => {
  for (const [why, what] of kept) flag(run, `${path.basename(file)}: replaced by the kit's caller; ${why}${what ? `: ${what}` : ''}`);
};

/**
 * Writes CALLER whenever it is not the rendered caller, each customization a
 * replaced copy held named first.
 * @param {object} run - the heal's run object
 * @param {string} text - the rendered caller
 * @param {string} branch - the repo's default branch
 */
const writeCaller = (run, text, branch) => {
  const dest = path.join(run.root, CALLER);
  const had = isFile(dest);
  const old = had ? readOrNull(dest) : null;
  if (old === text) {
    skip(`checks: ${CALLER} is the kit's caller`);
    return;
  }

  // A copy that cannot be read is kept, so nothing is dropped unnamed.
  let kept = [];
  if (had) {
    try {
      kept = old === null ? null : checksKeptOut(old, branch, text);
    } catch {
      kept = null;
    }
    if (kept === null) {
      flag(run, `checks: could not read ${CALLER}; kept it, so replace it with the kit's caller by hand`);
      return;
    }
  }
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    writeWhole(dest, text);
  } catch {
    flag(run, `checks: could not write ${CALLER}`);
    return;
  }
  if (!had) {
    ok(`checks: created ${CALLER}, the kit's caller; commit it so it runs on every pull request and push`);
    return;
  }
  ok(`checks: rewrote ${CALLER} to the kit's caller; commit it`);
  nameKept(run, CALLER, kept);
};

/**
 * The CI caller: the temp files a killed write of it left go first
 * (removeLeftTemps); the kit owns workkit-checks.yml, so any file there that is
 * not the rendered caller is rewritten, each customization it held named, for
 * hooks.beforeInstall, hooks.afterInstall or by hand.
 * @param {object} run - the heal's run object (`root`, `needsAttention`)
 */
const ensureCiWorkflow = (run) => {
  removeLeftTemps(run, 'checks', path.join(run.root, CALLER), repoSpell(run));
  // A repo with no GitHub remote has no Actions to call.
  if (gitIn(run.root, ['remote', 'get-url', 'origin'], { stdio: 'ignore' }).status !== 0) {
    skip('checks: no origin remote, so no CI to call');
    return;
  }
  if (!isFile(TEMPLATE)) {
    flag(run, `checks: template missing at ${nativePath(TEMPLATE)}; reinstall the workflow core`);
    return;
  }
  const { branch } = repoRead(run);
  if (!branch) {
    flag(run, `checks: cannot tell the default branch (GitHub did not answer and origin/HEAD is unset), so ${CALLER} is left as it is; run \`git remote set-head origin -a\``);
    return;
  }
  const rendered = checksRewrite(TEMPLATE, run.root, () => branch);
  if (rendered.status !== 0) {
    flag(run, `checks: could not render the kit's caller from ${nativePath(TEMPLATE)}`);
    return;
  }
  writeCaller(run, rendered.text, branch);
};

module.exports = { ensureCiWorkflow };
