/**
 * Studio end-of-run combined outfit (body + head + every rigged piece → one VRM 1.0).
 *
 * The merge runs server-side (POST /api/v1/auto-rigging/combine-outfit); this
 * module builds the request from the Clothing card results, polls the job and
 * produces the URL the main app loads via `/?loadMesh=`.
 */
import { resolveTaskModelUrl } from './taskModelUrl.js';
import { get3daigcAuthHeaders } from './taskManager.js';
import { normalizeAppearanceSlot } from './appearanceClothing.js';

/** Slots that stack several pieces (server MULTI_PIECE_SLOTS). */
export const COMBINED_OUTFIT_MULTI_SLOTS = Object.freeze(new Set(['Head', 'Hands', 'Neck', 'Waist']));


/**
 * Choose-appearance (Loot pack) slot for a fitter slot. Hair lives under Head;
 * the pack has no Legs group, so legwear goes to Shoes (shin/foot wear) or
 * Waist (pants/skirts) — same rule as the API store (legs_choose_slot).
 */
export function choosePieceSlot(slot, label = '') {
  const s = normalizeAppearanceSlot(slot) || slot || null;
  if (!s) return null;
  // The pack has Legs and Hair groups: legwear stays Legs (never Waist), hair stays Hair.
  return s;
}

/**
 * Rigged, error-free clothing results → combine-outfit pieces. For single
 * slots (Chest/Waist/Shoes/Body) the LAST rigged result wins, so a
 * re-rigged / swapped piece replaces the older one.
 * @param {Array<object>} results
 */
export function collectCombinedOutfitPieces(results = []) {
  const single = new Map();
  const multi = [];
  for (const r of Array.isArray(results) ? results : []) {
    if (!r || r.error || !r.jobId || !r.traitUrl) continue;
    if (r.fullBody?.full_body) continue; // whole garbed body — not a slot piece
    const slot = choosePieceSlot(r.appearance_slot, r.label || r.objectName);
    if (!slot) continue;
    const piece = { job_id: r.jobId, slot, label: r.label || null };
    if (COMBINED_OUTFIT_MULTI_SLOTS.has(slot)) multi.push(piece);
    else single.set(slot, piece);
  }
  return [...single.values(), ...multi];
}

/** Stable signature so Rerun/continue skips an unchanged merge. */
export function combinedOutfitSignature(bodyJobId, pieces = []) {
  const ids = pieces.map((p) => `${p.slot}:${p.job_id}`).sort();
  return `${bodyJobId || ''}|${ids.join(',')}`;
}

/** URL that opens the combined avatar in the OpenNexus3DStudio main app. */
export function buildMainAppLoadMeshHref(url) {
  if (!url) return null;
  return `/?loadMesh=${encodeURIComponent(url)}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Queue the server merge and wait for it.
 * @returns {Promise<{jobId:string,url:string,sizeBytes:number|null,slots:string[],signature:string}>}
 */
export async function requestCombinedOutfit({
  apiEndpoint,
  bodyJobId,
  pieces,
  objectName,
  onStatus,
  fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
  pollMs = 3000,
  timeoutMs = 15 * 60 * 1000,
} = {}) {
  if (!bodyJobId) throw new Error('Combined outfit needs the body auto-rig job id');
  if (!Array.isArray(pieces) || !pieces.length) {
    throw new Error('Combined outfit needs at least one rigged clothing piece');
  }
  if (!fetchImpl) throw new Error('fetch unavailable');
  const headers = { 'Content-Type': 'application/json', ...get3daigcAuthHeaders() };
  const postUrl = resolveTaskModelUrl('/api/v1/auto-rigging/combine-outfit', apiEndpoint);
  const resp = await fetchImpl(postUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ body_job_id: bodyJobId, pieces, object_name: objectName || undefined }),
  });
  const queued = await resp.json().catch(() => ({}));
  if (!resp.ok || !queued?.job_id) {
    const detail = queued?.detail || queued?.message || `HTTP ${resp.status}`;
    throw new Error(`Combined outfit request failed: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  }
  const jobId = queued.job_id;
  onStatus?.(`Combined outfit ${jobId}: merging body + ${pieces.length} piece(s)…`);
  const statusUrl = resolveTaskModelUrl(`/api/v1/system/jobs/${jobId}`, apiEndpoint);
  const started = Date.now();
  for (;;) {
    await sleep(pollMs);
    const st = await fetchImpl(statusUrl, { headers: get3daigcAuthHeaders() });
    const body = await st.json().catch(() => ({}));
    const status = String(body?.status || '').toLowerCase();
    if (status === 'completed') {
      const result = body.result || {};
      return {
        jobId,
        url: `/api/v1/system/jobs/${jobId}/download?asset=vrm`,
        sizeBytes: result.file_size_bytes ?? null,
        slots: pieces.map((p) => p.slot),
        signature: combinedOutfitSignature(bodyJobId, pieces),
      };
    }
    if (status === 'failed' || status === 'cancelled') {
      throw new Error(body?.error || `Combined outfit job ${status}`);
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Combined outfit job ${jobId} timed out`);
    }
  }
}
