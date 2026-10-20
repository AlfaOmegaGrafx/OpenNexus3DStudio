#!/usr/bin/env bash
# Space-Time XR avatar co-presence lock (2026-10-20).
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

PRESENCE=src/library/spacetimeXrPresence.js
SERVER=scripts/spacetime-presence-server.mjs

check "peer avatar fetched with xhr" "$PRESENCE" 'const buf = await xhrArrayBuffer\(fetchUrl\)'
check "peer bytes load through walker VRM" "$PRESENCE" 'loadSpacetimeWalkerVrm\(remote\.root, blobUrl\)'
check "welcome retries a capsule peer" "$PRESENCE" 'forceAvatarRetry: !existing \|\| existing\.kind !== '"'"'vrm'"'"''
check "avatar message forces retry" "$PRESENCE" 'forceAvatarRetry: true'
check "peer tick seats soles" "$PRESENCE" 'seatSpacetimeWalkerSoles\(remote\.vrm\)'
check "six-hour rest" "$SERVER" 'REST_MS = 6 \* 60 \* 60 \* 1000'
check "same-headset visitor replace" "$SERVER" 'function releaseOtherHeadset'
check "avatar url cache bust" "$SERVER" '/presence/avatar/\$\{id\}\?v=\$\{Date\.now\(\)\}'

if [[ "$fail" -ne 0 ]]; then
  echo "STXR_COPRESENCE_LOCK_FAIL" >&2
  exit 1
fi
echo "STXR_COPRESENCE_LOCK_OK"
