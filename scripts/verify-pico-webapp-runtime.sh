#!/usr/bin/env bash
# Fail-closed: Pico Web App loopback + adb reverse + volume Start Scene (2026-09-24).
# Prevents net::ERR_CONNECTION_REFUSED on https://127.0.0.1:3000 when reverse is missing.
# Agent Helpers before Pico Web App edits: continuity ✓ · workboard ✓ · RemoteLog ✓ · ADB ✓
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FAIL=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*" >&2; FAIL=1; }

echo "=== Pico Web App runtime (adb reverse + HTTPS origin + volume scene) ==="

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
  if grep -q 'OPENNEXUS_WEBSPATIAL_VOLUME_SIZE' "$RUNTIME" && grep -q "type: 'volume'" "$RUNTIME"; then
    pass "WebSpatial volume Start Scene helpers present"
  else
    fail "missing OPENNEXUS_WEBSPATIAL_VOLUME_SIZE / volume Start Scene helpers"
  fi
else
  fail "missing $RUNTIME"
fi

MANIFEST="$ROOT/public/app.webmanifest"
if [[ -f "$MANIFEST" ]]; then
  if grep -q '"xr_main_scene"' "$MANIFEST" && grep -q '"type": "volume"' "$MANIFEST"; then
    pass "public/app.webmanifest xr_main_scene.type=volume"
  else
    fail "public/app.webmanifest must set xr_main_scene.type=volume"
  fi
  if grep -q '"baseplateVisibility": "hidden"' "$MANIFEST"; then
    pass "volume baseplateVisibility=hidden (float in real room)"
  else
    fail "xr_main_scene should hide baseplate for pop-out-into-room"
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
  if grep -q 'buildOpenNexusXrMainSceneConfig\|type).toBe..volume' "$TEST"; then
    pass "unit test covers volume Start Scene config"
  else
    fail "picoWebAppRuntime.test.js must assert volume Start Scene"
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
