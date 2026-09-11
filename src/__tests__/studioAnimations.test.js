import { describe, expect, it } from 'vitest';
import {
  ensureStudioAnimationEntries,
  resolveCanonicalStudioAnimationEntries,
} from '../library/studioAnimations.js';

describe('studioAnimations', () => {
  it('resolves numbered Mixamo FBX paths including Walking', () => {
    const entries = resolveCanonicalStudioAnimationEntries();
    expect(entries.map((e) => e.name)).toEqual(['T-Pose', 'Idle', 'Walking', 'Waving']);
    expect(entries.find((e) => e.name === 'Walking')?.path).toMatch(/3_Walking\.fbx$/);
  });

  it('hydrates missing studio entries on a bare animation manager stub', () => {
    const am = {};
    expect(ensureStudioAnimationEntries(am)).toBe(true);
    expect(am._studioAnimationEntries?.length).toBe(4);
    expect(am.animationPaths.some((p) => /3_Walking\.fbx$/.test(p))).toBe(true);
    expect(am._studioDefaultsLoaded).toBe(true);
  });
});
