import { describe, it, expect } from 'vitest';
import { userPieceToTraitOptions, injectUserAppearancePieces } from '../library/userAppearancePieces.js';
import { normalizeLootAssetUrl } from '../library/lootAssetsConfig.js';

const API = 'https://192.168.1.158:3000/__dev_dgx_proxy';
const piece = (over = {}) => ({
  job_id: 'a0081bd8-6bb6-4b59-984f-bedc4c3204ce',
  slot: 'Chest',
  label: 'e2e_endstate_r3_coat',
  thumbnail_url: '/api/v1/auto-rigging/appearance-pieces/a0081bd8-6bb6-4b59-984f-bedc4c3204ce/thumbnail',
  ...over,
});

describe('Choose-slot piece tiles carry the front snapshot', () => {
  it('tile thumbnail is the piece snapshot URL and survives the tile URL normalizer', () => {
    const o = userPieceToTraitOptions(piece(), API);
    expect(o.thumbnail).toContain('/appearance-pieces/a0081bd8-6bb6-4b59-984f-bedc4c3204ce/thumbnail');
    // character-traits.md: thumbnail is the relative manifest path, fullThumbnail the resolved URL.
    expect(o.thumbnail).toBe('auto-rigging/appearance-pieces/a0081bd8-6bb6-4b59-984f-bedc4c3204ce/thumbnail');
    expect(o.fullThumbnail).toBe(`${API}/api/v1/auto-rigging/appearance-pieces/a0081bd8-6bb6-4b59-984f-bedc4c3204ce/thumbnail`);
    const src = normalizeLootAssetUrl(o.fullThumbnail || o.thumbnail);
    expect(src).toContain('/__dev_dgx_proxy/api/v1/auto-rigging/appearance-pieces/');
    expect(src.endsWith('/thumbnail')).toBe(true);
    expect(o.name).toBe('My Chest: coat');
  });

  it('whole garbed bodies are hidden by default and shown only in review mode', () => {
    const fb = piece({ full_body: true });
    expect(userPieceToTraitOptions(fb, API)).toBeNull();
    const o = userPieceToTraitOptions(fb, API, { includeFlagged: true });
    expect(o.name.startsWith('⚠ whole body · ')).toBe(true);
    expect(o.thumbnail).toContain('/thumbnail');
  });

  it('injects Chest + two Waist tiles (shin guards and legs) with pictures', () => {
    const groups = {};
    const md = {
      getModelGroup: (s) => (groups[s] ||= { items: [], getTrait(id) { return this.items.find((t) => t.id === id); },
        appendCollection({ collection }) { this.items.push(...collection); } }),
    };
    class T { constructor(g, o) { Object.assign(this, o); } }
    const ps = [piece(), piece({ job_id: '0136d89a-af92-450f-8ed8-9cb4ca80d3e8', slot: 'Waist', label: 'e2e_endstate_r3_shinguards',
      thumbnail_url: '/api/v1/auto-rigging/appearance-pieces/0136d89a-af92-450f-8ed8-9cb4ca80d3e8/thumbnail' }),
    piece({ job_id: '960e6d35-8540-44ed-83fb-9ef8061a9190', slot: 'Waist', label: 'e2e_endstate_r3_legs',
      thumbnail_url: '/api/v1/auto-rigging/appearance-pieces/960e6d35-8540-44ed-83fb-9ef8061a9190/thumbnail' })];
    const r = injectUserAppearancePieces({ mainManifestData: md }, ps, API, { TraitClass: T });
    expect(r.bySlot).toEqual({ Chest: 1, Waist: 2 });
    for (const g of Object.values(groups)) for (const t of g.items) expect(t.fullThumbnail).toMatch(/\/thumbnail$/);
  });

  it('uses the API character-traits.md manifest entry (id/name/directory/thumbnail/cullingLayer/type)', () => {
    const jid = '0136d89a-af92-450f-8ed8-9cb4ca80d3e8';
    const o = userPieceToTraitOptions(piece({
      job_id: jid, slot: 'Waist', label: 'e2e_endstate_r3_shinguards',
      manifest_assets_location: '/api/v1/',
      manifest_entry: {
        id: `user_piece_${jid}`, name: 'e2e_endstate_r3_shinguards',
        directory: `system/jobs/${jid}/download?asset=vrm`,
        thumbnail: `auto-rigging/appearance-pieces/${jid}/thumbnail`,
        cullingLayer: 1, type: 'user_piece',
      },
    }), API);
    expect(o).toMatchObject({
      id: `user_piece_${jid}`,
      directory: `system/jobs/${jid}/download?asset=vrm`,
      thumbnail: `auto-rigging/appearance-pieces/${jid}/thumbnail`,
      fullDirectory: `${API}/api/v1/system/jobs/${jid}/download?asset=vrm`,
      fullThumbnail: `${API}/api/v1/auto-rigging/appearance-pieces/${jid}/thumbnail`,
      cullingLayer: 1, type: 'user_piece', appearanceSlot: 'Waist',
    });
  });
});
