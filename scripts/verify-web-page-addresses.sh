#!/usr/bin/env bash
# Fail-closed: locked web page addresses (2026-09-23).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOST_ROOT="${SPACETIME_HOST_ROOT:-${HOME}/SpaceTimeHost}"
FAIL=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*" >&2; FAIL=1; }

echo "=== Web page addresses (2026-09-23) ==="

ENV_LOCAL="$ROOT/.env.local"
if [[ -f "$ENV_LOCAL" ]]; then
  if grep -qE '^VITE_MSF_PUBLIC_URL=https://10\.0\.0\.32:8453/?$' "$ENV_LOCAL"; then
    pass "VITE_MSF_PUBLIC_URL → Surface :8453"
  else
    fail "VITE_MSF_PUBLIC_URL must be https://192.168.1.32:8453 (see $ENV_LOCAL)"
  fi
  if grep -qE '^VITE_RP1_FABRIC_MSF_URL=https://10\.0\.0\.32:8453/fabric/sneeze\.msf\?root=1$' "$ENV_LOCAL"; then
    pass "VITE_RP1_FABRIC_MSF_URL → sneeze.msf?root=1 on :8453"
  else
    fail "VITE_RP1_FABRIC_MSF_URL must be https://192.168.1.32:8453/fabric/sneeze.msf?root=1"
  fi
  if grep -qE 'VITE_MSF_PUBLIC_URL=.*:8443' "$ENV_LOCAL" || grep -qE 'VITE_RP1_FABRIC_MSF_URL=.*:8443' "$ENV_LOCAL"; then
    fail "Browser Vite MSF/fabric must not use :8443"
  else
    pass "Vite MSF/fabric not on :8443"
  fi
else
  fail "missing $ENV_LOCAL"
fi

ADAPTER="$ROOT/src/library/spatialFabricAdapter.js"
if [[ -f "$ADAPTER" ]]; then
  if grep -q 'resolveBrowserReachableFabricUrl' "$ADAPTER" && grep -q '8453' "$ADAPTER"; then
    pass "spatialFabricAdapter browser rewrite to :8453 present"
  else
    fail "spatialFabricAdapter must rewrite browser fabric to :8453"
  fi
  if grep -q 'sneeze\.msf' "$ADAPTER"; then
    pass "spatialFabricAdapter prefers sneeze.msf"
  else
    fail "spatialFabricAdapter must reference sneeze.msf"
  fi
else
  fail "missing $ADAPTER"
fi

RUN_DGX="$HOST_ROOT/scripts/run-dgx.sh"
FABRIC_CPP="$HOST_ROOT/src/FabricUrl.cpp"
for f in "$RUN_DGX" "$FABRIC_CPP"; do
  if [[ ! -f "$f" ]]; then
    fail "missing $f"
    continue
  fi
  if grep -qE '127\.0\.0\.1:8443/fabric/sneeze\.msf/\?remoteLog=1' "$f"; then
    pass "Host default fabric+remoteLog in $(basename "$f")"
  else
    fail "Host default must be https://127.0.0.1:8443/fabric/sneeze.msf/?remoteLog=1 in $f"
  fi
done

if (( FAIL )); then
  echo "verify-web-page-addresses: FAILED" >&2
  exit 1
fi
echo "verify-web-page-addresses: OK"
exit 0
