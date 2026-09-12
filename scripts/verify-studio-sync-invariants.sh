#!/usr/bin/env bash
# Guard critical Studio/Task Manager contracts before DGX → Surface scp.
# Sync overwrites whole files (not a merge). If DGX drops these, Surface loses them.
#
# Usage:
#   bash scripts/verify-studio-sync-invariants.sh
#   bash scripts/verify-studio-sync-invariants.sh --strict   # exit 1 on fail (default)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fail=0

die() {
  echo "FAIL: $*" >&2
  fail=1
}

ok() {
  echo "OK  $*"
}

need() {
  local file="$1"
  local pattern="$2"
  local desc="$3"
  local path="${ROOT}/${file}"
  if [[ ! -f "$path" ]]; then
    die "missing file ${file}"
    return
  fi
  if ! grep -qE "$pattern" "$path"; then
    die "${desc} — expected /${pattern}/ in ${file}"
  else
    ok "$desc"
  fi
}

forbid() {
  local file="$1"
  local pattern="$2"
  local desc="$3"
  local path="${ROOT}/${file}"
  [[ -f "$path" ]] || return 0
  if grep -qE "$pattern" "$path"; then
    die "${desc} — forbidden /${pattern}/ still in ${file}"
  else
    ok "$desc"
  fi
}

echo "=== Studio sync invariants (DGX working tree) ==="

# --- Job cancel / Stop (must survive later StudioPage edits) ---
need "src/pages/StudioPage.jsx" 'data-testid="studio-stop-job-btn"' "Studio Stop job button"
need "src/pages/StudioPage.jsx" 'handleStopPipeline' "Studio handleStopPipeline"
need "src/pages/StudioPage.jsx" 'cancelActiveTasks' "Studio cancelActiveTasks wiring"
need "src/library/taskManager.js" 'async cancelJobOnApi' "taskManager.cancelJobOnApi"
need "src/library/taskManager.js" 'async cancelActiveTasks' "taskManager.cancelActiveTasks"
need "src/library/taskManager.js" '_cancelledJobIds' "poll abort set"
need "src/context/TaskContext.jsx" 'cancelActiveTasks' "TaskContext exports cancelActiveTasks"
need "src/components/TaskManager.jsx" 'data-testid="task-stop-btn"' "Task Manager Stop button"
need "src/pages/StudioPage.css" 'studio-btn-stop' "Stop button styles"

# --- Thirdweb ConnectButton (P0 revenue / wallet chrome) ---
need "src/components/ConnectWalletButton.jsx" 'ConnectButton' "Thirdweb ConnectButton component"
need "src/components/ConnectWalletButton.jsx" 'getThirdwebClientId' "Connect reads VITE_THIRDWEB_CLIENT_ID"
need "src/library/thirdwebClient.js" 'export function getThirdwebClient' "thirdwebClient singleton"
need "src/library/thirdwebClient.js" 'export function getConnectWallets' "Connect wallet list recipe"
need "src/library/paidApiClient.js" 'wrapFetchWithPayment|setPaymentWallet' "x402 paid fetch wiring"
need "src/Main.jsx" 'ThirdwebProvider' "ThirdwebProvider wraps app"
need "src/Main.jsx" 'AccountProvider' "AccountProvider wraps app"
need "src/App.jsx" 'ConnectWalletButton' "Connect mounted in OpenNexus title bar"
need "src/App.jsx" 'title-wallet-connect' "Connect title-bar class"

# --- Clothing Studio sticky progress banner (must survive StudioPage rewrites) ---
need "src/pages/StudioPage.jsx" 'studioProjectHasInFlightWork' "Studio in-flight detect after refresh"
need "src/pages/StudioPage.jsx" 'getStudioInFlightStatusMessage' "Studio in-flight status copy"
need "src/pages/StudioPage.jsx" 'projectInFlight' "Studio projectInFlight drives running UI"
need "src/library/studioGraph.js" 'export function studioProjectHasInFlightWork' "studioGraph HasInFlight helper"
need "src/library/studioGraph.js" 'export function getStudioInFlightStatusMessage' "studioGraph in-flight status helper"
need "src/pages/StudioPage.css" 'position: sticky' "Studio status banner sticky CSS"
# Banner must sit under </header>, before workspace tabs / mid-page controls (not after krea options).
if [[ -f "${ROOT}/src/pages/StudioPage.jsx" ]]; then
  STUDIO_PAGE_JSX="${ROOT}/src/pages/StudioPage.jsx" python3 - <<'PY' || fail=1
from pathlib import Path
import os
jsx = Path(os.environ["STUDIO_PAGE_JSX"]).read_text()
h = jsx.find("</header>")
b = jsx.find("studio-status-banner")
t = jsx.find("studio-workspace-tabs")
k = jsx.find("studio-page-krea-options")
ok = h != -1 and b != -1 and t != -1 and h < b < t and (k == -1 or b < k)
if ok:
    print("OK  Studio status banner DOM order (under header, before tabs)")
