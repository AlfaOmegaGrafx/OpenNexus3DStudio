#!/usr/bin/env bash
# Fail-closed: Pico Web App loopback + adb reverse + window Start Scene (2026-09-24).
# Prevents net::ERR_CONNECTION_REFUSED on https://127.0.0.1:3000 when reverse is missing.
# Agent Helpers before Pico Web App edits: continuity ✓ · workboard ✓ · RemoteLog ✓ · ADB ✓
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FAIL=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*" >&2; FAIL=1; }

echo "=== Pico Web App runtime (adb reverse + HTTPS origin + window Start Scene) ==="

RUNTIME="$ROOT/src/library/picoWebAppRuntime.js"
if [[ -f "$RUNTIME" ]]; then
  if grep -q "return 'https://127.0.0.1:3000'" "$RUNTIME"; then
    pass "preferredPicoInstallOrigin → https://127.0.0.1:3000 (colon)"
  else
    fail "preferredPicoInstallOrigin must be https://127.0.0.1:3000"
  fi
  if grep -qE "return ['\"]https://127\.0\.0\.1\.3000" "$RUNTIME"; then
    fail "preferredPicoInstallOrigin must not return 127.0.0.1.3000 (period)"
  else
    pass "no period-port return in preferredPicoInstallOrigin"
  fi
  if grep -q 'http://127.0.0.1:3000' "$RUNTIME" && ! grep -q 'HTTPS-only' "$RUNTIME"; then
    fail "do not prefer http://127.0.0.1:3000 for Pico Install (Vite HTTPS-only)"
  else
    pass "HTTP loopback not preferred for Install"
  fi
  if grep -q 'OPENNEXUS_WEBSPATIAL_WINDOW_SIZE' "$RUNTIME" && grep -q "type: 'window'" "$RUNTIME" && grep -q 'buildOpenNexusXrMainSceneConfig' "$RUNTIME"; then
    pass "WebSpatial window Start Scene helpers present"
  else
    fail "missing OPENNEXUS_WEBSPATIAL_WINDOW_SIZE / window Start Scene helpers"
  fi
  if grep -q "buildOpenNexusXrMainSceneConfig" "$RUNTIME" && grep -A6 "buildOpenNexusXrMainSceneConfig" "$RUNTIME" | grep -q "type: 'volume'"; then
    fail "Start Scene must not be volume (looks square vs lab windows)"
  else
    pass "Start Scene config is not volume"
  fi
else
  fail "missing $RUNTIME"
fi

MANIFEST="$ROOT/public/app.webmanifest"
if [[ -f "$MANIFEST" ]]; then
  if grep -q '"xr_main_scene"' "$MANIFEST" && grep -A3 '"xr_main_scene"' "$MANIFEST" | grep -q '"type": "window"'; then
    pass "public/app.webmanifest xr_main_scene.type=window"
  else
    fail "public/app.webmanifest must set xr_main_scene.type=window"
  fi
  if grep -q '"baseplateVisibility": "hidden"' "$MANIFEST"; then
    pass "baseplateVisibility=hidden"
  else
    fail "xr_main_scene should hide baseplate"
  fi
  if grep -A6 '"xr_main_scene"' "$MANIFEST" | grep -q '"1280px"' \
    && grep -A8 '"xr_main_scene"' "$MANIFEST" | grep -q '"720px"'; then
    pass "public/app.webmanifest xr_main_scene default_size = original page 1280×720 px"
  else
    fail "xr_main_scene default_size must be the original page 1280×720 px, not a volume cube"
  fi
  if grep -A20 '"xr_main_scene"' "$MANIFEST" | grep -q '"minWidth": "1280px"' \
    && grep -A24 '"xr_main_scene"' "$MANIFEST" | grep -q '"maxWidth": "1280px"' \
    && grep -A24 '"xr_main_scene"' "$MANIFEST" | grep -q '"maxHeight": "720px"'; then
    pass "xr_main_scene resizability locks the window at 1280×720"
  else
    fail "xr_main_scene resizability must lock min and max to 1280×720"
  fi
else
  fail "missing $MANIFEST"
fi

TEST="$ROOT/src/__tests__/picoWebAppRuntime.test.js"
if [[ -f "$TEST" ]]; then
  if grep -q "https://127.0.0.1:3000" "$TEST"; then
    pass "unit test expects https://127.0.0.1:3000"
  else
    fail "picoWebAppRuntime.test.js must assert https://127.0.0.1:3000"
  fi
  if grep -q 'buildOpenNexusXrMainSceneConfig\|type).toBe..window' "$TEST"; then
    pass "unit test covers window Start Scene config"
  else
    fail "picoWebAppRuntime.test.js must assert window Start Scene"
  fi
