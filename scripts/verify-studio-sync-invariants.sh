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
need "src/components/TaskProgressBar.jsx" 'data-testid="task-progress-stop-btn"' "OpenNexus progress bar Stop"
need "src/App.jsx" 'cancelActiveTasks' "App progress Stop cancels all active tasks"
need "src/App.jsx" 'studio-stop-pipeline' "App Stop dispatches studio-stop-pipeline"
need "src/App.jsx" 'viewport-file-drop-overlay|is-file-drag-over' "Viewport file-drop overlay"
need "src/App.css" 'viewport-file-drop-overlay' "Viewport drop overlay CSS"
need "src/components/App.css" 'viewport-file-drop-overlay' "Viewport drop overlay CSS twin"
forbid "src/components/TaskManager.css" 'task-row-actions[^}]*max-width:\s*38%' \
  "Task Manager actions must not clip Stop at max-width 38%"
need "src/pages/StudioPage.css" 'studio-btn-stop' "Stop button styles"

# --- Studio WebGL keep-alive + DGX task history prune (2026-09-15) ---
need "src/Main.jsx" 'StudioKeepAlive|StudioAwareMainApp' "Clothing Studio keep-alive routing"
need "src/Main.jsx" 'setStudioRouteVisible' "Main notifies previews when /studio hidden"
need "src/library/studioRouteVisibility.js" 'subscribeStudioRouteVisible' "Studio route visibility bus"
need "src/library/taskManager.js" 'partitionTasksMissingFromApiHistory' "Prune ghost tasks missing from API history"
need "src/library/taskManager.js" 'historyComplete' "Only prune when job history snapshot is complete"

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
need "src/library/textToImagePromptOptions.js" "headlessBodyUnderwearFragment" \
  "Neck-open body underwear helper"
need "src/library/textToImagePromptOptions.js" "boxer briefs" \
  "Male neck-open body wears boxer briefs"
need "src/library/textToImagePromptOptions.js" "tube bra" \
  "Female neck-open body wears tube bra"
need "src/library/studioGraph.js" "garbedImageUrl" "Body+Cloth clothed preview field"
need "src/library/studioGraph.js" "krea_mage_pixel3dm" "Edit-then-mesh template id"
need "src/library/studioGraph.js" "clearStudioStageCardsForNewRun" \
  "New pipeline job clears prior stage cards"
need "src/library/studioGraph.js" "CLEAR_STAGE_CARDS_FROM|fromKind" \
  "Card clear is scoped (Auto-rig keeps image+mesh)"
need "src/library/studioGraph.js" "auto_rigging: new Set\\(\\['auto_rigging', 'export_asset'\\]\\)" \
  "Auto-rig clear keeps clothing cards"
need "src/library/studioGraph.js" "result\\?\\.inputs\\?\\.rig_mode|inputs\\.rig_mode" \
  "Clothing hydrate matches API-synced appearance_component jobs"
need "src/pages/StudioPage.jsx" "clearStudioStageCardsForNewRun" \
  "Studio runPipeline clears cards at job start"
need "src/pages/StudioPage.jsx" "fromKind: clearFromKind|mode === 'rig'" \
  "Auto-rig re-run only clears from auto_rigging"
need "src/library/studioGraphExecutor.js" "buildGarbedBodySubjectPrompt|garbedImageUrl" "Garbed Krea preview path"
need "src/library/appearanceClothing.js" "buildGarbedBodySubjectPrompt" "Garbed outfit prompt helper"
need "src/components/studio/StudioStagePreviews.jsx" "garbedImageUrl" "Stage preview garbed card"
need "src/components/studio/StudioStagePreviews.jsx" "studio-clothing-mage-field|Mage Edit" \
  "Clothing stage cards keep Mage Edit field"
need "src/pages/StudioPage.jsx" "onClothingEditPromptChange" \
  "Studio wires Mage Edit into stage + graph clothing cards"
need "src/components/studio/StudioFlowNode.jsx" "studio-clothing-mage-field|Mage Edit" \
  "Graph clothing cards keep Mage Edit field"
