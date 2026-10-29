import { describe, expect, it } from 'vitest';
import {
  mouthVertexMask,
  pinGaussianEyesToVrmEyes,
  vrmPartStaysVisibleWithGaussian,
} from '../library/vrmGaussianHeadParts.js';

describe('vrm gaussian head parts', () => {
  it('keeps teeth, tongue, and eyeballs, and hides the body shell', () => {
    expect(vrmPartStaysVisibleWithGaussian('AvatarLeftEyeball')).toBe(true);
    expect(vrmPartStaysVisibleWithGaussian('AvatarRightEyeball AvatarRightEyeball_Mat')).toBe(true);
    expect(vrmPartStaysVisibleWithGaussian('Teeth')).toBe(true);
    expect(vrmPartStaysVisibleWithGaussian('Tongue')).toBe(true);
    expect(vrmPartStaysVisibleWithGaussian('geometry_0')).toBe(false);
    expect(vrmPartStaysVisibleWithGaussian('AvatarHead_Skin')).toBe(false);
  });

  it('keeps the tongue and the small teeth island, not the face shell', () => {
    const indices = [
      0, 1, 2,
      3, 4, 5, 5, 6, 7, 7, 8, 9, 9, 10, 11, 11, 12, 13, 13, 14, 15, 15, 16, 17, 17, 18, 19,
    ];
    const tongue = new Float32Array(20 * 3);
    tongue[0] = 0.01;
    const mask = mouthVertexMask(20, indices, [{ name: 'tongueOut', deltas: tongue }]);
    expect(mask[0]).toBe(1);
    expect(mask[1]).toBe(1);
    expect(mask[2]).toBe(1);
    expect(mask[3]).toBe(0);
    expect(mask[19]).toBe(0);
  });

  it('pins a gaussian inside an eyeball to that eyeball bone', () => {
    const points = new Float32Array([0, 0, 0, 5, 0, 0]);
    const bound = {
      bones: new Uint16Array([3, 0, 0, 0, 4, 0, 0, 0]),
      weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0]),
    };
    const pinned = pinGaussianEyesToVrmEyes(points, bound, [
      { bone: 41, x: 0.01, y: 0, z: 0, radius: 0.05 },
    ]);
    expect(pinned).toBe(1);
    expect(bound.bones[0]).toBe(41);
    expect(bound.weights[0]).toBe(1);
    expect(bound.bones[4]).toBe(4);
  });
});