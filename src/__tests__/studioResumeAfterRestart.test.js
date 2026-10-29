import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createStudioProject,
  healStudioWorkspaceChain,
  restoreStudioCardUrlsFromTasks,
  setStudioFreshRunStart,
  studioAutoContinueMeshAfterImage,
  studioClothedPreviewJobPending,
  updateNode,
} from '../library/studioGraph.js';

// Approved 5:55 PM EDT Oct 24 2026: resume after a page restart, the toolbar
// outfit button, and blank image cards after a restart.

const IMG = '6018ecdd-1359-43a2-8611-9032561ba9a7';
const MARK = '2026-10-24T21:34:10.000Z';
const dl = (id) => `/api/v1/system/jobs/${id}/download`;

const task = (jobId, type, status, createdAt = '2026-10-24T21:34:15.000Z') => ({
  id: `task-${jobId}`,
  job_id: jobId,
  type,
  status,
  createdAt,
  result: { job_id: jobId, status },
});

function base() {
  return createStudioProject('krea_composable_avatar_body');
}
const nodeOf = (p, kind) => p.nodes.find((n) => n.kind === kind);
function withImage(p, status, data) {
  return updateNode(p, nodeOf(p, 'text_to_image').id, { status, data });
}

describe('blank image cards after a page restart', () => {
  it('a card the settle step left idle and blank gets its finished image back', () => {
    // lan.json at 5:54 PM EDT: idle, jobId kept, imageUrl null.
    let p = withImage(base(), 'idle', {
      jobId: IMG,
      imageUrl: null,
      startedAt: '2026-10-24T21:39:25.192Z',
      completedAt: '2026-10-24T21:54:41.602Z',
    });
    const healed = healStudioWorkspaceChain(p, [task(IMG, 'text-to-image', 'completed')], {
      now: Date.parse('2026-10-24T21:55:00Z'),
    });
    const img = nodeOf(healed, 'text_to_image');
    expect(img.data.imageUrl).toBeTruthy();
    expect(img.data.imageUrl).toContain(IMG);
    expect(img.status).toBe('completed');
  });

  it('a running card whose job finished is completed with its picture, never blanked', () => {
    let p = withImage(base(), 'running', { jobId: IMG, imageUrl: null, startedAt: '2026-10-24T21:39:25.192Z' });
    const healed = healStudioWorkspaceChain(p, [task(IMG, 'text-to-image', 'completed')], {
      now: Date.parse('2026-10-24T21:55:00Z'),
    });
    const img = nodeOf(healed, 'text_to_image');
    expect(img.status).toBe('completed');
    expect(img.data.imageUrl).toContain(IMG);
  });

  it('restore marks an idle card completed when it fills the URL from its own finished job', () => {
    let p = withImage(base(), 'idle', { jobId: IMG, imageUrl: null });
    const meshId = 'mesh-job-1';
    p = updateNode(p, nodeOf(p, 'image_to_3d').id, { status: 'idle', data: { jobId: meshId, meshUrl: null } });
    const next = restoreStudioCardUrlsFromTasks(p, [
      task(IMG, 'text-to-image', 'completed'),
      task(meshId, 'image-to-3d', 'completed'),
    ]);
    expect(nodeOf(next, 'text_to_image').status).toBe('completed');
    expect(nodeOf(next, 'image_to_3d').status).toBe('completed');
    expect(nodeOf(next, 'image_to_3d').data.meshUrl).toBe(dl(meshId));
  });

  it('restore leaves failed / running cards status alone and ignores unfinished jobs', () => {
    let p = withImage(base(), 'failed', { jobId: IMG, imageUrl: null });
    let next = restoreStudioCardUrlsFromTasks(p, [task(IMG, 'text-to-image', 'completed')]);
    expect(nodeOf(next, 'text_to_image').status).toBe('failed');
    p = withImage(base(), 'idle', { jobId: IMG, imageUrl: null });
    next = restoreStudioCardUrlsFromTasks(p, [task(IMG, 'text-to-image', 'running')]);
    expect(next).toBe(p);
  });
});