need "src/components/studio/StudioGraphView.jsx" "onClothingEditPromptChange" \
  "Graph view passes Mage Edit handler"
need "src/library/studioGraph.js" "setClothingEditPrompt" \
  "Per-garment Mage Edit prompt helper"

# --- Run controls locked 2026-10-24 (Mage Edit, Re-run, charge, zoom, status, settings) ---
need "src/components/studio/StudioStagePreviews.jsx" "studio-rerun-btn" \
  "Stage garment cards keep Re-run"
need "src/components/studio/StudioStagePreviews.jsx" "onRerunClothing" \
  "Stage Re-run calls onRerunClothing"
need "src/components/studio/StudioFlowNode.jsx" "studio-rerun-btn" \
  "Graph garment cards keep Re-run"
need "src/pages/StudioPage.jsx" "onRerunClothing" \
  "Studio wires Re-run"
need "src/library/paidApiClient.js" "askMeshChargeChoice" \
  "Mesh charge dialog"
need "src/library/paidApiClient.js" "This mesh charges" \
  "Charge dialog title uses the quote"
need "src/library/paidApiClient.js" "This charge only" \
  "Charge dialog keeps This charge only"
need "src/library/paidApiClient.js" "Batch selected clothing" \
  "Charge dialog keeps Batch selected clothing"
need "src/components/TaskMeshPreview.jsx" "keepWheelOnMesh" \
  "Card zoom keeps the wheel on the mesh"
need "src/components/TaskMeshPreview.jsx" "nowheel" \
  "Card preview keeps the nowheel class"
need "src/library/labContinuity.js" "promptOptions" \
  "Saved image options survive the continuity strip"
need "src/library/labContinuity.js" "clothingText" \
  "Saved clothing list survives the continuity strip"
need "src/library/studioGraph.js" "export function clothingCardPromptName" \
  "Clothing card title is the clothing prompt name"
need "src/components/studio/StudioStagePreviews.jsx" "boneSlot" \
  "Stage clothing cards draw the slot bones"
need "src/components/studio/StudioStagePreviews.jsx" "Open in viewport" \
  "Stage clothing cards keep Open in viewport"
need "src/components/studio/StudioFlowNode.jsx" "boneSlot" \
  "Graph clothing cards draw the slot bones"
need "src/library/rigBoneUtils.js" "export function clothingSlotShowsBone" \
  "Clothing bone overlay is limited to the slot"
need "src/components/TaskMeshPreview.jsx" "keepWheelOnMesh" \
  "Card zoom wheel handler stays"

# --- Body+Cloth drag divider locked 2026-10-24 ---
need "src/pages/StudioPage.jsx" "studio-split-handle" \
  "Body+Cloth drag divider between prompt and clothing"
need "src/pages/StudioPage.jsx" "studio-body-cloth-split" \
  "Body+Cloth divider remembers the split"
need "src/pages/StudioPage.jsx" "data-no-drag-scroll" \
  "Body+Cloth divider opts out of page grab-scroll"
need "src/pages/StudioPage.css" "studio-split-handle" \
  "Body+Cloth divider handle column"
need "src/pages/StudioPage.css" "studio-cloth-share" \
  "Body+Cloth clothing column share"
need "src/pages/StudioPage.css" "grid-column: 4" \
  "Body+Cloth clothing list stays in column 4"
need ".cursor/rules/studio-body-cloth-split-20261024-protected.mdc" "Unlock studio-body-cloth-split-20261024" \
  "Body+Cloth divider lock phrase"
need "src/pages/StudioPage.jsx" "studio-controls-left" \
  "Body+Cloth left column wraps project and face"
need "src/pages/StudioPage.jsx" "Project name" \
  "Body+Cloth form keeps Project name"
need "src/pages/StudioPage.jsx" "Face selfie \\(one photo" \
  "Body+Cloth form keeps the face selfie"
need "src/pages/StudioPage.jsx" "studio-controls-prompt" \
  "Body+Cloth middle column is the subject prompt"
