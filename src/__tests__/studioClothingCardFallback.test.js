import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  resolveStudioPreviewMeshUrl,
  resolveStudioPreviewImageUrl,
  resolveStudioNodePreviewUrl,
  studioCardShowsNoMeshUrl,
  studioPreviewMeshIsRigged,
} from '../library/studioCardPreview.js';
import {
  restoreStudioCardUrlsFromTasks,
  clearStudioStageCardsForNewRun,
  dropStaleStudioCombinedOutfit,
} from '../library/studioGraph.js';
import { resolveStudioCombinedOutfit } from '../library/studioCardPreview.js';

const dl = (id) => `/api/v1/system/jobs/${id}/download`;

describe('studioCardPreview resolver (5:17 PM EDT fallback)', () => {
  it('priority: rigged traitUrl, then rig/export, then plain mesh', () => {
    const all = { traitUrl: dl('trait'), exportUrl: dl('export'), meshUrl: dl('mesh') };
    expect(resolveStudioPreviewMeshUrl(all)).toBe(dl('trait'));
    expect(studioPreviewMeshIsRigged(all)).toBe(true);
    expect(resolveStudioPreviewMeshUrl({ exportUrl: dl('export'), meshUrl: dl('mesh') })).toBe(dl('export'));
    expect(resolveStudioPreviewMeshUrl({ vrmUrl: dl('vrm'), glbUrl: dl('glb') })).toBe(dl('vrm'));
    expect(resolveStudioPreviewMeshUrl({ glbUrl: dl('glb') })).toBe(dl('glb'));
  });

  it('a clothing card with a meshUrl and no traitUrl still shows a URL', () => {
    const coat = { appearance_slot: 'Chest', traitUrl: null, meshUrl: dl('17b04de9'), meshJobId: '17b04de9' };
    expect(resolveStudioPreviewMeshUrl(coat)).toBe(dl('17b04de9'));
    expect(studioPreviewMeshIsRigged(coat)).toBe(false);
    expect(studioCardShowsNoMeshUrl(coat)).toBe(false);
  });

  it('the empty state shows only when no URL exists at all', () => {
    expect(studioCardShowsNoMeshUrl({ appearance_slot: 'Hair' })).toBe(true);
    expect(studioCardShowsNoMeshUrl({ traitUrl: '', meshUrl: '   ' })).toBe(true);
    expect(studioCardShowsNoMeshUrl(null)).toBe(true);
    expect(studioCardShowsNoMeshUrl({ mesh_url: dl('x') })).toBe(false);
  });

  it('node cards: images, mesh, rig glb preview, export', () => {
    expect(resolveStudioNodePreviewUrl({ kind: 'text_to_image', data: { image_url: '/img.png' } })).toBe('/img.png');
    expect(resolveStudioNodePreviewUrl({ kind: 'text_to_image', data: { views: [{ imageUrl: '/v.png' }] } })).toBe('/v.png');
    expect(resolveStudioNodePreviewUrl({ kind: 'image_edit', data: { imageUrl: '/e.png' } })).toBe('/e.png');
    expect(resolveStudioNodePreviewUrl({ kind: 'image_to_3d', data: { meshUrl: dl('m') } })).toBe(dl('m'));
    expect(resolveStudioNodePreviewUrl({ kind: 'auto_rigging', data: { meshUrl: dl('r') } })).toBe(`${dl('r')}?asset=glb&preview=1`);
    expect(resolveStudioNodePreviewUrl({ kind: 'export_asset', data: { meshUrl: dl('x') } })).toBe(dl('x'));
    expect(resolveStudioNodePreviewUrl({ kind: 'image_to_3d', data: {} })).toBeNull();
    expect(resolveStudioPreviewImageUrl({})).toBeNull();
  });

  it('both card files use the shared resolver (no traitUrl-only preview)', () => {
    for (const f of ['../components/studio/StudioStagePreviews.jsx', '../components/studio/StudioFlowNode.jsx']) {
      const src = readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');
      expect(src).toContain("from '../../library/studioCardPreview.js'");
      expect(src).toContain('resolveStudioPreviewMeshUrl(item)');
      expect(src).not.toContain('item.traitUrl || null');
    }
  });
});

