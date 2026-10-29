import { describe, expect, it } from 'vitest';
import {
  RMRK_CATALOG_PARTS,
  buildAppearanceCatalogPartList,
  buildEquippableClothingWrite,
  buildSoulboundBodyWrite,
  canResellRmrkKind,
  catalogPartForAppearance,
  createSoulboundRental,
  rmrkWizardDraft,
  settleSoulboundRental,
} from '../library/rmrkAppearanceCatalog.js';

describe('rmrk appearance catalog', () => {
  it('gives every appearance slot its own catalog part and keeps the body base fixed', () => {
    const slots = new Set(RMRK_CATALOG_PARTS.map((part) => part.slot).filter(Boolean));
    expect([...slots].sort()).toEqual(
      ['Body', 'Chest', 'Hair', 'Hands', 'Head', 'Legs', 'Neck', 'Shoes', 'Waist'].sort(),
    );
    const base = RMRK_CATALOG_PARTS.find((part) => part.kind === 'soulbound-base');
    expect(base.itemType).toBe(2);
    expect(base.equippableGroupId).toBe(0);
    expect(catalogPartForAppearance('Head', 'eyewear').key).toBe('Head|eyewear');
    expect(catalogPartForAppearance('Legs').slot).toBe('Legs');
  });

  it('writes a clothing piece as an equippable asset into that slot', () => {
    const write = buildEquippableClothingWrite({
      slot: 'Head',
      segment: 'hat',
      label: 'baseball cap',
      metadataURI: 'https://example.test/cap.vrm',
    }, { parentAddress: '0xabc' });
    expect(write.resaleAllowed).toBe(true);
    expect(write.calls[0].method).toBe('addEquippableAssetEntry');
    expect(write.calls[0].args.equippableGroupId).toBe(write.equippableGroupId);
    expect(write.calls[0].args.metadataURI).toBe('https://example.test/cap.vrm');
    expect(write.calls[0].args.partIds).toEqual([]);
    expect(write.calls[1]).toEqual({
      method: 'setValidParentForEquippableGroup',
      args: {
        equippableGroupId: write.equippableGroupId,
        parentAddress: '0xabc',
        partId: write.partId,
      },
    });
    expect(write.wizard.name).toBe('baseball cap');
    expect(write.wizard.symbol).toBe('BASEBA');
    expect(write.wizard.features.nestMintWithAssets).toBe(true);
  });

  it('mints the body base as soulbound and refuses resale', () => {
    const write = buildSoulboundBodyWrite({ metadataURI: 'https://example.test/body.vrm', owner: '0xowner' });
    expect(write.transferable).toBe(false);
    expect(write.resaleAllowed).toBe(false);
    expect(canResellRmrkKind(write.kind)).toBe(false);
    expect(canResellRmrkKind('clothing-equippable')).toBe(true);
    expect(write.calls[0].args.equippableGroupId).toBe(0);
    expect(write.calls[0].args.partIds).toContain(write.partId);
    expect(write.wizard.name).toBe('Soulbound body base');
    expect(write.wizard.constructorArgs.royaltyRecipient).toBe('0xowner');
    const list = buildAppearanceCatalogPartList();
    expect(list).toHaveLength(RMRK_CATALOG_PARTS.length);
    expect(list[0].part.itemType).toBe(2);
  });

  it('rents the soulbound body for a period and returns use to the owner', () => {
    const start = 1_000_000;
    const rental = createSoulboundRental({
      owner: '0xOwner',
      renter: '0xRenter',
      feeAmount: '2',
      durationMs: 5_000,
      now: start,
    });
    expect(rental.feePaidTo).toBe('0xOwner');
    expect(rental.resaleAllowed).toBe(false);
    expect(settleSoulboundRental(rental, start + 1).status).toBe('active');
    const done = settleSoulboundRental(rental, start + 5_000);
    expect(done.status).toBe('returned');
    expect(done.returnedTo).toBe('0xOwner');
    expect(() => createSoulboundRental({
      owner: '0xOwner',
      renter: '0xOwner',
      feeAmount: '2',
      durationMs: 5_000,
    })).toThrow(/different renter/);
  });

  it('fills the wizard name from the piece', () => {
    expect(rmrkWizardDraft({ label: 'thin silver chain' }).name).toBe('thin silver chain');
  });
});
