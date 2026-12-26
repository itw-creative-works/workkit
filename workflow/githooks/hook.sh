#!/usr/bin/env bash
# workflow/githooks/hook.sh: the body every hook in this folder shares. On
# pre-commit, commit-msg and pre-push, where the session rule may hold, the
# judge rules on the commit or push; then, for every hook in every session, the
# hook the repo had before ours runs. Sourced, functions only, no file loaded;
# KIT_DIR is the hook's. The git shim sources it too, for the session rule's bash
# half (wk_session_judges), and npm's script shell, for the deploy check's
# (wk_deploy_judges) and the settings file's read (wk_settings_root): each one's one home in bash.

# wk_settings_root [git and its options]: 0 when the root of the repo git finds holds
# .workkit/settings.json, the file the judge then reads the opt-in from; plain `git`
# unless a git is given.
wk_settings_root() {
  local root
  root="$("${@:-git}" rev-parse --show-toplevel 2>/dev/null)" && [ -e "$root/.workkit/settings.json" ]
}

# wk_session_judges [git and its options]: 0 where the session rule may hold, the shell
# half of sessionJudges in hooks/mods/gate.js, which reads the opt-in itself:
# WORKKIT_HOOKS_OFF not 1 and the deploy check's rule (wk_deploy_judges). The git
# shim hands it its git; git's hooks, none.
# shellcheck disable=SC2120
wk_session_judges() {
  [ "${WORKKIT_HOOKS_OFF:-}" != 1 ] && wk_deploy_judges "$@"
}

# wk_deploy_judges [git and its options]: 0 where the deploy check may rule, the shell
# half of deployJudges in hooks/mods/gate.js: a Claude session (CLAUDECODE=1) and a repo
# whose root holds the settings file (wk_settings_root), WORKKIT_HOOKS_OFF unread.
# npm's script shell asks it at a deploy's or a release's events, and at an npx event.
# shellcheck disable=SC2120
wk_deploy_judges() {
  [ "${CLAUDECODE:-}" = 1 ] && wk_settings_root "$@"
}

# wk_githooks_kit <root> <folder>: 0 and prints the kit root when <folder>, a
# relative one read against <root> as git reads it, is a kit's hooks folder under
# any spelling (its physical path ends /workflow/githooks and it holds both hooks
# and judge.js); 1 otherwise.
wk_githooks_kit() {
  local real
  [[ -n "$2" ]] || return 1
  real="$(cd "$1" 2>/dev/null && cd -P "$2" 2>/dev/null && pwd -P)" || return 1
  [[ "$real" == */workflow/githooks && -x "$real/pre-commit" && -x "$real/commit-msg" && -f "$real/judge.js" ]] || return 1
  (cd -P "$real/../.." && pwd -P)
}

# wk_githooks_spelled <folder>: 0 when <folder> is spelled as a kit's hooks
# folder, the kit's own path or the engine link's.
wk_githooks_spelled() {
  case "$1" in
    */workflow/githooks|*/workkit/githooks) return 0 ;;
  esac
  return 1
}

# wk_githooks_kitlike <root> <folder>: 0 when <folder> is a kit's (wk_githooks_kit),
# or spelled as one and gone, a plugin update's leftover or a dangling link. An
# existing folder of the repo's own that only ends /workflow/githooks is not.
wk_githooks_kitlike() {
  wk_githooks_kit "$1" "$2" >/dev/null && return 0
  wk_githooks_spelled "$2" || return 1
  ! (cd "$1" 2>/dev/null && [ -e "$2" ])
}

# wk_githook_chain <hook> [args]: exec the repo's own <hook>, in the folder saved
# to workkit.hooksPath unless that is kit-like (wk_githooks_kitlike, so no hook
# chains to itself), else in the git dir's hooks folder; none is 0. Git runs a
# hook from the work tree's root, which a relative path is read against.
wk_githook_chain() {
  local hook="$1" saved common
  shift
  saved="$(git config --local --path workkit.hooksPath 2>/dev/null)" || saved=""
  if [ -n "$saved" ] && ! wk_githooks_kitlike "$PWD" "$saved" && [ -x "$saved/$hook" ]; then
    exec "$saved/$hook" "$@"
  fi
  common="$(git rev-parse --git-common-dir 2>/dev/null)" || exit 0
  if [ -x "$common/hooks/$hook" ]; then
    exec "$common/hooks/$hook" "$@"
  fi
  exit 0
}

# wk_githook_push [args]: pre-push's ruling, never returning. Git's ref lines are
# read once from stdin: none means the push sends nothing, so the judge does not
# rule; else the judge, then the chain, each handed the same lines on its stdin.
wk_githook_push() {
  local refs="" line
  while IFS= read -r line || [ -n "$line" ]; do refs+="$line"$'\n'; done
  if [ -z "$refs" ]; then
    wk_githook_chain pre-push "$@" </dev/null
  fi
  printf '%s' "$refs" | node "$KIT_DIR/workflow/githooks/judge.js" pre-push "$@" || exit $?
  printf '%s' "$refs" | wk_githook_chain pre-push "$@"
  exit $?
}

# wk_githook_mark: git's run joins WORKKIT_RUN, the runs whatever this hook starts stands in
# (workflow/lib/run-id.js): git's process, the parent of its every hook. Git Bash cannot see
# that one, so there each hook marks a run of its own, which names no process.
wk_githook_mark() {
  local run="$PPID"
  case "$OSTYPE" in msys*|cygwin*) run="hook-$$-$RANDOM" ;; esac
  export WORKKIT_RUN="${WORKKIT_RUN:+$WORKKIT_RUN }$run"
}

# wk_githook_run <hook> [args]: git's run marked (wk_githook_mark); for pre-commit, commit-msg
# and pre-push, where the session rule may hold (wk_session_judges), the judge under the first
# node on PATH (a judged pre-push through wk_githook_push), then for every hook the chain, its
# stdin untouched. A non-zero judge ends the git call.
wk_githook_run() {
  local hook="$1" judged=1
  shift
  wk_githook_mark
  # shellcheck disable=SC2119
  case "$hook" in
    pre-commit|commit-msg|pre-push) wk_session_judges && judged=0 ;;
  esac
  if [ "$judged" = 0 ]; then
    if ! command -v node >/dev/null 2>&1; then
      printf '%s: the workkit check cannot run: no node on PATH\n' "$hook" >&2
      exit 1
    fi
    if [ "$hook" = pre-push ]; then wk_githook_push "$@"; fi
    node "$KIT_DIR/workflow/githooks/judge.js" "$hook" "$@" || exit $?
  fi
  wk_githook_chain "$hook" "$@"
}