need "src/pages/StudioPage.jsx" "Subject prompt" \
  "Body+Cloth form keeps Subject prompt"
need "src/pages/StudioPage.jsx" "Head job id \\(optional override\\)" \
  "Body+Cloth head job id stays under the prompt"
need "src/pages/StudioPage.css" "studio-controls-left" \
  "Body+Cloth left column rule"
need "src/pages/StudioPage.css" "studio-controls-prompt" \
  "Body+Cloth prompt column rule"
need "src/pages/StudioPage.css" "studio-controls-head" \
  "Body+Cloth head job stays in the prompt column"
need "src/library/studioGraph.js" "shortLabel: 'Body\\+Cloth'" \
  "Body+Cloth pipeline chip label"
need "src/components/studio/StudioClothingAccessoriesEditor.jsx" "Clothing / accessories" \
  "Body+Cloth right column header"
need "src/components/studio/StudioClothingAccessoriesEditor.jsx" "studio-clothing-randomize" \
  "Body+Cloth clothing column keeps AI customize"

# --- Grab-scroll + task/studio previews (regressions: HTML SPA for mesh, missing drag) ---
need "src/components/TaskManager.jsx" 'useDragToScroll' "Task Manager imports useDragToScroll"
need "src/components/TaskManager.jsx" 'completedScrollRef' "Completed list drag-scroll ref"
need "src/components/TaskManager.jsx" 'completedNestedScrollHandlers|stopPropagation' \
  "Completed nested drag does not lose to sidebar"
need "src/components/TaskManager.jsx" 'TaskMeshPreview' "Completed tasks mount mesh preview"
need "src/components/TaskManager.jsx" 'TaskImagePreview|ImagePanelPreview' "Completed image preview path"
need "src/components/TaskMeshPreview.jsx" 'Mesh URL returned HTML' "Mesh preview rejects SPA HTML"
need "src/components/TaskMeshPreview.jsx" 'markVisible|nearest overflow|findNearestOverflowRoot' \
  "TaskMeshPreview visibility fallback (no stuck Waiting)"
need "src/components/TaskMeshPreview.jsx" 'MAX_LIVE_TASK_MESH_PREVIEWS' \
  "TaskMeshPreview caps concurrent WebGL contexts"
forbid "src/components/TaskMeshPreview.jsx" 'setTimeout\(markVisible,\s*1200\)' \
  "TaskMeshPreview must not force-all-visible after 1.2s (WebGL context storm)"
need "src/pages/StudioPage.jsx" 'useDragToScroll' "Studio page imports useDragToScroll"
need "src/pages/StudioPage.jsx" 'studioScrollRef|studio-page-body' "Studio body drag-scroll wiring"
need "src/pages/StudioPage.css" 'studio-page-body' "Studio scroll body CSS"
need "src/pages/StudioPage.css" 'is-drag-scrolling' "Studio drag-scrolling cursor CSS"
need "src/hooks/useDragToScroll.js" "'canvas'" \
  "Grab-scroll skips canvas (OrbitControls in Clothing Studio)"
need "src/hooks/useDragToScroll.js" '\.task-mesh-preview|\.react-flow|\.studio-graph-host' \
  "Grab-scroll skips mesh preview + React Flow hosts"
need "src/components/TaskMeshPreview.jsx" 'data-no-drag-scroll' \
  "TaskMeshPreview opts out of parent grab-scroll"
need "src/components/studio/StudioGraphView.jsx" 'data-no-drag-scroll' \
  "Studio graph host opts out of page grab-scroll"
need "src/components/TaskMeshPreview.css" 'touch-action: none' \
  "Mesh preview canvas touch-action none for orbit"
need "src/components/studio/StudioAuthenticatedThumb.jsx" 'Image URL returned HTML|text/html' \
  "Studio thumbs reject SPA HTML"
