#!/usr/bin/env node
// .github/scripts/ci-hooks.js <event> [repo] [--go-on]: ci.yml's beforeInstall and afterInstall steps, the
// repo's hooks for the event run through the one hook runner (runHooks in workflow/lib/hooks.js):
// the merged settings, only where the repo's own file says "enabled": true, each command with
// the context variables, a `local` one skipped, folded in the Actions log; a failure exits 1, with
// `--go-on` only once the commands after it ran too, a cloud session's way (workflow/cloud/session.js).

const path = require('path');
const { isDir } = require('../../workflow/lib/lock');
const { sayAs } = require('../../workflow/lib/say');
const { runHooks } = require('../../workflow/lib/hooks');

const CI_EVENTS = ['beforeInstall', 'afterInstall'];

const say = sayAs('ci-hooks');

const GO_ON = '--go-on';

const main = (argv) => {
  const [event, dir = '.'] = argv.filter((word) => word !== GO_ON);
  if (!CI_EVENTS.includes(event ?? '')) {
    say(`the event is beforeInstall or afterInstall, got: ${event || 'none'}`);
    return 1;
  }
  const root = path.resolve(dir);
  if (!isDir(root)) {
    say(`${dir} is no folder`);
    return 1;
  }
  return runHooks(root, event, null, { goesOn: argv.includes(GO_ON) });
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