else
  fail "missing $TEST"
fi


KEEPALIVE_PS1="$ROOT/scripts/pico-webapp-reverse-keepalive.ps1"
KEEPALIVE_INSTALL="$ROOT/scripts/install-pico-webapp-reverse-keepalive.sh"
if [[ -f "$KEEPALIVE_PS1" && -f "$KEEPALIVE_INSTALL" ]]; then
  pass "Surface reverse keepalive scripts present"
else
  fail "missing pico-webapp-reverse-keepalive.ps1 / install-pico-webapp-reverse-keepalive.sh"
fi

ENSURE="$ROOT/scripts/ensure-pico-webapp-reverse.sh"
if [[ -x "$ENSURE" ]] || [[ -f "$ENSURE" ]]; then
  pass "ensure-pico-webapp-reverse.sh present"
else
  fail "missing scripts/ensure-pico-webapp-reverse.sh"
fi

RULE_A="$ROOT/.cursor/rules/pico-webapp-adb-reverse-protected.mdc"
RULE_B="$HOME/.cursor/rules/pico-webapp-adb-reverse-protected.mdc"
if [[ -f "$RULE_A" ]] && [[ -f "$RULE_B" ]]; then
  pass "protected rules present (repo + user)"
else
  fail "pico-webapp-adb-reverse-protected.mdc missing (repo and/or ~/.cursor/rules)"
fi


echo "=== Lab sibling windows (2026-09-24 lock) ==="
RUNTIME="$ROOT/src/library/picoWebAppRuntime.js"
LABS="$ROOT/src/library/picoLabWindows.js"
ROOT_JSX="$ROOT/src/components/PicoSpatialRoot.jsx"
TEST="$ROOT/src/__tests__/picoWebAppRuntime.test.js"

if [[ -f "$RUNTIME" ]]; then
  if grep -q "export function picoLabSceneType" "$RUNTIME" \
    && grep -A3 "export function picoLabSceneType" "$RUNTIME" | grep -q "return 'window'"; then
    pass "picoLabSceneType → window (labs not volume)"
  else
    fail "picoLabSceneType must always return window"
  fi
  if grep -q "export function prepareLabSceneForOpen" "$RUNTIME" \
    && grep -q "export function openLabSiblingWindow" "$RUNTIME"; then
    pass "prepareLabSceneForOpen + openLabSiblingWindow present"
  else
    fail "missing prepareLabSceneForOpen / openLabSiblingWindow"
  fi
  if grep -q "Do NOT pass noopener" "$RUNTIME"; then
    pass "openLabSiblingWindow forbids noopener"
  else
    fail "openLabSiblingWindow must not use noopener (comment + behavior)"
  fi
else
  fail "missing picoWebAppRuntime.js"
fi

if [[ -f "$LABS" ]]; then
  if grep -q "xr-lab.*window\|name: 'xr-lab', type: 'window'" "$LABS" \
    && grep -q "registerPicoSpatialLabScenes" "$LABS"; then
    pass "picoLabWindows registers xr-lab as window"
  else
    fail "picoLabWindows must register xr-lab as window via registerPicoSpatialLabScenes"
  fi
else
  fail "missing picoLabWindows.js"
fi

if [[ -f "$ROOT_JSX" ]]; then
  if grep -q "SpatialBoot onReady" "$ROOT_JSX" \
    && grep -q "registerPicoSpatialLabScenes" "$ROOT_JSX"; then
    pass "PicoSpatialRoot SpatialBoot onReady re-registers labs"
  else
    fail "PicoSpatialRoot must call registerPicoSpatialLabScenes on SpatialBoot onReady"
  fi
else
  fail "missing PicoSpatialRoot.jsx"
fi

if [[ -f "$TEST" ]]; then
  if grep -q "picoLabSceneType('/spacetime-xr')).toBe('window')" "$TEST" \
    && grep -q "prepareLabSceneForOpen refreshes" "$TEST" \
    && grep -q "openLabSiblingWindow places" "$TEST"; then
    pass "unit tests cover sibling prepare/open + window type"
  else
    fail "picoWebAppRuntime.test.js must cover sibling window invariants"
  fi
else
  fail "missing picoWebAppRuntime.test.js"
fi