need "vite.config.js" 'DEV_API_PROXY_TARGET' "Vite reads DEV_API_PROXY_TARGET"
need "vite.config.js" 'defaulting.*__dev_dgx_proxy|proxyTarget = .http://127.0.0.1:7842' \
  "Vite defaults API proxy when DEV_API_PROXY_TARGET unset"

# --- Avatar Creator Back/Next + lab names (user-locked 2026-09-12) ---
need "src/pages/AppearanceSimple.jsx" 'buttonContainer' "Appearance pinned Back/Next footer"
need "src/pages/AppearanceSimple.jsx" 'buttonLeft' "Appearance Back button class"
need "src/pages/AppearanceSimple.jsx" 'buttonRight' "Appearance Next button class"
need "src/pages/SaveSimple.jsx" 'buttonContainer' "Save pinned Back/Next footer"
need "src/pages/LoadSimple.jsx" 'buttonContainer' "Load pinned Back/Next footer"
need "src/pages/ToolsSimple.jsx" 'buttonContainer' "Tools pinned Back/Next footer"
need "src/pages/MintSimple.jsx" 'Back' "Mint Back control"
need "src/pages/MintSimple.jsx" 'Next' "Mint Next control"
need "src/App.css" 'scrollbar-width: none' "Right rail hides scrollbar"
need "src/App.jsx" 'AI Companion Studio' "Header lab link AI Companion Studio"
need "src/App.jsx" 'Clothing Studio' "Header lab link Clothing Studio"
need "src/App.jsx" 'BODY_CLOTH_STUDIO_PATH' "Clothing Studio opens Body+Cloth template path"
need "src/pages/Tools.module.css" 'content::-webkit-scrollbar' "Tools export panel keeps visible scrollbar"
forbid "src/pages/Tools.module.css" 'content::-webkit-scrollbar \{\s*display: none' \
  "Tools content scrollbar must not be display:none"
need "src/library/studioGraph.js" "meshModel: 'pixal3d_image_to_textured_mesh'" \
  "Default Textured 3D Mesh template uses Pixel3D (not TRELLIS.2)"
need "src/library/aiModelsCatalog.js" "image_to_textured_mesh: 'pixal3d_image_to_textured_mesh'" \
  "Task Manager image→mesh default is Pixel3D"
need "src/pages/LoadSimple.jsx" 'useConnectModal' "Load Smart/In-app open Connect modal"
need "src/pages/StudioPage.jsx" 'studio-page-toolbar' "Studio toolbar: nav + actions on the right"
need "src/pages/StudioPage.jsx" 'studio-page-header-main' "Studio header brand+toolbar row"
need "src/pages/StudioPage.jsx" '<h1>Clothing Studio</h1>' "Studio page title is Clothing Studio"
need "src/pages/StudioPage.css" 'studio-page-toolbar' "Studio toolbar CSS present"
need "src/pages/StudioPage.css" 'studio-page-header-main' "Studio header main row CSS"
if [[ -f "${ROOT}/src/pages/StudioPage.jsx" ]]; then
  ROOT_JSX="${ROOT}/src/pages/StudioPage.jsx" python3 - <<'PY' || fail=1
from pathlib import Path
import os, re
jsx = Path(os.environ["ROOT_JSX"]).read_text()
# API under Reset, wallet under Generate image, both on the Run full row.
brand = re.search(r'className="studio-page-brand"[^>]*>(.*?)</div>\s*<div className="studio-page-toolbar"', jsx, re.S)
toolbar = re.search(r'className="studio-page-toolbar"[^>]*>(.*?)</div>\s*</div>\s*</header>', jsx, re.S)
brand_block = brand.group(1) if brand else ""
toolbar_block = toolbar.group(1) if toolbar else ""
pill_in_brand = "studio-api-pill" in brand_block
actions_in_toolbar = "studio-page-actions" in toolbar_block
nav_has_clothing_self = bool(re.search(r'className="studio-page-nav"[^>]*>.*?Clothing Studio.*?</nav>', jsx, re.S))
graph_at = toolbar_block.find("studio-view-toggle")
reset_at = toolbar_block.find("studio-header-reset")
image_at = toolbar_block.find("studio-header-image")
nav_at = toolbar_block.find("studio-page-nav")
pill_at = toolbar_block.find("studio-api-pill")
wallet_at = toolbar_block.find("studio-header-wallet-slot")
run_at = toolbar_block.find("studio-run-stack")
placed = (
    graph_at != -1 and reset_at != -1 and image_at != -1 and nav_at != -1
    and pill_at != -1 and wallet_at != -1 and run_at != -1
    and graph_at < reset_at < image_at < nav_at < pill_at < wallet_at < run_at
)
if (not pill_in_brand) and actions_in_toolbar and placed:
    print("OK  API under Reset and wallet under Generate image, on the Run full row")
