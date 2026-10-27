#!/usr/bin/env bash
# Header controls scrollbar lock (2026-10-26).
# The OpenNexus header button row stays one flex line, scrolls inside the
# header, and uses the same bar colors as the other scrollbars.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
fail=0
file="src/App.css"

near() {
  local label="$1" start="$2" pattern="$3"
  if grep -A12 -E "$start" "$file" | grep -qE "$pattern"; then
    echo "OK  $label"
  else
    echo "FAIL $label" >&2
    fail=1
  fi
}

near "header scrollport stays inside the window" "\\.header-controls-scroll \\{" "min-width: 0"
near "header row scrolls horizontally" "\\.header-controls-scroll \\{" "overflow-x: auto"
near "header bar color matches the other bars" "\\.header-controls-scroll \\{" "scrollbar-color: #555 #2a2a2a"
near "header thumb is #555" "\\.header-controls-scroll::-webkit-scrollbar-thumb \\{" "background: #555"
near "header thumb hover is #777" "\\.header-controls-scroll::-webkit-scrollbar-thumb:hover \\{" "background: #777"
near "header buttons stay one flex row" "\\.header-controls \\{" "flex-wrap: nowrap"

if [[ "$fail" -ne 0 ]]; then
  exit 1
fi
echo "verify-header-controls-scroll: PASS"
