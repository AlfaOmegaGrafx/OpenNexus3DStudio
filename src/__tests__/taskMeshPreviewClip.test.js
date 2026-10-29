import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { meshPreviewViewLimits } from '../library/taskMeshPreviewClip.js';

const PREVIEW = resolve(__dirname, '../components/TaskMeshPreview.jsx');

describe('mesh card orbit clip', () => {
  it('keeps the mesh in front of the near plane at the framed view and at full zoom-in', () => {
    const radius = 0.95;
    const framed = meshPreviewViewLimits(3.58, radius);
    expect(framed.minDistance).toBeGreaterThan(radius);
    expect(framed.minDistance).toBeLessThan(3.58);
    expect(framed.near).toBeLessThan(3.58 - radius);

    const zoomed = meshPreviewViewLimits(framed.minDistance, radius);
    const gap = zoomed.minDistance - radius;
    expect(gap).toBeGreaterThan(0);
    expect(zoomed.near).toBeLessThan(gap);
    expect(zoomed.far).toBeGreaterThan(zoomed.minDistance + radius);
  });

  it('does not turn orbit zoom off on the card', () => {
    const src = readFileSync(PREVIEW, 'utf8');
    expect(src).toMatch(/meshPreviewViewLimits/);
    expect(src).toMatch(/nowheel/);
    expect(src).not.toMatch(/enableZoom\s*=\s*false/);
    expect(src).not.toMatch(/enablePan\s*=\s*false/);
    expect(src).not.toMatch(/enableRotate\s*=\s*false/);
  });
});