else:
    print("FAIL: API belongs under Reset, wallet under Generate image, on the Run full row", flush=True)
    raise SystemExit(1)
if nav_has_clothing_self:
    print("FAIL: Clothing Studio page nav must omit Clothing Studio self-link", flush=True)
    raise SystemExit(1)
print("OK  Studio nav omits Clothing Studio self-link")
PY
fi
need "src/pages/StudioPage.css" 'grid-column: 2' "API shares the Reset column"
need "src/pages/StudioPage.css" 'grid-column: 3' "Wallet shares the Generate image column"
need "src/pages/StudioPage.css" 'grid-row: 2' "API and wallet sit on the Run full row"
need "src/pages/StudioPage.css" 'flex-wrap: nowrap' "Header row does not drop under the title"
need "src/pages/StudioPage.css" '#12824a' "Connected API and wallet pills are green"
need "src/pages/StudioPage.css" '#b4232c' "Disconnected API and wallet pills are red"
need "src/components/PaymentWalletBridge.jsx" 'studio-wallet-pill' "Wallet control is a pill"
need "src/components/PaymentWalletBridge.jsx" "account?.address ? 'ok' : 'down'" "Wallet pill is red when it has no address"
if [[ -f "${ROOT}/src/pages/StudioPage.css" ]]; then
  ROOT_CSS="${ROOT}/src/pages/StudioPage.css" python3 - <<'PY' || fail=1
from pathlib import Path
import os, re
css = Path(os.environ["ROOT_CSS"]).read_text()
run = re.search(r'\.studio-page-actions \.studio-run-stack \{([^}]*)\}', css)
block = run.group(1) if run else ""
if "grid-column: 1 / -1" in block and "justify-self: end" in block and "width: max-content" in block:
    print("OK  Run full row stays right without opening a gap before the lab links")
else:
    print("FAIL: Run full row must stay right and must not widen the lab column", flush=True)
    raise SystemExit(1)
PY
fi
need "src/App.css" 'title-xr-lab-link:not\(:last-child\)::after' "Main lab links use header-style dividers"
need "src/pages/StudioPage.css" 'studio-page-nav a:not\(:last-child\)::after' "Clothing Studio lab nav dividers"
need "src/pages/StudioPage.css" 'background: #2a2410' "Clothing Studio running banner solid background"
forbid "src/pages/StudioPage.css" 'rgba\(240, 180, 41, 0.08\)' \
  "Running status banner must not use translucent amber rgba"
need "src/App.jsx" 'title-xr-lab-links' "Main title wraps lab links for dividers"
need "src/pages/StudioPage.jsx" 'BODY_CLOTH_STUDIO_PATH' "Studio keeps Body+Cloth path constant"
forbid "src/library/thirdwebInAppWallet.js" "strategy: 'inApp'" \
  "In-app wallet must not use invalid strategy inApp"
forbid "src/library/thirdwebSmartWallet.js" "strategy: 'inApp'" \
  "Smart wallet must not use invalid strategy inApp"
need "src/pages/StudioPage.jsx" 'AI Companion Studio' "Studio nav AI Companion Studio (not bare Companion)"
forbid "src/pages/StudioPage.jsx" '>Companion</Link>' "Studio must not use bare Companion link text"
# .opennexus-panels must keep overflow:hidden so Back/Next stay pinned
if [[ -f "${ROOT}/src/App.css" ]]; then
  ROOT_CSS="${ROOT}/src/App.css" python3 - <<'PY' || fail=1
