#!/usr/bin/env bash
# Verify OpenNexus locomotion Idle/Walking clips (Formal immersive + studio bar).
# Unlock: Unlock opennexus-loco-anims-20261129
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail=0

check_grep() {
  local file="$1" pattern="$2" msg="$3"
  if ! grep -qE "$pattern" "$file"; then
    echo "FAIL: $msg ($file)"
    fail=1
  else
    echo "OK: $msg"
  fi
}

echo "=== OpenNexus loco anims (2026-11-29) ==="

check_grep "$ROOT/src/library/lootAssetsConfig.js" \
  "animations/2_Idle\.fbx" \
  "loot Idle is numbered 2_Idle.fbx"
check_grep "$ROOT/src/library/lootAssetsConfig.js" \
  "animations/3_Walking\.fbx" \
  "loot Walking is numbered 3_Walking.fbx"
check_grep "$ROOT/src/library/lootAssetsConfig.js" \
  "animations/4_Waving\.fbx" \
  "loot Waving is numbered 4_Waving.fbx"
check_grep "$ROOT/src/library/xrAvatarLocomotionAnims.js" \
  "ensureStudioAnimationEntries" \
  "XR loco hydrates studio Mixamo entries"
check_grep "$ROOT/src/library/xrAvatarLocomotionAnims.js" \
  "XR_LOCO_RUN_PATH = '/lora-assets/animations/Running\.fbx'" \
  "XR run clip stays on lora Running.fbx"
check_grep "$ROOT/src/library/xrAvatarLocomotionAnims.js" \
  "stripFaceTracksFromLocoClip" \
  "OpenNexus strips Mixamo face tracks from loco clips"
check_grep "$ROOT/src/library/xrAvatarLocomotionAnims.js" \
  "ANIM_MANAGER_MIXER_DELTA = 1 / 30" \
  "AnimationManager mixer delta stays 1/30"
check_grep "$ROOT/src/library/studioAnimations.js" \
  "resolveCanonicalStudioAnimationEntries" \
  "studio bar uses canonical loot animation entries"

for f in 1_T-Pose.fbx 2_Idle.fbx 3_Walking.fbx 4_Waving.fbx; do
  path="$ROOT/public/loot-assets/animations/$f"
  if [[ -f "$path" && -s "$path" ]]; then
    echo "OK: DGX public file $f ($(wc -c <"$path") bytes)"
  else
    echo "FAIL: missing DGX public/loot-assets/animations/$f"
    fail=1
  fi
done

if [[ -f "$ROOT/public/lora-assets/animations/Running.fbx" ]]; then
  echo "OK: DGX Running.fbx present"
else
  echo "FAIL: missing DGX public/lora-assets/animations/Running.fbx"
  fail=1
fi

# Optional: Surface Formal must not serve SPA HTML for Idle/Walking
if [[ -n "${VERIFY_LOCO_HTTP_BASE:-}" ]]; then
  base="${VERIFY_LOCO_HTTP_BASE%/}"
  for path in \
    /loot-assets/animations/2_Idle.fbx \
    /loot-assets/animations/3_Walking.fbx \
    /lora-assets/animations/Running.fbx
  do
    tmp="$(mktemp)"
    code="$(curl -sk -o "$tmp" -w '%{http_code}' "$base$path" || true)"
    ctype="$(file -b --mime-type "$tmp" 2>/dev/null || echo unknown)"
    size="$(wc -c <"$tmp")"
    rm -f "$tmp"
    if [[ "$code" == "200" && "$size" -gt 10000 && "$ctype" != text/html* ]]; then
      echo "OK: HTTP $path → $code $size ($ctype)"
    else
      echo "FAIL: HTTP $path → code=$code size=$size ctype=$ctype (SPA HTML = Formal idle/walk dead)"
      fail=1
    fi
  done
fi

if [[ "$fail" -ne 0 ]]; then
  echo "RESULT: FAIL"
  exit 1
fi
echo "RESULT: PASS"
exit 0
