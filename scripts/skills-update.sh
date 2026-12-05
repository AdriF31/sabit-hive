#!/usr/bin/env bash
set -euo pipefail
tmp="$(mktemp -d)"
git clone --depth 1 https://github.com/miqdadbadjuber/anti-slop "$tmp/anti-slop"
cp -r "$tmp/anti-slop/skills/." .agents/skills/
cp "$tmp/anti-slop/LICENSE" .agents/skills/ANTISLOP-LICENSE
rm -rf "$tmp"
echo "antislop skills updated. Review git diff before committing."