describe('resume the chain after a page restart (image → mesh)', () => {
  const ready = () =>
    setStudioFreshRunStart(
      withImage(base(), 'completed', { jobId: IMG, imageUrl: dl(IMG), garbedImageUrl: dl('garbed'), startedAt: '2026-10-24T21:39:25.192Z' }),
      MARK,
    );

  it('continues from the mesh step when the image finished and nothing submitted the mesh', () => {
    const r = studioAutoContinueMeshAfterImage(ready(), [task(IMG, 'text-to-image', 'completed')]);
    expect(r).toBeTruthy();
    expect(r.imageJobId).toBe(IMG);
    expect(r.key).toContain(IMG);
  });

  it('never without a fresh-run mark (Continue / Re-run / an old project reload)', () => {
    const p = setStudioFreshRunStart(ready(), null);
    expect(studioAutoContinueMeshAfterImage(p, [task(IMG, 'text-to-image', 'completed')])).toBeNull();
  });

  it('never for an image from before the fresh run started', () => {
    const old = task(IMG, 'text-to-image', 'completed', '2026-10-24T20:00:00.000Z');
    expect(studioAutoContinueMeshAfterImage(ready(), [old])).toBeNull();
  });

  it('never double-submits: mesh card already has a job or a mesh', () => {
    let p = ready();
    const m = nodeOf(p, 'image_to_3d').id;
    expect(studioAutoContinueMeshAfterImage(updateNode(p, m, { data: { jobId: 'm1' } }), [])).toBeNull();
    expect(studioAutoContinueMeshAfterImage(updateNode(p, m, { data: { meshUrl: dl('m1') } }), [])).toBeNull();
    expect(studioAutoContinueMeshAfterImage(updateNode(p, m, { status: 'running' }), [])).toBeNull();
  });

  it('never starts a mesh while one is queued or running on the API', () => {
    for (const st of ['running', 'pending', 'queued', 'processing']) {
      const tasks = [task(IMG, 'text-to-image', 'completed'), task('other-mesh', 'image-to-3d', st)];
      expect(studioAutoContinueMeshAfterImage(ready(), tasks)).toBeNull();
    }
    const done = [task(IMG, 'text-to-image', 'completed'), task('other-mesh', 'image-to-3d', 'completed')];
    expect(studioAutoContinueMeshAfterImage(ready(), done)).toBeTruthy();
  });

  it('waits while the image is not finished or a stage is in flight', () => {
    const running = setStudioFreshRunStart(withImage(base(), 'running', { jobId: IMG }), MARK);
    expect(studioAutoContinueMeshAfterImage(running, [])).toBeNull();
    const blank = setStudioFreshRunStart(withImage(base(), 'completed', { jobId: IMG, imageUrl: null }), MARK);
    expect(studioAutoContinueMeshAfterImage(blank, [])).toBeNull();
  });
});

describe('clothed preview is not submitted twice after a restart', () => {
  const G = '5609fca4-6d81-4671-8bc0-88c78cdd4d5e';
  const now = Date.parse('2026-10-24T22:05:00Z');
  const p = () =>
    withImage(base(), 'completed', { jobId: IMG, imageUrl: dl(IMG), garbedJobId: G, garbedStartedAt: '2026-10-24T22:02:29.439Z' });
  it('waits while its job is queued or running', () => {
    expect(studioClothedPreviewJobPending(p(), [task(G, 'text-to-image', 'queued')], { now })).toBe(true);
    expect(studioClothedPreviewJobPending(p(), [task(G, 'text-to-image', 'processing')], { now })).toBe(true);
  });
  it('waits for a just-submitted job the task list has not caught up with', () => {
    expect(studioClothedPreviewJobPending(p(), [], { now })).toBe(true);
    expect(studioClothedPreviewJobPending(p(), [], { now: now + 60 * 60 * 1000 })).toBe(false);
  });
  it('does not wait on a finished or failed job, or with no job', () => {
    expect(studioClothedPreviewJobPending(p(), [task(G, 'text-to-image', 'completed')], { now })).toBe(false);
    expect(studioClothedPreviewJobPending(p(), [task(G, 'text-to-image', 'failed')], { now })).toBe(false);
    expect(studioClothedPreviewJobPending(withImage(base(), 'completed', { imageUrl: dl(IMG) }), [], { now })).toBe(false);
  });
  it('a finished clothed preview job fills its picture on heal', () => {
    const next = restoreStudioCardUrlsFromTasks(p(), [task(G, 'text-to-image', 'completed')]);
    expect(nodeOf(next, 'text_to_image').data.garbedImageUrl).toContain(G);
  });
});

describe('StudioPage wiring', () => {
  const src = readFileSync(resolve(process.cwd(), 'src/pages/StudioPage.jsx'), 'utf8');

  it('toolbar outfit button uses the same current-rig check as the card', () => {
    expect(src).toMatch(/resolveStudioCombinedOutfit\(project\)\.url/);
    expect(src).not.toMatch(/exportNode\?\.data\?\.combinedOutfitUrl \?/);
  });

  it('restart heal effects do not restart on every render (TaskContext functions read via refs)', () => {
    expect(src).not.toMatch(/\[\s*isConnected,\s*activeId,\s*runningById,\s*syncTasksFromApi,\s*getAllTasks/);
    expect(src).toMatch(/\}, \[isConnected, activeId, runningById, patchWorkspaceProject\]\);/);
    expect(src).toMatch(/\}, \[runningById, patchWorkspaceProject\]\);/);
  });

  it('clothed preview kick checks for a pending job first', () => {
    expect(src).toMatch(/studioClothedPreviewJobPending\(project/);
  });

  it('restart resume continues from the mesh step after an API check', () => {
    expect(src).toMatch(/studioAutoContinueMeshAfterImage\(fresh/);
    expect(src).toMatch(/runPipeline\('continue', \{ autoContinue: true \}\)/);
  });
});
