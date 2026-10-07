#!/usr/bin/env bash
# Space-Time XR stadium-facing corridor spawn lock (2026-10-07).
# Stadium = −X from mid; corridor entrance = +X. Force out.x ≤ 0.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
fail=0
check() {
  local label="$1" file="$2" pattern="$3"
  if grep -qE "$pattern" "$file"; then
    echo "OK  $label"
  else
    echo "FAIL $label" >&2
    fail=1
  fi
}

SPAWN=src/library/spacetimeXrSpawnReference.js
TEST=src/__tests__/spacetimeXrSpawnReference.test.js

check "forces stadium (−X) after perp" "$SPAWN" 'if \(out\.x > 0\) out\.negate\(\)'
check "documents stadium vs corridor entrance" "$SPAWN" 'corridor entrance'
check "avatar placed log says facing stadium" "$SPAWN" 'facing stadium'
check "test expects stadium look −X" "$TEST" 'target\.x\)\.toBeLessThan\(spawn\.avatarFoot\.x\)'
check "test expects camera on \+X behind" "$TEST" 'position\.x\)\.toBeGreaterThan\(spawn\.avatarFoot\.x\)'

# Must appear twice (perp path + toCenter fallback).
count=$(grep -cE 'if \(out\.x > 0\) out\.negate\(\)' "$SPAWN" || true)
if [[ "$count" -ge 2 ]]; then
  echo "OK  stadium force on both forward paths ($count)"
else
  echo "FAIL stadium force missing on a forward path (count=$count)" >&2
  fail=1
fi

if [[ "$fail" -ne 0 ]]; then
  echo "STXR_STADIUM_FACING_LOCK_FAIL" >&2
  exit 1
fi
echo "STXR_STADIUM_FACING_LOCK_OK"
