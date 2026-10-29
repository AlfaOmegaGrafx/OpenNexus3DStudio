import { describe, it, expect } from 'vitest';
import { resolveLoadMeshFormat } from '../library/jobHandoff.js';
import { choosePieceSlot, collectCombinedOutfitPieces } from '../library/studioCombinedOutfit.js';
import {
  CHOOSE_APPEARANCE_SLOTS,
  userPieceToTraitOptions,
  injectUserAppearancePieces,
} from '../library/userAppearancePieces.js';

const jobJson = (result) => async () => ({ ok: true, json: async () => ({ result }) });

describe('loadMesh format resolution (bare /download has no extension)', () => {
  const bare = '/__dev_dgx_proxy/api/v1/system/jobs/1f924ed7-ad62-4a35-baa3-de91855af699/download';
  it('adds asset=vrm from the job record and keeps proxy-relative URLs relative', async () => {
    const calls = [];
    const fetchImpl = async (u) => { calls.push(u); return jobJson({ format: 'vrm' })(); };
    const out = await resolveLoadMeshFormat(bare, { fetchImpl });
    expect(out).toBe(`${bare}?asset=vrm`);
    expect(calls[0]).toMatch(/\/api\/v1\/system\/jobs\/1f924ed7-ad62-4a35-baa3-de91855af699$/);
  });
  it('falls back to output path extension, and leaves typed URLs untouched', async () => {
    expect(await resolveLoadMeshFormat(bare, { fetchImpl: jobJson({ output_mesh_path: '/x/a.glb' }) }))
      .toBe(`${bare}?asset=glb`);
    const typed = `${bare}?asset=vrm`;
    expect(await resolveLoadMeshFormat(typed, { fetchImpl: () => { throw new Error('no fetch'); } })).toBe(typed);
  });
  it('never throws', async () => {
    expect(await resolveLoadMeshFormat(bare, { fetchImpl: async () => { throw new Error('down'); } })).toBe(bare);
  });
});

describe('Choose appearance slots = pack groups (Legs and Hair included)', () => {
  it('keeps legwear in Legs (never Waist) and hair in Hair', () => {
    expect(CHOOSE_APPEARANCE_SLOTS).toContain('Legs');
    expect(CHOOSE_APPEARANCE_SLOTS).toContain('Hair');
    expect(choosePieceSlot('Legs', 'e2e_endstate_r3_shinguards')).toBe('Legs');
    expect(choosePieceSlot('Legs', 'cargo pants')).toBe('Legs');
    expect(choosePieceSlot('Hair')).toBe('Hair');
  });
  it('combine collector skips flagged full-body results', () => {
    const pieces = collectCombinedOutfitPieces([
      { jobId: 'a', traitUrl: 'u', appearance_slot: 'Chest', label: 'coat', fullBody: { full_body: true } },
      { jobId: 'b', traitUrl: 'u', appearance_slot: 'Legs', label: 'greaves' },
    ]);
    expect(pieces).toEqual([{ job_id: 'b', slot: 'Legs', label: 'greaves' }]);
  });
});

describe('user piece tiles', () => {
  const piece = {
    job_id: 'a0081bd8-6bb6', slot: 'Chest', label: 'e2e_endstate_r3_coat',
    thumbnail_url: '/api/v1/auto-rigging/appearance-pieces/a0081bd8-6bb6/thumbnail',
  };
  it('gets a readable name and a thumbnail; full-body pieces are dropped', () => {
    const o = userPieceToTraitOptions(piece, '/__dev_dgx_proxy');
    expect(o.name).toBe('My Chest: coat');
    expect(o.fullThumbnail).toMatch(/appearance-pieces\/a0081bd8-6bb6\/thumbnail$/);
    expect(o.thumbnail).toBe('auto-rigging/appearance-pieces/a0081bd8-6bb6/thumbnail');
    expect(userPieceToTraitOptions({ ...piece, full_body: true }, '')).toBeNull();
    expect(userPieceToTraitOptions({ ...piece, slot: 'Legs' }, '').appearanceSlot).toBe('Legs');
    expect(userPieceToTraitOptions({ ...piece, slot: 'Tail' }, '')).toBeNull();
  });
  it('reports present pieces even when already injected (re-run of the sync effect)', () => {
    const traits = new Map();
    const group = {
      getTrait: (id) => traits.get(id),
      appendCollection: ({ collection }) => collection.forEach((t) => traits.set(t.id, t)),
    };
    const mdm = { mainManifestData: { getModelGroup: (s) => (s === 'Chest' ? group : null) } };
    class T { constructor(g, o) { Object.assign(this, o); } }
    const first = injectUserAppearancePieces(mdm, [piece], '', { TraitClass: T });
    const again = injectUserAppearancePieces(mdm, [piece], '', { TraitClass: T });
    expect(first).toMatchObject({ added: 1, present: 1 });
    expect(again).toMatchObject({ added: 0, present: 1, bySlot: { Chest: 1 } });
  });
});
