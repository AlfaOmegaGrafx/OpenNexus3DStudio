import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Grab-scroll on Studio / sidebar must not steal OrbitControls or React Flow.
 * Keep the interactive opt-outs in the hook source (exported selector is private).
 */
describe('useDragToScroll Clothing Studio 3D opt-out', () => {
  const src = readFileSync(
    resolve(__dirname, '../hooks/useDragToScroll.js'),
    'utf8',
  );

  it('treats canvas / mesh preview / React Flow as non-grab-scroll targets', () => {
    expect(src).toMatch(/'canvas'/);
    expect(src).toMatch(/\.task-mesh-preview/);
    expect(src).toMatch(/\.react-flow/);
    expect(src).toMatch(/\.studio-graph-host/);
    expect(src).toMatch(/\[data-no-drag-scroll\]/);
  });
});
