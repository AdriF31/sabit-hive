#!/usr/bin/env bash
# Print the backlog as a table from item front matter. Read-only.
set -uo pipefail
cd "$(dirname "$0")/.."

front() {
  awk -v k="$2" '
    NR==1 && $0!="---" {exit}
    NR>1 && $0=="---" {exit}
    $0 ~ "^"k":" { sub("^"k":[ \t]*",""); sub("[ \t]*#.*$",""); print; exit }' "$1"
}

printf '%-8s %-9s %-4s %-10s %-14s %-12s %s\n' ID REQ SIZE STAGE OWNER STATUS TITLE
for f in docs/backlog/BL-[0-9]*.md; do
  [ -e "$f" ] || { echo "(no backlog items)"; break; }
  printf '%-8s %-9s %-4s %-10s %-14s %-12s %s\n' \
    "$(front "$f" id)" "$(front "$f" req)" "$(front "$f" size)" "$(front "$f" stage)" \
    "$(front "$f" owner)" "$(front "$f" status)" "$(front "$f" title)"
done