else:
    print(
        "FAIL: Studio status banner must be after </header> and before "
        "studio-workspace-tabs / krea options "
        f"(header={h}, banner={b}, tabs={t}, krea={k})",
        flush=True,
    )
    raise SystemExit(1)
PY
fi

# --- Task Manager dropdown labels (user-locked name list) ---
need "src/components/TaskManager.jsx" '>Text to Image<' "Task type: Text to Image first"
need "src/components/TaskManager.jsx" '>Text to 3D Mesh<' "Task type: Text to 3D Mesh"
need "src/components/TaskManager.jsx" '>Image to 3D Mesh<' "Task type: Image to 3D Mesh"
need "src/components/TaskManager.jsx" '>Image to Raw 3D Mesh<' "Task type: Image to Raw 3D Mesh"
need "src/components/TaskManager.jsx" '>Photo / Multi Photos to Splat<' "Task type: Photo / Multi Photos to Splat"
need "src/components/TaskManager.jsx" '>1:1 Walk Environment Scan<' "Task type: 1:1 Walk Environment Scan"
need "src/components/TaskManager.jsx" '>Image Mesh Painting<' "Task type: Image Mesh Painting"
need "src/components/TaskManager.jsx" '>3D Mesh Retopology<' "Task type: 3D Mesh Retopology"
forbid "src/components/TaskManager.jsx" '>Text to 3D<' "Task type must not use shortened Text to 3D"
forbid "src/components/TaskManager.jsx" '>3D Mesh Retopo<' "Task type must not use shortened Retopo"

# --- User-facing catalog labels (generic, no vendor names in ALL_MODELS rows) ---
need "src/library/aiModelsCatalog.js" "Multiview Image to 3D Mesh" "Pixel3D UI label"
need "src/library/aiModelsCatalog.js" "Standard Image to Textured 3D Mesh" "TRELLIS.2 UI label"
need "src/library/aiModelsCatalog.js" "Text Image to Mesh" "text→image→mesh pipeline nickname"
need "src/library/aiModelsCatalog.js" "1:1 Walk Environment Scan" "env-scan UI label"
need "src/library/textToImagePromptOptions.js" "label: 'African'" "Ethnicity chip African"
need "src/library/textToImagePromptOptions.js" "label: 'European'" "Ethnicity chip European"
need "src/library/studioGraph.js" "garbedImageUrl" "Body+Cloth clothed preview field"
need "src/library/studioGraph.js" "krea_mage_pixel3dm" "Edit-then-mesh template id"
need "src/library/studioGraphExecutor.js" "buildGarbedBodySubjectPrompt|garbedImageUrl" "Garbed Krea preview path"
need "src/library/appearanceClothing.js" "buildGarbedBodySubjectPrompt" "Garbed outfit prompt helper"
need "src/components/studio/StudioStagePreviews.jsx" "garbedImageUrl" "Stage preview garbed card"

forbid "src/library/aiModelsCatalog.js" "label: 'TRELLIS\.2 Image to Textured Mesh" \
  "ALL_MODELS must not show raw TRELLIS.2 product name as primary label"
forbid "src/library/aiModelsCatalog.js" "label: 'Arc2Avatar" \
  "ALL_MODELS must use 3DGSavatar not Arc2Avatar"
forbid "src/library/textToImagePromptOptions.js" "label: 'Black'" \
  "Ethnicity chip must be African not Black"
forbid "src/library/textToImagePromptOptions.js" "label: 'White'" \
  "Ethnicity chip must be European not White"
forbid "src/library/studioGraph.js" "label: 'Krea → TRELLIS" \
  "Studio templates must stay generic (no Krea → TRELLIS labels)"

# --- API cancel route (DGX API tree; warn-only if missing checkout) ---
API_SYSTEM="${API_SYSTEM:-${HOME}/3DAIGC-API/api/routers/system.py}"
if [[ -f "$API_SYSTEM" ]]; then
  if grep -q 'jobs/{job_id}/cancel' "$API_SYSTEM"; then
    ok "3DAIGC-API POST /jobs/{id}/cancel present"
  else
    die "3DAIGC-API missing POST /jobs/{id}/cancel in api/routers/system.py"
  fi
else
  echo "WARN: API system.py not found at $API_SYSTEM (skip)"
fi

echo ""
if [[ "$fail" -ne 0 ]]; then
  echo "RESULT: FAIL — fix regressions before sync-changes-to-pc.sh --include-src" >&2
  echo "Sync is full-file scp (DGX overwrites Surface). Do not push a broken tree." >&2
  exit 1
fi
echo "RESULT: PASS"
exit 0
