#!/usr/bin/env bash
# OpenNexus avatar-move right-stick lock (2026-09-26).
# Main Enter VR: third-person Locomotion avatar yaws the avatar the flipped way.
# Viewpoint snap-turn stays the original sign. Space-Time still turns the view.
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

check "avatar yaw uses flipped sign" src/library/sceneManagerXrLocomotion.js "playerRoot\\.rotation\\.y -= radians"
absent "avatar yaw is not the old plus sign" src/library/sceneManagerXrLocomotion.js "playerRoot\\.rotation\\.y \\+= radians"
check "viewpoint snap-turn keeps plus sign" src/library/sceneManagerXrLocomotion.js "rig\\.rotation\\.y \\+= radians"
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
PY
absent "no desktop avatar-stick collector" src/library/spacetimeViewportControls.js "collectDesktopAvatarStickPointers"
absent "Space-Time page does not route desktop sticks to the avatar" src/pages/SpaceTimeImmersive.jsx "collectDesktopAvatarStickPointers"

if [[ "$fail" -ne 0 ]]; then
  echo "AVATAR_STICK_LOCK_FAIL" >&2
  exit 1
fi
echo "AVATAR_STICK_LOCK_OK"
