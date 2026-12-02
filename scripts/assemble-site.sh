#!/usr/bin/env bash
# Puts app.domusvox.de together from the MkDocs build (site/) and the
# Hallway View build (packages/wall/dist):
#   /          the online demo
#   /help/     the website (concept and guides)
#   /schema/   the JSON schemas
# Links from before keep working: /demo/… and the old website paths
# (/guides/…, /de/…, /concept/…) lead to their new place.
set -euo pipefail

redirect() { # redirect <file> <target path>
  mkdir -p "$(dirname "$1")"
  printf '<!doctype html><meta charset="utf-8"><title>DomusVox</title><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=%s"><link rel="canonical" href="%s"><script>location.replace("%s"+location.search+location.hash)</script><p><a href="%s">%s</a></p>\n' \
    "$2" "$2" "$2" "$2" "$2" > "$1"
}

mv site help
mkdir site
mv help site/help
cp -r packages/wall/dist/. site/

# Old website addresses lead to the same page below /help/.
(cd site/help && find . -name '*.html' ! -path './index.html' ! -path './404.html' ! -path './assets/*') |
  while read -r page; do
    page=${page#./}
    [ -e "site/$page" ] || redirect "site/$page" "/help/${page%index.html}"
  done
# The demo used to live at /demo/.
for page in packages/wall/dist/*.html; do
  name=$(basename "$page")
  redirect "site/demo/$name" "/${name/#index.html/}"
done
cp site/help/404.html site/404.html

mkdir -p site/schema
cp packages/core/schema/house.schema.json site/schema/house-0.1.json
cp packages/core/schema/package-manifest.schema.json site/schema/package-manifest-1.json
cp packages/core/schema/package-elements.schema.json site/schema/package-elements-1.json
