/**
 * RMRK catalog mapping for Choose Appearance.
 *
 * Follows docs/docs/WALLET_OWNED_ASSETS_AVATAR_APPROACH.md and the RMRK
 * calls in https://evm.rmrk.app/basic-usage/catalog and
 * https://evm.rmrk.app/basic-usage/configuring-equippability.
 * Wizard fields match the live form at https://wizard.rmrk.app/
 * (name, symbol, and the six module toggles on that page).
 *
 * The soulbound body base is not transferable (ERC-6454). A rental grants
 * use for a period and then returns that use to the owner. The token stays
 * in the owner's wallet. Clothing equippables are the pieces that can be resold.
 */
import { ACCESSORY_SEGMENT, APPEARANCE_SLOTS } from './appearanceClothing.js';

/** Off until a rigged model exists and the catalog write is rebuilt. */
export const RMRK_MINT_ENABLED = false;

export const RMRK_SLOT_PART = 1;
export const RMRK_FIXED_PART = 2;
export const RMRK_ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const HEAD_SEGMENTS = [
  ACCESSORY_SEGMENT.HAT,
  ACCESSORY_SEGMENT.EYEWEAR,
  ACCESSORY_SEGMENT.EARRINGS,
  ACCESSORY_SEGMENT.HELMET,
  ACCESSORY_SEGMENT.MASK,
  ACCESSORY_SEGMENT.CROWN,
];
const HAND_SEGMENTS = [
  ACCESSORY_SEGMENT.WRISTWEAR,
  ACCESSORY_SEGMENT.LIGHT_GLOVES,
  ACCESSORY_SEGMENT.COVERING_GLOVES,
];
const NECK_SEGMENTS = [
  ACCESSORY_SEGMENT.NECKLACE,
  ACCESSORY_SEGMENT.SCARF,
  ACCESSORY_SEGMENT.COLLAR,
];

/** Stable catalog parts. partId is the 1-based index. */
const PART_DEFS = [
  { key: 'base', kind: 'soulbound-base', itemType: RMRK_FIXED_PART, z: 0, label: 'Soulbound body base' },
  ...HEAD_SEGMENTS.map((segment) => ({
    key: `Head|${segment}`,
    kind: 'clothing-equippable',
    slot: 'Head',
    segment,
    itemType: RMRK_SLOT_PART,
    z: 2,
  })),
  { key: 'Hair', kind: 'clothing-equippable', slot: 'Hair', segment: null, itemType: RMRK_SLOT_PART, z: 3 },
  ...HAND_SEGMENTS.map((segment) => ({
    key: `Hands|${segment}`,
    kind: 'clothing-equippable',
    slot: 'Hands',
    segment,
    itemType: RMRK_SLOT_PART,
    z: 2,
  })),
  ...NECK_SEGMENTS.map((segment) => ({
    key: `Neck|${segment}`,
    kind: 'clothing-equippable',
    slot: 'Neck',
    segment,
    itemType: RMRK_SLOT_PART,
    z: 2,
  })),
  { key: 'Chest', kind: 'clothing-equippable', slot: 'Chest', segment: null, itemType: RMRK_SLOT_PART, z: 1 },
  { key: 'Waist', kind: 'clothing-equippable', slot: 'Waist', segment: null, itemType: RMRK_SLOT_PART, z: 1 },
  { key: 'Legs', kind: 'clothing-equippable', slot: 'Legs', segment: null, itemType: RMRK_SLOT_PART, z: 1 },
  { key: 'Shoes', kind: 'clothing-equippable', slot: 'Shoes', segment: null, itemType: RMRK_SLOT_PART, z: 1 },
  { key: 'Body', kind: 'clothing-equippable', slot: 'Body', segment: null, itemType: RMRK_SLOT_PART, z: 1 },
];

export const RMRK_CATALOG_PARTS = Object.freeze(
  PART_DEFS.map((part, index) => Object.freeze({
    ...part,
    partId: index + 1,
    equippableGroupId: part.kind === 'soulbound-base' ? 0 : index + 1,
  })),
);

const PART_BY_KEY = new Map(RMRK_CATALOG_PARTS.map((part) => [part.key, part]));

export function appearanceCatalogKey(slot, segment = null) {
  if (segment) return `${slot}|${segment}`;
  return slot;
}

export function catalogPartForAppearance(slot, segment = null) {
  return PART_BY_KEY.get(appearanceCatalogKey(slot, segment))
    || PART_BY_KEY.get(slot)
    || null;
}

export function canResellRmrkKind(kind) {
  return kind === 'clothing-equippable';
}

/** Wizard form at wizard.rmrk.app, filled from a piece label. */
export function rmrkWizardDraft({
  label = '',
  kind = 'clothing-equippable',
  owner = '',
} = {}) {
  const clean = String(label || '').trim();
  const name = kind === 'soulbound-base'
    ? 'Soulbound body base'
    : (clean || 'Clothing accessory');
  const letters = name.replace(/[^A-Za-z0-9]/g, '');
  const symbol = (letters.slice(0, 6) || 'ITEM').toUpperCase();
  return {
    name,
    symbol,
    kind,
    resaleAllowed: canResellRmrkKind(kind),
    transferable: kind !== 'soulbound-base',
    features: {
      erc20Holder: false,
      enumerable: true,
      updatableContractUri: true,
      batchAddAssets: true,
      mintWithAssets: true,
      nestMintWithAssets: true,
    },
    constructorArgs: {
      collectionMetadata: '',
      maxSupply: 0,
      royaltyRecipient: owner || RMRK_ZERO_ADDRESS,
      royaltyPercentageBps: 0,
    },
  };
}

