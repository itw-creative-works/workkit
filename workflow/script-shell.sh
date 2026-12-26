#!/usr/bin/env bash
# workflow/script-shell.sh: npm's script shell, once `npm config set script-shell` names it. A `test` event is
# script-shell.js, under the node npm runs on; an install-time script is followed by its `--git-hooks`; where the deploy
# check may rule, a deploy's or a release's events take `--deploy`, and so does an `npx` call once `--is-deploy` says it is
# the repo's deploy; any other event is plain sh, with nothing sourced and no node started.

# Functions only, called on the last line: bash reads a script as it runs, but
# parses a function whole.

# here: this file's folder, physical, where script-shell.js and githooks/ sit.
here() {
  cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P
}

# hooks_back: after an install-time script, which may set core.hooksPath itself
# (husky's prepare), script-shell.js puts the kit's hooks back, in a repo whose
# root holds .workkit/settings.json (wk_settings_root, git's hooks' body); any
# other starts no node.
hooks_back() {
  local dir
  dir=$(here)
  # shellcheck source=./githooks/hook.sh
  . "$dir/githooks/hook.sh"
  wk_settings_root || return 0
  "${npm_node_execpath:-node}" "$dir/script-shell.js" --git-hooks
}

# deploy_run: every pre, main and post event of `deploy` and of `release`, and each `npx` event script-shell.js says is
# the repo's deploy (`--is-deploy`). Where the deploy check may rule (wk_deploy_judges, git's hooks' body), script-shell.js
# judges it: the run's id, the owner's grant for it before the script runs, and the grant given back when it fails.
# Anything else runs plain, no run of its own marked (WORKKIT_RUN).
deploy_run() {
  local dir node
  dir=$(here)
  node=${npm_node_execpath:-node}
  # shellcheck source=./githooks/hook.sh
  . "$dir/githooks/hook.sh"
  if wk_deploy_judges && { [ "${npm_lifecycle_event:-}" != npx ] || "$node" "$dir/script-shell.js" --is-deploy "$@"; }; then
    exec "$node" "$dir/script-shell.js" --deploy "$@"
  fi
  exec sh "$@"
}

main() {
  case "${npm_lifecycle_event:-}" in
    predeploy|deploy|postdeploy|prerelease|release|postrelease|npx) deploy_run "$@" ;;
    test) exec "${npm_node_execpath:-node}" "$(here)/script-shell.js" "$@" ;;
    prepare|install|postinstall)
      rc=0
      sh "$@" || rc=$?
      hooks_back
      exit "$rc"
      ;;
    *) exec sh "$@" ;;
  esac
}

main "$@"
