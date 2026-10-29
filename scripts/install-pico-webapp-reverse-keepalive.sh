#!/usr/bin/env bash
# Deploy + install Pico Web App reverse keepalive on a Windows PC (from the dev box).
# Stops recurring net::ERR_CONNECTION_REFUSED on https://127.0.0.1:3000
#
# Configure with environment variables (nothing machine-specific is stored in the repo):
#   SURFACE_SSH_HOSTS  space-separated ssh aliases/hosts tried in order (default: "Surface-PC-Tailscale Surface-PC")
#   SURFACE_USER       Windows account name, used when a host entry has no user@ prefix (optional)
#   SURFACE_WIN_HOME   Windows home folder with forward slashes, e.g. C:/Users/<account>  (required)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEEPALIVE="$ROOT/scripts/pico-webapp-reverse-keepalive.ps1"
INSTALLER="$ROOT/scripts/install-pico-webapp-reverse-keepalive.ps1"

[[ -f "$KEEPALIVE" && -f "$INSTALLER" ]] || {
  echo "install-pico-webapp-reverse-keepalive: missing ps1 scripts" >&2
  exit 1
}

SURFACE_SSH_HOSTS="${SURFACE_SSH_HOSTS:-Surface-PC-Tailscale Surface-PC}"
SURFACE_USER="${SURFACE_USER:-}"
SURFACE_WIN_HOME="${SURFACE_WIN_HOME:-}"
[[ -n "$SURFACE_WIN_HOME" ]] || {
  echo "install-pico-webapp-reverse-keepalive: set SURFACE_WIN_HOME (e.g. C:/Users/<account>)" >&2
  exit 1
}

pick_ssh() {
  local h target
  for h in $SURFACE_SSH_HOSTS; do
    target="$h"
    if [[ -n "$SURFACE_USER" && "$h" != *@* ]]; then target="${SURFACE_USER}@${h}"; fi
    if ssh -o ConnectTimeout=12 -o BatchMode=yes "$target" "echo OK" >/dev/null 2>&1; then
      echo "$target"; return 0
    fi
  done
  return 1
}

LABEL="$(pick_ssh)" || {
  echo "install-pico-webapp-reverse-keepalive: cannot SSH to Surface (check SURFACE_SSH_HOSTS / SURFACE_USER)" >&2
  exit 1
}

SCP_TARGET="$LABEL"
SSH_CMD=(ssh -o ConnectTimeout=15 -o BatchMode=yes "$LABEL")
SCP_CMD=(scp -o ConnectTimeout=15 -o BatchMode=yes)

echo "Surface SSH: $LABEL"

REMOTE_SCRIPTS="${SURFACE_WIN_HOME}/Documents/GitHub/OpenNexus3DStudio/scripts"
WIN_SCRIPTS="${REMOTE_SCRIPTS//\//\\}"
"${SSH_CMD[@]}" "powershell -NoProfile -Command \"New-Item -ItemType Directory -Force -Path '$REMOTE_SCRIPTS' | Out-Null\""

"${SCP_CMD[@]}" "$KEEPALIVE" "${SCP_TARGET}:${REMOTE_SCRIPTS}/pico-webapp-reverse-keepalive.ps1"
"${SCP_CMD[@]}" "$INSTALLER" "${SCP_TARGET}:${REMOTE_SCRIPTS}/install-pico-webapp-reverse-keepalive.ps1"

echo "Running Surface installer..."
"${SSH_CMD[@]}" "powershell -NoProfile -ExecutionPolicy Bypass -File ${WIN_SCRIPTS}\\install-pico-webapp-reverse-keepalive.ps1"

echo "install-pico-webapp-reverse-keepalive: OK"
echo "Verify: bash scripts/ensure-pico-webapp-reverse.sh --check"
