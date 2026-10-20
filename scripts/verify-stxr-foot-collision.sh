#!/usr/bin/env bash
# Space-Time XR walker foot-to-floor lock (2026-10-20).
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

WALKER=src/library/spacetimeXrWalker.js
SNAP=src/library/spacetimeXrWalkerSnap.js
GROUND=src/library/spacetimeXrGroundFollow.js
TEST=src/__tests__/spacetimeXrWalker.test.js

check "sole bones include toes and feet" "$WALKER" "leftToes', 'rightToes', 'leftFoot', 'rightFoot'"
check "sole lift uses skinned min" "$WALKER" 'const skinnedMin = walkerBodyMinY\(scene\)'
check "sole lift capped at 3 m" "$WALKER" 'Math\.abs\(lift\) > 3'
check "tick seats soles" "$WALKER" 'seatSpacetimeWalkerSoles\(vrm\)'
check "plant step window is 6 m" "$GROUND" 'opts\.plant \? 6'
check "plant only lifts a sunk foot" "$SNAP" 'planted\.y > _worldPos\.y \+ 0\.05 && planted\.y <= headY \+ 0\.15'
check "sunk VRM test remains" "$TEST" 'seats a sunk VRM on the walker root'

if [[ "$fail" -ne 0 ]]; then
  echo "STXR_FOOT_COLLISION_LOCK_FAIL" >&2
  exit 1
fi
echo "STXR_FOOT_COLLISION_LOCK_OK"
