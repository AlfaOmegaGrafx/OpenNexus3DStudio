import { describe, expect, it } from 'vitest';
import { writeMorphOffsets } from '../library/splatBlend.js';

describe('writeMorphOffsets', () => {
  it('adds a relative blendshape by its weight', () => {
    const out = new Float32Array(3);
    const base = new Float32Array([0, 0, 0]);
    const blink = new Float32Array([0, -0.2, 0]);
    writeMorphOffsets(out, base, [blink], [0.5], true);
    expect(out[1]).toBeCloseTo(-0.1);
  });

  it('treats an absolute blendshape as a move away from the rest vertex', () => {
    const out = new Float32Array(3);
    const base = new Float32Array([1, 2, 3]);
    const open = new Float32Array([1, 2.4, 3]);
    writeMorphOffsets(out, base, [open], [1], false);
    expect(out[0]).toBeCloseTo(0);
    expect(out[1]).toBeCloseTo(0.4);
    expect(out[2]).toBeCloseTo(0);
  });

  it('ignores a blendshape whose weight is zero', () => {
    const out = new Float32Array(3);
    writeMorphOffsets(out, new Float32Array(3), [new Float32Array([9, 9, 9])], [0], true);
    expect(out[0]).toBe(0);
  });
});