from pathlib import Path
import os, re
css = Path(os.environ["ROOT_CSS"]).read_text()
m = re.search(r"\.opennexus-panels\s*\{([^}]+)\}", css, re.S)
block = m.group(1) if m else ""
ok = "overflow: hidden" in block or "overflow:hidden" in block
if ok:
    print("OK  opennexus-panels overflow hidden (pinned Back/Next)")
else:
    print("FAIL: .opennexus-panels must use overflow: hidden so Back/Next stay pinned", flush=True)
    raise SystemExit(1)
PY
fi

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

# --- Viewport / Tools UI (2026-09-13 user lock) ---
need "src/App.css" 'appearance-btn-emoji' "Appearance deep-purple glyph class"
need "src/components/App.css" 'appearance-btn-emoji' "Appearance glyph class twin App.css"
need "src/App.jsx" 'appearance-btn-emoji' "Appearance button uses purple glyph class"
need "src/App.css" 'hue-rotate\(262deg\)' "Appearance glyph deep-purple filter"
forbid "src/components/SceneControlsCompact.jsx" 'Focus on Face[\s\S]{0,120}appearance-btn-emoji' \
  "Focus on Face must not use Appearance purple glyph class"
need "src/components/SceneControlsCompact.jsx" 'viewportBackgroundVisibilityChanged' \
  "Scene-controls Tools listens for background visibility sync"
need "src/pages/ToolsSimple.jsx" 'viewportBackgroundVisibilityChanged' \
  "Side Tools listens for background visibility sync"
need "src/pages/ToolsSimple.jsx" 'viewportColorSwatch' "Tools color wheel keeps corner swatch"
need "src/pages/Tools.module.css" 'viewportColorSwatch' "Tools color swatch CSS present"
need "src/library/sceneManager.js" 'configureSceneBackgroundTexture' "Sky background configure helper"
# Equirect sky must stay upright (flipY true) for desktop scene.background
if [[ -f "${ROOT}/src/library/sceneManager.js" ]]; then
  ROOT_SM="${ROOT}/src/library/sceneManager.js" python3 - <<'PY' || fail=1
from pathlib import Path
import os, re
text = Path(os.environ["ROOT_SM"]).read_text()
# Prefer the configure helper body
m = re.search(
    r"configureSceneBackgroundTexture\s*\([^)]*\)\s*\{(.{0,400})\}",
    text,
    re.S,
)
block = m.group(1) if m else ""
ok = "flipY = true" in block or "flipY=true" in block
if ok:
    print("OK  Sky configureSceneBackgroundTexture flipY true (upright)")
else:
    print("FAIL: configureSceneBackgroundTexture must set flipY = true", flush=True)
    raise SystemExit(1)
PY
fi

# --- TM human labels (2026-09-17 user lock) ---
need "src/library/taskPersistence.js" 'export function isJunkDisplayName' "Reject numeric/API-job TM titles"
need "src/library/taskPersistence.js" 'GARBED_PREVIEW_DISPLAY_NAME' "Garbed preview display name constant"
need "src/library/taskPersistence.js" 'Generated Image Fully Clothed Preview' \
  "Garbed preview title matches Clothing Studio"
need "src/library/taskPersistence.js" 'export function isGarbedPreviewTask' "Detect clothed Body+Cloth preview jobs"
need "src/library/taskPersistence.js" 'export function enrichTasksWithClothingLabels' \
  "Backfill clothing labels onto mesh tasks"
need "src/library/taskPersistence.js" 'export function formatStudioPreviewLabel' \
  "Studio/TM human preview label helper"
need "src/components/TaskManager.jsx" 'isGarbedPreviewTask' "TM titles use garbed detection"
need "src/components/TaskManager.jsx" 'isJunkDisplayName' "TM titles reject junk names"
need "src/components/TaskManager.css" 'font-size: 0\.75rem' "TM title/prompt size 0.75rem present"
forbid "src/components/TaskManager.css" '\.task-item-name-toggle[[:space:]]*\{[^}]*font:[[:space:]]*inherit' \
  "Title toggles must not use font:inherit (oversized long titles)"
