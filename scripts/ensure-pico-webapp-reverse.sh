#!/usr/bin/env bash
# Ensure Pico Web App can reach Surface Vite via headset loopback.
# Without this: net::ERR_CONNECTION_REFUSED on https://127.0.0.1:3000
# (127.0.0.1 on the HMD is the headset itself — not Surface.)
#
# Agent Helpers (announce in reply before Pico Web App work):
#   continuity ✓ · workboard ✓ · RemoteLog ✓ · ADB ✓
# Live ADB is required — do not invent reverse status.
#
# Usage (from DGX or Surface with adb on PATH):
#   bash scripts/ensure-pico-webapp-reverse.sh
#   bash scripts/ensure-pico-webapp-reverse.sh --check
#
# DGX has no USB adb; prefer ${HOME}/bin/adb (ssh → Surface).
# Durable (stops recurring ERR_CONNECTION_REFUSED after USB/adb flaps):
#   bash scripts/install-pico-webapp-reverse-keepalive.sh
#   → Surface Scheduled Task polls reverse every 20s + minute pulse
set -euo pipefail

CHECK_ONLY=0
[[ "${1:-}" == "--check" ]] && CHECK_ONLY=1

need_ports=(3000 8453)

# Prefer Surface shim on DGX before a broken/local adb that cannot see the Pico.
if [[ -n "${ADB:-}" ]]; then
  :
elif [[ -x ${HOME}/bin/adb ]]; then
  ADB=${HOME}/bin/adb
elif command -v adb >/dev/null 2>&1; then
  ADB=adb
else
  echo "ensure-pico-webapp-reverse: adb not found (need ${HOME}/bin/adb or PATH)" >&2
  exit 1
fi

# Surface Windows adb over SSH often emits CRLF — strip \r or $2 never equals "device".
devices="$("$ADB" devices 2>/dev/null | tr -d '\r' | awk 'NR>1 && $2=="device" {print $1}')"
if [[ -z "$devices" ]]; then
  echo "ensure-pico-webapp-reverse: no adb device (is Pico USB on Surface? try: ssh Surface-PC-Tailscale adb devices -l)" >&2
  exit 1
fi

# Prefer explicit serial when multiple devices; default first Pico/swan or first device.
SERIAL="${ADB_SERIAL:-}"
if [[ -z "$SERIAL" ]]; then
  SERIAL="$("$ADB" devices -l 2>/dev/null | tr -d '\r' | awk 'NR>1 && $2=="device" {
    if ($0 ~ /swan|B3110|PICO|pico/) { print $1; exit }
    if (!first) first=$1
  } END { if (first) print first }')"
fi
if [[ -z "$SERIAL" ]]; then
  SERIAL="$(echo "$devices" | head -n1)"
fi
ADB_S=("$ADB" -s "$SERIAL")

echo "ADB: serial=$SERIAL via $ADB"

list="$("${ADB_S[@]}" reverse --list 2>/dev/null | tr -d '\r' || true)"
missing=0
for port in "${need_ports[@]}"; do
  if echo "$list" | grep -qE "tcp:${port}[[:space:]]+tcp:${port}"; then
    echo "PASS: adb reverse tcp:${port} tcp:${port}"
  else
    echo "MISS: adb reverse tcp:${port}"
    missing=1
    if [[ "$CHECK_ONLY" -eq 0 ]]; then
      "${ADB_S[@]}" reverse "tcp:${port}" "tcp:${port}"
      echo "SET:  adb reverse tcp:${port} tcp:${port}"
    fi
  fi
done

if [[ "$CHECK_ONLY" -eq 1 && "$missing" -eq 1 ]]; then
  echo "ensure-pico-webapp-reverse: FAILED (run without --check)" >&2
  exit 1
fi

# Re-list after SET
if [[ "$CHECK_ONLY" -eq 0 && "$missing" -eq 1 ]]; then
  list="$("${ADB_S[@]}" reverse --list 2>/dev/null | tr -d '\r' || true)"
  for port in "${need_ports[@]}"; do
    if ! echo "$list" | grep -qE "tcp:${port}[[:space:]]+tcp:${port}"; then
      echo "ensure-pico-webapp-reverse: FAILED to confirm tcp:${port}" >&2
      exit 1
    fi
  done
fi

# Vite must answer on the *headset* loopback (reverse → Surface). Do NOT trust
# DGX https://127.0.0.1:3000 alone — DGX may run its own listener while HMD is down.
device_code="$("${ADB_S[@]}" shell 'curl -sk -o /dev/null -w %{http_code} --connect-timeout 3 https://127.0.0.1:3000/' 2>/dev/null | tr -d '\r' || true)"
device_code="${device_code:-000}"
code_surface="$(curl -sk -o /dev/null -w '%{http_code}' --connect-timeout 3 'https://192.168.1.32:3000/' 2>/dev/null || echo 000)"
code_local="$(curl -sk -o /dev/null -w '%{http_code}' --connect-timeout 2 'https://127.0.0.1:3000/' 2>/dev/null || echo 000)"

if [[ "$device_code" == "200" ]]; then
  echo "PASS: HMD https://127.0.0.1:3000 → $device_code (via adb reverse)"
elif [[ "$code_surface" == "200" ]]; then
  echo "WARN: Surface Vite 200 but HMD loopback → ${device_code} (dgx-local=$code_local) — reverse may be stale; re-run without --check"
  if [[ "$CHECK_ONLY" -eq 1 ]]; then
    echo "ensure-pico-webapp-reverse: FAILED (HMD cannot fetch Vite)" >&2
    exit 1
  fi
else
  echo "WARN: Vite not answering (hmd=$device_code surface=$code_surface dgx-local=$code_local) — start Surface Vite if Pico Web App is needed"
fi

echo "ensure-pico-webapp-reverse: OK"
echo "Pico Web App URL: https://127.0.0.1:3000  (colon before port — never period)"
exit 0
