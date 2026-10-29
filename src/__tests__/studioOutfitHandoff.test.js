import { describe, it, expect, vi } from 'vitest';
import {
  buildMainAppLoadMeshHref,
  collectCombinedOutfitPieces,
  combinedOutfitSignature,
  requestCombinedOutfit,
} from '../library/studioCombinedOutfit.js';
import {
  CHOOSE_APPEARANCE_SLOTS,
  fetchUserAppearancePieces,
  injectUserAppearancePieces,
  userPieceToTraitOptions,
  userPieceTraitId,
} from '../library/userAppearancePieces.js';

describe('studioCombinedOutfit', () => {
  it('builds the main-app ?loadMesh handoff href', () => {
    expect(buildMainAppLoadMeshHref('/api/v1/system/jobs/abc/download')).toBe(
      '/?loadMesh=%2Fapi%2Fv1%2Fsystem%2Fjobs%2Fabc%2Fdownload',
    );
    expect(buildMainAppLoadMeshHref(null)).toBeNull();
  });

  it('collects rigged pieces, stacks Head/Neck/Hands/Waist, last single-slot wins, skips errors', () => {
    const pieces = collectCombinedOutfitPieces([
      { label: 'cap', appearance_slot: 'Head', jobId: 'h1', traitUrl: 'u' },
      { label: 'hair', appearance_slot: 'Hair', jobId: 'h2', traitUrl: 'u' },
      { label: 'pants', appearance_slot: 'Legs', jobId: 'l1', traitUrl: 'u' },
      { label: 'shin guards', appearance_slot: 'Legs', jobId: 'l2', traitUrl: 'u' },
      { label: 'old jacket', appearance_slot: 'Chest', jobId: 'c1', traitUrl: 'u' },
      { label: 'new jacket', appearance_slot: 'Chest', jobId: 'c2', traitUrl: 'u' },
      { label: 'belt', appearance_slot: 'Waist', jobId: 'w1', traitUrl: null },
      { label: 'shoes', appearance_slot: 'Shoes', jobId: 's1', traitUrl: 'u', error: 'boom' },
    ]);
    expect(pieces).toEqual([
      { job_id: 'c2', slot: 'Chest', label: 'new jacket' },
      { job_id: 'h1', slot: 'Head', label: 'cap' },
      { job_id: 'h2', slot: 'Head', label: 'hair' },
      { job_id: 'l1', slot: 'Waist', label: 'pants' },
      { job_id: 'l2', slot: 'Waist', label: 'shin guards' },
    ]);
  });

  it('signature is order-independent and changes on a swap', () => {
    const a = [{ job_id: '1', slot: 'Legs' }, { job_id: '2', slot: 'Chest' }];
    expect(combinedOutfitSignature('b', a)).toBe(combinedOutfitSignature('b', [...a].reverse()));
    expect(combinedOutfitSignature('b', a)).not.toBe(
      combinedOutfitSignature('b', [{ job_id: '3', slot: 'Legs' }, a[1]]),
    );
  });

  it('surfaces a server rejection as a clear error', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Duplicate pieces for slot(s) ['Legs']" }),
    }));
    await expect(
      requestCombinedOutfit({
        apiEndpoint: 'http://x',
        bodyJobId: 'b',
        pieces: [{ job_id: '1', slot: 'Legs' }],
        fetchImpl,
        pollMs: 0,
      }),
    ).rejects.toThrow(/Duplicate pieces/);
  });

  it('reports a failed merge job', async () => {
    const fetchImpl = vi.fn(async (url) =>
      String(url).includes('combine-outfit')
        ? { ok: true, status: 200, json: async () => ({ job_id: 'c1' }) }
        : { ok: true, status: 200, json: async () => ({ status: 'failed', error: 'combined VRM 170 MB exceeds 168 MB budget' }) },
    );
    await expect(
      requestCombinedOutfit({ apiEndpoint: 'http://x', bodyJobId: 'b', pieces: [{ job_id: '1', slot: 'Legs' }], fetchImpl, pollMs: 0 }),
    ).rejects.toThrow(/exceeds/);
  });
});

describe('userAppearancePieces', () => {
  it('maps a store piece to a selectable trait with an absolute download URL', () => {
    const opts = userPieceToTraitOptions(
      { job_id: 'abc', slot: 'Waist', label: 'joggers', download_url: '/api/v1/system/jobs/abc/download?asset=vrm' },
      'https://192.168.1.158:3000/__dev_dgx_proxy',
    );
    expect(opts.id).toBe(userPieceTraitId('abc'));
    expect(opts.name).toBe('My Waist: joggers');
    expect(opts.fullDirectory).toBe(
      'https://192.168.1.158:3000/__dev_dgx_proxy/api/v1/system/jobs/abc/download?asset=vrm',
    );
    expect(userPieceToTraitOptions({ job_id: 'x', slot: 'Tail' }, '')).toBeNull();
    expect(CHOOSE_APPEARANCE_SLOTS).toEqual(['Body', 'Head', 'Hands', 'Shoes', 'Chest', 'Waist', 'Neck']);
  });

  it('injects pieces into the matching manifest group once (idempotent on reload)', () => {
    const makeGroup = () => {
      const map = new Map();
      return {
        map,
        getTrait: (id) => map.get(id) || null,
        appendCollection: ({ collection }) => collection.forEach((t) => map.set(t.id, t)),
      };
    };
    const groups = { Waist: makeGroup(), Chest: makeGroup() };
    const mdm = {
      mainManifestData: { getModelGroup: (slot) => groups[slot] || null },
      manifestDataCollection: [],
    };
    class FakeTrait {
      constructor(group, opts) {
        Object.assign(this, opts);
        this.traitGroup = group;
      }
    }
    const pieces = [
      { job_id: 'l1', slot: 'Waist' },
      { job_id: 'c1', slot: 'Chest' },
      { job_id: 'n1', slot: 'Neck' },
    ];
    const first = injectUserAppearancePieces(mdm, pieces, 'http://api', { TraitClass: FakeTrait });
    expect(first.added).toBe(2);
    expect(first.bySlot).toEqual({ Waist: 1, Chest: 1 });
    expect(first.missingSlots).toEqual(['Neck']);
    expect(groups.Waist.getTrait('user_piece_l1').fullDirectory).toMatch(
      /^https?:\/\/.+\/api\/v1\/system\/jobs\/l1\/download\?asset=vrm$/,
    );
    const second = injectUserAppearancePieces(mdm, pieces, 'http://api', { TraitClass: FakeTrait });
    expect(second.added).toBe(0);
  });

  it('fetches pieces from the persisted API store', async () => {
    const fetchImpl = vi.fn(async (url) => ({
      ok: true,
      json: async () => ({ pieces: [{ job_id: 'a', slot: 'Legs' }], url: String(url) }),
    }));
    const rows = await fetchUserAppearancePieces({ apiEndpoint: 'http://api', fitBodyJobId: 'b1', fetchImpl });
    expect(rows).toEqual([{ job_id: 'a', slot: 'Legs' }]);
    expect(String(fetchImpl.mock.calls[0][0])).toMatch(
      /\/api\/v1\/auto-rigging\/appearance-pieces\?fit_body_job_id=b1$/,
    );
  });
});
