#!/usr/bin/env bash
# Build the documentation site and publish it to the gh-pages branch (GitHub Pages serves that branch).
# Usage: scripts/site-publish.sh [--no-push]
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
python3 site/build.py --check
python3 site/build.py
REMOTE=${SITE_REMOTE:-origin}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -r site/dist/. "$TMP/"
cd "$TMP"
git init -q
git checkout -q -b gh-pages
git add -A
git -c user.name="${GIT_AUTHOR_NAME:-$(git -C "$ROOT" config user.name)}" -c user.email="${GIT_AUTHOR_EMAIL:-$(git -C "$ROOT" config user.email)}" \
  commit -q -m "Publish documentation site from $(git -C "$ROOT" rev-parse --short HEAD)"
if [ "${1:-}" = "--no-push" ]; then echo "built, not pushed: $TMP"; trap - EXIT; exit 0; fi
git push -q -f "$(git -C "$ROOT" remote get-url "$REMOTE")" gh-pages:gh-pages
echo "published to the gh-pages branch of $REMOTE"
