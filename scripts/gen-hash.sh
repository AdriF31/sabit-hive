#!/usr/bin/env bash
# Print one hash covering all generated files, to detect stale generated code without needing a commit.
set -euo pipefail
{
  find frontend/src/lib/api -type f -name 'schema.d.ts'
  find backend/internal -type f -path '*/store/*' \( -name '*.sql.go' -o -name 'models.go' -o -name 'db.go' -o -name 'querier.go' \)
} 2>/dev/null | sort | xargs -r sha256sum | sha256sum
