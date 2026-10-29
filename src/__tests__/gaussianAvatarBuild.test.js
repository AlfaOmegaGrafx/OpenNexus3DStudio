import { describe, expect, it } from 'vitest';
import { gaussianResultUrl, gaussianSplatModel } from '../library/gaussianAvatarBuild.js';

describe('gaussian avatar build', () => {
  it('uses one photo when there is a single picture', () => {
    expect(gaussianSplatModel(1)).toBe('triposplat_image_to_splat');
  });

  it('uses the multi-photo splat when the head video adds frames', () => {
    expect(gaussianSplatModel(7)).toBe('worldmirror2_reconstruct');
  });

  it('reads the finished splat path from the job', () => {
    expect(gaussianResultUrl({
      result: { output_splat_path: '/api/v1/files/avatar.ply' },
    })).toBe('/api/v1/files/avatar.ply');
  });
});
