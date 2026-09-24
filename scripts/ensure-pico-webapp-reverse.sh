#!/usr/bin/env bash
# Ensure Pico Web App can reach Surface Vite via headset loopback.
# Without this: net::ERR_CONNECTION_REFUSED on https://127.0.0.1:3000
# (127.0.0.1 on the HMD is the headset itself — not Surface.)
#
# Usage (from DGX or Surface with adb on PATH):
#   bash scripts/ensure-pico-webapp-reverse.sh
#   bash scripts/ensure-pico-webapp-reverse.sh --check
#
# DGX has no USB adb; prefer ${HOME}/bin/adb (ssh → Surface-PC-Tailscale).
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

# Surface Windows adb prints CRLF — strip \r or $2 never equals "device".
devices="$("$ADB" devices 2>/dev/null | tr -d '\r' | awk 'NR>1 && $2=="device" {print $1}')"
if [[ -z "$devices" ]]; then
  echo "ensure-pico-webapp-reverse: no adb device (is Pico USB on Surface? try: ssh Surface-PC-Tailscale adb devices -l)" >&2
  exit 1
fi

list="$("$ADB" reverse --list 2>/dev/null | tr -d '\r' || true)"
missing=0
for port in "${need_ports[@]}"; do
  if echo "$list" | grep -qE "tcp:${port}[[:space:]]+tcp:${port}"; then
    echo "PASS: adb reverse tcp:${port} tcp:${port}"
  else
    echo "MISS: adb reverse tcp:${port}"
    missing=1
    if [[ "$CHECK_ONLY" -eq 0 ]]; then
      "$ADB" reverse "tcp:${port}" "tcp:${port}" >/dev/null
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
  list="$("$ADB" reverse --list 2>/dev/null || true)"
  for port in "${need_ports[@]}"; do
    if ! echo "$list" | grep -qE "tcp:${port}[[:space:]]+tcp:${port}"; then
      echo "ensure-pico-webapp-reverse: FAILED to confirm tcp:${port}" >&2
      exit 1
    fi
  done
fi

# Optional: Vite must answer on Surface (via reverse, device sees 127.0.0.1:3000)
if command -v curl >/dev/null 2>&1; then
  # On DGX, loopback is not Surface Vite — probe Surface LAN when reverse is for the HMD.
  code_local="$(curl -sk -o /dev/null -w '%{http_code}' --connect-timeout 2 'https://127.0.0.1:3000/' || echo 000)"
  code_surface="$(curl -sk -o /dev/null -w '%{http_code}' --connect-timeout 3 'https://192.168.1.32:3000/' || echo 000)"
  if [[ "$code_local" == "200" ]]; then
    echo "PASS: https://127.0.0.1:3000 → $code_local"
  elif [[ "$code_surface" == "200" ]]; then
    echo "PASS: https://192.168.1.32:3000 → $code_surface (Surface Vite; HMD uses reverse → 127.0.0.1:3000)"
  else
    echo "WARN: Vite not answering (local=$code_local surface=$code_surface) — start Surface Vite if Pico Web App is needed"
  fi
fi

echo "ensure-pico-webapp-reverse: OK"
echo "Pico Web App URL: https://127.0.0.1:3000  (colon before port — never period)"
exit 0