RULE_SIB_A="$ROOT/.cursor/rules/lab-sibling-windows-protected.mdc"
RULE_SIB_B="$HOME/.cursor/rules/lab-sibling-windows-protected.mdc"
if [[ -f "$RULE_SIB_A" && -f "$RULE_SIB_B" ]]; then
  pass "lab-sibling-windows protected rules present (repo + user)"
else
  fail "lab-sibling-windows-protected.mdc missing (repo and/or ~/.cursor/rules)"
fi

POP_JS="$ROOT/src/library/picoViewportPopOut.js"
POP_JSX="$ROOT/src/components/PicoViewportPopOut.jsx"
if grep -q 'PICO_POP_OUT_YAW_DEGREES = 180' "$POP_JS" \
  && grep -q 'PICO_POP_OUT_DROP_PX = 0' "$POP_JS" \
  && grep -q 'PICO_POP_OUT_FORWARD_PX = 360' "$POP_JS" \
  && grep -q 'PICO_POP_OUT_WIDTH_SCALE = 0.64' "$POP_JS" \
  && grep -q 'PICO_POP_OUT_HEIGHT_SCALE = 1.05' "$POP_JS" \
  && ! grep -q 'picoPopOutTriggerMode\|picoPopOutStickCommand\|picoPopOutDragMatrix\|picoPopOutControllerGesture\|getGamepads' "$POP_JS" \
  && ! grep -q 'picoPopOutTriggerMode\|picoPopOutStickCommand\|picoPopOutDragMatrix\|onSpatialDrag\|getGamepads' "$POP_JSX"; then
  pass "shared-space pose stays, and controller movement code is gone"
else
  fail "shared-space model pose drifted or controller movement code remains"
fi
if grep -q "pointerEvents: 'none'" "$POP_JSX" \
  && grep -qE 'opennexus-viewport-orbit|PICO_SHARED_SPACE_ORBIT_EVENT' "$POP_JSX" \
  && grep -q 'picoPopOutMatrixFromViewer' "$POP_JSX" \
  && ! grep -q 'onSpatialDrag' "$POP_JSX" \
  && ! grep -q 'onSpatialRotate' "$POP_JSX" \
  && ! grep -q 'onSpatialMagnify' "$POP_JSX" \
  && ! grep -q 'requestAnimationFrame' "$POP_JSX" \
  && ! grep -q 'getGamepads' "$POP_JSX" \
  && grep -q '_publishViewportOrbit' "$ROOT/src/library/sceneManager.js"; then
  pass "shared-space model follows the 2D camera only"
else
  fail "shared-space model must follow 2D orbit with controller motion disconnected"
fi
if grep -q 'autoPlay' "$POP_JSX" \
  && ! grep -q 'startPicoPopOutIdleLoop' "$POP_JSX" \
  && ! grep -q 'picoPopOutGroundModelUrl\|picoPopOutGroundBox\|groundRef\|pico-ground-disc' "$POP_JSX" \
  && grep -q 'PICO_POP_OUT_IDLE_AMPLITUDE_PX = 0' "$POP_JS" \
  && grep -q 'picoSpatialIsDarkBaseColor' "$ROOT/vite.config.js" \
  && grep -q '0.9 \* ui' "$ROOT/vite.config.js"; then
  pass "shared-space: no hover bob, no ground disc, strong dark-safe lighting"
else
  fail "shared-space enhance invariants drifted (idle/ground/light)"
fi
if grep -q 'function picoPopOutPitchFromPolar' "$POP_JS" \
  && grep -q 'function picoPopOutYawFromAzimuth' "$POP_JS" \
  && grep -q 'function picoPopOutIsCameraReset' "$POP_JS" \
  && grep -q 'picoPopOutPitchFromPolar(Number.isFinite(polar)' "$POP_JS" \
  && grep -q 'picoPopOutYawFromAzimuth(Number.isFinite(azimuth)' "$POP_JS" \
  && grep -q 'toBeCloseTo(30.9638, 3)' "$ROOT/src/__tests__/picoViewportPopOut.test.js" \
  && grep -q 'toBeCloseTo(45, 4)' "$ROOT/src/__tests__/picoViewportPopOut.test.js"; then
  pass "2D polar/azimuth map 1:1 onto shared-space pitch/yaw, including reset"
else
  fail "2D viewport and shared-space rotation sync drifted"
fi
if grep -qE 'mat\.emissiveTexture\s*=' "$ROOT/vite.config.js" \
  && grep -q 'X-Viewport-Light' "$POP_JSX" \
  && grep -q '0.9 \* ui' "$ROOT/src/library/picoViewportPopOut.js"; then
  pass "shared-space model lighting follows the Light slider (strong key)"
