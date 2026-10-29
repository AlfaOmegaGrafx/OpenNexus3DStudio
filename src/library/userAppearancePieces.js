/**
 * Persisted user appearance pieces → Avatar Creator "Choose appearance" slots.
 *
 * Source of truth is the API store (GET /api/v1/auto-rigging/appearance-pieces),
 * which records every rigged Clothing Studio piece with its slot. On each load of
 * the Appearance page the pieces are injected into the matching manifest model
 * group (Body/Head/Hands/Shoes/Chest/Waist/Neck/Legs/Hair — the pack groups;
 * legwear is stored under Legs, never Waist) so they are selectable
 * and survive reload. Not the wallet / not on-chain.
 */
import { resolveTaskModelUrl } from './taskModelUrl.js';
import { cullingLayerForAppearanceSlot } from './appearanceClothing.js';
import { get3daigcAuthHeaders } from './taskManager.js';
import { buildEquippableClothingWrite, RMRK_MINT_ENABLED } from './rmrkAppearanceCatalog.js';

export const CHOOSE_APPEARANCE_SLOTS = Object.freeze([
  'Body', 'Head', 'Hands', 'Shoes', 'Chest', 'Waist', 'Neck', 'Legs', 'Hair',
]);

export const USER_PIECE_ID_PREFIX = 'user_piece_';

export function userPieceTraitId(jobId) {
  return `${USER_PIECE_ID_PREFIX}${jobId}`;
}

export function isUserPieceTraitId(id) {
  return typeof id === 'string' && id.startsWith(USER_PIECE_ID_PREFIX);
}

/** GET appearance-pieces. @returns {Promise<Array<object>>} */
export async function fetchUserAppearancePieces({
  apiEndpoint,
  fitBodyJobId = null,
  slot = null,
  includeFlagged = false,
  fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
} = {}) {
  if (!fetchImpl) return [];
  const qs = new URLSearchParams();
  if (includeFlagged) qs.set('include_flagged', 'true');
  if (fitBodyJobId) qs.set('fit_body_job_id', fitBodyJobId);
  if (slot) qs.set('slot', slot);
  const path = `/api/v1/auto-rigging/appearance-pieces${qs.toString() ? `?${qs}` : ''}`;
  const url = resolveTaskModelUrl(path, apiEndpoint) || path;
  const resp = await fetchImpl(url, { headers: get3daigcAuthHeaders() });
  if (!resp.ok) throw new Error(`appearance-pieces HTTP ${resp.status}`);
  const body = await resp.json();
  return Array.isArray(body?.pieces) ? body.pieces : [];
}

/**
 * Resolve a character-traits.md relative path the way ModelTrait does for native
 * traits: assetsLocation + traitsDirectory + directory (thumbnails use
 * thumbnailsDirectory). The pieces manifest's assetsLocation is the API root.
 */
export function resolvePieceManifestPath(relative, apiEndpoint, assetsLocation = '/api/v1/', subDirectory = '') {
  if (!relative) return '';
  const base = `${assetsLocation || ''}${subDirectory || ''}`;
  const joined = `${base.replace(/\/+$/, '')}/${String(relative).replace(/^\/+/, '')}`;
  return resolveTaskModelUrl(joined, apiEndpoint) || joined;
}

/** Store entry (with its API manifest_entry) → a native-shaped manifest trait entry. */
export function userPieceToTraitOptions(piece, apiEndpoint, { includeFlagged = false } = {}) {
  if (!piece?.job_id || !CHOOSE_APPEARANCE_SLOTS.includes(piece.slot)) return null;
  // Whole garbed body — not a slot piece. Only shown in review mode (?showFlaggedPieces=1).
  if (piece.full_body && !includeFlagged) return null;
  const label = String(piece.label || '').replace(/^e2e_endstate_r\d+_/, '').replace(/_/g, ' ').trim();
  // character-traits.md collection entry: id, name, directory, thumbnail, cullingLayer, type.
  const entry = piece.manifest_entry || {
    id: userPieceTraitId(piece.job_id),
    directory: `system/jobs/${piece.job_id}/download?asset=vrm`,
    thumbnail: `auto-rigging/appearance-pieces/${piece.job_id}/thumbnail`,
    type: 'user_piece',
  };
  const assetsLocation = piece.manifest_assets_location || '/api/v1/';
  const fullDirectory = resolvePieceManifestPath(entry.directory, apiEndpoint, assetsLocation);
  const fullThumbnail = resolvePieceManifestPath(entry.thumbnail, apiEndpoint, assetsLocation);
  const cullingLayer = typeof entry.cullingLayer === 'number'
    ? entry.cullingLayer
    : typeof piece.culling_layer === 'number'
      ? piece.culling_layer
      : cullingLayerForAppearanceSlot(piece.slot);
  const opts = {
    id: entry.id || userPieceTraitId(piece.job_id),
    name: `${piece.full_body ? '⚠ whole body · ' : ''}My ${piece.slot}: ${label || entry.name || String(piece.job_id).slice(0, 8)}`,
    directory: entry.directory,
    thumbnail: entry.thumbnail,
    // ModelTrait keeps explicit full* paths (the pieces live on the API, not in the pack's assetsLocation).
    fullDirectory,
    fullThumbnail,
    // docs Pages/appearance.md: culling per APPEARANCE_SLOT_CULLING_LAYER (API mirrors it).
    cullingLayer,
    type: entry.type || 'user_piece',
    appearanceSlot: piece.slot,
  };
  if (Array.isArray(entry.cullingDistance)) opts.cullingDistance = entry.cullingDistance;
  return opts;
}

