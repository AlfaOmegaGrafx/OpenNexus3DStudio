/**
 * Accepted avatars and clothing pieces for OpenNexus 3D.
 *
 * A Clothing Studio result stays a draft until the user accepts it here.
 * The slot is the index. The room reads the active dressed avatar only
 * while Space-Time is connected.
 */
import { APPEARANCE_SLOTS } from './appearanceClothing.js';
import { recordAvatarWear } from './avatarWearSync.js';
import { suggestGarmentName as suggestDefault } from './garmentNameSuggestion.js';

export const AVATAR_WALLET_KEY = 'opennexus-wallet-avatars';
export const AVATAR_WALLET_EVENT = 'opennexus-wallet-avatar';

const SLOTS = new Set(APPEARANCE_SLOTS);

function emptyBook() {
  return { avatars: [], activeId: null, pendingPieces: {} };
}

function storageGet() {
  try {
    return globalThis.localStorage?.getItem(AVATAR_WALLET_KEY) || '';
  } catch {
    return '';
  }
}

function storageSet(book) {
  try {
    globalThis.localStorage?.setItem(AVATAR_WALLET_KEY, JSON.stringify(book));
  } catch {
    /* private mode */
  }
}

export function readAvatarWallet() {
  try {
    const parsed = JSON.parse(storageGet() || '');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyBook();
    return {
      avatars: Array.isArray(parsed.avatars) ? parsed.avatars : [],
      activeId: typeof parsed.activeId === 'string' ? parsed.activeId : null,
      pendingPieces: parsed.pendingPieces && typeof parsed.pendingPieces === 'object'
        ? parsed.pendingPieces
        : {},
    };
  } catch {
    return emptyBook();
  }
}

function writeBook(book, detail) {
  storageSet(book);
  publishWalletList(book);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AVATAR_WALLET_EVENT, { detail }));
  }
  return book;
}

function publishWalletList(book) {
  if (typeof fetch !== 'function') return;
  const avatars = (book.avatars || [])
    .filter((row) => row?.avatarUrl && /^https?:\/\//i.test(row.avatarUrl))
    .map((row) => ({
      id: row.id,
      name: row.name,
      avatarUrl: row.avatarUrl,
      active: row.id === book.activeId,
    }));
  fetch('/__presence/wallet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatars }),
  }).catch(() => {});
}

/**
 * @param {{ avatarFromImage?: boolean, creature?: boolean, gaussian?: boolean }} flags
 */
export function bodyRecordKind({ avatarFromImage = false, creature = false, gaussian = false } = {}) {
  if (gaussian) return 'gaussian';
  if (creature) return 'stylized';
  if (avatarFromImage) return 'selfie';
  return 'body';
}

/** Selfie, gaussian, and the generated humanoid body stay with the owner. */
export function isSoulboundBody(kind) {
  return kind !== 'stylized';
}

export function listWalletAvatars() {
  return readAvatarWallet().avatars.filter((row) => row?.avatarUrl);
}

export function readActiveWalletAvatar() {
  const book = readAvatarWallet();
  return book.avatars.find((row) => row.id === book.activeId) || null;
}

/**
 * @param {string} id
 */
export function setActiveWalletAvatar(id) {
  const book = readAvatarWallet();
  const avatar = book.avatars.find((row) => row.id === id);
  if (!avatar?.avatarUrl) return null;
  book.activeId = avatar.id;
  writeBook(book, { roomAvatar: true, avatarUrl: avatar.avatarUrl, id: avatar.id });
  return avatar;
}

/**
 * @param {{
 *   slot?: string,
 *   segment?: string|null,
 *   originPrompt?: string,
 *   displayName?: string,
 *   assetUrl?: string,
 *   previewUrl?: string,
 *   suggestGarmentName?: typeof suggestDefault,
 * }} input
 */
export async function acceptClothingPiece({
  slot,
  segment = null,
  originPrompt = '',
  displayName = '',
  assetUrl = '',
  previewUrl = '',
  suggestGarmentName = suggestDefault,
} = {}) {
  if (!SLOTS.has(slot)) return { ok: false, reason: 'slot' };
  let name = String(displayName || '').trim();
  if (!name && previewUrl) {
    name = await suggestGarmentName(previewUrl);
  }
  if (!name) name = String(originPrompt || '').trim();
  if (!name) return { ok: false, reason: 'name' };

  const piece = {
    slot,
    segment: segment ? String(segment).slice(0, 32) : null,
    name: name.slice(0, 80),
    originPrompt: String(originPrompt || '').trim().slice(0, 120),
    assetUrl: String(assetUrl || '').slice(0, 2048),
    previewUrl: String(previewUrl || '').slice(0, 2048),
    resellable: true,
  };
  recordAvatarWear({
    slot,
    segment: piece.segment,
    label: piece.name,
    assetUrl: piece.assetUrl,
  });

  const book = readAvatarWallet();
  const active = book.avatars.find((row) => row.id === book.activeId);
  if (active) {
    active.pieces = { ...(active.pieces || {}), [slot]: piece };
  } else {
    book.pendingPieces = { ...(book.pendingPieces || {}), [slot]: piece };
  }
  writeBook(book, { roomAvatar: false, slot, name: piece.name });
  return { ok: true, piece };
}

/**
 * @param {{
 *   name?: string,
 *   avatarUrl?: string,
 *   bodyKind?: string,
 *   livenessClip?: { name?: string, size?: number }|null,
 *   bodyClip?: { name?: string, size?: number }|null,
 * }} input
 */
export function acceptDressedAvatar({
  name = '',
  avatarUrl = '',
  bodyKind = 'body',
  livenessClip = null,
  bodyClip = null,
} = {}) {
  const url = String(avatarUrl || '').trim();
  if (!url) return { ok: false, reason: 'avatar' };
  const kind = ['selfie', 'gaussian', 'stylized', 'body'].includes(bodyKind) ? bodyKind : 'body';
  const clipName = String(livenessClip?.name || '').trim();
  const bodyName = String(bodyClip?.name || '').trim();
  if (kind === 'gaussian' && !clipName) return { ok: false, reason: 'liveness' };
  if (kind === 'gaussian' && !bodyName) return { ok: false, reason: 'body' };

  const book = readAvatarWallet();
  const display = String(name || '').trim().slice(0, 80) || 'Avatar';
  const avatar = {
    id: `wallet-${Date.now()}`,
    name: display,
    avatarUrl: url.slice(0, 2048),
    bodyKind: kind,
    soulbound: isSoulboundBody(kind),
    pieces: { ...(book.pendingPieces || {}) },
    livenessClip: clipName
      ? { name: clipName.slice(0, 180), size: Number(livenessClip?.size) || 0 }
      : null,
    bodyClip: bodyName
      ? { name: bodyName.slice(0, 180), size: Number(bodyClip?.size) || 0 }
      : null,
  };
  book.pendingPieces = {};
  book.avatars = [...book.avatars, avatar].slice(-24);
  book.activeId = avatar.id;
  writeBook(book, { roomAvatar: true, avatarUrl: avatar.avatarUrl, id: avatar.id });
  return { ok: true, avatar };
}
