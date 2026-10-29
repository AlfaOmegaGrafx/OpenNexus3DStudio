#!/usr/bin/env bash
# OpenNexus avatar-move stick lock — STXR parity (unlocked + re-locked 2026-10-07).
# Main Enter VR: avatar-move right stick turns the viewport; left stick moves + faces walker.
# Viewpoint snap-turn keeps rig.rotation.y += radians. Space-Time unchanged.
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
absent() {
  local label="$1" file="$2" pattern="$3"
  if grep -qE "$pattern" "$file"; then
    echo "FAIL $label" >&2
    fail=1
  else
    echo "OK  $label"
  fi
}

check "viewpoint snap-turn keeps plus sign" src/library/sceneManagerXrLocomotion.js "rig\\.rotation\\.y \\+= radians"
check "avatar-move right stick turns viewport (STXR parity)" src/library/sceneManagerXrLocomotion.js "Space-Time XR avatar-move parity: right stick always turns the viewport"
check "avatar-move left stick faces walker" src/library/sceneManagerXrLocomotion.js "facesAvatarOnWalk|Face walker along move"
check "Space-Time passes view-turn flag" src/library/spacetimeXrInteraction.js "turnViewportOnly: this\\.avatarView\\.turnsViewportOnRightStick\\(\\)"
python3 - <<'PY'
import pathlib, re, sys
text = pathlib.Path("src/library/spacetimeXrAvatarView.js").read_text()
m = re.search(r"turnsViewportOnRightStick\(\) \{\n([^}]+)\}", text)
body = m.group(1) if m else ""
if "return this.isAvatarLocomotion()" not in body:
    print("FAIL Space-Time avatar mode still turns the view", file=sys.stderr)
    sys.exit(1)
print("OK  Space-Time avatar mode turns the view")
# OpenNexus must not yaw avatar on right stick in avatar mode anymore.
loco = pathlib.Path("src/library/sceneManagerXrLocomotion.js").read_text()
# The live update path must not call resolveOpenNexusAvatarTurnYawDelta for turns.
update = loco.split("update(deltaSeconds, pointers")[1].split("_applyLeftStickMove")[0]
if "resolveOpenNexusAvatarTurnYawDelta" in update:
    print("FAIL OpenNexus avatar-move still uses avatar yaw helper on right stick", file=sys.stderr)
    sys.exit(1)
if "playerRoot.rotation.y -= radians" in update:
    print("FAIL OpenNexus avatar-move still yaws playerRoot on right stick", file=sys.stderr)
    sys.exit(1)
print("OK  OpenNexus avatar-move right stick does not yaw the walker")
PY
absent "no desktop avatar-stick collector" src/library/spacetimeViewportControls.js "collectDesktopAvatarStickPointers"
absent "Space-Time page does not route desktop sticks to the avatar" src/pages/SpaceTimeImmersive.jsx "collectDesktopAvatarStickPointers"

if [[ "$fail" -ne 0 ]]; then
  echo "AVATAR_STICK_LOCK_FAIL" >&2
  exit 1
fi
echo "AVATAR_STICK_LOCK_OK"
