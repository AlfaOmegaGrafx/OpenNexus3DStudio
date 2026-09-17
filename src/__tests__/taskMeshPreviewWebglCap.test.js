import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SRC = resolve(__dirname, '../components/TaskMeshPreview.jsx');

describe('TaskMeshPreview WebGL context guard', () => {
  const src = readFileSync(SRC, 'utf8');

  it('caps concurrent live previews', () => {
    expect(src).toMatch(/MAX_LIVE_TASK_MESH_PREVIEWS\s*=\s*[1-4]/);
    expect(src).toMatch(/MAX_LIVE_TASK_MESH_PREVIEWS_STUDIO\s*=\s*1[0-2]/);
    expect(src).toMatch(/acquireTaskMeshPreviewSlot/);
    expect(src).toMatch(/releaseTaskMeshPreviewSlot/);
    expect(src).toMatch(/tryGrantPreviewWaiters/);
  });

  it('skips WebGL slot queue for Clothing Studio chips (known-good inView load)', () => {
    // 796ecc76 / Mage Edit era: Studio garment thumbs must not sit on "Preview queued…".
    expect(src).toMatch(/studio-route-keepalive/);
    expect(src).toMatch(/no slot wait on \/studio|Restore working Clothing chip/);
  });

  it('does not force every row visible after a timer', () => {
    expect(src).not.toMatch(/setTimeout\(\s*markVisible\s*,\s*1200\s*\)/);
  });

  it('keeps IntersectionObserver connected so off-screen thumbs unload', () => {
    expect(src).toMatch(/findNearestOverflowRoot|nearest overflow/);
    // Must not disconnect IO on first intersect (that leaked contexts while scrolling).
    expect(src).not.toMatch(/io\.disconnect\(\);\s*\n\s*\}\s*,/);
  });

  it('caches mesh bytes and pauses when Clothing Studio route is hidden', () => {
    expect(src).toMatch(/meshBufferCache|cacheMeshBuffer/);
    expect(src).toMatch(/subscribeStudioRouteVisible/);
    expect(src).toMatch(/getStudioRouteVisible/);
  });
});