/**
 * Shared Studio card preview resolver (stage cards + flow nodes).
 * One place picks which URL a card shows, so the two card files cannot drift.
 * 5:17 PM EDT 2026-10-24 user: every card shows its URL whenever one exists;
 * "No mesh URL yet" only when no URL exists anywhere.
 * Pure data: no React, no fetch.
 */
import { rigCardPreviewUrl } from './taskModelUrl.js';

/** Rigged clothing / trait first, then the rig/export output, then the plain mesh. */
export const STUDIO_PREVIEW_MESH_FIELDS = Object.freeze([
  // rigged (clothing-fit trait)
  'traitUrl',
  'trait_url',
  'riggedUrl',
  'riggedMeshUrl',
  // rig / export output
  'rigUrl',
  'rigMeshUrl',
  'exportUrl',
  'exportMeshUrl',
  'vrmUrl',
  'vrm_url',
  // plain mesh
  'meshUrl',
  'mesh_url',
  'glbUrl',
  'glb_url',
  'modelUrl',
  'model_url',
  'previewMeshUrl',
]);

export const STUDIO_PREVIEW_IMAGE_FIELDS = Object.freeze([
  'imageUrl',
  'image_url',
  'previewImageUrl',
  'thumbnailUrl',
  'previewUrl',
]);