function findModelGroup(manifestDataManager, slot) {
  if (!manifestDataManager) return null;
  const main = manifestDataManager.mainManifestData;
  const fromMain = main?.getModelGroup?.(slot);
  if (fromMain) return fromMain;
  for (const md of manifestDataManager.manifestDataCollection || []) {
    const g = md?.getModelGroup?.(slot);
    if (g) return g;
  }
  return null;
}

/**
 * Inject pieces into the loaded manifest groups.
 * @returns {{added:number, present:number, bySlot:Record<string,number>, missingSlots:string[]}}
 */
export function injectUserAppearancePieces(manifestDataManager, pieces, apiEndpoint, {
  TraitClass,
  includeFlagged = false,
} = {}) {
  if (typeof TraitClass !== 'function') throw new Error('injectUserAppearancePieces needs TraitClass');
  const bySlot = {};
  const missing = new Set();
  let added = 0;
  let present = 0;
  for (const piece of pieces || []) {
    const opts = userPieceToTraitOptions(piece, apiEndpoint, { includeFlagged });
    if (!opts) continue;
    const group = findModelGroup(manifestDataManager, piece.slot);
    if (!group) {
      missing.add(piece.slot);
      continue;
    }
    bySlot[piece.slot] = (bySlot[piece.slot] || 0) + 1;
    present += 1;
    if (group.getTrait?.(opts.id)) continue;
    const trait = new TraitClass(group, opts);
    group.appendCollection({ collection: [trait] }, false);
    added += 1;
  }
  return { added, present, bySlot, missingSlots: [...missing] };
}

/** Review mode (?showFlaggedPieces=1): also list whole-body pieces, marked ⚠. */
export function flaggedPiecesReviewMode() {
  try {
    return new URLSearchParams(globalThis.location?.search || '').get('showFlaggedPieces') === '1';
  } catch {
    return false;
  }
}

const EQUIP_DRAFT_KEY = 'opennexus-rmrk-mint-drafts';

/** Pieces that landed in Choose Appearance get an equippable contract draft. */
export function rememberEquippableDrafts(pieces = []) {
  if (!RMRK_MINT_ENABLED) return [];
  const writes = [];
  for (const piece of pieces || []) {
    if (piece?.full_body) continue;
    const write = buildEquippableClothingWrite({
      slot: piece?.slot,
      segment: piece?.accessory_segment || null,
      label: piece?.label,
      metadataURI: piece?.manifest_entry?.directory || '',
    });
    if (write) writes.push(write);
  }
  if (!writes.length) return [];
  try {
    const prev = JSON.parse(globalThis.sessionStorage?.getItem(EQUIP_DRAFT_KEY) || '[]');
    const next = [...(Array.isArray(prev) ? prev : []), ...writes];
    globalThis.sessionStorage?.setItem(EQUIP_DRAFT_KEY, JSON.stringify(next.slice(-40)));
  } catch {
    /* private mode */
  }
  return writes;
}

/** Fetch + inject; never throws (Appearance page must still load offline). */
export async function syncUserAppearancePieces(characterManager, {
  apiEndpoint,
  fetchImpl,
  includeFlagged = flaggedPiecesReviewMode(),
} = {}) {
  const mdm = characterManager?.manifestDataManager;
  if (!mdm?.hasExistingManifest?.()) return { added: 0, present: 0, bySlot: {}, missingSlots: [] };
  try {
    const pieces = await fetchUserAppearancePieces({ apiEndpoint, fetchImpl, includeFlagged });
    rememberEquippableDrafts(pieces);
    // Lazy: CharacterManifestData pulls the exporter/KTX stack.
    const { ModelTrait } = await import('./CharacterManifestData.js');
    return injectUserAppearancePieces(mdm, pieces, apiEndpoint, { TraitClass: ModelTrait, includeFlagged });
  } catch (err) {
    console.warn('[Appearance] user pieces unavailable:', err?.message || err);
    return { added: 0, present: 0, bySlot: {}, missingSlots: [], error: err?.message || String(err) };
  }
}
