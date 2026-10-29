/**
 * Clothing switch in OpenNexus 3D.
 *
 * The avatar is made in Clothing Studio. Switching a slot here updates the
 * local avatar first, tells the presence room, and keeps an RMRK catalog
 * draft. The draft is not sent while minting is off.
 */
import { APPEARANCE_SLOTS } from './appearanceClothing.js';
import {
  buildEquippableClothingWrite,
  catalogPartForAppearance,
  RMRK_MINT_ENABLED,
} from './rmrkAppearanceCatalog.js';
import { isLocalOnlyAvatarUrl, makePresenceMessage } from './spacetimePresenceProtocol.js';

export const AVATAR_WEAR_EVENT = 'opennexus-avatar-wear';
export const AVATAR_WEAR_STORAGE_KEY = 'opennexus-avatar-wear';
export const AVATAR_WEAR_CHAIN_KEY = 'opennexus-avatar-wear-chain';

const WEAR_SLOTS = new Set(APPEARANCE_SLOTS);

/**
 * A peer can fetch only an http(s) URL. Blob and file URLs stay on this machine.
 * @param {string} url
 */
export function absoluteWearUrl(url) {
  const raw = String(url || '').trim();
  if (!raw || isLocalOnlyAvatarUrl(raw)) return '';
  if (/^https?:\/\//i.test(raw)) return raw.slice(0, 2048);
  if (raw.startsWith('/') && typeof location !== 'undefined' && location.origin) {
    return `${location.origin}${raw}`.slice(0, 2048);
  }
  return '';
}

/**
 * @param {{ slot?: string, segment?: string|null, label?: string, assetUrl?: string, seq?: number }} input
 */
export function planAvatarWear({
  slot,
  segment = null,
  label = '',
  assetUrl = '',
  seq = Date.now(),
} = {}) {
  if (!WEAR_SLOTS.has(slot)) return null;
  const part = catalogPartForAppearance(slot, segment) || catalogPartForAppearance(slot, null);
  const url = absoluteWearUrl(assetUrl);
  const entry = {
    slot,
    segment: part?.segment || (segment ? String(segment).slice(0, 32) : null),
    partId: part?.partId || 0,
    label: String(label || '').trim().slice(0, 80),
    assetUrl: url,
    seq: Number.isFinite(Number(seq)) ? Number(seq) : Date.now(),
  };
  const catalogWrite = url && part
    ? buildEquippableClothingWrite({
      slot,
      segment: entry.segment,
      label: entry.label,
      metadataURI: url,
      assetUrl: url,
    })
    : null;
  return {
    local: entry,
    message: makePresenceMessage('wear', entry),
    catalogWrite,
    chain: RMRK_MINT_ENABLED ? 'ready' : 'held',
  };
}

function storageGet(key) {
  try {
    return globalThis.localStorage?.getItem(key) || '';
  } catch {
    return '';
  }
}

function storageSet(key, value) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    /* private mode */
  }
}

/** @returns {Record<string, object>} */
export function readLocalWear() {
  try {
    const parsed = JSON.parse(storageGet(AVATAR_WEAR_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalWear(map) {
  storageSet(AVATAR_WEAR_STORAGE_KEY, JSON.stringify(map));
}

function rememberChainDraft(plan) {
  if (!plan?.catalogWrite) return;
  let rows = [];
  try {
    const parsed = JSON.parse(storageGet(AVATAR_WEAR_CHAIN_KEY) || '[]');
    rows = Array.isArray(parsed) ? parsed : [];
  } catch {
    rows = [];
  }
  const next = rows.filter((row) => row?.slot !== plan.local.slot);
  next.push({
    slot: plan.local.slot,
    partId: plan.local.partId,
    chain: plan.chain,
    catalogWrite: plan.catalogWrite,
    at: Date.now(),
  });
  storageSet(AVATAR_WEAR_CHAIN_KEY, JSON.stringify(next.slice(-24)));
}

function publish(plan) {
  if (typeof window === 'undefined' || !plan) return;
  window.dispatchEvent(new CustomEvent(AVATAR_WEAR_EVENT, { detail: plan }));
}

/**
 * OpenNexus 3D switched this slot. Local record first, then the room event.
 * @param {{ slot?: string, segment?: string|null, label?: string, assetUrl?: string }} input
 */
export function recordAvatarWear(input) {
  const plan = planAvatarWear(input);
  if (!plan) return null;
  const map = readLocalWear();
  map[plan.local.slot] = plan.local;
  writeLocalWear(map);
  rememberChainDraft(plan);
  publish(plan);
  return plan;
}

/**
 * OpenNexus 3D cleared this slot.
 * @param {string} slot
 */
export function clearAvatarWear(slot) {
  const plan = planAvatarWear({ slot, assetUrl: '', label: '', seq: Date.now() });
  if (!plan) return null;
  const map = readLocalWear();
  delete map[slot];
  writeLocalWear(map);
  publish(plan);
  return plan;
}