function firstUrl(obj, fields) {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of fields) {
    const v = obj[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

/** 3D URL for a card item (clothing result, node data). Null only when none exists. */
export function resolveStudioPreviewMeshUrl(item) {
  return firstUrl(item, STUDIO_PREVIEW_MESH_FIELDS);
}

/** True when the 3D URL picked for the item is the rigged trait. */
export function studioPreviewMeshIsRigged(item) {
  const url = resolveStudioPreviewMeshUrl(item);
  return Boolean(url && url === firstUrl(item, ['traitUrl', 'trait_url', 'riggedUrl', 'riggedMeshUrl']));
}

/**
 * Garment-card photo. The fully clothed preview lists every garment name, so it
 * must not stand in as each piece's own image.
 */
export function studioGarmentCardImageUrl(item, garbedImageUrl) {
  const url = resolveStudioPreviewImageUrl(item);
  if (!url) return null;
  if (garbedImageUrl && url === garbedImageUrl) return null;
  return url;
}

/** 2D URL for a card item (image node data, clothing result). */
export function resolveStudioPreviewImageUrl(item) {
  const direct = firstUrl(item, STUDIO_PREVIEW_IMAGE_FIELDS);
  if (direct) return direct;
  if (Array.isArray(item?.views)) {
    for (const v of item.views) {
      const u = firstUrl(v, STUDIO_PREVIEW_IMAGE_FIELDS);
      if (u) return u;
    }
  }
  return null;
}

const IMAGE_KINDS = new Set(['text_to_image', 'image_edit']);

/**
 * Preview URL for a Studio node card by kind. Rig cards use the glb preview of the rig VRM.
 * @param {{kind?: string, data?: object}} node
 */
export function resolveStudioNodePreviewUrl(node) {
  if (!node) return null;
  const data = node.data || {};
  if (IMAGE_KINDS.has(node.kind)) return resolveStudioPreviewImageUrl(data);
  const url = resolveStudioPreviewMeshUrl(data);
  if (url && node.kind === 'auto_rigging') return rigCardPreviewUrl(url) || url;
  return url;
}

/** Empty state ("No mesh URL yet") only when the item has no 3D URL at all. */
export function studioCardShowsNoMeshUrl(item) {
  return !resolveStudioPreviewMeshUrl(item);
}

const JOB_IN_URL = /\/jobs\/([^/?#]+)/i;

function taskJobId(task) {
  return task?.job_id || task?.jobId || task?.result?.job_id || null;
}

function taskTime(task) {
  const value = task?.completedAt || task?.completed_at || task?.updatedAt || task?.createdAt || 0;
  if (value instanceof Date) return value.getTime() || 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function taskPrompt(task) {
  return String(
    task?.prompt ||
      task?.options?.text_prompt ||
      task?.options?.prompt ||
      task?.result?.inputs?.text_prompt ||
      '',
  ).trim();
}

/**
 * Card image URL that can actually be shown.
 * A stored `/jobs/{id}/download` whose job is gone must not be fetched (that is the HTTP 404).
 * When a completed text-to-image task's prompt starts with this card's label, use that job instead.
 * Before the task list has loaded, the stored URL is kept.
 * @param {string|null|undefined} imageUrl
 * @param {{ label?: string, tasks?: object[] }} [opts]
 * @returns {string|null}
 */
export function studioImageUrlThatLoads(imageUrl, { label, tasks } = {}) {
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) return null;
  const list = Array.isArray(tasks) ? tasks : [];
  const id = imageUrl.match(JOB_IN_URL)?.[1] || null;
  if (!id || list.length === 0) return imageUrl;
  const completed = list.filter((task) => task && task.status === 'completed');
  if (completed.some((task) => taskJobId(task) === id)) return imageUrl;
  const want = String(label || '').trim().toLowerCase();
  if (want.length >= 8) {
    const hits = completed.filter((task) => {
      const type = task.type || task.feature;
      if (type !== 'text-to-image' && type !== 'text_to_image') return false;
      return taskPrompt(task).toLowerCase().startsWith(want);
    });
    hits.sort((a, b) => taskTime(b) - taskTime(a));
    const liveId = hits[0] ? taskJobId(hits[0]) : null;
    if (liveId) return `/api/v1/system/jobs/${liveId}/download`;
  }
  return null;
}

/**
 * Combined outfit card: shown only when it belongs to the current body auto-rig.
 * Run full pipeline clears the rig card, so an older run's outfit is hidden at once,
 * and it stays hidden until this run's own merge (signature body job = rig job) lands.
 * Continue / clothing Re-run keep the same rig job, so their outfit stays visible.
 * (5:37 PM EDT 2026-10-24 user: the combined outfit card must clear on a full run.)
 * @returns {{ outfit: object|null, url: string|null, error: string|null, stale: boolean }}
 */
export function resolveStudioCombinedOutfit(project) {
  const nodes = Array.isArray(project?.nodes) ? project.nodes : [];
  const exportData = nodes.find((n) => n.kind === 'export_asset')?.data || {};
  const clothingData = nodes.find((n) => n.kind === 'appearance_clothing')?.data || {};
  const rigData = nodes.find((n) => n.kind === 'auto_rigging')?.data || {};
  const outfit = exportData.combinedOutfit || clothingData.combinedOutfit || null;
  const url = outfit?.url || exportData.combinedOutfitUrl || null;
  const error = exportData.combinedOutfitError || null;
  if (!outfit && !url && !error) return { outfit: null, url: null, error: null, stale: false };
  const rigJob =
    rigData.jobId || (typeof rigData.meshUrl === 'string' && rigData.meshUrl.match(JOB_IN_URL)?.[1]) || null;
  const sigBody =
    typeof outfit?.signature === 'string' ? outfit.signature.split('|')[0] || null : null;
  const stale = !rigJob || Boolean(sigBody && sigBody !== rigJob);
  if (stale) return { outfit: null, url: null, error: null, stale: true };
  return { outfit, url, error, stale: false };
}

/**
 * Clothing cards = every rigged/partial result plus one placeholder card for each
 * clothing line that has no result yet (pt191u 2026-10-24: a full bodysuit line
 * with no run result vanished from the cards while the clothed preview showed it).
 * @param {Array<object>} results
 * @param {Array<object>} accessories
 */
export function listStudioClothingCardItems(results = [], accessories = []) {
  const rows = Array.isArray(results) ? results.filter(Boolean) : [];
  const accs = Array.isArray(accessories) ? accessories.filter(Boolean) : [];
  const matches = (acc, r) =>
    (acc.label && r.label === acc.label &&
      (r.appearance_slot || r.equipSlot) === acc.appearance_slot) ||
    Boolean(acc.object_name && r.objectName && String(r.objectName).includes(acc.object_name));
  const missing = accs
    .filter((acc) => !rows.some((r) => matches(acc, r)))
    .map((acc) => ({
      label: acc.label,
      appearance_slot: acc.appearance_slot,
      objectName: acc.object_name,
      placeholder: true,
    }));
  return [...rows, ...missing];
}
