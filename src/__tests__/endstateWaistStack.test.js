import { describe, it, expect, vi } from 'vitest';
import { equipAppearanceComponentTrait, ensureStackedTraitGroup, STACKABLE_EQUIP_SLOTS } from '../library/appearanceClothing.js';
import { COMBINED_OUTFIT_MULTI_SLOTS, choosePieceSlot } from '../library/studioCombinedOutfit.js';

class FakeGroup { constructor(md, o) { Object.assign(this, o); this.md = md; } getCustomTrait(url) { return { url, group: this.trait }; } }
function fakeCM() {
  const map = new Map([['Waist', new FakeGroup(null, { trait: 'Waist', name: 'Waist', cullingLayer: 2 })]]);
  const md = { modelTraitsMap: map, modelTraits: [map.get('Waist')] };
  const avatar = {};
  return {
    avatar, md,
    manifestDataManager: { mainManifestData: md },
    loadCustomTrait: vi.fn(async (slot, url) => { if (!map.has(slot)) throw new Error('no ' + slot); avatar[slot] = url; }),
  };
}

describe('Waist holds two pieces (pants + shin guards)', () => {
  it('Waist is multi in combine + equip, legwear maps to Waist', () => {
    expect(COMBINED_OUTFIT_MULTI_SLOTS.has('Waist')).toBe(true);
    expect(STACKABLE_EQUIP_SLOTS.has('Waist')).toBe(true);
    expect(choosePieceSlot('Legs', 'shin guards')).toBe('Waist');
    expect(choosePieceSlot('Legs', 'pants')).toBe('Waist');
  });
  it('second Waist piece equips into Waist_2 overlay and keeps the first', async () => {
    const cm = fakeCM();
    const a = await equipAppearanceComponentTrait(cm, 'pants.vrm', 'Legs', { stackIndex: 1 });
    const b = await equipAppearanceComponentTrait(cm, 'shin.vrm', 'Legs', { stackIndex: 2 });
    expect(a).toMatchObject({ slot: 'Waist', equipped: true });
    expect(b).toMatchObject({ slot: 'Waist_2', equipped: true });
    expect(cm.avatar).toEqual({ Waist: 'pants.vrm', Waist_2: 'shin.vrm' });
    // overlay is hidden: not a tile group
    expect(cm.md.modelTraits.map((g) => g.trait)).toEqual(['Waist']);
    expect(cm.md.modelTraitsMap.get('Waist_2').cullingLayer).toBe(2);
  });
  it('non-stackable slot ignores stackIndex', async () => {
    const cm = fakeCM();
    expect(ensureStackedTraitGroup(cm, 'Waist', 1)).toBeNull();
    cm.md.modelTraitsMap.set('Chest', new FakeGroup(null, { trait: 'Chest' }));
    const r = await equipAppearanceComponentTrait(cm, 'j.vrm', 'Chest', { stackIndex: 2 });
    expect(r.slot).toBe('Chest');
    expect(cm.md.modelTraitsMap.has('Chest_2')).toBe(false);
  });
});
