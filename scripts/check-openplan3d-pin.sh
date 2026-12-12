#!/bin/sh
# The openPlan3D commit in the Dockerfile must lie on the fork's branch embed-mode.
# Its main has none of what DomusVox needs from the editor (marks, links, live states,
# overlays, the informal German), so a commit only on main breaks the embedded editor.
set -eu
commit=$(sed -n 's/^ARG OPENPLAN3D_COMMIT=\([0-9a-f]\{40\}\)$/\1/p' Dockerfile)
if [ -z "$commit" ]; then
  echo "Dockerfile: ARG OPENPLAN3D_COMMIT=<40 hex digits> not found" >&2
  exit 1
fi
status=$(gh api "repos/motom001/openPlan3D/compare/embed-mode...${commit}" --jq .status)
case "$status" in
  identical | behind) echo "openPlan3D ${commit} is on embed-mode ($status)" ;;
  *)
    echo "openPlan3D ${commit} is not on the branch embed-mode (compare: $status)." >&2
    echo "Pin a commit of embed-mode; merge main into embed-mode first if it is needed." >&2
    exit 1
    ;;
esac