forbid "src/components/TaskManager.css" '\.task-item-prompt-toggle[[:space:]]*\{[^}]*font:[[:space:]]*inherit' \
  "Prompt toggles must not use font:inherit (oversized long prompts)"
need "src/components/studio/StudioStagePreviews.jsx" 'Generated Image Fully Clothed Preview' \
  "Clothing Studio stage card garbed title"
need "src/pages/StudioPage.jsx" 'Generated Image Fully Clothed Preview' \
  "Clothing Studio page garbed preview label"
need "src/library/studioGraphExecutor.js" "studio_preview_role: 'garbed'" \
  "Garbed jobs stamp studio_preview_role"
need "src/library/appearanceClothing.js" 'looksLikeClothing' \
  "Clothing display requires real garment evidence"
need "src/components/TaskMeshPreview.jsx" 'studio-route-keepalive' \
  "Studio garment chips bypass TM WebGL slot queue"

# --- Studio anim export (2026-09-20 user lock) ---
# Surface stale studioAnimations.js (no ensureStudioAnimationEntries) blanked /spacetime-xr.
need "src/library/studioAnimations.js" 'export function ensureStudioAnimationEntries' \
  "Named export ensureStudioAnimationEntries (Surface sync must match consumers)"
need "src/library/animationManager.js" "import { ensureStudioAnimationEntries, loadStudioAnimationAtIndex }" \
  "animationManager imports ensureStudioAnimationEntries"
need "src/components/BottomDisplayMenu.jsx" "import { ensureStudioAnimationEntries, loadStudioAnimationAtIndex }" \
  "BottomDisplayMenu imports ensureStudioAnimationEntries"
need "src/__tests__/studioAnimations.test.js" \
  'hydrates missing studio entries on a bare animation manager stub' \
  "Regression: ensureStudioAnimationEntries hydrates bare manager"

# --- Second VRM animation (2026-09-20 user lock) ---
need "src/library/animationManager.js" 'getToActionTime' \
  "Second-VRM-safe getToActionTime helper"
need "src/library/animationManager.js" 'mainControl\?\.actions\?\.\[' \
  "getToActionTime uses optional actions\[curAnimID] (not bare .time)"
need "src/library/animationManager.js" 'Clamp index: Mixamo retarget yields a single clip' \
  "addVRM clamps cur/last idx for single Mixamo retarget clip"
need "src/__tests__/animationManager.playback.test.js" \
  'getToActionTime survives cleared mainControl.actions \(second VRM import\)' \
  "Regression: cleared FBX actions must not throw on second VRM"

# --- SpaceTime XR VR-enter freeze (2026-09-18 user lock) ---
need "src/pages/SpaceTimeImmersive.jsx" 'let fabricRoot = null' \
  "fabricRoot effect-scoped for placeWalkerForViewport closure"
need "src/pages/SpaceTimeImmersive.jsx" 'snapSpacetimeWalkerToWalkSurface' \
  "XR enter avatar restore snaps feet to walk BVH"
need "src/library/spacetimeXrInteraction.js" '_primeButtons' \
  "Prime Left-X/grip edges on XR sessionstart (no spurious first_person)"
need "src/library/spacetimeXrInteraction.js" 'this\._primeButtons = true' \
  "onSessionStart arms button priming"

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