describe('restoreStudioCardUrlsFromTasks (reload with missing URLs)', () => {
  const task = (id, result = {}) => ({ id: `t-${id}`, job_id: id, status: 'completed', result });
  const project = () => ({
    nodes: [
      { id: 'img', kind: 'text_to_image', status: 'completed', data: { jobId: 'img1' } },
      { id: 'mesh', kind: 'image_to_3d', status: 'completed', data: { jobId: 'mesh1' } },
      { id: 'rig', kind: 'auto_rigging', status: 'completed', data: { jobId: 'rig1', meshUrl: dl('rig1') } },
      {
        id: 'cl',
        kind: 'appearance_clothing',
        status: 'ready',
        data: {
          results: [
            { appearance_slot: 'Chest', meshJobId: 'coat', imageJobId: 'coatimg', jobId: null },
            { appearance_slot: 'Legs', jobId: 'pants-rig', meshJobId: 'pants' },
            { appearance_slot: 'Neck', meshJobId: 'gone' },
          ],
        },
      },
    ],
  });

  it('restores each lost URL from that card own completed task', () => {
    const tasks = [
      task('img1', { image_url: '/img1.png' }),
      task('mesh1', { mesh_url: dl('mesh1') }),
      task('coat', { mesh_url: dl('coat') }),
      task('coatimg', { image_url: '/coat.png' }),
      task('pants-rig', { mesh_url: dl('pants-rig') }),
      task('pants', { mesh_url: dl('pants') }),
      task('other-mesh', { mesh_url: dl('other-mesh') }),
    ];
    const reloaded = JSON.parse(JSON.stringify(project()));
    const next = restoreStudioCardUrlsFromTasks(reloaded, tasks);
    const by = (id) => next.nodes.find((n) => n.id === id);
    expect(by('img').data.imageUrl).toBe('/img1.png');
    expect(by('mesh').data.meshUrl).toBe(dl('mesh1'));
    expect(by('rig').data.meshUrl).toBe(dl('rig1'));
    const [coat, pants, neck] = by('cl').data.results;
    expect(coat.meshUrl).toBe(dl('coat'));
    expect(coat.imageUrl).toBe('/coat.png');
    expect(coat.traitUrl).toBeUndefined();
    expect(resolveStudioPreviewMeshUrl(coat)).toBe(dl('coat'));
    expect(pants.traitUrl).toBe(dl('pants-rig'));
    expect(resolveStudioPreviewMeshUrl(pants)).toBe(dl('pants-rig'));
    // no task anywhere: stays empty, so the empty state is correct
    expect(neck.meshUrl).toBeUndefined();
    expect(studioCardShowsNoMeshUrl(neck)).toBe(true);
    expect(by('cl').status).toBe('ready');
  });

  it('never overwrites a URL and ignores unfinished tasks', () => {
    const p = project();
    p.nodes[1].data.meshUrl = dl('keep');
    const tasks = [task('mesh1', { mesh_url: dl('mesh1') }), { ...task('coat', { mesh_url: dl('coat') }), status: 'running' }];
    const next = restoreStudioCardUrlsFromTasks(p, tasks);
    expect(next.nodes[1].data.meshUrl).toBe(dl('keep'));
    expect(next.nodes[3].data.results[0].meshUrl).toBeUndefined();
  });
});

describe('combined outfit card clears on Run full pipeline (5:37 PM EDT)', () => {
  const outfit = (body) => ({ jobId: 'merge-old', url: dl('merge-old') + '?asset=vrm', signature: `${body}|Chest:c1` });
  const project = () => ({
    nodes: [
      { id: 'img', kind: 'text_to_image', status: 'completed', data: { jobId: 'img-old', imageUrl: '/i.png' } },
      { id: 'rig', kind: 'auto_rigging', status: 'completed', data: { jobId: 'rig-old', meshUrl: dl('rig-old') } },
      { id: 'cl', kind: 'appearance_clothing', status: 'completed', data: { accessories: [{ label: 'coat' }], combinedOutfit: outfit('rig-old') } },
      { id: 'ex', kind: 'export_asset', status: 'completed', data: { jobId: 'rig-old', combinedOutfit: outfit('rig-old'), combinedOutfitUrl: dl('merge-old') } },
    ],
  });

  it('Continue keeps the outfit (rig job unchanged)', () => {
    const r = resolveStudioCombinedOutfit(project());
    expect(r.url).toContain('merge-old');
    expect(r.stale).toBe(false);
    expect(dropStaleStudioCombinedOutfit(project())).toEqual(project());
  });

  it('Run full pipeline clear removes the outfit from the export and clothing nodes', () => {
    const next = clearStudioStageCardsForNewRun(project());
    const ex = next.nodes.find((n) => n.id === 'ex').data;
    const cl = next.nodes.find((n) => n.id === 'cl').data;
    expect(ex.combinedOutfit).toBeNull();
    expect(ex.combinedOutfitUrl).toBeNull();
    expect(ex.combinedOutfitError).toBeNull();
    expect(cl.combinedOutfit).toBeNull();
    expect(resolveStudioCombinedOutfit(next).url).toBeNull();
  });

  it('an older outfit left on a project whose rig card is cleared is hidden, then dropped on hydrate', () => {
    const p = project();
    p.nodes[1] = { ...p.nodes[1], status: 'idle', data: { jobId: null, meshUrl: null } };
    expect(resolveStudioCombinedOutfit(p)).toEqual({ outfit: null, url: null, error: null, stale: true });
    const next = dropStaleStudioCombinedOutfit(p);
    expect(next.nodes.find((n) => n.id === 'ex').data.combinedOutfit).toBeNull();
    expect(next.nodes.find((n) => n.id === 'cl').data.combinedOutfit).toBeNull();
  });

  it('only this run own merge shows once the new rig lands', () => {
    const p = project();
    p.nodes[1] = { ...p.nodes[1], data: { jobId: 'rig-new', meshUrl: dl('rig-new') } };
    expect(resolveStudioCombinedOutfit(p).stale).toBe(true);
    p.nodes[3] = { ...p.nodes[3], data: { combinedOutfit: { ...outfit('rig-new'), jobId: 'merge-new', url: dl('merge-new') } } };
    p.nodes[2] = { ...p.nodes[2], data: { accessories: [] } };
    expect(resolveStudioCombinedOutfit(p).url).toContain('merge-new');
  });
});
