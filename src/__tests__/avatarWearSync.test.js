import { describe, expect, it } from 'vitest';
import { APPEARANCE_SLOTS } from '../library/appearanceClothing.js';
import {
  absoluteWearUrl,
  planAvatarWear,
} from '../library/avatarWearSync.js';
import { catalogPartForAppearance, RMRK_MINT_ENABLED } from '../library/rmrkAppearanceCatalog.js';
import {
  PRESENCE_WEAR_SLOTS,
  sanitizePresenceWear,
} from '../library/spacetimePresenceProtocol.js';

describe('avatar wear sync', () => {
  it('uses the OpenNexus appearance slots on the presence wear message', () => {
    expect([...PRESENCE_WEAR_SLOTS]).toEqual([...APPEARANCE_SLOTS]);
  });

  it('plans a Chest switch with the catalog part and holds the chain draft', () => {
    const chest = catalogPartForAppearance('Chest');
    const plan = planAvatarWear({
      slot: 'Chest',
      label: 'wool coat',
      assetUrl: 'https://192.168.1.158:7842/api/v1/system/jobs/abc/download?asset=vrm',
      seq: 10,
    });
    expect(plan.local.partId).toBe(chest.partId);
    expect(plan.local.label).toBe('wool coat');
    expect(plan.message.type).toBe('wear');
    expect(plan.message.v).toBe(1);
    expect(plan.catalogWrite.calls[0].method).toBe('addEquippableAssetEntry');
    expect(plan.chain).toBe('held');
    expect(RMRK_MINT_ENABLED).toBe(false);
  });

  it('keeps a slot switch when the file is only on this machine', () => {
    const plan = planAvatarWear({
      slot: 'Legs',
      label: 'shorts',
      assetUrl: 'blob:https://192.168.1.158:3000/local',
    });
    expect(plan.local.slot).toBe('Legs');
    expect(plan.local.assetUrl).toBe('');
    expect(plan.catalogWrite).toBeNull();
    expect(absoluteWearUrl('/api/v1/file.vrm')).toMatch(/^https?:\/\/.+\/api\/v1\/file\.vrm$/);
  });

  it('rejects a slot this avatar does not have', () => {
    expect(planAvatarWear({ slot: 'CHES', assetUrl: 'https://example.com/a.vrm' })).toBeNull();
    expect(sanitizePresenceWear({
      slot: 'Chest',
      assetUrl: 'javascript:alert(1)',
      seq: 3,
      partId: 4,
      label: 'coat',
    }).assetUrl).toBe('');
    expect(sanitizePresenceWear({ slot: 'HEAD', seq: 1 })).toBeNull();
  });
});
