#!/usr/bin/env bash
# Add a user to, or change a password in, the nginx basic-auth file for Sabit Hive.
#   sudo infra/nginx/htpasswd.sh <username> [file]      (file defaults to /etc/nginx/hive.htpasswd)
# The password is typed, never passed on the command line, and only its hash is stored.
# No reload is needed: nginx reads the file on every request.
set -euo pipefail

user=${1:-}
file=${2:-/etc/nginx/hive.htpasswd}
die() { echo "htpasswd.sh: $*" >&2; exit 1; }

[[ "$user" =~ ^[A-Za-z0-9._-]+$ ]] || die "usage: htpasswd.sh <username> [file]  (letters, digits . _ - only)"
command -v openssl >/dev/null || die "openssl is required"

read -rsp "Password for $user (12+ characters): " pw; echo
read -rsp "Repeat: " pw2; echo
[ "$pw" = "$pw2" ] || die "the passwords differ"
[ "${#pw}" -ge 12 ] || die "use at least 12 characters"

hash=$(printf '%s' "$pw" | openssl passwd -apr1 -stdin)
tmp=$(mktemp "${file}.XXXXXX")
trap 'rm -f "$tmp"' EXIT
if [ -f "$file" ]; then grep -v "^${user}:" "$file" > "$tmp" || true; fi
printf '%s:%s\n' "$user" "$hash" >> "$tmp"
chmod 640 "$tmp"
if getent group www-data >/dev/null 2>&1; then chgrp www-data "$tmp" 2>/dev/null || true; fi
mv "$tmp" "$file"
trap - EXIT
echo "saved $user in $file"