# --- Live: /__dev_dgx_proxy must not serve Vite SPA HTML (preview breakage) ---
DEV_PROXY_URL="${DEV_PROXY_HEALTH_URL:-https://127.0.0.1:3000/__dev_dgx_proxy/api/v1/system/health}"
if command -v curl >/dev/null 2>&1; then
  PROXY_BODY="$(curl -sk --connect-timeout 2 --max-time 5 "$DEV_PROXY_URL" 2>/dev/null || true)"
  if [[ -z "$PROXY_BODY" ]]; then
    echo "WARN: could not reach $DEV_PROXY_URL (Vite down? skip live proxy check)"
  elif [[ "$PROXY_BODY" == \<!DOCTYPE* ]] || [[ "$PROXY_BODY" == \<html* ]]; then
    die "API proxy returns SPA HTML at $DEV_PROXY_URL — set DEV_API_PROXY_TARGET and restart Vite"
  elif [[ "$PROXY_BODY" == *'"status"'* ]] || [[ "$PROXY_BODY" == *healthy* ]]; then
    ok "Live API proxy health returns JSON (not HTML)"
  else
    echo "WARN: unexpected proxy health body (not HTML, not health JSON) — check Vite logs"
  fi
fi

# --- Pico Web App adb reverse + HTTPS origin (2026-09-24 user lock) ---
if [[ -f "$ROOT/scripts/verify-pico-webapp-runtime.sh" ]]; then
  if ! bash "$ROOT/scripts/verify-pico-webapp-runtime.sh"; then
    die "Pico Web App reverse/origin invariants failed"
  fi
  ok "Pico Web App reverse + preferredPicoInstallOrigin locked"
else
  die "missing scripts/verify-pico-webapp-runtime.sh"
fi

# --- MSF BrowserRootUrl → :8453 (Host fabric past navy; 2026-09-24 user lock) ---
if [[ -f "$ROOT/scripts/verify-msf-browser-root.sh" ]]; then
  if ! bash "$ROOT/scripts/verify-msf-browser-root.sh"; then
    die "MSF BrowserRootUrl / :8453 rewrite invariants failed"
  fi
  ok "MSF BrowserRootUrl + asset rewrite to :8453 locked"
else
  die "missing scripts/verify-msf-browser-root.sh"
fi

# --- Clothing Studio settings survive refresh (2026-10-23) ---
need "src/library/labContinuity.js" 'promptOptions' \
  "Continuity strip keeps image prompt options"
need "src/library/labContinuity.js" 'keepLocalClothingSettings' \
  "Refresh keeps local clothing settings the snapshot omitted"
need "src/library/labContinuity.js" 'clothingText' \
  "Continuity keeps the clothing list"
need "src/pages/StudioPage.jsx" 'project\?\.templateId === tpl\.id && !hasHeadTrack' \
  "Clothing Studio refresh does not reset saved image options"
need "src/__tests__/labContinuity.test.js" 'keeps image options and the clothing list across a refresh snapshot' \
  "Refresh settings persistence test"

# --- Clothing Studio status bar stays up (2026-10-23) ---
need "src/library/studioGraph.js" 'export function studioProjectHasInFlightWork' \
  "Status bar stays up while a studio job is running"
need "src/library/studioGraph.js" 'export function studioClothedPreviewOwed' \
  "Status bar stays up while the fully clothed preview is still owed"
need "src/library/studioGraph.js" 'export function getStudioRefreshBannerMessage' \
  "Status bar text is restored from the saved project"
need "src/pages/StudioPage.jsx" 'studioBannerByWorkspace\(loadWorkspaceStore\(\)\)' \
  "Hard refresh restores the Clothing Studio status bar"
need "src/pages/StudioPage.jsx" 'const running = Boolean\(runningById\[activeId\]\) \|\| projectInFlight' \
  "Running status bar follows saved in-flight work"
need "src/__tests__/studioGraph.test.js" 'keeps the status bar up while the fully clothed preview is still owed' \
  "Status bar in-flight test"
need "src/__tests__/studioGraph.test.js" 'restores the status bar after a hard refresh from the saved project' \
  "Status bar refresh test"

echo ""
if [[ "$fail" -ne 0 ]]; then
  echo "RESULT: FAIL — fix regressions before sync-changes-to-pc.sh --include-src" >&2
  echo "Sync is full-file scp (DGX overwrites Surface). Do not push a broken tree." >&2
  exit 1
fi
echo "RESULT: PASS"
exit 0
