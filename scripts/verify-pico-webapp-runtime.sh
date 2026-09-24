#!/usr/bin/env bash
# Fail-closed: Pico Web App loopback + adb reverse (2026-09-24 lock).
# Prevents net::ERR_CONNECTION_REFUSED on https://127.0.0.1:3000 when reverse is missing.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FAIL=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*" >&2; FAIL=1; }

echo "=== Pico Web App runtime (adb reverse + HTTPS origin) ==="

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
else
  fail "missing $RUNTIME"
fi

TEST="$ROOT/src/__tests__/picoWebAppRuntime.test.js"
if [[ -f "$TEST" ]]; then
  if grep -q "https://127.0.0.1:3000" "$TEST"; then
    pass "unit test expects https://127.0.0.1:3000"
  else
    fail "picoWebAppRuntime.test.js must assert https://127.0.0.1:3000"
  fi
else
  fail "missing $TEST"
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

# Live reverse when adb is available (warn-only if no device — CI/offline)
if bash "$ENSURE" --check 2>/dev/null; then
  pass "adb reverse tcp:3000 + tcp:8453 live"
else
  echo "WARN: adb reverse not verified (no device or reverse missing) — run: bash scripts/ensure-pico-webapp-reverse.sh"
fi

if [[ "$FAIL" -ne 0 ]]; then
  echo "verify-pico-webapp-runtime: FAILED" >&2
  exit 1
fi
echo "verify-pico-webapp-runtime: OK"
exit 0