else
  fail "shared-space lighting bake or Light slider header missing"
fi

# Shared Space on Space-Time XR + Clothing Studio cards + Companion (2026-10-06)
# STXR Formal: walker-only Shared Space; full-fabric clone/export removed (202MB OOM 2026-10-07)
BUS="$ROOT/src/library/picoSharedSpaceBus.js"
STXR="$ROOT/src/pages/SpaceTimeImmersive.jsx"
MESH="$ROOT/src/components/TaskMeshPreview.jsx"
VRBTN="$ROOT/src/library/spacetimeVrButton.js"
FABSS="$ROOT/src/library/spacetimeFabricSharedSpace.js"
# Walker-only immerse: Enter VR dispatches SPACETIME_SHARED_SPACE_IMMERSE_EVENT;
# SpaceTimeImmersive listens and publishPicoSharedSpaceModel(walker) — fabric stays in WebGL.
if [[ -f "$BUS" ]] \
  && grep -q 'publishPicoSharedSpaceModel' "$BUS" \
  && grep -q 'SPACETIME_SHARED_SPACE_IMMERSE_EVENT' "$STXR" \
  && grep -q 'addEventListener(SPACETIME_SHARED_SPACE_IMMERSE_EVENT' "$STXR" \
  && grep -q 'fabric stays in WebGL' "$STXR" \
  && grep -q 'fabric stays in WebGL' "$FABSS" \
  && grep -q 'isPicoSharedSpaceStudioHost' "$MESH" \
  && grep -q 'activateSharedSpace' "$MESH" \
  && true; then
  pass "shared-space wired on SpaceTime XR + Studio cards (interact) + Companion"
else
  fail "shared-space multi-lab wiring drifted"
fi
if [[ -f "$VRBTN" ]] && [[ -f "$FABSS" ]] && [[ -f "$STXR" ]] \
  && grep -q 'requestSession' "$VRBTN" \
  && grep -q 'requestSpacetimeSharedSpaceImmerse' "$VRBTN" \
  && grep -q 'isPicoWebAppRuntime' "$VRBTN" \
  && ! grep -q "requiredFeatures: \['bounded-floor'\]" "$VRBTN" \
  && grep -q 'SPACETIME_SHARED_SPACE_IMMERSE_EVENT' "$FABSS" \
  && ! grep -q 'GLTFExporter' "$FABSS" \
  && ! grep -q 'buildSpacetimeSharedSpaceExportRoot\|exportSpacetimeFabricGroupToGlbFile' "$FABSS" \
  && grep -q 'addEventListener(SPACETIME_SHARED_SPACE_IMMERSE_EVENT' "$STXR" \
  && grep -q 'publishSpacetimeSharedSpaceModel' "$STXR" \
  && ! grep -q 'immerseSpacetimeFabricInSharedSpace' "$STXR" \
  && ! grep -q 'fabric placed in Shared Space' "$STXR"; then
  pass "SpaceTime XR Formal: Enter VR immersive-vr + walker Shared Space (full-fabric clone removed)"
else
  fail "SpaceTime XR Formal VR/Shared Space wiring drifted"
fi

# Live reverse when adb is available — HMD fetch is the source of truth
if bash "$ENSURE" --check 2>/dev/null; then
  pass "adb reverse tcp:3000 + tcp:8453 live (HMD Vite prove)"
else
  echo "WARN: adb reverse not verified (no device or HMD cannot fetch Vite) — run: bash scripts/ensure-pico-webapp-reverse.sh"
fi

# RemoteLog evidence hint (do not fail offline CI)
REMOTE_LOG="$ROOT/logs/surface-pull/remote-log.txt"
if [[ -f "$REMOTE_LOG" ]]; then
  if grep -q '\[pico-webapp\].*picoWebApp: true' "$REMOTE_LOG" 2>/dev/null \
    || grep -q 'picoWebApp: true' "$REMOTE_LOG" 2>/dev/null; then
    pass "RemoteLog has picoWebApp:true (surface-pull present)"
  else
    echo "WARN: RemoteLog pull present but no picoWebApp:true yet — open Web App with ?remoteLog=1"
  fi
else
  echo "WARN: no logs/surface-pull/remote-log.txt — scp Surface remote-log before Pico Web App code changes"
fi

if [[ "$FAIL" -ne 0 ]]; then
  echo "verify-pico-webapp-runtime: FAILED" >&2
  exit 1
fi
echo "verify-pico-webapp-runtime: OK"
exit 0
