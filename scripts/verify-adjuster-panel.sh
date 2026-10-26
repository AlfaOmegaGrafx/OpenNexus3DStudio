#!/usr/bin/env bash
# Adjuster panel lock (2026-10-26). Tips beside the title, retopo scrolls inside
# the panel, and the painted bottom gap matches the top.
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

check "Tips sits beside Adjuster" src/components/Mesh2MotionControllerOverlay.jsx 'title="Tips"'
check "Undo stays on the Adjuster" src/components/Mesh2MotionControllerOverlay.jsx 'title="Undo"'
check "retopo block is inside the Adjuster" src/components/Mesh2MotionControllerOverlay.jsx "m2m-retopo-panel"
check "only the retopo fields scroll" src/components/Mesh2MotionControllerOverlay.css "\\.m2m-retopo-panel \\.m2m-field"
check "retopo scrollbar is overflow scroll" src/components/Mesh2MotionControllerOverlay.css "overflow-y: scroll"
check "Adjuster padding stays under the retopo block" src/components/Mesh2MotionControllerOverlay.css "padding-bottom: 12px"
check "bottom gap uses the same 12px as the top" src/library/viewportLayoutSync.js "ADJUSTER_VIEWPORT_GAP_PX = 12"
check "layout height accounts for top-origin scale" src/library/viewportLayoutSync.js "export function adjusterLayoutHeightPx"
check "scale pass places the Adjuster" src/library/viewportLayoutSync.js "placeAdjusterEvenGaps\\(adjuster, adjusterScale\\)"

if [[ "$fail" -ne 0 ]]; then
  exit 1
fi
echo "verify-adjuster-panel: PASS"
