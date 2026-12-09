#!/usr/bin/env bash
# Tells the CI which areas a change touches, so pull requests run only the
# checks that matter for them (docs/concept/08-operations-roadmap.md). Reads the changed paths, one
# per line, on stdin and prints "<area>=true|false" lines for $GITHUB_OUTPUT.
#
#   code       anything but documentation: lint, types, tests, browser check, CodeQL
#   actions    workflows and actions: CodeQL for Actions
#   python     Python files and their tooling: CodeQL for Python
#   deps       manifests and workflows: dependency review
#   container  what goes into the container image: Trivy scan and smoke test
#
# Fails open: outside pull requests, with no list, or with a list cut off by the
# API (3000 files), every area is "true". Jobs skip only on an explicit "false",
# so a failed detection runs everything.
set -euo pipefail

areas=(code actions python deps container)

all_true() {
  for area in "${areas[@]}"; do echo "${area}=true"; done
}

if [ "${1:-}" != "pull_request" ]; then
  all_true
  exit 0
fi

files="$(grep -v '^$' || true)"
count="$(printf '%s' "$files" | grep -c '' || true)"
if [ "$count" -eq 0 ] || [ "$count" -ge 3000 ]; then
  all_true
  exit 0
fi

docs='^docs/|\.md$|^mkdocs\.yml$|^requirements-docs\.(in|txt)$|^LICENSE$|^\.markdownlint|^\.github/ISSUE_TEMPLATE/'
actions='^\.github/'
python='\.py$|(^|/)pyproject\.toml$|^requirements-ci\.(in|txt)$|^ruff\.toml$'
deps='(^|/)package(-lock)?\.json$|^requirements-[a-z]+\.(in|txt)$|(^|/)pyproject\.toml$|^\.github/(workflows|actions)/'
container='^Dockerfile$|^\.dockerignore$|(^|/)package(-lock)?\.json$|^packages/(hub|core|domusvox-openplan3d)/|^registry/npm/|^scripts/build-packages\.mjs$|^tsconfig\.base\.json$|^version\.txt$|^\.github/workflows/security\.yml$|^scripts/ci-changes\.sh$'

has() {
  if printf '%s\n' "$files" | grep -qE "$1"; then echo true; else echo false; fi
}

if printf '%s\n' "$files" | grep -qvE "$docs"; then echo "code=true"; else echo "code=false"; fi
echo "actions=$(has "$actions")"
echo "python=$(has "$python")"
echo "deps=$(has "$deps")"
echo "container=$(has "$container")"
