import { describe, expect, it } from 'vitest';
import { classifyHandPose, pointStickAxes } from '../library/spacetimeXrHandPoses.js';
import { isStickDownAim } from '../library/spacetimeXrTeleport.js';
import { resolveSpacetimeControllerProfile } from '../library/spacetimeXrControllerProfile.js';

function pose(over = {}) {
  return {
    wrist: { x: 0, y: 1, z: 0 },
    'thumb-tip': { x: 0.04, y: 1.02, z: 0.02 },
    'index-finger-tip': { x: 0.02, y: 1.12, z: 0 },
    'middle-finger-tip': { x: 0, y: 1.13, z: 0 },
    'ring-finger-tip': { x: -0.02, y: 1.12, z: 0 },
    'pinky-finger-tip': { x: -0.04, y: 1.1, z: 0 },
    ...over,
  };
}

describe('classifyHandPose', () => {
  it('ranks pinch above an open hand', () => {
    const joints = pose({
      'thumb-tip': { x: 0.02, y: 1.12, z: 0.01 },
      'index-finger-tip': { x: 0.025, y: 1.12, z: 0.01 },
    });
    expect(classifyHandPose(joints)).toBe('pinch');
  });

  it('ranks spread above thumb and palm', () => {
    const joints = pose({
      'thumb-tip': { x: 0.08, y: 1.12, z: 0 },
      'index-finger-tip': { x: 0.08, y: 1.16, z: 0 },
      'middle-finger-tip': { x: 0.02, y: 1.18, z: 0 },
      'ring-finger-tip': { x: -0.05, y: 1.16, z: 0 },
      'pinky-finger-tip': { x: -0.1, y: 1.12, z: 0 },
    });
    expect(classifyHandPose(joints)).toBe('spread');
  });

  it('reads thumb up, point, fist, and palm', () => {
    expect(
      classifyHandPose(
        pose({
          'thumb-tip': { x: 0.01, y: 1.1, z: 0 },
          'index-finger-tip': { x: 0.01, y: 1.04, z: 0.02 },
          'middle-finger-tip': { x: 0, y: 1.04, z: 0.02 },
          'ring-finger-tip': { x: -0.01, y: 1.04, z: 0.02 },
          'pinky-finger-tip': { x: -0.02, y: 1.04, z: 0.02 },
        }),
      ),
    ).toBe('thumb-up');
    expect(
      classifyHandPose(
        pose({
          'index-finger-tip': { x: 0.02, y: 1.14, z: -0.04 },
          'middle-finger-tip': { x: 0, y: 1.03, z: 0.02 },
          'ring-finger-tip': { x: -0.01, y: 1.03, z: 0.02 },
          'pinky-finger-tip': { x: -0.02, y: 1.03, z: 0.02 },
        }),
      ),
    ).toBe('point');
    expect(
      classifyHandPose(
        pose({
          'thumb-tip': { x: 0.04, y: 1.02, z: 0.0 },
          'index-finger-tip': { x: -0.02, y: 1.03, z: 0.02 },
          'middle-finger-tip': { x: 0, y: 1.04, z: 0.02 },
          'ring-finger-tip': { x: -0.01, y: 1.04, z: 0.02 },
          'pinky-finger-tip': { x: -0.02, y: 1.03, z: 0.02 },
        }),
      ),
    ).toBe('fist');
    expect(classifyHandPose(pose())).toBe('palm');
  });

  it('maps a forward point onto stick-forward', () => {
    const axes = pointStickAxes(
      pose({ 'index-finger-tip': { x: 0, y: 1.05, z: -0.12 } }),
      { x: 0, y: 0, z: -1 },
      { x: 1, y: 0, z: 0 },
    );
    expect(axes.y).toBeLessThan(-0.5);
    expect(Math.abs(axes.x)).toBeLessThan(0.2);
  });
});

describe('Space-Time stick down teleport', () => {
  it('aims when the stick is pulled down, out to the Pico reach', () => {
    expect(isStickDownAim(0.8, 0.1)).toBe(true);
    expect(isStickDownAim(-0.8, 0.1)).toBe(false);
    expect(isStickDownAim(0.1, 0.8)).toBe(false);
  });
});

describe('resolveSpacetimeControllerProfile', () => {
  it('keeps Pico bindings on a Pico browser', () => {
    expect(resolveSpacetimeControllerProfile([], 'PICO 4 OS')).toBe('pico');
    expect(
      resolveSpacetimeControllerProfile([{ profiles: ['pico-4', 'generic-trigger'] }], ''),
    ).toBe('pico');
  });

  it('keeps Galaxy bindings otherwise', () => {
    expect(resolveSpacetimeControllerProfile([{ profiles: ['samsung-galaxy-xr'] }], '')).toBe(
      'galaxy',
    );
  });
});
