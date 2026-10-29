#!/usr/bin/env bash
# OpenNexus Enter VR tips lock (2026-09-26). Not Space-Time XR.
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

check "settle hooked on grab release" src/library/sceneManagerXrInteraction.js "onReleased: \\(object\\) => this\\.propSettle\\.onReleased"
check "prop settle constructed" src/library/sceneManagerXrInteraction.js "new SceneManagerXrPropSettle"
check "tips hud constructed" src/library/sceneManagerXrInteraction.js "new SceneManagerXrTipsHud"
check "teleport prefers world collider" src/library/sceneManagerXrTeleport.js "raycastWorldCollider"
check "Tips side tab exists" src/library/sceneManagerXrMenu.js "action: 'tab-tips'"
python3 - <<'PY'
import pathlib, re, sys
text = pathlib.Path("src/library/sceneManagerXrMenu.js").read_text()
m = re.search(r"const XR_MENU_TABS = \[(.*?)\];", text, re.S)
ids = re.findall(r"action: '([^']+)'", m.group(1) if m else "")
if not ids or ids[-1] != "tab-tips":
    print(f"FAIL Tips tab last (got {ids})", file=sys.stderr)
    sys.exit(1)
print("OK  Tips tab is last")
PY
check "grip row says unused" src/library/sceneManagerXrMenu.js "Grip: not used in VR"
check "teleport row says forward" src/library/sceneManagerXrMenu.js "Right stick forward: teleport"
check "Space-Time grip cycles reverse" src/library/spacetimeXrInteraction.js "Galaxy left grip \\+ Pico left grip: reverse cycle"
check "Left grip reverse uses cycleControl(-1)" src/library/spacetimeXrInteraction.js 'cycleControl\(-1\)'
absent "no grip nearby grab" src/library/sceneManagerXrGrab.js "isSqueezeHold"
absent "Space-Time does not use OpenNexus Tips menu" src/pages/SpaceTimeImmersive.jsx "sceneManagerXrMenu"

if [[ "$fail" -ne 0 ]]; then
  echo "ENTER_VR_TIPS_LOCK_FAIL" >&2
  exit 1
fi
echo "ENTER_VR_TIPS_LOCK_OK"
