#!/usr/bin/env bash
# Fail if Vite /__dev_dgx_proxy serves the SPA HTML shell instead of the API.
# That regression makes Studio/Task Manager image+mesh previews show:
#   "Mesh URL returned HTML" / Unexpected token '<'
set -euo pipefail

URL="${1:-https://127.0.0.1:3000/__dev_dgx_proxy/api/v1/system/health}"
DIRECT="${2:-http://127.0.0.1:7842/api/v1/system/health}"

echo "=== Dev API proxy health ==="
echo "proxy:  $URL"
echo "direct: $DIRECT"

DIRECT_BODY="$(curl -sS --connect-timeout 2 --max-time 5 "$DIRECT" 2>/dev/null || true)"
if [[ "$DIRECT_BODY" != *healthy* && "$DIRECT_BODY" != *'"status"'* ]]; then
  echo "FAIL: direct API not healthy at $DIRECT" >&2
  echo "body: ${DIRECT_BODY:0:120}" >&2
  exit 1
fi
echo "OK  direct API healthy"

PROXY_BODY="$(curl -skS --connect-timeout 2 --max-time 5 "$URL" 2>/dev/null || true)"
if [[ -z "$PROXY_BODY" ]]; then
  echo "FAIL: empty response from $URL (is Vite running?)" >&2
  exit 1
fi
if [[ "$PROXY_BODY" == \<!DOCTYPE* ]] || [[ "$PROXY_BODY" == \<html* ]]; then
  echo "FAIL: proxy returned Vite SPA HTML — DEV_API_PROXY_TARGET unset or Vite needs restart" >&2
  echo "Fix: VITE_API_ENDPOINT=/__dev_dgx_proxy and DEV_API_PROXY_TARGET=http://127.0.0.1:7842 in .env, then restart npm run dev" >&2
  exit 1
fi
if [[ "$PROXY_BODY" != *healthy* && "$PROXY_BODY" != *'"status"'* ]]; then
  echo "FAIL: proxy response is not health JSON" >&2
  echo "body: ${PROXY_BODY:0:160}" >&2
  exit 1
fi
echo "OK  proxy returns health JSON"
echo "RESULT: PASS"