export function catalogIntakeForPart(part, metadataURI = '') {
  return {
    partId: part.partId,
    part: {
      itemType: part.itemType,
      z: part.z,
      equippable: [],
      metadataURI,
    },
  };
}

/** Every appearance slot and the soulbound base, ready for catalog.addPartList. */
export function buildAppearanceCatalogPartList() {
  return RMRK_CATALOG_PARTS.map((part) => catalogIntakeForPart(part, part.label || part.key));
}

/**
 * One clothing accessory → addEquippableAssetEntry + setValidParentForEquippableGroup.
 * Equippable-into-parent uses the zero catalog address, per the RMRK equippability doc.
 */
export function buildEquippableClothingWrite(piece, { parentAddress = '' } = {}) {
  const slot = piece?.slot || piece?.appearance_slot;
  if (!APPEARANCE_SLOTS.includes(slot)) return null;
  const segment = piece?.segment || piece?.accessory_segment || null;
  const part = catalogPartForAppearance(slot, segment);
  if (!part || part.kind !== 'clothing-equippable') return null;
  const label = String(piece?.label || piece?.name || '').trim();
  const metadataURI = String(piece?.metadataURI || piece?.assetUrl || piece?.directory || '').trim();
  return {
    kind: 'clothing-equippable',
    resaleAllowed: true,
    transferable: true,
    slot,
    segment: part.segment || null,
    partId: part.partId,
    equippableGroupId: part.equippableGroupId,
    wizard: rmrkWizardDraft({ label, kind: 'clothing-equippable', owner: piece?.owner }),
    calls: [
      {
        method: 'addEquippableAssetEntry',
        args: {
          equippableGroupId: part.equippableGroupId,
          catalogAddress: RMRK_ZERO_ADDRESS,
          metadataURI,
          partIds: [],
        },
      },
      {
        method: 'setValidParentForEquippableGroup',
        args: {
          equippableGroupId: part.equippableGroupId,
          parentAddress: parentAddress || RMRK_ZERO_ADDRESS,
          partId: part.partId,
        },
      },
    ],
  };
}

/** Soulbound body base → composable asset on the catalog. Not resaleable. */
export function buildSoulboundBodyWrite({ metadataURI = '', owner = '' } = {}) {
  const base = PART_BY_KEY.get('base');
  const slotPartIds = RMRK_CATALOG_PARTS.filter((part) => part.itemType === RMRK_SLOT_PART).map((part) => part.partId);
  return {
    kind: 'soulbound-base',
    resaleAllowed: false,
    transferable: false,
    partId: base.partId,
    wizard: rmrkWizardDraft({ kind: 'soulbound-base', owner }),
    calls: [
      {
        method: 'addEquippableAssetEntry',
        args: {
          equippableGroupId: 0,
          catalogAddress: '',
          metadataURI,
          partIds: [base.partId, ...slotPartIds],
        },
      },
    ],
  };
}

const RENTALS_KEY = 'opennexus-rmrk-soulbound-rentals';

function readRentals() {
  try {
    const raw = globalThis.sessionStorage?.getItem(RENTALS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRentals(rows) {
  try {
    globalThis.sessionStorage?.setItem(RENTALS_KEY, JSON.stringify(rows));
  } catch {
    /* private mode */
  }
}

/**
 * Timed use of the soulbound body. The token is not transferred.
 * When the period ends, settleSoulboundRental returns use to the owner.
 */
export function createSoulboundRental({
  owner,
  renter,
  feeAmount,
  feeAsset = 'USDC',
  durationMs,
  now = Date.now(),
} = {}) {
  const from = String(owner || '').trim();
  const to = String(renter || '').trim();
  const fee = String(feeAmount || '').trim();
  const duration = Number(durationMs);
  if (!from || !to || from.toLowerCase() === to.toLowerCase()) {
    throw new Error('Rental needs an owner and a different renter.');
  }
  if (!fee || Number(fee) <= 0) {
    throw new Error('Rental fee is set by the owner.');
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('Rental period is set by the owner.');
  }
  const rental = {
    kind: 'soulbound-base',
    resaleAllowed: false,
    transferable: false,
    owner: from,
    renter: to,
    feeAmount: fee,
    feeAsset,
    feePaidTo: from,
    startedAt: now,
    useUntil: now + duration,
    status: 'active',
  };
  const rows = readRentals().filter((row) => row.owner?.toLowerCase() !== from.toLowerCase() || row.status !== 'active');
  rows.push(rental);
  writeRentals(rows);
  return rental;
}

export function settleSoulboundRental(rental, now = Date.now()) {
  if (!rental || rental.kind !== 'soulbound-base') return rental || null;
  if (rental.status === 'returned') return rental;
  if (now < rental.useUntil) return rental;
  const returned = { ...rental, status: 'returned', returnedTo: rental.owner };
  const rows = readRentals().map((row) => (
    row.owner === rental.owner && row.startedAt === rental.startedAt ? returned : row
  ));
  writeRentals(rows);
  return returned;
}

export function listSoulboundRentals() {
  return readRentals();
}
