#!/usr/bin/env bash
# Fail-closed: MSF GenerateSneezeMSF must rewrite asset URLs to Surface :8453
# (X-Forwarded-Host) so Pico Host can load map.wasm / meshes — not Tailscale :8443.
# Locked 2026-09-24 after Host navy clear with map.wasm curl=6 to Tailscale.
set -euo pipefail

FAIL=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*" >&2; FAIL=1; }

echo "=== MSF BrowserRootUrl / asset rewrite (Host fabric past navy) ==="

SVC="${MSF_MAPBASE_SVC:-${HOME}/MSF_Map_Svc/svc/mapbase.js}"
DIST="${MSF_MAPBASE_DIST:-${HOME}/MSF_Map_Svc/dist/mapbase.js}"

for f in "$SVC" "$DIST"; do
  if [[ ! -f "$f" ]]; then
    fail "missing $f"
    continue
  fi
  if grep -q '#BrowserRootUrl' "$f" && grep -q 'x-forwarded-host' "$f"; then
    pass "$(basename "$(dirname "$f")")/mapbase.js has #BrowserRootUrl + X-Forwarded-Host"
  else
    fail "$f must define #BrowserRootUrl using x-forwarded-host"
  fi
  if grep -q '#RewriteAssetUrl' "$f"; then
    pass "$(basename "$(dirname "$f")")/mapbase.js has #RewriteAssetUrl"
  else
    fail "$f must define #RewriteAssetUrl"
  fi
done

# Live fabric via Surface proxy must embed :8453 object URLs (when proxy is up)
FABRIC_URL="${MSF_FABRIC_CHECK_URL:-https://192.168.1.32:8453/fabric/sneeze.msf?root=1}"
if command -v curl >/dev/null 2>&1; then
  body="$(curl -sk --connect-timeout 5 "$FABRIC_URL" 2>/dev/null || true)"
  if [[ -z "$body" ]]; then
    echo "WARN: could not fetch $FABRIC_URL (proxy/MSF down?) — code guards still apply"
  else
    if echo "$body" | grep -q 'https://192.168.1.32:8453/objects/map.wasm'; then
      pass "live fabric embeds map.wasm on :8453"
    else
      fail "live fabric must embed https://192.168.1.32:8453/objects/map.wasm (got Tailscale/8443?)"
    fi
    if echo "$body" | grep -qiE 'tailscale|tail[0-9]+|dgx-spark\.tail'; then
      fail "live fabric must not embed Tailscale hostnames for modules/objects"
    else
      pass "live fabric has no Tailscale module hosts"
    fi
  fi
fi

RULE_A="${HOME}/OpenNexus3DStudio/.cursor/rules/msf-browser-root-20260924-protected.mdc"
RULE_B="${HOME}/.cursor/rules/msf-browser-root-20260924-protected.mdc"
# Prefer repo-relative when run from OpenNexus
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[[ -f "$ROOT/.cursor/rules/msf-browser-root-20260924-protected.mdc" ]] && RULE_A="$ROOT/.cursor/rules/msf-browser-root-20260924-protected.mdc"
if [[ -f "$RULE_A" ]] && [[ -f "$RULE_B" ]]; then
  pass "protected rules present (repo + user)"
else
  fail "msf-browser-root-20260924-protected.mdc missing (repo and/or ~/.cursor/rules)"
fi

if [[ "$FAIL" -ne 0 ]]; then
  echo "verify-msf-browser-root: FAILED" >&2
  exit 1
fi
echo "verify-msf-browser-root: OK"
exit 0
